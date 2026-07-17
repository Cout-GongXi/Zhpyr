use notify::{
    event::{ModifyKind, RenameMode},
    Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher,
};
use serde::Serialize;
use std::{
    collections::HashMap,
    ffi::OsStr,
    fs::{self, File, OpenOptions},
    io,
    path::{Component, Path, PathBuf},
    process::Command,
    sync::{Arc, Mutex},
};
use tauri::{AppHandle, Emitter};
use tempfile::NamedTempFile;
use thiserror::Error;

const TREE_EVENT_NAME: &str = "workspace-tree-event";
const IGNORED_NAMES: &[&str] = &[".git", "node_modules", "target"];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceRoot {
    pub path: String,
    pub name: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WorkspaceNode {
    pub name: String,
    pub path: String,
    pub parent_path: String,
    pub is_directory: bool,
    pub is_markdown: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WorkspaceTreeEvent {
    kind: &'static str,
    path: String,
    parent_path: String,
    old_path: Option<String>,
    old_parent_path: Option<String>,
    is_directory: Option<bool>,
}

struct WorkspaceSession {
    root: PathBuf,
    _watcher: Option<RecommendedWatcher>,
}

pub struct WorkspaceService {
    sessions: Mutex<HashMap<String, WorkspaceSession>>,
    trash_backend: Arc<dyn TrashBackend>,
}

trait TrashBackend: Send + Sync {
    fn delete(&self, path: &Path) -> Result<(), WorkspaceError>;
}

struct SystemTrashBackend;

impl TrashBackend for SystemTrashBackend {
    fn delete(&self, path: &Path) -> Result<(), WorkspaceError> {
        trash::delete(path).map_err(|error| WorkspaceError::System(error.to_string()))
    }
}

impl Default for WorkspaceService {
    fn default() -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            trash_backend: Arc::new(SystemTrashBackend),
        }
    }
}

#[derive(Debug, Error)]
pub enum WorkspaceError {
    #[error("workspace root is not selected")]
    RootNotSelected,
    #[error("workspace path must be a directory")]
    RootNotDirectory,
    #[error("path must stay inside the workspace root")]
    OutsideRoot,
    #[error("workspace root cannot be renamed or deleted")]
    RootMutation,
    #[error("file name must be a single visible path component")]
    InvalidName,
    #[error("target already exists")]
    AlreadyExists,
    #[error("workspace lock was poisoned")]
    Poisoned,
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Watch(#[from] notify::Error),
    #[error("system file operation failed: {0}")]
    System(String),
}

impl WorkspaceService {
    pub fn set_root(
        &self,
        window_label: &str,
        path: impl AsRef<Path>,
        app: AppHandle,
    ) -> Result<WorkspaceRoot, WorkspaceError> {
        let root = path.as_ref().canonicalize()?;
        if !root.is_dir() {
            return Err(WorkspaceError::RootNotDirectory);
        }

        let watched_root = root.clone();
        let watched_label = window_label.to_owned();
        let mut watcher = notify::recommended_watcher(move |result: notify::Result<Event>| {
            let Ok(event) = result else { return };
            emit_workspace_event(&app, &watched_label, &watched_root, event);
        })?;
        watcher.watch(&root, RecursiveMode::Recursive)?;

        self.sessions
            .lock()
            .map_err(|_| WorkspaceError::Poisoned)?
            .insert(
                window_label.to_owned(),
                WorkspaceSession {
                    root: root.clone(),
                    _watcher: Some(watcher),
                },
            );

        Ok(workspace_root_payload(&root))
    }

    pub fn list_directory(
        &self,
        window_label: &str,
        path: Option<PathBuf>,
    ) -> Result<Vec<WorkspaceNode>, WorkspaceError> {
        let root = self.root_path(window_label)?;
        let directory = match path {
            Some(path) => self.resolve_existing(&root, &path)?.1,
            None => root.clone(),
        };
        if !directory.is_dir() {
            return Err(WorkspaceError::RootNotDirectory);
        }

        let mut nodes = Vec::new();
        for entry in fs::read_dir(&directory)? {
            let entry = entry?;
            if should_ignore_entry(&entry) {
                continue;
            }
            let entry_path = entry.path();
            let Ok(canonical) = entry_path.canonicalize() else {
                continue;
            };
            if !canonical.starts_with(&root) {
                continue;
            }
            let metadata = fs::metadata(&entry_path)?;
            let name = entry.file_name().to_string_lossy().into_owned();
            nodes.push(WorkspaceNode {
                is_directory: metadata.is_dir(),
                is_markdown: metadata.is_file() && is_markdown_path(&entry_path),
                name,
                path: entry_path.to_string_lossy().into_owned(),
                parent_path: directory.to_string_lossy().into_owned(),
            });
        }
        nodes.sort_by(|left, right| {
            right
                .is_directory
                .cmp(&left.is_directory)
                .then_with(|| left.name.to_lowercase().cmp(&right.name.to_lowercase()))
                .then_with(|| left.name.cmp(&right.name))
        });
        Ok(nodes)
    }

