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
pub fn lsp_start(app: AppHandle, id: String, server: Option<String>, cwd: Option<String>) -> Result<(), String> {
    let mut cmd = match server.as_deref() {
        None | Some("tailwind") => {
            let script = entry(&app)?;
            if !script.exists() { return Err("The Tailwind language server is not installed".into()); }
            let (node, env) = crate::runner::locate("node").ok_or("Node.js was not found")?;
            let mut c = Command::new(node); c.arg(&script).arg("--stdio").env("PATH", env); c
        }
        Some(name) => general_command(&app, name, cwd.as_deref())?,
    };
    if let Some(d) = cwd.as_deref() { if std::path::Path::new(d).is_dir() { cmd.current_dir(d); } }
    let mut child = cmd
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


/* ------------------------------------------------------------------ general language servers */

/// How a language server is found, installed and started.
struct Spec {
    id: &'static str,
    label: &'static str,
    /// npm packages that make it up (empty for servers that are plain programs)
    npm: &'static [&'static str],
    /// script inside the npm install, started with Node.js
    script: &'static str,
    /// program looked up on PATH (and a few usual places) for non-npm servers
    program: &'static str,
    args: &'static [&'static str],
    /// the command that installs a non-npm server, run through the user's toolchain
    install: &'static [&'static str],
    needs: &'static str,
    /// installing changes the user's system (a package manager), so the editor asks first
    confirm: bool,
}

