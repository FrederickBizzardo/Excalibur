//! Excalibur Assistant: an offline helper that lives entirely in this binary.
//!
//! It is not a neural language model. It is a retrieval and code-analysis engine:
//!   * a built-in knowledge base (lessons, error explanations, snippets) searched with BM25 ranking;
//!   * a source analyser that explains files and selections structurally and line by line;
//!   * an error explainer that pairs the editor's diagnostics (and their one-click fixes) with plain-language reasons.
//! Nothing is sent anywhere and nothing needs to be downloaded.

use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

/* ------------------------------------------------------------------ knowledge base */

#[derive(Deserialize, Clone)]
struct Entry {
    id: String,
    /// language id ("python", "rust" ...), a framework id ("react"), or "general"
    lang: String,
    /// "lesson" | "error" | "snippet"
    kind: String,
    title: String,
    #[serde(default)]
    tags: String,
    #[serde(default)]
    level: u8,
    #[serde(default)]
    order: u32,
    #[serde(default, rename = "match")]
    matches: Vec<String>,
    body: String,
}

struct Index {
    docs: Vec<Entry>,
    tf: Vec<HashMap<String, f32>>,
    len: Vec<f32>,
    df: HashMap<String, f32>,
    avg: f32,
}

const KB_FILES: &[&str] = &[
    include_str!("kb/general.json"),
    include_str!("kb/python.json"),
    include_str!("kb/javascript.json"),
    include_str!("kb/rust.json"),
    include_str!("kb/systems.json"),
    include_str!("kb/more.json"),
    include_str!("kb/frameworks.json"),
    include_str!("kb/errors.json"),
];

fn index() -> &'static Index {
    static IDX: OnceLock<Index> = OnceLock::new();
    IDX.get_or_init(|| {
        let mut docs: Vec<Entry> = vec![];
        for f in KB_FILES {
            match serde_json::from_str::<Vec<Entry>>(f) {
                Ok(mut v) => docs.append(&mut v),
                Err(e) => eprintln!("[Excalibur] knowledge file skipped: {}", e),
            }
        }
        let mut tf = vec![];
        let mut len = vec![];
        let mut df: HashMap<String, f32> = HashMap::new();
        for d in &docs {
            let mut m: HashMap<String, f32> = HashMap::new();
            // titles and tags count for more than body text
            for t in tokens(&d.title) { *m.entry(t).or_default() += 3.0; }
            for t in tokens(&d.tags) { *m.entry(t).or_default() += 2.0; }
            for t in tokens(&d.body) { *m.entry(t).or_default() += 1.0; }
            len.push(m.values().sum());
            for k in m.keys() { *df.entry(k.clone()).or_default() += 1.0; }
            tf.push(m);
        }
        let avg = if len.is_empty() { 1.0 } else { len.iter().sum::<f32>() / len.len() as f32 };
        Index { docs, tf, len, df, avg }
    })
}

/* ------------------------------------------------------------------ text processing */

const STOP: &[&str] = &["a", "an", "the", "is", "are", "to", "of", "in", "on", "it", "this", "that", "and", "or", "for", "with", "do", "does", "i", "my", "me", "you", "can", "how", "what", "why", "when", "be", "as", "at", "by", "from", "use", "using", "get", "just", "about", "please", "should", "would", "will", "was", "were", "has", "have", "write", "create", "make", "generate", "show", "give", "need", "want", "tell", "example", "examples", "explain", "teach", "learn", "had", "so", "if", "not", "no"];

fn stem(w: &str) -> String {
    let mut s = w.to_string();
    for suf in ["ing", "ed", "es", "s", "ly"] {
        if s.len() > suf.len() + 2 && s.ends_with(suf) { s.truncate(s.len() - suf.len()); break; }
    }
    s
}

fn synonyms(w: &str) -> &'static [&'static str] {
    match w {
        "func" | "def" | "fn" | "method" | "procedure" | "lambda" => &["function"],
        "array" | "vec" | "slice" | "arraylist" | "vector" => &["list"],
        "dict" | "hashmap" | "map" | "dictionary" | "hash" => &["map", "dictionary"],
        "iterate" | "iteration" | "foreach" | "loop" | "loops" => &["loop", "iterate"],
        "exception" | "throw" | "catch" | "rescue" | "except" | "try" => &["error", "exception"],
        "str" | "text" | "string" => &["string"],
        "bool" | "boolean" => &["boolean"],
        "async" | "await" | "promise" | "future" | "concurrency" | "thread" => &["async"],
        "class" | "struct" | "object" | "oop" | "interface" | "trait" => &["class", "type"],
        "var" | "variable" | "let" | "const" | "constant" => &["variable"],
        "null" | "none" | "nil" | "undefined" | "nullptr" | "optional" => &["null"],
        "import" | "require" | "include" | "use" | "module" | "package" => &["import"],
        "print" | "log" | "console" | "echo" | "println" | "printf" => &["print"],
        "memory" | "pointer" | "ownership" | "borrow" | "lifetime" => &["memory"],
        "http" | "request" | "fetch" | "api" | "rest" | "endpoint" | "route" => &["http"],
        "test" | "tests" | "testing" | "unittest" | "assert" => &["test"],
        "read" | "io" | "files" => &["file"],
        _ => &[],
    }
}

fn tokens(text: &str) -> Vec<String> {
    let mut out = vec![];
    let mut cur = String::new();
    let push = |cur: &mut String, out: &mut Vec<String>| {
        if cur.is_empty() { return; }
        let w = cur.to_lowercase();
        cur.clear();
        if STOP.contains(&w.as_str()) || w.len() < 2 { return; }
        out.push(stem(&w));
        for s in synonyms(&w) { out.push(stem(s)); }
    };
    let chars: Vec<char> = text.chars().collect();
    for (i, &c) in chars.iter().enumerate() {
        if c.is_alphanumeric() {
            // split camelCase: fooBar -> foo bar
            if c.is_uppercase() && i > 0 && chars[i - 1].is_lowercase() { push(&mut cur, &mut out); }
            cur.push(c);
        } else { push(&mut cur, &mut out); }
    }
    push(&mut cur, &mut out);
    out
}

