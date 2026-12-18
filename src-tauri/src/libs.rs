//! Completions drawn from the libraries a project has installed, for languages other than JavaScript and Python.
//!   Rust: crates named in Cargo.toml (vendor/, the cargo registry, path dependencies) are read from their own source.
//!   Go:   `go doc` lists what a package exports; `go list std` and go.mod give the import paths.
//!   Ruby: the library is `require`d by the project's own Ruby and asked what it defines.
//! Every list is `(name, kind, signature, doc)`, where kind is module / class / function / value.

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::Duration;

type Member = (String, String, String, String);

#[derive(Serialize, Default)]
pub struct Members { pub members: Vec<Member>, pub error: String, pub source: String }

fn fail(e: impl Into<String>) -> Members { Members { error: e.into(), ..Default::default() } }

fn run(cmd: &mut Command, secs: u64) -> Result<String, String> {
    let mut child = cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
    let start = std::time::Instant::now();
    loop {
        match child.try_wait().map_err(|e| e.to_string())? {
            Some(_) => break,
            None => { if start.elapsed() > Duration::from_secs(secs) { let _ = child.kill(); return Err("took too long".into()); } std::thread::sleep(Duration::from_millis(30)); }
        }
    }
    let out = child.wait_with_output().map_err(|e| e.to_string())?;
    if out.status.success() { Ok(String::from_utf8_lossy(&out.stdout).to_string()) } else { Err(String::from_utf8_lossy(&out.stderr).lines().next().unwrap_or("failed").to_string()) }
}

fn safe_path(s: &str) -> bool { !s.is_empty() && s.chars().all(|c| c.is_alphanumeric() || matches!(c, '_' | '-' | '.' | '/' | '~' | '@' | ':')) }
fn safe_ident(s: &str) -> bool { !s.is_empty() && s.chars().all(|c| c.is_alphanumeric() || c == '_') }

/* ------------------------------------------------------------------ Rust */

fn cargo_home() -> PathBuf {
    std::env::var_os("CARGO_HOME").map(PathBuf::from).or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".cargo"))).unwrap_or_default()
}

/// (name used in code, real crate name, path dependency) for every dependency of the Cargo.toml found above `dir`.
fn cargo_deps(dir: &Path) -> Option<(PathBuf, Vec<(String, String, Option<String>)>)> {
    let mut cur = Some(dir);
    for _ in 0..12 {
        let d = cur?;
        let f = d.join("Cargo.toml");
        if let Ok(text) = std::fs::read_to_string(&f) {
            let mut deps = vec![]; let mut in_deps = false; let mut table: Option<(String, Option<String>, Option<String>)> = None;
            let flush = |t: &mut Option<(String, Option<String>, Option<String>)>, deps: &mut Vec<(String, String, Option<String>)>| {
                if let Some((n, pkg, path)) = t.take() { deps.push((n.clone(), pkg.unwrap_or(n), path)); }
            };
            for raw in text.lines() {
                let l = raw.trim();
                if l.starts_with('[') {
                    flush(&mut table, &mut deps);
                    let h = l.trim_matches(|c| c == '[' || c == ']');
                    in_deps = h == "dependencies" || h == "dev-dependencies" || h == "build-dependencies" || h == "workspace.dependencies" || (h.starts_with("target.") && h.ends_with("dependencies"));
                    if let Some(n) = h.strip_prefix("dependencies.").or_else(|| h.strip_prefix("dev-dependencies.")).or_else(|| h.strip_prefix("build-dependencies.")) { table = Some((n.to_string(), None, None)); }
                    continue;
                }
                let kv = |key: &str, v: &str| -> Option<String> { let i = v.find(key)?; let r = &v[i + key.len()..]; let r = r.trim_start().strip_prefix('=')?.trim_start(); let r = r.strip_prefix('"')?; Some(r[..r.find('"')?].to_string()) };
                if let Some(t) = table.as_mut() {
                    if let Some(p) = kv("package", l) { if l.starts_with("package") { t.1 = Some(p); } }
                    if l.starts_with("path") { t.2 = kv("path", l); }
                } else if in_deps {
                    if let Some((k, v)) = l.split_once('=') {
                        let name = k.trim().to_string();
                        if name.is_empty() || name.contains(' ') { continue; }
                        let pkg = if v.contains("package") { kv("package", v) } else { None };
                        let path = if v.contains("path") { kv("path", v) } else { None };
                        deps.push((name.clone(), pkg.unwrap_or(name), path));
                    }
                }
            }
            flush(&mut table, &mut deps);
            return Some((d.to_path_buf(), deps));
        }
        cur = d.parent();
    }
    None
}

