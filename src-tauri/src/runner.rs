//! "Run" support: figures out which toolchain a file needs, checks that it is really installed
//! (so the user hears what to install *before* anything is executed) and builds the shell
//! command that the integrated terminal then runs.

use serde::Serialize;
use std::cell::Cell;
use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Serialize, Clone)]
pub struct Found {
    name: String,
    path: String,
    version: String,
}

#[derive(Serialize, Clone)]
pub(crate) struct Missing {
    name: String,
    why: String,
    install: Vec<String>,
    url: String,
}

#[derive(Serialize)]
pub struct Plan {
    ok: bool,
    label: String,
    found: Vec<Found>,
    missing: Vec<Missing>,
    command: Option<String>,
    note: Option<String>,
}

/* ------------------------------------------------------------------ process helpers */

/// Runs a program with a hard time limit. Returns (success, stdout+stderr) or None on spawn failure / timeout.
/// Both pipes are drained on their own threads, so a chatty compiler can never block on a full pipe.
fn capture(prog: &Path, args: &[&str], path_env: Option<&OsString>, limit: Duration) -> Option<(bool, String)> {
    use std::io::Read;
    let mut cmd = Command::new(prog);
    cmd.args(args).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    if let Some(p) = path_env {
        cmd.env("PATH", p);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.spawn().ok()?;
    let drain = |pipe: Option<Box<dyn Read + Send>>| {
        std::thread::spawn(move || {
            let mut buf = Vec::new();
            if let Some(mut p) = pipe {
                let _ = p.read_to_end(&mut buf);
            }
            String::from_utf8_lossy(&buf).into_owned()
        })
    };
    let h_out = drain(child.stdout.take().map(|p| Box::new(p) as Box<dyn Read + Send>));
    let h_err = drain(child.stderr.take().map(|p| Box::new(p) as Box<dyn Read + Send>));
    let start = Instant::now();
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let mut text = h_out.join().unwrap_or_default();
                text.push_str(&h_err.join().unwrap_or_default());
                return Some((status.success(), text));
            }
            Ok(None) => {
                if start.elapsed() > limit {
                    let _ = child.kill();
                    let _ = child.wait();
                    return None;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            Err(_) => return None,
        }
    }
}

static CLT_OK: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Finds a tool the way the user's terminal would (with the macOS stub guard); used by the error checker.
pub(crate) fn locate(name: &str) -> Option<(PathBuf, OsString)> {
    let ctx = Ctx::new(false);
    let p = ctx.find(name)?;
    if cfg!(target_os = "macos") && p.parent() == Some(Path::new("/usr/bin")) {
        const SHIMS: [&str; 10] = ["clang", "clang++", "gcc", "g++", "cc", "c++", "python3", "python", "git", "make"];
        if SHIMS.contains(&name) && !ctx.clt_installed() {
            return None;
        }
    }
    Some((p, ctx.path_env.clone()))
}

pub(crate) fn run_tool(prog: &Path, args: &[&str], path_env: &OsString, limit: Duration) -> Option<(bool, String)> {
    capture(prog, args, Some(path_env), limit)
}

fn is_executable(p: &Path) -> bool {
    match std::fs::metadata(p) {
        Ok(m) if m.is_file() => {
            #[cfg(unix)]
            {
                use std::os::unix::fs::PermissionsExt;
                m.permissions().mode() & 0o111 != 0
            }
            #[cfg(not(unix))]
            {
                true
            }
        }
        _ => false,
    }
}

/* ------------------------------------------------------------------ PATH discovery */

static LOGIN_DIRS: Mutex<Option<Vec<PathBuf>>> = Mutex::new(None);

