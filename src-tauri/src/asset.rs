use crate::document::DocumentManager;
use percent_encoding::percent_decode_str;
use reqwest::{blocking::Client, redirect::Policy, Url};
use serde::Serialize;
use std::{
    collections::{HashMap, VecDeque},
    ffi::OsStr,
    fs::{self, File},
    io::{Read, Write},
    path::{Component, Path, PathBuf},
    process::Command,
    sync::{
        atomic::{AtomicU64, Ordering},
        Mutex,
    },
    time::Duration,
};
use tempfile::NamedTempFile;
use thiserror::Error;

const MAX_ASSET_BYTES: usize = 32 * 1024 * 1024;
const MAX_IMAGE_DIMENSION: usize = 32_768;
const MAX_IMAGE_PIXELS: usize = 100_000_000;
const MAX_ASSET_HISTORY: usize = 128;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AssetMutation {
    pub operation_id: Option<String>,
    pub markdown_path: String,
}

#[derive(Debug, Clone)]
struct AssetClipboard {
    path: PathBuf,
    cut: bool,
}

#[derive(Debug)]
enum AssetOperationKind {
    Copy {
        path: PathBuf,
        bytes: Vec<u8>,
    },
    Move {
        from: PathBuf,
        to: PathBuf,
        digest: blake3::Hash,
    },
}

#[derive(Debug)]
struct AssetOperation {
    kind: AssetOperationKind,
    applied: bool,
}

#[derive(Debug, Default)]
struct AssetHistory {
    operations: HashMap<String, AssetOperation>,
    order: VecDeque<String>,
}

pub struct AssetService {
    clipboard: Mutex<Option<AssetClipboard>>,
    history: Mutex<AssetHistory>,
    next_id: AtomicU64,
}

impl Default for AssetService {
    fn default() -> Self {
        Self {
            clipboard: Mutex::new(None),
            history: Mutex::new(AssetHistory::default()),
            next_id: AtomicU64::new(1),
        }
    }
}

#[derive(Debug, Error)]
pub enum AssetError {
    #[error("asset source must stay inside the document directory")]
    OutsideDocument,
    #[error("asset path contains an invalid component")]
    InvalidPath,
    #[error("asset file name is invalid")]
    InvalidName,
    #[error("asset is larger than 32 MiB")]
    TooLarge,
    #[error("remote image URL must use http or https")]
    InvalidRemoteUrl,
    #[error("remote server returned {0}")]
    RemoteStatus(reqwest::StatusCode),
    #[error("remote response is not a supported image MIME type")]
    InvalidMime,
    #[error("asset is not a supported raster image")]
    UnsupportedImage,
    #[error("image dimensions exceed the safety limit")]
    InvalidDimensions,
    #[error("asset clipboard is empty")]
    EmptyClipboard,
    #[error("asset operation was not found")]
    OperationNotFound,
    #[error("asset operation is already in the requested state")]
    OperationState,
    #[error("asset target changed outside zphyr")]
    TargetConflict,
    #[error("asset service lock was poisoned")]
    Poisoned,
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Http(#[from] reqwest::Error),
    #[error("atomic asset write failed: {0}")]
    Persist(String),
    #[error("document asset context is unavailable: {0}")]
    Document(String),
}

impl AssetService {
    pub fn import_file(
        &self,
        documents: &DocumentManager,
        document_id: &str,
        source: &str,
    ) -> Result<AssetMutation, AssetError> {
        let base = document_base(documents, document_id)?;
        let source_path = PathBuf::from(source).canonicalize()?;
        if !source_path.is_file() {
            return Err(AssetError::InvalidPath);
        }
        let bytes = read_bounded(&source_path)?;
        let requested = source_path.file_name().ok_or(AssetError::InvalidName)?;
        let name = validated_image_name(requested, &bytes)?;
        self.write_import(base, bytes, &name)
    }

