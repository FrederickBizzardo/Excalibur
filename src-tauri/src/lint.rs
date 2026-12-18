//! Error checking ("problems" underlines). Runs the language's own front end on a scratch copy of the
//! editor buffer, so the text does not need to be saved: Python (ast + a small analyser), C / C++ (cc -fsyntax-only),
//! Java (javac) and Rust (rustc --emit=metadata). JavaScript, TypeScript, JSON and CSS are checked inside the editor.

#[path = "fixer.rs"]
mod fixer;
#[path = "checkers.rs"]
mod checkers;

use crate::runner::{locate, missing, run_tool, Missing};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

/// One text change of a suggested fix (1-based line / column, end exclusive).
#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Edit {
    line: u32,
    col: u32,
    end_line: u32,
    end_col: u32,
    text: String,
}

#[derive(Serialize, Deserialize, Clone, Default)]
pub struct Fix {
    title: String,
    edits: Vec<Edit>,
}

#[derive(Serialize, Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
pub struct Diag {
    #[serde(default)]
    fixes: Vec<Fix>,
    #[serde(default, skip_serializing)]
    cands: Vec<Cand>,
    #[serde(default, skip_serializing)]
    elsewhere: Vec<Elsewhere>,
    line: u32,
    col: Option<u32>,
    end_line: Option<u32>,
    end_col: Option<u32>,
    severity: String,
    message: String,
    source: String,
    code: Option<String>,
    unnecessary: bool,
}

/// A name that is in scope where an unknown name was written (sent by the Python analyser).
#[derive(Deserialize, Clone, Default)]
pub struct Cand {
    name: String,
    kind: String,
}

/// Where the unknown name does exist: a different function's local variable or parameter.
#[derive(Deserialize, Clone, Default)]
pub struct Elsewhere {
    #[serde(default)]
    name: Option<String>,
    func: Option<String>,
    line: u32,
    ty: Option<String>,
}

#[derive(Serialize)]
pub struct LintResult {
    diags: Vec<Diag>,
    unavailable: Option<Missing>,
}

static COUNTER: AtomicU32 = AtomicU32::new(0);
const PY_SCRIPT: &str = include_str!("lint_py.py");
const LIMIT: Duration = Duration::from_secs(12);

fn diag(line: u32, col: u32, sev: &str, msg: String, source: &str, code: Option<String>) -> Diag {
    Diag { line, col: Some(col.max(1)), severity: sev.into(), message: msg, source: source.into(), code, ..Default::default() }
}

fn has_cargo_manifest(dir: Option<&str>) -> bool {
    let mut d = match dir {
        Some(d) => PathBuf::from(d),
        None => return false,
    };
    for _ in 0..8 {
        if d.join("Cargo.toml").is_file() {
            return true;
        }
        if !d.pop() {
            break;
        }
    }
    false
}

/* ---------------------------------------------------------------- python */
/// Damerau–Levenshtein (optimal string alignment) distance on chars.
fn edit_distance(a: &[char], b: &[char]) -> usize {
    let (n, m) = (a.len(), b.len());
    let mut d = vec![vec![0usize; m + 1]; n + 1];
    for i in 0..=n { d[i][0] = i; }
    for j in 0..=m { d[0][j] = j; }
    for i in 1..=n {
        for j in 1..=m {
            let cost = usize::from(a[i - 1] != b[j - 1]);
            d[i][j] = (d[i - 1][j] + 1).min(d[i][j - 1] + 1).min(d[i - 1][j - 1] + cost);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] {
                d[i][j] = d[i][j].min(d[i - 2][j - 2] + 1);
            }
        }
    }
    d[n][m]
}

/// Split snake_case / camelCase into lowercase words.
fn words_of(s: &str) -> Vec<String> {
    let mut out = vec![];
    let mut cur = String::new();
    let mut prev_lower = false;
    for c in s.chars() {
        if c == '_' || c == '$' { if !cur.is_empty() { out.push(std::mem::take(&mut cur)); } prev_lower = false; continue; }
        if c.is_uppercase() && prev_lower && !cur.is_empty() { out.push(std::mem::take(&mut cur)); }
        prev_lower = c.is_lowercase() || c.is_ascii_digit();
        cur.extend(c.to_lowercase());
    }
    if !cur.is_empty() { out.push(cur); }
    out
}

