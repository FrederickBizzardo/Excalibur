//! Fix engine. The language front ends (the Python analyser, clang, javac, rustc) say *what* is wrong; this module works
//! out *how to repair it* by reading the surrounding code: where a value really lives, which function calls which,
//! which variables are visible, where a bracket was left open. Every fix is a set of plain text edits, so the editor can
//! preview it and apply it in one click.
//!
//! Python gets the deepest treatment (it is the only language whose structure we parse ourselves). C / C++ / Java /
//! Rust diagnostics get "did you mean ..." repairs ranked against the identifiers that really occur in the code.

use super::{score, Cand, Diag, Edit, Elsewhere, Fix};

/* ---------------------------------------------------------------- small text helpers (columns are 1-based chars) */

fn indent_of(l: &str) -> usize {
    l.chars().take_while(|c| *c == ' ' || *c == '\t').count()
}

fn indent_str(l: &str) -> String {
    l.chars().take_while(|c| *c == ' ' || *c == '\t').collect()
}

fn n_chars(s: &str) -> usize {
    s.chars().count()
}

/// The line without a trailing `# comment` (quotes respected).
fn code_part(l: &str) -> &str {
    let mut quote: Option<char> = None;
    let mut prev = '\0';
    for (i, c) in l.char_indices() {
        match quote {
            Some(q) => { if c == q && prev != '\\' { quote = None; } }
            None => {
                if c == '"' || c == '\'' { quote = Some(c); }
                else if c == '#' { return &l[..i]; }
            }
        }
        prev = c;
    }
    l
}

fn blank(l: &str) -> bool {
    let t = l.trim();
    t.is_empty() || t.starts_with('#')
}

fn ed(line: usize, col: usize, end_line: usize, end_col: usize, text: impl Into<String>) -> Edit {
    Edit { line: line as u32, col: col as u32, end_line: end_line as u32, end_col: end_col as u32, text: text.into() }
}

fn insert(line: usize, col: usize, text: impl Into<String>) -> Edit {
    ed(line, col, line, col, text)
}

fn fix(title: impl Into<String>, edits: Vec<Edit>) -> Fix {
    Fix { title: title.into(), edits }
}

fn is_ident(c: char) -> bool {
    c.is_alphanumeric() || c == '_'
}

/// Index (in chars) of the bracket closing the one at `open` on this line.
fn close_on_line(chars: &[char], open: usize) -> Option<usize> {
    let mut depth = 0i32;
    let mut quote: Option<char> = None;
    for i in open..chars.len() {
        let c = chars[i];
        if let Some(q) = quote { if c == q && chars[i.saturating_sub(1)] != '\\' { quote = None; } continue; }
        match c {
            '"' | '\'' => quote = Some(c),
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => { depth -= 1; if depth == 0 { return Some(i); } }
            _ => {}
        }
    }
    None
}

/* ---------------------------------------------------------------- python structure */

fn def_name(l: &str) -> Option<String> {
    let t = l.trim_start();
    let t = t.strip_prefix("async ").map(str::trim_start).unwrap_or(t);
    let t = t.strip_prefix("def ")?.trim_start();
    let name: String = t.chars().take_while(|c| is_ident(*c)).collect();
    if name.is_empty() { None } else { Some(name) }
}

fn find_def(lines: &[&str], name: &str, hint: usize) -> Option<usize> {
    if hint < lines.len() && def_name(lines[hint]).as_deref() == Some(name) { return Some(hint); }
    lines.iter().position(|l| def_name(l).as_deref() == Some(name))
}

/// Last line of a (possibly multi-line) `def` header: the first line whose code ends with ':'.
fn header_end(lines: &[&str], def_idx: usize) -> usize {
    for i in def_idx..lines.len().min(def_idx + 12) {
        if code_part(lines[i]).trim_end().ends_with(':') { return i; }
    }
    def_idx
}

struct Body { first: usize, last: usize, indent: usize }

/// The indented block under the header at `def_idx`.
fn body_of(lines: &[&str], def_idx: usize) -> Option<Body> {
    let base = indent_of(lines[def_idx]);
    let mut first = None;
    let mut last = 0;
    for i in header_end(lines, def_idx) + 1..lines.len() {
        if blank(lines[i]) && lines[i].trim().is_empty() { continue; }
        if indent_of(lines[i]) <= base { break; }
        if first.is_none() { first = Some(i); }
        if !blank(lines[i]) { last = i; }
    }
    let first = first?;
    Some(Body { first, last: last.max(first), indent: indent_of(lines[first]) })
}

