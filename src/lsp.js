// Editor features VS Code offers for every language, driven by the Rust analyser (ai_outline):
// outline / go to symbol, go to definition, find references, rename, signature help, hover on your own functions,
// call completions with parameter placeholders, and a format-document fallback.
(function () {
  const EX = window.EX;
  require(['vs/editor/editor.main'], function () {
    const monaco = window.monaco;
    const SKIP = new Set(['plaintext', 'javascript', 'typescript', 'json', 'css', 'scss', 'less', 'html']);
    const langs = monaco.languages.getLanguages().map((l) => l.id).filter((id) => !SKIP.has(id));
    const K = monaco.languages.SymbolKind;
    const CK = monaco.languages.CompletionItemKind;

    // one analysis per (model, version)
    const cache = new WeakMap();
    async function outline(model) {
      const v = model.getVersionId();
      const c = cache.get(model);
      if (c && c.v === v) return c.p;
      const p = EX.invoke('ai_outline', { lang: model.getLanguageId(), code: model.getValue() }, { quiet: true }).catch(() => ({ functions: [], classes: [] }));
      cache.set(model, { v, p });
      return p;
    }
    const wordRe = (w) => new RegExp('(?<![\\w$])' + w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w$])', 'g');
    const kindOf = (n) => (/^(struct|enum|trait|interface|class|impl|object|record|protocol|module|type)\s/.test(n) ? (/^(class|struct|record|object)/.test(n) ? K.Class : /^(interface|trait|protocol)/.test(n) ? K.Interface : /^enum/.test(n) ? K.Enum : K.Module) : K.Function);

    function lineRange(model, line) {
      const max = model.getLineMaxColumn(line);
      return new monaco.Range(line, 1, line, max);
    }
    const nameRange = (model, line, name) => {
      const text = model.getLineContent(line);
      const i = text.search(wordRe(name).source ? new RegExp('(?<![\\w$])' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\w$])') : /x/);
      return i >= 0 ? new monaco.Range(line, i + 1, line, i + 1 + name.length) : lineRange(model, line);
    };

    /* ---- hover on the language's own words (keywords, built-ins, methods) ---- */
    const HOVER_SKIP = new Set(['plaintext', 'html', 'css', 'scss', 'less', 'json', 'markdown', 'yaml', 'xml']);
    monaco.languages.getLanguages().map((l) => l.id).filter((id) => !HOVER_SKIP.has(id)).forEach((lang) => EX.safe(() => {
      monaco.languages.registerHoverProvider(lang, {
        provideHover(model, pos) {
          const w = model.getWordAtPosition(pos);
          if (!w || !EX.hoverDocs || EX.settings.get('hoverDocs') === false) return null;
          // not inside a string or a comment
          let tokType = '';
          try {
            const toks = monaco.editor.tokenize(model.getLineContent(pos.lineNumber), model.getLanguageId())[0] || [];
            let t = null;
            for (const k of toks) { if (k.offset <= pos.column - 1) t = k; else break; }
            if (t && /string|comment/.test(t.type) && !/placeholder/.test(t.type)) return null;
            tokType = (t && t.type) || '';
          } catch (_) {}
          const line = model.getLineContent(pos.lineNumber);
          const isMethod = line[w.startColumn - 2] === '.';
          const key = lang === 'sql' || lang === 'mysql' || lang === 'pgsql' ? w.word.toLowerCase() : w.word;
          const d = EX.hoverDocs(lang, key, isMethod) || (isMethod ? null : EX.hoverDocs(lang, key, true));
          const generic = !d && !isMethod && /keyword|type|constant|predefined/.test(tokType) ? EX.hoverConcept(lang, w.word) : null;
          const dd = d || generic;
          if (!dd) return null;
          const docs = EX.DOCS && (EX.DOCS[lang] || EX.DOCS[{ c: 'cpp', mysql: 'sql', pgsql: 'sql' }[lang]]);
          const link = docs ? `\n\n[${docs.source} ↗](command:excalibur.docs?${encodeURIComponent(JSON.stringify([docs.links[0][1]]))} "Open the official documentation")` : '';
          return { range: new monaco.Range(pos.lineNumber, w.startColumn, pos.lineNumber, w.endColumn), contents: [
            { value: '```' + lang + '\n' + dd.sig + '\n```' },
            { isTrusted: true, value: (generic ? '*Keyword in ' + ((EX.langLabel && EX.langLabel(lang)) || lang) + '.* ' : '') + dd.text + (dd.tip ? '\n\n**Watch out:** ' + dd.tip : '') + (dd.ex ? '\n\n**Example**\n```' + lang + '\n' + dd.ex + '\n```' : '') + link },
          ] };
        },
      });
    }, null, 'hover ' + lang));
    /* ---- hover for installed framework packs: every completion a pack adds also explains itself ---- */
    const plainSnippet = (t) => t.replace(/\$\{\d+:([^}]*)\}/g, '$1').replace(/\$\{\d+\}|\$\d+/g, '').replace(/\\\$/g, '$').split('\n').slice(0, 12).join('\n').replace(/\t/g, '  ');
    let fwIndex = null, fwKey = '';
    function frameworkEntries(lang) {
      if (!EX.store) return new Map();
      const packs = EX.store.packs.filter((p) => EX.store.isOn(p.id) && p.langs.includes(lang));
      const key = lang + packs.map((p) => p.id).join(',');
      if (fwIndex && fwKey === key) return fwIndex;
      const m = new Map();
      packs.forEach((p) => p.c.forEach(([label, text, doc]) => {
        const seg = label.replace(/[@<>!*()]/g, '').split(/[.\s:]+/).filter(Boolean);
        const name = seg[seg.length - 1];
        if (name && /^[\w$-]+$/.test(name) && !m.has(name)) m.set(name, { pack: p, label, text, doc });
      }));
      fwIndex = m; fwKey = key;
      return m;
    }
    monaco.languages.getLanguages().map((l) => l.id).forEach((lang) => EX.safe(() => {
      monaco.languages.registerHoverProvider(lang, {
        provideHover(model, pos) {
          const w = model.getWordAtPosition(pos);
          if (!w) return null;
          const e = frameworkEntries(model.getLanguageId()).get(w.word.replace(/^[@:$]/, ''));
          if (!e) return null;
          const docs = EX.DOCS && EX.DOCS[e.pack.id];
          const link = docs ? `\n\n[${e.pack.name} docs · ${docs.source} ↗](command:excalibur.docs?${encodeURIComponent(JSON.stringify([docs.links[0][1]]))} "Open the official documentation")` : '';
          return { range: new monaco.Range(pos.lineNumber, w.startColumn, pos.lineNumber, w.endColumn), contents: [{ value: '**' + e.pack.name + '** · `' + e.label + '`' }, { isTrusted: true, value: (e.doc ? e.doc + '\n\n' : '') + '**Typical use**\n```' + model.getLanguageId() + '\n' + plainSnippet(e.text) + '\n```' + link }] };
        },
      });
    }, null, 'framework hover ' + lang));

    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a');
      const href = a && (a.getAttribute('data-href') || a.getAttribute('href') || '');
      if (!href || !href.startsWith('command:excalibur.docs')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      try { EX.invoke('open_url', { url: JSON.parse(decodeURIComponent(href.split('?')[1]))[0] }, { quiet: true }); } catch (_) {}
    }, true);

    langs.forEach((lang) => {
      EX.safe(() => {
        monaco.languages.registerDocumentSymbolProvider(lang, {
          displayName: 'Excalibur',
          async provideDocumentSymbols(model) {
            const o = await outline(model);
            const last = model.getLineCount();
            const out = [];
            o.classes.forEach(([n, line]) => {
              const name = n.replace(/^\w+\s+/, '');
              out.push({ name, detail: n.split(' ')[0], kind: kindOf(n), tags: [], range: lineRange(model, line), selectionRange: nameRange(model, line, name) });
            });
            o.functions.forEach((f) => {
              const end = Math.min(last, f.line + Math.max(0, f.len - 1));
              out.push({ name: f.name, detail: '(' + f.params + ')', kind: K.Function, tags: [], range: new monaco.Range(f.line, 1, end, model.getLineMaxColumn(end)), selectionRange: nameRange(model, f.line, f.name) });
            });
            return out.sort((a, b) => a.range.startLineNumber - b.range.startLineNumber);
          },
        });

        monaco.languages.registerDefinitionProvider(lang, {
          async provideDefinition(model, pos) {
            const w = model.getWordAtPosition(pos);
            if (!w) return null;
            const o = await outline(model);
            const f = o.functions.find((x) => x.name === w.word);
            if (f) return { uri: model.uri, range: nameRange(model, f.line, f.name) };
            const c = o.classes.find(([n]) => n.replace(/^\w+\s+/, '') === w.word);
            if (c) return { uri: model.uri, range: nameRange(model, c[1], w.word) };
            // first assignment of a variable
            const m = model.findMatches('(?<![\\w$.])' + w.word + '(?![\\w$])\\s*(?::[^=\\n]+)?=(?!=)', false, true, true, null, false, 1)[0];
            return m ? { uri: model.uri, range: new monaco.Range(m.range.startLineNumber, m.range.startColumn, m.range.startLineNumber, m.range.startColumn + w.word.length) } : null;
          },
        });

        monaco.languages.registerReferenceProvider(lang, {
          provideReferences(model, pos) {
            const w = model.getWordAtPosition(pos);
            if (!w) return [];
            return model.findMatches('(?<![\\w$])' + w.word.replace(/[$]/g, '\\$') + '(?![\\w$])', true, true, true, null, false).map((m) => ({ uri: model.uri, range: m.range }));
          },
        });

        monaco.languages.registerRenameProvider(lang, {
          resolveRenameLocation(model, pos) {
            const w = model.getWordAtPosition(pos);
            if (!w) return { range: new monaco.Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column), text: '', rejectReason: 'Put the cursor on a name first' };
            return { range: new monaco.Range(pos.lineNumber, w.startColumn, pos.lineNumber, w.endColumn), text: w.word };
          },
          provideRenameEdits(model, pos, newName) {
            const w = model.getWordAtPosition(pos);
            if (!w) return { edits: [] };
            if (!/^[A-Za-z_$][\w$]*$/.test(newName)) return { edits: [], rejectReason: 'That is not a valid name' };
            const ms = model.findMatches('(?<![\\w$])' + w.word.replace(/[$]/g, '\\$') + '(?![\\w$])', true, true, true, null, false);
            return { edits: ms.map((m) => ({ resource: model.uri, textEdit: { range: m.range, text: newName }, versionId: undefined })) };
          },
        });

        monaco.languages.registerSignatureHelpProvider(lang, {
          signatureHelpTriggerCharacters: ['(', ','],
          async provideSignatureHelp(model, pos) {
            const before = model.getValueInRange(new monaco.Range(Math.max(1, pos.lineNumber - 8), 1, pos.lineNumber, pos.column));
            // walk back to the unmatched "(" and count top-level commas
            let depth = 0, commas = 0, i = before.length - 1;
            for (; i >= 0; i--) {
              const ch = before[i];
              if (')]}'.includes(ch)) depth++;
              else if ('([{'.includes(ch)) { if (depth === 0) break; depth--; }
              else if (ch === ',' && depth === 0) commas++;
            }
            if (i < 0 || before[i] !== '(') return null;
            const name = /([A-Za-z_$][\w$]*)\s*$/.exec(before.slice(0, i));
            if (!name) return null;
            const o = await outline(model);
            const f = o.functions.find((x) => x.name === name[1]);
            if (!f) return null;
            const params = splitParams(f.params);
            const label = f.name + '(' + params.join(', ') + ')';
            let off = f.name.length + 1;
            const parameters = params.map((p) => { const l = [off, off + p.length]; off += p.length + 2; return { label: l }; });
            return { value: { signatures: [{ label, parameters, documentation: 'Defined on line ' + f.line }], activeSignature: 0, activeParameter: Math.min(commas, Math.max(0, params.length - 1)) }, dispose() {} };
          },
        });

        monaco.languages.registerHoverProvider(lang, {
          async provideHover(model, pos) {
            const w = model.getWordAtPosition(pos);
            if (!w) return null;
            const o = await outline(model);
            const f = o.functions.find((x) => x.name === w.word);
            if (!f || f.line === pos.lineNumber) return null;
            return { range: new monaco.Range(pos.lineNumber, w.startColumn, pos.lineNumber, w.endColumn), contents: [{ value: '```' + model.getLanguageId() + '\n' + model.getLineContent(f.line).trim() + '\n```' }, { value: 'Defined on line ' + f.line + ' · ' + f.len + (f.len === 1 ? ' line' : ' lines') }] };
          },
        });

        // functions from this file, inserted with parameter placeholders
        monaco.languages.registerCompletionItemProvider(lang, {
          async provideCompletionItems(model, pos) {
            const w = model.getWordUntilPosition(pos);
            const o = await outline(model);
            const range = new monaco.Range(pos.lineNumber, w.startColumn, pos.lineNumber, w.endColumn);
            const suggestions = o.functions.filter((f) => f.line !== pos.lineNumber).map((f) => {
              const ps = splitParams(f.params);
              const snip = f.name + '(' + ps.map((p, i) => '${' + (i + 1) + ':' + paramName(p) + '}').join(', ') + ')';
              return { label: { label: f.name, detail: '(' + f.params + ')', description: 'line ' + f.line }, kind: CK.Function, insertText: snip, insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, range, sortText: '1' + f.name, detail: 'function in this file' };
            });
            o.classes.forEach(([n, line]) => { const name = n.replace(/^\w+\s+/, ''); suggestions.push({ label: { label: name, description: n.split(' ')[0] }, kind: CK.Class, insertText: name, range, sortText: '1' + name, detail: 'defined on line ' + line }); });
            return { suggestions };
          },
        });

        // format document: trailing spaces, final newline, tabs -> spaces where the file does not use tabs
        monaco.languages.registerDocumentFormattingEditProvider(lang, {
          displayName: 'Excalibur: tidy whitespace',
          provideDocumentFormattingEdits(model, options) {
            const text = model.getValue();
            const eol = model.getEOL();
            let out = text.split(/\r?\n/).map((l) => l.replace(/[ \t]+$/, ''));
            if (options.insertSpaces) { const sp = ' '.repeat(options.tabSize || 4); out = out.map((l) => l.replace(/^\t+/, (t) => sp.repeat(t.length))); }
            let res = out.join(eol).replace(/(\r?\n)+$/, '') + eol;
            return res === text ? [] : [{ range: model.getFullModelRange(), text: res }];
          },
        });
      }, null, 'language features ' + lang);
    });

    function splitParams(p) {
      const out = []; let depth = 0, cur = '';
      for (const ch of p || '') {
        if ('([{<'.includes(ch)) depth++;
        if (')]}>'.includes(ch)) depth--;
        if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
      }
      if (cur.trim()) out.push(cur.trim());
      return out;
    }
    const paramName = (p) => (/([A-Za-z_$][\w$]*)/.exec(p.replace(/^(?:final|const|mut|ref|out|in|var|val)\s+/, '')) || [0, p])[1].replace(/[$]/g, '\\$');
  });
})();
