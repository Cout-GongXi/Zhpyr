use serde::{Deserialize, Serialize};
use std::{
    fs::{self, File},
    io::{BufReader, Write},
    path::{Path, PathBuf},
};
use tempfile::NamedTempFile;
use thiserror::Error;
use ttf_parser::{name_id, Face};

const FONT_DIRECTORY: &str = "fonts";
const FONT_MANIFEST: &str = "fonts.json";
const MAX_FONT_BYTES: u64 = 64 * 1024 * 1024;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedFontMetadata {
    pub id: String,
    pub display_name: String,
    pub family: String,
    pub style: String,
    pub original_file_name: String,
    pub stored_file_name: String,
    pub format: String,
}

#[derive(Debug, Error)]
pub enum FontError {
    #[error("font must be a .ttf or .otf file")]
    UnsupportedFormat,
    #[error("font file is empty or larger than 64 MiB")]
    InvalidSize,
    #[error("font file is not a valid standalone TrueType/OpenType face")]
    InvalidFont,
    #[error("font id is invalid")]
    InvalidId,
    #[error("imported font was not found")]
    NotFound,
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

#[derive(Default)]
pub struct FontStore;

impl FontStore {
    pub fn import(
        &self,
        app_data: &Path,
        paths: &[String],
    ) -> Result<Vec<ImportedFontMetadata>, FontError> {
        let directory = font_directory(app_data);
        fs::create_dir_all(&directory)?;
        let mut manifest = load_manifest(&directory)?;
        let mut imported = Vec::new();

        for source in paths {
            let path = Path::new(source);
            let metadata = fs::metadata(path)?;
            if !metadata.is_file() || metadata.len() == 0 || metadata.len() > MAX_FONT_BYTES {
                return Err(FontError::InvalidSize);
            }
            let format = font_format(path)?;
            let bytes = fs::read(path)?;
            let face = Face::parse(&bytes, 0).map_err(|_| FontError::InvalidFont)?;
            let id = blake3::hash(&bytes).to_hex().to_string();

            if let Some(existing) = manifest.iter().find(|font| font.id == id) {
                imported.push(existing.clone());
                continue;
            }

            let original_file_name = path
                .file_name()
                .and_then(|value| value.to_str())
                .unwrap_or("font")
                .to_owned();
            let family = font_name(&face, name_id::TYPOGRAPHIC_FAMILY)
                .or_else(|| font_name(&face, name_id::FAMILY))
                .unwrap_or_else(|| file_stem(path));
            let style = font_name(&face, name_id::TYPOGRAPHIC_SUBFAMILY)
                .or_else(|| font_name(&face, name_id::SUBFAMILY))
                .unwrap_or_else(|| "Regular".to_owned());
            let display_name = if style.eq_ignore_ascii_case("regular") {
                family.clone()
            } else {
                format!("{family} {style}")
            };
            let stored_file_name = format!("{id}.{format}");
            let target = directory.join(&stored_file_name);
            if !target.exists() {
                let mut temporary = NamedTempFile::new_in(&directory)?;
                temporary.as_file_mut().write_all(&bytes)?;
                temporary.as_file().sync_all()?;
                match temporary.persist_noclobber(&target) {
                    Ok(_) => {}
                    Err(error) if error.error.kind() == std::io::ErrorKind::AlreadyExists => {}
                    Err(error) => return Err(FontError::Io(error.error)),
                }
            }
            let font = ImportedFontMetadata {
                id,
                display_name,
                family,
                style,
                original_file_name,
                stored_file_name,
                format: format.to_owned(),
            };
            manifest.push(font.clone());
            imported.push(font);
        }

        manifest.sort_by(|left, right| left.display_name.cmp(&right.display_name));
        save_manifest(&directory, &manifest)?;
        Ok(imported)
    }

    pub fn list(&self, app_data: &Path) -> Result<Vec<ImportedFontMetadata>, FontError> {
        let directory = font_directory(app_data);
        let mut fonts = load_manifest(&directory)?;
        fonts.retain(|font| directory.join(&font.stored_file_name).is_file());
        fonts.sort_by(|left, right| left.display_name.cmp(&right.display_name));
        Ok(fonts)
    }

    pub fn read(&self, app_data: &Path, font_id: &str) -> Result<Vec<u8>, FontError> {
        validate_id(font_id)?;
        let directory = font_directory(app_data);
        let font = load_manifest(&directory)?
            .into_iter()
            .find(|font| font.id == font_id)
            .ok_or(FontError::NotFound)?;
        Ok(fs::read(directory.join(font.stored_file_name))?)
    }