fn lang_family(lang: &str) -> &str {
    match lang { "typescript" => "javascript", "pgsql" | "mysql" => "sql", other => other }
}

#[derive(Serialize, Clone)]
pub struct Hit { pub id: String, pub title: String, pub lang: String, pub kind: String, pub score: f32 }

fn search(query: &str, lang: &str, framework: &str, kinds: &[&str], limit: usize) -> Vec<(usize, f32)> {
    let ix = index();
    let q = tokens(query);
    if q.is_empty() { return vec![]; }
    let n = ix.docs.len() as f32;
    let mut scored: Vec<(usize, f32)> = vec![];
    for (i, d) in ix.docs.iter().enumerate() {
        if !kinds.is_empty() && !kinds.contains(&d.kind.as_str()) { continue; }
        let mut s = 0.0;
        for t in &q {
            let f = *ix.tf[i].get(t).unwrap_or(&0.0);
            if f == 0.0 { continue; }
            let df = *ix.df.get(t).unwrap_or(&0.0);
            let idf = ((n - df + 0.5) / (df + 0.5) + 1.0).ln();
            s += idf * (f * 2.2) / (f + 1.2 * (0.25 + 0.75 * ix.len[i] / ix.avg));
        }
        if s <= 0.0 { continue; }
        // prefer what applies to the file being edited
        let l = lang_family(lang);
        if !framework.is_empty() && d.lang == framework { s *= 1.9; }
        else if d.lang == lang || d.lang == l { s *= 1.7; }
        else if d.lang == "general" { s *= 1.0; }
        else if is_framework_of(&d.lang, lang) || (lang.is_empty() && d.kind == "lesson") { s *= 0.9; }
        else if !lang.is_empty() { s *= 0.45; }
        // error write-ups are for explaining diagnostics; in a normal search they should not outrank lessons
        if d.kind == "error" { s *= 0.5; }
        scored.push((i, s));
    }
    scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    scored.truncate(limit);
    scored
}

/* ------------------------------------------------------------------ source analysis */

#[derive(Serialize, Default, Clone)]
pub struct Func { pub name: String, pub params: String, pub line: usize, pub len: usize }

#[derive(Serialize, Default)]
pub struct Analysis {
    pub lines: usize,
    pub blank: usize,
    pub comments: usize,
    pub functions: Vec<Func>,
    pub classes: Vec<(String, usize)>,
    pub imports: Vec<String>,
    pub loops: usize,
    pub branches: usize,
    pub tries: usize,
    pub max_depth: usize,
    pub todos: usize,
}

fn comment_prefix(lang: &str) -> &'static [&'static str] {
    match lang {
        "python" | "ruby" | "shell" | "perl" | "yaml" | "r" | "julia" | "elixir" | "powershell" | "dockerfile" | "hcl" => &["#"],
        "sql" | "mysql" | "pgsql" | "lua" | "haskell" => &["--"],
        "html" | "xml" => &["<!--"],
        "css" | "scss" | "less" => &["/*", "*", "//"],
        "bat" => &["rem ", "::"],
        _ => &["//", "/*", "*"],
    }
}

fn ident_before(s: &str) -> String {
    let t = s.trim_end();
    let rev: String = t.chars().rev().take_while(|c| c.is_alphanumeric() || *c == '_' || *c == '$').collect();
    rev.chars().rev().collect()
}

fn first_ident(s: &str) -> String {
    s.trim_start().chars().take_while(|c| c.is_alphanumeric() || *c == '_' || *c == '$').collect()
}

fn params_of(l: &str) -> String {
    match (l.find('('), l.rfind(')')) {
        (Some(a), Some(b)) if b > a => l[a + 1..b].trim().to_string(),
        (Some(a), None) => l[a + 1..].trim().to_string(),
        _ => String::new(),
    }
}

const NOT_FN: &[&str] = &["if", "for", "while", "switch", "catch", "return", "else", "elif", "match", "foreach", "using", "lock", "do", "sizeof", "new", "await", "print", "println", "echo", "when", "with"];