/// The `def` that contains line `idx`.
fn enclosing_def(lines: &[&str], idx: usize) -> Option<usize> {
    let mut ind = indent_of(lines[idx]);
    for j in (0..idx).rev() {
        if blank(lines[j]) { continue; }
        let i = indent_of(lines[j]);
        if i < ind {
            if def_name(lines[j]).is_some() { return Some(j); }
            ind = i;
            if ind == 0 { return None; }
        }
    }
    None
}

fn assigns(line: &str, name: &str) -> bool {
    let t = code_part(line).trim_start();
    let Some(rest) = t.strip_prefix(name) else { return false };
    if rest.chars().next().map_or(false, is_ident) { return false; }
    let r = rest.trim_start();
    r.starts_with('=') && !r.starts_with("==")
}

fn is_bare_return(line: &str) -> bool {
    code_part(line).trim() == "return"
}

fn is_value_return(line: &str) -> bool {
    let t = code_part(line).trim();
    t.starts_with("return ") || t.starts_with("return(")
}

/* ---------------------------------------------------------------- fix: the value only exists inside another function */

/// `greeting()` creates `name`, then `greetingAge(name)` uses it: make greeting() return it, and keep the result.
fn return_and_capture(lines: &[&str], err_idx: usize, typed: &str, e: &Elsewhere) -> Option<Fix> {
    let func = e.func.as_deref()?;
    let def_idx = find_def(lines, func, (e.line as usize).saturating_sub(1))?;
    let body = body_of(lines, def_idx)?;
    let slice = &lines[body.first..=body.last];
    if slice.iter().any(|l| { let t = l.trim_start(); t.starts_with("def ") || t.starts_with("async def ") || t.starts_with("class ") || t.starts_with("yield") }) { return None; }
    if slice.iter().any(|l| is_value_return(l)) { return None; } // it already returns something else
    let first_assign = (body.first..=body.last).find(|&i| indent_of(lines[i]) == body.indent && assigns(lines[i], typed))?;
    let bare: Vec<usize> = (body.first..=body.last).filter(|&i| is_bare_return(lines[i])).collect();
    if bare.iter().any(|&i| i < first_assign) { return None; } // an early exit would leave the name unset
    // the call that ran the function, at the same level as the line that fails
    let err_indent = indent_of(lines[err_idx]);
    let mut call = None;
    for i in (0..err_idx).rev() {
        if blank(lines[i]) { continue; }
        let ind = indent_of(lines[i]);
        if ind < err_indent { break; }
        if ind == err_indent {
            let t = code_part(lines[i]).trim();
            if t.starts_with(&format!("{}(", func)) && t.ends_with(')') { call = Some(i); break; }
        }
    }
    let call = call?;
    let mut edits = vec![];
    if bare.is_empty() {
        let l = lines[body.last];
        edits.push(insert(body.last + 1, n_chars(l) + 1, format!("\n{}return {}", indent_str(lines[body.first]), typed)));
    } else {
        for &i in &bare {
            edits.push(insert(i + 1, indent_of(lines[i]) + "return".len() + 1, format!(" {}", typed)));
        }
    }
    edits.push(insert(call + 1, indent_of(lines[call]) + 1, format!("{} = ", typed)));
    edits.sort_by_key(|e| (e.line, e.col));
    Some(fix(format!("Return “{n}” from {f}() and keep it: {n} = {f}()", n = typed, f = func), edits))
}

/* ---------------------------------------------------------------- fix: a function needs a value its caller has */

