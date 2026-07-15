mod asset;
mod document;
mod workspace;

use asset::{AssetMutation, AssetService};
use document::{DocumentChunk, DocumentManager, DocumentSnapshot, OpenDocument, TextEdit};
use tauri::Manager;
use workspace::{WorkspaceNode, WorkspaceRoot, WorkspaceService};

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
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_clipboard_manager::init())
        .manage(AssetService::default())
        .manage(DocumentManager::default())
        .manage(WorkspaceService::default())
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                window
                    .app_handle()
                    .state::<WorkspaceService>()
                    .remove_window(window.label());
            }
        })
        .invoke_handler(tauri::generate_handler![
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
            initialize_document,
            apply_text_edits,
            get_document_snapshot,
            relocate_document_path,
            save_document_atomic,
        ])
        .run(tauri::generate_context!())
        .expect("error while running zphyr");
}