fn locked_version(project: &Path, krate: &str) -> Option<String> {
    let mut cur = Some(project);
    for _ in 0..6 {
        let d = cur?;
        if let Ok(t) = std::fs::read_to_string(d.join("Cargo.lock")) {
            let mut name = String::new();
            for l in t.lines() {
                if let Some(n) = l.strip_prefix("name = \"") { name = n.trim_end_matches('"').to_string(); }
                else if let Some(v) = l.strip_prefix("version = \"") { if name == krate { return Some(v.trim_end_matches('"').to_string()); } }
            }
            return None;
        }
        cur = d.parent();
    }
    None
}

fn find_crate(project: &Path, krate: &str, path_dep: &Option<String>) -> Option<PathBuf> {
    if let Some(p) = path_dep { let d = project.join(p); if d.is_dir() { return Some(d); } }
    let want = locked_version(project, krate);
    let mut roots = vec![project.join("vendor")];
    if let Ok(rd) = std::fs::read_dir(cargo_home().join("registry/src")) { for e in rd.flatten() { roots.push(e.path()); } }
    let mut best: Option<PathBuf> = None;
    for r in roots {
        let Ok(rd) = std::fs::read_dir(&r) else { continue };
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().to_string();
            if n == krate && r.ends_with("vendor") { return Some(e.path()); }
            if let Some(ver) = n.strip_prefix(&format!("{}-", krate)) {
                if !ver.chars().next().map(|c| c.is_ascii_digit()).unwrap_or(false) { continue; }
                if want.as_deref() == Some(ver) { return Some(e.path()); }
                if best.as_ref().map(|b| b.file_name() < e.path().file_name()).unwrap_or(true) { best = Some(e.path()); }
            }
        }
    }
    best
}

/// The text of a module and where its child files live.
struct Module { text: String, dir: PathBuf }

fn load_file_module(file: &Path) -> Option<Module> {
    let text = std::fs::read_to_string(file).ok()?;
    let stem = file.file_stem()?.to_string_lossy().to_string();
    let parent = file.parent()?.to_path_buf();
    let dir = if matches!(stem.as_str(), "lib" | "mod" | "main") { parent } else { parent.join(stem) };
    Some(Module { text: crate::packages::strip_comments(&text), dir })
}

fn first_token_after<'a>(s: &'a str, kw: &str) -> Option<&'a str> {
    let i = s.find(kw)? + kw.len();
    let r = s[i..].trim_start();
    let end = r.find(|c: char| !(c.is_alphanumeric() || c == '_' || c == '!')).unwrap_or(r.len());
    if end == 0 { None } else { Some(&r[..end]) }
}

/// Block text after the first `{` following `needle` (brace balanced).
fn block_after(text: &str, needle: &str) -> Option<String> {
    let i = text.find(needle)?; let rest = &text[i..]; let b = rest.find('{')?;
    let mut depth = 0; let mut out = String::new();
    for ch in rest[b..].chars() { if ch == '{' { depth += 1; if depth == 1 { continue; } } if ch == '}' { depth -= 1; if depth == 0 { break; } } out.push(ch); }
    Some(out)
}

fn descend(m: &Module, name: &str) -> Option<Module> {
    // `pub mod name;` -> a file, `pub mod name { ... }` -> inline
    for line in m.text.lines() {
        let t = line.trim();
        if let Some(rest) = t.strip_prefix("pub mod ").or_else(|| t.strip_prefix("pub(crate) mod ")) {
            let n: String = rest.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
            if n != name { continue; }
            if rest[n.len()..].trim_start().starts_with('{') {
                let body = block_after(&m.text, &format!("mod {}", name))?;
                return Some(Module { text: body, dir: m.dir.join(name) });
            }
            for f in [m.dir.join(format!("{}.rs", name)), m.dir.join(name).join("mod.rs")] { if let Some(x) = load_file_module(&f) { return Some(x); } }
        }
    }
    None
}