    pub fn import_bytes(
        &self,
        documents: &DocumentManager,
        document_id: &str,
        bytes: Vec<u8>,
        file_name: &str,
    ) -> Result<AssetMutation, AssetError> {
        if bytes.len() > MAX_ASSET_BYTES {
            return Err(AssetError::TooLarge);
        }
        let base = document_base(documents, document_id)?;
        let name = validated_image_name(OsStr::new(file_name), &bytes)?;
        self.write_import(base, bytes, &name)
    }

    pub fn reveal(
        &self,
        documents: &DocumentManager,
        document_id: &str,
        source: &str,
    ) -> Result<(), AssetError> {
        let base = document_base(documents, document_id)?;
        let path = resolve_existing(&base, source)?;
        reveal_in_file_manager(&path)?;
        Ok(())
    }

    pub fn copy_to_assets(
        &self,
        documents: &DocumentManager,
        document_id: &str,
        source: &str,
    ) -> Result<AssetMutation, AssetError> {
        let base = document_base(documents, document_id)?;
        let assets = ensure_directory(&base, Path::new("assets"))?;
        let (bytes, requested_name) = if is_remote(source) {
            download_remote_image(source)?
        } else {
            let source_path = resolve_existing(&base, source)?;
            if source_path.parent() == Some(assets.as_path()) {
                return Ok(AssetMutation {
                    operation_id: None,
                    markdown_path: markdown_path(&base, &source_path)?,
                });
            }
            let name = source_path
                .file_name()
                .ok_or(AssetError::InvalidName)?
                .to_owned();
            (read_bounded(&source_path)?, name)
        };
        let name = validated_image_name(&requested_name, &bytes)?;
        let target = unique_target(&assets, &name)?;
        atomic_write(&target, &bytes)?;
        self.record_copy(base, target, bytes)
    }

    pub fn rename(
        &self,
        documents: &DocumentManager,
        document_id: &str,
        source: &str,
        new_name: &str,
    ) -> Result<AssetMutation, AssetError> {
        validate_name(OsStr::new(new_name))?;
        let base = document_base(documents, document_id)?;
        let from = resolve_existing(&base, source)?;
        let bytes = read_bounded(&from)?;
        validated_image_name(OsStr::new(new_name), &bytes)?;
        let to = from.parent().ok_or(AssetError::InvalidPath)?.join(new_name);
        move_path(&from, &to)?;
        self.record_move(base, from, to)
    }

    pub fn move_to(
        &self,
        documents: &DocumentManager,
        document_id: &str,
        source: &str,
        directory: &str,
    ) -> Result<AssetMutation, AssetError> {
        let base = document_base(documents, document_id)?;
        let from = resolve_existing(&base, source)?;
        let target_directory = ensure_directory(&base, Path::new(directory))?;
        let name = from.file_name().ok_or(AssetError::InvalidName)?;
        let to = unique_target(&target_directory, name)?;
        move_path(&from, &to)?;
        self.record_move(base, from, to)
    }

    pub fn set_clipboard(
        &self,
        documents: &DocumentManager,
        document_id: &str,
        source: &str,
        cut: bool,
    ) -> Result<(), AssetError> {
        let base = document_base(documents, document_id)?;
        let path = resolve_existing(&base, source)?;
        *self.clipboard.lock().map_err(|_| AssetError::Poisoned)? =
            Some(AssetClipboard { path, cut });
        Ok(())
    }

    pub fn paste_to_assets(
        &self,
        documents: &DocumentManager,
        document_id: &str,
    ) -> Result<AssetMutation, AssetError> {
        let clipboard = self
            .clipboard
            .lock()
            .map_err(|_| AssetError::Poisoned)?
            .clone()
            .ok_or(AssetError::EmptyClipboard)?;
        let base = document_base(documents, document_id)?;
        let bytes = read_bounded(&clipboard.path)?;
        let name = clipboard.path.file_name().ok_or(AssetError::InvalidName)?;
        let assets = ensure_directory(&base, Path::new("assets"))?;
        let target = unique_target(&assets, name)?;

        if clipboard.cut {
            atomic_write(&target, &bytes)?;
            if let Err(error) = fs::remove_file(&clipboard.path) {
                let _ = fs::remove_file(&target);
                return Err(error.into());
            }
            *self.clipboard.lock().map_err(|_| AssetError::Poisoned)? = None;
            self.record_move(base, clipboard.path, target)
        } else {
            atomic_write(&target, &bytes)?;
            self.record_copy(base, target, bytes)
        }
    }