/// The directories the user's own terminal would search. A GUI app launched from the Dock or Finder
/// gets a bare-bones PATH, so we also ask the user's login shell and add the usual install locations.
fn search_dirs(refresh: bool) -> Vec<PathBuf> {
    if !refresh {
        if let Some(d) = LOGIN_DIRS.lock().ok().and_then(|g| g.clone()) {
            return d;
        }
    }
    let mut dirs: Vec<PathBuf> = Vec::new();
    let mut push = |p: PathBuf| {
        if !p.as_os_str().is_empty() && !dirs.contains(&p) {
            dirs.push(p);
        }
    };

    #[cfg(unix)]
    {
        let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
        let script = "printf '__EXPATH__%s__EXPATH__' \"$PATH\"";
        if let Some((_, out)) = capture(Path::new(&shell), &["-l", "-i", "-c", script], None, Duration::from_secs(4)) {
            if let Some(a) = out.find("__EXPATH__") {
                let rest = &out[a + 10..];
                if let Some(b) = rest.find("__EXPATH__") {
                    std::env::split_paths(&rest[..b]).for_each(&mut push);
                }
            }
        }
    }
    if let Some(p) = std::env::var_os("PATH") {
        std::env::split_paths(&p).for_each(&mut push);
    }
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).map(PathBuf::from);
    for d in ["/opt/homebrew/bin", "/usr/local/bin", "/usr/local/go/bin", "/usr/bin", "/bin"] {
        push(PathBuf::from(d));
    }
    if let Some(h) = home {
        for d in [".cargo/bin", ".bun/bin", ".deno/bin", ".local/bin", "go/bin"] {
            push(h.join(d));
        }
    }
    if let Ok(mut g) = LOGIN_DIRS.lock() {
        *g = Some(dirs.clone());
    }
    dirs
}

struct Ctx {
    dirs: Vec<PathBuf>,
    path_env: OsString,
    fresh: bool,
    clt: Cell<Option<bool>>,
}

impl Ctx {
    fn new(refresh: bool) -> Ctx {
        let dirs = search_dirs(refresh);
        let path_env = std::env::join_paths(&dirs).unwrap_or_default();
        Ctx { dirs, path_env, fresh: refresh, clt: Cell::new(None) }
    }

    /// macOS only: /usr/bin/{clang,python3,git,…} are stubs that pop up an installer dialog when the
    /// Command Line Tools are missing, so we never run them unless the tools are really there.
    fn clt_installed(&self) -> bool {
        if CLT_OK.load(std::sync::atomic::Ordering::Relaxed) {
            return true;
        }
        if let Some(v) = self.clt.get() {
            return v;
        }
        let v = capture(Path::new("/usr/bin/xcode-select"), &["-p"], None, Duration::from_secs(3))
            .map(|(ok, _)| ok)
            .unwrap_or(false);
        self.clt.set(Some(v));
        if v {
            CLT_OK.store(true, std::sync::atomic::Ordering::Relaxed);
        }
        v
    }

    fn find(&self, name: &str) -> Option<PathBuf> {
        let exts: &[&str] = if cfg!(windows) { &[".exe", ".cmd", ".bat", ".com"] } else { &[""] };
        for d in &self.dirs {
            for e in exts {
                let p = d.join(format!("{name}{e}"));
                if is_executable(&p) {
                    return Some(p);
                }
            }
        }
        None
    }

    /// Finds `name` and proves it works by running it with `ver_args`.
    fn probe(&self, name: &str, ver_args: &[&str]) -> Option<(Found, Vec<u32>)> {
        let path = self.find(name)?;
        if cfg!(target_os = "macos") && path.parent() == Some(Path::new("/usr/bin")) {
            const SHIMS: [&str; 10] = ["clang", "clang++", "gcc", "g++", "cc", "c++", "python3", "python", "git", "make"];
            if SHIMS.contains(&name) && !self.clt_installed() {
                return None;
            }
        }
        let (ok, out) = capture(&path, ver_args, Some(&self.path_env), Duration::from_secs(5))?;
        if !ok {
            return None;
        }
        let version = out.lines().map(str::trim).find(|l| !l.is_empty()).unwrap_or("").to_string();
        let nums = parse_version(&version);
        Some((Found { name: name.to_string(), path: path.to_string_lossy().into_owned(), version }, nums))
    }
}