/// `helper()` uses `name`, but `name` is a local of the function that calls `helper()`: pass it in as a parameter.
fn add_parameter(lines: &[&str], err_idx: usize, typed: &str, e: &Elsewhere) -> Option<Fix> {
    let callee_idx = enclosing_def(lines, err_idx)?;
    let callee = def_name(lines[callee_idx])?;
    let caller = e.func.as_deref()?;
    let caller_idx = find_def(lines, caller, (e.line as usize).saturating_sub(1))?;
    if caller_idx == callee_idx { return None; }
    let body = body_of(lines, caller_idx)?;
    // 1. the new parameter
    let head: Vec<char> = lines[callee_idx].chars().collect();
    let open = head.iter().position(|c| *c == '(')?;
    let close = close_on_line(&head, open)?;
    let has = head[open + 1..close].iter().any(|c| !c.is_whitespace());
    let mut edits = vec![insert(callee_idx + 1, close + 1, if has { format!(", {}", typed) } else { typed.to_string() })];
    // 2. every call of the callee inside the caller passes it
    let pat: Vec<char> = format!("{}(", callee).chars().collect();
    let mut calls = 0;
    for i in body.first..=body.last {
        let cs: Vec<char> = lines[i].chars().collect();
        let mut k = 0;
        while k + pat.len() <= cs.len() {
            if cs[k..k + pat.len()] == pat[..] && (k == 0 || !(is_ident(cs[k - 1]) || cs[k - 1] == '.')) {
                let open = k + pat.len() - 1;
                let close = close_on_line(&cs, open)?; // a call that spans lines: give up rather than guess
                let any = cs[open + 1..close].iter().any(|c| !c.is_whitespace());
                edits.push(insert(i + 1, close + 1, if any { format!(", {}", typed) } else { typed.to_string() }));
                calls += 1;
                k = close;
            }
            k += 1;
        }
    }
    if calls == 0 { return None; }
    Some(fix(format!("Pass “{n}” into {c}() from {f}()", n = typed, c = callee, f = caller), edits))
}

/* ---------------------------------------------------------------- fix: missing arguments */

fn missing_params(msg: &str) -> Vec<String> {
    let mut out = vec![];
    let mut rest = msg;
    while let (Some(a), Some(b)) = (rest.find('“'), rest.find('”')) {
        if b < a { break; }
        out.push(rest[a + '“'.len_utf8()..b].to_string());
        rest = &rest[b + '”'.len_utf8()..];
    }
    out
}

/// How to give a missing argument a real value. Never a made-up `None`.
enum Source { InScope(String), Returned(Fix), Ask }

fn input_value(p: &str, ty: Option<&str>) -> String {
    match ty {
        Some("int") => format!("int(input(\"{}: \"))", p),
        Some("float") => format!("float(input(\"{}: \"))", p),
        _ => format!("input(\"{}: \")", p),
    }
}

/// A line in which a new statement can be inserted before the call without breaking the code around it.
fn can_insert_before(lines: &[&str], idx: usize) -> bool {
    let t = lines[idx].trim_start();
    if ["elif ", "else", "except", "finally", ")", "]", "}"].iter().any(|k| t.starts_with(k)) { return false; }
    match (0..idx).rev().find(|&i| !blank(lines[i])) {
        Some(p) => { let c = code_part(lines[p]).trim_end(); !(c.ends_with(',') || c.ends_with('(') || c.ends_with('[') || c.ends_with('{') || c.ends_with('\\')) }
        None => true,
    }
}