    pub fn undo(&self, operation_id: &str) -> Result<(), AssetError> {
        let mut history = self.history.lock().map_err(|_| AssetError::Poisoned)?;
        let operation = history
            .operations
            .get_mut(operation_id)
            .ok_or(AssetError::OperationNotFound)?;
        if !operation.applied {
            return Err(AssetError::OperationState);
        }
        match &operation.kind {
            AssetOperationKind::Copy { path, bytes } => {
                if read_bounded(path)?.as_slice() != bytes.as_slice() {
                    return Err(AssetError::TargetConflict);
                }
                remove_target(path)?;
            }
            AssetOperationKind::Move { from, to, digest } => {
                ensure_digest(to, digest)?;
                move_path(to, from)?;
            }
        }
        operation.applied = false;
        Ok(())
    }

    pub fn redo(&self, operation_id: &str) -> Result<(), AssetError> {
        let mut history = self.history.lock().map_err(|_| AssetError::Poisoned)?;
        let operation = history
            .operations
            .get_mut(operation_id)
            .ok_or(AssetError::OperationNotFound)?;
        if operation.applied {
            return Err(AssetError::OperationState);
        }
        match &operation.kind {
            AssetOperationKind::Copy { path, bytes } => atomic_write(path, bytes)?,
            AssetOperationKind::Move { from, to, digest } => {
                ensure_digest(from, digest)?;
                move_path(from, to)?;
            }
        }
        operation.applied = true;
        Ok(())
    }

    fn record_copy(
        &self,
        base: PathBuf,
        path: PathBuf,
        bytes: Vec<u8>,
    ) -> Result<AssetMutation, AssetError> {
        let operation_id = self.next_operation_id();
        let markdown_path = markdown_path(&base, &path)?;
        if let Err(error) = self.record_operation(
            operation_id.clone(),
            AssetOperation {
                kind: AssetOperationKind::Copy {
                    path: path.clone(),
                    bytes,
                },
                applied: true,
            },
        ) {
            let _ = remove_target(&path);
            return Err(error);
        }
        Ok(AssetMutation {
            operation_id: Some(operation_id),
            markdown_path,
        })
    }

    fn record_move(
        &self,
        base: PathBuf,
        from: PathBuf,
        to: PathBuf,
    ) -> Result<AssetMutation, AssetError> {
        let operation_id = self.next_operation_id();
        let markdown_path = markdown_path(&base, &to)?;
        let digest = blake3::hash(&read_bounded(&to)?);
        if let Err(error) = self.record_operation(
            operation_id.clone(),
            AssetOperation {
                kind: AssetOperationKind::Move {
                    from: from.clone(),
                    to: to.clone(),
                    digest,
                },
                applied: true,
            },
        ) {
            let _ = move_path(&to, &from);
            return Err(error);
        }
        Ok(AssetMutation {
            operation_id: Some(operation_id),
            markdown_path,
        })
    }

    fn next_operation_id(&self) -> String {
        format!("asset-{}", self.next_id.fetch_add(1, Ordering::Relaxed))
    }

    fn record_operation(
        &self,
        operation_id: String,
        operation: AssetOperation,
    ) -> Result<(), AssetError> {
        let mut history = self.history.lock().map_err(|_| AssetError::Poisoned)?;
        history.operations.insert(operation_id.clone(), operation);
        history.order.push_back(operation_id);
        while history.order.len() > MAX_ASSET_HISTORY {
            if let Some(oldest) = history.order.pop_front() {
                history.operations.remove(&oldest);
            }
        }
        Ok(())
    }