fn items_of(m: &Module, out: &mut Vec<Member>) {
    let text = &m.text; let mut depth = 0i32; let mut doc = String::new(); let mut macro_export = false;
    let lines: Vec<&str> = text.lines().collect(); let mut i = 0;
    while i < lines.len() {
        let raw = lines[i]; let t = raw.trim(); i += 1;
        let d0 = depth;
        for ch in raw.chars() { if ch == '{' { depth += 1; } else if ch == '}' { depth -= 1; } }
        if d0 != 0 { continue; }
        // doc comments were stripped with the other comments, so read them from nothing: keep names only
        let _ = &mut doc;
        if t.starts_with("#[macro_export") { macro_export = true; continue; }
        if t.starts_with("macro_rules!") { if macro_export { if let Some(n) = first_token_after(t, "macro_rules!") { out.push((format!("{}!", n), "function".into(), String::new(), String::new())); } } macro_export = false; continue; }
        let Some(mut rest) = t.strip_prefix("pub ") else { if !t.starts_with('#') && !t.is_empty() { macro_export = false; } continue };
        rest = rest.trim_start();
        if rest.starts_with("use ") {
            let mut full = rest.to_string(); let mut j = i;
            while !full.contains(';') && j < lines.len() { full.push(' '); full.push_str(lines[j].trim()); j += 1; }
            let body = full.trim_start_matches("use ").split(';').next().unwrap_or("").to_string();
            let names: Vec<String> = if let (Some(a), Some(b)) = (body.find('{'), body.rfind('}')) {
                body[a + 1..b].split(',').map(|x| x.trim().to_string()).collect()
            } else { vec![body.trim().to_string()] };
            for n in names {
                if n.is_empty() || n.contains('*') || n == "self" { continue; }
                let last = if let Some((_, alias)) = n.rsplit_once(" as ") { alias.trim().to_string() } else { n.rsplit("::").next().unwrap_or("").trim().to_string() };
                if last.is_empty() || last.contains('{') { continue; }
                let kind = if last.chars().next().map(|c| c.is_uppercase()).unwrap_or(false) { "class" } else { "value" };
                out.push((last, kind.into(), String::new(), String::new()));
            }
            continue;
        }
        let mut toks = rest.split_whitespace().peekable();
        while let Some(&tk) = toks.peek() { if matches!(tk, "unsafe" | "async" | "const" | "extern" | "default") && toks.clone().nth(1).map(|n| !n.starts_with(|c: char| c == '_' || c.is_alphabetic()) || matches!(n, "fn" | "unsafe" | "async" | "extern" | "struct")).unwrap_or(false) || tk.starts_with('"') { toks.next(); } else { break; } }
        let Some(kw) = toks.next() else { continue };
        let kind = match kw { "fn" => "function", "struct" | "enum" | "trait" | "type" | "union" => "class", "mod" => "module", "const" | "static" => "value", _ => continue };
        let Some(nm) = toks.next() else { continue };
        let name: String = nm.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
        if name.is_empty() { continue; }
        let sig = if kw == "fn" {
            let mut s = rest.to_string(); let mut j = i;
            while !s.contains('{') && !s.contains(';') && j < lines.len() && j < i + 6 { s.push(' '); s.push_str(lines[j].trim()); j += 1; }
            let after = &s[s.find(&name).map(|p| p + name.len()).unwrap_or(0)..];
            let end = after.find(|c| c == '{' || c == ';').unwrap_or(after.len());
            let sg = after[..end].trim().trim_end_matches("where").trim().to_string();
            if sg.len() > 140 { format!("{}…", &sg[..140.min(sg.len())]) } else { sg }
        } else { String::new() };
        out.push((name, kind.into(), sig, String::new()));
    }
}