fn missing_args(d: &Diag, lines: &[&str]) -> Vec<Fix> {
    let Some(end_line) = d.end_line else { return vec![] };
    let Some(end_col) = d.end_col else { return vec![] };
    if d.line != end_line || end_col < 2 { return vec![]; }
    let Some(line) = lines.get(d.line as usize - 1) else { return vec![] };
    let l: Vec<char> = line.chars().collect();
    let close = end_col as usize - 2; // index of the call's ")"
    if l.get(close) != Some(&')') { return vec![]; }
    let mut depth = 0i32;
    let mut open = None;
    for i in (0..=close).rev() {
        match l[i] { ')' | ']' | '}' => depth += 1, '(' | '[' | '{' => { depth -= 1; if depth == 0 { open = Some(i); break; } } _ => {} }
    }
    let Some(open) = open else { return vec![] };
    let has_args = l[open + 1..close].iter().any(|c| !c.is_whitespace());
    let missing = missing_params(&d.message);
    if missing.is_empty() { return vec![]; }
    let err_idx = d.line as usize - 1;
    let user: Vec<&Cand> = d.cands.iter().filter(|c| c.kind != "builtin").collect();

    // where each missing value can really come from
    let mut pieces: Vec<(String, Source)> = vec![];
    for p in &missing {
        let exact = user.iter().find(|c| &c.name == p).map(|c| c.name.clone());
        let near = || user.iter().filter_map(|c| score(p, c).map(|s| (s, c.name.clone()))).max_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal)).map(|x| x.1);
        let src = if let Some(v) = exact.or_else(near) {
            Source::InScope(v)
        } else if let Some(f) = d.elsewhere.iter().filter(|e| e.name.as_deref() == Some(p)).find_map(|e| return_and_capture(lines, err_idx, p, e)) {
            Source::Returned(f)
        } else {
            Source::Ask
        };
        pieces.push((p.clone(), src));
    }
    let arg_for = |p: &str, src: &Source| match src { Source::InScope(v) => (p.to_string(), v.clone()), _ => (p.to_string(), p.to_string()) };
    let args: Vec<(String, String)> = pieces.iter().map(|(p, s)| arg_for(p, s)).collect();
    // a plain positional list when the call has no arguments yet, keywords otherwise (always valid)
    let text = if has_args { args.iter().map(|(p, v)| format!("{}={}", p, v)).collect::<Vec<_>>().join(", ") }
               else { args.iter().map(|(_, v)| v.clone()).collect::<Vec<_>>().join(", ") };
    let pass = insert(d.line as usize, close + 1, if has_args { format!(", {}", text) } else { text });
    let names = |f: &dyn Fn(&Source) -> bool| pieces.iter().filter(|(_, s)| f(s)).map(|(p, _)| format!("“{}”", p)).collect::<Vec<_>>().join(", ");
    let plural = if pieces.len() > 1 { "s" } else { "" };
    let mut out = vec![];

    // 1. everything is already there: pass it
    if pieces.iter().all(|(_, s)| matches!(s, Source::InScope(_))) {
        let used = pieces.iter().map(|(_, s)| if let Source::InScope(v) = s { format!("“{}”", v) } else { String::new() }).collect::<Vec<_>>().join(", ");
        out.push(fix(format!("Pass your {} variable{} to this call", used, plural), vec![pass.clone()]));
    }
    // 2. the value is created inside another function: make that function hand it back
    if pieces.iter().all(|(_, s)| matches!(s, Source::InScope(_) | Source::Returned(_))) && pieces.iter().any(|(_, s)| matches!(s, Source::Returned(_))) {
        let mut edits = vec![pass.clone()];
        let mut who = vec![];
        for (p, s) in &pieces { if let Source::Returned(f) = s { edits.extend(f.edits.clone()); who.push(p.clone()); } }
        edits.sort_by_key(|e| (e.line, e.col));
        // two functions can share one insertion point; merge edits at the same spot
        let title = d.elsewhere.iter().find(|e| e.name.as_deref() == Some(&who[0])).and_then(|e| e.func.clone())
            .map(|f| format!("Return “{}” from {}() and pass it to this call", who.join("”, “"), f))
            .unwrap_or_else(|| "Return the value from the function that creates it and pass it".to_string());
        out.push(fix(title, edits));
    }
    // 3. nothing has it: ask for it, right before the call
    let ask: Vec<(&String, &Source)> = pieces.iter().map(|(p, s)| (p, s)).filter(|(_, s)| matches!(s, Source::Ask | Source::Returned(_))).collect();
    if !ask.is_empty() && can_insert_before(lines, err_idx) {
        let ind = indent_str(line);
        let mut text = String::new();
        for (p, _) in &ask {
            let ty = d.elsewhere.iter().find(|e| e.name.as_deref() == Some(p.as_str())).and_then(|e| e.ty.clone());
            text.push_str(&format!("{}{} = {}\n", ind, p, input_value(p, ty.as_deref())));
        }
        let what = names(&|s| matches!(s, Source::Ask | Source::Returned(_)));
        out.push(fix(format!("Ask the user for {} before this call", what), vec![insert(d.line as usize, 1, text), pass]));
    }
    out
}

/* ---------------------------------------------------------------- fix: syntax errors */

