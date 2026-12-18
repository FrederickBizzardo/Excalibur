/* Real language servers, the way VS Code uses them: the editor starts the server for the language of the open file inside
   the open folder, and completions, hover, signature help and go-to-definition come from it. Because the server reads the
   project from disk, every library that is installed in it (node_modules, site-packages, Cargo, Go modules, gems) is
   understood, including its types, props and docs.
     TypeScript / JavaScript / JSX / TSX  typescript-language-server (npm; uses the project's own TypeScript when present)
     Python                               Pyright (npm; follows the project's .venv)
     Rust                                 rust-analyzer      Go  gopls      C / C++  clangd      Ruby  Solargraph      PHP  Intelephense
   Servers that are missing are installed on demand with the user's own tools (npm, rustup, go, gem) when possible.
   The server's own error list is not shown: the editor keeps its own diagnostics. */
(function () {
  const EX = window.EX;
  const DEFS = [
    { id: 'typescript', label: 'TypeScript', langs: ['javascript', 'typescript'],
      init: () => ({ hostInfo: 'Excalibur', preferences: { includeCompletionsForModuleExports: true, includeCompletionsWithInsertText: true, includeCompletionsForImportStatements: true, includeAutomaticOptionalChainCompletions: true, allowIncompleteCompletions: true, includeCompletionsWithSnippetText: true, displayPartsForJSDoc: true } }) },
    { id: 'pyright', label: 'Python', langs: ['python'] },
    { id: 'jdtls', label: 'Java', langs: ['java'], marker: ['pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle', '.project'], initTimeout: 180000, init: () => ({ settings: { java: { completion: { favoriteStaticMembers: [] } } }, extendedClientCapabilities: {} }) },
    { id: 'intelephense', label: 'PHP', langs: ['php'], marker: ['composer.json'] },
    { id: 'rust-analyzer', label: 'Rust', langs: ['rust'], marker: ['Cargo.toml'], init: () => ({ checkOnSave: false, cargo: { buildScripts: { enable: false } } }) },
    { id: 'gopls', label: 'Go', langs: ['go'], marker: ['go.mod'] },
    { id: 'clangd', label: 'C/C++', langs: ['c', 'cpp', 'objective-c'] },
    { id: 'solargraph', label: 'Ruby', langs: ['ruby'] },
    { id: 'csharp', label: 'C#', langs: ['csharp'], marker: ['global.json'] },
    { id: 'fsharp', label: 'F#', langs: ['fsharp'] },
    { id: 'swift', label: 'Swift', langs: ['swift'], marker: ['Package.swift'] },
    { id: 'dart', label: 'Dart', langs: ['dart'], marker: ['pubspec.yaml'] },
    { id: 'kotlin', label: 'Kotlin', langs: ['kotlin'], marker: ['build.gradle.kts', 'build.gradle', 'pom.xml'] },
    { id: 'lua', label: 'Lua', langs: ['lua'] },
    { id: 'zig', label: 'Zig', langs: ['zig'] },
    { id: 'terraform', label: 'Terraform', langs: ['hcl'], lspIds: { hcl: 'terraform' } },
    { id: 'elixir', label: 'Elixir', langs: ['elixir'], marker: ['mix.exs'] },
    { id: 'clojure', label: 'Clojure', langs: ['clojure'], marker: ['deps.edn', 'project.clj'] },
    { id: 'haskell', label: 'Haskell', langs: ['haskell'], marker: ['stack.yaml', 'cabal.project'] },
    { id: 'ocaml', label: 'OCaml', langs: ['ocaml'], marker: ['dune-project'] },
    { id: 'julia', label: 'Julia', langs: ['julia'] },
    { id: 'r', label: 'R', langs: ['r'] },
    { id: 'scala', label: 'Scala', langs: ['scala'], marker: ['build.sbt', 'build.sc'] },
    { id: 'perl', label: 'Perl', langs: ['perl'] },
    { id: 'powershell', label: 'PowerShell', langs: ['powershell'] },
    { id: 'bash', label: 'Shell', langs: ['shell'], lspIds: { shell: 'shellscript' } },
    { id: 'yaml', label: 'YAML', langs: ['yaml'] },
    { id: 'dockerfile', label: 'Dockerfile', langs: ['dockerfile'] },
    { id: 'markdown', label: 'Markdown', langs: ['markdown'] },
  ];
  const auto = () => localStorage.getItem('ex.ls.auto') !== '0';
  const monacoReady = new Promise((r) => require(['vs/editor/editor.main'], () => r(window.monaco)));
  const runtimes = new Map(); // id -> runtime
  const fileUri = (p) => 'file://' + encodeURI(p).replace(/[?#]/g, encodeURIComponent);
  const dirOf = (p) => p.replace(/\/[^/]*$/, '') || '/';
  const LANG_ID = { tsx: 'typescriptreact', jsx: 'javascriptreact', mjs: 'javascript', cjs: 'javascript', mts: 'typescript', cts: 'typescript' };
  const lspLang = (model, def) => { const ext = (model.uri.path.split('.').pop() || '').toLowerCase(); const id = model.getLanguageId(); return LANG_ID[ext] || (def && def.lspIds && def.lspIds[id]) || id; };
  const defFor = (model) => DEFS.find((d) => d.langs.includes(model.getLanguageId()));

  // LSP CompletionItemKind -> Monaco
  const KIND = { 1: 18, 2: 0, 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 7, 9: 8, 10: 9, 11: 12, 12: 13, 13: 15, 14: 17, 15: 27, 16: 19, 17: 20, 18: 21, 19: 23, 20: 16, 21: 14, 22: 6, 23: 10, 24: 11, 25: 24 };
  const toMd = (c) => {
    if (!c) return null;
    if (typeof c === 'string') return { value: c };
    if (Array.isArray(c)) { const v = c.map((x) => (typeof x === 'string' ? x : x.language ? '```' + x.language + '\n' + x.value + '\n```' : x.value || '')).filter(Boolean).join('\n\n'); return v ? { value: v } : null; }
    if (c.language) return { value: '```' + c.language + '\n' + c.value + '\n```' };
    return c.value ? { value: c.value } : null;
  };

  function runtime(def) {
    if (runtimes.has(def.id)) return runtimes.get(def.id);
    const rt = { def, state: 'idle', docs: new Map(), pending: {}, nextId: 0, ws: null, caps: null, disposables: [], sid: 'ls-' + def.id, error: '', restoreTs: null, tries: 0 };
    runtimes.set(def.id, rt); return rt;
  }
  const send = (rt, o) => EX.invoke('lsp_send', { id: rt.sid, message: JSON.stringify(o) }, { quiet: true }).catch(() => {});
  const notify = (rt, method, params) => send(rt, { jsonrpc: '2.0', method, params });
  const rpc = (rt, method, params, ms = 12000) => new Promise((res, rej) => {
    const id = ++rt.nextId; rt.pending[id] = [res, rej];
    send(rt, { jsonrpc: '2.0', id, method, params });
    setTimeout(() => { if (rt.pending[id]) { delete rt.pending[id]; rej(new Error('timeout ' + method)); } }, ms);
  });

  async function pythonPath(rt) {
    try { for (const d of ['.venv', 'venv', 'env']) { const p = rt.ws + '/' + d + '/bin/python'; await EX.invoke('fs_read_file', { path: p }, { quiet: true }).catch(() => { throw 0; }); return p; } } catch (_) {}
    return null;
  }

  function onMessage(rt, m) {
    if (m.id !== undefined && m.method) {
      let result = null;
      if (m.method === 'workspace/configuration') result = (m.params.items || []).map((i) => (rt.def.id === 'pyright' && i.section === 'python' ? { pythonPath: rt.py || undefined, analysis: { autoSearchPaths: true, useLibraryCodeForTypes: true, diagnosticMode: 'openFilesOnly' } } : rt.def.id === 'pyright' && i.section === 'python.analysis' ? { autoSearchPaths: true, useLibraryCodeForTypes: true, diagnosticMode: 'openFilesOnly' } : null));
      else if (m.method === 'workspace/workspaceFolders') result = [{ uri: fileUri(rt.ws), name: 'workspace' }];
      else if (m.method === 'workspace/applyEdit') result = { applied: false };
      send(rt, { jsonrpc: '2.0', id: m.id, result });
    } else if (m.id !== undefined && rt.pending[m.id]) {
      const [res, rej] = rt.pending[m.id]; delete rt.pending[m.id]; m.error ? rej(new Error(m.error.message)) : res(m.result);
    }
  }

  let listening = false;
  async function listen() {
    if (listening) return; listening = true;
    const ev = window.__TAURI__.event;
    await ev.listen('lsp-message', (e) => { const rt = [...runtimes.values()].find((r) => r.sid === e.payload.id); if (rt) { try { onMessage(rt, JSON.parse(e.payload.data)); } catch (_) {} } });
    await ev.listen('lsp-exit', (e) => { const rt = [...runtimes.values()].find((r) => r.sid === e.payload); if (rt && rt.state !== 'stopping') teardown(rt); });
  }

  function teardown(rt) {
    rt.disposables.forEach((d) => { try { d.dispose(); } catch (_) {} }); rt.disposables = [];
    Object.values(rt.pending).forEach(([, rej]) => rej(new Error('server stopped'))); rt.pending = {};
    if (rt.restoreTs) { try { rt.restoreTs(); } catch (_) {} rt.restoreTs = null; }
    rt.docs.clear(); rt.caps = null; rt.state = 'idle';
  }
  async function stop(rt) { if (rt.state === 'idle') return; rt.state = 'stopping'; try { await EX.invoke('lsp_stop', { id: rt.sid }, { quiet: true }); } catch (_) {} teardown(rt); }

  /* ---- documents ---- */
  function open(rt, model) {
    if (rt.state !== 'ready' || model.uri.scheme !== 'file' || rt.docs.has(model.uri.toString()) || !rt.def.langs.includes(model.getLanguageId())) return;
    const uri = fileUri(model.uri.fsPath), entry = { uri, version: 1, model };
    rt.docs.set(model.uri.toString(), entry);
    notify(rt, 'textDocument/didOpen', { textDocument: { uri, languageId: lspLang(model, rt.def), version: 1, text: model.getValue() } });
    model.onDidChangeContent(() => { entry.version++; notify(rt, 'textDocument/didChange', { textDocument: { uri, version: entry.version }, contentChanges: [{ text: model.getValue() }] }); });
    model.onWillDispose(() => { rt.docs.delete(model.uri.toString()); notify(rt, 'textDocument/didClose', { textDocument: { uri } }); });
  }

  /* ---- providers ---- */
  function register(rt, monaco) {
    const pos = (p) => ({ line: p.lineNumber - 1, character: p.column - 1 });
    const rng = (r) => new monaco.Range(r.start.line + 1, r.start.character + 1, r.end.line + 1, r.end.character + 1);
    const edit = (t) => ({ range: rng(t.range), text: t.newText });
    const entry = (model) => rt.docs.get(model.uri.toString());
    const c = rt.caps || {};
    const trig = (c.completionProvider && c.completionProvider.triggerCharacters) || [];
    const sig = (c.signatureHelpProvider && c.signatureHelpProvider.triggerCharacters) || ['(', ','];
    const retrig = (c.signatureHelpProvider && c.signatureHelpProvider.retriggerCharacters) || [];

    const conv = (it, model, p) => {
      const word = model.getWordUntilPosition(p);
      let range = new monaco.Range(p.lineNumber, word.startColumn, p.lineNumber, p.column);
      const te = it.textEdit;
      if (te) { if (te.range) range = rng(te.range); else if (te.replace) range = { insert: rng(te.insert), replace: rng(te.replace) }; }
      const ld = it.labelDetails || {};
      return {
        label: ld.detail || ld.description ? { label: it.label, detail: ld.detail, description: ld.description } : it.label,
        kind: KIND[it.kind] !== undefined ? KIND[it.kind] : 18, range,
        insertText: (te && te.newText) || it.insertText || it.label,
        insertTextRules: it.insertTextFormat === 2 ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : undefined,
        detail: it.detail, documentation: toMd(it.documentation), sortText: it.sortText, filterText: it.filterText, preselect: it.preselect,
        commitCharacters: it.commitCharacters, tags: it.tags && it.tags.includes(1) ? [1] : undefined,
        additionalTextEdits: it.additionalTextEdits ? it.additionalTextEdits.map(edit) : undefined, _ls: it,
      };
    };

    for (const lang of rt.def.langs) {
      rt.disposables.push(monaco.languages.registerCompletionItemProvider(lang, {
        triggerCharacters: trig,
        async provideCompletionItems(model, p, ctx) {
          const e = entry(model); if (!e || rt.state !== 'ready') return null;
          let r; try { r = await rpc(rt, 'textDocument/completion', { textDocument: { uri: e.uri }, position: pos(p), context: ctx.triggerKind === 1 ? { triggerKind: 2, triggerCharacter: ctx.triggerCharacter } : { triggerKind: 1 } }); } catch (_) { return null; }
          const items = Array.isArray(r) ? r : (r && r.items) || [];
          return { incomplete: !!(r && r.isIncomplete), suggestions: items.map((it) => conv(it, model, p)) };
        },
        async resolveCompletionItem(item) {
          if (!item._ls || rt.state !== 'ready' || !(c.completionProvider && c.completionProvider.resolveProvider)) return item;
          try {
            const r = await rpc(rt, 'completionItem/resolve', item._ls, 8000);
            if (r) { if (r.documentation) item.documentation = toMd(r.documentation); if (r.detail) item.detail = r.detail; if (r.additionalTextEdits) item.additionalTextEdits = r.additionalTextEdits.map(edit); }
          } catch (_) {}
          return item;
        },
      }));
      rt.disposables.push(monaco.languages.registerHoverProvider(lang, {
        async provideHover(model, p) {
          const e = entry(model); if (!e || rt.state !== 'ready') return null;
          let r; try { r = await rpc(rt, 'textDocument/hover', { textDocument: { uri: e.uri }, position: pos(p) }, 8000); } catch (_) { return null; }
          const md = r && toMd(r.contents); if (!md) return null;
          return { range: r.range ? rng(r.range) : undefined, contents: [md] };
        },
      }));
      rt.disposables.push(monaco.languages.registerSignatureHelpProvider(lang, {
        signatureHelpTriggerCharacters: sig, signatureHelpRetriggerCharacters: retrig,
        async provideSignatureHelp(model, p, _t, ctx) {
          const e = entry(model); if (!e || rt.state !== 'ready') return null;
          let r; try { r = await rpc(rt, 'textDocument/signatureHelp', { textDocument: { uri: e.uri }, position: pos(p), context: { triggerKind: ctx.triggerKind, triggerCharacter: ctx.triggerCharacter, isRetrigger: ctx.isRetrigger } }, 6000); } catch (_) { return null; }
          if (!r || !r.signatures || !r.signatures.length) return null;
          return { value: { activeSignature: r.activeSignature || 0, activeParameter: r.activeParameter || 0, signatures: r.signatures.map((s) => ({ label: s.label, documentation: toMd(s.documentation), activeParameter: s.activeParameter, parameters: (s.parameters || []).map((x) => ({ label: x.label, documentation: toMd(x.documentation) })) })) }, dispose() {} };
        },
      }));
      rt.disposables.push(monaco.languages.registerDefinitionProvider(lang, {
        async provideDefinition(model, p) {
          const e = entry(model); if (!e || rt.state !== 'ready') return null;
          let r; try { r = await rpc(rt, 'textDocument/definition', { textDocument: { uri: e.uri }, position: pos(p) }, 8000); } catch (_) { return null; }
          const list = (Array.isArray(r) ? r : r ? [r] : []).map((l) => ({ uri: monaco.Uri.parse(l.targetUri || l.uri), range: rng(l.targetSelectionRange || l.targetRange || l.range) }));
          return list.length ? list : null;
        },
      }));
    }
    // the editor's built-in TypeScript service keeps doing diagnostics and code fixes, but stops answering what the server answers
    if (rt.def.id === 'typescript') {
      const ts = monaco.languages.typescript, prev = [];
      for (const d of [ts.typescriptDefaults, ts.javascriptDefaults]) {
        try { const cur = Object.assign({}, d.modeConfiguration); prev.push([d, cur]); d.setModeConfiguration(Object.assign({}, cur, { completionItems: false, hovers: false, signatureHelp: false, definitions: false })); } catch (_) {}
      }
      rt.restoreTs = () => prev.forEach(([d, cur]) => d.setModeConfiguration(cur));
    }
  }

  /* ---- lifecycle ---- */
  async function start(rt, model) {
    const monaco = await monacoReady;
    await listen();
    rt.rootAtStart = EX.root;
    rt.ws = EX.root || (model.uri.scheme === 'file' ? dirOf(model.uri.fsPath) : null);
    // some servers need the folder of the project file (Cargo.toml, go.mod), which can sit below the opened folder
    if (rt.def.marker && model.uri.scheme === 'file') {
      let d = dirOf(model.uri.fsPath);
      search: for (let i = 0; i < 12 && d && d !== '/'; i++) {
        for (const mk of rt.def.marker) {
          const ok = await EX.invoke('fs_read_file', { path: d + '/' + mk }, { quiet: true }).then(() => true, () => false);
          if (ok) { rt.ws = d; break search; }
        }
        if (EX.root && d === EX.root) break;
        d = dirOf(d);
      }
    }
    rt.state = 'starting';
    try {
      await EX.invoke('lsp_start', { id: rt.sid, server: rt.def.id, cwd: rt.ws }, { quiet: true });
      if (rt.def.id === 'pyright') rt.py = await pythonPath(rt);
      const root = fileUri(rt.ws);
      const res = await rpc(rt, 'initialize', {
        processId: null, clientInfo: { name: 'Excalibur' }, rootUri: root, rootPath: rt.ws, workspaceFolders: [{ uri: root, name: 'workspace' }],
        initializationOptions: rt.def.init ? rt.def.init() : {},
        capabilities: {
          workspace: { configuration: true, workspaceFolders: true, applyEdit: false },
          textDocument: {
            synchronization: { didSave: false },
            completion: { completionItem: { snippetSupport: true, documentationFormat: ['markdown', 'plaintext'], resolveSupport: { properties: ['documentation', 'detail', 'additionalTextEdits'] }, labelDetailsSupport: true, deprecatedSupport: true, tagSupport: { valueSet: [1] }, insertReplaceSupport: true }, contextSupport: true },
            hover: { contentFormat: ['markdown', 'plaintext'] },
            signatureHelp: { contextSupport: true, signatureInformation: { documentationFormat: ['markdown', 'plaintext'], parameterInformation: { labelOffsetSupport: false }, activeParameterSupport: true } },
            definition: { linkSupport: true },
          },
        },
      }, rt.def.initTimeout || 60000);
      rt.caps = res.capabilities || {};
      notify(rt, 'initialized', {});
      rt.state = 'ready'; rt.error = '';
      register(rt, monaco);
      monaco.editor.getModels().forEach((m) => open(rt, m));
    } catch (e) { rt.error = EX.errText ? EX.errText(e) : String(e); await stop(rt); rt.state = 'failed'; }
  }

  async function ensure(model) {
    const def = defFor(model); if (!def || model.uri.scheme !== 'file') return;
    const rt = runtime(def);
    if (rt.state === 'ready') { open(rt, model); return; }
    if (rt.state !== 'idle' || rt.busy) return;
    rt.busy = true;
    try {
      let st; try { st = await EX.invoke('ls_status', { id: def.id }, { quiet: true }); } catch (_) { rt.state = 'unavailable'; return; }
      if (!st.installed) {
        if (st.can_install && st.confirm && auto() && !rt.declined) {
          const choice = EX.modal ? await EX.modal({ title: 'Set up ' + def.label + ' IntelliSense?', text: st.label + ' is not installed. Excalibur can install it for you with: ' + st.how + '. This uses your package manager and changes your system.', buttons: [{ label: 'Not now', value: 'no' }, { label: 'Install', kind: 'primary', value: 'yes' }] }) : 'no';
          if (choice !== 'yes') { rt.declined = true; rt.state = 'unavailable'; return; }
        } else if (st.can_install && st.confirm && rt.declined) { rt.state = 'unavailable'; return; }
        if (!st.can_install || !auto()) {
          rt.state = 'unavailable';
          if (st.missing_tool && !rt.hinted) { rt.hinted = true; EX.toast && EX.toast((st.needs === 'node' ? 'Install Node.js' : 'Install ' + st.needs) + ' to get full ' + def.label + ' IntelliSense from your installed libraries'); }
          return;
        }
        const done = EX.busy ? EX.busy('Setting up ' + st.label + ' IntelliSense…') : () => {};
        try { await EX.invoke('ls_install', { id: def.id }, { quiet: true }); }
        catch (e) { rt.state = 'unavailable'; rt.error = EX.errText ? EX.errText(e) : String(e); EX.toast && EX.toast('Could not set up ' + st.label + ': ' + rt.error.slice(0, 120)); return; }
        finally { done(); }
      }
      await start(rt, model);
    } finally { rt.busy = false; }
  }

  monacoReady.then((monaco) => {
    const watch = (model) => { ensure(model); model.onDidChangeLanguage(() => ensure(model)); };
    monaco.editor.getModels().forEach(watch);
    monaco.editor.onDidCreateModel(watch);
    // another folder opened: move the servers to it
    setInterval(async () => {
      for (const rt of runtimes.values()) {
        if (rt.state === 'ready' && EX.root && rt.rootAtStart !== EX.root) { await stop(rt); monaco.editor.getModels().forEach((m) => ensure(m)); }
      }
    }, 1500);
    // go-to-definition into another file opens it as a tab
    try {
      monaco.editor.registerEditorOpener({
        openCodeEditor(source, resource, sel) {
          if (resource.scheme !== 'file' || !EX.tabs || !EX.tabs.openFile) return false;
          Promise.resolve(EX.tabs.openFile(resource.fsPath)).then(() => { const ed = EX.editor; if (ed && sel) { ed.setSelection(sel.startLineNumber ? sel : { startLineNumber: sel.lineNumber, startColumn: sel.column, endLineNumber: sel.lineNumber, endColumn: sel.column }); ed.revealLineInCenter(sel.startLineNumber || sel.lineNumber); } });
          return true;
        },
      });
    } catch (_) {}
  });

  EX.ls = {
    isReady: (id) => { const r = runtimes.get(id); return !!r && r.state === 'ready'; },
    status: () => [...runtimes.values()].map((r) => ({ id: r.def.id, state: r.state, error: r.error, root: r.ws, docs: r.docs.size })),
    rpc: (id, m, p) => rpc(runtimes.get(id), m, p),
    restart: async (id) => { const r = runtimes.get(id); if (r) { await stop(r); r.state = 'idle'; r.tries = 0; (await monacoReady).editor.getModels().forEach((m) => ensure(m)); } },
  };
})();
