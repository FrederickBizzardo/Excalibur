/* Package-aware IntelliSense.
   - JavaScript / TypeScript / React / Vue / Node ...: the type definitions of every package the open project depends on
     (its own, or @types/*, read from node_modules) are given to the editor's TypeScript service, so `import { useState } from
     'react'` completes, hovers and checks arguments the way it does in VS Code.
   - Python: after `import x` / `from x import ...`, members come from the real module, imported by the project's own
     interpreter (its .venv when there is one). */
(function () {
  const EX = window.EX;
  const state = { root: null, stamp: null, libs: [], packages: [], busy: false, truncated: false };
  const ready = new Promise((r) => require(['vs/editor/editor.main'], () => r(window.monaco)));

  function dispose() { state.libs.forEach((d) => { try { d.dispose(); } catch (_) {} }); state.libs = []; state.packages = []; }
  state.extra = []; const asked = new Set();

  // the TypeScript worker looks types up as <dir uri>/node_modules/@types/x/..., with a literal '@' (Uri.file would write %40)
  function nodeUri(monaco, path) {
    const i = path.indexOf('/node_modules/');
    return i < 0 ? monaco.Uri.file(path).toString() : monaco.Uri.file(path.slice(0, i)).toString() + path.slice(i);
  }
  function addFiles(monaco, files, holder) {
    const ts = monaco.languages.typescript;
    for (const [path, text] of files) {
      const uri = nodeUri(monaco, path);
      holder.push(ts.typescriptDefaults.addExtraLib(text, uri), ts.javascriptDefaults.addExtraLib(text, uri));
    }
  }

  async function scan(root) {
    if (state.busy) return;
    state.busy = true;
    try {
      const monaco = await ready;
      const r = await EX.invoke('pkg_scan', { root }, { quiet: true });
      if (EX.root !== root) return;
      dispose();
      addFiles(monaco, r.files, state.libs);
      state.packages = r.packages; state.truncated = r.truncated;
      // React and friends need the JSX factory resolved, which the project's own types now provide
      if (r.packages.includes('react') || r.packages.includes('preact') || r.packages.includes('solid-js')) {
        [ts.javascriptDefaults, ts.typescriptDefaults].forEach((d) => d.setCompilerOptions({ ...d.getCompilerOptions(), jsx: ts.JsxEmit.Preserve }));
      }
      EX.packages.changed && EX.packages.changed(r.packages);
    } catch (_) { /* no package.json, or unreadable: nothing to add */ }
    finally { state.busy = false; }
  }

  async function refresh(force) {
    const root = EX.root;
    if (!root) { if (state.root) { state.root = null; state.stamp = null; dispose(); } return; }
    let stamp = ''; try { stamp = await EX.invoke('pkg_stamp', { root }, { quiet: true }); } catch (_) {}
    if (!force && root === state.root && stamp === state.stamp) return;
    state.root = root; state.stamp = stamp;
    await scan(root);
  }

  EX.packages = { list: () => state.packages.slice(), refresh: () => refresh(true), truncated: () => state.truncated, changed: null };
  setInterval(() => refresh(false), 2500);
  window.addEventListener('focus', () => refresh(false));
  setTimeout(() => refresh(false), 800);

  /* ------------------------------------------------------------------ Python */
  const cache = new Map();
  async function members(module, chain) {
    const key = (EX.root || '') + '|' + module + '|' + chain.join('.');
    if (cache.has(key)) return cache.get(key);
    const p = EX.invoke('py_members', { root: EX.root || '/', module, chain }, { quiet: true }).catch(() => null);
    cache.set(key, p);
    const r = await p;
    if (!r || r.error || !r.members.length) cache.delete(key);
    return r;
  }

  // names bound by imports in this file: alias -> { module, chain }
  function imports(text) {
    const map = new Map();
    for (const raw of text.split('\n')) {
      let m;
      if ((m = /^\s*import\s+(.+)$/.exec(raw))) {
        for (const part of m[1].split(',')) {
          const x = /^\s*([\w.]+)(?:\s+as\s+(\w+))?\s*$/.exec(part.split('#')[0]);
          if (x) map.set(x[2] || x[1].split('.')[0], { module: x[2] ? x[1] : x[1].split('.')[0], chain: [] });
        }
      } else if ((m = /^\s*from\s+([\w.]+)\s+import\s+\(?([^#]*)/.exec(raw)) && !m[1].startsWith('.')) {
        for (const part of m[2].replace(/[()]/g, '').split(',')) {
          const x = /^\s*(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(part);
          if (x) map.set(x[2] || x[1], { module: m[1], chain: [x[1]] });
        }
      }
    }
    return map;
  }

  ready.then((monaco) => {
    const K = monaco.languages.CompletionItemKind;
    const kind = { module: K.Module, class: K.Class, function: K.Function, value: K.Variable };
    monaco.languages.registerCompletionItemProvider('python', {
      triggerCharacters: ['.', ' '],
      async provideCompletionItems(model, p) {
        const line = model.getLineContent(p.lineNumber).slice(0, p.column - 1);
        const word = model.getWordUntilPosition(p);
        if (EX.ls && EX.ls.isReady('pyright')) return null; // the real language server answers instead
        const range = new monaco.Range(p.lineNumber, word.startColumn, p.lineNumber, p.column);
        let target = null, m;
        if ((m = /^\s*from\s+([\w.]+)\s+import\s+(?:[\w\s,]*,\s*)?\(?\s*\w*$/.exec(line)) && !m[1].startsWith('.')) target = { module: m[1], chain: [] };
        else if ((m = /(?:^|[^\w.])((?:[A-Za-z_]\w*)(?:\.[A-Za-z_]\w*)*)\.\w*$/.exec(line))) {
          const parts = m[1].split('.'), bound = imports(model.getValue()).get(parts[0]);
          if (bound) target = { module: bound.module, chain: [...bound.chain, ...parts.slice(1)] };
        }
        if (!target) return null;
        // `a.b` may be a submodule (os.path) or an attribute (np.random): try the module path first, then attributes
        let r = null;
        const full = [target.module, ...target.chain];
        for (let cut = full.length; cut >= 1 && !(r && r.members && r.members.length); cut--) {
          r = await members(full.slice(0, cut).join('.'), full.slice(cut));
        }
        if (!r || !r.members || !r.members.length) return null;
        return { suggestions: r.members.map(([name, k, sig, doc]) => ({
          label: { label: name, detail: k === 'function' || k === 'class' ? sig : '' }, kind: kind[k] || K.Property, insertText: name, range,
          detail: (k === 'function' || k === 'class' ? name + sig : k) + ' · from the installed package',
          documentation: doc ? { value: doc } : undefined, sortText: (name.startsWith('_') ? 'z' : '!') + name,
        })) };
      },
    });
  });

  /* ------------------------------------------------------------------ JS/TS: whatever a file imports, wherever it is installed */
  const IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\brequire\s*\(\s*|\bimport\s+)(["'])([^"'\n]+)\1/g;
  const dirOf = (p) => p.replace(/\/[^/]*$/, '') || '/';
  async function resolveImports(model) {
    const lang = model.getLanguageId();
    if ((lang !== 'javascript' && lang !== 'typescript') || model.uri.scheme !== 'file') return;
    const dir = dirOf(model.uri.fsPath), specs = [];
    for (const m of model.getValue().matchAll(IMPORT_RE)) { const k = dir + '|' + m[2]; if (!asked.has(k)) { asked.add(k); specs.push(m[2]); } }
    if (!specs.length) return;
    try {
      const r = await EX.invoke('pkg_resolve', { fromDir: dir, specs }, { quiet: true });
      if (r.files.length) { addFiles(await ready, r.files, state.extra); r.packages.forEach((n) => { if (!state.packages.includes(n)) state.packages.push(n); }); }
    } catch (_) {}
  }
  ready.then((monaco) => {
    const watch = (model) => {
      resolveImports(model);
      let t; model.onDidChangeContent(() => { clearTimeout(t); t = setTimeout(() => resolveImports(model), 1200); });
    };
    monaco.editor.getModels().forEach(watch);
    monaco.editor.onDidCreateModel(watch);
  });

  /* ------------------------------------------------------------------ Rust, Go, Ruby */
  const memo = new Map();
  function once(key, fn) { if (!memo.has(key)) { const p = Promise.resolve().then(fn).catch(() => null); memo.set(key, p); p.then((r) => { if (!r || r.error || (r.members && !r.members.length)) memo.delete(key); }); } return memo.get(key); }
  const fileDir = (model) => (model.uri.scheme === 'file' ? dirOf(model.uri.fsPath) : EX.root || '/');

  ready.then((monaco) => {
    const K = monaco.languages.CompletionItemKind;
    const kinds = { module: K.Module, class: K.Class, function: K.Function, value: K.Constant };
    const items = (list, range, tag, snippetFns) => list.map(([name, k, sig, doc]) => ({
      label: { label: name, detail: k === 'function' ? sig : '' }, kind: kinds[k] || K.Property, range,
      insertText: k === 'function' && snippetFns && !name.endsWith('!') ? name + '($0)' : name, insertTextRules: k === 'function' && snippetFns && !name.endsWith('!') ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
      detail: (k === 'function' ? name + sig : k) + ' · ' + tag, documentation: doc ? { value: doc } : undefined, sortText: '!' + name,
    }));
    const wordRange = (model, p) => { const w = model.getWordUntilPosition(p); return new monaco.Range(p.lineNumber, w.startColumn, p.lineNumber, p.column); };

    // ---- Rust: crates named in Cargo.toml, read from their own source
    monaco.languages.registerCompletionItemProvider('rust', {
      triggerCharacters: [':', '{', ','],
      async provideCompletionItems(model, p) {
        if (EX.ls && EX.ls.isReady('rust-analyzer')) return null; // the real language server answers instead
        const line = model.getLineContent(p.lineNumber).slice(0, p.column - 1);
        let m = /(?:^|[^\w:])([A-Za-z_]\w*)((?:::\w+)*)::(?:\{[^}]*?)?(?:,\s*)?\w*$/.exec(line);
        if (!m) return null;
        let path = [m[1], ...m[2].split('::').filter(Boolean)];
        if (['std', 'core', 'alloc', 'crate', 'self', 'super', 'Self'].includes(path[0])) return null;
        const dir = fileDir(model);
        const r = await once('rs|' + dir + '|' + path.join('::'), () => EX.invoke('rust_members', { dir, krate: path[0], chain: path.slice(1) }, { quiet: true }));
        if (!r || !r.members || !r.members.length) return null;
        return { suggestions: items(r.members, wordRange(model, p), 'from the ' + path[0] + ' crate', true) };
      },
    });

    // ---- Go: `pkg.` after an import, and import paths inside import "…"
    const goImports = (text) => {
      const map = new Map();
      const add = (alias, path) => { const last = path.split('/').filter((x) => !/^v\d+$/.test(x)).pop().replace(/^go-/, '').replace(/-go$/, '').replace(/[^\w]/g, '_'); if (alias !== '_' && alias !== '.') map.set(alias || last, path); };
      for (const b of text.matchAll(/^\s*import\s*\(([\s\S]*?)\)/gm)) for (const l of b[1].matchAll(/^\s*(\w+|\.|_)?\s*"([^"]+)"/gm)) add(l[1], l[2]);
      for (const l of text.matchAll(/^\s*import\s+(\w+|\.|_)?\s*"([^"]+)"/gm)) add(l[1], l[2]);
      return map;
    };
    monaco.languages.registerCompletionItemProvider('go', {
      triggerCharacters: ['.', '"', '/'],
      async provideCompletionItems(model, p) {
        if (EX.ls && EX.ls.isReady('gopls')) return null; // the real language server answers instead
        const line = model.getLineContent(p.lineNumber).slice(0, p.column - 1);
        const root = EX.root || fileDir(model);
        const im = /^\s*(?:import\s+)?(?:\w+\s+)?"([^"]*)$/.exec(line);
        const inImportBlock = /^\s*import\s*\($/m.test(model.getValueInRange({ startLineNumber: Math.max(1, p.lineNumber - 40), startColumn: 1, endLineNumber: p.lineNumber, endColumn: 1 })) && !/^\)/m.test(model.getValueInRange({ startLineNumber: Math.max(1, p.lineNumber - 3), startColumn: 1, endLineNumber: p.lineNumber, endColumn: 1 }));
        if (im && (/^\s*import\b/.test(line) || inImportBlock)) {
          const list = await once('go-pk|' + root, () => EX.invoke('go_packages', { root }, { quiet: true }));
          if (!list) return null;
          const typed = im[1]; const range = new monaco.Range(p.lineNumber, p.column - typed.length, p.lineNumber, p.column);
          return { suggestions: list.filter((x) => x.startsWith(typed) || x.includes(typed)).slice(0, 400).map((x) => ({ label: x, kind: K.Module, insertText: x, range, detail: 'Go package', sortText: '!' + x })) };
        }
        const m = /(?:^|[^\w.])(\w+)\.(\w*)$/.exec(line); if (!m) return null;
        const path = goImports(model.getValue()).get(m[1]); if (!path) return null;
        const r = await once('go|' + root + '|' + path, () => EX.invoke('go_members', { root, importPath: path }, { quiet: true }));
        if (!r || !r.members || !r.members.length) return null;
        return { suggestions: items(r.members, wordRange(model, p), path, true) };
      },
    });

    // ---- Ruby: constants and methods of the libraries the file requires
    monaco.languages.registerCompletionItemProvider('ruby', {
      triggerCharacters: ['.', ':'],
      async provideCompletionItems(model, p) {
        if (EX.ls && EX.ls.isReady('solargraph')) return null; // the real language server answers instead
        const line = model.getLineContent(p.lineNumber).slice(0, p.column - 1);
        const m = /(?:^|[^\w:])([A-Z]\w*(?:::[A-Z]\w*)*)(::|\.)(\w*)$/.exec(line); if (!m) return null;
        const requires = [...model.getValue().matchAll(/^\s*require\s+['"]([^'"]+)['"]/gm)].map((x) => x[1]).filter((x) => !x.startsWith('.'));
        const chain = m[1].split('::'), root = EX.root || fileDir(model);
        const r = await once('rb|' + root + '|' + requires.join(',') + '|' + m[1] + m[2], () => EX.invoke('ruby_members', { root, requires, chain, sep: m[2] }, { quiet: true }));
        if (!r || !r.members || !r.members.length) return null;
        return { suggestions: items(r.members, wordRange(model, p), 'from the installed library', true) };
      },
    });
  });
})();