fn func_decl(lang: &str, line: &str) -> Option<(String, String)> {
    let t = line.trim();
    let strip = |s: &str, ps: &[&str]| -> Option<String> {
        let mut cur = s.to_string();
        let mut hit = false;
        loop {
            let mut changed = false;
            for p in ps { if let Some(r) = cur.strip_prefix(p) { cur = r.trim_start().to_string(); changed = true; hit = true; } }
            if !changed { break; }
        }
        if hit { Some(cur) } else { None }
    };
    let by_kw = |kws: &[&str]| -> Option<(String, String)> {
        let mut cur = t.to_string();
        let mods = ["pub ", "pub(crate) ", "async ", "export ", "default ", "static ", "public ", "private ", "protected ", "override ", "final ", "unsafe ", "const ", "extern ", "abstract ", "suspend ", "open ", "internal ", "inline ", "def self."];
        loop {
            let mut changed = false;
            for m in mods { if let Some(r) = cur.strip_prefix(m) { if m != "def self." { cur = r.to_string(); changed = true; } } }
            if !changed { break; }
        }
        for k in kws {
            if let Some(r) = cur.strip_prefix(k) {
                let name = first_ident(r);
                if !name.is_empty() { return Some((name, params_of(r))); }
            }
        }
        None
    };
    match lang {
        "python" | "ruby" | "elixir" | "julia" => by_kw(&["def ", "defp ", "function "]),
        "rust" => by_kw(&["fn "]),
        "go" => { if let Some(r) = t.strip_prefix("func ") { let r = if r.starts_with('(') { r.splitn(2, ')').nth(1).unwrap_or("").trim_start() } else { r }; let n = first_ident(r); if !n.is_empty() { return Some((n, params_of(r))); } } None }
        "kotlin" => by_kw(&["fun "]),
        "swift" => by_kw(&["func "]),
        "php" => by_kw(&["function "]),
        "lua" => by_kw(&["function ", "local function "]),
        "javascript" | "typescript" => {
            if let Some(r) = by_kw(&["function "]) { return Some(r); }
            // const name = (a, b) => ...   /  name(a, b) {   (methods)
            let tt = strip(t, &["export ", "const ", "let ", "var ", "async "]).unwrap_or_else(|| t.to_string());
            if let Some(eq) = tt.find('=') {
                let rhs = tt[eq + 1..].trim_start();
                let rhs = rhs.strip_prefix("async ").unwrap_or(rhs);
                if (rhs.starts_with('(') || rhs.contains("=>")) && rhs.contains("=>") {
                    let name = first_ident(&tt);
                    if !name.is_empty() { return Some((name, params_of(rhs))); }
                }
            }
            c_like_method(t)
        }
        "shell" => { if let Some(r) = t.strip_prefix("function ") { return Some((first_ident(r), String::new())); } if t.ends_with("() {") { return Some((first_ident(t), String::new())); } None }
        "java" | "csharp" | "cpp" | "dart" | "objective-c" | "scala" | "solidity" => { if lang == "scala" { if let Some(r) = by_kw(&["def "]) { return Some(r); } } c_like_method(t) }
        _ => None,
    }
}

fn c_like_method(t: &str) -> Option<(String, String)> {
    if !(t.ends_with('{') || t.ends_with(')') && t.contains(") {")) || !t.contains('(') || t.ends_with(';') { return None; }
    let head = &t[..t.find('(')?];
    let name = ident_before(head);
    if name.is_empty() || NOT_FN.contains(&name.as_str()) { return None; }
    if t.contains('=') && t.find('=')? < t.find('(')? { return None; }
    let first = first_ident(t);
    if NOT_FN.contains(&first.as_str()) { return None; }
    Some((name, params_of(t)))
}

pub fn analyse(lang: &str, code: &str) -> Analysis {
    let mut a = Analysis::default();
    let lines: Vec<&str> = code.lines().collect();
    a.lines = lines.len();
    let cm = comment_prefix(lang);
    let indent_based = matches!(lang, "python" | "yaml" | "coffeescript");
    let mut depth_stack: Vec<usize> = vec![];
    let mut open_fn: Vec<(usize, usize, usize)> = vec![]; // (func index, brace depth or indent at start, start line)
    let mut brace = 0i32;
    for (i, raw) in lines.iter().enumerate() {
        let t = raw.trim();
        if t.is_empty() { a.blank += 1; continue; }
        if cm.iter().any(|p| t.starts_with(p)) { a.comments += 1; if t.to_uppercase().contains("TODO") || t.to_uppercase().contains("FIXME") { a.todos += 1; } continue; }
        let indent = raw.len() - raw.trim_start().len();
        if indent_based {
            while depth_stack.last().map_or(false, |&d| indent <= d) { depth_stack.pop(); }
            while let Some(&(fi, ind, _)) = open_fn.last() { if indent <= ind { a.functions[fi].len = i - a.functions[fi].line + 1 - 1; open_fn.pop(); } else { break; } }
        }
        let first = first_ident(t);
        let is_loop = matches!(first.as_str(), "for" | "while" | "foreach" | "loop" | "until" | "repeat") ;
        let is_branch = matches!(first.as_str(), "if" | "elif" | "switch" | "match" | "case" | "unless" | "when") || t.starts_with("} else if") || t.starts_with("else if");
        if is_loop { a.loops += 1; }
        if is_branch { a.branches += 1; }
        if matches!(first.as_str(), "try" | "begin") { a.tries += 1; }
        if is_loop || is_branch || matches!(first.as_str(), "try" | "with") {
            if indent_based { depth_stack.push(indent); a.max_depth = a.max_depth.max(depth_stack.len()); }
        }
        if !indent_based {
            let d = brace.max(0) as usize;
            a.max_depth = a.max_depth.max(d);
        }
        // imports
        let imp = ["import ", "from ", "use ", "using ", "require", "#include", "package ", "extern crate", "library("].iter().any(|p| t.starts_with(p));
        if imp && !t.starts_with("package ") || (lang == "go" && t.starts_with('"') && t.ends_with('"')) {
            a.imports.push(t.trim_end_matches(';').to_string());
        }
        // types
        for k in ["class ", "struct ", "enum ", "trait ", "interface ", "impl ", "object ", "record ", "protocol ", "module ", "type "] {
            let mut tt = t;
            for m in ["pub ", "export ", "abstract ", "public ", "final ", "data ", "sealed ", "static "] { if let Some(r) = tt.strip_prefix(m) { tt = r; } }
            if let Some(r) = tt.strip_prefix(k) {
                let n = first_ident(r);
                if !n.is_empty() && !(k == "type " && lang == "python") { a.classes.push((format!("{}{}", k, n), i + 1)); }
                break;
            }
        }
        if let Some((name, params)) = func_decl(lang, t) {
            a.functions.push(Func { name, params, line: i + 1, len: 1 });
            if indent_based { open_fn.push((a.functions.len() - 1, indent, i)); }
            else { open_fn.push((a.functions.len() - 1, brace.max(0) as usize, i)); }
        }
        if !indent_based {
            let mut in_s: Option<char> = None;
            let mut prev = ' ';
            for c in t.chars() {
                match in_s {
                    Some(q) => { if c == q && prev != '\\' { in_s = None; } }
                    None => match c { '"' | '\'' | '`' => in_s = Some(c), '{' => brace += 1, '}' => {
                        brace -= 1;
                        while let Some(&(fi, d, st)) = open_fn.last() { if (brace.max(0) as usize) <= d { a.functions[fi].len = i - st + 1; open_fn.pop(); } else { break; } }
                    } _ => {} },
                }
                prev = c;
            }
        }
    }
    if indent_based {
        let last = lines.len();
        while let Some((fi, _, _)) = open_fn.pop() { a.functions[fi].len = last + 1 - a.functions[fi].line; }
        for f in a.functions.iter_mut() { if f.len == 0 { f.len = 1; } }
    }
    a
}

