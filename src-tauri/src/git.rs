//! Thin bridge to the user's `git` binary. The UI builds the argument lists; nothing here goes
//! through a shell, so arguments can never be interpreted as shell syntax.

use serde::Serialize;
use std::io::Write;
use std::process::{Command, Stdio};

#[derive(Serialize)]
pub struct GitOut {
    code: i32,
    stdout: String,
    stderr: String,
}

#[tauri::command]
pub async fn git_exec(cwd: String, args: Vec<String>, stdin: Option<String>) -> Result<GitOut, String> {
    tauri::async_runtime::spawn_blocking(move || {
        // GUI apps launched from the Dock get a minimal PATH; add the usual Homebrew locations.
        let mut path = std::env::var("PATH").unwrap_or_default();
        for extra in ["/opt/homebrew/bin", "/usr/local/bin"] {
            if !path.split(':').any(|p| p == extra) {
                path.push(':');
                path.push_str(extra);
            }
        }

        let mut cmd = Command::new("git");
        cmd.args(["-c", "core.quotepath=false"])
            .args(&args)
            .current_dir(&cwd)
            .env("PATH", path)
            .env("GIT_TERMINAL_PROMPT", "0") // never block waiting for a password prompt
            .env("GIT_EDITOR", "true") // merges/rebases must not open an editor
            .env("GIT_PAGER", "cat")
            .env("LC_MESSAGES", "C")
            .stdin(if stdin.is_some() { Stdio::piped() } else { Stdio::null() })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        let mut child = cmd.spawn().map_err(|e| {
            if e.kind() == std::io::ErrorKind::NotFound {
                "Git is not installed (or not on your PATH)".to_string()
            } else {
                e.to_string()
            }
        })?;
        if let (Some(text), Some(mut pipe)) = (stdin, child.stdin.take()) {
            let _ = pipe.write_all(text.as_bytes());
        }
        let out = child.wait_with_output().map_err(|e| e.to_string())?;
        Ok(GitOut {
            code: out.status.code().unwrap_or(-1),
            stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
        })
    })
    .await
    .map_err(|e| e.to_string())?
}