fn syntax_fixes(d: &Diag, lines: &[&str]) -> Vec<Fix> {
    let msg = d.message.as_str();
    let ln = d.line as usize;
    let Some(line) = lines.get(ln.wrapping_sub(1)) else { return vec![] };
    let mut out = vec![];
    let end_of_code = |l: &str| n_chars(code_part(l).trim_end()) + 1;

    if msg.contains("expected ':'") {
        // python points just after the header; the colon belongs at the end of the code on the header's line
        let idx = (0..ln).rev().find(|&i| !blank(lines[i])).unwrap_or(ln - 1);
        out.push(fix("Add the missing “:” at the end of the line", vec![insert(idx + 1, end_of_code(lines[idx]), ":")]));
    }
    if msg.contains("Maybe you meant '==' or ':=' instead of '='") {
        let cs: Vec<char> = line.chars().collect();
        let from = (d.col.unwrap_or(1) as usize).saturating_sub(1);
        if let Some(i) = (from..cs.len()).find(|&i| cs[i] == '=' && cs.get(i + 1) != Some(&'=') && (i == 0 || !"=!<>:".contains(cs[i - 1]))) {
            out.push(fix("Compare with “==” instead of assigning with “=”", vec![ed(ln, i + 1, ln, i + 2, "==")]));
        }
    }
    for (open, close) in [('(', ')'), ('[', ']'), ('{', '}')] {
        if msg.starts_with(&format!("'{}' was never closed", open)) {
            // close it after the code on the line where it opens, unless the following lines belong to it
            let mut idx = ln - 1;
            let base = indent_of(lines[idx]);
            while idx + 1 < lines.len() && !blank(lines[idx + 1]) && indent_of(lines[idx + 1]) > base { idx += 1; }
            out.push(fix(format!("Close the “{}” with “{}”", open, close), vec![insert(idx + 1, end_of_code(lines[idx]), close.to_string())]));
        }
    }
    if msg.starts_with("unterminated string literal") {
        let cs: Vec<char> = line.chars().collect();
        let at = (d.col.unwrap_or(1) as usize).saturating_sub(1);
        if let Some(&q) = cs.get(at).filter(|c| **c == '"' || **c == '\'') {
            out.push(fix("Close the string", vec![insert(ln, n_chars(line.trim_end()) + 1, q.to_string())]));
        }
    }
    if msg.starts_with("Missing parentheses in call to 'print'") {
        let t = line.trim_start();
        if let Some(rest) = t.strip_prefix("print") {
            let arg = rest.trim();
            if !arg.is_empty() && !arg.starts_with('(') {
                let ind = indent_of(line);
                out.push(fix("Call print with parentheses", vec![ed(ln, ind + 1, ln, n_chars(line.trim_end()) + 1, format!("print({})", arg))]));
            }
        }
    }
    if msg.starts_with("expected an indented block") {
        let prev = (0..ln - 1).rev().find(|&i| !blank(lines[i]));
        if let Some(p) = prev {
            let want = indent_of(lines[p]) + 4;
            if indent_of(line) < want && !line.trim().is_empty() {
                out.push(fix("Indent this line to belong to the block above", vec![ed(ln, 1, ln, indent_of(line) + 1, " ".repeat(want))]));
            }
            out.push(fix("Add “pass” as the body for now", vec![insert(p + 1, n_chars(lines[p]) + 1, format!("\n{}pass", " ".repeat(want)))]));
        }
    }
    if msg == "unexpected indent" {
        let prev = (0..ln - 1).rev().find(|&i| !blank(lines[i]));
        if let Some(p) = prev {
            out.push(fix("Remove the extra indentation", vec![ed(ln, 1, ln, indent_of(line) + 1, indent_str(lines[p]))]));
        }
    }
    out
}

/* ---------------------------------------------------------------- entry point */

pub(super) fn python(d: &mut Diag, text: &str) {
    let lines: Vec<&str> = text.lines().collect();
    let code = d.code.clone().unwrap_or_default();
    match code.as_str() {
        "undefined-name" => {
            let (Some(col), Some(end_col)) = (d.col, d.end_col) else { return };
            let Some(l) = lines.get(d.line as usize - 1) else { return };
            let cs: Vec<char> = l.chars().collect();
            let typed: String = cs[(col as usize - 1).min(cs.len())..(end_col as usize - 1).min(cs.len())].iter().collect();
            let mut extra = vec![];
            for e in d.elsewhere.clone() {
                if let Some(f) = return_and_capture(&lines, d.line as usize - 1, &typed, &e) { extra.push(f); }
                if let Some(f) = add_parameter(&lines, d.line as usize - 1, &typed, &e) { extra.push(f); }
            }
            // after the spelling fixes, before the generic "create it" fallback
            let at = d.fixes.iter().take_while(|f| f.title.starts_with("Change")).count();
            for (i, f) in extra.into_iter().enumerate() { d.fixes.insert(at + i, f); }
        }
        "missing-arg" => {
            let fs = missing_args(d, &lines); d.fixes.splice(0..0, fs);
            d.cands.clear();
        }
        "SyntaxError" | "IndentationError" | "TabError" => {
            let fs = syntax_fixes(d, &lines);
            d.fixes.splice(0..0, fs);
        }
        _ => {}
    }
}

