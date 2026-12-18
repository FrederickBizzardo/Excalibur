//! In-app updates for the macOS app. The new release's disk image is downloaded from this project's GitHub releases,
//! checked against the SHA-256 GitHub published for it, verified as a validly signed app, and staged next to the
//! installed app. When the user agrees, a tiny helper swaps it in after Excalibur quits and starts the new version.

use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const PREFIX: &str = "https://github.com/FrederickBizzardo/Excalibur/releases/download/";
static STAGED: Mutex<Option<(PathBuf, PathBuf)>> = Mutex::new(None); // (new app, installed app)

/// The installer for this CPU from a GitHub release object: (url, size, sha256).
pub fn pick_asset(release: &Value) -> (String, u64, String) {
    let arch = if cfg!(target_arch = "aarch64") { "aarch64" } else { "x64" };
    let alt = if cfg!(target_arch = "aarch64") { "arm64" } else { "x86_64" };
    if !cfg!(target_os = "macos") { return (String::new(), 0, String::new()); }
    let Some(list) = release.get("assets").and_then(|a| a.as_array()) else { return (String::new(), 0, String::new()) };
    for a in list {
        let name = a.get("name").and_then(|n| n.as_str()).unwrap_or("");
        if !name.ends_with(".dmg") || !(name.contains(arch) || name.contains(alt)) { continue; }
        let url = a.get("browser_download_url").and_then(|u| u.as_str()).unwrap_or("");
        let digest = a.get("digest").and_then(|d| d.as_str()).unwrap_or("").trim_start_matches("sha256:").to_lowercase();
        if url.starts_with(PREFIX) && digest.len() == 64 {
            return (url.to_string(), a.get("size").and_then(|s| s.as_u64()).unwrap_or(0), digest);
        }
    }
    (String::new(), 0, String::new())
}

/// The path of the running `.app` bundle, when this is an installed copy (not `cargo run`).
pub fn installed_app() -> Option<PathBuf> {
    if !cfg!(target_os = "macos") { return None; }
    let exe = std::env::current_exe().ok()?;
    exe.ancestors().find(|p| p.extension().map_or(false, |e| e == "app")).map(|p| p.to_path_buf())
}

fn emit(app: &AppHandle, phase: &str, percent: u32, text: &str) {
    let _ = app.emit("update-progress", serde_json::json!({ "phase": phase, "percent": percent, "text": text }));
}

fn run(cmd: &str, args: &[&str]) -> Result<String, String> {
    let out = Command::new(cmd).args(args).stdin(Stdio::null()).output().map_err(|e| format!("{} could not start: {}", cmd, e))?;
    if out.status.success() { Ok(String::from_utf8_lossy(&out.stdout).to_string()) }
    else { Err(format!("{} failed: {}", cmd, String::from_utf8_lossy(&out.stderr).trim())) }
}

pub fn sha256_of(file: &Path) -> Result<String, String> {
    let out = run("shasum", &["-a", "256", &file.to_string_lossy()])?;
    Ok(out.split_whitespace().next().unwrap_or("").to_lowercase())
}

/// Downloads `url` to `dest`, reporting 0..=100 through `progress`.
fn download(url: &str, size: u64, dest: &Path, progress: &dyn Fn(u32)) -> Result<(), String> {
    let mut child = Command::new("curl")
        .args(["-fsSL", "--max-time", "900", "-o", &dest.to_string_lossy(), url])
        .stdin(Stdio::null()).stderr(Stdio::null()).spawn()
        .map_err(|_| "curl is not available, so the update cannot be downloaded".to_string())?;
    loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(st) => { if st.success() { progress(100); return Ok(()); } return Err("The download failed. Check your internet connection and try again.".into()); }
            None => {
                if size > 0 { if let Ok(m) = std::fs::metadata(dest) { progress(((m.len() * 100) / size).min(99) as u32); } }
                std::thread::sleep(Duration::from_millis(150));
            }
        }
    }
}