fn plural(n: usize, one: &str) -> String { format!("{} {}{}", n, one, if n == 1 { "" } else { "s" }) }

pub fn explain_file(lang: &str, label: &str, code: &str) -> String {
    let a = analyse(lang, code);
    if a.lines == 0 || code.trim().is_empty() { return "This file is empty — there is nothing to explain yet. Ask me how to start a program in this language and I will show you.".into(); }
    let mut s = format!("**{}** · {} lines ({} of code, {} of comments)\n\n", label, a.lines, a.lines - a.blank - a.comments, a.comments);
    if !a.imports.is_empty() {
        let shown: Vec<String> = a.imports.iter().take(8).map(|i| format!("`{}`", i)).collect();
        s += &format!("**Brings in:** {}{}\n\n", shown.join(", "), if a.imports.len() > 8 { ", …" } else { "" });
    }
    if !a.classes.is_empty() {
        s += &format!("**Defines {}:** {}\n\n", plural(a.classes.len(), "type"), a.classes.iter().take(8).map(|(n, l)| format!("`{}` (line {})", n, l)).collect::<Vec<_>>().join(", "));
    }
    if a.functions.is_empty() {
        s += "It has no functions — the code runs from top to bottom, one statement after another.\n\n";
    } else {
        s += &format!("**{}:**\n", if a.functions.len() == 1 { "One function".to_string() } else { format!("{} functions", a.functions.len()) });
        for f in a.functions.iter().take(12) {
            let p = if f.params.is_empty() { "no inputs".to_string() } else { format!("takes `{}`", f.params) };
            s += &format!("- `{}` (line {}, {} lines) — {}\n", f.name, f.line, f.len, p);
        }
        if a.functions.len() > 12 { s += &format!("- …and {} more\n", a.functions.len() - 12); }
        s += "\n";
    }
    s += &format!("**Flow:** {}, {}{}, nesting up to {} deep.\n\n", plural(a.loops, "loop"), plural(a.branches, "decision"), if a.tries > 0 { format!(", {}", plural(a.tries, "error-handling block")) } else { String::new() }, a.max_depth);
    let mut notes = vec![];
    for f in &a.functions { if f.len > 50 { notes.push(format!("`{}` is {} lines long — splitting it into smaller functions makes it easier to read and test.", f.name, f.len)); } }
    if a.max_depth >= 4 { notes.push("Deep nesting makes code hard to follow; try returning early or moving inner blocks into helper functions.".into()); }
    if a.todos > 0 { notes.push(format!("{} left in comments.", plural(a.todos, "TODO/FIXME"))); }
    if a.comments == 0 && a.lines > 30 { notes.push("There are no comments; a short note above each function helps future you.".into()); }
    if !notes.is_empty() { s += "**Worth a look**\n"; for n in notes { s += &format!("- {}\n", n); } }
    s
}

/// Plain-language reading of one line of code.
fn explain_line(lang: &str, line: &str) -> Option<String> {
    let t = line.trim().trim_end_matches(';').trim_end_matches('{').trim();
    if t.is_empty() || t == "}" || t == ")" || t == "]" || t == "end" { return None; }
    if comment_prefix(lang).iter().any(|p| t.starts_with(p)) { return Some("A comment — ignored when the program runs, written for people.".into()); }
    if let Some((n, p)) = func_decl(lang, line) {
        return Some(if p.is_empty() { format!("Defines the function `{}`, which takes no inputs.", n) } else { format!("Defines the function `{}`, which takes `{}` as input.", n, p) });
    }
    let first = first_ident(t);
    let rest = t[first.len().min(t.len())..].trim();
    let strip_colon = |s: &str| s.trim_end_matches(':').trim().to_string();
    Some(match first.as_str() {
        "import" | "from" | "use" | "using" | "require" | "include" => format!("Brings in `{}` so this file can use it.", strip_colon(rest)),
        "return" => if rest.is_empty() { "Ends the function here.".into() } else { format!("Hands `{}` back to whoever called this function and stops.", rest) },
        "if" => format!("Runs the block below only when `{}` is true.", strip_cond(rest)),
        "elif" | "else" if rest.starts_with("if") || first == "elif" => format!("Otherwise, if `{}` is true, runs the block below.", strip_cond(rest.trim_start_matches("if"))),
        "else" => "Otherwise — runs when none of the conditions above matched.".into(),
        "for" | "foreach" => format!("Repeats the block below once for each item in: `{}`.", strip_colon(rest)),
        "while" => format!("Keeps repeating the block below as long as `{}` stays true.", strip_cond(rest)),
        "try" => "Tries the block below; if something goes wrong the matching handler takes over.".into(),
        "except" | "catch" | "rescue" => format!("Handles a failure from the `try` above{}.", if rest.is_empty() { String::new() } else { format!(": `{}`", strip_colon(rest)) }),
        "finally" | "ensure" => "Always runs afterwards, whether or not there was an error.".into(),
        "class" | "struct" | "enum" | "trait" | "interface" | "impl" => format!("Starts the definition of `{}`.", first_ident(rest)),
        "let" | "const" | "var" | "val" | "mut" | "auto" => {
            let name = first_ident(rest.trim_start_matches("mut "));
            match rest.find('=') { Some(e) => format!("Creates `{}` and sets it to `{}`.", name, rest[e + 1..].trim()), None => format!("Declares `{}` without a value yet.", name) }
        }
        "print" | "println" | "echo" | "puts" | "printf" | "printLn" | "console" | "fmt" | "System" | "Console" => "Shows output to the user.".into(),
        "match" | "switch" | "case" | "when" => format!("Chooses what to run by comparing `{}` against the cases below.", strip_cond(rest)),
        "async" | "await" => "Waits for an operation that takes time (like a network call) without freezing the program.".into(),
        "break" => "Leaves the loop immediately.".into(),
        "continue" => "Skips the rest of this round and moves on to the next.".into(),
        "raise" | "throw" | "panic" => format!("Stops normally and reports an error: `{}`.", rest),
        "assert" => format!("Checks that `{}` is true; if not, the program stops with an error.", rest),
        "pass" => "Does nothing — a placeholder where code is required.".into(),
        _ => {
            if let Some(e) = find_assign(t) { format!("Sets `{}` to `{}`.", t[..e].trim(), t[e + 1..].trim().trim_start_matches('=').trim()) }
            else if t.contains('(') && t.ends_with(')') { format!("Calls `{}`.", first_call(t)) }
            else { return None; }
        }
    })
}