/// How likely `cand` is what the user meant by `typed` (higher is better, None = not plausible).
/// Only real typos qualify: a small edit distance relative to the length, a case slip, a plural / suffix slip,
/// or the same words in another order. "name" never suggests "age".
fn score(typed: &str, cand: &Cand) -> Option<f32> {
    let t: Vec<char> = typed.chars().collect();
    let c: Vec<char> = cand.name.chars().collect();
    if t.len() < 2 || c.len() < 2 || typed == cand.name { return None; }
    let (tl, cl) = (typed.to_lowercase(), cand.name.to_lowercase());
    let tl_c: Vec<char> = tl.chars().collect();
    let cl_c: Vec<char> = cl.chars().collect();
    let mut best: Option<f32> = None;
    let mut put = |v: f32| best = Some(best.map_or(v, |b: f32| b.max(v)));
    if tl == cl { put(100.0); }                                            // Name vs name
    let mut tw = words_of(typed); let mut cw = words_of(&cand.name);
    tw.sort(); cw.sort();
    if tw.len() > 1 && tw == cw { put(90.0); }                              // user_name vs name_user
    if tl.replace('_', "") == cl.replace('_', "") { put(95.0); }            // user_name vs userName
    let d = edit_distance(&tl_c, &cl_c);
    let longest = t.len().max(c.len());
    // allowed edits: 1 for short names (<=4 letters, and only if the first letter agrees), 2 up to 8, then 3
    let allowed = if longest <= 4 { 1 } else if longest <= 8 { 2 } else { 3 };
    if d <= allowed && (longest > 4 || tl_c[0] == cl_c[0]) && d * 3 <= longest + 1 {
        let mut v = 80.0 - 15.0 * d as f32;
        if tl_c.first() == cl_c.first() { v += 6.0; }
        if tl_c.last() == cl_c.last() { v += 3.0; }
        put(v);
    }
    best.map(|b| match cand.kind.as_str() {
        "param" | "variable" => b + 4.0,   // things the user wrote beat builtins
        _ => b,
    })
}

fn default_for(ty: Option<&str>) -> &'static str {
    match ty {
        Some("str") => "\"\"",
        Some("int") => "0",
        Some("float") => "0.0",
        Some("list") => "[]",
        Some("dict") => "{}",
        _ => "None",
    }
}

/// Turn the analyser's raw findings for a not-defined name into ranked, accurate fixes.
fn python_fixes(d: &mut Diag, text: &str) {
    if d.code.as_deref() != Some("undefined-name") { return; }
    let (Some(col), Some(end_line), Some(end_col)) = (d.col, d.end_line, d.end_col) else { return };
    let line = d.line;
    // the name as written, to rank against
    let typed = text.lines().nth(line as usize - 1).map(|l| {
        let cs: Vec<char> = l.chars().collect();
        cs[(col as usize - 1).min(cs.len())..(end_col as usize - 1).min(cs.len())].iter().collect::<String>()
    }).unwrap_or_default();
    if typed.is_empty() { return; }
    let mut ranked: Vec<(f32, &Cand)> = d.cands.iter().filter_map(|c| score(&typed, c).map(|s| (s, c))).collect();
    ranked.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal).then(a.1.name.cmp(&b.1.name)));
    let mut fixes = vec![];
    for (_, c) in ranked.iter().take(2) {
        let what = match c.kind.as_str() { "param" => "parameter", "builtin" => "built-in", _ => "variable" };
        fixes.push(Fix {
            title: format!("Change “{}” to “{}” ({})", typed, c.name, what),
            edits: vec![Edit { line, col, end_line, end_col, text: c.name.clone() }],
        });
    }
    let indent: String = text.lines().nth(line as usize - 1).map(|l| l.chars().take_while(|c| *c == ' ' || *c == '\t').collect()).unwrap_or_default();
    if let Some(e) = d.elsewhere.first() {
        let place = match &e.func { Some(f) => format!("{}() on line {}", f, e.line), None => format!("line {}", e.line) };
        d.message = format!("“{}” is not defined. It only exists inside {} — each function has its own variables.", typed, place);
        let (value, how) = match e.ty.as_deref() {
            Some("str") => (format!("input(\"{}: \")", typed), "read it from the user"),
            Some("int") => (format!("int(input(\"{}: \"))", typed), "read a whole number from the user"),
            Some("float") => (format!("float(input(\"{}: \"))", typed), "read a number from the user"),
            other => (default_for(other).to_string(), "start it with an empty value"),
        };
        let title = format!("Create “{}” here and {}", typed, how);
        fixes.push(Fix { title, edits: vec![Edit { line, col: 1, end_line: line, end_col: 1, text: format!("{}{} = {}\n", indent, typed, value) }] });
    } else {
        fixes.push(Fix {
            title: format!("Define “{}” as a placeholder (None) before this line", typed),
            edits: vec![Edit { line, col: 1, end_line: line, end_col: 1, text: format!("{}{} = None\n", indent, typed) }],
        });
    }
    d.fixes.extend(fixes);
    d.cands.clear();
}