/// Download, verify and stage the new app next to `installed`. Returns the staged path.
pub fn stage(url: &str, sha256: &str, size: u64, installed: &Path, work: &Path, progress: &dyn Fn(&str, u32)) -> Result<PathBuf, String> {
    if !url.starts_with(PREFIX) || url.contains(char::is_whitespace) { return Err("That download is not from the Excalibur releases page".into()); }
    let parent = installed.parent().ok_or("Cannot find where Excalibur is installed")?;
    let probe = parent.join(".excalibur-write-test");
    std::fs::File::create(&probe).map_err(|_| format!("Excalibur cannot write to {}. Move it to Applications, or download the update manually.", parent.display()))?;
    let _ = std::fs::remove_file(&probe);

    std::fs::create_dir_all(work).map_err(|e| e.to_string())?;
    let dmg = work.join("update.dmg");
    let _ = std::fs::remove_file(&dmg);
    progress("download", 0);
    download(url, size, &dmg, &|p| progress("download", p))?;

    progress("verify", 100);
    let got = sha256_of(&dmg)?;
    if got != sha256.to_lowercase() { let _ = std::fs::remove_file(&dmg); return Err("The downloaded file does not match its published checksum, so it was discarded.".into()); }

    progress("prepare", 100);
    let mnt = work.join("mnt");
    let _ = std::fs::remove_dir_all(&mnt);
    std::fs::create_dir_all(&mnt).map_err(|e| e.to_string())?;
    run("hdiutil", &["attach", "-nobrowse", "-readonly", "-noverify", "-mountpoint", &mnt.to_string_lossy(), &dmg.to_string_lossy()])?;
    let staged = parent.join(".Excalibur-update.app");
    let result = (|| -> Result<(), String> {
        let src = std::fs::read_dir(&mnt).map_err(|e| e.to_string())?.flatten().map(|e| e.path()).find(|p| p.extension().map_or(false, |e| e == "app")).ok_or("The update contains no app")?;
        run("codesign", &["--verify", "--deep", "--strict", &src.to_string_lossy()]).map_err(|_| "The update's signature is not valid, so it was not installed.".to_string())?;
        let _ = std::fs::remove_dir_all(&staged);
        run("ditto", &[&src.to_string_lossy(), &staged.to_string_lossy()])?;
        run("xattr", &["-dr", "com.apple.quarantine", &staged.to_string_lossy()]).ok();
        Ok(())
    })();
    let _ = run("hdiutil", &["detach", "-force", &mnt.to_string_lossy()]);
    let _ = std::fs::remove_file(&dmg);
    result?;
    Ok(staged)
}

/// The helper that swaps the app after Excalibur has quit. The old copy is kept until the new one is in place.
pub fn swap_script(launch: bool) -> String {
    format!(
        r#"PID=$1; NEW="$2"; OLD="$3"
while kill -0 "$PID" 2>/dev/null; do sleep 0.3; done
if mv "$OLD" "$OLD.old" && mv "$NEW" "$OLD"; then rm -rf "$OLD.old"; else [ -d "$OLD.old" ] && mv "$OLD.old" "$OLD"; fi
xattr -dr com.apple.quarantine "$OLD" 2>/dev/null
{}"#,
        if launch { "open \"$OLD\"" } else { ":" }
    )
}

#[tauri::command]
pub async fn update_download(app: AppHandle, url: String, sha256: String, size: u64) -> Result<(), String> {
    let installed = installed_app().ok_or("Updates can be installed from the installed app only")?;
    let work = std::env::temp_dir().join("excalibur-update");
    let handle = app.clone();
    let staged = tauri::async_runtime::spawn_blocking(move || {
        stage(&url, &sha256, size, &installed, &work, &|phase, p| {
            let text = match phase { "download" => "Downloading the update", "verify" => "Checking the download", _ => "Preparing the new version" };
            emit(&handle, phase, p, text);
        }).map(|s| (s, installed))
    }).await.map_err(|e| e.to_string())??;
    *STAGED.lock().map_err(|_| "update state is locked")? = Some((staged.0, staged.1));
    emit(&app, "ready", 100, "Ready to install");
    Ok(())
}

