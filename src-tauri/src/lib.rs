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
use tauri::menu::{CheckMenuItemBuilder, Menu, MenuBuilder, MenuItem, MenuItemBuilder, SubmenuBuilder};
use tauri::{Emitter, Manager};
use workspace::{WorkspaceNode, WorkspaceRoot, WorkspaceService};

#[derive(Default)]
struct ExternalOpenState(Mutex<Vec<String>>);

#[derive(Clone, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct AppMenuState {
    has_document: bool,
    has_path: bool,
    has_selection: bool,
    has_image: bool,
    editable: bool,
    can_undo: bool,
    can_redo: bool,
    sidebar_visible: bool,
    sidebar_view: String,
    editor_mode: String,
    theme_id: String,
    recent_files: Vec<String>,
}

impl Default for AppMenuState {
    fn default() -> Self {
        Self {
            has_document: false, has_path: false, has_selection: false, has_image: false,
            editable: false, can_undo: false, can_redo: false, sidebar_visible: true,
            sidebar_view: "files".into(), editor_mode: "wysiwyg".into(),
            theme_id: "paper".into(), recent_files: Vec::new(),
        }
    }
}

#[derive(Default)]
struct AppMenuStates(Mutex<HashMap<String, AppMenuState>>);

fn native_item(
    app: &tauri::AppHandle,
    id: &str,
    text: &str,
    accelerator: Option<&str>,
    enabled: bool,
) -> tauri::Result<MenuItem<tauri::Wry>> {
    let mut builder = MenuItemBuilder::with_id(id, text).enabled(enabled);
    if let Some(accelerator) = accelerator { builder = builder.accelerator(accelerator); }
    builder.build(app)
}