fn python(work: &Path, text: &str) -> Result<Vec<Diag>, Missing> {
    let (py, env) = locate("python3")
        .or_else(|| locate("python"))
        .ok_or_else(|| missing("python", "Python 3", "needed to check Python code for errors"))?;
    let file = work.join("main.py");
    let _ = std::fs::write(&file, text);
    let Some((_, out)) = run_tool(&py, &["-I", "-c", PY_SCRIPT, &file.to_string_lossy()], &env, LIMIT) else { return Ok(vec![]) };
    let Some(line) = out.lines().find(|l| l.starts_with("__EXDIAG__")) else { return Ok(vec![]) };
    let mut diags: Vec<Diag> = serde_json::from_str(&line["__EXDIAG__".len()..]).unwrap_or_default();
    diags.iter_mut().for_each(|d| { python_fixes(d, text); fixer::python(d, text); });
    Ok(diags)
}

/* ---------------------------------------------------------------- c / c++ */
fn cpp(work: &Path, name: &str, text: &str, dir: Option<&str>) -> Result<Vec<Diag>, Missing> {
    let lower = name.to_ascii_lowercase();
    if lower.ends_with(".h") || lower.ends_with(".hpp") || lower.ends_with(".hh") {
        return Ok(vec![]); // headers are checked where they are included
    }
    let is_c = lower.ends_with(".c");
    let names: &[&str] = if is_c { &["cc", "gcc", "clang"] } else { &["c++", "g++", "clang++"] };
    let (cc, env) = names
        .iter()
        .find_map(|n| locate(n))
        .ok_or_else(|| missing("cc", if is_c { "A C compiler (clang or gcc)" } else { "A C++ compiler (clang++ or g++)" }, "needed to check C / C++ code for errors"))?;
    let file = work.join(if is_c { "main.c" } else { "main.cpp" });
    let _ = std::fs::write(&file, text);
    let fs = file.to_string_lossy().into_owned();
    let mut args: Vec<&str> = vec!["-fsyntax-only", "-Wall", "-fno-color-diagnostics", "-fdiagnostics-show-option", "-fdiagnostics-parseable-fixits"];
    if !is_c {
        args.push("-std=c++17");
    }
    if let Some(d) = dir {
        args.push("-I");
        args.push(d);
    }
    args.push(&fs);
    let Some((_, out)) = run_tool(&cc, &args, &env, LIMIT) else { return Ok(vec![]) };

    let mut res: Vec<Diag> = vec![];
    let mut last_ours = false;
    for l in out.lines() {
        // path:line:col: kind: message
        if let Some(fx) = l.strip_prefix("fix-it:") {
            if last_ours {
                if let (Some(d), Some(edit)) = (res.last_mut(), parse_fixit(fx, &fs)) {
                    let title = if edit.text.is_empty() {
                        "Remove the highlighted text".to_string()
                    } else if edit.line == edit.end_line && edit.col == edit.end_col {
                        format!("Insert “{}”", edit.text.trim())
                    } else {
                        format!("Replace with “{}”", edit.text.trim())
                    };
                    d.fixes.push(Fix { title, edits: vec![edit] });
                }
            }
            continue;
        }
        let Some(rest) = l.strip_prefix(fs.as_str()).and_then(|r| r.strip_prefix(':')) else {
            if let Some(i) = l.find(": note: ") {
                if last_ours && l.contains(':') && !l.starts_with(' ') {
                    if let Some(d) = res.last_mut() {
                        if d.message.matches("\nnote:").count() < 3 {
                            d.message.push_str("\nnote: ");
                            d.message.push_str(&l[i + 8..]);
                        }
                    }
                }
            } else if l.contains(": error: ") || l.contains(": fatal error: ") || l.contains(": warning: ") {
                last_ours = false; // diagnostic located in a header
            }
            continue;
        };
        let mut it = rest.splitn(3, ':');
        let (Some(ln), Some(cl), Some(tail)) = (it.next(), it.next(), it.next()) else { continue };
        let (Ok(ln), Ok(cl)) = (ln.trim().parse::<u32>(), cl.trim().parse::<u32>()) else { continue };
        let tail = tail.trim_start();
        let (sev, msg) = if let Some(m) = tail.strip_prefix("fatal error: ") {
            ("error", m)
        } else if let Some(m) = tail.strip_prefix("error: ") {
            ("error", m)
        } else if let Some(m) = tail.strip_prefix("warning: ") {
            ("warning", m)
        } else if let Some(m) = tail.strip_prefix("note: ") {
            if last_ours {
                if let Some(d) = res.last_mut() {
                    if d.message.matches("\nnote:").count() < 3 {
                        d.message.push_str("\nnote: ");
                        d.message.push_str(m);
                    }
                }
            }
            continue;
        } else {
            continue;
        };
        let (msg, code) = match msg.rfind(" [-W") {
            Some(i) if msg.ends_with(']') => (msg[..i].to_string(), Some(msg[i + 2..msg.len() - 1].to_string())),
            _ => (msg.to_string(), None),
        };
        res.push(diag(ln, cl, sev, msg, if is_c { "clang" } else { "clang" }, code));
        last_ours = true;
    }
    Ok(res)
}