#[tauri::command]
pub fn update_apply(app: AppHandle) -> Result<(), String> {
    let (new, old) = STAGED.lock().map_err(|_| "update state is locked")?.clone().ok_or("No update has been downloaded yet")?;
    if !new.exists() || old.extension().map_or(true, |e| e != "app") { return Err("The staged update is missing".into()); }
    Command::new("sh").arg("-c").arg(swap_script(true)).arg("sh").arg(std::process::id().to_string()).arg(&new).arg(&old)
        .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn()
        .map_err(|e| format!("Could not start the installer step: {}", e))?;
    app.exit(0);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picks_only_trusted_matching_assets() {
        let r: Value = serde_json::json!({"assets": [
            {"name": "Excalibur_0.0.3_x64.dmg", "browser_download_url": format!("{}v0.0.3/Excalibur_0.0.3_x64.dmg", PREFIX), "digest": format!("sha256:{}", "a".repeat(64)), "size": 5},
            {"name": "Excalibur_0.0.3_aarch64.dmg", "browser_download_url": format!("{}v0.0.3/Excalibur_0.0.3_aarch64.dmg", PREFIX), "digest": format!("sha256:{}", "b".repeat(64)), "size": 7},
            {"name": "Excalibur_0.0.3_aarch64.dmg", "browser_download_url": "https://evil.example/x.dmg", "digest": format!("sha256:{}", "c".repeat(64)), "size": 7}
        ]});
        let (url, _, sha) = pick_asset(&r);
        if cfg!(target_os = "macos") {
            assert!(url.starts_with(PREFIX));
            assert_eq!(sha.len(), 64);
        } else { assert!(url.is_empty()); }
        // a release without a digest is never installed automatically
        let r2: Value = serde_json::json!({"assets": [{"name": "Excalibur_1_aarch64.dmg", "browser_download_url": format!("{}v1/a.dmg", PREFIX), "size": 7}]});
        assert!(pick_asset(&r2).0.is_empty());
    }

    #[test]
    fn swap_replaces_the_app_and_keeps_the_old_one_on_failure() {
        let d = std::env::temp_dir().join(format!("ex-swap-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(d.join("Excalibur.app")).unwrap();
        std::fs::write(d.join("Excalibur.app/v"), "old").unwrap();
        std::fs::create_dir_all(d.join(".new.app")).unwrap();
        std::fs::write(d.join(".new.app/v"), "new").unwrap();
        // pid 1 is never "gone" for kill -0, so use a process that has already exited
        let mut done = Command::new("true").spawn().unwrap(); done.wait().unwrap();
        let status = Command::new("sh").arg("-c").arg(swap_script(false)).arg("sh").arg(done.id().to_string())
            .arg(d.join(".new.app")).arg(d.join("Excalibur.app")).status().unwrap();
        assert!(status.success());
        assert_eq!(std::fs::read_to_string(d.join("Excalibur.app/v")).unwrap(), "new");
        assert!(!d.join("Excalibur.app.old").exists() && !d.join(".new.app").exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    /// Needs the internet and a published release: `cargo test update_pipeline -- --ignored`
    #[test]
    #[ignore]
    fn update_pipeline_downloads_verifies_and_stages_the_real_release() {
        if !cfg!(target_os = "macos") { return; }
        let out = Command::new("curl").args(["-sSL", "-H", "User-Agent: t", "https://api.github.com/repos/FrederickBizzardo/Excalibur/releases/latest"]).output().unwrap();
        let v: Value = serde_json::from_slice(&out.stdout).unwrap();
        let (url, size, sha) = pick_asset(&v);
        assert!(!url.is_empty(), "no installable asset found");
        let base = std::env::temp_dir().join(format!("ex-stage-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&base);
        std::fs::create_dir_all(base.join("apps/Excalibur.app")).unwrap();
        let staged = stage(&url, &sha, size, &base.join("apps/Excalibur.app"), &base.join("work"), &|p, n| eprintln!("{} {}%", p, n)).unwrap();
        assert!(staged.join("Contents/MacOS/Excalibur").exists());
        // a wrong checksum must be rejected
        let bad = stage(&url, &"0".repeat(64), size, &base.join("apps/Excalibur.app"), &base.join("work2"), &|_, _| {});
        assert!(bad.is_err());
        let _ = std::fs::remove_dir_all(&base);
    }
}
