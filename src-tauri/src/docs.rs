//! Official documentation: fetched on demand from the projects' own repositories (raw markdown / reStructuredText),
//! plus a helper to open official sites in the default browser. Only fixed, trusted hosts are allowed.

use std::process::{Command, Stdio};

const HOSTS: &[&str] = &["https://raw.githubusercontent.com/"];

fn allowed_page(url: &str) -> bool {
    url.starts_with("https://") && !url.contains(char::is_whitespace) && !url.contains('"') && !url.contains('\'') && !url.contains('`')
}

#[tauri::command]
pub async fn doc_fetch(url: String) -> Result<String, String> {
    if !HOSTS.iter().any(|h| url.starts_with(h)) || !allowed_page(&url) {
        return Err("That source is not on the list of trusted documentation hosts".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let out = Command::new("curl")
            .args(["-fsSL", "--max-time", "12", "--max-filesize", "1500000", &url])
            .stdin(Stdio::null())
            .output()
            .map_err(|_| "curl is not available, so documentation cannot be downloaded".to_string())?;
        if !out.status.success() {
            return Err("Could not download this page. Check your internet connection (everything else works offline).".to_string());
        }
        String::from_utf8(out.stdout).map_err(|_| "The page is not valid text".to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    if !allowed_page(&url) { return Err("Only https links can be opened".into()); }
    #[cfg(target_os = "macos")]
    let r = Command::new("open").arg(&url).spawn();
    #[cfg(target_os = "windows")]
    let r = Command::new("cmd").args(["/C", "start", "", &url]).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let r = Command::new("xdg-open").arg(&url).spawn();
    r.map(|_| ()).map_err(|e| format!("Could not open the browser: {}", e))
}

#[derive(serde::Serialize)]
pub struct UpdateInfo {
    pub current: String, pub latest: String, pub available: bool, pub url: String, pub notes: String, pub published: bool,
    /// the installer for this computer (macOS disk image), with the checksum GitHub computed for it
    pub asset_url: String, pub asset_size: u64, pub sha256: String,
    /// true when the running copy is an installed app that can replace itself
    pub can_install: bool,
}

const RELEASES: &str = "https://api.github.com/repos/FrederickBizzardo/Excalibur/releases/latest";

fn version_parts(v: &str) -> Vec<u64> {
    v.trim().trim_start_matches(['v', 'V']).split(|c: char| !c.is_ascii_digit()).filter(|p| !p.is_empty()).filter_map(|p| p.parse().ok()).collect()
}

fn newer(latest: &str, current: &str) -> bool {
    let (a, b) = (version_parts(latest), version_parts(current));
    for i in 0..a.len().max(b.len()) {
        let (x, y) = (a.get(i).copied().unwrap_or(0), b.get(i).copied().unwrap_or(0));
        if x != y { return x > y; }
    }
    false
}

/// Asks GitHub for the newest published release of Excalibur and compares it with this build.
#[tauri::command]
pub async fn update_check() -> Result<UpdateInfo, String> {
    let current = env!("CARGO_PKG_VERSION").to_string();
    let body = tauri::async_runtime::spawn_blocking(|| {
        Command::new("curl")
            .args(["-sSL", "--max-time", "10", "-H", "Accept: application/vnd.github+json", "-H", "User-Agent: Excalibur-updater", RELEASES])
            .stdin(Stdio::null())
            .output()
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|_| "curl is not available, so updates cannot be checked".to_string())?;
    if !body.status.success() { return Err("Could not reach GitHub. Check your internet connection.".into()); }
    let v: serde_json::Value = serde_json::from_slice(&body.stdout).map_err(|_| "GitHub sent an answer I could not read".to_string())?;
    let tag = v.get("tag_name").and_then(|t| t.as_str());
    let Some(tag) = tag else {
        // no release has been published yet (404) or the API is rate limiting
        return Ok(UpdateInfo { current: current.clone(), latest: current, available: false, url: String::new(), notes: String::new(), published: false, asset_url: String::new(), asset_size: 0, sha256: String::new(), can_install: false });
    };
    let (asset_url, asset_size, sha256) = crate::updater::pick_asset(&v);
    Ok(UpdateInfo {
        can_install: !asset_url.is_empty() && !sha256.is_empty() && crate::updater::installed_app().is_some(),
        asset_url, asset_size, sha256,
        available: newer(tag, &current),
        latest: tag.trim_start_matches('v').to_string(),
        url: v.get("html_url").and_then(|u| u.as_str()).unwrap_or("https://github.com/FrederickBizzardo/Excalibur/releases").to_string(),
        notes: v.get("body").and_then(|u| u.as_str()).unwrap_or("").chars().take(600).collect(),
        current,
        published: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn compares_versions() {
        assert!(newer("v1.2.0", "1.1.9"));
        assert!(newer("1.10.0", "1.9.0"));
        assert!(!newer("1.0.0", "1.0.0"));
        assert!(!newer("v0.9", "1.0.0"));
        assert!(newer("1.0.1", "1.0"));
    }

    #[test]
    fn only_https_without_odd_characters() {
        assert!(allowed_page("https://go.dev/doc/"));
        assert!(!allowed_page("file:///etc/passwd"));
        assert!(!allowed_page("https://a.b/c d"));
        assert!(!allowed_page("https://a.b/\"x"));
    }
}