fn strip_cond(s: &str) -> String { s.trim().trim_end_matches(':').trim_start_matches('(').trim_end_matches(')').trim().to_string() }
fn first_call(t: &str) -> String { t.split('(').next().unwrap_or(t).trim().to_string() + "(…)" }
fn find_assign(t: &str) -> Option<usize> {
    let b: Vec<char> = t.chars().collect();
    for i in 0..b.len() {
        if b[i] == '=' && b.get(i + 1) != Some(&'=') && i > 0 && !matches!(b[i - 1], '=' | '!' | '<' | '>') { return Some(i); }
    }
    None
}

pub fn explain_selection(lang: &str, code: &str) -> String {
    let lines: Vec<&str> = code.lines().collect();
    let mut out = String::from("Here is what this code does, line by line:\n\n");
    let mut shown = 0;
    for l in lines.iter().take(40) {
        if let Some(e) = explain_line(lang, l) { out += &format!("- `{}` — {}\n", l.trim().chars().take(70).collect::<String>(), e); shown += 1; }
    }
    if shown == 0 { return "I could not read anything meaningful from that selection. Try selecting whole lines.".into(); }
    if lines.len() > 40 { out += &format!("\n…and {} more lines.", lines.len() - 40); }
    let a = analyse(lang, code);
    if a.loops + a.branches > 0 { out += &format!("\n**Overall:** {} and {}.", plural(a.loops, "loop"), plural(a.branches, "decision")); }
    out
}

/* ------------------------------------------------------------------ answering */

