use blake3::Hash;
use chardetng::EncodingDetector;
use encoding_rs::Encoding;
use encoding_rs_io::DecodeReaderBytesBuilder;
use notify::{EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use ropey::Rope;
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap},
    fs::File,
    io::{BufReader, BufWriter, Read, Write},
    path::{Path, PathBuf},
    sync::{Arc, Mutex},
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter};
use tempfile::NamedTempFile;
use thiserror::Error;

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TextEdit {
    pub from_line: usize,
    pub from_utf16_column: usize,
    pub to_line: usize,
    pub to_utf16_column: usize,
    pub insert: String,
    pub revision: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentSnapshot {
    pub revision: u64,
    pub chars: usize,
    pub lines: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenDocument {
    pub document_id: String,
    pub path: String,
    pub encoding: String,
    pub bytes: u64,
    pub chars: usize,
    pub lines: usize,
    pub revision: u64,
    pub disk_hash: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentChunk {
    pub from_char: usize,
    pub to_char: usize,
    pub text: String,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DocumentAssetMetadata {
    pub width: usize,
    pub height: usize,
}

#[derive(Debug)]
struct DocumentSession {
    rope: Rope,
    revision: u64,
    path: Option<PathBuf>,
    encoding: &'static Encoding,
    disk_hash: Option<Hash>,
    last_external_hash: Option<Hash>,
}

#[derive(Default)]
pub struct DocumentManager {
    sessions: Arc<Mutex<HashMap<String, DocumentSession>>>,
    watchers: Mutex<HashMap<String, RecommendedWatcher>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ExternalChangePayload {
    document_id: String,
    path: String,
}

#[derive(Debug, Error)]
pub enum DocumentError {
    #[error("document session not found: {0}")]
    NotFound(String),
    #[error("revision mismatch: expected {expected}, received {received}")]
    RevisionMismatch { expected: u64, received: u64 },
    #[error("invalid edit position at line {line}, UTF-16 column {column}")]
    InvalidPosition { line: usize, column: usize },
    #[error("overlapping edits in revision {0}")]
    OverlappingEdits(u64),
    #[error("document lock was poisoned")]
    Poisoned,
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error("atomic save failed: {0}")]
    Persist(String),
    #[error("document chunk size must be greater than zero")]
    EmptyChunk,
    #[error("document has no file path for resolving local assets")]
    MissingAssetBase,
    #[error("local asset must stay inside the document directory")]
    AssetOutsideDocumentDirectory,
    #[error("local asset is larger than 32 MiB")]
    AssetTooLarge,
    #[error("local asset dimensions could not be read: {0}")]
    AssetMetadata(String),
    #[error(transparent)]
    Watch(#[from] notify::Error),
}

impl DocumentManager {
    pub(crate) fn asset_base(&self, document_id: &str) -> Result<PathBuf, DocumentError> {
        let sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
        let path = sessions
            .get(document_id)
            .ok_or_else(|| DocumentError::NotFound(document_id.to_owned()))?
            .path
            .as_ref()
            .ok_or(DocumentError::MissingAssetBase)?;
        path.parent()
            .ok_or(DocumentError::MissingAssetBase)?
            .canonicalize()
            .map_err(DocumentError::from)
    }

    pub fn open(
        &self,
        document_id: String,
        path: impl AsRef<Path>,
    ) -> Result<OpenDocument, DocumentError> {
        let path = path.as_ref();
        let (encoding, disk_hash) = detect_encoding_and_hash(path)?;
        let bytes = path.metadata()?.len();
        let file = File::open(path)?;
        let mut decoded = DecodeReaderBytesBuilder::new()
            .encoding(Some(encoding))
            .bom_override(true)
            .build(file);
        let rope = Rope::from_reader(&mut decoded)?;
        let opened = OpenDocument {
            document_id: document_id.clone(),
            path: path.to_string_lossy().into_owned(),
            encoding: encoding.name().to_owned(),
            bytes,
            chars: rope.len_chars(),
            lines: rope.len_lines(),
            revision: 0,
            disk_hash: disk_hash.to_hex().to_string(),
        };

        let mut sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
        sessions.insert(
            document_id,
            DocumentSession {
                rope,
                revision: 0,
                path: Some(path.to_path_buf()),
                encoding,
                disk_hash: Some(disk_hash),
                last_external_hash: None,
            },
        );
        Ok(opened)
    }

    pub fn initialize(
        &self,
        document_id: String,
        content: String,
    ) -> Result<DocumentSnapshot, DocumentError> {
        let rope = Rope::from_str(&content);
        let snapshot = DocumentSnapshot {
            revision: 0,
            chars: rope.len_chars(),
            lines: rope.len_lines(),
        };
        let mut sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
        sessions.insert(
            document_id,
            DocumentSession {
                rope,
                revision: 0,
                path: None,
                encoding: encoding_rs::UTF_8,
                disk_hash: None,
                last_external_hash: None,
            },
        );
        Ok(snapshot)
    }

    pub fn read_chunk(
        &self,
        document_id: &str,
        from_char: usize,
        max_chars: usize,
    ) -> Result<DocumentChunk, DocumentError> {
        if max_chars == 0 {
            return Err(DocumentError::EmptyChunk);
        }
        let sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
        let session = sessions
            .get(document_id)
            .ok_or_else(|| DocumentError::NotFound(document_id.to_owned()))?;
        let from_char = from_char.min(session.rope.len_chars());
        let to_char = from_char
            .saturating_add(max_chars)
            .min(session.rope.len_chars());
        Ok(DocumentChunk {
            from_char,
            to_char,
            text: session.rope.slice(from_char..to_char).to_string(),
            done: to_char == session.rope.len_chars(),
        })
    }

    pub fn read_asset(
        &self,
        document_id: &str,
        source: impl AsRef<Path>,
    ) -> Result<Vec<u8>, DocumentError> {
        const MAX_ASSET_BYTES: u64 = 32 * 1024 * 1024;
        let candidate = self.resolve_asset_path(document_id, source)?;
        if candidate.metadata()?.len() > MAX_ASSET_BYTES {
            return Err(DocumentError::AssetTooLarge);
        }
        Ok(std::fs::read(candidate)?)
    }

    pub fn read_asset_metadata(
        &self,
        document_id: &str,
        source: impl AsRef<Path>,
    ) -> Result<DocumentAssetMetadata, DocumentError> {
        let candidate = self.resolve_asset_path(document_id, source)?;
        let size = imagesize::size(candidate)
            .map_err(|error| DocumentError::AssetMetadata(error.to_string()))?;
        Ok(DocumentAssetMetadata {
            width: size.width,
            height: size.height,
        })
    }

    fn resolve_asset_path(
        &self,
        document_id: &str,
        source: impl AsRef<Path>,
    ) -> Result<PathBuf, DocumentError> {
        let document_path = {
            let sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
            sessions
                .get(document_id)
                .ok_or_else(|| DocumentError::NotFound(document_id.to_owned()))?
                .path
                .clone()
                .ok_or(DocumentError::MissingAssetBase)?
        };
        let base = document_path
            .parent()
            .ok_or(DocumentError::MissingAssetBase)?
            .canonicalize()?;
        let source = source.as_ref();
        let candidate = if source.is_absolute() {
            source.to_path_buf()
        } else {
            base.join(source)
        }
        .canonicalize()?;

        if !candidate.starts_with(&base) {
            return Err(DocumentError::AssetOutsideDocumentDirectory);
        }
        Ok(candidate)
    }

    pub fn watch(
        &self,
        document_id: String,
        path: impl AsRef<Path>,
        app: AppHandle,
    ) -> Result<(), DocumentError> {
        let path = path.as_ref().to_path_buf();
        let watched_path = path.clone();
        let watched_document_id = document_id.clone();
        let sessions = Arc::clone(&self.sessions);
        let mut watcher =
            notify::recommended_watcher(move |result: notify::Result<notify::Event>| {
                let Ok(event) = result else { return };
                if !matches!(event.kind, EventKind::Modify(_) | EventKind::Create(_)) {
                    return;
                }
                if !event
                    .paths
                    .iter()
                    .any(|event_path| event_path == &watched_path)
                {
                    return;
                }

                let sessions = Arc::clone(&sessions);
                let app = app.clone();
                let path = watched_path.clone();
                let document_id = watched_document_id.clone();
                thread::spawn(move || {
                    thread::sleep(Duration::from_millis(120));
                    let Ok(hash) = hash_file(&path) else { return };
                    let should_emit = {
                        let Ok(mut sessions) = sessions.lock() else {
                            return;
                        };
                        let Some(session) = sessions.get_mut(&document_id) else {
                            return;
                        };
                        should_emit_external_change(session, hash)
                    };
                    if should_emit {
                        let _ = app.emit(
                            "document-external-change",
                            ExternalChangePayload {
                                document_id,
                                path: path.to_string_lossy().into_owned(),
                            },
                        );
                    }
                });
            })?;

        watcher.watch(
            path.parent().unwrap_or_else(|| Path::new(".")),
            RecursiveMode::NonRecursive,
        )?;
        let mut watchers = self.watchers.lock().map_err(|_| DocumentError::Poisoned)?;
        watchers.insert(document_id, watcher);
        Ok(())
    }

    pub fn unwatch(&self, document_id: &str) -> Result<(), DocumentError> {
        let mut watchers = self.watchers.lock().map_err(|_| DocumentError::Poisoned)?;
        watchers.remove(document_id);
        Ok(())
    }

    pub fn close(&self, document_id: &str) -> Result<(), DocumentError> {
        self.unwatch(document_id)?;
        let mut sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
        sessions
            .remove(document_id)
            .ok_or_else(|| DocumentError::NotFound(document_id.to_owned()))?;
        Ok(())
    }

    pub(crate) fn write_draft(
        &self,
        document_id: &str,
        path: impl AsRef<Path>,
    ) -> Result<(), DocumentError> {
        let rope = {
            let sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
            sessions
                .get(document_id)
                .ok_or_else(|| DocumentError::NotFound(document_id.to_owned()))?
                .rope
                .clone()
        };
        write_rope_atomic(&rope, path.as_ref())
    }

    pub(crate) fn restore_draft(
        &self,
        document_id: String,
        path: impl AsRef<Path>,
        original_path: Option<&Path>,
    ) -> Result<DocumentSnapshot, DocumentError> {
        let mut reader = BufReader::new(File::open(path)?);
        let rope = Rope::from_reader(&mut reader)?;
        let snapshot = DocumentSnapshot {
            revision: 0,
            chars: rope.len_chars(),
            lines: rope.len_lines(),
        };
        let restored_path = original_path.and_then(|path| path.canonicalize().ok());
        let disk_hash = restored_path
            .as_deref()
            .and_then(|path| hash_file(path).ok());
        self.sessions
            .lock()
            .map_err(|_| DocumentError::Poisoned)?
            .insert(
                document_id,
                DocumentSession {
                    rope,
                    revision: 0,
                    path: restored_path,
                    encoding: encoding_rs::UTF_8,
                    disk_hash,
                    last_external_hash: None,
                },
            );
        Ok(snapshot)
    }

    pub(crate) fn disk_hash(&self, document_id: &str) -> Result<Option<String>, DocumentError> {
        let sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
        let session = sessions
            .get(document_id)
            .ok_or_else(|| DocumentError::NotFound(document_id.to_owned()))?;
        Ok(session.disk_hash.map(|hash| hash.to_hex().to_string()))
    }

    pub fn apply_edits(
        &self,
        document_id: &str,
        edits: Vec<TextEdit>,
    ) -> Result<u64, DocumentError> {
        let mut sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
        let session = sessions
            .get_mut(document_id)
            .ok_or_else(|| DocumentError::NotFound(document_id.to_owned()))?;

        let mut revisions: BTreeMap<u64, Vec<TextEdit>> = BTreeMap::new();
        for edit in edits {
            revisions.entry(edit.revision).or_default().push(edit);
        }

        for (revision, revision_edits) in revisions {
            let expected = session.revision + 1;
            if revision != expected {
                return Err(DocumentError::RevisionMismatch {
                    expected,
                    received: revision,
                });
            }
            apply_revision(&mut session.rope, revision, revision_edits)?;
            session.revision = revision;
        }

        Ok(session.revision)
    }

    pub fn snapshot(&self, document_id: &str) -> Result<DocumentSnapshot, DocumentError> {
        let sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
        let session = sessions
            .get(document_id)
            .ok_or_else(|| DocumentError::NotFound(document_id.to_owned()))?;
        Ok(DocumentSnapshot {
            revision: session.revision,
            chars: session.rope.len_chars(),
            lines: session.rope.len_lines(),
        })
    }

    pub fn relocate_path(
        &self,
        document_id: &str,
        old_path: impl AsRef<Path>,
        new_path: impl AsRef<Path>,
    ) -> Result<Option<String>, DocumentError> {
        let current_path = {
            let sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
            sessions
                .get(document_id)
                .ok_or_else(|| DocumentError::NotFound(document_id.to_owned()))?
                .path
                .clone()
        };
        let Some(current_path) = current_path else {
            return Ok(None);
        };
        let Ok(relative) = current_path.strip_prefix(old_path.as_ref()) else {
            return Ok(None);
        };
        let relocated = new_path.as_ref().join(relative).canonicalize()?;
        let disk_hash = hash_file(&relocated)?;
        let mut sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
        let session = sessions
            .get_mut(document_id)
            .ok_or_else(|| DocumentError::NotFound(document_id.to_owned()))?;
        if session.path.as_ref() != Some(&current_path) {
            return Ok(None);
        }
        session.path = Some(relocated.clone());
        session.disk_hash = Some(disk_hash);
        session.last_external_hash = None;
        Ok(Some(relocated.to_string_lossy().into_owned()))
    }

    pub fn save_atomic(
        &self,
        document_id: &str,
        path: impl AsRef<Path>,
    ) -> Result<(), DocumentError> {
        let rope = {
            let sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
            sessions
                .get(document_id)
                .ok_or_else(|| DocumentError::NotFound(document_id.to_owned()))?
                .rope
                .clone()
        };
        let path = path.as_ref();
        let parent = path.parent().unwrap_or_else(|| Path::new("."));
        let mut temporary = NamedTempFile::new_in(parent)?;
        {
            let mut writer = BufWriter::new(temporary.as_file_mut());
            rope.write_to(&mut writer)?;
            writer.flush()?;
        }
        temporary.as_file().sync_all()?;
        replace_file(temporary, path)?;
        sync_parent_directory(parent)?;
        let disk_hash = hash_file(path)?;

        let mut sessions = self.sessions.lock().map_err(|_| DocumentError::Poisoned)?;
        if let Some(session) = sessions.get_mut(document_id) {
            session.path = Some(path.to_path_buf());
            session.encoding = encoding_rs::UTF_8;
            session.disk_hash = Some(disk_hash);
            session.last_external_hash = None;
        }
        Ok(())
    }
}

fn detect_encoding_and_hash(path: &Path) -> Result<(&'static Encoding, Hash), DocumentError> {
    const BUFFER_SIZE: usize = 64 * 1024;
    const DETECTION_LIMIT: u64 = 1024 * 1024;

    let file = File::open(path)?;
    let mut reader = BufReader::new(file);
    let mut detector = EncodingDetector::new();
    let mut hasher = blake3::Hasher::new();
    let mut buffer = vec![0_u8; BUFFER_SIZE];
    let mut detection_bytes = 0_u64;

    loop {
        let read = reader.read(&mut buffer)?;
        if read == 0 {
            detector.feed(&[], true);
            break;
        }
        hasher.update(&buffer[..read]);
        if detection_bytes < DETECTION_LIMIT {
            let remaining = (DETECTION_LIMIT - detection_bytes) as usize;
            let sample = read.min(remaining);
            detector.feed(&buffer[..sample], false);
            detection_bytes += sample as u64;
        }
    }

    Ok((detector.guess(None, true), hasher.finalize()))
}

fn hash_file(path: &Path) -> Result<Hash, DocumentError> {
    const BUFFER_SIZE: usize = 64 * 1024;
    let mut reader = BufReader::new(File::open(path)?);
    let mut hasher = blake3::Hasher::new();
    let mut buffer = vec![0_u8; BUFFER_SIZE];
    loop {
        let read = reader.read(&mut buffer)?;
        if read == 0 {
            return Ok(hasher.finalize());
        }
        hasher.update(&buffer[..read]);
    }
}

fn should_emit_external_change(session: &mut DocumentSession, hash: Hash) -> bool {
    if session.disk_hash == Some(hash) || session.last_external_hash == Some(hash) {
        return false;
    }
    session.last_external_hash = Some(hash);
    true
}

#[derive(Debug)]
struct ResolvedEdit {
    from: usize,
    to: usize,
    insert: String,
}

fn apply_revision(
    rope: &mut Rope,
    revision: u64,
    edits: Vec<TextEdit>,
) -> Result<(), DocumentError> {
    let mut resolved = edits
        .into_iter()
        .map(|edit| {
            let from = utf16_position_to_char(rope, edit.from_line, edit.from_utf16_column)?;
            let to = utf16_position_to_char(rope, edit.to_line, edit.to_utf16_column)?;
            Ok(ResolvedEdit {
                from,
                to,
                insert: edit.insert,
            })
        })
        .collect::<Result<Vec<_>, DocumentError>>()?;

    resolved.sort_by(|a, b| b.from.cmp(&a.from).then_with(|| b.to.cmp(&a.to)));
    for pair in resolved.windows(2) {
        if pair[1].to > pair[0].from {
            return Err(DocumentError::OverlappingEdits(revision));
        }
    }

    for edit in resolved {
        rope.remove(edit.from..edit.to);
        rope.insert(edit.from, &edit.insert);
    }
    Ok(())
}

fn utf16_position_to_char(
    rope: &Rope,
    line: usize,
    utf16_column: usize,
) -> Result<usize, DocumentError> {
    if line >= rope.len_lines() {
        return Err(DocumentError::InvalidPosition {
            line,
            column: utf16_column,
        });
    }

    let line_slice = rope.line(line);
    let mut consumed_utf16 = 0;
    let mut char_column = 0;
    for character in line_slice.chars() {
        if consumed_utf16 == utf16_column {
            return Ok(rope.line_to_char(line) + char_column);
        }
        let width = character.len_utf16();
        if consumed_utf16 + width > utf16_column {
            return Err(DocumentError::InvalidPosition {
                line,
                column: utf16_column,
            });
        }
        consumed_utf16 += width;
        char_column += 1;
    }

    if consumed_utf16 == utf16_column {
        Ok(rope.line_to_char(line) + char_column)
    } else {
        Err(DocumentError::InvalidPosition {
            line,
            column: utf16_column,
        })
    }
}

fn replace_file(temporary: NamedTempFile, target: &Path) -> Result<(), DocumentError> {
    #[cfg(windows)]
    if target.exists() {
        let backup = backup_path(target);
        std::fs::rename(target, &backup)?;
        match temporary.persist(target) {
            Ok(_) => {
                let _ = std::fs::remove_file(backup);
                return Ok(());
            }
            Err(error) => {
                let _ = std::fs::rename(&backup, target);
                return Err(DocumentError::Persist(error.error.to_string()));
            }
        }
    }

    temporary
        .persist(target)
        .map(|_| ())
        .map_err(|error| DocumentError::Persist(error.error.to_string()))
}

fn write_rope_atomic(rope: &Rope, path: &Path) -> Result<(), DocumentError> {
    let parent = path.parent().unwrap_or_else(|| Path::new("."));
    std::fs::create_dir_all(parent)?;
    let mut temporary = NamedTempFile::new_in(parent)?;
    {
        let mut writer = BufWriter::new(temporary.as_file_mut());
        rope.write_to(&mut writer)?;
        writer.flush()?;
    }
    temporary.as_file().sync_all()?;
    replace_file(temporary, path)?;
    sync_parent_directory(parent)
}

#[cfg(windows)]
fn backup_path(target: &Path) -> PathBuf {
    let mut backup = target.as_os_str().to_owned();
    backup.push(".zphyr-backup");
    PathBuf::from(backup)
}

#[cfg(unix)]
fn sync_parent_directory(parent: &Path) -> Result<(), DocumentError> {
    File::open(parent)?.sync_all()?;
    Ok(())
}

#[cfg(not(unix))]
fn sync_parent_directory(_parent: &Path) -> Result<(), DocumentError> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn applies_utf16_edits_across_cjk_and_emoji() {
        let manager = DocumentManager::default();
        manager
            .initialize("test".into(), "中文😀abc\nnext".into())
            .unwrap();
        manager
            .apply_edits(
                "test",
                vec![TextEdit {
                    from_line: 0,
                    from_utf16_column: 2,
                    to_line: 0,
                    to_utf16_column: 4,
                    insert: "🎉".into(),
                    revision: 1,
                }],
            )
            .unwrap();

        let sessions = manager.sessions.lock().unwrap();
        assert_eq!(sessions["test"].rope.to_string(), "中文🎉abc\nnext");
    }

    #[test]
    fn rejects_a_position_inside_a_surrogate_pair() {
        let rope = Rope::from_str("😀");
        assert!(utf16_position_to_char(&rope, 0, 1).is_err());
    }

    #[test]
    fn rejects_revision_gaps() {
        let manager = DocumentManager::default();
        manager.initialize("test".into(), "abc".into()).unwrap();
        let error = manager
            .apply_edits(
                "test",
                vec![TextEdit {
                    from_line: 0,
                    from_utf16_column: 0,
                    to_line: 0,
                    to_utf16_column: 0,
                    insert: "x".into(),
                    revision: 2,
                }],
            )
            .unwrap_err();
        assert!(matches!(error, DocumentError::RevisionMismatch { .. }));
    }

    #[test]
    fn opens_and_reads_a_utf8_document_in_chunks() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("chunked.md");
        std::fs::write(&path, "标题😀\n第二行").unwrap();
        let manager = DocumentManager::default();
        let opened = manager.open("file".into(), &path).unwrap();
        assert_eq!(opened.encoding, "UTF-8");

        let first = manager.read_chunk("file", 0, 3).unwrap();
        let second = manager.read_chunk("file", first.to_char, 100).unwrap();
        assert_eq!(first.text, "标题😀");
        assert_eq!(second.text, "\n第二行");
        assert!(second.done);
    }

    #[test]
    fn writes_and_restores_an_atomic_draft_then_closes_the_session() {
        let directory = tempfile::tempdir().unwrap();
        let draft = directory.path().join("drafts").join("draft.md");
        let manager = DocumentManager::default();
        manager
            .initialize("source".into(), "草稿😀".into())
            .unwrap();
        manager.write_draft("source", &draft).unwrap();
        manager
            .restore_draft("restored".into(), &draft, None)
            .unwrap();
        assert_eq!(
            manager.read_chunk("restored", 0, 100).unwrap().text,
            "草稿😀"
        );
        manager.close("source").unwrap();
        assert!(matches!(
            manager.snapshot("source"),
            Err(DocumentError::NotFound(_))
        ));
    }

    #[test]
    fn detects_and_decodes_gbk() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path().join("gbk.md");
        let (encoded, _, _) = encoding_rs::GBK.encode("中文内容");
        std::fs::write(&path, encoded).unwrap();
        let manager = DocumentManager::default();
        let opened = manager.open("gbk".into(), &path).unwrap();
        let chunk = manager.read_chunk("gbk", 0, 100).unwrap();
        assert_eq!(opened.encoding, "GBK");
        assert_eq!(chunk.text, "中文内容");
    }

    #[test]
    fn deduplicates_external_change_hashes() {
        let original = blake3::hash(b"original");
        let changed = blake3::hash(b"changed");
        let mut session = DocumentSession {
            rope: Rope::from_str("original"),
            revision: 0,
            path: None,
            encoding: encoding_rs::UTF_8,
            disk_hash: Some(original),
            last_external_hash: None,
        };

        assert!(!should_emit_external_change(&mut session, original));
        assert!(should_emit_external_change(&mut session, changed));
        assert!(!should_emit_external_change(&mut session, changed));
    }

    #[test]
    fn reads_assets_relative_to_the_open_document() {
        let directory = tempfile::tempdir().unwrap();
        let markdown = directory.path().join("note.md");
        let images = directory.path().join("images");
        std::fs::create_dir(&images).unwrap();
        std::fs::write(&markdown, "![pixel](images/pixel.png)").unwrap();
        std::fs::write(images.join("pixel.png"), [1_u8, 2, 3, 4]).unwrap();

        let manager = DocumentManager::default();
        manager.open("file".into(), markdown).unwrap();
        assert_eq!(
            manager.read_asset("file", "images/pixel.png").unwrap(),
            [1, 2, 3, 4]
        );
    }

    #[test]
    fn rejects_assets_outside_the_document_directory() {
        let root = tempfile::tempdir().unwrap();
        let document_directory = root.path().join("docs");
        std::fs::create_dir(&document_directory).unwrap();
        let markdown = document_directory.join("note.md");
        std::fs::write(&markdown, "![secret](../secret.png)").unwrap();
        std::fs::write(root.path().join("secret.png"), [1_u8]).unwrap();

        let manager = DocumentManager::default();
        manager.open("file".into(), markdown).unwrap();
        assert!(matches!(
            manager.read_asset("file", "../secret.png"),
            Err(DocumentError::AssetOutsideDocumentDirectory)
        ));
    }

    #[test]
    fn relocates_an_active_document_with_its_parent_without_replacing_the_rope() {
        let directory = tempfile::tempdir().unwrap();
        let original_parent = directory.path().join("before");
        let renamed_parent = directory.path().join("after");
        std::fs::create_dir(&original_parent).unwrap();
        let original = original_parent.join("note.md");
        std::fs::write(&original, "before").unwrap();
        let manager = DocumentManager::default();
        manager.open("file".into(), &original).unwrap();
        manager
            .apply_edits(
                "file",
                vec![TextEdit {
                    from_line: 0,
                    from_utf16_column: 0,
                    to_line: 0,
                    to_utf16_column: 6,
                    insert: "unsaved".into(),
                    revision: 1,
                }],
            )
            .unwrap();
        std::fs::rename(&original_parent, &renamed_parent).unwrap();

        let relocated = manager
            .relocate_path("file", &original_parent, &renamed_parent)
            .unwrap()
            .unwrap();
        let sessions = manager.sessions.lock().unwrap();
        let canonical_renamed = renamed_parent.join("note.md").canonicalize().unwrap();
        assert_eq!(
            sessions["file"].path.as_deref(),
            Some(canonical_renamed.as_path())
        );
        assert_eq!(relocated, canonical_renamed.to_string_lossy());
        assert_eq!(sessions["file"].rope.to_string(), "unsaved");
    }
}
