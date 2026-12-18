mod assistant;
mod docs;
mod langserver;
mod packages;
mod libs;
mod updater;
mod fs;
mod git;
mod lint;
mod runner;
mod terminal;

use tauri::menu::{Menu, MenuItemBuilder, SubmenuBuilder};
use tauri::{AppHandle, Emitter};

fn item(
    app: &AppHandle,
    id: &str,
    label: &str,
    accel: Option<&str>,
) -> tauri::Result<tauri::menu::MenuItem<tauri::Wry>> {
    let mut b = MenuItemBuilder::with_id(id, label);
    if let Some(a) = accel {
        b = b.accelerator(a);
    }
    b.build(app)
}

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::new(app)?;

    #[cfg(target_os = "macos")]
    {
        let app_menu = SubmenuBuilder::new(app, "Excalibur")
            .about(None)
            .item(&item(app, "check-updates", "Check for Updates…", None)?)
            .item(&item(app, "open-settings", "Settings…", Some("CmdOrCtrl+,"))?)
            .separator()
            .hide()
            .hide_others()
            .show_all()
            .separator()
            .quit()
            .build()?;
        menu.append(&app_menu)?;
    }

    let file = SubmenuBuilder::new(app, "File")
        .item(&item(app, "new-file", "New File", Some("CmdOrCtrl+N"))?)
        .item(&item(app, "open-file", "Open File…", Some("CmdOrCtrl+O"))?)
        .item(&item(app, "open-folder", "Open Folder…", Some("CmdOrCtrl+Shift+O"))?)
        .separator()
        .item(&item(app, "save", "Save", Some("CmdOrCtrl+S"))?)
        .item(&item(app, "save-as", "Save As…", Some("CmdOrCtrl+Shift+S"))?)
        .separator()
        .item(&item(app, "close-file", "Close File", Some("CmdOrCtrl+W"))?)
        .item(&item(app, "close-folder", "Close Folder", Some("CmdOrCtrl+Shift+W"))?)
        .item(&item(app, "go-home", "Close and Go Home", None)?)
        .build()?;

    let edit = SubmenuBuilder::new(app, "Edit")
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;

    let view = SubmenuBuilder::new(app, "View")
        .item(&item(app, "toggle-explorer", "Toggle Explorer", Some("CmdOrCtrl+B"))?)
        .item(&item(app, "toggle-git", "Toggle Source Control", Some("CmdOrCtrl+Shift+G"))?)
        .item(&item(app, "toggle-terminal", "Toggle Terminal", Some("CmdOrCtrl+J"))?)
        .separator()
        .fullscreen()
        .build()?;

    let run = SubmenuBuilder::new(app, "Run")
        .item(&item(app, "run-file", "Run File", Some("F5"))?)
        .item(&item(app, "run-stop", "Stop Running", Some("CmdOrCtrl+Period"))?)
        .separator()
        .item(&item(app, "run-check", "Check Requirements…", None)?)
        .build()?;

    let git = SubmenuBuilder::new(app, "Git")
        .item(&item(app, "git-init", "Initialize Repository", None)?)
        .item(&item(app, "git-clone", "Clone Repository…", None)?)
        .separator()
        .item(&item(app, "git-commit", "Commit…", Some("CmdOrCtrl+Shift+K"))?)
        .item(&item(app, "git-stage-all", "Stage All Changes", None)?)
        .item(&item(app, "git-unstage-all", "Unstage All Changes", None)?)
        .separator()
        .item(&item(app, "git-pull", "Pull", None)?)
        .item(&item(app, "git-push", "Push", None)?)
        .item(&item(app, "git-fetch", "Fetch", None)?)
        .item(&item(app, "git-sync", "Sync (Pull & Push)", None)?)
        .separator()
        .item(&item(app, "git-branch-new", "Create Branch…", None)?)
        .item(&item(app, "git-checkout", "Checkout Branch…", None)?)
        .item(&item(app, "git-merge", "Merge Branch…", None)?)
        .item(&item(app, "git-tag", "Create Tag…", None)?)
        .separator()
        .item(&item(app, "git-stash", "Stash Changes", None)?)
        .item(&item(app, "git-stash-pop", "Pop Latest Stash", None)?)
        .separator()
        .item(&item(app, "git-refresh", "Refresh", None)?)
        .build()?;

    let window = SubmenuBuilder::new(app, "Window").minimize().build()?;

    menu.append(&file)?;
    menu.append(&edit)?;
    menu.append(&view)?;
    menu.append(&run)?;
    menu.append(&git)?;
    menu.append(&window)?;
    Ok(menu)
}

pub fn run() {
    // A panic in a background thread must never vanish silently: say where it happened.
    std::panic::set_hook(Box::new(|info| {
        let place = info.location().map(|l| format!("{}:{}", l.file(), l.line())).unwrap_or_default();
        let msg = info.payload().downcast_ref::<&str>().map(|s| s.to_string())
            .or_else(|| info.payload().downcast_ref::<String>().cloned()).unwrap_or_else(|| "unknown panic".into());
        eprintln!("[Excalibur] internal error at {}: {}", place, msg);
    }));
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(terminal::PtyState::default())
        .menu(|app| build_menu(app))
        .on_menu_event(|app, event| {
            // Everything custom is handled by the page; it listens for `menu-action`.
            let _ = app.emit("menu-action", event.id().as_ref().to_string());
        })
        .invoke_handler(tauri::generate_handler![
            terminal::pty_spawn,
            terminal::pty_write,
            terminal::pty_resize,
            terminal::pty_kill,
            runner::run_prepare,
            runner::tools_status,
            lint::lint_run,
            assistant::ai_ask,
            assistant::ai_learn,
            assistant::ai_lesson,
            assistant::ai_search,
            assistant::ai_why,
            assistant::ai_outline,
            docs::doc_fetch,
            docs::open_url,
            docs::update_check,
            libs::rust_members,
            libs::rust_crates,
            libs::go_members,
            libs::go_packages,
            libs::ruby_members,
            packages::pkg_scan,
            packages::pkg_stamp,
            packages::pkg_resolve,
            packages::css_classes,
            packages::py_members,
            langserver::ls_status,
            langserver::ls_install,
            langserver::tw_status,
            langserver::tw_install,
            langserver::tw_remove,
            langserver::tw_scratch,
            langserver::lsp_start,
            langserver::lsp_send,
            langserver::lsp_stop,
            updater::update_download,
            updater::update_apply,
            fs::fs_read_dir,
            fs::fs_read_file,
            fs::fs_write_file,
            fs::fs_create_file,
            fs::fs_create_dir,
            fs::fs_rename,
            fs::fs_delete,
            fs::fs_duplicate,
            fs::fs_reveal,
            git::git_exec,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Excalibur");
}