    pub fn create_file(
        &self,
        window_label: &str,
        parent: impl AsRef<Path>,
        name: &str,
    ) -> Result<WorkspaceNode, WorkspaceError> {
        let root = self.root_path(window_label)?;
        let (_, parent) = self.resolve_existing(&root, parent.as_ref())?;
        if !parent.is_dir() {
            return Err(WorkspaceError::RootNotDirectory);
        }
        validate_name(name)?;
        let target = parent.join(name);
        if target.exists() {
            return Err(WorkspaceError::AlreadyExists);
        }
        OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&target)?;
        Ok(node_payload(&target, &parent, false))
    }

    pub fn create_directory(
        &self,
        window_label: &str,
        parent: impl AsRef<Path>,
        name: &str,
    ) -> Result<WorkspaceNode, WorkspaceError> {
        let root = self.root_path(window_label)?;
        let (_, parent) = self.resolve_existing(&root, parent.as_ref())?;
        if !parent.is_dir() {
            return Err(WorkspaceError::RootNotDirectory);
        }
        validate_name(name)?;
        let target = parent.join(name);
        if target.exists() {
            return Err(WorkspaceError::AlreadyExists);
        }
        fs::create_dir(&target)?;
        Ok(node_payload(&target, &parent, true))
    }

    pub fn rename(
        &self,
        window_label: &str,
        path: impl AsRef<Path>,
        new_name: &str,
    ) -> Result<WorkspaceNode, WorkspaceError> {
        let root = self.root_path(window_label)?;
        let (candidate, canonical) = self.resolve_existing(&root, path.as_ref())?;
        if canonical == root {
            return Err(WorkspaceError::RootMutation);
        }
        validate_name(new_name)?;
        let parent = candidate.parent().ok_or(WorkspaceError::OutsideRoot)?;
        let canonical_parent = parent.canonicalize()?;
        if !canonical_parent.starts_with(&root) {
            return Err(WorkspaceError::OutsideRoot);
        }
        let target = parent.join(new_name);
        if target.exists() {
            return Err(WorkspaceError::AlreadyExists);
        }
        let is_directory = fs::metadata(&candidate)?.is_dir();
        fs::rename(&candidate, &target)?;
        Ok(node_payload(&target, parent, is_directory))
    }

    pub fn move_entry(
        &self,
        window_label: &str,
        path: impl AsRef<Path>,
        target_directory: impl AsRef<Path>,
    ) -> Result<WorkspaceNode, WorkspaceError> {
        let root = self.root_path(window_label)?;
        let (candidate, canonical) = self.resolve_existing(&root, path.as_ref())?;
        if canonical == root {
            return Err(WorkspaceError::RootMutation);
        }
        let (_, target_directory) = self.resolve_existing(&root, target_directory.as_ref())?;
        if !target_directory.is_dir() {
            return Err(WorkspaceError::RootNotDirectory);
        }
        if target_directory == canonical || target_directory.starts_with(&canonical) {
            return Err(WorkspaceError::OutsideRoot);
        }
        let name = candidate.file_name().ok_or(WorkspaceError::InvalidName)?;
        let target = target_directory.join(name);
        if target.exists() {
            return Err(WorkspaceError::AlreadyExists);
        }
        let is_directory = canonical.is_dir();
        fs::rename(&candidate, &target)?;
        Ok(node_payload(&target, &target_directory, is_directory))
    }

    pub fn delete(&self, window_label: &str, path: impl AsRef<Path>) -> Result<(), WorkspaceError> {
        let root = self.root_path(window_label)?;
        let (candidate, canonical) = self.resolve_existing(&root, path.as_ref())?;
        if canonical == root {
            return Err(WorkspaceError::RootMutation);
        }
        self.trash_backend.delete(&candidate)?;
        Ok(())
    }