fn build_app_menu(app: &tauri::AppHandle, state: &AppMenuState) -> tauri::Result<Menu<tauri::Wry>> {
    let new_tab = native_item(app, "file.new", "新建标签页", Some("CmdOrCtrl+N"), true)?;
    let open = native_item(app, "file.open", "打开…", Some("CmdOrCtrl+O"), true)?;
    let save = native_item(app, "file.save", "保存", Some("CmdOrCtrl+S"), state.has_document)?;
    let save_as = native_item(app, "file.saveAs", "另存为…", Some("CmdOrCtrl+Shift+S"), state.has_document)?;
    let quick_open = native_item(app, "file.quickOpen", "快速打开…", Some("CmdOrCtrl+Shift+O"), true)?;
    let properties = native_item(app, "file.properties", "显示简介…", None, state.has_path)?;
    let reveal_tree = native_item(app, "file.revealTree", "在文件树中显示", None, state.has_path)?;
    let reveal = native_item(app, "file.reveal", "打开文件位置", None, state.has_path)?;
    let delete = native_item(app, "file.delete", "删除…", None, state.has_path)?;
    let close_tab = native_item(app, "file.closeTab", "关闭标签", Some("CmdOrCtrl+W"), state.has_document)?;
    let mut recent_builder = SubmenuBuilder::new(app, "打开最近文件");
    let mut recent_items = Vec::new();
    if state.recent_files.is_empty() {
        recent_items.push(native_item(app, "file.openRecent.empty", "没有最近文件", None, false)?);
    } else {
        for (index, path) in state.recent_files.iter().take(10).enumerate() {
            let label = std::path::Path::new(path).file_name().and_then(|name| name.to_str()).unwrap_or(path);
            recent_items.push(native_item(app, &format!("file.openRecent.{index}"), label, None, true)?);
        }
    }
    for item in &recent_items { recent_builder = recent_builder.item(item); }
    let recent = recent_builder.build()?;
    let file_menu = SubmenuBuilder::new(app, "文件")
        .items(&[&new_tab, &open, &recent, &quick_open]).separator()
        .items(&[&save, &save_as]).separator()
        .items(&[&properties, &reveal_tree, &reveal]).separator()
        .item(&delete).separator().item(&close_tab).build()?;

    let undo = native_item(app, "edit.undo", "撤销", Some("CmdOrCtrl+Z"), state.can_undo)?;
    let redo = native_item(app, "edit.redo", "重做", Some("CmdOrCtrl+Shift+Z"), state.can_redo)?;
    let copy_image = native_item(app, "edit.copyImage", "复制图片", None, state.has_image)?;
    let copy_plain = native_item(app, "edit.copyPlain", "复制为纯文本", None, state.has_selection)?;
    let copy_markdown = native_item(app, "edit.copyMarkdown", "复制为 Markdown", Some("CmdOrCtrl+Shift+C"), state.has_selection)?;
    let copy_html = native_item(app, "edit.copyHtml", "复制为 HTML 代码", None, state.has_selection)?;
    let copy_simple = native_item(app, "edit.copySimplified", "复制内容并简化格式", None, state.has_selection)?;
    let paste_plain = native_item(app, "edit.pastePlain", "粘贴为纯文本", Some("CmdOrCtrl+Shift+V"), state.editable)?;
    let edit_menu = SubmenuBuilder::new(app, "编辑")
        .items(&[&undo, &redo]).separator()
        .cut_with_text("剪切").copy_with_text("复制").item(&copy_image).paste_with_text("粘贴")
        .separator().items(&[&copy_plain, &copy_markdown, &copy_html, &copy_simple])
        .separator().item(&paste_plain).select_all_with_text("全选").build()?;

    let mut heading_builder = SubmenuBuilder::new(app, "标题与段落");
    let mut heading_items = Vec::new();
    for level in 1..=6 {
        heading_items.push(native_item(app, &format!("paragraph.heading.{level}"), &format!("{level} 级标题"), Some(&format!("CmdOrCtrl+{level}")), state.editable)?);
    }
    heading_items.push(native_item(app, "paragraph.heading.0", "正文段落", Some("CmdOrCtrl+0"), state.editable)?);
    for item in &heading_items { heading_builder = heading_builder.item(item); }
    let headings = heading_builder.build()?;
    let promote = native_item(app, "paragraph.promote", "提升标题级别", Some("CmdOrCtrl+="), state.editable)?;
    let demote = native_item(app, "paragraph.demote", "降低标题级别", Some("CmdOrCtrl+-"), state.editable)?;
    let table_2 = native_item(app, "paragraph.table.2x2", "2 × 2", None, state.editable)?;
    let table_3 = native_item(app, "paragraph.table.3x3", "3 × 3", None, state.editable)?;
    let table_custom = native_item(app, "paragraph.table.custom", "自定义…", None, state.editable)?;
    let table = SubmenuBuilder::new(app, "表格").items(&[&table_2, &table_3, &table_custom]).build()?;
    let math = native_item(app, "paragraph.mathBlock", "公式块", Some("CmdOrCtrl+Alt+B"), state.editable)?;
    let code = native_item(app, "paragraph.codeBlock", "代码块", Some("CmdOrCtrl+Alt+C"), state.editable)?;
    let quote = native_item(app, "paragraph.quote", "引用", Some("CmdOrCtrl+Alt+Q"), state.editable)?;
    let ordered = native_item(app, "paragraph.orderedList", "有序列表", Some("CmdOrCtrl+Alt+O"), state.editable)?;
    let unordered = native_item(app, "paragraph.unorderedList", "无序列表", Some("CmdOrCtrl+Alt+U"), state.editable)?;
    let task = native_item(app, "paragraph.taskList", "任务列表", Some("CmdOrCtrl+Alt+X"), state.editable)?;
    let paragraph_menu = SubmenuBuilder::new(app, "段落").item(&headings)
        .items(&[&promote, &demote]).separator().item(&table).items(&[&math, &code, &quote])
        .separator().items(&[&ordered, &unordered, &task]).build()?;

    let bold = native_item(app, "format.bold", "加粗", Some("CmdOrCtrl+B"), state.editable)?;
    let italic = native_item(app, "format.italic", "斜体", Some("CmdOrCtrl+I"), state.editable)?;
    let underline = native_item(app, "format.underline", "下划线", Some("CmdOrCtrl+U"), state.editable)?;
    let inline_code = native_item(app, "format.code", "代码", Some("Ctrl+`"), state.editable)?;
    let inline_math = native_item(app, "format.inlineMath", "内联公式", Some("Ctrl+M"), state.editable)?;
    let strike = native_item(app, "format.strike", "删除线", Some("Ctrl+Shift+`"), state.editable)?;
    let comment_accelerator = if cfg!(target_os = "macos") { "Ctrl+-" } else { "Alt+-" };
    let comment = native_item(app, "format.comment", "注释", Some(comment_accelerator), state.editable)?;
    let link = native_item(app, "format.link", "超链接", Some("CmdOrCtrl+K"), state.editable)?;
    let format_menu = SubmenuBuilder::new(app, "格式").items(&[&bold, &italic, &underline, &inline_code])
        .separator().items(&[&inline_math, &strike, &comment]).separator().item(&link).build()?;

    let source = CheckMenuItemBuilder::with_id("view.toggleSourceMode", "源代码模式").checked(state.editor_mode == "source").accelerator("CmdOrCtrl+/").build(app)?;
    let sidebar = CheckMenuItemBuilder::with_id("view.toggleSidebar", "显示 / 隐藏侧边栏").checked(state.sidebar_visible).accelerator("CmdOrCtrl+Shift+L").build(app)?;
    let outline = CheckMenuItemBuilder::with_id("view.outline", "大纲").checked(state.sidebar_visible && state.sidebar_view == "outline").build(app)?;
    let files = CheckMenuItemBuilder::with_id("view.files", "文件树").checked(state.sidebar_visible && state.sidebar_view == "files").build(app)?;
    let search = CheckMenuItemBuilder::with_id("view.search", "搜索").checked(state.sidebar_visible && state.sidebar_view == "search").accelerator("CmdOrCtrl+F").build(app)?;
    let display_menu = SubmenuBuilder::new(app, "显示").items(&[&source, &sidebar]).separator().items(&[&outline, &files, &search]).build()?;

    let theme_defs = [
        ("paper", "Paper · 纸质阅读"), ("github-light", "GitHub Light"),
        ("editorial", "Editorial · 编辑写作"), ("github-dark", "GitHub Dark"),
        ("catppuccin-macchiato", "Catppuccin Macchiato"), ("midnight-ink", "Midnight Ink · 午夜墨水"),
    ];
    let mut theme_builder = SubmenuBuilder::new(app, "主题");
    let mut theme_items = Vec::new();
    for (id, label) in theme_defs {
        theme_items.push(CheckMenuItemBuilder::with_id(format!("theme.select.{id}"), label).checked(state.theme_id == id).build(app)?);
    }
    for item in &theme_items { theme_builder = theme_builder.item(item); }
    let theme_menu = theme_builder.build()?;
    let settings = native_item(app, "app.openSettings", "设置…", Some("CmdOrCtrl+,"), true)?;
    let app_menu = SubmenuBuilder::new(app, "Zphyr").item(&settings).build()?;
    MenuBuilder::new(app).items(&[&app_menu, &file_menu, &edit_menu, &paragraph_menu, &format_menu, &display_menu, &theme_menu]).build()
}

