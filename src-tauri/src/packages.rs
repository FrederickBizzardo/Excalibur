//! Package-aware IntelliSense. JavaScript and TypeScript projects: the type definitions of the packages in the open
//! project's `package.json` (read from `node_modules`, including `@types/*` and the packages' own dependencies) are
//! handed to the editor, so imports complete and hover exactly like in VS Code. Python: the members of the modules a file
//! imports are read by importing them with the project's own interpreter.

use serde::Serialize;
use std::collections::{HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

const MAX_FILES_PER_PKG: usize = 900;
const MAX_BYTES_PER_PKG: usize = 6_000_000;
const MAX_BYTES_TOTAL: usize = 18_000_000;
const SKIP: &[&str] = &["typescript", "@types/node"]; // the editor already has the language's own and Node's globals

#[derive(Serialize, Default)]
pub struct Scan { pub packages: Vec<String>, pub files: Vec<(String, String)>, pub truncated: bool }

fn read_json(p: &Path) -> Option<serde_json::Value> { serde_json::from_str(&std::fs::read_to_string(p).ok()?).ok() }

fn pkg_dir(root: &Path, name: &str) -> Option<PathBuf> {
    let mut cur = Some(root);
    for _ in 0..14 {
        let d = cur?;
        let p = d.join("node_modules").join(name);
        if p.is_dir() { return Some(p); }
        cur = d.parent();
    }
    None
}

fn types_name(name: &str) -> String { format!("@types/{}", name.trim_start_matches('@').replace('/', "__")) }

fn collect(dir: &Path, out: &mut Vec<(String, String)>, bytes: &mut usize, count: &mut usize) {
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    let mut entries: Vec<_> = rd.flatten().collect();
    // a package's entry points sit at the top: files before folders, so a size cap never cuts the main types off
    entries.sort_by_key(|e| (e.path().is_dir(), e.file_name()));
    for e in entries {
        if *count >= MAX_FILES_PER_PKG || *bytes >= MAX_BYTES_PER_PKG { return; }
        let p = e.path();
        let name = e.file_name().to_string_lossy().to_string();
        if p.is_dir() {
            if matches!(name.as_str(), "node_modules" | "test" | "tests" | "__tests__" | "docs" | "examples" | ".git") { continue; }
            collect(&p, out, bytes, count);
        } else if name.ends_with(".d.ts") || name.ends_with(".d.mts") || name.ends_with(".d.cts") {
            if let Ok(t) = std::fs::read_to_string(&p) { *bytes += t.len(); *count += 1; out.push((p.to_string_lossy().to_string(), t)); }
        }
    }
}

fn slim_manifest(dir: &Path) -> Option<(String, String)> {
    let p = dir.join("package.json");
    let v = read_json(&p)?;
    let mut o = serde_json::Map::new();
    for k in ["name", "version", "types", "typings", "main", "module", "exports", "type", "typesVersions"] { if let Some(x) = v.get(k) { o.insert(k.into(), x.clone()); } }
    Some((p.to_string_lossy().to_string(), serde_json::Value::Object(o).to_string()))
}

pub fn scan_project(root: &Path) -> Scan {
    let Some(manifest) = read_json(&root.join("package.json")) else { return Scan::default() };
    let mut names = vec![];
    for k in ["dependencies", "devDependencies", "peerDependencies"] {
        if let Some(o) = manifest.get(k).and_then(|d| d.as_object()) { for n in o.keys() { names.push(n.clone()); } }
    }
    scan_names(root, names)
}

/// Types for the named packages, looked up from `start` upwards (so monorepos, workspaces and hoisted installs work).
pub fn scan_names(start: &Path, names: Vec<String>) -> Scan {
    let root = start;
    let mut scan = Scan::default();
    let mut queue: VecDeque<(String, u8)> = names.into_iter().map(|n| (n, 0)).collect();
    let mut seen: HashSet<String> = HashSet::new();
    let mut total = 0usize;
    while let Some((name, depth)) = queue.pop_front() {
        if !seen.insert(name.clone()) || SKIP.contains(&name.as_str()) { continue; }
        if total >= MAX_BYTES_TOTAL { scan.truncated = true; break; }
        // a package ships its own types, or DefinitelyTyped provides them as @types/<name>
        let mut dirs: Vec<PathBuf> = vec![];
        if let Some(d) = pkg_dir(root, &name) { dirs.push(d); }
        if !name.starts_with("@types/") { if let Some(d) = pkg_dir(root, &types_name(&name)) { dirs.push(d); } }
        let mut got_any = false;
        for d in &dirs {
            let (mut files, mut bytes, mut count) = (vec![], 0usize, 0usize);
            collect(d, &mut files, &mut bytes, &mut count);
            if count >= MAX_FILES_PER_PKG || bytes >= MAX_BYTES_PER_PKG { scan.truncated = true; }
            if !files.is_empty() {
                if let Some(m) = slim_manifest(d) { scan.files.push(m); }
                total += bytes; scan.files.extend(files); got_any = true;
            }
            // the package's own dependencies often hold the types it refers to (csstype, prop-types ...)
            if depth < 3 {
                if let Some(pj) = read_json(&d.join("package.json")) {
                    for k in ["dependencies", "peerDependencies"] {
                        if let Some(o) = pj.get(k).and_then(|x| x.as_object()) { for n in o.keys() { queue.push_back((n.clone(), depth + 1)); } }
                    }
                }
            }
        }
        if got_any && depth == 0 { scan.packages.push(name); }
    }
    scan
}

/// Package name of an import specifier ("lodash/fp" -> "lodash", "@a/b/c" -> "@a/b"); None for relative, builtin or URL imports.
fn spec_package(spec: &str) -> Option<String> {
    if spec.is_empty() || spec.starts_with('.') || spec.starts_with('/') || spec.starts_with("node:") || spec.contains(':') || spec.starts_with('#') || spec.starts_with("~") { return None; }
    let mut it = spec.split('/');
    let first = it.next()?;
    if first.starts_with('@') { Some(format!("{}/{}", first, it.next()?)) } else { Some(first.to_string()) }
}

#[tauri::command]
pub async fn pkg_resolve(from_dir: String, specs: Vec<String>) -> Result<Scan, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut names: Vec<String> = specs.iter().filter_map(|s| spec_package(s)).collect();
        names.sort(); names.dedup();
        scan_names(Path::new(&from_dir), names)
    }).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn pkg_scan(root: String) -> Result<Scan, String> {
    tauri::async_runtime::spawn_blocking(move || scan_project(Path::new(&root))).await.map_err(|e| e.to_string())
}