    pub fn duplicate(
        &self,
        window_label: &str,
        path: impl AsRef<Path>,
    ) -> Result<WorkspaceNode, WorkspaceError> {
        let root = self.root_path(window_label)?;
        let (candidate, canonical) = self.resolve_existing(&root, path.as_ref())?;
        if !canonical.is_file() {
            return Err(WorkspaceError::RootNotDirectory);
        }
        let parent = candidate.parent().ok_or(WorkspaceError::OutsideRoot)?;
        let target = duplicate_target(parent, &candidate)?;
        let mut source = File::open(&canonical)?;
        let mut temporary = NamedTempFile::new_in(parent)?;
        io::copy(&mut source, temporary.as_file_mut())?;
        temporary.as_file().sync_all()?;
        temporary
            .persist_noclobber(&target)
            .map_err(|error| WorkspaceError::Io(error.error))?;
        Ok(node_payload(&target, parent, false))
    }

    pub fn open_default(
        &self,
        window_label: &str,
        path: impl AsRef<Path>,
    ) -> Result<(), WorkspaceError> {
        let root = self.root_path(window_label)?;
        let (candidate, _) = self.resolve_existing(&root, path.as_ref())?;
        open_with_default_application(&candidate)?;
        Ok(())
    }

    pub fn show_properties(
        &self,
        window_label: &str,
        path: impl AsRef<Path>,
    ) -> Result<(), WorkspaceError> {
        let root = self.root_path(window_label)?;
        let (candidate, _) = self.resolve_existing(&root, path.as_ref())?;
        show_file_properties(&candidate)?;
        Ok(())
    }

    pub fn reveal(&self, window_label: &str, path: impl AsRef<Path>) -> Result<(), WorkspaceError> {
        let root = self.root_path(window_label)?;
        let (candidate, _) = self.resolve_existing(&root, path.as_ref())?;
        reveal_in_file_manager(&candidate)?;
        Ok(())
    }

    pub fn remove_window(&self, window_label: &str) {
        if let Ok(mut sessions) = self.sessions.lock() {
            sessions.remove(window_label);
        }
    }

    fn root_path(&self, window_label: &str) -> Result<PathBuf, WorkspaceError> {
        self.sessions
            .lock()
            .map_err(|_| WorkspaceError::Poisoned)?
            .get(window_label)
            .map(|session| session.root.clone())
            .ok_or(WorkspaceError::RootNotSelected)
    }

    fn resolve_existing(
        &self,
        root: &Path,
        path: &Path,
    ) -> Result<(PathBuf, PathBuf), WorkspaceError> {
        let candidate = resolve_candidate(root, path)?;
        let canonical = candidate.canonicalize()?;
        if !canonical.starts_with(root) {
            return Err(WorkspaceError::OutsideRoot);
        }
        Ok((candidate, canonical))
    }

    #[cfg(test)]
    fn set_root_for_test(&self, path: &Path) {
        self.set_root_for_label("test", path);
    }

    #[cfg(test)]
    fn with_trash_backend(trash_backend: Arc<dyn TrashBackend>) -> Self {
        Self {
            sessions: Mutex::new(HashMap::new()),
            trash_backend,
        }
    }

    #[cfg(test)]
    fn set_root_for_label(&self, label: &str, path: &Path) {
        self.sessions.lock().unwrap().insert(
            label.into(),
            WorkspaceSession {
                root: path.canonicalize().unwrap(),
                _watcher: None,
            },
        );
    }
}

fn workspace_root_payload(root: &Path) -> WorkspaceRoot {
    WorkspaceRoot {
        path: root.to_string_lossy().into_owned(),
        name: root
            .file_name()
            .unwrap_or_else(|| root.as_os_str())
            .to_string_lossy()
            .into_owned(),
    }
}

fn node_payload(path: &Path, parent: &Path, is_directory: bool) -> WorkspaceNode {
    WorkspaceNode {
        name: path
            .file_name()
            .unwrap_or_else(|| path.as_os_str())
            .to_string_lossy()
            .into_owned(),
        path: path.to_string_lossy().into_owned(),
        parent_path: parent.to_string_lossy().into_owned(),
        is_directory,
        is_markdown: !is_directory && is_markdown_path(path),
    }
}

fn resolve_candidate(root: &Path, path: &Path) -> Result<PathBuf, WorkspaceError> {
    if path.as_os_str().is_empty() {
        return Ok(root.to_path_buf());
    }
    if path.is_absolute() {
        return Ok(path.to_path_buf());
    }
    if path
        .components()
        .any(|component| !matches!(component, Component::Normal(_) | Component::CurDir))
    {
        return Err(WorkspaceError::OutsideRoot);
    }
    Ok(root.join(path))
}