/// "javac 1.8.0_292" → [1,8,0]; "v26.5.0" → [26,5,0]; "Python 3.13.1" → [3,13,1]
fn parse_version(s: &str) -> Vec<u32> {
    let start = match s.find(|c: char| c.is_ascii_digit()) {
        Some(i) => i,
        None => return vec![],
    };
    s[start..]
        .chars()
        .take_while(|c| c.is_ascii_digit() || *c == '.')
        .collect::<String>()
        .split('.')
        .filter_map(|p| p.parse().ok())
        .collect()
}

fn at_least(v: &[u32], major: u32, minor: u32) -> bool {
    let (a, b) = (v.first().copied().unwrap_or(0), v.get(1).copied().unwrap_or(0));
    a > major || (a == major && b >= minor)
}

/* ------------------------------------------------------------------ install hints */

fn hint(kind: &str) -> (Vec<String>, String) {
    let mac = cfg!(target_os = "macos");
    let win = cfg!(windows);
    let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
    let (cmds, url): (Vec<String>, &str) = match kind {
        "node" => (
            if mac { s(&["brew install node"]) } else if win { s(&["winget install OpenJS.NodeJS.LTS"]) } else { s(&["sudo apt install nodejs npm"]) },
            "nodejs.org",
        ),
        "bun" => (
            if win { s(&["powershell -c \"irm bun.sh/install.ps1 | iex\""]) } else { s(&["curl -fsSL https://bun.sh/install | bash"]) },
            "bun.sh",
        ),
        "deno" => (
            if mac { s(&["brew install deno"]) } else if win { s(&["winget install DenoLand.Deno"]) } else { s(&["curl -fsSL https://deno.land/install.sh | sh"]) },
            "deno.com",
        ),
        "python" => (
            if mac { s(&["brew install python"]) } else if win { s(&["winget install Python.Python.3.12"]) } else { s(&["sudo apt install python3"]) },
            "python.org/downloads",
        ),
        "jdk" => (
            if mac { s(&["brew install --cask temurin"]) } else if win { s(&["winget install EclipseAdoptium.Temurin.21.JDK"]) } else { s(&["sudo apt install default-jdk"]) },
            "adoptium.net",
        ),
        "cc" => (
            if mac { s(&["xcode-select --install"]) } else if win { s(&["winget install LLVM.LLVM"]) } else { s(&["sudo apt install build-essential"]) },
            if mac { "developer.apple.com/xcode" } else if win { "llvm.org" } else { "gcc.gnu.org" },
        ),
        "rust" => (
            if win { s(&["winget install Rustlang.Rustup"]) } else { s(&["curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"]) },
            "rustup.rs",
        ),
        other => {
            // (display name, brew formula / apt package, winget id, site)
            let (brew, apt, winget, site): (&str, &str, &str, &str) = match other {
                "ruby" => ("ruby", "ruby", "RubyInstallerTeam.Ruby.3.3", "ruby-lang.org"),
                "php" => ("php", "php-cli", "PHP.PHP.8.3", "php.net"),
                "perl" => ("perl", "perl", "StrawberryPerl.StrawberryPerl", "perl.org"),
                "lua" => ("lua", "lua5.4", "DEVCOM.Lua", "lua.org"),
                "r" => ("r", "r-base", "RProject.R", "r-project.org"),
                "go" => ("go", "golang", "GoLang.Go", "go.dev/dl"),
                "julia" => ("julia", "julia", "Julialang.Julia", "julialang.org"),
                "elixir" => ("elixir", "elixir", "ElixirLang.Elixir", "elixir-lang.org"),
                "dart" => ("dart-sdk", "dart", "Google.DartSDK", "dart.dev"),
                "coffeescript" => ("coffeescript", "coffeescript", "", "coffeescript.org"),
                "clojure" => ("clojure/tools/clojure", "clojure", "", "clojure.org"),
                "scala" => ("Virtuslab/scala-cli/scala-cli", "scala", "", "scala-cli.virtuslab.org"),
                "powershell" => ("powershell", "powershell", "Microsoft.PowerShell", "learn.microsoft.com/powershell"),
                "swift" => ("", "swiftlang", "Swift.Toolchain", "swift.org/install"),
                "bash" => ("bash", "bash", "Git.Git", "gnu.org/software/bash"),
                "dotnet" => ("dotnet-sdk", "dotnet-sdk-9.0", "Microsoft.DotNet.SDK.9", "dotnet.microsoft.com/download"),
                "kotlin" => ("kotlin", "", "", "kotlinlang.org/docs/command-line.html"),
                "pascal" => ("fpc", "fpc", "", "freepascal.org"),
                _ => ("", "", "", ""),
            };
            let cmds = if other == "swift" && mac { s(&["xcode-select --install"]) }
                else if mac && !brew.is_empty() { s(&[&format!("brew install {}", brew)]) }
                else if win && !winget.is_empty() { s(&[&format!("winget install {}", winget)]) }
                else if !apt.is_empty() && !mac && !win { s(&[&format!("sudo apt install {}", apt)]) }
                else { vec![] };
            (cmds, site)
        }
    };
    (cmds, url.to_string())
}