/* ---------------------------------------------------------------- C / C++ / Java / Rust: "did you mean" from the code itself */

const KEYWORDS: &[&str] = &[
    "if", "else", "for", "while", "do", "switch", "case", "break", "continue", "return", "goto", "int", "long", "short", "char", "float", "double",
    "void", "bool", "unsigned", "signed", "const", "static", "struct", "class", "enum", "union", "typedef", "public", "private", "protected", "final",
    "new", "delete", "this", "try", "catch", "throw", "throws", "import", "package", "extends", "implements", "interface", "abstract", "boolean",
    "byte", "null", "true", "false", "fn", "let", "mut", "pub", "use", "mod", "impl", "trait", "match", "loop", "where", "self", "Self", "crate",
    "super", "move", "ref", "as", "in", "dyn", "async", "await", "unsafe", "extern", "static_cast", "namespace", "template", "typename", "auto",
];

/// Identifiers that really occur in the code (strings and comments removed), most frequent first.
pub(super) fn code_identifiers(text: &str) -> Vec<String> {
    let cs: Vec<char> = text.chars().collect();
    let mut keep = String::with_capacity(text.len());
    let mut i = 0;
    while i < cs.len() {
        let c = cs[i];
        if c == '/' && cs.get(i + 1) == Some(&'/') { while i < cs.len() && cs[i] != '\n' { i += 1; } continue; }
        if c == '/' && cs.get(i + 1) == Some(&'*') { i += 2; while i + 1 < cs.len() && !(cs[i] == '*' && cs[i + 1] == '/') { i += 1; } i += 2; continue; }
        if c == '"' { i += 1; while i < cs.len() && cs[i] != '"' && cs[i] != '\n' { if cs[i] == '\\' { i += 1; } i += 1; } i += 1; keep.push(' '); continue; }
        keep.push(c);
        i += 1;
    }
    let mut count: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    let mut cur = String::new();
    for c in keep.chars().chain(std::iter::once(' ')) {
        if is_ident(c) { cur.push(c); }
        else if !cur.is_empty() {
            if !cur.chars().next().unwrap().is_ascii_digit() && !KEYWORDS.contains(&cur.as_str()) { *count.entry(cur.clone()).or_default() += 1; }
            cur.clear();
        }
    }
    let mut v: Vec<(String, usize)> = count.into_iter().collect();
    v.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
    v.into_iter().map(|x| x.0).collect()
}

fn quoted_name(msg: &str) -> Option<String> {
    for (a, b) in [('\'', '\''), ('`', '`'), ('“', '”')] {
        if let Some(i) = msg.find(a) {
            let rest = &msg[i + a.len_utf8()..];
            if let Some(j) = rest.find(b) { return Some(rest[..j].to_string()); }
        }
    }
    msg.find("symbol:").and_then(|i| msg[i..].split_whitespace().last().map(str::to_string))
}

