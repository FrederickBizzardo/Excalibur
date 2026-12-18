//! Error checking for every language beyond the original six. Two layers:
//!   1. the language's own parser when it is installed (ruby -c, php -l, perl -c, luac -p, bash -n, gofmt -e, swiftc -parse, Rscript),
//!      whose output is turned into positioned problems with repairs; and
//!   2. a language-aware bracket and quote scanner (strings and comments understood) that works with nothing installed.
//! Both feed the same fix engine, so every language gets the same underline / explanation / one-click fix flow.

use super::{fixer, Diag, Edit, Fix};
use crate::runner::{locate, run_tool};
use std::path::Path;
use std::time::Duration;

fn diag(line: usize, col: usize, end_col: usize, message: String, source: &str, code: &str) -> Diag {
    Diag {
        line: line as u32, col: Some(col as u32), end_line: Some(line as u32), end_col: Some(end_col as u32),
        severity: "error".into(), message, source: source.into(), code: Some(code.into()), ..Default::default()
    }
}

fn fix(title: String, edits: Vec<Edit>) -> Fix {
    Fix { title, edits }
}

fn ins(line: usize, col: usize, text: &str) -> Edit {
    Edit { line: line as u32, col: col as u32, end_line: line as u32, end_col: col as u32, text: text.into() }
}

/* ---------------------------------------------------------------- 2. bracket + quote scanner */

struct Style {
    line: &'static [&'static str],
    block: &'static [(&'static str, &'static str)],
    quotes: &'static [char],
    triple: bool,
}

fn style(lang: &str) -> Option<Style> {
    const SLASH: &[&str] = &["//"];
    const CBLOCK: &[(&str, &str)] = &[("/*", "*/")];
    Some(match lang {
        "csharp" | "kotlin" | "dart" | "swift" | "objective-c" | "solidity" | "scala" => Style { line: SLASH, block: CBLOCK, quotes: &['"', '\''], triple: true },
        "go" => Style { line: SLASH, block: CBLOCK, quotes: &['"', '\'', '`'], triple: false },
        "protobuf" => Style { line: SLASH, block: CBLOCK, quotes: &['"', '\''], triple: false },
        "graphql" => Style { line: &["#"], block: &[], quotes: &['"'], triple: true },
        "hcl" => Style { line: &["#", "//"], block: CBLOCK, quotes: &['"'], triple: false },
        "sql" | "mysql" | "pgsql" | "redshift" => Style { line: &["--"], block: CBLOCK, quotes: &['\'', '"'], triple: false },
        "lua" => Style { line: &["--"], block: &[("--[[", "]]"), ("[[", "]]")], quotes: &['"', '\''], triple: false },
        _ => return None,
    })
}

struct Open { ch: char, line: usize, col: usize }