/// `"file":{3:30-3:30}:";"`  (the part after `fix-it:`)
fn parse_fixit(s: &str, file: &str) -> Option<Edit> {
    let s = s.strip_prefix('"')?.strip_prefix(file)?.strip_prefix("\":{")?;
    let (range, text) = s.split_once("}:\"")?;
    let (a, b) = range.split_once('-')?;
    let (l1, c1) = a.split_once(':')?;
    let (l2, c2) = b.split_once(':')?;
    let text = text.strip_suffix('"')?;
    let mut out = String::new();
    let mut it = text.chars().peekable();
    while let Some(c) = it.next() {
        if c == '\\' {
            let n: String = it.clone().take(3).collect();
            if n.len() == 3 && n.chars().all(|d| ('0'..='7').contains(&d)) {
                if let Ok(v) = u8::from_str_radix(&n, 8) {
                    out.push(v as char);
                    it.nth(2);
                    continue;
                }
            }
            if let Some(x) = it.next() {
                out.push(x);
            }
        } else {
            out.push(c);
        }
    }
    Some(Edit { line: l1.parse().ok()?, col: c1.parse().ok()?, end_line: l2.parse().ok()?, end_col: c2.parse().ok()?, text: out })
}

/* ---------------------------------------------------------------- java */
fn java_class_name(text: &str, fallback: &str) -> String {
    let words: Vec<&str> = text.split(|c: char| !(c.is_alphanumeric() || c == '_' || c == '$')).filter(|w| !w.is_empty()).collect();
    for (i, w) in words.iter().enumerate() {
        if *w == "public" {
            let mut j = i + 1;
            while j < words.len() && matches!(words[j], "final" | "abstract" | "static" | "sealed" | "strictfp") {
                j += 1;
            }
            if j + 1 < words.len() && matches!(words[j], "class" | "interface" | "enum" | "record") {
                return words[j + 1].to_string();
            }
        }
    }
    let stem = Path::new(fallback).file_stem().and_then(|s| s.to_str()).unwrap_or("");
    if stem.chars().next().map_or(false, |c| c.is_alphabetic()) && !stem.contains(' ') && !stem.contains('-') {
        stem.to_string()
    } else {
        "Main".into()
    }
}