pub(super) fn compiled(d: &mut Diag, text: &str, idents: &[String]) {
    if !d.fixes.is_empty() { return; }
    let m = d.message.to_lowercase();
    let unknown = m.contains("undeclared identifier") || m.contains("cannot find symbol") || m.contains("cannot find value")
        || m.contains("cannot find function") || m.contains("was not declared in this scope") || m.contains("not declared");
    if !unknown { return; }
    let Some(name) = quoted_name(&d.message) else { return };
    let (Some(col), Some(end_line)) = (d.col, d.end_line) else { return };
    let lines: Vec<&str> = text.lines().collect();
    let Some(l) = lines.get(d.line as usize - 1) else { return };
    let cs: Vec<char> = l.chars().collect();
    let nm: Vec<char> = name.chars().collect();
    // the identifier as written, located near the reported column
    let Some(start) = (col as usize - 1..cs.len().saturating_sub(nm.len() - 1)).find(|&i| cs[i..i + nm.len()] == nm[..] && (i + nm.len() >= cs.len() || !is_ident(cs[i + nm.len()])))
        .or_else(|| (0..cs.len().saturating_sub(nm.len() - 1)).find(|&i| cs[i..i + nm.len()] == nm[..])) else { return };
    let cands: Vec<Cand> = idents.iter().map(|n| Cand { name: n.clone(), kind: "variable".into() }).collect();
    let mut ranked: Vec<(f32, &Cand)> = cands.iter().filter_map(|c| score(&name, c).map(|s| (s, c))).collect();
    ranked.sort_by(|a, b| b.0.partial_cmp(&a.0).unwrap_or(std::cmp::Ordering::Equal));
    let _ = end_line;
    for (_, c) in ranked.iter().take(2) {
        d.fixes.push(fix(format!("Change “{}” to “{}”", name, c.name), vec![ed(d.line as usize, start + 1, d.line as usize, start + 1 + nm.len(), c.name.clone())]));
    }
}

/* ---------------------------------------------------------------- tests */

#[cfg(test)]
mod tests {
    use super::*;

    fn diag(code: &str, line: u32, col: u32, end_col: u32, msg: &str, elsewhere: Vec<Elsewhere>) -> Diag {
        Diag { line, col: Some(col), end_line: Some(line), end_col: Some(end_col), message: msg.into(), code: Some(code.into()), source: "python".into(), severity: "error".into(), elsewhere, ..Default::default() }
    }

    fn apply(text: &str, f: &Fix) -> String {
        let lines: Vec<&str> = text.split('\n').collect();
        let mut offs = vec![0usize];
        for l in &lines { offs.push(offs.last().unwrap() + l.len() + 1); }
        let byte = |line: u32, col: u32| {
            let l = lines[line as usize - 1];
            offs[line as usize - 1] + l.char_indices().nth(col as usize - 1).map(|x| x.0).unwrap_or(l.len())
        };
        let mut es: Vec<&Edit> = f.edits.iter().collect();
        es.sort_by_key(|e| std::cmp::Reverse((e.line, e.col)));
        let mut s = text.to_string();
        for e in es { s.replace_range(byte(e.line, e.col)..byte(e.end_line, e.end_col), &e.text); }
        s
    }

    const USER: &str = "def greeting():\n    name = input(\"Hi: \")\n\n    print(f\"Hello {name}\")\n    return\n\ndef greetingAge(name):\n    age = int(input(f\"Great! {name}: \"))\n    return name\n\ngreeting()\n\ngreetingAge(name)\n";

    #[test]
    fn return_and_capture_repairs_the_users_program() {
        let lines: Vec<&str> = USER.lines().collect();
        let e = Elsewhere { name: None, func: Some("greeting".into()), line: 1, ty: Some("str".into()) };
        let f = return_and_capture(&lines, 12, "name", &e).expect("a fix");
        let out = apply(USER, &f);
        assert!(out.contains("    return name\n\ndef greetingAge"), "{}", out);
        assert!(out.contains("\nname = greeting()\n"), "{}", out);
    }

    #[test]
    fn return_is_appended_when_the_function_has_none() {
        let src = "def make():\n    x = 5\n    print(x)\n\nmake()\nuse(x)\n";
        let lines: Vec<&str> = src.lines().collect();
        let e = Elsewhere { name: None, func: Some("make".into()), line: 1, ty: None };
        let f = return_and_capture(&lines, 5, "x", &e).expect("a fix");
        assert_eq!(apply(src, &f), "def make():\n    x = 5\n    print(x)\n    return x\n\nx = make()\nuse(x)\n");
    }

    #[test]
    fn no_fix_when_the_function_returns_something_else() {
        let src = "def make():\n    x = 5\n    return 1\n\nmake()\nuse(x)\n";
        let lines: Vec<&str> = src.lines().collect();
        let e = Elsewhere { name: None, func: Some("make".into()), line: 1, ty: None };
        assert!(return_and_capture(&lines, 5, "x", &e).is_none());
    }

