mod asset;
mod document;
mod font;
mod session;
mod workspace;

use asset::{AssetMutation, AssetService};
use document::{DocumentChunk, DocumentManager, DocumentSnapshot, OpenDocument, TextEdit};
use font::{FontStore, ImportedFontMetadata};
use session::SessionStore;
use std::{collections::HashMap, sync::Mutex};
use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri::{Emitter, Manager};
use workspace::{WorkspaceNode, WorkspaceRoot, WorkspaceService};

#[derive(Default)]
struct ExternalOpenState(Mutex<Vec<String>>);

#[derive(Clone, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct DocumentHandoff {
    token: String,
    source_window: String,
    document_id: String,
    title: String,
    path: Option<String>,
    encoding: String,
    dirty: bool,
    selection_anchor: usize,
    selection_head: usize,
    document_anchor: usize,
    editor_mode: String,
    revision: u64,
    chars: usize,
    lines: usize,
}

#[derive(Default)]
struct DocumentHandoffState(Mutex<HashMap<String, DocumentHandoff>>);

fn app_data_path(app: &tauri::AppHandle) -> Result<std::path::PathBuf, String> {
    app.path().app_data_dir().map_err(|error| error.to_string())
}

#[tauri::command]
fn import_editor_fonts(
    paths: Vec<String>,
    app: tauri::AppHandle,
    fonts: tauri::State<'_, FontStore>,
) -> Result<Vec<ImportedFontMetadata>, String> {
    let imported = fonts.import(&app_data_path(&app)?, &paths).map_err(|error| error.to_string())?;
    let _ = app.emit("editor-fonts-changed", ());
    Ok(imported)
}

#[tauri::command]
fn list_editor_fonts(
    app: tauri::AppHandle,
    fonts: tauri::State<'_, FontStore>,
) -> Result<Vec<ImportedFontMetadata>, String> {
    fonts.list(&app_data_path(&app)?).map_err(|error| error.to_string())
}

#[tauri::command]
fn read_editor_font(
    font_id: String,
    app: tauri::AppHandle,
    fonts: tauri::State<'_, FontStore>,
) -> Result<Vec<u8>, String> {
    fonts.read(&app_data_path(&app)?, &font_id).map_err(|error| error.to_string())
}

#[tauri::command]
fn delete_editor_font(
    font_id: String,
    app: tauri::AppHandle,
    fonts: tauri::State<'_, FontStore>,
) -> Result<(), String> {
    fonts.delete(&app_data_path(&app)?, &font_id).map_err(|error| error.to_string())?;
    let _ = app.emit("editor-fonts-changed", ());
    Ok(())
}

#[tauri::command]
fn register_document_handoff(
    mut handoff: DocumentHandoff,
    documents: tauri::State<'_, DocumentManager>,
    state: tauri::State<'_, DocumentHandoffState>,
) -> Result<(), String> {
    let snapshot = documents
        .snapshot(&handoff.document_id)
        .map_err(|error| error.to_string())?;
    handoff.revision = snapshot.revision;
    handoff.chars = snapshot.chars;
    handoff.lines = snapshot.lines;
    state
        .0
        .lock()
        .map_err(|_| "handoff lock was poisoned".to_owned())?
        .insert(handoff.token.clone(), handoff);
    Ok(())
}

#[tauri::command]
fn claim_document_handoff(
    token: String,
    state: tauri::State<'_, DocumentHandoffState>,
) -> Result<DocumentHandoff, String> {
    state
        .0
        .lock()
        .map_err(|_| "handoff lock was poisoned".to_owned())?
        .remove(&token)
        .ok_or_else(|| "document handoff was not found".to_owned())
}

#[tauri::command]
fn cancel_document_handoff(token: String, state: tauri::State<'_, DocumentHandoffState>) {
    if let Ok(mut handoffs) = state.0.lock() {
        handoffs.remove(&token);
    }
}

fn markdown_arguments<I, S>(arguments: I) -> Vec<String>
where
    I: IntoIterator<Item = S>,
    S: AsRef<std::ffi::OsStr>,
{
    arguments
        .into_iter()
        .filter_map(|argument| {
            let path = std::path::PathBuf::from(argument.as_ref());
            let markdown = path
                .extension()
                .and_then(std::ffi::OsStr::to_str)
                .is_some_and(|extension| {
                    matches!(extension.to_ascii_lowercase().as_str(), "md" | "markdown")
                });
            markdown.then(|| path.to_string_lossy().into_owned())
        })
        .collect()
}