pub(crate) fn missing(kind: &str, name: &str, why: &str) -> Missing {
    let (install, url) = hint(kind);
    Missing { name: name.into(), why: why.into(), install, url }
}

/* ------------------------------------------------------------------ command building */

fn q(s: &str) -> String {
    if cfg!(windows) {
        format!("'{}'", s.replace('\'', "''"))
    } else {
        format!("'{}'", s.replace('\'', "'\\''"))
    }
}

/// Quoted program + arguments, ready to type into the shell.
fn cmdline(prog: &str, args: &[&str]) -> String {
    let mut parts = vec![q(prog)];
    parts.extend(args.iter().map(|a| q(a)));
    let joined = parts.join(" ");
    if cfg!(windows) { format!("& {joined}") } else { joined }
}

fn then(first: String, second: String) -> String {
    if cfg!(windows) { format!("{first}; if ($?) {{ {second} }}") } else { format!("{first} && {second}") }
}

fn out_path(file: &Path) -> String {
    let dir = std::env::temp_dir().join("excalibur-run");
    let _ = std::fs::create_dir_all(&dir);
    let stem = file.file_stem().and_then(|s| s.to_str()).unwrap_or("program");
    let ext = if cfg!(windows) { ".exe" } else { "" };
    dir.join(format!("{stem}{ext}")).to_string_lossy().into_owned()
}

fn find_up_ext(start: &Path, exts: &[&str]) -> Option<PathBuf> {
    let mut cur = Some(start);
    while let Some(d) = cur {
        if let Ok(rd) = std::fs::read_dir(d) {
            for e in rd.flatten() {
                let p = e.path();
                if p.extension().and_then(|x| x.to_str()).map_or(false, |x| exts.contains(&x)) { return Some(p); }
            }
        }
        cur = d.parent();
    }
    None
}

fn find_up(start: &Path, name: &str) -> Option<PathBuf> {
    let mut dir = start.to_path_buf();
    for _ in 0..8 {
        let c = dir.join(name);
        if c.is_file() {
            return Some(c);
        }
        if !dir.pop() {
            break;
        }
    }
    None
}

/// Languages that run a source file straight through an interpreter or `go run`-style launcher.
struct Interp {
    label: &'static str,
    kind: &'static str,
    need: &'static str,
    why: &'static str,
    bins: &'static [(&'static str, &'static [&'static str])],
    args: &'static [&'static str],
}