    #[test]
    fn parameter_is_threaded_from_caller_to_callee() {
        let src = "def show():\n    print(total)\n\ndef main():\n    total = 3\n    show()\n    show()\n";
        let lines: Vec<&str> = src.lines().collect();
        let e = Elsewhere { name: None, func: Some("main".into()), line: 4, ty: None };
        let f = add_parameter(&lines, 1, "total", &e).expect("a fix");
        assert_eq!(apply(src, &f), "def show(total):\n    print(total)\n\ndef main():\n    total = 3\n    show(total)\n    show(total)\n");
    }

    #[test]
    fn missing_argument_uses_a_variable_in_scope() {
        let src = "name = 'a'\ngreet()\n";
        let lines: Vec<&str> = src.lines().collect();
        let mut d = diag("missing-arg", 2, 1, 8, "Argument missing for parameter “name”", vec![]);
        d.cands = vec![Cand { name: "name".into(), kind: "variable".into() }];
        let f = missing_args(&d, &lines).remove(0);
        assert_eq!(apply(src, &f), "name = 'a'\ngreet(name)\n");
    }

    #[test]
    fn missing_argument_never_invents_none() {
        let src = "def greeting():\n    name = input('n')\n    return\n\ndef greetingAge(name):\n    print(name)\n\ngreeting()\ngreetingAge()\n";
        let lines: Vec<&str> = src.lines().collect();
        let mut d = diag("missing-arg", 9, 1, 14, "Argument missing for parameter “name”", vec![Elsewhere { name: Some("name".into()), func: Some("greeting".into()), line: 1, ty: Some("str".into()) }]);
        d.cands = vec![Cand { name: "greeting".into(), kind: "variable".into() }];
        let fs = missing_args(&d, &lines);
        assert_eq!(fs.len(), 2);
        assert_eq!(apply(src, &fs[0]), "def greeting():\n    name = input('n')\n    return name\n\ndef greetingAge(name):\n    print(name)\n\nname = greeting()\ngreetingAge(name)\n");
        assert_eq!(apply(src, &fs[1]), "def greeting():\n    name = input('n')\n    return\n\ndef greetingAge(name):\n    print(name)\n\ngreeting()\nname = input(\"name: \")\ngreetingAge(name)\n");
        assert!(fs.iter().all(|f| !f.edits.iter().any(|e| e.text.contains("None"))));
    }

    #[test]
    fn syntax_repairs() {
        let src = "if x\n    y = 1\n";
        let lines: Vec<&str> = src.lines().collect();
        let d = diag("SyntaxError", 1, 5, 5, "expected ':'", vec![]);
        assert_eq!(apply(src, &syntax_fixes(&d, &lines)[0]), "if x:\n    y = 1\n");

        let src = "if x = 1:\n    pass\n";
        let lines: Vec<&str> = src.lines().collect();
        let d = diag("SyntaxError", 1, 4, 9, "invalid syntax. Maybe you meant '==' or ':=' instead of '='?", vec![]);
        assert_eq!(apply(src, &syntax_fixes(&d, &lines)[0]), "if x == 1:\n    pass\n");

        let src = "print(len(a)\nx = 1\n";
        let lines: Vec<&str> = src.lines().collect();
        let d = diag("SyntaxError", 1, 6, 7, "'(' was never closed", vec![]);
        assert_eq!(apply(src, &syntax_fixes(&d, &lines)[0]), "print(len(a))\nx = 1\n");

        let src = "x = \"abc\n";
        let lines: Vec<&str> = src.lines().collect();
        let d = diag("SyntaxError", 1, 5, 9, "unterminated string literal (detected at line 1)", vec![]);
        assert_eq!(apply(src, &syntax_fixes(&d, &lines)[0]), "x = \"abc\"\n");

        let src = "def f():\nreturn 1\n";
        let lines: Vec<&str> = src.lines().collect();
        let d = diag("IndentationError", 2, 1, 7, "expected an indented block after function definition on line 1", vec![]);
        assert_eq!(apply(src, &syntax_fixes(&d, &lines)[0]), "def f():\n    return 1\n");
    }

    #[test]
    fn identifiers_skip_strings_and_comments() {
        let ids = code_identifiers("int count = 1; // total\nchar* s = \"nope word\"; count++;");
        assert!(ids.contains(&"count".to_string()));
        assert!(!ids.contains(&"nope".to_string()) && !ids.contains(&"total".to_string()));
    }
}