fn parse_menu_command(raw_id: String, state: &AppMenuState) -> (String, Option<String>) {
    if let Some(value) = raw_id.strip_prefix("theme.select.") {
        ("theme.select".to_owned(), Some(value.to_owned()))
    } else if let Some(value) = raw_id.strip_prefix("paragraph.heading.") {
        ("paragraph.heading".to_owned(), Some(value.to_owned()))
    } else if let Some(value) = raw_id.strip_prefix("paragraph.table.") {
        ("paragraph.table".to_owned(), Some(value.to_owned()))
    } else if let Some(value) = raw_id.strip_prefix("file.openRecent.") {
        let argument = value.parse::<usize>().ok().and_then(|index| state.recent_files.get(index).cloned());
        ("file.openRecent".to_owned(), argument)
    } else {
        (raw_id, None)
    }
}

#[tauri::command]
fn sync_app_menu_state(
    state: AppMenuState,
    window: tauri::WebviewWindow,
    states: tauri::State<'_, AppMenuStates>,
) -> Result<(), String> {
    states.0.lock().map_err(|_| "menu state lock was poisoned")?.insert(window.label().to_owned(), state.clone());
    if window.is_focused().unwrap_or(false) {
        window.app_handle().set_menu(build_app_menu(window.app_handle(), &state).map_err(|error| error.to_string())?)
            .map_err(|error| error.to_string())?;
    }
    Ok(())
}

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
        .manage(AppMenuStates::default())
        .setup(|app| {
            let initial_paths = markdown_arguments(std::env::args_os().skip(1));
            if let Ok(mut pending) = app.state::<ExternalOpenState>().0.lock() {
                pending.extend(initial_paths);
            }
            app.set_menu(build_app_menu(app.handle(), &AppMenuState::default())?)?;
            Ok(())
        })
        .on_menu_event(|app, event| {
            let Some(window) = app.webview_windows().into_values().find(|window| window.is_focused().unwrap_or(false)) else { return; };
            let raw_id = event.id().0.clone();
            let state = app.state::<AppMenuStates>().0.lock().ok().and_then(|states| states.get(window.label()).cloned()).unwrap_or_default();
            let (id, argument) = parse_menu_command(raw_id, &state);
            let _ = window.emit("app-command", serde_json::json!({ "id": id, "argument": argument }));
        })
        .on_window_event(|window, event| {
            if matches!(event, tauri::WindowEvent::Focused(true)) {
                if let Some(state) = window.app_handle().state::<AppMenuStates>().0.lock().ok().and_then(|states| states.get(window.label()).cloned()) {
                    if let Ok(menu) = build_app_menu(window.app_handle(), &state) { let _ = window.app_handle().set_menu(menu); }
                }
            }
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
            sync_app_menu_state,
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
    use super::{markdown_arguments, parse_menu_command, AppMenuState};

    #[test]
    fn accepts_only_markdown_external_open_arguments() {
        let paths = markdown_arguments(["/tmp/note.md", "/tmp/README.MARKDOWN", "/tmp/image.png"]);
        assert_eq!(paths, ["/tmp/note.md", "/tmp/README.MARKDOWN"]);
    }

    #[test]
    fn parses_parameterized_native_menu_commands() {
        let state = AppMenuState { recent_files: vec!["/tmp/one.md".into()], ..Default::default() };
        assert_eq!(parse_menu_command("theme.select.paper".into(), &state), ("theme.select".into(), Some("paper".into())));
        assert_eq!(parse_menu_command("paragraph.heading.4".into(), &state), ("paragraph.heading".into(), Some("4".into())));
        assert_eq!(parse_menu_command("file.openRecent.0".into(), &state), ("file.openRecent".into(), Some("/tmp/one.md".into())));
        assert_eq!(parse_menu_command("file.openRecent.9".into(), &state), ("file.openRecent".into(), None));
    }
}