const fn npm(id: &'static str, label: &'static str, pkgs: &'static [&'static str], script: &'static str, args: &'static [&'static str]) -> Spec {
    Spec { id, label, npm: pkgs, script, program: "", args, install: &[], needs: "node", confirm: false }
}
const fn prog(id: &'static str, label: &'static str, program: &'static str, args: &'static [&'static str], install: &'static [&'static str], needs: &'static str, confirm: bool) -> Spec {
    Spec { id, label, npm: &[], script: "", program, args, install, needs, confirm }
}

const SPECS: &[Spec] = &[
    npm("typescript", "TypeScript language server", &["typescript-language-server", "typescript@5"], "node_modules/typescript-language-server/lib/cli.mjs", &["--stdio"]),
    npm("pyright", "Pyright (Python)", &["pyright"], "node_modules/pyright/langserver.index.js", &["--stdio"]),
    npm("intelephense", "Intelephense (PHP)", &["intelephense"], "node_modules/intelephense/lib/intelephense.js", &["--stdio"]),
    npm("bash", "Bash language server", &["bash-language-server"], "node_modules/bash-language-server/out/cli.js", &["start"]),
    npm("yaml", "YAML language server", &["yaml-language-server"], "node_modules/yaml-language-server/bin/yaml-language-server", &["--stdio"]),
    npm("dockerfile", "Dockerfile language server", &["dockerfile-language-server-nodejs"], "node_modules/dockerfile-language-server-nodejs/bin/docker-langserver", &["--stdio"]),
    prog("rust-analyzer", "rust-analyzer", "rust-analyzer", &[], &["rustup", "component", "add", "rust-analyzer"], "rustup", false),
    prog("gopls", "gopls (Go)", "gopls", &[], &["go", "install", "golang.org/x/tools/gopls@latest"], "go", false),
    prog("clangd", "clangd (C/C++/Objective-C)", "clangd", &[], &[], "", false),
    prog("solargraph", "Solargraph (Ruby)", "solargraph", &["stdio"], &["gem", "install", "solargraph"], "gem", false),
    prog("csharp", "csharp-ls (C#)", "csharp-ls", &[], &["dotnet", "tool", "install", "--global", "csharp-ls"], "dotnet", false),
    prog("fsharp", "FsAutoComplete (F#)", "fsautocomplete", &[], &["dotnet", "tool", "install", "--global", "fsautocomplete"], "dotnet", false),
    prog("swift", "SourceKit-LSP (Swift)", "sourcekit-lsp", &[], &[], "", false),
    prog("dart", "Dart analysis server", "dart", &["language-server"], &[], "", false),
    prog("kotlin", "Kotlin language server", "kotlin-language-server", &[], &["brew", "install", "kotlin-language-server"], "brew", true),
    prog("lua", "Lua language server", "lua-language-server", &[], &["brew", "install", "lua-language-server"], "brew", true),
    prog("zig", "ZLS (Zig)", "zls", &[], &["brew", "install", "zls"], "brew", true),
    prog("terraform", "terraform-ls (Terraform / HCL)", "terraform-ls", &["serve"], &["brew", "install", "hashicorp/tap/terraform-ls"], "brew", true),
    prog("elixir", "ElixirLS", "elixir-ls", &[], &["brew", "install", "elixir-ls"], "brew", true),
    prog("clojure", "clojure-lsp", "clojure-lsp", &[], &["brew", "install", "clojure-lsp/brew/clojure-lsp-native"], "brew", true),
    prog("markdown", "Marksman (Markdown)", "marksman", &["server"], &["brew", "install", "marksman"], "brew", true),
    prog("haskell", "Haskell language server", "haskell-language-server-wrapper", &["--lsp"], &[], "", false),
    prog("ocaml", "ocaml-lsp", "ocamllsp", &[], &["opam", "install", "-y", "ocaml-lsp-server"], "opam", false),
    prog("julia", "LanguageServer.jl (Julia)", "julia", &["--startup-file=no", "--history-file=no", "-e", "using LanguageServer; runserver()"], &["julia", "-e", "using Pkg; Pkg.add(\"LanguageServer\")"], "julia", false),
    prog("r", "languageserver (R)", "R", &["--no-echo", "--no-restore", "-e", "languageserver::run()"], &["R", "-e", "install.packages('languageserver', repos='https://cloud.r-project.org')"], "R", false),
    prog("scala", "Metals (Scala)", "metals", &[], &["cs", "install", "metals"], "cs", false),
    prog("perl", "PerlNavigator", "perlnavigator", &["--stdio"], &[], "", false),
    prog("powershell", "PowerShell Editor Services", "pwsh", &["-NoLogo", "-NoProfile", "-Command", "Import-Module PowerShellEditorServices; Start-EditorServices -Stdio"], &[], "", false),
    prog("jdtls", "Eclipse JDT language server (Java)", "", &[], &[], "java", false),
];

fn spec(id: &str) -> Result<&'static Spec, String> { SPECS.iter().find(|s| s.id == id).ok_or_else(|| format!("Unknown language server: {}", id)) }

fn ls_home(app: &AppHandle, id: &str) -> Result<PathBuf, String> { Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("ls").join(id)) }

fn find_program(name: &str) -> Option<PathBuf> {
    if let Some((p, _)) = crate::runner::locate(name) { return Some(p); }
    let home = std::env::var_os("HOME").map(PathBuf::from)?;
    for d in [".cargo/bin", "go/bin", ".local/bin", ".dotnet/tools", ".ghcup/bin", ".opam/default/bin"] { let p = home.join(d).join(name); if p.exists() { return Some(p); } }
    None
}

fn general_command(app: &AppHandle, id: &str, cwd: Option<&str>) -> Result<Command, String> {
    let sp = spec(id)?;
    if id == "jdtls" { return jdtls_command(app, cwd); }
    if !sp.npm.is_empty() {
        let script = ls_home(app, id)?.join(sp.script);
        if !script.exists() { return Err(format!("{} is not installed", sp.label)); }
        let (node, env) = crate::runner::locate("node").ok_or("Node.js was not found")?;
        let mut c = Command::new(node); c.arg(&script).args(sp.args).env("PATH", env); Ok(c)
    } else {
        let prog = find_program(sp.program).ok_or_else(|| format!("{} is not installed", sp.label))?;
        let mut c = Command::new(prog);
        c.args(sp.args);
        if let Some((_, env)) = crate::runner::locate("node").or_else(|| crate::runner::locate("cargo")).or_else(|| crate::runner::locate("go")) { c.env("PATH", env); }
        Ok(c)
    }
}

#[derive(serde::Serialize)]
pub struct LsInfo { pub id: String, pub label: String, pub installed: bool, pub can_install: bool, pub needs: String, pub missing_tool: bool, pub confirm: bool, pub how: String }

#[tauri::command]
pub fn ls_status(app: AppHandle, id: String) -> Result<LsInfo, String> {
    let sp = spec(&id)?;
    let (installed, have_tool, can) = if id == "jdtls" {
        (jdtls_dir(&app)?.join("plugins").is_dir(), java_ok(), find_program("curl").is_some() && find_program("tar").is_some())
    } else {
        let installed = if !sp.npm.is_empty() { ls_home(&app, &id)?.join(sp.script).exists() } else { find_program(sp.program).is_some() };
        let have_tool = match sp.needs { "" => true, "node" => crate::runner::locate("node").is_some() && crate::runner::locate("npm").is_some(), t => find_program(t).is_some() };
        (installed, have_tool, !sp.npm.is_empty() || !sp.install.is_empty())
    };
    let how = if id == "jdtls" { "download from eclipse.org".to_string() } else if !sp.npm.is_empty() { format!("npm install {}", sp.npm.join(" ")) } else { sp.install.join(" ") };
    Ok(LsInfo { id, label: sp.label.into(), installed, can_install: !installed && have_tool && can, needs: sp.needs.into(), missing_tool: !installed && !have_tool, confirm: sp.confirm, how })
}

/* ---- Java: Eclipse JDT language server, downloaded from eclipse.org and run on the user's JDK ---- */

const JDTLS_URL: &str = "https://download.eclipse.org/jdtls/snapshots/jdt-language-server-latest.tar.gz";

fn jdtls_dir(app: &AppHandle) -> Result<PathBuf, String> { ls_home(app, "jdtls") }

/// A working JDK of version 17 or newer (the macOS `java` stub does not count).
fn java_ok() -> bool {
    let Some(j) = find_program("java") else { return false };
    let env = crate::runner::locate("java").map(|(_, e)| e).unwrap_or_default();
    match crate::runner::run_tool(&j, &["-version"], &env, Duration::from_secs(10)) {
        Some((true, out)) => {
            let v = out.split('"').nth(1).unwrap_or("");
            let major: u32 = v.trim_start_matches("1.").split(|c: char| !c.is_ascii_digit()).next().and_then(|x| x.parse().ok()).unwrap_or(0);
            major >= 17
        }
        _ => false,
    }
}

fn jdtls_command(app: &AppHandle, cwd: Option<&str>) -> Result<Command, String> {
    let dir = jdtls_dir(app)?;
    if !dir.join("plugins").is_dir() { return Err("The Java language server is not installed".into()); }
    if !java_ok() { return Err("Java 17 or newer is needed to run the Java language server".into()); }
    let launcher = std::fs::read_dir(dir.join("plugins")).map_err(|e| e.to_string())?.flatten()
        .map(|e| e.file_name().to_string_lossy().to_string())
        .find(|n| n.starts_with("org.eclipse.equinox.launcher_") && n.ends_with(".jar")).ok_or("The Java language server download is incomplete")?;
    let os = if cfg!(target_os = "macos") { "mac" } else if cfg!(target_os = "windows") { "win" } else { "linux" };
    let arm = if cfg!(target_arch = "aarch64") && dir.join(format!("config_{}_arm", os)).is_dir() { "_arm" } else { "" };
    let config = dir.join(format!("config_{}{}", os, arm));
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new(); cwd.unwrap_or("").hash(&mut h);
    let data = ls_home(app, "jdtls-data")?.join(format!("{:x}", h.finish()));
    std::fs::create_dir_all(&data).map_err(|e| e.to_string())?;
    let (java, env) = crate::runner::locate("java").ok_or("Java was not found")?;
    let mut c = Command::new(java);
    c.env("PATH", env).args(["-Declipse.application=org.eclipse.jdt.ls.core.id1", "-Dosgi.bundles.defaultStartLevel=4", "-Declipse.product=org.eclipse.jdt.ls.core.product", "-Dlog.level=NONE", "-Xmx1G", "--add-modules=ALL-SYSTEM", "--add-opens", "java.base/java.util=ALL-UNNAMED", "--add-opens", "java.base/java.lang=ALL-UNNAMED", "-jar"])
        .arg(dir.join("plugins").join(launcher)).arg("-configuration").arg(config).arg("-data").arg(data);
    Ok(c)
}

#[tauri::command]
pub async fn ls_install(app: AppHandle, id: String) -> Result<String, String> {
    let sp = spec(&id)?;
    let dir = ls_home(&app, &id)?;
    tauri::async_runtime::spawn_blocking(move || {
        if sp.id == "jdtls" {
            if !java_ok() { return Err("Java 17 or newer (a JDK) is needed for Java IntelliSense. Install one (for example from adoptium.net) and try again.".into()); }
            let curl = find_program("curl").ok_or("curl was not found")?; let tar = find_program("tar").ok_or("tar was not found")?;
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let tgz = dir.join("jdtls.tar.gz"); let (t, d) = (tgz.to_string_lossy().to_string(), dir.to_string_lossy().to_string());
            let env = std::ffi::OsString::from(std::env::var_os("PATH").unwrap_or_default());
            let (ok, out) = crate::runner::run_tool(&curl, &["-fsSL", "--proto", "=https", "-o", &t, JDTLS_URL], &env, Duration::from_secs(900)).ok_or("the download could not be started or took too long")?;
            if !ok { return Err(format!("Downloading the Java language server failed: {}", out.lines().last().unwrap_or("unknown error").trim())); }
            let (ok, out) = crate::runner::run_tool(&tar, &["-xzf", &t, "-C", &d], &env, Duration::from_secs(300)).ok_or("unpacking took too long")?;
            let _ = std::fs::remove_file(&tgz);
            if !ok || !dir.join("plugins").is_dir() { return Err(format!("Unpacking the Java language server failed: {}", out.lines().last().unwrap_or("unknown error").trim())); }
            return Ok(sp.label.to_string());
        }
        if !sp.npm.is_empty() {
            let (npm, env) = crate::runner::locate("npm").ok_or("npm was not found (it comes with Node.js).")?;
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let d = dir.to_string_lossy().to_string();
            let mut args: Vec<&str> = vec!["install", "--prefix", &d];
            args.extend_from_slice(sp.npm);
            args.extend_from_slice(&["--no-audit", "--no-fund", "--loglevel", "error"]);
            let (ok, out) = crate::runner::run_tool(&npm, &args, &env, Duration::from_secs(300)).ok_or("npm could not be started or took too long")?;
            if !ok { return Err(format!("npm could not download {}: {}", sp.label, out.lines().last().unwrap_or("unknown error").trim())); }
        } else {
            if sp.install.is_empty() { return Err(format!("{} has to be installed with your system's tools", sp.label)); }
            let tool = find_program(sp.install[0]).ok_or_else(|| format!("{} is needed to install {}", sp.install[0], sp.label))?;
            let env = crate::runner::locate(sp.needs).map(|(_, e)| e).unwrap_or_default();
            let (ok, out) = crate::runner::run_tool(&tool, &sp.install[1..], &env, Duration::from_secs(600)).ok_or("the installer could not be started or took too long")?;
            if !ok { return Err(format!("Installing {} failed: {}", sp.label, out.lines().last().unwrap_or("unknown error").trim())); }
        }
        Ok(sp.label.to_string())
    }).await.map_err(|e| e.to_string())?
}