/// Module a name is re-exported from (`pub use crate::value::{Value, Map};` -> the `value` module).
fn reexport_source(root: &Module, m: &Module, name: &str) -> Option<Module> {
    let text = &m.text;
    let mut pos = 0;
    while let Some(i) = text[pos..].find("pub use ") {
        let start = pos + i + 8; let end = text[start..].find(';').map(|e| start + e)?; pos = end;
        let stmt = text[start..end].split_whitespace().collect::<Vec<_>>().join(" ");
        let (prefix, names) = match stmt.find('{') { Some(b) => (stmt[..b].trim_end_matches("::").to_string(), stmt[b + 1..].trim_end_matches('}').to_string()), None => match stmt.rsplit_once("::") { Some((a, b)) => (a.to_string(), b.to_string()), None => continue } };
        if !names.split(',').any(|n| { let n = n.trim(); n == name || n.ends_with(&format!(" as {}", name)) || n.rsplit("::").next() == Some(name) }) { continue; }
        let mut segs: Vec<&str> = prefix.split("::").filter(|x| !x.is_empty()).collect();
        let mut cur = if segs.first() == Some(&"crate") { segs.remove(0); Module { text: root.text.clone(), dir: root.dir.clone() } } else { Module { text: m.text.clone(), dir: m.dir.clone() } };
        if segs.first() == Some(&"self") { segs.remove(0); }
        let mut ok = true;
        for sg in segs { match descend(&cur, sg) { Some(n) => cur = n, None => { ok = false; break; } } }
        if ok { return Some(cur); }
    }
    None
}

fn enum_variants(m: &Module, name: &str) -> Vec<Member> {
    let Some(body) = block_after(&m.text, &format!("enum {}", name)) else { return vec![] };
    let (mut depth, mut cur, mut out) = (0, String::new(), vec![]);
    for ch in body.chars() {
        match ch { '{' | '(' | '<' | '[' => { depth += 1; if depth == 1 && ch != '<' { cur.push(ch); } } '}' | ')' | '>' | ']' => { depth -= 1; } ',' if depth == 0 => { out.push(std::mem::take(&mut cur)); } _ => { if depth == 0 { cur.push(ch); } } }
    }
    out.push(cur);
    out.into_iter().filter_map(|v| { let n: String = v.trim().trim_start_matches('#').chars().skip_while(|c| !(c.is_alphabetic() || *c == '_')).take_while(|c| c.is_alphanumeric() || *c == '_').collect(); if n.is_empty() { None } else { Some((n, "class".to_string(), String::new(), String::new())) } }).collect()
}

fn rust_members_in(dir: &Path, krate: &str, chain: &[String]) -> Result<Members, String> {
    let (project, deps) = cargo_deps(dir).ok_or("No Cargo.toml found")?;
    let (_, real, path) = deps.iter().find(|(n, _, _)| n.replace('-', "_") == krate.replace('-', "_")).cloned().ok_or("Not a dependency of this project")?;
    let src = find_crate(&project, &real, &path).ok_or("The crate is not downloaded yet (run cargo build once)")?;
    let lib = ["src/lib.rs", "lib.rs"].iter().map(|p| src.join(p)).find(|p| p.exists()).ok_or("No library target")?;
    let mut m = load_file_module(&lib).ok_or("Could not read the crate")?;
    let root_mod = Module { text: m.text.clone(), dir: m.dir.clone() };
    for (i, c) in chain.iter().enumerate() {
        match descend(&m, c) {
            Some(n) => m = n,
            None => {
                if i + 1 == chain.len() {
                    let mut v = enum_variants(&m, c);
                    if v.is_empty() { if let Some(from) = reexport_source(&root_mod, &m, c) { v = enum_variants(&from, c); } }
                    if !v.is_empty() { return Ok(Members { members: v, source: src.to_string_lossy().to_string(), ..Default::default() }); }
                }
                return Ok(fail("That path has no public items to list"));
            }
        }
    }
    let mut out = vec![]; items_of(&m, &mut out);
    out.sort_by(|a, b| a.0.cmp(&b.0)); out.dedup_by(|a, b| a.0 == b.0);
    Ok(Members { members: out, source: src.to_string_lossy().to_string(), ..Default::default() })
}