#[derive(Deserialize, Default)]
pub struct Diagnostic { pub line: u32, pub message: String, #[serde(default)] #[allow(dead_code)] pub severity: String, #[serde(default)] pub fixes: Vec<String> }

#[derive(Deserialize, Default)]
pub struct Ask {
    pub query: String,
    #[serde(default)] pub lang: String,
    #[serde(default)] pub framework: String,
    #[serde(default)] pub file: String,
    #[serde(default)] pub code: String,
    #[serde(default)] pub selection: String,
    #[serde(default)] pub diagnostics: Vec<Diagnostic>,
    /// topic of the previous answer, so "show an example" or "tell me more" has something to refer to
    #[serde(default)] pub topic: String,
}

#[derive(Serialize, Default)]
pub struct Reply { pub answer: String, pub sources: Vec<Hit>, pub followups: Vec<String>, pub topic: String }

fn hit(i: usize, score: f32) -> Hit { let d = &index().docs[i]; Hit { id: d.id.clone(), title: d.title.clone(), lang: d.lang.clone(), kind: d.kind.clone(), score } }

fn lang_name(id: &str) -> String {
    match id {
        "cpp" => "C++".into(), "csharp" => "C#".into(), "javascript" => "JavaScript".into(), "typescript" => "TypeScript".into(),
        "php" => "PHP".into(), "sql" => "SQL".into(), "html" => "HTML".into(), "css" => "CSS".into(), "json" => "JSON".into(),
        "plaintext" | "" => "plain text".into(),
        o => { let mut c = o.chars(); c.next().map(|f| f.to_uppercase().collect::<String>() + c.as_str()).unwrap_or_default() }
    }
}

fn has(q: &str, words: &[&str]) -> bool { words.iter().any(|w| q.contains(w)) }

pub fn explain_diagnostics(lang: &str, diags: &[Diagnostic]) -> (String, Vec<Hit>) {
    if diags.is_empty() { return ("I see no errors or warnings in this file right now. If something still behaves wrongly, tell me what you expected and what happened and I will look for the cause.".into(), vec![]); }
    let ix = index();
    let mut out = format!("I found **{}** to look at:\n\n", plural(diags.len(), "problem"));
    let mut srcs: Vec<Hit> = vec![];
    let mut explained: HashSet<String> = HashSet::new();
    for d in diags.iter().take(8) {
        let m = d.message.to_lowercase();
        out += &format!("**Line {}** — {}\n", d.line, d.message);
        let mut found = None;
        for (i, e) in ix.docs.iter().enumerate() {
            if e.kind != "error" { continue; }
            if !(e.lang == "general" || e.lang == lang || e.lang == lang_family(lang)) { continue; }
            if e.matches.iter().any(|p| m.contains(&p.to_lowercase())) {
                let better = match found { None => true, Some(j) => { let o: &Entry = &ix.docs[j]; e.lang != "general" && o.lang == "general" } };
                if better { found = Some(i); }
            }
        }
        if let Some(i) = found {
            if explained.insert(ix.docs[i].id.clone()) { out += &format!("{}\n", ix.docs[i].body); }
            else { out += "Same kind of problem as above — the same reasoning and fix apply.\n"; }
            if !srcs.iter().any(|h| h.id == ix.docs[i].id) { srcs.push(hit(i, 1.0)); }
        } else {
            out += "This one is specific to your code: read the message together with the highlighted spot — the problem is usually at the marked position or on the line just before it.\n";
        }
        if !d.fixes.is_empty() { out += &format!("→ Quick fix available: {}. Click the lightbulb (or press ⌘. / Ctrl+.) on that line to apply it.\n", d.fixes.iter().map(|f| format!("*{}*", f)).collect::<Vec<_>>().join(" or ")); }
        out += "\n";
    }
    if diags.len() > 8 { out += &format!("…and {} more.\n", diags.len() - 8); }
    (out, srcs)
}

fn render_entry(i: usize) -> String { let d = &index().docs[i]; format!("### {}\n\n{}", d.title, d.body) }

pub fn answer(a: &Ask) -> Reply {
    let q = a.query.trim().to_lowercase();
    let lang = a.lang.as_str();
    let ln = lang_name(lang);
    let label = if a.framework.is_empty() { ln.clone() } else { a.framework.clone() };
    let mut r = Reply::default();
    let sel = if a.selection.trim().is_empty() { None } else { Some(a.selection.as_str()) };

    if q.is_empty() { r.answer = "Ask me anything about your code — what a line does, why something fails, or how to do something in the language you are using.".into(); return r; }

    // greetings and meta
    if matches!(q.as_str(), "hi" | "hello" | "hey" | "yo" | "help" | "what can you do" | "what can you do?") {
        r.answer = format!("Hi! I am the Excalibur Assistant. I run entirely inside the app, so nothing leaves your computer.\n\nI can:\n- **explain** your file or selected lines\n- **find and explain errors** and point to the one-click fix\n- **teach** {} step by step (see the Learn tab)\n- **answer how-to questions** with ready-to-insert examples\n\nI am a built-in knowledge engine, not a large language model: I am strongest at explaining, fixing and teaching the languages and frameworks I ship lessons for.", ln);
        r.followups = vec!["Explain this file".into(), "Fix my errors".into(), format!("Teach me {}", ln)];
        return r;
    }

    // errors
    if has(&q, &["fix", "error", "wrong", "bug", "broken", "not working", "doesn't work", "doesnt work", "problem", "warning", "fail", "crash", "why is", "red line", "underline"]) && !a.diagnostics.is_empty() && !has(&q, &["how do i", "how to", "what is"]) {
        let (text, src) = explain_diagnostics(lang, &a.diagnostics);
        r.answer = text; r.sources = src;
        r.followups = vec!["Explain this file".into(), format!("Common {} mistakes", ln)];
        r.topic = "errors".into();
        return r;
    }

    // explain
    if has(&q, &["explain", "what does", "what is this", "walk me through", "describe this", "summar", "understand this", "what's this", "whats this", "read this"]) && !has(&q, &["explain how", "explain what a", "explain the concept"]) {
        if let Some(s) = sel { r.answer = explain_selection(lang, s); r.topic = "selection".into(); r.followups = vec!["Explain this file".into(), "Fix my errors".into()]; return r; }
        if !a.code.trim().is_empty() {
            r.answer = explain_file(lang, if a.file.is_empty() { "This file" } else { &a.file }, &a.code);
            r.topic = "file".into();
            r.followups = vec!["Fix my errors".into(), format!("Teach me {}", ln), "Suggest improvements".into()];
            return r;
        }
    }
    if has(&q, &["improve", "refactor", "cleaner", "better", "optimi", "review", "suggest"]) && !a.code.trim().is_empty() && !has(&q, &["how do", "how to", "how can"]) {
        let an = analyse(lang, &a.code);
        let mut out = String::from("Here is what I would look at first:\n\n");
        let mut n = 0;
        for f in &an.functions { if f.len > 40 { out += &format!("- **`{}`** is {} lines — split it into smaller functions with one job each.\n", f.name, f.len); n += 1; } }
        if an.max_depth >= 4 { out += "- **Deep nesting.** Return early on the unhappy path, or move an inner block into a helper, to flatten it.\n"; n += 1; }
        if an.comments == 0 && an.lines > 20 { out += "- **No comments.** A one-line description above each function is enough.\n"; n += 1; }
        if an.functions.iter().any(|f| f.params.split(',').count() > 5) { out += "- **Long parameter lists.** Group related arguments into one object/struct.\n"; n += 1; }
        if !a.diagnostics.is_empty() { out += &format!("- **{} to fix first** — ask me *Fix my errors*.\n", plural(a.diagnostics.len(), "problem")); n += 1; }
        if n == 0 { out = "This looks tidy: functions are short, nesting is shallow and nothing stands out. Nice work.".into(); }
        r.answer = out; r.topic = "review".into(); return r;
    }

    // learn / teach
    if has(&q, &["teach me", "learn ", "tutorial", "roadmap", "beginner", "get started", "getting started", "curriculum", "lesson"]) {
        let l = learn_list(lang, &a.framework);
        if !l.is_empty() {
            let mut out = format!("Here is a path for **{}**. Open the **Learn** tab for the full lessons — or ask me about any of these:\n\n", label);
            for (i, e) in l.iter().take(10).enumerate() { out += &format!("{}. {} — {}\n", i + 1, e.title, e.summary); }
            r.answer = out; r.followups = l.iter().take(3).map(|e| format!("Teach me: {}", e.title)).collect(); r.topic = "learn".into(); return r;
        }
    }

    // retrieval
    let mut query = a.query.clone();
    if (has(&q, &["example", "show me", "tell me more", "more", "another", "why", "how"]) && q.split_whitespace().count() <= 4) && !a.topic.is_empty() && a.topic != "errors" && a.topic != "file" && a.topic != "selection" { query = format!("{} {}", a.topic, a.query); }
    let want_snip = has(&q, &["write", "create", "make", "generate", "example", "snippet", "how do i", "how to", "how can"]);
    let hits = search(query.trim_start_matches("Teach me: "), lang, &a.framework, &[], 6);
    if hits.is_empty() || hits[0].1 < 1.2 {
        r.answer = format!("I could not find anything on that in {}. Try rephrasing with the name of the thing you want (for example *read a file*, *sort a list*, *handle an error*), or open the **Learn** tab to browse what I know.", if lang.is_empty() { "my knowledge base".to_string() } else { ln.clone() });
        r.followups = vec![format!("Teach me {}", ln), "Explain this file".into()];
        return r;
    }
    let best = if want_snip { hits.iter().find(|(i, sc)| index().docs[*i].kind == "snippet" && *sc >= hits[0].1 * 0.7).copied().unwrap_or(hits[0]) } else { hits[0] };
    let top_score = best.1;
    r.answer = render_entry(best.0);
    r.topic = index().docs[best.0].title.clone();
    r.sources.push(hit(best.0, top_score));
    let mut also = vec![];
    for (i, s) in hits.iter() { if *i != best.0 && *s > top_score * 0.45 && r.sources.len() < 4 { r.sources.push(hit(*i, *s)); also.push(index().docs[*i].title.clone()); } }
    if !also.is_empty() { r.answer += &format!("\n\n*Related: {}*", also.join(" · ")); r.followups = also.into_iter().take(3).map(|t| format!("Teach me: {}", t)).collect(); }
    r
}

/* ------------------------------------------------------------------ learn catalogue */

#[derive(Serialize, Clone)]
pub struct Lesson { pub id: String, pub title: String, pub lang: String, pub level: u8, pub summary: String, pub kind: String }

fn summary_of(body: &str) -> String {
    let mut in_code = false;
    let mut first = "";
    for l in body.lines() {
        let t = l.trim();
        if t.starts_with("```") { in_code = !in_code; continue; }
        if in_code || t.is_empty() || t.starts_with('#') || t.starts_with('|') { continue; }
        first = t;
        break;
    }
    let s: String = first.replace('`', "").replace("**", "").chars().take(96).collect();
    if first.chars().count() > 96 { format!("{}…", s.trim_end()) } else { s }
}

fn learn_list(lang: &str, framework: &str) -> Vec<Lesson> {
    let ix = index();
    let l = lang_family(lang);
    let mut v: Vec<&Entry> = ix.docs.iter().filter(|e| e.kind == "lesson" && ((!framework.is_empty() && e.lang == framework) || e.lang == lang || e.lang == l)).collect();
    if v.is_empty() { v = ix.docs.iter().filter(|e| e.kind == "lesson" && e.lang == "general").collect(); }
    v.sort_by_key(|e| (e.order, e.level));
    v.into_iter().map(|e| Lesson { id: e.id.clone(), title: e.title.clone(), lang: e.lang.clone(), level: e.level, summary: summary_of(&e.body), kind: e.kind.clone() }).collect()
}

/* ------------------------------------------------------------------ commands */

#[tauri::command]
pub fn ai_ask(ask: Ask) -> Result<Reply, String> { Ok(answer(&ask)) }

#[derive(Serialize)]
pub struct Catalogue { pub language: String, pub lessons: Vec<Lesson>, pub frameworks: Vec<Lesson>, pub reference: Vec<Lesson> }

#[tauri::command]
pub fn ai_learn(lang: String, framework: Option<String>) -> Result<Catalogue, String> {
    let ix = index();
    let fw = framework.unwrap_or_default();
    let l = lang_family(&lang);
    let mut lessons: Vec<Lesson> = vec![];
    let mut frameworks: Vec<Lesson> = vec![];
    let mut reference: Vec<Lesson> = vec![];
    let known: HashSet<&str> = ["general"].into_iter().collect();
    for e in &ix.docs {
        let mk = || Lesson { id: e.id.clone(), title: e.title.clone(), lang: e.lang.clone(), level: e.level, summary: summary_of(&e.body), kind: e.kind.clone() };
        if e.kind == "error" { if e.lang == lang || e.lang == l { reference.push(mk()); } continue; }
        if e.lang == lang || e.lang == l { if e.kind == "snippet" { reference.push(mk()) } else { lessons.push(mk()) } }
        else if !fw.is_empty() && e.lang == fw { frameworks.push(mk()); }
        else if !known.contains(e.lang.as_str()) && e.kind == "lesson" && is_framework_of(&e.lang, &lang) { frameworks.push(mk()); }
    }
    if lessons.is_empty() { lessons = ix.docs.iter().filter(|e| e.lang == "general" && e.kind == "lesson").map(|e| Lesson { id: e.id.clone(), title: e.title.clone(), lang: e.lang.clone(), level: e.level, summary: summary_of(&e.body), kind: e.kind.clone() }).collect(); }
    let order = |id: &str| ix.docs.iter().find(|d| d.id == id).map(|d| (d.order, d.level)).unwrap_or((0, 0));
    lessons.sort_by_key(|x| order(&x.id));
    frameworks.sort_by_key(|x| (x.lang.clone(), order(&x.id)));
    Ok(Catalogue { language: lang, lessons, frameworks, reference })
}

fn is_framework_of(fw: &str, lang: &str) -> bool {
    match fw {
        "react" | "vue" | "svelte" | "nextjs" | "express" | "angular" | "node" => matches!(lang, "javascript" | "typescript" | "html"),
        "flask" | "django" | "fastapi" | "kivy" | "pytest" | "numpy" | "pandas" => lang == "python",
        "laravel" => lang == "php",
        "docker" => matches!(lang, "dockerfile" | "yaml"),
        "tauri" => lang == "rust",
        _ => false,
    }
}

/// Functions, types and imports of a buffer: powers the outline, go-to-definition and signature help.
#[tauri::command]
pub fn ai_outline(lang: String, code: String) -> Result<Analysis, String> {
    if code.len() > 2_000_000 { return Err("File too large to analyse".into()); }
    Ok(analyse(&lang, &code))
}

#[derive(Serialize)]
pub struct Why { pub title: String, pub body: String, pub id: String }

/// The plain-language reason behind one diagnostic, used by the hover card and the fix card.
#[tauri::command]
pub fn ai_why(lang: String, message: String) -> Result<Option<Why>, String> {
    let ix = index();
    let m = message.to_lowercase();
    let mut best: Option<&Entry> = None;
    for e in &ix.docs {
        if e.kind != "error" || !(e.lang == "general" || e.lang == lang || e.lang == lang_family(&lang)) { continue; }
        if e.matches.iter().any(|p| m.contains(&p.to_lowercase())) {
            if best.map_or(true, |b| b.lang == "general" && e.lang != "general") { best = Some(e); }
        }
    }
    Ok(best.map(|e| Why { title: e.title.clone(), body: e.body.clone(), id: e.id.clone() }))
}

#[derive(Serialize)]
pub struct Lessonbody { pub id: String, pub title: String, pub lang: String, pub kind: String, pub body: String }

#[tauri::command]
pub fn ai_lesson(id: String) -> Result<Lessonbody, String> {
    index().docs.iter().find(|e| e.id == id).map(|e| Lessonbody { id: e.id.clone(), title: e.title.clone(), lang: e.lang.clone(), kind: e.kind.clone(), body: e.body.clone() }).ok_or_else(|| format!("No lesson called {}", id))
}

#[tauri::command]
pub fn ai_search(query: String, lang: String, framework: Option<String>) -> Result<Vec<Hit>, String> {
    Ok(search(&query, &lang, framework.as_deref().unwrap_or(""), &[], 12).into_iter().map(|(i, s)| hit(i, s)).collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokenizer_splits_and_stems() {
        let t = tokens("readFile loops");
        assert!(t.contains(&"read".to_string()) && t.contains(&"file".to_string()));
        assert!(t.contains(&"loop".to_string()));
    }

    #[test]
    fn analyses_python_and_rust() {
        let py = "import os\n\ndef add(a, b):\n    return a + b\n\nfor i in range(3):\n    if i:\n        print(i)\n";
        let a = analyse("python", py);
        assert_eq!(a.functions.len(), 1);
        assert_eq!(a.functions[0].name, "add");
        assert_eq!(a.functions[0].params, "a, b");
        assert_eq!(a.loops, 1);
        assert_eq!(a.branches, 1);
        assert_eq!(a.imports.len(), 1);
        let rs = "use std::io;\npub fn main() {\n    let x = 1;\n    if x > 0 {\n        println!(\"hi\");\n    }\n}\nfn other(a: i32) -> i32 { a }\n";
        let a = analyse("rust", rs);
        assert_eq!(a.functions.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), vec!["main", "other"]);
        assert_eq!(a.functions[0].len, 6);
        let js = "const sq = (x) => x * x;\nfunction cube(x) {\n  return x ** 3;\n}\nclass A {\n  run(a, b) {\n    return 1;\n  }\n}\n";
        let a = analyse("javascript", js);
        assert_eq!(a.functions.iter().map(|f| f.name.as_str()).collect::<Vec<_>>(), vec!["sq", "cube", "run"]);
    }

    #[test]
    fn knowledge_base_loads_and_answers() {
        assert!(index().docs.len() > 50, "kb has {} entries", index().docs.len());
        let mut ids = HashSet::new();
        for d in &index().docs { assert!(ids.insert(d.id.clone()), "duplicate id {}", d.id); }
        let r = answer(&Ask { query: "how do I read a file".into(), lang: "python".into(), ..Default::default() });
        assert!(r.answer.to_lowercase().contains("open"), "{}", r.answer);
        let r = answer(&Ask { query: "how do I read a file".into(), lang: "rust".into(), ..Default::default() });
        assert!(r.answer.contains("read_to_string"), "{}", r.answer);
        let r = answer(&Ask { query: "what is ownership".into(), lang: "rust".into(), ..Default::default() });
        assert!(r.answer.to_lowercase().contains("owner"));
    }

    #[test]
    fn explains_errors_with_fixes() {
        let d = vec![Diagnostic { line: 3, message: "“name” is not defined".into(), severity: "error".into(), fixes: vec!["Create it".into()] }];
        let (t, _) = explain_diagnostics("python", &d);
        assert!(t.contains("Line 3") && t.contains("Quick fix"), "{}", t);
        assert!(!t.contains("specific to your code"), "{}", t);
    }

    #[test]
    fn retrieval_picks_the_right_lesson() {
        let top = |q: &str, lang: &str| answer(&Ask { query: q.into(), lang: lang.into(), ..Default::default() }).sources.first().map(|h| h.id.clone()).unwrap_or_default();
        assert_eq!(top("how do I sort a list", "python"), "py-sort");
        assert_eq!(top("how do i sort a vec", "rust"), "rs-sort");
        assert_eq!(top("what is borrowing", "rust"), "rs-borrow");
        assert_eq!(top("fetch json from an api", "javascript"), "js-fetch");
        assert_eq!(top("how does useState work", "javascript"), "react-2");
        assert_eq!(top("write a dockerfile", ""), "docker-1");
        assert_eq!(top("join two tables", "sql"), "sql-3");
        assert_eq!(top("goroutines", "go"), "go-conc");
    }

    #[test]
    fn explains_selection_line_by_line() {
        let s = explain_selection("python", "for x in items:\n    total = total + x\nprint(total)\n");
        assert!(s.contains("Repeats") && s.contains("Sets `total`") && s.contains("Shows output"), "{}", s);
    }
}