pub(super) fn balance(lang: &str, text: &str) -> Vec<Diag> {
    let Some(st) = style(lang) else { return vec![] };
    if lang == "php" && text.contains("?>") { return vec![]; }
    let cs: Vec<char> = text.chars().collect();
    let starts = |i: usize, pat: &str| pat.chars().enumerate().all(|(k, c)| cs.get(i + k) == Some(&c));
    let mut out = vec![];
    let mut stack: Vec<Open> = vec![];
    let (mut line, mut col) = (1usize, 1usize);
    let mut i = 0;
    let advance = |c: char, line: &mut usize, col: &mut usize| { if c == '\n' { *line += 1; *col = 1; } else { *col += 1; } };
    'scan: while i < cs.len() {
        let c = cs[i];
        // block comments (longest first so "--[[" beats "--")
        for (a, b) in st.block {
            if starts(i, a) {
                let mut j = i + a.chars().count();
                while j < cs.len() && !starts(j, b) { j += 1; }
                let end = (j + b.chars().count()).min(cs.len());
                for k in i..end { advance(cs[k], &mut line, &mut col); }
                i = end;
                continue 'scan;
            }
        }
        if st.line.iter().any(|p| starts(i, p)) {
            while i < cs.len() && cs[i] != '\n' { i += 1; col += 1; }
            continue;
        }
        if st.quotes.contains(&c) {
            let verbatim = lang == "csharp" && i > 0 && (cs[i - 1] == '@' || (i > 1 && cs[i - 1] == '$' && cs[i - 2] == '@'));
            let triple = st.triple && c == '"' && starts(i, "\"\"\"");
            let multi = c == '`' || triple;
            let delim = if triple { 3 } else { 1 };
            let mut j = i + delim;
            loop {
                if j >= cs.len() { break; }
                let d = cs[j];
                if triple { if starts(j, "\"\"\"") { j += 3; break; } }
                else if d == c {
                    if verbatim && cs.get(j + 1) == Some(&c) { j += 2; continue; }
                    j += 1; break;
                }
                if d == '\n' && !multi && !verbatim { break; }
                if d == '\\' && !verbatim && c != '`' { j += 1; }
                j += 1;
            }
            let end = j.min(cs.len());
            for k in i..end { advance(cs[k], &mut line, &mut col); }
            i = end;
            continue;
        }
        match c {
            '(' | '[' | '{' => stack.push(Open { ch: c, line, col }),
            ')' | ']' | '}' => {
                let want = match c { ')' => '(', ']' => '[', _ => '{' };
                match stack.last() {
                    Some(o) if o.ch == want => { stack.pop(); }
                    Some(o) => {
                        let expect = match o.ch { '(' => ')', '[' => ']', _ => '}' };
                        let mut d = diag(line, col, col + 1, format!("“{}” does not match the “{}” opened on line {}", c, o.ch, o.line), lang, "bracket-mismatch");
                        d.fixes.push(fix(format!("Change “{}” to “{}”", c, expect), vec![Edit { line: line as u32, col: col as u32, end_line: line as u32, end_col: col as u32 + 1, text: expect.to_string() }]));
                        out.push(d);
                        stack.pop();
                    }
                    None => {
                        let mut d = diag(line, col, col + 1, format!("Unexpected “{}” — nothing is open to close", c), lang, "bracket-extra");
                        d.fixes.push(fix(format!("Remove the extra “{}”", c), vec![Edit { line: line as u32, col: col as u32, end_line: line as u32, end_col: col as u32 + 1, text: String::new() }]));
                        out.push(d);
                    }
                }
            }
            _ => {}
        }
        advance(c, &mut line, &mut col);
        i += 1;
    }
    let lines: Vec<&str> = text.lines().collect();
    let last_line = lines.len().max(1);
    let last_len = lines.last().map(|l| l.chars().count()).unwrap_or(0);
    for o in stack {
        let close = match o.ch { '(' => ')', '[' => ']', _ => '}' };
        let mut d = diag(o.line, o.col, o.col + 1, format!("“{}” was never closed", o.ch), lang, "bracket-open");
        let edit = if o.ch == '{' {
            ins(last_line, last_len + 1, &format!("\n{}", close))
        } else {
            let l = lines.get(o.line - 1).copied().unwrap_or("");
            let end = l.trim_end().trim_end_matches(';').chars().count();
            ins(o.line, end + 1, &close.to_string())
        };
        d.fixes.push(fix(format!("Close the “{}” with “{}”", o.ch, close), vec![edit]));
        out.push(d);
    }
    out
}

/* ---------------------------------------------------------------- 1. the language's own parser */

struct Tool {
    bins: &'static [&'static str],
    ext: &'static str,
    args: fn(&str) -> Vec<String>,
}

fn tool(lang: &str) -> Option<Tool> {
    Some(match lang {
        "ruby" => Tool { bins: &["ruby"], ext: "rb", args: |f| vec!["-c".into(), f.into()] },
        "php" => Tool { bins: &["php"], ext: "php", args: |f| vec!["-l".into(), f.into()] },
        "perl" => Tool { bins: &["perl"], ext: "pl", args: |f| vec!["-c".into(), f.into()] },
        "lua" => Tool { bins: &["luac", "luac5.4", "luac5.3", "luac54"], ext: "lua", args: |f| vec!["-p".into(), f.into()] },
        "shell" => Tool { bins: &["bash", "sh"], ext: "sh", args: |f| vec!["-n".into(), f.into()] },
        "go" => Tool { bins: &["gofmt"], ext: "go", args: |f| vec!["-e".into(), f.into()] },
        "swift" => Tool { bins: &["swiftc"], ext: "swift", args: |f| vec!["-parse".into(), f.into()] },
        "r" => Tool { bins: &["Rscript"], ext: "R", args: |f| vec!["-e".into(), "invisible(parse(commandArgs(TRUE)[1]))".into(), f.into()] },
        _ => return None,
    })
}

fn first_number(s: &str) -> Option<usize> {
    let d: String = s.trim_start().chars().take_while(|c| c.is_ascii_digit()).collect();
    d.parse().ok()
}