fn validate_name(name: &str) -> Result<(), WorkspaceError> {
    let mut components = Path::new(name).components();
    let Some(Component::Normal(component)) = components.next() else {
        return Err(WorkspaceError::InvalidName);
    };
    if components.next().is_some() || should_ignore_name(component) {
        return Err(WorkspaceError::InvalidName);
    }
    Ok(())
}

fn is_markdown_path(path: &Path) -> bool {
    path.extension()
        .and_then(OsStr::to_str)
        .is_some_and(|extension| {
            matches!(
                extension.to_ascii_lowercase().as_str(),
                "md" | "markdown"
                    | "mdown"
                    | "txt"
                    | "text"
                    | "json"
                    | "yaml"
                    | "yml"
                    | "toml"
                    | "js"
                    | "jsx"
                    | "ts"
                    | "tsx"
                    | "vue"
                    | "html"
                    | "css"
                    | "xml"
                    | "java"
                    | "py"
                    | "c"
                    | "h"
                    | "cpp"
                    | "hpp"
                    | "rs"
                    | "go"
                    | "sql"
                    | "sh"
                    | "bash"
                    | "zsh"
            )
        })
}

fn duplicate_target(parent: &Path, source: &Path) -> Result<PathBuf, WorkspaceError> {
    let stem = source
        .file_stem()
        .and_then(OsStr::to_str)
        .ok_or(WorkspaceError::InvalidName)?;
    let extension = source.extension().and_then(OsStr::to_str);
    for index in 1..10_000 {
        let suffix = if index == 1 {
            " copy".to_owned()
        } else {
            format!(" copy {index}")
        };
        let name = match extension {
            Some(extension) => format!("{stem}{suffix}.{extension}"),
            None => format!("{stem}{suffix}"),
        };
        let target = parent.join(name);
        if !target.exists() {
            return Ok(target);
        }
    }
    Err(WorkspaceError::AlreadyExists)
}

fn should_ignore_entry(entry: &fs::DirEntry) -> bool {
    if should_ignore_name(&entry.file_name()) {
        return true;
    }
    entry
        .metadata()
        .map(|metadata| is_system_hidden(&metadata))
        .unwrap_or(true)
}

fn should_ignore_name(name: &OsStr) -> bool {
    let name = name.to_string_lossy();
    name.starts_with('.') || IGNORED_NAMES.iter().any(|ignored| name == *ignored)
}

#[cfg(target_os = "macos")]
fn is_system_hidden(metadata: &fs::Metadata) -> bool {
    use std::os::macos::fs::MetadataExt;
    const UF_HIDDEN: u32 = 0x0000_8000;
    metadata.st_flags() & UF_HIDDEN != 0
}

#[cfg(windows)]
fn is_system_hidden(metadata: &fs::Metadata) -> bool {
    use std::os::windows::fs::MetadataExt;
    const FILE_ATTRIBUTE_HIDDEN: u32 = 0x2;
    metadata.file_attributes() & FILE_ATTRIBUTE_HIDDEN != 0
}

#[cfg(not(any(target_os = "macos", windows)))]
fn is_system_hidden(_metadata: &fs::Metadata) -> bool {
    false
}

fn is_visible_event_path(root: &Path, path: &Path) -> bool {
    let Ok(relative) = path.strip_prefix(root) else {
        return false;
    };
    relative.components().all(|component| match component {
        Component::Normal(name) => !should_ignore_name(name),
        Component::CurDir => true,
        _ => false,
    })
}

fn emit_workspace_event(app: &AppHandle, window_label: &str, root: &Path, event: Event) {
    if let EventKind::Modify(ModifyKind::Name(mode)) = event.kind {
        if matches!(mode, RenameMode::Both | RenameMode::Any | RenameMode::Other)
            && event.paths.len() >= 2
        {
            emit_rename_event(app, window_label, root, &event.paths[0], &event.paths[1]);
            return;
        }
    }

    let kind = match event.kind {
        EventKind::Create(_) | EventKind::Modify(ModifyKind::Name(RenameMode::To)) => "create",
        EventKind::Remove(_) | EventKind::Modify(ModifyKind::Name(RenameMode::From)) => "remove",
        EventKind::Modify(_) => "modify",
        _ => return,
    };
    for path in event.paths {
        if !is_visible_event_path(root, &path) {
            continue;
        }
        let _ = app.emit_to(
            window_label,
            TREE_EVENT_NAME,
            tree_event_payload(kind, &path, None),
        );
    }
}

