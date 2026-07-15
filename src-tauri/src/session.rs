use crate::document::{DocumentManager, DocumentSnapshot};
use serde_json::Value;
use std::{
    fs::File,
    io::BufReader,
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;
use thiserror::Error;

const SESSION_DIRECTORY: &str = "session";
const SESSION_FILE: &str = "app-session.json";

#[derive(Default)]
pub struct SessionStore;

#[derive(Debug, Error)]
pub enum SessionError {
    #[error("draft id must contain only ASCII letters, digits, '-' or '_'")]
    InvalidDraftId,
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
    #[error("atomic session persist failed: {0}")]
    Persist(String),
    #[error("document operation failed: {0}")]
    Document(String),
}

impl SessionStore {
    pub fn save_metadata(&self, app_data: &Path, value: &Value) -> Result<(), SessionError> {
        let directory = app_data.join(SESSION_DIRECTORY);
        std::fs::create_dir_all(&directory)?;
        let mut temporary = NamedTempFile::new_in(&directory)?;
        serde_json::to_writer_pretty(temporary.as_file_mut(), value)?;
        temporary.as_file().sync_all()?;
        replace_file(temporary, &directory.join(SESSION_FILE))?;
        sync_directory(&directory)?;
        Ok(())
    }

    pub fn load_metadata(&self, app_data: &Path) -> Result<Option<Value>, SessionError> {
        let path = app_data.join(SESSION_DIRECTORY).join(SESSION_FILE);
        if !path.exists() {
            return Ok(None);
        }
        Ok(Some(serde_json::from_reader(BufReader::new(File::open(
            path,
        )?))?))
    }

    pub fn save_draft(
        &self,
        app_data: &Path,
        draft_id: &str,
        document_id: &str,
        documents: &DocumentManager,
    ) -> Result<Option<String>, SessionError> {
        let path = self.draft_path(app_data, draft_id)?;
        documents
            .write_draft(document_id, &path)
            .map_err(|error| SessionError::Document(error.to_string()))?;
        documents
            .disk_hash(document_id)
            .map_err(|error| SessionError::Document(error.to_string()))
    }

    pub fn restore_draft(
        &self,
        app_data: &Path,
        draft_id: &str,
        document_id: String,
        original_path: Option<&Path>,
        documents: &DocumentManager,
    ) -> Result<DocumentSnapshot, SessionError> {
        let path = self.draft_path(app_data, draft_id)?;
        documents
            .restore_draft(document_id, path, original_path)
            .map_err(|error| SessionError::Document(error.to_string()))
    }

    pub fn delete_draft(&self, app_data: &Path, draft_id: &str) -> Result<(), SessionError> {
        let path = self.draft_path(app_data, draft_id)?;
        match std::fs::remove_file(path) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(error.into()),
        }
    }

    fn draft_path(&self, app_data: &Path, draft_id: &str) -> Result<PathBuf, SessionError> {
        if draft_id.is_empty()
            || !draft_id
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-' || byte == b'_')
        {
            return Err(SessionError::InvalidDraftId);
        }
        Ok(app_data
            .join(SESSION_DIRECTORY)
            .join("drafts")
            .join(format!("{draft_id}.md")))
    }
}

fn replace_file(temporary: NamedTempFile, target: &Path) -> Result<(), SessionError> {
    #[cfg(windows)]
    if target.exists() {
        let backup = target.with_extension("json.zphyr-backup");
        std::fs::rename(target, &backup)?;
        match temporary.persist(target) {
            Ok(_) => {
                let _ = std::fs::remove_file(backup);
                return Ok(());
            }
            Err(error) => {
                let _ = std::fs::rename(&backup, target);
                return Err(SessionError::Persist(error.error.to_string()));
            }
        }
    }

    temporary
        .persist(target)
        .map(|_| ())
        .map_err(|error| SessionError::Persist(error.error.to_string()))
}

#[cfg(unix)]
fn sync_directory(directory: &Path) -> Result<(), std::io::Error> {
    File::open(directory)?.sync_all()
}

#[cfg(not(unix))]
fn sync_directory(_directory: &Path) -> Result<(), std::io::Error> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips_metadata_and_rejects_unsafe_draft_ids() {
        let directory = tempfile::tempdir().unwrap();
        let store = SessionStore;
        let value = serde_json::json!({"schemaVersion": 1, "tabs": []});
        store.save_metadata(directory.path(), &value).unwrap();
        assert_eq!(store.load_metadata(directory.path()).unwrap(), Some(value));
        assert!(matches!(
            store.draft_path(directory.path(), "../escape"),
            Err(SessionError::InvalidDraftId)
        ));
    }
}