fn interp(lang: &str) -> Option<Interp> {
    Some(match lang {
        "ruby" => Interp { label: "Ruby", kind: "ruby", need: "Ruby", why: "the interpreter that runs .rb files", bins: &[("ruby", &["--version"])], args: &[] },
        "php" => Interp { label: "PHP", kind: "php", need: "PHP", why: "the command-line interpreter that runs .php files", bins: &[("php", &["--version"])], args: &[] },
        "perl" => Interp { label: "Perl", kind: "perl", need: "Perl", why: "the interpreter that runs .pl files", bins: &[("perl", &["--version"])], args: &[] },
        "lua" => Interp { label: "Lua", kind: "lua", need: "Lua", why: "the interpreter that runs .lua files", bins: &[("lua", &["-v"]), ("lua5.4", &["-v"]), ("luajit", &["-v"])], args: &[] },
        "r" => Interp { label: "R", kind: "r", need: "R (Rscript)", why: "runs .R scripts", bins: &[("Rscript", &["--version"])], args: &[] },
        "go" => Interp { label: "Go", kind: "go", need: "Go", why: "builds and runs .go files with `go run`", bins: &[("go", &["version"])], args: &["run"] },
        "julia" => Interp { label: "Julia", kind: "julia", need: "Julia", why: "runs .jl files", bins: &[("julia", &["--version"])], args: &[] },
        "elixir" => Interp { label: "Elixir", kind: "elixir", need: "Elixir", why: "runs .exs scripts", bins: &[("elixir", &["--version"])], args: &[] },
        "dart" => Interp { label: "Dart", kind: "dart", need: "Dart SDK", why: "runs .dart files with `dart run`", bins: &[("dart", &["--version"])], args: &["run"] },
        "swift" => Interp { label: "Swift", kind: "swift", need: "Swift toolchain", why: "runs .swift files", bins: &[("swift", &["--version"])], args: &[] },
        "shell" => Interp { label: "Shell", kind: "bash", need: "bash", why: "runs shell scripts", bins: &[("bash", &["--version"]), ("sh", &["-c", "echo"])], args: &[] },
        "powershell" => Interp { label: "PowerShell", kind: "powershell", need: "PowerShell (pwsh)", why: "runs .ps1 scripts", bins: &[("pwsh", &["--version"])], args: &["-File"] },
        "coffeescript" => Interp { label: "CoffeeScript", kind: "coffee", need: "CoffeeScript", why: "runs .coffee files", bins: &[("coffee", &["--version"])], args: &[] },
        "clojure" => Interp { label: "Clojure", kind: "clojure", need: "Clojure CLI", why: "runs .clj files", bins: &[("clojure", &["--version"]), ("clj", &["--version"])], args: &["-M"] },
        "fsharp" => Interp { label: "F#", kind: "dotnet", need: ".NET SDK", why: "runs .fsx scripts with `dotnet fsi`", bins: &[("dotnet", &["--version"])], args: &["fsi"] },
        "scala" => Interp { label: "Scala", kind: "scala", need: "scala-cli", why: "runs .scala files", bins: &[("scala-cli", &["--version"]), ("scala", &["-version"])], args: &["run"] },
        _ => return None,
    })
}