#[tauri::command]
pub async fn rust_members(dir: String, krate: String, chain: Vec<String>) -> Result<Members, String> {
    if !safe_ident(&krate.replace('-', "_")) || chain.iter().any(|c| !safe_ident(c)) { return Err("Not a valid path".into()); }
    tauri::async_runtime::spawn_blocking(move || rust_members_in(Path::new(&dir), &krate, &chain).unwrap_or_else(fail)).await.map_err(|e| e.to_string())
}

/// Names (as written in code) of the project's dependencies, for deciding whether `foo::` is a crate.
#[tauri::command]
pub fn rust_crates(dir: String) -> Vec<String> {
    cargo_deps(Path::new(&dir)).map(|(_, d)| d.into_iter().map(|x| x.0.replace('-', "_")).collect()).unwrap_or_default()
}

/* ------------------------------------------------------------------ Go */

fn go_bin() -> Result<PathBuf, String> { crate::runner::locate("go").map(|(p, _)| p).ok_or_else(|| "Go was not found".to_string()) }

#[tauri::command]
pub async fn go_members(root: String, import_path: String) -> Result<Members, String> {
    if !safe_path(&import_path) { return Err("Not a valid import path".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let go = match go_bin() { Ok(g) => g, Err(e) => return fail(e) };
        let dir = if Path::new(&root).is_dir() { root.clone() } else { "/".into() };
        match run(Command::new(&go).args(["doc", "-short", &import_path]).current_dir(&dir), 20) {
            Err(e) => fail(e),
            Ok(text) => {
                let mut members = vec![];
                for l in text.lines() {
                    let l = l.trim_end(); if l.is_empty() || l.starts_with(' ') && !l.starts_with("    ") { continue; }
                    let t = l.trim_start();
                    let (kind, rest) = if let Some(r) = t.strip_prefix("func ") { ("function", r) } else if let Some(r) = t.strip_prefix("type ") { ("class", r) } else if let Some(r) = t.strip_prefix("const ") { ("value", r) } else if let Some(r) = t.strip_prefix("var ") { ("value", r) } else { continue };
                    let name: String = rest.chars().take_while(|c| c.is_alphanumeric() || *c == '_').collect();
                    if name.is_empty() || !name.chars().next().unwrap().is_uppercase() { continue; }
                    members.push((name.clone(), kind.to_string(), rest[name.len()..].trim().to_string(), String::new()));
                }
                members.sort_by(|a, b| a.0.cmp(&b.0)); members.dedup_by(|a, b| a.0 == b.0);
                Members { members, ..Default::default() }
            }
        }
    }).await.map_err(|e| e.to_string())
}

/// Import paths for `import "…"`: the standard library plus whatever go.mod requires.
#[tauri::command]
pub async fn go_packages(root: String) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut out: Vec<String> = vec![];
        if let Ok(go) = go_bin() {
            if let Ok(t) = run(Command::new(&go).args(["list", "std"]).current_dir(if Path::new(&root).is_dir() { &root } else { "/" }), 20) {
                out.extend(t.lines().filter(|l| !l.contains("internal") && !l.starts_with("vendor/") && !l.starts_with("cmd/")).map(|l| l.to_string()));
            }
        }
        if let Ok(t) = std::fs::read_to_string(Path::new(&root).join("go.mod")) {
            let mut in_req = false;
            for l in t.lines() {
                let l = l.trim();
                if l.starts_with("require (") { in_req = true; continue; }
                if in_req && l == ")" { in_req = false; continue; }
                let item = if in_req { Some(l) } else { l.strip_prefix("require ") };
                if let Some(i) = item { if let Some(p) = i.split_whitespace().next() { if !p.starts_with("//") { out.push(p.to_string()); } } }
            }
        }
        out.sort(); out.dedup(); out
    }).await.map_err(|e| e.to_string())
}

/* ------------------------------------------------------------------ Ruby */

const RUBY_SCRIPT: &str = r##"
require 'json'
req = JSON.parse(ARGV[0])
req['requires'].each { |r| begin; require r; rescue LoadError, StandardError; end }
begin
  obj = Object
  req['chain'].each { |c| obj = obj.const_get(c) }