/// A cheap fingerprint of what `pkg_scan` would read, so the editor only rescans after an install or a package.json change.
#[tauri::command]
pub fn pkg_stamp(root: String) -> String {
    let r = Path::new(&root);
    let t = |p: PathBuf| std::fs::metadata(p).and_then(|m| m.modified()).ok().and_then(|m| m.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
    format!("{}:{}:{}", t(r.join("package.json")), t(r.join("node_modules")), t(r.join("node_modules/.package-lock.json")))
}

/* ------------------------------------------------------------------ Python */

#[derive(Serialize)]
pub struct PyMembers { pub members: Vec<(String, String, String, String)>, pub error: String, pub python: String }

const PY_SCRIPT: &str = r#"
import sys, json, importlib, inspect
req = json.loads(sys.argv[1])
try:
    obj = importlib.import_module(req["module"])
    for a in req.get("chain", []):
        obj = getattr(obj, a)
except BaseException as e:
    print(json.dumps({"error": str(e)[:200]})); sys.exit(0)
out = []
for n in dir(obj):
    if n.startswith("_"): continue
    try: v = getattr(obj, n)
    except BaseException: continue
    kind = "module" if inspect.ismodule(v) else "class" if inspect.isclass(v) else "function" if callable(v) else "value"
    sig = ""
    try: sig = str(inspect.signature(v))
    except BaseException: pass
    try: doc = (inspect.getdoc(v) or "").strip().split("\n")[0][:180]
    except BaseException: doc = ""
    out.append([n, kind, sig, doc])
    if len(out) >= 700: break
print(json.dumps({"members": out}))
"#;

fn python_for(root: &Path) -> Option<PathBuf> {
    for rel in [".venv/bin/python", "venv/bin/python", "env/bin/python", ".venv/Scripts/python.exe", "venv/Scripts/python.exe"] {
        let p = root.join(rel);
        if p.exists() { return Some(p); }
    }
    crate::runner::locate("python3").or_else(|| crate::runner::locate("python")).map(|(p, _)| p)
}

#[tauri::command]
pub async fn py_members(root: String, module: String, chain: Vec<String>) -> Result<PyMembers, String> {
    if !module.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '.') || chain.iter().any(|c| !c.chars().all(|x| x.is_alphanumeric() || x == '_')) {
        return Err("Not a valid module name".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let rootp = PathBuf::from(&root);
        let py = python_for(&rootp).ok_or("Python was not found")?;
        let req = serde_json::json!({ "module": module, "chain": chain }).to_string();
        let mut child = Command::new(&py).args(["-c", PY_SCRIPT, &req]).current_dir(if rootp.is_dir() { &rootp } else { Path::new("/") })
            .stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().map_err(|e| e.to_string())?;
        let start = std::time::Instant::now();
        loop {
            match child.try_wait().map_err(|e| e.to_string())? {
                Some(_) => break,
                None => { if start.elapsed() > Duration::from_secs(10) { let _ = child.kill(); return Err("Importing the module took too long".into()); } std::thread::sleep(Duration::from_millis(30)); }
            }
        }
        let out = child.wait_with_output().map_err(|e| e.to_string())?;
        let v: serde_json::Value = serde_json::from_slice(&out.stdout).map_err(|_| "The module could not be inspected".to_string())?;
        let members = v.get("members").and_then(|m| m.as_array()).map(|a| a.iter().filter_map(|r| {
            let r = r.as_array()?; Some((r.first()?.as_str()?.to_string(), r.get(1)?.as_str()?.to_string(), r.get(2)?.as_str()?.to_string(), r.get(3)?.as_str()?.to_string()))
        }).collect()).unwrap_or_default();
        Ok(PyMembers { members, error: v.get("error").and_then(|e| e.as_str()).unwrap_or("").to_string(), python: py.to_string_lossy().to_string() })
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scans_project_types_and_their_dependencies() {
        let d = std::env::temp_dir().join(format!("ex-pkg-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let nm = d.join("node_modules");
        std::fs::create_dir_all(nm.join("@types/react")).unwrap();
        std::fs::create_dir_all(nm.join("csstype")).unwrap();
        std::fs::create_dir_all(nm.join("lib/dist")).unwrap();
        std::fs::write(d.join("package.json"), r#"{"dependencies":{"react":"18","lib":"1"},"devDependencies":{"@types/react":"18"}}"#).unwrap();
        std::fs::write(nm.join("@types/react/package.json"), r#"{"name":"@types/react","types":"index.d.ts","dependencies":{"csstype":"3"}}"#).unwrap();
        std::fs::write(nm.join("@types/react/index.d.ts"), "export function useState<T>(v: T): [T, (x: T) => void];").unwrap();
        std::fs::write(nm.join("csstype/index.d.ts"), "export interface Props {}").unwrap();
        std::fs::write(nm.join("csstype/package.json"), r#"{"name":"csstype"}"#).unwrap();
        std::fs::write(nm.join("lib/package.json"), r#"{"name":"lib","types":"dist/index.d.ts"}"#).unwrap();
        std::fs::write(nm.join("lib/dist/index.d.ts"), "export declare const x: number;").unwrap();
        let s = scan_project(&d);
        let names: Vec<&str> = s.files.iter().map(|(p, _)| p.rsplit("node_modules/").next().unwrap()).collect();
        assert!(names.contains(&"@types/react/index.d.ts"), "{:?}", names);
        assert!(names.contains(&"csstype/index.d.ts"), "transitive dependency types: {:?}", names);
        assert!(names.contains(&"lib/dist/index.d.ts") && names.contains(&"lib/package.json"), "{:?}", names);
        assert!(s.packages.contains(&"react".to_string()) && s.packages.contains(&"lib".to_string()));
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn python_members_come_from_the_real_module() {
        let r = tauri::async_runtime::block_on(py_members("/".into(), "math".into(), vec![]));
        let Ok(r) = r else { return }; // no python on this machine
        assert!(r.members.iter().any(|m| m.0 == "sqrt" && m.1 == "function"), "{:?}", r.members.iter().take(5).collect::<Vec<_>>());
        let bad = tauri::async_runtime::block_on(py_members("/".into(), "no_such_module_xyz".into(), vec![])).unwrap();
        assert!(bad.members.is_empty() && !bad.error.is_empty());
        assert!(tauri::async_runtime::block_on(py_members("/".into(), "os; import x".into(), vec![])).is_err());
    }
}

/* ------------------------------------------------------------------ project CSS classes */

#[derive(Serialize, Default)]
pub struct CssScan { pub classes: Vec<(String, String, u32, String)>, pub files: Vec<String>, pub stamp: String }

const CSS_EXT: &[&str] = &["css", "scss", "sass", "less", "pcss", "postcss"];
const CSS_SKIP: &[&str] = &["node_modules", ".git", "dist", "build", "target", ".next", ".nuxt", ".svelte-kit", "vendor", "out", "coverage", ".venv", "venv", "__pycache__"];

fn walk_css(dir: &Path, depth: u8, out: &mut Vec<PathBuf>) {
    if depth > 8 || out.len() >= 500 { return; }
    let Ok(rd) = std::fs::read_dir(dir) else { return };
    for e in rd.flatten() {
        let p = e.path(); let name = e.file_name().to_string_lossy().to_string();
        if p.is_dir() { if !CSS_SKIP.contains(&name.as_str()) && !name.starts_with('.') { walk_css(&p, depth + 1, out); } }
        else if p.extension().and_then(|x| x.to_str()).map(|x| CSS_EXT.contains(&x.to_lowercase().as_str())).unwrap_or(false)
            || (name.starts_with("tailwind.config.") || name == "postcss.config.js" || name == "postcss.config.cjs") { out.push(p); }
    }
}

pub(crate) fn strip_comments(s: &str) -> String {
    let b = s.as_bytes(); let mut o = String::with_capacity(s.len()); let mut i = 0;
    while i < b.len() {
        if b[i] == b'/' && i + 1 < b.len() && b[i + 1] == b'*' { i += 2; while i + 1 < b.len() && !(b[i] == b'*' && b[i + 1] == b'/') { if b[i] == b'\n' { o.push('\n'); } i += 1; } i += 2; }
        else if b[i] == b'/' && i + 1 < b.len() && b[i + 1] == b'/' && (i == 0 || b[i - 1] != b':') { while i < b.len() && b[i] != b'\n' { i += 1; } }
        else { let ch = s[i..].chars().next().unwrap(); o.push(ch); i += ch.len_utf8(); }
    }
    o
}

fn scan_css_text(text: &str, file: &str, out: &mut Vec<(String, String, u32, String)>) {
    let t = strip_comments(text);
    let chars: Vec<char> = t.chars().collect();
    let mut i = 0; let mut seg_start = 0; let mut line = 1u32; let mut seg_line = 1u32;
    while i < chars.len() {
        let c = chars[i];
        if c == '\n' { line += 1; }
        if c == ';' || c == '}' { seg_start = i + 1; seg_line = line; }
        else if c == '{' {
            let prelude: String = chars[seg_start..i].iter().collect();
            let pl = prelude.trim();
            // a rule body, trimmed to something readable
            let mut depth = 1; let mut j = i + 1;
            while j < chars.len() && depth > 0 { if chars[j] == '{' { depth += 1; } else if chars[j] == '}' { depth -= 1; } j += 1; }
            let body: String = chars[i..j.min(chars.len())].iter().collect();
            let rule: String = format!("{} {}", pl, body).lines().take(10).collect::<Vec<_>>().join("\n");
            let rule = if rule.chars().count() > 420 { rule.chars().take(420).collect::<String>() + " …" } else { rule };
            if let Some(name) = pl.strip_prefix("@utility ").or_else(|| pl.strip_prefix("@utility\t")) {
                let n = name.trim().trim_end_matches("-*").to_string();
                if !n.is_empty() && !n.contains('*') { out.push((n, file.to_string(), seg_line + (prelude.len() - prelude.trim_start().len()).min(0) as u32, rule.clone())); }
            } else if !pl.starts_with('@') && !pl.contains(';') {
                let pc: Vec<char> = pl.chars().collect(); let mut k = 0; let mut seen: Vec<String> = vec![];
                while k < pc.len() {
                    if pc[k] == '.' && (k == 0 || !pc[k - 1].is_ascii_digit()) {
                        let mut m = k + 1; let mut name = String::new();
                        while m < pc.len() && (pc[m].is_alphanumeric() || pc[m] == '-' || pc[m] == '_' || (pc[m] == '\\' && m + 1 < pc.len())) {
                            if pc[m] == '\\' { m += 1; }
                            name.push(pc[m]); m += 1;
                        }
                        if !name.is_empty() && !name.chars().next().unwrap().is_ascii_digit() && !seen.contains(&name) { seen.push(name); }
                        k = m;
                    } else { k += 1; }
                }
                // the line the selector starts on (first non-blank line of the prelude)
                let lead = prelude.chars().take_while(|c| c.is_whitespace()).filter(|c| *c == '\n').count() as u32;
                for n in seen { out.push((n, file.to_string(), seg_line + lead, rule.clone())); }
            }
            seg_start = i + 1; seg_line = line;
        }
        i += 1;
    }
}

#[tauri::command]
pub async fn css_classes(root: String, stamp_only: bool) -> Result<CssScan, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut files = vec![]; walk_css(Path::new(&root), 0, &mut files);
        let mut newest = 0u64;
        for f in &files { if let Ok(m) = std::fs::metadata(f).and_then(|m| m.modified()) { if let Ok(d) = m.duration_since(std::time::UNIX_EPOCH) { newest = newest.max(d.as_secs()); } } }
        let stamp = format!("{}:{}", files.len(), newest);
        let mut scan = CssScan { stamp, ..Default::default() };
        scan.files = files.iter().map(|f| f.to_string_lossy().to_string()).collect();
        if stamp_only { return scan; }
        for f in files.iter().filter(|f| f.extension().and_then(|x| x.to_str()).map(|x| CSS_EXT.contains(&x)).unwrap_or(false)) {
            let Ok(meta) = std::fs::metadata(f) else { continue };
            if meta.len() > 2_000_000 { continue; }
            let Ok(text) = std::fs::read_to_string(f) else { continue };
            let rel = f.strip_prefix(&root).unwrap_or(f).to_string_lossy().to_string();
            scan_css_text(&text, &rel, &mut scan.classes);
            if scan.classes.len() > 20_000 { break; }
        }
        scan
    }).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod css_tests {
    use super::*;
    #[test]
    fn finds_project_classes_and_utilities() {
        let mut out = vec![];
        scan_css_text("/* .ignored { } */\n.btn, .btn-primary:hover {\n  color: red;\n}\n@layer components {\n  .card > .title { margin: 0.5rem; }\n}\n@utility tab-4 {\n  tab-size: 4;\n}\n.a { width: 1.5px; }\n@media (min-width: 640px) { .md-only { display: none } }", "a.css", &mut out);
        let names: Vec<&str> = out.iter().map(|c| c.0.as_str()).collect();
        for n in ["btn", "btn-primary", "card", "title", "tab-4", "a", "md-only"] { assert!(names.contains(&n), "{} missing in {:?}", n, names); }
        assert!(!names.contains(&"ignored") && !names.contains(&"5px") && !names.contains(&"5rem"), "{:?}", names);
        let btn = out.iter().find(|c| c.0 == "btn").unwrap();
        assert!(btn.3.contains("color: red") && btn.2 == 2 || btn.2 == 1, "{:?}", btn);
    }
}