fn java(work: &Path, name: &str, text: &str, dir: Option<&str>) -> Result<Vec<Diag>, Missing> {
    let (javac, env) = locate("javac").ok_or_else(|| missing("jdk", "JDK (javac)", "needed to check Java code for errors"))?;
    let cls = java_class_name(text, name);
    let file = work.join(format!("{cls}.java"));
    let _ = std::fs::write(&file, text);
    let outdir = work.join("out");
    let _ = std::fs::create_dir_all(&outdir);
    let (fs, od) = (file.to_string_lossy().into_owned(), outdir.to_string_lossy().into_owned());
    let mut args: Vec<&str> = vec!["-Xlint:all,-serial,-options,-processing", "-Xmaxerrs", "100", "-proc:none", "-encoding", "UTF-8", "-d", &od];
    if let Some(d) = dir {
        args.push("-sourcepath");
        args.push(d);
    }
    args.push(&fs);
    let Some((_, out)) = run_tool(&javac, &args, &env, LIMIT) else { return Ok(vec![]) };
    if out.contains("Unable to locate a Java Runtime") || out.contains("No Java runtime present") {
        return Err(missing("jdk", "JDK (javac)", "needed to check Java code for errors"));
    }
    let lines: Vec<&str> = out.lines().collect();
    let mut res = vec![];
    let mut i = 0;
    while i < lines.len() {
        let l = lines[i];
        i += 1;
        let Some(rest) = l.strip_prefix(fs.as_str()).and_then(|r| r.strip_prefix(':')) else { continue };
        let Some((ln, tail)) = rest.split_once(':') else { continue };
        let Ok(ln) = ln.trim().parse::<u32>() else { continue };
        let tail = tail.trim_start();
        let (sev, msg) = if let Some(m) = tail.strip_prefix("error: ") { ("error", m) } else if let Some(m) = tail.strip_prefix("warning: ") { ("warning", m) } else { continue };
        let mut message = msg.to_string();
        let mut col = 1;
        // javac prints: <source line>, <caret line>, then optional "  symbol: …" / "  location: …"
        if i + 1 < lines.len() {
            if let Some(c) = lines[i + 1].find('^') {
                col = c as u32 + 1;
                i += 2;
            }
        }
        while i < lines.len() && (lines[i].starts_with("  symbol:") || lines[i].starts_with("  location:") || lines[i].starts_with("  required:") || lines[i].starts_with("  found:") || lines[i].starts_with("  reason:")) {
            message.push('\n');
            message.push_str(lines[i].trim());
            i += 1;
        }
        let (message, code) = match message.strip_prefix('[').and_then(|m| m.split_once("] ")) {
            Some((c, m)) if sev == "warning" => (m.to_string(), Some(c.to_string())),
            _ => (message, None),
        };
        res.push(diag(ln, col, sev, message, "javac", code));
    }
    Ok(res)
}

/* ---------------------------------------------------------------- rust */
fn rust(work: &Path, text: &str, dir: Option<&str>) -> Result<Vec<Diag>, Missing> {
    let (rustc, env) = locate("rustc").ok_or_else(|| missing("rust", "Rust compiler (rustc)", "needed to check Rust code for errors"))?;
    let file = work.join("main.rs");
    let _ = std::fs::write(&file, text);
    let (fs, od) = (file.to_string_lossy().into_owned(), work.join("out"));
    let _ = std::fs::create_dir_all(&od);
    let od = od.to_string_lossy().into_owned();
    let crate_type = if text.contains("fn main") { "bin" } else { "lib" };
    let args = ["--edition", "2021", "--error-format=json", "--emit=metadata", "--crate-type", crate_type, "--crate-name", "excalibur_check", "--out-dir", &od, &fs];
    let Some((_, out)) = run_tool(&rustc, &args, &env, LIMIT) else { return Ok(vec![]) };
    let in_project = has_cargo_manifest(dir);
    let mut res = vec![];
    for l in out.lines().filter(|l| l.starts_with('{')) {
        let Ok(v) = serde_json::from_str::<serde_json::Value>(l) else { continue };
        let level = v["level"].as_str().unwrap_or("");
        let sev = match level { "error" => "error", "warning" => "warning", _ => continue };
        let msg = v["message"].as_str().unwrap_or("");
        if msg.starts_with("aborting due to") || msg.contains("warning emitted") || msg.contains("warnings emitted") || msg.contains("could not compile") {
            continue;
        }
        let code = v["code"]["code"].as_str().map(String::from);
        if let Some(c) = &code {
            // a scratch copy has no sibling modules and no Cargo dependencies
            if c == "E0583" || (in_project && (c == "E0432" || c == "E0433")) {
                continue;
            }
        }
        let Some(span) = v["spans"].as_array().and_then(|a| a.iter().find(|s| s["is_primary"].as_bool() == Some(true))) else { continue };
        if !span["file_name"].as_str().map_or(false, |f| f.ends_with("main.rs")) {
            continue;
        }
        let mut message = msg.to_string();
        if let Some(label) = span["label"].as_str() {
            if !label.is_empty() && !message.contains(label) {
                message.push_str(&format!("\n{label}"));
            }
        }
        let mut fixes: Vec<Fix> = vec![];
        let mut collect = |m: &str, spans: &serde_json::Value| {
            let edits: Vec<Edit> = spans
                .as_array()
                .map(|a| {
                    a.iter()
                        .filter(|s| s["suggested_replacement"].is_string() && s["file_name"].as_str().map_or(false, |f| f.ends_with("main.rs")))
                        .map(|s| Edit {
                            line: s["line_start"].as_u64().unwrap_or(1) as u32,
                            col: s["column_start"].as_u64().unwrap_or(1) as u32,
                            end_line: s["line_end"].as_u64().unwrap_or(1) as u32,
                            end_col: s["column_end"].as_u64().unwrap_or(1) as u32,
                            text: s["suggested_replacement"].as_str().unwrap_or("").to_string(),
                        })
                        .collect()
                })
                .unwrap_or_default();
            if !edits.is_empty() {
                let mut t = m.to_string();
                if let Some(c) = t.get_mut(0..1) {
                    c.make_ascii_uppercase();
                }
                fixes.push(Fix { title: t, edits });
            }
        };
        collect(msg, &v["spans"]);
        if let Some(kids) = v["children"].as_array() {
            for k in kids {
                collect(k["message"].as_str().unwrap_or(""), &k["spans"]);
                if let (Some(lv), Some(m)) = (k["level"].as_str(), k["message"].as_str()) {
                    if lv == "help" || lv == "note" {
                        message.push_str(&format!("\n{lv}: {m}"));
                    }
                }
            }
        }
        let mut d = diag(span["line_start"].as_u64().unwrap_or(1) as u32, span["column_start"].as_u64().unwrap_or(1) as u32, sev, message, "rustc", code);
        d.end_line = span["line_end"].as_u64().map(|n| n as u32);
        d.end_col = span["column_end"].as_u64().map(|n| n as u32);
        d.fixes = fixes;
        d.unnecessary = v["code"]["code"].is_null() && (msg.starts_with("unused ") || msg.contains("is never used"));
        res.push(d);
    }
    Ok(res)
}