    fn write_import(
        &self,
        base: PathBuf,
        bytes: Vec<u8>,
        name: &OsStr,
    ) -> Result<AssetMutation, AssetError> {
        let assets = ensure_directory(&base, Path::new("assets"))?;
        let target = unique_target(&assets, name)?;
        atomic_write(&target, &bytes)?;
        self.record_copy(base, target, bytes)
    }
}

fn document_base(documents: &DocumentManager, document_id: &str) -> Result<PathBuf, AssetError> {
    documents
        .asset_base(document_id)
        .map_err(|error| AssetError::Document(error.to_string()))
}

fn resolve_existing(base: &Path, source: &str) -> Result<PathBuf, AssetError> {
    let source = source.trim().trim_start_matches('<').trim_end_matches('>');
    if is_remote(source) {
        return Err(AssetError::InvalidPath);
    }
    let without_suffix = source.split(['?', '#']).next().unwrap_or(source);
    let decoded = percent_decode_str(without_suffix).decode_utf8_lossy();
    let source_path = if decoded.starts_with("file:") {
        Url::parse(&decoded)
            .map_err(|_| AssetError::InvalidPath)?
            .to_file_path()
            .map_err(|_| AssetError::InvalidPath)?
    } else {
        let path = PathBuf::from(decoded.as_ref());
        if path.is_absolute() {
            path
        } else {
            base.join(path)
        }
    };
    let canonical = source_path.canonicalize()?;
    if !canonical.starts_with(base) || !canonical.is_file() {
        return Err(AssetError::OutsideDocument);
    }
    if canonical.metadata()?.len() > MAX_ASSET_BYTES as u64 {
        return Err(AssetError::TooLarge);
    }
    Ok(canonical)
}

fn ensure_directory(base: &Path, relative: &Path) -> Result<PathBuf, AssetError> {
    if relative.is_absolute()
        || relative
            .components()
            .any(|component| !matches!(component, Component::Normal(_) | Component::CurDir))
    {
        return Err(AssetError::InvalidPath);
    }
    let path = base.join(relative);
    fs::create_dir_all(&path)?;
    let canonical = path.canonicalize()?;
    if !canonical.starts_with(base) {
        return Err(AssetError::OutsideDocument);
    }
    Ok(canonical)
}

fn validate_name(name: &OsStr) -> Result<(), AssetError> {
    let path = Path::new(name);
    if name.is_empty()
        || path.components().count() != 1
        || !matches!(path.components().next(), Some(Component::Normal(_)))
        || name.to_string_lossy().starts_with('.')
    {
        return Err(AssetError::InvalidName);
    }
    Ok(())
}

fn unique_target(directory: &Path, name: &OsStr) -> Result<PathBuf, AssetError> {
    validate_name(name)?;
    let initial = directory.join(name);
    if !initial.exists() {
        return Ok(initial);
    }
    let path = Path::new(name);
    let stem = path
        .file_stem()
        .and_then(OsStr::to_str)
        .ok_or(AssetError::InvalidName)?;
    let extension = path.extension().and_then(OsStr::to_str);
    for index in 2..10_000 {
        let candidate_name = match extension {
            Some(extension) => format!("{stem}-{index}.{extension}"),
            None => format!("{stem}-{index}"),
        };
        let candidate = directory.join(candidate_name);
        if !candidate.exists() {
            return Ok(candidate);
        }
    }
    Err(AssetError::TargetConflict)
}

fn move_path(from: &Path, to: &Path) -> Result<(), AssetError> {
    if !from.exists() || to.exists() {
        return Err(AssetError::TargetConflict);
    }
    let parent = to.parent().ok_or(AssetError::InvalidPath)?.canonicalize()?;
    let target = parent.join(to.file_name().ok_or(AssetError::InvalidName)?);
    fs::rename(from, target)?;
    sync_parent(parent.as_path())?;
    if let Some(source_parent) = from.parent() {
        sync_parent(source_parent)?;
    }
    Ok(())
}

fn atomic_write(path: &Path, bytes: &[u8]) -> Result<(), AssetError> {
    if path.exists() {
        return Err(AssetError::TargetConflict);
    }
    let parent = path
        .parent()
        .ok_or(AssetError::InvalidPath)?
        .canonicalize()?;
    let mut temporary = NamedTempFile::new_in(&parent)?;
    temporary.write_all(bytes)?;
    temporary.as_file().sync_all()?;
    temporary
        .persist_noclobber(path)
        .map_err(|error| AssetError::Persist(error.error.to_string()))?;
    sync_parent(&parent)?;
    Ok(())
}

fn remove_target(path: &Path) -> Result<(), AssetError> {
    if !path.is_file() {
        return Err(AssetError::TargetConflict);
    }
    fs::remove_file(path)?;
    if let Some(parent) = path.parent() {
        sync_parent(parent)?;
    }
    Ok(())
}

fn ensure_digest(path: &Path, expected: &blake3::Hash) -> Result<(), AssetError> {
    if blake3::hash(&read_bounded(path)?) != *expected {
        return Err(AssetError::TargetConflict);
    }
    Ok(())
}

fn read_bounded(path: &Path) -> Result<Vec<u8>, AssetError> {
    let mut bytes = Vec::new();
    File::open(path)?
        .take((MAX_ASSET_BYTES + 1) as u64)
        .read_to_end(&mut bytes)?;
    if bytes.len() > MAX_ASSET_BYTES {
        return Err(AssetError::TooLarge);
    }
    Ok(bytes)
}

fn validated_image_name(requested: &OsStr, bytes: &[u8]) -> Result<std::ffi::OsString, AssetError> {
    validate_name(requested)?;
    let detected = detected_raster_extension(bytes).ok_or(AssetError::UnsupportedImage)?;
    let dimensions = imagesize::blob_size(bytes).map_err(|_| AssetError::UnsupportedImage)?;
    if dimensions.width == 0
        || dimensions.height == 0
        || dimensions.width > MAX_IMAGE_DIMENSION
        || dimensions.height > MAX_IMAGE_DIMENSION
        || dimensions.width.saturating_mul(dimensions.height) > MAX_IMAGE_PIXELS
    {
        return Err(AssetError::InvalidDimensions);
    }
    let path = Path::new(requested);
    let requested_extension = path.extension().and_then(OsStr::to_str).unwrap_or("");
    let extension_matches = requested_extension.eq_ignore_ascii_case(detected)
        || (detected == "jpg" && requested_extension.eq_ignore_ascii_case("jpeg"));
    if !extension_matches {
        return Err(AssetError::UnsupportedImage);
    }
    Ok(requested.to_owned())
}

fn detected_raster_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        Some("png")
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("jpg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("gif")
    } else if bytes.len() >= 12 && &bytes[..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else if bytes.starts_with(b"BM") {
        Some("bmp")
    } else if bytes.len() >= 12
        && &bytes[4..8] == b"ftyp"
        && matches!(&bytes[8..12], b"avif" | b"avis")
    {
        Some("avif")
    } else {
        None
    }
}

fn download_remote_image(source: &str) -> Result<(Vec<u8>, std::ffi::OsString), AssetError> {
    let url = Url::parse(source).map_err(|_| AssetError::InvalidRemoteUrl)?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err(AssetError::InvalidRemoteUrl);
    }
    let client = Client::builder()
        .connect_timeout(Duration::from_secs(5))
        .timeout(Duration::from_secs(12))
        .redirect(Policy::limited(3))
        .user_agent("zphyr/0.1 image-import")
        .build()?;
    let response = client.get(url).send()?;
    if !response.status().is_success() {
        return Err(AssetError::RemoteStatus(response.status()));
    }
    if response
        .content_length()
        .is_some_and(|length| length > MAX_ASSET_BYTES as u64)
    {
        return Err(AssetError::TooLarge);
    }
    let mime = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|value| value.to_str().ok())
        .and_then(|value| value.split(';').next())
        .ok_or(AssetError::InvalidMime)?;
    let extension = extension_for_mime(mime).ok_or(AssetError::InvalidMime)?;
    let final_url = response.url().clone();
    let mut bytes = Vec::new();
    response
        .take((MAX_ASSET_BYTES + 1) as u64)
        .read_to_end(&mut bytes)?;
    if bytes.len() > MAX_ASSET_BYTES {
        return Err(AssetError::TooLarge);
    }
    let stem = final_url
        .path_segments()
        .and_then(|segments| segments.filter(|segment| !segment.is_empty()).next_back())
        .and_then(|name| Path::new(name).file_stem())
        .and_then(OsStr::to_str)
        .filter(|name| validate_name(OsStr::new(name)).is_ok())
        .unwrap_or("remote-image");
    let file_name = format!("{stem}.{extension}").into();
    Ok((bytes, file_name))
}