rescue StandardError, NameError => e
  puts JSON.generate({ 'error' => e.message[0, 160] }); exit
end
out = []
if req['sep'] == '::'
  (obj.respond_to?(:constants) ? obj.constants : []).each do |c|
    v = (obj.const_get(c) rescue nil)
    out << [c.to_s, v.is_a?(Class) ? 'class' : v.is_a?(Module) ? 'module' : 'value', '', '']
  end
end
def fmt_params(ps)
  parts = ps.map do |t, n|
    case t
    when :req then n.to_s
    when :opt then "#{n} = ..."
    when :rest then "*#{n}"
    when :keyreq then "#{n}:"
    when :key then "#{n}: ..."
    when :keyrest then "**#{n}"
    when :block then "&#{n}"
    else n.to_s
    end
  end
  '(' + parts.join(', ') + ')'
end
if obj.is_a?(Class) && req['sep'] == '.'
  init = (obj.instance_method(:initialize) rescue nil)
  out << ['new', 'function', init ? fmt_params(init.parameters) : '()', '']
end
if obj.respond_to?(:methods)
  (obj.methods - Object.methods).each do |m|
    sig = begin
      fmt_params(obj.method(m).parameters)
    rescue StandardError
      ''
    end
    out << [m.to_s, 'function', sig, '']
  end
end
puts JSON.generate({ 'members' => out.first(700) })
"##;