/// `main.go:3:10: message` / `main.rb:2: message` / `main.swift:3:1: error: message`
fn parse_file_prefixed(out: &str, file: &str) -> Vec<(usize, Option<usize>, String)> {
    let mut v = vec![];
    for l in out.lines() {
        let Some(rest) = l.strip_prefix(file).or_else(|| l.find(file).map(|i| &l[i + file.len()..])) else { continue };
        let Some(rest) = rest.strip_prefix(':') else { continue };
        let Some(line) = first_number(rest) else { continue };
        let after = rest.trim_start_matches(|c: char| c.is_ascii_digit());
        let (col, msg) = match after.strip_prefix(':') {
            Some(r) if r.chars().next().map_or(false, |c| c.is_ascii_digit()) => (first_number(r), r.trim_start_matches(|c: char| c.is_ascii_digit()).trim_start_matches(':')),
            Some(r) => (None, r),
            None => (None, after),
        };
        let msg = msg.trim();
        let msg = msg.strip_prefix("error:").unwrap_or(msg).trim();
        if msg.is_empty() || l.contains("warning:") || l.contains("note:") { continue; }
        v.push((line, col, msg.to_string()));
    }
    v
}

/// Ruby's parser prints a code frame; take the caret rows with their messages.
fn parse_ruby(out: &str, file: &str) -> Vec<(usize, Option<usize>, String)> {
    let mut v: Vec<(usize, Option<usize>, String)> = vec![];
    let mut cur_line = 0usize;
    let mut pipe_at = 0usize;
    for l in out.lines() {
        let t = l.trim_start_matches(|c: char| c == '>' || c == ' ');
        if let Some(n) = first_number(t) {
            if let Some(p) = l.find('|') { if t.trim_start_matches(|c: char| c.is_ascii_digit()).trim_start().starts_with('|') { cur_line = n; pipe_at = p; continue; } }
        }
        if l.trim_start().starts_with('|') {
            if let Some(c) = l.find('^') {
                let msg = l[c + 1..].trim().to_string();
                if cur_line > 0 && !msg.is_empty() && !msg.contains("assuming it is closing") {
                    let col = c.saturating_sub(pipe_at + 1);
                    if !v.iter().any(|x| x.0 == cur_line && x.2 == msg) { v.push((cur_line, Some(col.max(1)), msg)); }
                }
            }
        }
    }
    if v.is_empty() { v = parse_file_prefixed(out, file).into_iter().filter(|x| !x.2.contains("syntax error")).collect(); }
    v
}

/// `... at main.pl line 4.`  /  `PHP Parse error: ... in main.php on line 3`  /  `main.sh: line 3: ...`
fn parse_at_line(out: &str, file: &str) -> Vec<(usize, Option<usize>, String)> {
    let mut v = vec![];
    for l in out.lines() {
        let l = l.trim();
        if let Some(i) = l.find(&format!("{}: line ", file)) {
            let rest = &l[i + file.len() + 7..];
            if let Some(n) = first_number(rest) {
                let m = rest.trim_start_matches(|c: char| c.is_ascii_digit()).trim_start_matches(':').trim();
                v.push((n, None, m.to_string()));
            }
            continue;
        }
        let key = if l.contains(" on line ") { " on line " } else { &format!(" at {} line ", file) };
        if let Some(i) = l.find(key) {
            if !(l.contains("syntax error") || l.contains("error") || l.contains("Error")) { continue; }
            if let Some(n) = first_number(&l[i + key.len()..]) {
                let msg = l[..i].replace("PHP Parse error:", "").replace("Parse error:", "").trim().to_string();
                v.push((n, None, msg));
            }
        }
    }
    v
}

fn closer_fix(d: &mut Diag, lines: &[&str]) {
    let m = d.message.clone();
    let line = d.line as usize;
    let want = [")", "]", "}"].into_iter().find(|c| m.contains(&format!("expected '{}'", c)) || m.contains(&format!("expected a `{}`", c)) || m.contains(&format!("'{}' expected", c)));
    if let Some(c) = want {
        // the parser points at the next token; the closer belongs at the end of the code before it
        let (l, col) = match d.col {
            Some(col) if col > 1 => (line, col as usize),
            _ => {
                let p = (0..line.saturating_sub(1)).rev().find(|&i| !lines[i].trim().is_empty()).unwrap_or(line.saturating_sub(1));
                (p + 1, lines.get(p).map_or(1, |s| s.trim_end().chars().count() + 1))
            }
        };
        d.fixes.push(fix(format!("Add the missing “{}”", c), vec![ins(l, col, c)]));
    }
    if m.contains("'end' expected") || m.contains("`end`") && m.contains("expected") || m.contains("expected 'end'") {
        let last = lines.len().max(1);
        d.fixes.push(fix("Add “end” at the end of the file".into(), vec![ins(last, lines.last().map_or(1, |s| s.chars().count() + 1), "\nend")]));
    }
    if m.contains("expected '}'") || m.contains("expected declaration") && false {
        let last = lines.len().max(1);
        d.fixes.push(fix("Add “}” at the end of the file".into(), vec![ins(last, lines.last().map_or(1, |s| s.chars().count() + 1), "\n}")]));
    }
}

