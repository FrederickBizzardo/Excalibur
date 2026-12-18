//! Runs the official Tailwind CSS language server (`@tailwindcss/language-server`, published by Tailwind Labs) and relays
//! its JSON-RPC messages between it and the editor. The server is installed on demand with npm into the app's data
//! folder, and started with Node.js; it reads the user's own tailwind.config when the project has one.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

const PACKAGE: &str = "@tailwindcss/language-server";
static SERVERS: Mutex<Option<HashMap<String, (Child, ChildStdin)>>> = Mutex::new(None);

fn home(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("tailwind-ls"))
}

fn entry(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(home(app)?.join("node_modules/@tailwindcss/language-server/bin/tailwindcss-language-server"))
}

#[derive(serde::Serialize)]
pub struct LsStatus { pub installed: bool, pub node: bool, pub npm: bool, pub version: String }

fn version_of(app: &AppHandle) -> String {
    home(app).ok()
        .and_then(|h| std::fs::read_to_string(h.join("node_modules/@tailwindcss/language-server/package.json")).ok())
        .and_then(|t| serde_json::from_str::<serde_json::Value>(&t).ok())
        .and_then(|v| v.get("version").and_then(|x| x.as_str()).map(String::from))
        .unwrap_or_default()
}

#[tauri::command]
pub fn tw_status(app: AppHandle) -> LsStatus {
    LsStatus {
        installed: entry(&app).map(|p| p.exists()).unwrap_or(false),
        node: crate::runner::locate("node").is_some(),
        npm: crate::runner::locate("npm").is_some(),
        version: version_of(&app),
    }
}

/// Downloads the official language server with npm. Needs Node.js and an internet connection.
#[tauri::command]
pub async fn tw_install(app: AppHandle) -> Result<String, String> {
    let dir = home(&app)?;
    tauri::async_runtime::spawn_blocking(move || {
        let (node, _) = crate::runner::locate("node").ok_or("Node.js is needed to run Tailwind's official language server. Install it from nodejs.org and try again.")?;
        let _ = node;
        let (npm, env) = crate::runner::locate("npm").ok_or("npm was not found (it comes with Node.js).")?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let d = dir.to_string_lossy().to_string();
        let (ok, out) = crate::runner::run_tool(&npm, &["install", "--prefix", &d, PACKAGE, "--no-audit", "--no-fund", "--loglevel", "error"], &env, Duration::from_secs(240))
            .ok_or("npm could not be started or took too long")?;
        if !ok { return Err(format!("npm could not download the language server: {}", out.lines().last().unwrap_or("unknown error").trim())); }
        Ok(())
    }).await.map_err(|e| e.to_string())??;
    Ok(version_of(&app))
}

#[tauri::command]
pub fn tw_remove(app: AppHandle) -> Result<(), String> {
    let dir = home(&app)?;
    if dir.exists() { std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())?; }
    Ok(())
}

/// A folder with a default tailwind.config.js, used when the open project has none of its own.
#[tauri::command]
pub fn tw_scratch(app: AppHandle) -> Result<String, String> {
    let d = app.path().app_data_dir().map_err(|e| e.to_string())?.join("tailwind-workspace");
    std::fs::create_dir_all(&d).map_err(|e| e.to_string())?;
    let cfg = d.join("tailwind.config.js");
    if !cfg.exists() { std::fs::write(&cfg, "module.exports = { content: ['./**/*.{html,js,jsx,ts,tsx,vue,svelte,php}'], theme: { extend: {} }, plugins: [] };\n").map_err(|e| e.to_string())?; }
    Ok(d.to_string_lossy().to_string())
}

#[tauri::command]
pub fn lsp_start(app: AppHandle, id: String) -> Result<(), String> {
    let script = entry(&app)?;
    if !script.exists() { return Err("The Tailwind language server is not installed".into()); }
    let (node, env) = crate::runner::locate("node").ok_or("Node.js was not found")?;
    let mut child = Command::new(node)
        .arg(&script).arg("--stdio")
        .env("PATH", env)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped())
        .spawn().map_err(|e| format!("Could not start the language server: {}", e))?;
    let stdin = child.stdin.take().ok_or("no stdin")?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let stderr = child.stderr.take();
    let (a1, id1) = (app.clone(), id.clone());
    std::thread::spawn(move || {
        let mut r = BufReader::new(stdout);
        loop {
            let mut len = 0usize;
            loop {
                let mut line = String::new();
                match r.read_line(&mut line) { Ok(0) | Err(_) => { let _ = a1.emit("lsp-exit", &id1); return; } Ok(_) => {} }
                let l = line.trim();
                if l.is_empty() { break; }
                if let Some(v) = l.to_ascii_lowercase().strip_prefix("content-length:") { len = v.trim().parse().unwrap_or(0); }
            }
            if len == 0 { continue; }
            let mut buf = vec![0u8; len];
            if r.read_exact(&mut buf).is_err() { let _ = a1.emit("lsp-exit", &id1); return; }
            let _ = a1.emit("lsp-message", serde_json::json!({ "id": id1, "data": String::from_utf8_lossy(&buf) }));
        }
    });
    if let Some(e) = stderr { std::thread::spawn(move || { for _ in BufReader::new(e).lines() {} }); }
    let mut g = SERVERS.lock().map_err(|_| "lock")?;
    if let Some((mut old, _)) = g.get_or_insert_with(HashMap::new).remove(&id) { let _ = old.kill(); }
    g.as_mut().unwrap().insert(id, (child, stdin));
    Ok(())
}

#[tauri::command]
pub fn lsp_send(id: String, message: String) -> Result<(), String> {
    let mut g = SERVERS.lock().map_err(|_| "lock")?;
    let (_, stdin) = g.as_mut().and_then(|m| m.get_mut(&id)).ok_or("The language server is not running")?;
    write!(stdin, "Content-Length: {}\r\n\r\n{}", message.as_bytes().len(), message).map_err(|e| e.to_string())?;
    stdin.flush().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn lsp_stop(id: String) {
    if let Ok(mut g) = SERVERS.lock() { if let Some((mut c, _)) = g.as_mut().and_then(|m| m.remove(&id)) { let _ = c.kill(); } }
}
