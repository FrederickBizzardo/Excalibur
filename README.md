# Excalibur
Minimalistic and distraction free - Code Editor

> 🦀 **Built in Rust.** Excalibur's core is written in Rust: the app shell and native features ([Tauri](https://tauri.app)), the error analysis and one-click fixes, the offline knowledge engine, the terminal backend, Git, and the in-app updater.

<p align="center">
  <img src="docs/screenshots/editor.png" alt="Excalibur: a Python file with an error underlined and a one-click fix card" width="860">
</p>

> ### ⚠️ Python is the language that works today
> **Excalibur is built and tested for Python first.** Python gets the full experience: the scope-aware error engine, one-click fixes, hover docs, Run, and completions drawn from the packages you have installed. Other languages already get syntax highlighting, completions and hover docs, and several (Java, C/C++, Rust, JavaScript/TypeScript) have real diagnostics, but their support is **not yet at the same depth**. **I am working on making every language work as well as Python does.** Expect rough edges outside Python, and please open an issue when you find one.

Still in development...More to come.

Excalibur is a native desktop code editor built with [Tauri](https://tauri.app) (Rust) and the [Monaco](https://microsoft.github.io/monaco-editor/) editor engine. It keeps the screen quiet and puts the help where you are already looking: under the code, next to the cursor, or one click away in a side panel. Tauri lets it target macOS, Windows and Linux (so far it has been built and tested on macOS), and nothing you write leaves your machine.

### What it does today

**Errors you can act on.** Problems are underlined as you type, explained in plain language on hover, and most come with a one-click fix and a preview of the result. Python is analysed with a scope-aware engine written for Excalibur (undefined names, use-before-assign, wrong argument counts, unreachable code and more). Java, C/C++ and Rust use the real compiler when it is installed, and the other languages use their own parser or a built-in bracket and quote checker. Crashes from the terminal are mapped back onto the line that caused them.

**Suggestions that explain themselves.** The offline engine behind Excalibur (written in Rust, bundled in the app) is part of the editor rather than a chat window: hovering an error shows what went wrong, *why* it happens, and a one-click fix; the fix card pops up beside the cursor with a short reason; completions include the functions you defined with their parameters; and signature help, go to definition, find references, rename, outline and format work in every language. It is a retrieval and code-analysis engine, not a large language model, so it is strongest where it ships knowledge and says so when it does not know.

**Learn panel.** The button next to Run and Terminal (or `⇧⌘L` / `Ctrl+Shift+L`) opens a panel on the right that follows the language or framework you are editing. It lists real documentation from the official sources (the Rust Book, MDN, the Python tutorial, the TypeScript handbook, React and Vue docs and more) that you can read inside Excalibur with colourised code, plus links to the official sites for around 80 languages and frameworks, plus built-in offline lessons and recipes. Reading official pages needs an internet connection; everything else works offline.

<p align="center">
  <img src="docs/screenshots/lesson.png" alt="The Learn panel showing the Rust Book inside Excalibur" width="49%">
  <img src="docs/screenshots/learn.png" alt="The Learn panel listing official docs and lessons for Python" width="49%">
</p>

**Languages and frameworks.** Around 80 languages with syntax highlighting, brackets and quotes that close the way you expect, auto-closing tags, and completions. The language button shows the extension the file will use (`Python .py`), and picking a framework switches it (`React .jsx`, `Vue .vue`, `Svelte .svelte`, `Terraform .tf`). A search box in the language list finds any of them.

<p align="center">
  <img src="docs/screenshots/frameworks.png" alt="The language picker listing installed frameworks with their file extensions" width="49%">
  <img src="docs/screenshots/languages.png" alt="Searching the language list" width="49%">
</p>

**Real language servers, so installed libraries have IntelliSense.** Like VS Code, Excalibur starts the language server for the file you are editing, inside your project, so every library installed there is understood, with its types, props, signatures and docs (for example `animate`, `whileHover` and the other props of `<motion.div>` come from the installed `framer-motion`). It uses `typescript-language-server` for JavaScript, TypeScript, JSX and TSX (your project's own TypeScript when it has one), Pyright for Python (following your `.venv`), the Eclipse JDT language server for Java (needs a JDK 17+), Intelephense for PHP, rust-analyzer for Rust, gopls for Go, clangd for C/C++/Objective-C, Solargraph for Ruby, SourceKit-LSP for Swift, csharp-ls and FsAutoComplete for C# and F#, the Dart analysis server, and language servers for Kotlin, Lua, Zig, Terraform, Elixir, Clojure, Haskell, OCaml, Julia, R, Scala, Perl, PowerShell, shell scripts, YAML, Dockerfiles and Markdown. Missing servers are installed for you with your own tools (npm, rustup, go, gem, dotnet) and are kept in the app's data folder (servers that need a system package manager such as Homebrew ask first); set `localStorage['ex.ls.auto']` to `0` to turn that off. If a server cannot run (for example Node.js is not installed), the built-in completions still work. Go-to-definition opens the target file in a tab. Servers other than Tailwind's are used for completions, hover, signatures and definitions; Excalibur keeps its own error analysis.

**Store.** Install IntelliSense packs for frameworks and tools (React, Next.js, Vue, Angular, Flask, Django, Laravel, Rails, Gin, Spring Boot, Flutter, Docker, Kubernetes, Terraform and many more, each with its own logo) and switch editor extensions on and off.

<p align="center">
  <img src="docs/screenshots/store.png" alt="The Store tab listing installable framework packs" width="40%">
</p>

**Everything else you need to stay in the editor.** A file explorer with drag and drop and per-type icons, a real terminal (xterm.js on a native PTY), a Git panel (status, stage, commit, push, pull, branches, init), a Run button that checks your toolchain first and tells you what to install if something is missing, Spotlight (dim everything except the block you are in), and Insight (size and complexity above each function).

**Themes and Settings.** A welcome screen on first launch lets you pick a dark or light look (the light theme is a soft grey that carries through the whole window), an accent colour, your main language and a few editor options. Everything can be changed later in **Settings** (`⌘,` / `Ctrl+,`), which is organised into Appearance, Editor, IntelliSense, Terminal and General.

**Updates.** Excalibur checks the project's GitHub releases once a day (and from the Excalibur menu, *Check for Updates…*). When a newer version exists it offers **Install and restart**: the app downloads the new version, verifies it against the checksum GitHub published for it and checks its signature, offers to save open files, then replaces itself and reopens. This works on macOS when Excalibur is installed in a folder you can write to (such as Applications); otherwise, or on other systems, it opens the releases page. Updates are only fetched from this repository's releases.

### Roadmap

- **Bring every language up to the level Python is at today** (error analysis, one-click fixes, package-aware completions).

- Smarter completions that learn from the project you have open.
- More languages with real compiler-backed diagnostics, and more of the Learn library.
- Debugger integration, a settings screen, and user themes.
- Signed installers for macOS, Windows and Linux.

Excalibur is young, so expect rough edges.

## Install (macOS)

1. Download `Excalibur_0.0.6_aarch64.dmg` from the [Releases page](https://github.com/FrederickBizzardo/Excalibur/releases), open it and drag **Excalibur** into **Applications**.
2. The first time, **right-click** Excalibur in Applications and choose **Open**, then **Open** again. If macOS still refuses, open **System Settings → Privacy & Security** and press **Open Anyway** next to Excalibur.

### "Excalibur is damaged and can't be opened"

This message does not mean the file is corrupt. macOS marks every app downloaded from the internet with a quarantine flag, and apps that Apple has not notarised (a paid developer programme Excalibur does not have yet) can be refused. The app is signed ad hoc, so you can clear the flag safely yourself:

```bash
xattr -dr com.apple.quarantine /Applications/Excalibur.app
```

That command only removes the download flag. It does not change the app, so nothing is broken or corrupted by it. Then open Excalibur normally. Tips to keep it safe:

- Run the command only on the app you copied into **Applications** (not on the `.dmg`), and only if you downloaded it from this repository's Releases page.
- Check the download first if you like: `shasum -a 256 Excalibur_0.0.6_aarch64.dmg` should print the checksum listed in the release notes.
- Do not move, rename or edit files inside the app, and copy it with Finder (drag and drop). If it still does not open, delete it and download again.
- To confirm the app is intact: `codesign --verify --deep --strict /Applications/Excalibur.app` prints nothing when it is fine.

## Open source and contributing

Excalibur is free and open source under the [MIT License](LICENSE). Everyone is welcome to use it, learn from it, fork it and make it better.

- **Fork it:** [fork the repository](https://github.com/FrederickBizzardo/Excalibur/fork) to make your own version or to work on a change.
- **Contribute:** create a branch, make your change, run the checks (`cd src-tauri && cargo test`) and open a pull request describing what you changed and why. Small, focused pull requests are the easiest to review. New languages, framework packs for the Store, lessons for the Learn panel and fixes are all appreciated.
- **Report a bug or suggest an idea:** [open an issue](https://github.com/FrederickBizzardo/Excalibur/issues/new) if something is broken or missing. Please include your operating system, what you did, what you expected and what happened (a screenshot helps).

## Development

Requires [Rust](https://rustup.rs) and [bun](https://bun.sh) (or npm).

```bash
bun install
bun start        # run the app (no live reload, safe to work on any folder, even this one)
bun run dev      # hot-reload mode for developing Excalibur itself
bun run build    # production bundle
bun run css      # rebuild Tailwind CSS
```

## Shortcuts

| Shortcut | Action |
| --- | --- |
| ⌘/Ctrl + N | New file |
| ⌘/Ctrl + S | Save |
| ⌘/Ctrl + W | Close tab |
| ⌘/Ctrl + B | Toggle explorer |
| ⌘/Ctrl + J | Toggle terminal |
| ⌘/Ctrl + , | Settings |
| ⇧⌘/Ctrl+Shift + L | Toggle the Learn panel |
| F5 | Run the current file |

## License

MIT