fn lint(lang: &str, name: &str, text: &str, dir: Option<&str>) -> LintResult {
    let empty = || LintResult { diags: vec![], unavailable: None };
    if text.len() > 600_000 {
        return empty();
    }
    let work = std::env::temp_dir().join(format!("excalibur-lint-{}-{}", std::process::id(), COUNTER.fetch_add(1, Ordering::SeqCst)));
    if std::fs::create_dir_all(&work).is_err() {
        return empty();
    }
    let res = match lang {
        "python" => python(&work, text),
        "cpp" => cpp(&work, name, text, dir),
        "java" => java(&work, name, text, dir),
        "rust" => rust(&work, text, dir),
        // every other language: its own parser when installed, else the bracket scanner
        other => Ok(checkers::check(other, &work, text)),
    };
    let _ = std::fs::remove_dir_all(&work);
    let res = res.map(|mut ds| {
        if matches!(lang, "cpp" | "java" | "rust") && ds.iter().any(|d| d.fixes.is_empty()) {
            let idents = fixer::code_identifiers(text);
            ds.iter_mut().for_each(|d| fixer::compiled(d, text, &idents));
        }
        ds
    });
    match res {
        Ok(d) => LintResult { diags: d.into_iter().take(200).collect(), unavailable: None },
        Err(m) => LintResult { diags: vec![], unavailable: Some(m) },
    }
}

#[tauri::command]
pub async fn lint_run(lang: String, name: String, text: String, dir: Option<String>) -> Result<LintResult, String> {
    tauri::async_runtime::spawn_blocking(move || lint(&lang, &name, &text, dir.as_deref()))
        .await
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    fn cand(n: &str, k: &str) -> Cand { Cand { name: n.into(), kind: k.into() } }
    #[test]
    fn ranking_is_accurate() {
        assert!(score("name", &cand("age", "param")).is_none());
        assert!(score("name", &cand("are", "variable")).is_none());
        assert!(score("names", &cand("name", "variable")).is_some());
        assert!(score("prnt", &cand("print", "builtin")).is_some());
        assert!(score("Name", &cand("name", "variable")).unwrap() >= 100.0);
        assert!(score("userName", &cand("user_name", "variable")).is_some());
        assert!(score("lenght", &cand("length", "variable")).is_some());
        assert!(score("x", &cand("y", "variable")).is_none());
        assert!(score("count", &cand("total", "variable")).is_none());
    }
}