fn extension_for_mime(mime: &str) -> Option<&'static str> {
    match mime.to_ascii_lowercase().as_str() {
        "image/png" => Some("png"),
        "image/jpeg" => Some("jpg"),
        "image/gif" => Some("gif"),
        "image/webp" => Some("webp"),
        "image/avif" => Some("avif"),
        "image/bmp" => Some("bmp"),
        _ => None,
    }
}

fn markdown_path(base: &Path, path: &Path) -> Result<String, AssetError> {
    let relative = path
        .strip_prefix(base)
        .map_err(|_| AssetError::OutsideDocument)?;
    Ok(relative
        .components()
        .filter_map(|component| match component {
            Component::Normal(value) => Some(value.to_string_lossy()),
            _ => None,
        })
        .collect::<Vec<_>>()
        .join("/"))
}

fn is_remote(source: &str) -> bool {
    let source = source.trim().trim_start_matches('<').to_ascii_lowercase();
    source.starts_with("http://") || source.starts_with("https://")
}

#[cfg(unix)]
fn sync_parent(parent: &Path) -> Result<(), std::io::Error> {
    File::open(parent)?.sync_all()
}

#[cfg(not(unix))]
fn sync_parent(_parent: &Path) -> Result<(), std::io::Error> {
    Ok(())
}