fn plan_for(lang: &str, path: &str, ctx: &Ctx) -> Plan {
    let file = Path::new(path);
    let f = path;
    let ext = file.extension().and_then(|e| e.to_str()).unwrap_or("").to_ascii_lowercase();
    let mut found: Vec<Found> = vec![];
    let mut miss: Vec<Missing> = vec![];
    let mut command: Option<String> = None;
    let mut note: Option<String> = None;
    let label;

    match lang {
        "javascript" => {
            label = "JavaScript";
            if let Some((t, _)) = ctx.probe("node", &["--version"]) {
                command = Some(cmdline(&t.path, &[f]));
                found.push(t);
            } else if let Some((t, _)) = ctx.probe("bun", &["--version"]) {
                command = Some(cmdline(&t.path, &["run", f]));
                found.push(t);
            } else if let Some((t, _)) = ctx.probe("deno", &["--version"]) {
                command = Some(cmdline(&t.path, &["run", "-A", f]));
                found.push(t);
            } else {
                miss.push(missing("node", "Node.js", "runs JavaScript files outside the browser"));
            }
        }
        "typescript" => {
            label = "TypeScript";
            let node = ctx.probe("node", &["--version"]);
            let mut chosen = false;
            if let Some((t, v)) = &node {
                if at_least(v, 22, 6) {
                    let args: Vec<&str> = if at_least(v, 23, 6) { vec![f] } else { vec!["--experimental-strip-types", f] };
                    command = Some(cmdline(&t.path, &args));
                    found.push(t.clone());
                    chosen = true;
                }
            }
            if !chosen {
                if let Some((t, _)) = ctx.probe("bun", &["--version"]) {
                    command = Some(cmdline(&t.path, &["run", f]));
                    found.push(t);
                } else if let Some((t, _)) = ctx.probe("deno", &["--version"]) {
                    command = Some(cmdline(&t.path, &["run", "-A", f]));
                    found.push(t);
                } else if let Some((t, _)) = ctx.probe("tsx", &["--version"]) {
                    command = Some(cmdline(&t.path, &[f]));
                    found.push(t);
                } else {
                    let (name, why) = match &node {
                        Some((t, _)) => (
                            "Node.js 22.6 or newer".to_string(),
                            format!("found {} — too old to run TypeScript directly", t.version),
                        ),
                        None => ("A TypeScript runtime".to_string(), "Node.js 22.6+, Bun or Deno can run .ts files directly".to_string()),
                    };
                    let mut m = missing("node", &name, &why);
                    m.install.push(hint("bun").0.remove(0));
                    m.install.push(hint("deno").0.remove(0));
                    miss.push(m);
                }
            }
        }
        "python" => {
            label = "Python";
            let mut cands: Vec<(&str, Vec<&str>)> = vec![("python3", vec!["--version"]), ("python", vec!["--version"])];
            if cfg!(windows) {
                cands.push(("py", vec!["-3", "--version"]));
            }
            let mut ok = false;
            for (n, args) in cands {
                if let Some((t, v)) = ctx.probe(n, &args) {
                    if v.first() == Some(&3) {
                        let mut a: Vec<&str> = if n == "py" { vec!["-3"] } else { vec![] };
                        a.push(f);
                        command = Some(cmdline(&t.path, &a));
                        found.push(t);
                        ok = true;
                        break;
                    }
                }
            }
            if !ok {
                miss.push(missing("python", "Python 3", "the interpreter that runs .py files"));
            }
        }
        "java" => {
            label = "Java";
            let javac = ctx.probe("javac", &["-version"]);
            let java = ctx.probe("java", &["-version"]);
            match (&javac, &java) {
                (Some((c, cv)), Some((j, _))) => {
                    let major = if cv.first() == Some(&1) { cv.get(1).copied().unwrap_or(0) } else { cv.first().copied().unwrap_or(0) };
                    found.push(c.clone());
                    found.push(j.clone());
                    if major < 11 {
                        miss.push(missing("jdk", "JDK 11 or newer", &format!("found {} — running a single .java file needs 11+", c.version)));
                    } else {
                        command = Some(cmdline(&j.path, &[f]));
                    }
                }
                (None, Some((j, _))) => {
                    found.push(j.clone());
                    miss.push(missing("jdk", "JDK (javac)", "a Java runtime is installed, but compiling needs the full JDK"));
                }
                (Some((c, _)), None) => {
                    found.push(c.clone());
                    miss.push(missing("jdk", "Java runtime (java)", "javac is installed, but the java launcher was not found"));
                }
                (None, None) => miss.push(missing("jdk", "JDK (java + javac)", "compiles and runs .java files")),
            }
        }
        "cpp" => {
            let is_c = ext == "c";
            label = if is_c { "C" } else { "C++" };
            if ext == "h" || ext == "hpp" {
                note = Some("Header files can't be run on their own — open the .c / .cpp file that includes it.".into());
            } else {
                let names: &[&str] = if is_c { &["cc", "gcc", "clang"] } else { &["c++", "g++", "clang++"] };
                let hit = names.iter().find_map(|n| ctx.probe(n, &["--version"]));
                match hit {
                    Some((t, _)) => {
                        let out = out_path(file);
                        let compile = if is_c {
                            cmdline(&t.path, &[f, "-o", &out, "-lm"])
                        } else {
                            cmdline(&t.path, &["-std=c++17", f, "-o", &out])
                        };
                        command = Some(then(compile, cmdline(&out, &[])));
                        found.push(t);
                    }
                    None => miss.push(missing(
                        "cc",
                        if is_c { "A C compiler (clang or gcc)" } else { "A C++ compiler (clang++ or g++)" },
                        "compiles the program before it runs",
                    )),
                }
            }
        }
        "rust" => {
            label = "Rust";
            let manifest = file.parent().and_then(|d| find_up(d, "Cargo.toml"));
            let want = if manifest.is_some() { "cargo" } else { "rustc" };
            match ctx.probe(want, &["--version"]) {
                Some((t, _)) => {
                    command = Some(match &manifest {
                        Some(m) => cmdline(&t.path, &["run", "--manifest-path", &m.to_string_lossy()]),
                        None => {
                            let out = out_path(file);
                            then(cmdline(&t.path, &["--edition", "2021", f, "-o", &out]), cmdline(&out, &[]))
                        }
                    });
                    found.push(t);
                    // rustc/cargo link through the system C toolchain
                    if cfg!(unix) {
                        match ctx.probe("cc", &["--version"]) {
                            Some((c, _)) => found.push(c),
                            None => {
                                command = None;
                                miss.push(missing("cc", "A C linker (cc)", "Rust links its programs with the system C toolchain"));
                            }
                        }
                    }
                }
                None => miss.push(missing(
                    "rust",
                    if manifest.is_some() { "Cargo (Rust toolchain)" } else { "Rust compiler (rustc)" },
                    if manifest.is_some() { "this folder is a Cargo project, so it runs with cargo" } else { "compiles .rs files" },
                )),
            }
        }
        "csharp" => {
            label = "C#";
            match ctx.probe("dotnet", &["--version"]) {
                Some((t, v)) => {
                    let proj = file.parent().and_then(|d| find_up_ext(d, &["csproj", "sln"]));
                    if let Some(p) = proj {
                        command = Some(cmdline(&t.path, &["run", "--project", &p.to_string_lossy()]));
                        found.push(t);
                    } else if at_least(&v, 10, 0) {
                        command = Some(cmdline(&t.path, &["run", f]));
                        found.push(t);
                    } else {
                        found.push(t);
                        note = Some("Single .cs files need the .NET 10 SDK. With an older SDK, open a folder that contains a .csproj (create one with `dotnet new console`).".into());
                    }
                }
                None => miss.push(missing("dotnet", ".NET SDK", "builds and runs C# programs")),
            }
        }
        "kotlin" => {
            label = "Kotlin";
            if ext == "kts" {
                match ctx.probe("kotlin", &["-version"]) {
                    Some((t, _)) => { command = Some(cmdline(&t.path, &[f])); found.push(t); }
                    None => miss.push(missing("kotlin", "Kotlin compiler (kotlin)", "runs .kts scripts")),
                }
            } else {
                match (ctx.probe("kotlinc", &["-version"]), ctx.probe("java", &["-version"])) {
                    (Some((k, _)), Some((j, _))) => {
                        let out = format!("{}.jar", out_path(file));
                        command = Some(then(cmdline(&k.path, &[f, "-include-runtime", "-d", &out]), cmdline(&j.path, &["-jar", &out])));
                        found.push(k); found.push(j);
                    }
                    (k, j) => {
                        if let Some((k, _)) = k { found.push(k); } else { miss.push(missing("kotlin", "Kotlin compiler (kotlinc)", "compiles .kt files")); }
                        if let Some((j, _)) = j { found.push(j); } else { miss.push(missing("jdk", "Java runtime", "runs the compiled Kotlin program")); }
                    }
                }
            }
        }
        "pascal" => {
            label = "Pascal";
            match ctx.probe("fpc", &["-iV"]) {
                Some((t, _)) => { let out = out_path(file); command = Some(then(cmdline(&t.path, &[f, &format!("-o{}", out)]), cmdline(&out, &[]))); found.push(t); }
                None => miss.push(missing("pascal", "Free Pascal (fpc)", "compiles .pas files")),
            }
        }
        "objective-c" => {
            label = "Objective-C";
            match ctx.probe("clang", &["--version"]) {
                Some((t, _)) => { let out = out_path(file); command = Some(then(cmdline(&t.path, &["-framework", "Foundation", f, "-o", &out]), cmdline(&out, &[]))); found.push(t); }
                None => miss.push(missing("cc", "clang", "compiles Objective-C (macOS Command Line Tools)")),
            }
        }
        other => match interp(other) {
            Some(i) => {
                label = i.label;
                let mut ok = false;
                for (bin, ver) in i.bins {
                    if let Some((t, _)) = ctx.probe(bin, ver) {
                        let mut a: Vec<&str> = i.args.to_vec();
                        a.push(f);
                        command = Some(cmdline(&t.path, &a));
                        found.push(t);
                        ok = true;
                        break;
                    }
                }
                if !ok { miss.push(missing(i.kind, i.need, i.why)); }
            }
            None => {
                label = "";
                note = Some("This language can't be run.".into());
            }
        },
    }

    Plan {
        ok: miss.is_empty() && command.is_some(),
        label: label.into(),
        found,
        missing: miss,
        command,
        note,
    }
}