fn dispatch_external_paths(app: &tauri::AppHandle, paths: Vec<String>) {
    if paths.is_empty() {
        return;
    }
    if let Ok(mut pending) = app.state::<ExternalOpenState>().0.lock() {
        pending.extend(paths.clone());
    }
    let target = app
        .webview_windows()
        .into_values()
        .find(|window| window.is_focused().unwrap_or(false))
        .or_else(|| app.get_webview_window("main"));
    if let Some(window) = target {
        let _ = window.emit("external-open-request", paths);
        let _ = window.show();
        let _ = window.set_focus();
    }
}

#[tauri::command]
fn take_external_open_paths(state: tauri::State<'_, ExternalOpenState>) -> Vec<String> {
    state
        .0
        .lock()
        .map(|mut paths| std::mem::take(&mut *paths))
        .unwrap_or_default()
}

#[tauri::command]
fn import_image_file(
    document_id: String,
    path: String,
    assets: tauri::State<'_, AssetService>,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<AssetMutation, String> {
    assets
        .import_file(&documents, &document_id, &path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn import_image_bytes(
    document_id: String,
    bytes: Vec<u8>,
    file_name: String,
    assets: tauri::State<'_, AssetService>,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<AssetMutation, String> {
    assets
        .import_bytes(&documents, &document_id, bytes, &file_name)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn reveal_document_asset(
    document_id: String,
    source: String,
    assets: tauri::State<'_, AssetService>,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<(), String> {
    assets
        .reveal(&documents, &document_id, &source)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn copy_asset_to_assets(
    document_id: String,
    source: String,
    assets: tauri::State<'_, AssetService>,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<AssetMutation, String> {
    assets
        .copy_to_assets(&documents, &document_id, &source)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn rename_document_asset(
    document_id: String,
    source: String,
    new_name: String,
    assets: tauri::State<'_, AssetService>,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<AssetMutation, String> {
    assets
        .rename(&documents, &document_id, &source, &new_name)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn move_document_asset(
    document_id: String,
    source: String,
    directory: String,
    assets: tauri::State<'_, AssetService>,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<AssetMutation, String> {
    assets
        .move_to(&documents, &document_id, &source, &directory)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn set_asset_clipboard(
    document_id: String,
    source: String,
    cut: bool,
    assets: tauri::State<'_, AssetService>,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<(), String> {
    assets
        .set_clipboard(&documents, &document_id, &source, cut)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn paste_asset_to_assets(
    document_id: String,
    assets: tauri::State<'_, AssetService>,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<AssetMutation, String> {
    assets
        .paste_to_assets(&documents, &document_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn undo_asset_operation(
    operation_id: String,
    assets: tauri::State<'_, AssetService>,
) -> Result<(), String> {
    assets
        .undo(&operation_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn redo_asset_operation(
    operation_id: String,
    assets: tauri::State<'_, AssetService>,
) -> Result<(), String> {
    assets
        .redo(&operation_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn set_workspace_root(
    path: String,
    app: tauri::AppHandle,
    window: tauri::WebviewWindow,
    workspace: tauri::State<'_, WorkspaceService>,
) -> Result<WorkspaceRoot, String> {
    workspace
        .set_root(window.label(), path, app)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn list_workspace_directory(
    path: Option<String>,
    window: tauri::WebviewWindow,
    workspace: tauri::State<'_, WorkspaceService>,
) -> Result<Vec<WorkspaceNode>, String> {
    workspace
        .list_directory(window.label(), path.map(Into::into))
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn create_workspace_file(
    parent: String,
    name: String,
    window: tauri::WebviewWindow,
    workspace: tauri::State<'_, WorkspaceService>,
) -> Result<WorkspaceNode, String> {
    workspace
        .create_file(window.label(), parent, &name)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn create_workspace_directory(
    parent: String,
    name: String,
    window: tauri::WebviewWindow,
    workspace: tauri::State<'_, WorkspaceService>,
) -> Result<WorkspaceNode, String> {
    workspace
        .create_directory(window.label(), parent, &name)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn rename_workspace_entry(
    path: String,
    new_name: String,
    window: tauri::WebviewWindow,
    workspace: tauri::State<'_, WorkspaceService>,
) -> Result<WorkspaceNode, String> {
    workspace
        .rename(window.label(), path, &new_name)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn move_workspace_entry(
    path: String,
    target_directory: String,
    window: tauri::WebviewWindow,
    workspace: tauri::State<'_, WorkspaceService>,
) -> Result<WorkspaceNode, String> {
    workspace
        .move_entry(window.label(), path, target_directory)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn delete_workspace_entry(
    path: String,
    window: tauri::WebviewWindow,
    workspace: tauri::State<'_, WorkspaceService>,
) -> Result<(), String> {
    workspace
        .delete(window.label(), path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn reveal_workspace_entry(
    path: String,
    window: tauri::WebviewWindow,
    workspace: tauri::State<'_, WorkspaceService>,
) -> Result<(), String> {
    workspace
        .reveal(window.label(), path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn duplicate_workspace_file(
    path: String,
    window: tauri::WebviewWindow,
    workspace: tauri::State<'_, WorkspaceService>,
) -> Result<WorkspaceNode, String> {
    workspace
        .duplicate(window.label(), path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn open_workspace_entry_default(
    path: String,
    window: tauri::WebviewWindow,
    workspace: tauri::State<'_, WorkspaceService>,
) -> Result<(), String> {
    workspace
        .open_default(window.label(), path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn show_workspace_entry_properties(
    path: String,
    window: tauri::WebviewWindow,
    workspace: tauri::State<'_, WorkspaceService>,
) -> Result<(), String> {
    workspace
        .show_properties(window.label(), path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn open_document(
    document_id: String,
    path: String,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<OpenDocument, String> {
    documents
        .open(document_id, path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn read_document_chunk(
    document_id: String,
    from_char: usize,
    max_chars: usize,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<DocumentChunk, String> {
    documents
        .read_chunk(&document_id, from_char, max_chars)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn read_document_asset(
    document_id: String,
    source: String,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<tauri::ipc::Response, String> {
    documents
        .read_asset(&document_id, source)
        .map(tauri::ipc::Response::new)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn read_document_asset_metadata(
    document_id: String,
    sources: Vec<String>,
    documents: tauri::State<'_, DocumentManager>,
) -> Vec<Option<document::DocumentAssetMetadata>> {
    sources
        .into_iter()
        .map(|source| documents.read_asset_metadata(&document_id, source).ok())
        .collect()
}

#[tauri::command]
fn watch_document(
    document_id: String,
    path: String,
    app: tauri::AppHandle,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<(), String> {
    documents
        .watch(document_id, path, app)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn unwatch_document(
    document_id: String,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<(), String> {
    documents
        .unwatch(&document_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn close_document(
    document_id: String,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<(), String> {
    documents
        .close(&document_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn save_app_session(
    session: serde_json::Value,
    app: tauri::AppHandle,
    sessions: tauri::State<'_, SessionStore>,
) -> Result<(), String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    sessions
        .save_metadata(&app_data, &session)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn load_app_session(
    app: tauri::AppHandle,
    sessions: tauri::State<'_, SessionStore>,
) -> Result<Option<serde_json::Value>, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    sessions
        .load_metadata(&app_data)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn save_document_draft(
    document_id: String,
    draft_id: String,
    app: tauri::AppHandle,
    sessions: tauri::State<'_, SessionStore>,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<Option<String>, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    sessions
        .save_draft(&app_data, &draft_id, &document_id, &documents)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn restore_document_draft(
    document_id: String,
    draft_id: String,
    path: Option<String>,
    app: tauri::AppHandle,
    sessions: tauri::State<'_, SessionStore>,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<DocumentSnapshot, String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    sessions
        .restore_draft(
            &app_data,
            &draft_id,
            document_id,
            path.as_deref().map(std::path::Path::new),
            &documents,
        )
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn delete_document_draft(
    draft_id: String,
    app: tauri::AppHandle,
    sessions: tauri::State<'_, SessionStore>,
) -> Result<(), String> {
    let app_data = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    sessions
        .delete_draft(&app_data, &draft_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn initialize_document(
    document_id: String,
    content: String,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<DocumentSnapshot, String> {
    documents
        .initialize(document_id, content)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn apply_text_edits(
    document_id: String,
    edits: Vec<TextEdit>,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<u64, String> {
    documents
        .apply_edits(&document_id, edits)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn get_document_snapshot(
    document_id: String,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<DocumentSnapshot, String> {
    documents
        .snapshot(&document_id)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn relocate_document_path(
    document_id: String,
    old_path: String,
    new_path: String,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<Option<String>, String> {
    documents
        .relocate_path(&document_id, old_path, new_path)
        .map_err(|error| error.to_string())
}

#[tauri::command]
fn save_document_atomic(
    document_id: String,
    path: String,
    documents: tauri::State<'_, DocumentManager>,
) -> Result<(), String> {
    documents
        .save_atomic(&document_id, path)
        .map_err(|error| error.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            dispatch_external_paths(app, markdown_arguments(args));
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(AssetService::default())
        .manage(DocumentManager::default())
        .manage(SessionStore)
        .manage(FontStore)
        .manage(WorkspaceService::default())
        .manage(ExternalOpenState::default())
        .manage(DocumentHandoffState::default())
        .setup(|app| {
            let initial_paths = markdown_arguments(std::env::args_os().skip(1));
            if let Ok(mut pending) = app.state::<ExternalOpenState>().0.lock() {
                pending.extend(initial_paths);
            }
            let new_file = MenuItemBuilder::with_id("file.new", "新建")
                .accelerator("CmdOrCtrl+N")
                .build(app)?;
            let open = MenuItemBuilder::with_id("file.open", "打开…")
                .accelerator("CmdOrCtrl+O")
                .build(app)?;
            let save = MenuItemBuilder::with_id("file.save", "保存")
                .accelerator("CmdOrCtrl+S")
                .build(app)?;
            let save_as = MenuItemBuilder::with_id("file.saveAs", "另存为…")
                .accelerator("CmdOrCtrl+Shift+S")
                .build(app)?;
            let close_tab = MenuItemBuilder::with_id("file.closeTab", "关闭标签")
                .accelerator("CmdOrCtrl+W")
                .build(app)?;
            let undo = MenuItemBuilder::with_id("edit.undo", "撤销")
                .accelerator("CmdOrCtrl+Z")
                .build(app)?;
            let redo = MenuItemBuilder::with_id("edit.redo", "重做")
                .accelerator("CmdOrCtrl+Shift+Z")
                .build(app)?;
            let insert_image = MenuItemBuilder::with_id("edit.insertImage", "插入图片…")
                .accelerator("CmdOrCtrl+Shift+I")
                .build(app)?;
            let sidebar = MenuItemBuilder::with_id("view.toggleSidebar", "切换侧栏").build(app)?;
            let theme = MenuItemBuilder::with_id("view.toggleTheme", "切换主题").build(app)?;
            let source =
                MenuItemBuilder::with_id("view.toggleSourceMode", "切换源码模式").build(app)?;
            let settings = MenuItemBuilder::with_id("app.openSettings", "设置…")
                .accelerator("CmdOrCtrl+,")
                .build(app)?;

            let file_menu = SubmenuBuilder::new(app, "文件")
                .items(&[&new_file, &open, &save, &save_as, &close_tab])
                .build()?;
            let edit_menu = SubmenuBuilder::new(app, "编辑")
                .items(&[&undo, &redo, &insert_image])
                .separator()
                .cut_with_text("剪切")
                .copy_with_text("复制")
                .paste_with_text("粘贴")
                .select_all_with_text("全选")
                .build()?;
            let view_menu = SubmenuBuilder::new(app, "视图")
                .items(&[&sidebar, &theme, &source])
                .build()?;
            let app_menu = SubmenuBuilder::new(app, "Zphyr").item(&settings).build()?;
            let menu = MenuBuilder::new(app)
                .items(&[&app_menu, &file_menu, &edit_menu, &view_menu])
                .build()?;
            app.set_menu(menu)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            let _ = app.emit(
                "app-command",
                serde_json::json!({ "id": event.id().0.clone() }),
            );
        })
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                window
                    .app_handle()
                    .state::<WorkspaceService>()
                    .remove_window(window.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
            import_image_file,
            import_image_bytes,
            reveal_document_asset,
            copy_asset_to_assets,
            rename_document_asset,
            move_document_asset,
            set_asset_clipboard,
            paste_asset_to_assets,
            undo_asset_operation,
            redo_asset_operation,
            set_workspace_root,
            list_workspace_directory,
            create_workspace_file,
            create_workspace_directory,
            rename_workspace_entry,
            move_workspace_entry,
            delete_workspace_entry,
            reveal_workspace_entry,
            duplicate_workspace_file,
            open_workspace_entry_default,
            show_workspace_entry_properties,
            open_document,
            read_document_chunk,
            read_document_asset,
            read_document_asset_metadata,
            watch_document,
            unwatch_document,
            close_document,
            save_app_session,
            load_app_session,
            save_document_draft,
            restore_document_draft,
            delete_document_draft,
            initialize_document,
            apply_text_edits,
            get_document_snapshot,
            relocate_document_path,
            save_document_atomic,
            take_external_open_paths,
            register_document_handoff,
            claim_document_handoff,
            cancel_document_handoff,
            import_editor_fonts,
            list_editor_fonts,
            read_editor_font,
            delete_editor_font,
        ])
        .build(tauri::generate_context!())
        .expect("error while running zphyr");
    app.run(|handle, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = event {
            let paths = urls
                .into_iter()
                .filter_map(|url| url.to_file_path().ok())
                .flat_map(|path| markdown_arguments([path]))
                .collect();
            dispatch_external_paths(handle, paths);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::markdown_arguments;

    #[test]
    fn accepts_only_markdown_external_open_arguments() {
        let paths = markdown_arguments(["/tmp/note.md", "/tmp/README.MARKDOWN", "/tmp/image.png"]);
        assert_eq!(paths, ["/tmp/note.md", "/tmp/README.MARKDOWN"]);
    }
}