#[cfg(target_os = "macos")]
fn reveal_in_file_manager(path: &Path) -> Result<(), std::io::Error> {
    Command::new("open").arg("-R").arg(path).spawn()?;
    Ok(())
}

#[cfg(windows)]
fn reveal_in_file_manager(path: &Path) -> Result<(), std::io::Error> {
    Command::new("explorer")
        .arg(format!("/select,{}", path.display()))
        .spawn()?;
    Ok(())
}

#[cfg(all(unix, not(target_os = "macos")))]
fn reveal_in_file_manager(path: &Path) -> Result<(), std::io::Error> {
    Command::new("xdg-open")
        .arg(path.parent().unwrap_or(path))
        .spawn()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    const PIXEL_GIF: &[u8] = b"GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff\x2c\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02\x01\x44\x00\x3b";

    fn manager_with_document(directory: &Path) -> DocumentManager {
        let document = directory.join("note.md");
        fs::write(&document, "# note").unwrap();
        let manager = DocumentManager::default();
        manager.open("test".into(), document).unwrap();
        manager
    }

    #[test]
    fn copies_atomically_and_undoes_and_redoes_the_asset() {
        let directory = tempfile::tempdir().unwrap();
        fs::write(directory.path().join("source.gif"), PIXEL_GIF).unwrap();
        let documents = manager_with_document(directory.path());
        let service = AssetService::default();
        let mutation = service
            .copy_to_assets(&documents, "test", "source.gif")
            .unwrap();
        let copied = directory.path().join(&mutation.markdown_path);
        assert_eq!(fs::read(&copied).unwrap(), PIXEL_GIF);

        service
            .undo(mutation.operation_id.as_deref().unwrap())
            .unwrap();
        assert!(!copied.exists());
        service
            .redo(mutation.operation_id.as_deref().unwrap())
            .unwrap();
        assert_eq!(fs::read(copied).unwrap(), PIXEL_GIF);
    }

    #[test]
    fn imports_validated_external_and_clipboard_images() {
        let directory = tempfile::tempdir().unwrap();
        let external = tempfile::tempdir().unwrap();
        let source = external.path().join("pixel.gif");
        fs::write(&source, PIXEL_GIF).unwrap();
        let documents = manager_with_document(directory.path());
        let service = AssetService::default();

        let file = service
            .import_file(&documents, "test", source.to_str().unwrap())
            .unwrap();
        assert_eq!(
            fs::read(directory.path().join(file.markdown_path)).unwrap(),
            PIXEL_GIF
        );

        let clipboard = service
            .import_bytes(&documents, "test", PIXEL_GIF.to_vec(), "clipboard.gif")
            .unwrap();
        assert!(directory.path().join(clipboard.markdown_path).exists());
        assert!(matches!(
            service.import_bytes(
                &documents,
                "test",
                b"<svg xmlns='http://www.w3.org/2000/svg'/>".to_vec(),
                "unsafe.svg",
            ),
            Err(AssetError::UnsupportedImage)
        ));
    }

    #[test]
    fn reuses_an_asset_already_in_the_document_assets_directory() {
        let directory = tempfile::tempdir().unwrap();
        fs::create_dir(directory.path().join("assets")).unwrap();
        fs::write(directory.path().join("assets/image.png"), b"png").unwrap();
        let documents = manager_with_document(directory.path());
        let service = AssetService::default();

        let mutation = service
            .copy_to_assets(&documents, "test", "assets/image.png")
            .unwrap();

        assert_eq!(mutation.markdown_path, "assets/image.png");
        assert!(mutation.operation_id.is_none());
        assert_eq!(
            fs::read_dir(directory.path().join("assets"))
                .unwrap()
                .count(),
            1
        );
    }

    #[test]
    fn rejects_parent_and_symbolic_link_escapes() {
        let directory = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        fs::write(outside.path().join("outside.png"), b"png").unwrap();
        let documents = manager_with_document(directory.path());
        let service = AssetService::default();
        assert!(matches!(
            service.copy_to_assets(&documents, "test", "../outside.png"),
            Err(AssetError::Io(_)) | Err(AssetError::OutsideDocument)
        ));

        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(outside.path(), directory.path().join("escape")).unwrap();
            assert!(matches!(
                service.copy_to_assets(&documents, "test", "escape/outside.png"),
                Err(AssetError::OutsideDocument)
            ));
        }
    }

    #[test]
    fn move_history_keeps_markdown_paths_valid() {
        let directory = tempfile::tempdir().unwrap();
        fs::write(directory.path().join("source.png"), b"png").unwrap();
        let documents = manager_with_document(directory.path());
        let service = AssetService::default();
        let mutation = service
            .move_to(&documents, "test", "source.png", "assets")
            .unwrap();
        assert!(directory.path().join(&mutation.markdown_path).exists());
        service
            .undo(mutation.operation_id.as_deref().unwrap())
            .unwrap();
        assert!(directory.path().join("source.png").exists());
        service
            .redo(mutation.operation_id.as_deref().unwrap())
            .unwrap();
        assert!(directory.path().join(&mutation.markdown_path).exists());
    }

    #[test]
    fn remote_import_accepts_only_bounded_raster_image_types() {
        assert_eq!(extension_for_mime("image/png"), Some("png"));
        assert_eq!(extension_for_mime("image/jpeg"), Some("jpg"));
        assert_eq!(extension_for_mime("image/svg+xml"), None);
        assert_eq!(extension_for_mime("text/html"), None);
        assert!(matches!(
            download_remote_image("file:///tmp/image.png"),
            Err(AssetError::InvalidRemoteUrl)
        ));
    }
}