#[tauri::command]
pub async fn ruby_members(root: String, requires: Vec<String>, chain: Vec<String>, sep: String) -> Result<Members, String> {
    if requires.iter().any(|r| !safe_path(r)) || chain.iter().any(|c| !safe_ident(c)) || !(sep == "." || sep == "::") { return Err("Not a valid name".into()); }
    tauri::async_runtime::spawn_blocking(move || {
        let Some((ruby, _)) = crate::runner::locate("ruby") else { return fail("Ruby was not found") };
        let req = serde_json::json!({ "requires": requires, "chain": chain, "sep": sep }).to_string();
        let dir = if Path::new(&root).is_dir() { root.clone() } else { "/".into() };
        let mut cmd = Command::new(&ruby); cmd.args(["-e", RUBY_SCRIPT, &req]).current_dir(&dir);
        if Path::new(&dir).join("Gemfile").exists() { /* gems are found on the normal load path; bundler is not forced */ }
        match run(&mut cmd, 12) {
            Err(e) => fail(e),
            Ok(t) => {
                let v: serde_json::Value = serde_json::from_str(t.lines().last().unwrap_or("")).unwrap_or_default();
                let members = v.get("members").and_then(|m| m.as_array()).map(|a| a.iter().filter_map(|r| { let r = r.as_array()?; Some((r.first()?.as_str()?.to_string(), r.get(1)?.as_str()?.to_string(), r.get(2)?.as_str()?.to_string(), String::new())) }).collect()).unwrap_or_default();
                Members { members, error: v.get("error").and_then(|e| e.as_str()).unwrap_or("").to_string(), source: ruby.to_string_lossy().to_string() }
            }
        }
    }).await.map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fixture() -> PathBuf {
        let d = std::env::temp_dir().join(format!("ex-libs-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let c = d.join("vendor/demo-lib/src/net");
        std::fs::create_dir_all(&c).unwrap();
        std::fs::write(d.join("Cargo.toml"), "[package]\nname = \"app\"\n\n[dependencies]\ndemo-lib = \"1\"\nrenamed = { package = \"other\", version = \"2\" }\n").unwrap();
        std::fs::write(d.join("vendor/demo-lib/src/lib.rs"), "//! docs\npub mod net;\npub mod inline {\n    pub fn inside() {}\n}\n/// Does a thing.\npub fn run<T: Clone>(x: T, y: &str) -> Result<T, Error> {\n    let hidden = 1;\n    Ok(x)\n}\npub struct Config { pub a: u8 }\npub enum Mode { Fast, Slow(u8), Custom { n: u8 } }\nfn private() {}\npub(crate) fn crate_only() {}\npub use self::net::{Client, Server as Srv};\n#[macro_export]\nmacro_rules! shout { () => {}; }\npub const LIMIT: u32 = 3;\n").unwrap();
        std::fs::write(c.join("mod.rs"), "pub struct Client;\npub struct Server;\npub fn connect() {}\n").unwrap();
        d
    }

    #[test]
    fn rust_crate_items_come_from_the_crate_source() {
        let d = fixture();
        assert_eq!(rust_crates(d.to_string_lossy().to_string()), vec!["demo_lib".to_string(), "renamed".to_string()]);
        let r = rust_members_in(&d, "demo_lib", &[]).unwrap();
        let names: Vec<&str> = r.members.iter().map(|m| m.0.as_str()).collect();
        for n in ["net", "inline", "run", "Config", "Mode", "Client", "Srv", "shout!", "LIMIT"] { assert!(names.contains(&n), "{} missing in {:?}", n, names); }
        assert!(!names.contains(&"private") && !names.contains(&"crate_only") && !names.contains(&"hidden") && !names.contains(&"inside"), "{:?}", names);
        let run = r.members.iter().find(|m| m.0 == "run").unwrap();
        assert!(run.2.contains("(x: T, y: &str)") && run.2.contains("Result<T, Error>"), "{:?}", run);
        let net: Vec<String> = rust_members_in(&d, "demo_lib", &["net".into()]).unwrap().members.into_iter().map(|m| m.0).collect();
        assert!(net.contains(&"connect".to_string()) && net.contains(&"Client".to_string()), "{:?}", net);
        let inline: Vec<String> = rust_members_in(&d, "demo_lib", &["inline".into()]).unwrap().members.into_iter().map(|m| m.0).collect();
        assert_eq!(inline, vec!["inside".to_string()]);
        let variants: Vec<String> = rust_members_in(&d, "demo_lib", &["Mode".into()]).unwrap().members.into_iter().map(|m| m.0).collect();
        assert_eq!(variants, vec!["Fast", "Slow", "Custom"]);
        std::fs::write(d.join("vendor/demo-lib/src/lib.rs"), std::fs::read_to_string(d.join("vendor/demo-lib/src/lib.rs")).unwrap() + "pub use crate::val::{Kind, Other};\npub mod val;\n").unwrap();
        std::fs::write(d.join("vendor/demo-lib/src/val.rs"), "pub enum Kind { Null, Bool(bool), Text(String) }\npub struct Other;\n").unwrap();
        let k: Vec<String> = rust_members_in(&d, "demo_lib", &["Kind".into()]).unwrap().members.into_iter().map(|m| m.0).collect();
        assert_eq!(k, vec!["Null", "Bool", "Text"], "re-exported enum");
        assert!(rust_members_in(&d, "not_a_dep", &[]).is_err());
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn go_lists_what_a_package_exports() {
        if go_bin().is_err() { return; }
        let r = tauri::async_runtime::block_on(go_members("/".into(), "strings".into())).unwrap();
        assert!(r.members.iter().any(|m| m.0 == "Contains" && m.1 == "function"), "{:?} {}", r.members.iter().take(3).collect::<Vec<_>>(), r.error);
        let std = tauri::async_runtime::block_on(go_packages("/".into())).unwrap();
        assert!(std.contains(&"net/http".to_string()));
    }

    #[test]
    fn ruby_reports_what_a_library_defines() {
        if crate::runner::locate("ruby").is_none() { return; }
        let r = tauri::async_runtime::block_on(ruby_members("/".into(), vec!["json".into()], vec!["JSON".into()], ".".into())).unwrap();
        assert!(r.members.iter().any(|m| m.0 == "parse" && m.1 == "function"), "{:?} {}", r.members.iter().take(3).collect::<Vec<_>>(), r.error);
        let c = tauri::async_runtime::block_on(ruby_members("/".into(), vec!["set".into()], vec!["Set".into()], "::".into())).unwrap();
        assert!(c.error.is_empty());
        let bad = tauri::async_runtime::block_on(ruby_members("/".into(), vec![], vec!["NoSuchThing".into()], ".".into())).unwrap();
        assert!(!bad.error.is_empty());
    }
}