fn emit_rename_event(
    app: &AppHandle,
    window_label: &str,
    root: &Path,
    old_path: &Path,
    new_path: &Path,
) {
    let old_visible = is_visible_event_path(root, old_path);
    let new_visible = is_visible_event_path(root, new_path);
    let payload = match (old_visible, new_visible) {
        (true, true) => tree_event_payload("rename", new_path, Some(old_path)),
        (true, false) => tree_event_payload("remove", old_path, None),
        (false, true) => tree_event_payload("create", new_path, None),
        (false, false) => return,
    };
    let _ = app.emit_to(window_label, TREE_EVENT_NAME, payload);
}

fn tree_event_payload(
    kind: &'static str,
    path: &Path,
    old_path: Option<&Path>,
) -> WorkspaceTreeEvent {
    WorkspaceTreeEvent {
        kind,
        path: path.to_string_lossy().into_owned(),
        parent_path: path.parent().unwrap_or(path).to_string_lossy().into_owned(),
        old_path: old_path.map(|path| path.to_string_lossy().into_owned()),
        old_parent_path: old_path
            .map(|path| path.parent().unwrap_or(path).to_string_lossy().into_owned()),
        is_directory: fs::metadata(path).ok().map(|metadata| metadata.is_dir()),
    }
}

#[cfg(target_os = "macos")]
fn reveal_in_file_manager(path: &Path) -> Result<(), std::io::Error> {
    Command::new("open").arg("-R").arg(path).spawn()?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn open_with_default_application(path: &Path) -> Result<(), std::io::Error> {
    Command::new("open").arg(path).spawn()?;
    Ok(())
}

#[cfg(windows)]
fn open_with_default_application(path: &Path) -> Result<(), std::io::Error> {
    Command::new("cmd")
        .args(["/C", "start", ""])
        .arg(path)
        .spawn()?;
    Ok(())
}

#[cfg(all(unix, not(target_os = "macos")))]
fn open_with_default_application(path: &Path) -> Result<(), std::io::Error> {
    Command::new("xdg-open").arg(path).spawn()?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn show_file_properties(path: &Path) -> Result<(), std::io::Error> {
    Command::new("osascript")
        .args([
            "-e",
            "on run argv",
            "-e",
            "tell application \"Finder\" to open information window of (POSIX file (item 1 of argv) as alias)",
            "-e",
            "end run",
            "--",
        ])
        .arg(path)
        .spawn()?;
    Ok(())
}

#[cfg(windows)]
fn show_file_properties(path: &Path) -> Result<(), std::io::Error> {
    Command::new("powershell")
        .args([
            "-NoProfile",
            "-Command",
            "$p=$args[0];$s=New-Object -ComObject Shell.Application;$s.Namespace((Split-Path $p)).ParseName((Split-Path $p -Leaf)).InvokeVerb('properties')",
            "--",
        ])
        .arg(path)
        .spawn()?;
    Ok(())
}

#[cfg(all(unix, not(target_os = "macos")))]
fn show_file_properties(path: &Path) -> Result<(), std::io::Error> {
    reveal_in_file_manager(path)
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

    struct TestTrashBackend;

    impl TrashBackend for TestTrashBackend {
        fn delete(&self, path: &Path) -> Result<(), WorkspaceError> {
            if path.is_dir() {
                fs::remove_dir_all(path)?;
            } else {
                fs::remove_file(path)?;
            }
            Ok(())
        }
    }

    #[test]
    fn lists_one_level_and_ignores_hidden_and_generated_directories() {
        let directory = tempfile::tempdir().unwrap();
        fs::write(directory.path().join("note.md"), "# note").unwrap();
        fs::write(directory.path().join("readme.txt"), "text").unwrap();
        fs::create_dir(directory.path().join("docs")).unwrap();
        fs::create_dir(directory.path().join(".git")).unwrap();
        fs::create_dir(directory.path().join("node_modules")).unwrap();
        fs::create_dir(directory.path().join("target")).unwrap();

        let service = WorkspaceService::default();
        service.set_root_for_test(directory.path());
        let nodes = service.list_directory("test", None).unwrap();

        assert_eq!(
            nodes
                .iter()
                .map(|node| node.name.as_str())
                .collect::<Vec<_>>(),
            ["docs", "note.md", "readme.txt"]
        );
        assert!(nodes[1].is_markdown);
    }

    #[test]
    fn creates_renames_and_deletes_workspace_entries() {
        let directory = tempfile::tempdir().unwrap();
        let service = WorkspaceService::with_trash_backend(Arc::new(TestTrashBackend));
        service.set_root_for_test(directory.path());

        let folder = service
            .create_directory("test", directory.path(), "notes")
            .unwrap();
        let file = service
            .create_file("test", &folder.path, "draft.md")
            .unwrap();
        let renamed = service.rename("test", &file.path, "final.md").unwrap();
        assert!(Path::new(&renamed.path).exists());
        service.delete("test", &folder.path).unwrap();
        assert!(!Path::new(&folder.path).exists());
    }

    #[test]
    fn moves_entries_and_rejects_collisions_or_directory_cycles() {
        let directory = tempfile::tempdir().unwrap();
        let service = WorkspaceService::default();
        service.set_root_for_test(directory.path());
        let source = service
            .create_directory("test", directory.path(), "source")
            .unwrap();
        let nested = service
            .create_directory("test", &source.path, "nested")
            .unwrap();
        let target = service
            .create_directory("test", directory.path(), "destination")
            .unwrap();
        let file = service
            .create_file("test", &source.path, "note.md")
            .unwrap();
        let moved = service
            .move_entry("test", &file.path, &target.path)
            .unwrap();
        assert_eq!(moved.parent_path, target.path);
        assert!(matches!(
            service.move_entry("test", &source.path, &nested.path),
            Err(WorkspaceError::OutsideRoot)
        ));
        service
            .create_file("test", &source.path, "note.md")
            .unwrap();
        assert!(matches!(
            service.move_entry("test", source.path.to_string() + "/note.md", &target.path),
            Err(WorkspaceError::AlreadyExists)
        ));
    }

    #[test]
    fn isolates_roots_and_duplicate_names_by_window_label() {
        let first = tempfile::tempdir().unwrap();
        let second = tempfile::tempdir().unwrap();
        fs::write(first.path().join("note.md"), "first").unwrap();
        fs::write(second.path().join("note.md"), "second").unwrap();
        let service = WorkspaceService::default();
        service.set_root_for_label("zphyr-one", first.path());
        service.set_root_for_label("zphyr-two", second.path());

        let first_nodes = service.list_directory("zphyr-one", None).unwrap();
        let second_nodes = service.list_directory("zphyr-two", None).unwrap();
        assert!(Path::new(&first_nodes[0].path).starts_with(first.path().canonicalize().unwrap()));
        assert!(Path::new(&second_nodes[0].path).starts_with(second.path().canonicalize().unwrap()));

        let copy = service
            .duplicate("zphyr-one", first.path().join("note.md"))
            .unwrap();
        assert_eq!(copy.name, "note copy.md");
        let second_copy = service
            .duplicate("zphyr-one", first.path().join("note.md"))
            .unwrap();
        assert_eq!(second_copy.name, "note copy 2.md");

        service.remove_window("zphyr-one");
        assert!(matches!(
            service.list_directory("zphyr-one", None),
            Err(WorkspaceError::RootNotSelected)
        ));
        assert_eq!(service.list_directory("zphyr-two", None).unwrap().len(), 1);
    }

    #[test]
    fn rejects_parent_traversal_and_invalid_names() {
        let directory = tempfile::tempdir().unwrap();
        let service = WorkspaceService::default();
        service.set_root_for_test(directory.path());

        assert!(matches!(
            service.list_directory("test", Some(PathBuf::from(".."))),
            Err(WorkspaceError::OutsideRoot)
        ));
        assert!(matches!(
            service.create_file("test", directory.path(), "../escape.md"),
            Err(WorkspaceError::InvalidName)
        ));
    }

    #[cfg(unix)]
    #[test]
    fn rejects_symbolic_link_escape() {
        use std::os::unix::fs::symlink;

        let workspace = tempfile::tempdir().unwrap();
        let outside = tempfile::tempdir().unwrap();
        symlink(outside.path(), workspace.path().join("outside-link")).unwrap();
        let service = WorkspaceService::default();
        service.set_root_for_test(workspace.path());

        let nodes = service.list_directory("test", None).unwrap();
        assert!(nodes.is_empty());
        assert!(matches!(
            service.list_directory("test", Some(workspace.path().join("outside-link"))),
            Err(WorkspaceError::OutsideRoot)
        ));
    }
}