pub(super) fn external(lang: &str, work: &Path, text: &str) -> Option<Vec<Diag>> {
    let t = tool(lang)?;
    let (bin, env) = t.bins.iter().find_map(|b| locate(b))?;
    let name = format!("main.{}", t.ext);
    let file = work.join(&name);
    std::fs::write(&file, text).ok()?;
    let args = (t.args)(&file.to_string_lossy());
    let refs: Vec<&str> = args.iter().map(String::as_str).collect();
    let (_, out) = run_tool(&bin, &refs, &env, Duration::from_secs(8))?;
    let path = file.to_string_lossy().to_string();
    let found = match lang {
        "ruby" => parse_ruby(&out, &name),
        "perl" | "php" | "shell" => parse_at_line(&out, if lang == "shell" { &path } else { &path }),
        _ => parse_file_prefixed(&out, &name).into_iter().chain(parse_file_prefixed(&out, &path)).collect(),
    };
    let lines: Vec<&str> = text.lines().collect();
    let mut seen: std::collections::HashSet<usize> = std::collections::HashSet::new();
    let mut diags: Vec<Diag> = vec![];
    for (line, col, msg) in found {
        // parsers cascade: one problem per line, and only the first few, keeps the real cause visible
        if line == 0 || diags.len() >= 4 || !seen.insert(line) { continue; }
        let l = lines.get(line - 1).copied().unwrap_or("");
        let (c, e) = match col {
            Some(c) => (c, (c + 1).min(l.chars().count() + 1).max(c + 1)),
            None => (l.chars().take_while(|c| c.is_whitespace()).count() + 1, l.chars().count() + 1),
        };
        let mut d = diag(line, c, e.max(c + 1), msg, lang, "syntax-error");
        closer_fix(&mut d, &lines);
        diags.push(d);
    }
    // an installed parser that finds nothing wrong is the answer; otherwise add what the scanner knows
    Some(diags)
}

/// Everything for one of the extra languages.
pub(super) fn check(lang: &str, work: &Path, text: &str) -> Vec<Diag> {
    let mut diags = external(lang, work, text).unwrap_or_else(|| balance(lang, text));
    if diags.is_empty() { return diags; }
    let idents = fixer::code_identifiers(text);
    diags.iter_mut().for_each(|d| fixer::compiled(d, text, &idents));
    diags
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scanner_understands_strings_and_comments() {
        assert!(balance("go", "func main() {\n  s := \"(\" // )\n  r := '['\n  `{`\n}\n").is_empty());
        assert!(balance("csharp", "var s = @\"a \"\"(\"\" b\";\nint[] a = {1, 2};\n").is_empty());
        assert!(balance("kotlin", "val t = \"\"\"\n( not code\n\"\"\"\nfun f() { }\n").is_empty());
        assert!(balance("lua", "--[[ ( ]]\nlocal t = { 1, 2 }\nprint(t) -- )\n").is_empty());
    }

    #[test]
    fn scanner_reports_and_fixes() {
        let d = balance("go", "func main() {\n  x := foo(1, 2\n}\n");
        assert_eq!(d.len(), 2); // the "(" never closed, and "}" closing the "(" 
        let d = balance("kotlin", "fun main() {\n  println(1)\n");
        assert_eq!(d.len(), 1);
        assert_eq!(d[0].message, "“{” was never closed");
        assert_eq!(d[0].fixes[0].edits[0].text, "\n}");
        let d = balance("swift", "let a = 1)\n");
        assert_eq!(d[0].fixes[0].edits[0].text, "");
    }

    #[test]
    fn parsers_read_tool_output() {
        let g = parse_file_prefixed("main.go:3:10: expected ')', found newline\n", "main.go");
        assert_eq!(g, vec![(3, Some(10), "expected ')', found newline".to_string())]);
        let p = parse_at_line("syntax error at /t/main.pl line 1, near \"1;\"\n", "/t/main.pl");
        assert_eq!(p[0].0, 1);
        let s = parse_at_line("/t/main.sh: line 3: syntax error: unexpected end of file\n", "/t/main.sh");
        assert_eq!(s[0].0, 3);
        let r = parse_ruby("main.rb:2: syntax errors found (SyntaxError)\n  1 | def f(\n> 2 |   puts 1\n    |        ^ unexpected integer; expected a `)` to close the parameters\n", "main.rb");
        assert_eq!(r[0].0, 2);
        assert_eq!(r[0].1, Some(8));
    }
}