    pub fn delete(&self, app_data: &Path, font_id: &str) -> Result<(), FontError> {
        validate_id(font_id)?;
        let directory = font_directory(app_data);
        let mut fonts = load_manifest(&directory)?;
        let index = fonts.iter().position(|font| font.id == font_id).ok_or(FontError::NotFound)?;
        let font = fonts.remove(index);
        match fs::remove_file(directory.join(font.stored_file_name)) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(FontError::Io(error)),
        }
        save_manifest(&directory, &fonts)?;
        Ok(())
    }
}

fn font_directory(app_data: &Path) -> PathBuf {
    app_data.join(FONT_DIRECTORY)
}

fn font_format(path: &Path) -> Result<&'static str, FontError> {
    match path.extension().and_then(|value| value.to_str()).map(str::to_ascii_lowercase).as_deref() {
        Some("ttf") => Ok("ttf"),
        Some("otf") => Ok("otf"),
        _ => Err(FontError::UnsupportedFormat),
    }
}

fn file_stem(path: &Path) -> String {
    path.file_stem().and_then(|value| value.to_str()).unwrap_or("Imported font").to_owned()
}

fn font_name(face: &Face<'_>, id: u16) -> Option<String> {
    face.names()
        .into_iter()
        .find(|name| name.name_id == id && name.is_unicode())
        .and_then(|name| name.to_string())
        .filter(|name| !name.trim().is_empty())
}

fn validate_id(font_id: &str) -> Result<(), FontError> {
    if font_id.len() == 64 && font_id.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        Ok(())
    } else {
        Err(FontError::InvalidId)
    }
}

fn load_manifest(directory: &Path) -> Result<Vec<ImportedFontMetadata>, FontError> {
    let path = directory.join(FONT_MANIFEST);
    if !path.exists() {
        return Ok(Vec::new());
    }
    Ok(serde_json::from_reader(BufReader::new(File::open(path)?))?)
}

fn save_manifest(directory: &Path, fonts: &[ImportedFontMetadata]) -> Result<(), FontError> {
    fs::create_dir_all(directory)?;
    let mut temporary = NamedTempFile::new_in(directory)?;
    serde_json::to_writer_pretty(temporary.as_file_mut(), fonts)?;
    temporary.as_file().sync_all()?;
    let target = directory.join(FONT_MANIFEST);
    if !target.exists() {
        temporary.persist(&target).map_err(|error| FontError::Io(error.error))?;
        return Ok(());
    }
    let backup = directory.join(format!("{FONT_MANIFEST}.backup"));
    if backup.exists() {
        fs::remove_file(&backup)?;
    }
    fs::rename(&target, &backup)?;
    if let Err(error) = temporary.persist(&target) {
        let _ = fs::rename(&backup, &target);
        return Err(FontError::Io(error.error));
    }
    fs::remove_file(backup)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_invalid_font_files_and_ids() {
        let app_data = tempfile::tempdir().unwrap();
        let source = app_data.path().join("broken.ttf");
        fs::write(&source, b"not a font").unwrap();
        let store = FontStore;
        assert!(matches!(
            store.import(app_data.path(), &[source.to_string_lossy().into_owned()]),
            Err(FontError::InvalidFont)
        ));
        assert!(matches!(store.read(app_data.path(), "../font"), Err(FontError::InvalidId)));
    }

    #[test]
    fn rejects_unsupported_extensions_before_copying() {
        let app_data = tempfile::tempdir().unwrap();
        let source = app_data.path().join("font.woff2");
        fs::write(&source, b"wOF2").unwrap();
        let store = FontStore;
        assert!(matches!(
            store.import(app_data.path(), &[source.to_string_lossy().into_owned()]),
            Err(FontError::UnsupportedFormat)
        ));
        assert!(!app_data.path().join(FONT_DIRECTORY).join(FONT_MANIFEST).exists());
    }

    #[test]
    fn imports_deduplicates_reads_and_deletes_a_system_font() {
        #[cfg(target_os = "macos")]
        let source = Path::new("/System/Library/Fonts/Symbol.ttf");
        #[cfg(target_os = "windows")]
        let source = Path::new(r"C:\Windows\Fonts\arial.ttf");
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        let source = Path::new("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf");
        if !source.exists() {
            return;
        }
        let app_data = tempfile::tempdir().unwrap();
        let store = FontStore;
        let path = source.to_string_lossy().into_owned();
        let imported = store.import(app_data.path(), &[path.clone(), path]).unwrap();
        assert_eq!(imported.len(), 2);
        assert_eq!(imported[0].id, imported[1].id);
        assert_eq!(store.list(app_data.path()).unwrap().len(), 1);
        assert!(!store.read(app_data.path(), &imported[0].id).unwrap().is_empty());
        store.delete(app_data.path(), &imported[0].id).unwrap();
        assert!(store.list(app_data.path()).unwrap().is_empty());
    }
}
