//! File-system commands backing the explorer and editor.

use serde::Serialize;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

#[derive(Serialize)]
pub struct Entry {
    name: String,
    path: String,
    is_dir: bool,
}

fn es<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[tauri::command]
pub fn fs_read_dir(path: String) -> Result<Vec<Entry>, String> {
    let mut out = Vec::new();
    for entry in fs::read_dir(&path).map_err(es)? {
        let entry = entry.map_err(es)?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if name == ".git" || name == ".DS_Store" {
            continue;
        }
        let p = entry.path();
        out.push(Entry {
            is_dir: p.is_dir(),
            path: p.to_string_lossy().into_owned(),
            name,
        });
    }
    out.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then(a.name.to_lowercase().cmp(&b.name.to_lowercase()))
    });
    Ok(out)
}

#[tauri::command]
pub fn fs_read_file(path: String) -> Result<String, String> {
    let meta = fs::metadata(&path).map_err(es)?;
    if meta.len() > 8 * 1024 * 1024 {
        return Err("File is too large to open (over 8 MB)".into());
    }
    let bytes = fs::read(&path).map_err(es)?;
    String::from_utf8(bytes).map_err(|_| "This is not a UTF-8 text file".to_string())
}

#[tauri::command]
pub fn fs_write_file(path: String, content: String) -> Result<(), String> {
    fs::write(path, content).map_err(es)
}

#[tauri::command]
pub fn fs_create_file(path: String) -> Result<(), String> {
    fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&path)
        .map(|_| ())
        .map_err(|e| match e.kind() {
            std::io::ErrorKind::AlreadyExists => "A file with that name already exists".into(),
            _ => e.to_string(),
        })
}

#[tauri::command]
pub fn fs_create_dir(path: String) -> Result<(), String> {
    fs::create_dir(&path).map_err(|e| match e.kind() {
        std::io::ErrorKind::AlreadyExists => "A folder with that name already exists".into(),
        _ => e.to_string(),
    })
}

#[tauri::command]
pub fn fs_rename(from: String, to: String) -> Result<(), String> {
    if Path::new(&to).exists() {
        return Err("Something with that name already exists".into());
    }
    fs::rename(from, to).map_err(es)
}

/// Moves to the system trash instead of deleting permanently.
#[tauri::command]
pub fn fs_delete(path: String) -> Result<(), String> {
    trash::delete(path).map_err(es)
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    fs::create_dir_all(to)?;
    for entry in fs::read_dir(from)? {
        let entry = entry?;
        let target = to.join(entry.file_name());
        if entry.path().is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else {
            fs::copy(entry.path(), target)?;
        }
    }
    Ok(())
}

#[tauri::command]
pub fn fs_duplicate(path: String) -> Result<String, String> {
    let src = PathBuf::from(&path);
    let parent = src.parent().ok_or("No parent folder")?;
    let stem = src.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let ext = src.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
    let mut n = 1;
    let target = loop {
        let label = if n == 1 { " copy".to_string() } else { format!(" copy {n}") };
        let candidate = parent.join(format!("{stem}{label}{ext}"));
        if !candidate.exists() {
            break candidate;
        }
        n += 1;
    };
    if src.is_dir() {
        copy_dir(&src, &target).map_err(es)?;
    } else {
        fs::copy(&src, &target).map_err(es)?;
    }
    Ok(target.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn fs_reveal(path: String) -> Result<(), String> {
    let result = if cfg!(target_os = "macos") {
        Command::new("open").args(["-R", &path]).spawn()
    } else if cfg!(windows) {
        Command::new("explorer").arg(format!("/select,{path}")).spawn()
    } else {
        let dir = Path::new(&path).parent().unwrap_or(Path::new("/")).to_path_buf();
        Command::new("xdg-open").arg(dir).spawn()
    };
    result.map(|_| ()).map_err(es)
}