fn prepare(lang: &str, path: &str) -> Plan {
    let ctx = Ctx::new(false);
    let plan = plan_for(lang, path, &ctx);
    // Something missing? The user may have just installed it, so re-read their login PATH once and retry.
    if !plan.ok && plan.note.is_none() && !ctx.fresh {
        return plan_for(lang, path, &Ctx::new(true));
    }
    plan
}

#[tauri::command]
pub async fn run_prepare(lang: String, path: String) -> Result<Plan, String> {
    tauri::async_runtime::spawn_blocking(move || prepare(&lang, &path))
        .await
        .map_err(|e| e.to_string())
}

#[derive(Serialize)]
pub struct ToolRow {
    lang: String,
    label: String,
    runnable: bool,
    installed: bool,
    found: Vec<Found>,
    missing: Vec<Missing>,
}

fn sample_ext(lang: &str) -> &'static str {
    match lang {
        "javascript" => "js", "typescript" => "ts", "python" => "py", "java" => "java", "cpp" => "cpp", "rust" => "rs", "go" => "go",
        "ruby" => "rb", "php" => "php", "perl" => "pl", "lua" => "lua", "r" => "R", "julia" => "jl", "elixir" => "exs", "dart" => "dart",
        "swift" => "swift", "shell" => "sh", "powershell" => "ps1", "coffeescript" => "coffee", "clojure" => "clj", "scala" => "scala",
        "csharp" => "cs", "kotlin" => "kt", "fsharp" => "fsx", "pascal" => "pas", "objective-c" => "m", _ => "txt",
    }
}

/// Which toolchains are installed: the Store shows this so the user knows what to install for running programs
/// and for real compiler errors.
#[tauri::command]
pub async fn tools_status(langs: Vec<String>) -> Result<Vec<ToolRow>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let ctx = Ctx::new(true);
        langs.iter().map(|l| {
            let path = format!("/tmp/excalibur-check/main.{}", sample_ext(l));
            let plan = plan_for(l, &path, &ctx);
            let runnable = plan.note.as_deref() != Some("This language can't be run.");
            ToolRow { lang: l.clone(), label: plan.label.clone(), runnable, installed: runnable && plan.missing.is_empty(), found: plan.found, missing: plan.missing }
        }).collect()
    })
    .await
    .map_err(|e| e.to_string())
}
