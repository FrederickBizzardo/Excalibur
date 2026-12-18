// Code intelligence on top of the editor: parameter highlighting, readable error messages shown on the line,
// and suggested fixes (hover preview + "Apply fix" button + the lightbulb / ⌘. menu).
(function () {
  const EX = (window.EX = window.EX || {});

  require(['vs/editor/editor.main'], function () {
    const monaco = window.monaco;
    const editor = EX.editor;
    if (!editor) return;
    const Range = monaco.Range;
    const SEV = monaco.MarkerSeverity;

    /* ================================================================ parameters */
    const PARAM_LANGS = new Set(['python', 'javascript', 'typescript', 'java', 'cpp', 'rust', 'csharp', 'dart', 'kotlin', 'go', 'php']);
    const NOT_FUNCTIONS = new Set('if for while switch catch return else do try finally with synchronized sizeof typeof new delete throw await yield in of and or not is lambda def class function elif except assert match case'.split(' '));
    const isWord = (c) => !!c && /[A-Za-z0-9_$]/.test(c);

    // 1 for characters that are code, 0 for strings and comments
    function codeMask(text, lang) {
      const n = text.length;
      const mask = new Uint8Array(n).fill(1);
      const hash = lang === 'python';
      let i = 0;
      const blank = (a, b) => { for (let k = a; k < b && k < n; k++) mask[k] = 0; };
      while (i < n) {
        const c = text[i], d = text[i + 1];
        if (hash && c === '#') { let j = text.indexOf('\n', i); if (j < 0) j = n; blank(i, j); i = j; continue; }
        if (!hash && c === '/' && d === '/') { let j = text.indexOf('\n', i); if (j < 0) j = n; blank(i, j); i = j; continue; }
        if (!hash && c === '/' && d === '*') { let j = text.indexOf('*/', i + 2); j = j < 0 ? n : j + 2; blank(i, j); i = j; continue; }
        if (c === '"' || c === "'" || (c === '`' && lang !== 'python' && lang !== 'java' && lang !== 'cpp' && lang !== 'rust')) {
          if (lang === 'rust' && c === "'") { // 'a lifetime vs 'x' char
            if (!(text[i + 2] === "'" || (text[i + 1] === '\\' && text[i + 3] === "'"))) { i++; continue; }
          }
          if (hash && text.startsWith(c.repeat(3), i)) {
            let j = text.indexOf(c.repeat(3), i + 3); j = j < 0 ? n : j + 3; blank(i, j); i = j; continue;
          }
          let j = i + 1;
          while (j < n && text[j] !== c && text[j] !== '\n') { if (text[j] === '\\') j++; j++; }
          j = Math.min(n, j + 1);
          blank(i, j); i = j; continue;
        }
        i++;
      }
      return mask;
    }

    // index of the bracket closing the one at `open` (code characters only), or -1
    function matchClose(text, mask, open) {
      const pairs = { '(': ')', '[': ']', '{': '}' };
      let depth = 0;
      for (let i = open; i < text.length; i++) {
        if (!mask[i]) continue;
        const c = text[i];
        if (c === '(' || c === '[' || c === '{') depth++;
        else if (c === ')' || c === ']' || c === '}') { depth--; if (depth === 0) return pairs[text[open]] === c ? i : -1; }
      }
      return -1;
    }

    function splitTop(str) {
      const out = [];
      let depth = 0, cur = '';
      for (const ch of str) {
        if ('([{<'.includes(ch)) depth++;
        else if (')]}>'.includes(ch)) depth = Math.max(0, depth - 1);
        if (ch === ',' && depth === 0) { out.push(cur); cur = ''; } else cur += ch;
      }
      if (cur.trim()) out.push(cur);
      return out;
    }

    function paramNames(list, lang) {
      const names = [];
      for (let part of splitTop(list)) {
        part = part.replace(/\/\*.*?\*\//g, '').trim();
        if (!part) continue;
        let m;
        if (lang === 'python') {
          m = /^\*{0,2}([A-Za-z_]\w*)/.exec(part);
          if (m && m[1] !== 'self' && m[1] !== 'cls') names.push(m[1]);
        } else if (lang === 'javascript' || lang === 'typescript') {
          m = /^(?:(?:public|private|protected|readonly)\s+)*(?:\.\.\.)?([A-Za-z_$][\w$]*)/.exec(part);
          if (m && m[1] !== 'this') names.push(m[1]);
        } else if (lang === 'rust' || lang === 'kotlin') {
          m = /^(?:(?:mut|vararg|val|var)\s+)?([A-Za-z_]\w*)\s*:/.exec(part);
          if (m) names.push(m[1]);
        } else if (lang === 'go') {
          m = /^(?:\.\.\.)?([A-Za-z_]\w*)\s+\S/.exec(part) || /^([A-Za-z_]\w*)$/.exec(part);
          if (m && !/^(?:string|int|bool|byte|rune|error|any|float64|float32|int64|int32|uint)$/.test(m[1])) names.push(m[1]);
        } else if (lang === 'php') {
          m = /(\$[A-Za-z_]\w*)\s*(?:=.*)?$/.exec(part);
          if (m) names.push(m[1]);
        } else { // java / c / c++
          part = part.replace(/@\w+(\([^)]*\))?/g, '').replace(/=.*$/, '').replace(/\[\s*\d*\s*\]\s*$/, '').trim();
          m = /([A-Za-z_]\w*)\s*$/.exec(part);
          if (m && /[\s*&>\]]/.test(part.slice(0, part.length - m[1].length)) ) names.push(m[1]);
        }
      }
      return names;
    }

    // [{names, from, to}] — the parameter list plus the body it is visible in
    function functionScopes(text, mask, lang) {
      const scopes = [];
      const add = (open, close, bodyEnd, at) => {
        if (close < 0) return;
        const names = paramNames(text.slice(open + 1, close), lang);
        const head = /([\w$]+)\s*(?:<[^>]*>)?\s*\($/.exec(text.slice(Math.max(0, at), open + 1));
        scopes.push({ names, from: open + 1, to: bodyEnd, at, name: head ? head[1] : '', open, close });
      };
      let m;
      if (lang === 'python') {
        const re = /^([ \t]*)(?:async[ \t]+)?def[ \t]+\w+[ \t]*\(/gm;
        while ((m = re.exec(text))) {
          const open = m.index + m[0].length - 1;
          const close = matchClose(text, mask, open);
          if (close < 0) continue;
          let colon = close;
          while (colon < text.length && !(mask[colon] && text[colon] === ':')) colon++;
          const indent = m[1].replace(/\t/g, '    ').length;
          let pos = text.indexOf('\n', colon);
          if (pos < 0) pos = text.length;
          let end = pos;
          const lineRe = /([^\n]*)(\n|$)/g;
          lineRe.lastIndex = pos + 1;
          let l;
          while (lineRe.lastIndex < text.length && (l = lineRe.exec(text)) && l[0] !== '') {
            const t = l[1];
            if (t.trim() && t.replace(/^[ \t]*/, (w) => w.replace(/\t/g, '    ')).search(/\S/) <= indent) break;
            end = l.index + l[1].length;
          }
          add(open, close, end, m.index);
        }
        return scopes;
      }
      const useBody = (afterClose, open, close, at) => {
        // skip a return type / modifiers up to `{`; `;` means declaration only
        let i = afterClose;
        for (; i < text.length && i < afterClose + 240; i++) {
          if (!mask[i]) continue;
          const c = text[i];
          if (c === '{') { const e = matchClose(text, mask, i); add(open, close, e < 0 ? text.length : e, at); return; }
          if (c === ';' || c === '}') return;
        }
      };
      const fnRe = lang === 'rust' ? /\bfn\s+\w+\s*(?:<[^>{(]*>)?\s*\(/g
        : /(?:\bfunction\b\s*\*?\s*[\w$]*\s*(?:<[^>{(]*>)?\s*\(|(?<![\w$.])([A-Za-z_$][\w$]*)\s*(?:<[^>{(;]*>)?\s*\()/g;
      while ((m = fnRe.exec(text))) {
        if (!mask[m.index]) continue;
        const name = m[1];
        if (name && (NOT_FUNCTIONS.has(name) || (lang === 'rust'))) continue;
        const open = m.index + m[0].length - 1;
        const close = matchClose(text, mask, open);
        if (close < 0) continue;
        if (m[0].startsWith('function') || lang === 'rust') { useBody(close + 1, open, close, m.index); continue; }
        // a name( … ) { … }  — only a definition when a body follows
        let k = close + 1;
        while (k < text.length && /\s/.test(text[k])) k++;
        const tail = text.slice(k, k + 60);
        if (lang === 'java' || lang === 'cpp' || lang === 'csharp' || lang === 'dart') {
          const t = /^(?:(?:const|noexcept|override|final|volatile|throws\s+[\w.,\s]+?)\s*)*(\{)/.exec(tail);
          if (!t) continue;
          // a bare call such as  foo(x) {  never starts a statement in these languages, but guard against `else if`-like noise
          const before = text.slice(Math.max(0, m.index - 3), m.index);
          if (/(\.|->|new\s)$/.test(before)) continue;
          useBody(close + 1, open, close, m.index);
        } else if (tail.startsWith('{') || /^:\s*[\w<>\[\]|&. ,]+\{/.test(tail)) {
          if (/(\.)$/.test(text.slice(Math.max(0, m.index - 1), m.index))) continue;
          useBody(close + 1, open, close, m.index);
        }
      }
      if (lang === 'javascript' || lang === 'typescript') {
        const arrow = /(?:\(([^()]*)\)|\b([A-Za-z_$][\w$]*))\s*(?::\s*[\w<>\[\]|&. ]+)?\s*=>\s*/g;
        while ((m = arrow.exec(text))) {
          if (!mask[m.index]) continue;
          const bodyStart = m.index + m[0].length;
          const names = m[1] !== undefined ? paramNames(m[1], lang) : [m[2]];
          if (!names.length) continue;
          let end;
          if (text[bodyStart] === '{') { end = matchClose(text, mask, bodyStart); if (end < 0) end = text.length; }
          else {
            let depth = 0; end = bodyStart;
            for (; end < text.length; end++) {
              const c = text[end];
              if (!mask[end]) continue;
              if ('([{'.includes(c)) depth++;
              else if (')]}'.includes(c)) { if (depth === 0) break; depth--; }
              else if (depth === 0 && (c === ',' || c === ';' || c === '\n')) break;
            }
          }
          scopes.push({ names, from: m.index, to: end, at: -1, name: '' });
        }
      }
      return scopes;
    }

    function parameterRanges(model) {
      const lang = model.getLanguageId();
      if (!PARAM_LANGS.has(lang)) return [];
      const text = model.getValue();
      if (text.length > 400000) return [];
      const mask = codeMask(text, lang);
      const found = new Map(); // start index -> length
      for (const sc of functionScopes(text, mask, lang)) {
        if (!sc.names.length) continue;
        const re = new RegExp('(?<![\\w$])(' + sc.names.map((n) => n.replace(/\$/g, '\\$')).join('|') + ')(?![\\w$])', 'g');
        re.lastIndex = sc.from;
        let m;
        while ((m = re.exec(text)) && m.index < sc.to) {
          const i = m.index;
          if (!mask[i]) continue;
          let b = i - 1;
          while (b >= 0 && (text[b] === ' ' || text[b] === '\t')) b--;
          if (text[b] === '.' && text[b - 1] !== '.') continue; // obj.name is a property, not the parameter
          if (lang === 'rust' && text[b] === ':' && text[b - 1] === ':') continue;
          if ((lang === 'javascript' || lang === 'typescript') && i > sc.from) {
            let a = i + m[1].length;
            while (text[a] === ' ') a++;
            if (text[a] === ':' && text[a + 1] !== ':' && (text[b] === '{' || text[b] === ',') && text.indexOf('?', b) !== text.indexOf('\n', b)) continue;
          }
          found.set(i, m[1].length);
        }
      }
      if (lang === 'python') { // keyword arguments at call sites:  f(width=3)
        const stack = [];
        for (let i = 0; i < text.length; i++) {
          if (!mask[i]) continue;
          const c = text[i];
          if (c === '(' || c === '[' || c === '{') stack.push(c);
          else if (c === ')' || c === ']' || c === '}') stack.pop();
          else if (stack[stack.length - 1] === '(' && /[A-Za-z_]/.test(c) && !isWord(text[i - 1])) {
            const m = /^([A-Za-z_]\w*)[ \t]*=(?!=)/.exec(text.slice(i, i + 80));
            if (m) {
              let b = i - 1;
              while (b >= 0 && /\s/.test(text[b])) b--;
              if (text[b] === '(' || text[b] === ',') found.set(i, m[1].length);
              i += m[1].length - 1;
            }
          }
        }
      }
      const out = [];
      for (const [i, len] of found) {
        const a = model.getPositionAt(i), b = model.getPositionAt(i + len);
        out.push(new Range(a.lineNumber, a.column, b.lineNumber, b.column));
        if (out.length > 6000) break;
      }
      return out;
    }

    const paramDeco = editor.createDecorationsCollection([]);
    let paramTimer;
    function paintParams() {
      clearTimeout(paramTimer);
      paramTimer = setTimeout(() => {
        const model = editor.getModel();
        if (!model) return paramDeco.clear();
        let ranges = [];
        try { ranges = parameterRanges(model); } catch (_) {}
        paramDeco.set(ranges.map((range) => ({ range, options: { inlineClassName: 'ex-param' } })));
      }, 120);
    }
    editor.onDidChangeModel(paintParams);
    editor.onDidChangeModelContent(paintParams);
    editor.onDidChangeModelLanguage(paintParams);

    /* ================================================================ readable errors */
    const quoted = (m) => { const q = /[“'`‘]([^”'`’]+)[”'`’]/.exec(m); return q ? q[1] : null; };
    const EXPLAIN = [
      [/is not defined|undeclared identifier|Cannot find name|cannot find (?:value|function|symbol|type)|unresolved name/i,
        (m) => { const n = quoted(m); return `${n ? '“' + n + '”' : 'This name'} is used here, but it was never created. Define it before this line, or check the spelling.`; }],
      [/Argument missing|requires \d+ arguments?|takes \d+ arguments? but \d+ arguments? w|Expected \d+(?:-\d+)? arguments?, but got \d+|too few arguments/i,
        () => 'This call is missing something the function needs. Pass a value for each required parameter.'],
      [/positional arguments?, but got|too many arguments|takes \d+ arguments? but \d+ arguments? w/i,
        () => 'More values are passed here than the function accepts. Remove the extra argument(s).'],
      [/No parameter named|unexpected keyword|no named parameter/i,
        (m) => `The function has no parameter called ${quoted(m) ? '“' + quoted(m) + '”' : 'that'}. Check the name in the function definition.`],
      [/Multiple values for argument/i, () => 'This parameter already got a value from a positional argument.'],
      [/is not accessed|never used|declared but its value is never read|unused/i, () => 'Nothing uses this, so it can be removed.'],
      [/unexpected indent|unindent|expected an indented block/i, () => 'Python uses indentation to group code. This line is indented differently from what Python expects here.'],
      [/never closed|was never closed|Unterminated|unclosed|expected ['`“]?[)\]}]/i, () => 'Something that was opened is not closed — a bracket, quote or tag.'],
      [/expected ['`“]?[;:,]|['`“][;:]['`”] expected/i, () => 'A required symbol is missing here.'],
      [/not assignable|incompatible types|mismatched types|cannot convert/i, () => 'The value has a different type than what is expected here.'],
      [/Trailing comma/i, () => 'JSON does not allow a comma after the last item.'],
      [/invalid syntax|Syntax ?Error|Unexpected token|expected expression/i, () => 'The code is not valid here — usually a typo, or a symbol in the wrong place.'],
    ];
    const explain = (marker) => { for (const [re, fn] of EXPLAIN) if (re.test(marker.message)) return fn(marker.message); return null; };

    // the message written on the line, next to the code (like an error lens)
    const lensDeco = editor.createDecorationsCollection([]);
    let lensTimer;
    function paintLens() {
      clearTimeout(lensTimer);
      lensTimer = setTimeout(() => {
        const model = editor.getModel();
        if (!model) return lensDeco.clear();
        const marks = monaco.editor.getModelMarkers({ resource: model.uri }).filter((m) => m.severity === SEV.Error || m.severity === SEV.Warning);
        const perLine = new Map();
        marks.forEach((m) => {
          const cur = perLine.get(m.startLineNumber);
          if (!cur || m.severity > cur.severity) perLine.set(m.startLineNumber, m);
        });
        const decos = [];
        marks.forEach((m) => {
          decos.push({ range: new Range(m.startLineNumber, m.startColumn, m.endLineNumber, m.endColumn), options: { inlineClassName: m.severity === SEV.Error ? 'ex-err-text' : 'ex-warn-text' } });
        });
        perLine.forEach((m, line) => {
          if (line > model.getLineCount()) return;
          const first = m.message.split('\n')[0];
          const text = first.length > 110 ? first.slice(0, 108) + '…' : first;
          const col = model.getLineMaxColumn(line);
          decos.push({
            range: new Range(line, col, line, col),
            options: { after: { content: '   ' + (m.severity === SEV.Error ? '✕ ' : '⚠ ') + text, inlineClassName: m.severity === SEV.Error ? 'ex-lens ex-lens-err' : 'ex-lens ex-lens-warn' } },
          });
        });
        lensDeco.set(decos);
      }, 60);
    }
    monaco.editor.onDidChangeMarkers(paintLens);
    editor.onDidChangeModel(paintLens);

    /* ================================================================ suggested fixes */
    const words = (model) => {
      const count = new Map();
      const txt = model.getValue(), mk = codeMask(txt, model.getLanguageId());
      const codeOnly = mk ? txt.split('').map((c, i) => (mk[i] ? c : ' ')).join('') : txt;
      (codeOnly.match(/[A-Za-z_$][\w$]*/g) || []).forEach((w) => count.set(w, (count.get(w) || 0) + 1));
      return count;
    };
    function distance(a, b) {
      if (Math.abs(a.length - b.length) > 3) return 9;
      const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
      for (let j = 1; j <= b.length; j++) d[0][j] = j;
      for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      return d[a.length][b.length];
    }
    const KEYWORDS = new Set('if else for while return def class import from as in is not and or try except finally with lambda pass break continue True False None function const let var new this null undefined typeof void int long double float char bool string public private static final fn mut use pub impl struct enum match'.split(' '));
    function similar(model, name) {
      const max = name.length <= 4 ? 1 : 2;
      return [...words(model)]
        .filter(([w]) => w !== name && !KEYWORDS.has(w) && w.length > 1)
        .map(([w, c]) => [w, distance(w.toLowerCase(), name.toLowerCase()), c])
        .filter(([w, d]) => d <= max && (name.length > 4 || w[0].toLowerCase() === name[0].toLowerCase()))
        .sort((a, b) => a[1] - b[1] || b[2] - a[2])
        .slice(0, 2).map(([w]) => w);
    }
    const lineIndent = (model, line) => /^[ \t]*/.exec(model.getLineContent(line))[0];
    const edit = (range, text) => ({ range, text });
    const rangeOf = (m) => new Range(m.startLineNumber, m.startColumn, m.endLineNumber, m.endColumn);

    // delete an argument (and the comma that separates it) given its range on the text
    function removeArgs(model, start, end) {
      const text = model.getValue();
      let a = model.getOffsetAt(start), b = model.getOffsetAt(end);
      let p = a - 1;
      while (p >= 0 && /\s/.test(text[p])) p--;
      if (text[p] === ',') a = p; else { let q = b; while (q < text.length && /\s/.test(text[q])) q++; if (text[q] === ',') { b = q + 1; while (/[ \t]/.test(text[b])) b++; } }
      const s = model.getPositionAt(a), e = model.getPositionAt(b);
      return new Range(s.lineNumber, s.column, e.lineNumber, e.column);
    }
    // the ")" that closes the call whose argument list contains `from`
    function callClose(model, from) {
      const text = model.getValue();
      let depth = 0;
      for (let i = model.getOffsetAt(from); i < text.length; i++) {
        const c = text[i];
        if ('([{'.includes(c)) depth++;
        else if (')]}'.includes(c)) { if (depth === 0) return i; depth--; }
      }
      return -1;
    }

    function heuristicFixes(model, m) {
      const out = [];
      const msg = m.message;
      const lang = model.getLanguageId();
      const range = rangeOf(m);
      const name = quoted(msg);
      const push = (title, edits, preferred) => out.push({ title, edits, preferred: !!preferred });

      // --- a name that does not exist
      let undef = null;
      if (/is not defined/.test(msg) && name) undef = name;
      else if (/Cannot find name '([^']+)'/.test(msg)) undef = /Cannot find name '([^']+)'/.exec(msg)[1];
      else if (/symbol:\s+(?:variable|method)\s+(\w+)/.test(msg)) undef = /symbol:\s+(?:variable|method)\s+(\w+)/.exec(msg)[1];
      else if (/use of undeclared identifier '([^']+)'/.test(msg)) undef = /undeclared identifier '([^']+)'/.exec(msg)[1];
      else if (/cannot find (?:value|function) `([^`]+)`/.test(msg)) undef = /cannot find (?:value|function) `([^`]+)`/.exec(msg)[1];
      if (undef && lang !== 'python') {
        const here = model.getValueInRange(range);
        if (here === undef || !here) {
          similar(model, undef).forEach((w, i) => push(`Change “${undef}” to “${w}”`, [edit(range, w)], i === 0));
          const line = m.startLineNumber, ind = lineIndent(model, line);
          const decl = { python: `${undef} = None`, javascript: `let ${undef};`, typescript: `let ${undef}: any;`, java: `Object ${undef} = null;`, cpp: `auto ${undef} = 0;`, rust: `let ${undef} = todo!();` }[lang];
          if (decl) push(`Define “${undef}” before this line`, [edit(new Range(line, 1, line, 1), `${ind}${decl}\n`)]);
        }
      }

      // --- python: arguments of a call
      if (lang === 'python') {
        let mm = /^Argument missing for parameters? (.+)$/.exec(msg);
        if (mm && false) { // Rust now builds these from real sources; never invent `=None`
          const missing = [...mm[1].matchAll(/“([^”]+)”/g)].map((x) => x[1]);
          const close = model.getOffsetAt({ lineNumber: m.endLineNumber, column: m.endColumn }) - 1;
          const text = model.getValue();
          if (text[close] === ')') {
            const pos = model.getPositionAt(close);
            const open = text.lastIndexOf('(', close);
            const hasArgs = text.slice(open + 1, close).trim() !== '';
            const add = missing.map((p) => `${p}=None`).join(', ');
            push(`Add the missing argument${missing.length > 1 ? 's' : ''}: ${add}`, [edit(new Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column), (hasArgs ? ', ' : '') + add)], true);
          }
        }
        if (/^Expected \d+ positional arguments?, but got/.test(msg)) {
          const close = callClose(model, { lineNumber: m.startLineNumber, column: m.startColumn });
          if (close >= 0) {
            const text = model.getValue();
            let endOff = close;
            while (endOff > 0 && /\s/.test(text[endOff - 1])) endOff--;
            const e = model.getPositionAt(endOff);
            push('Remove the extra argument(s)', [edit(removeArgs(model, { lineNumber: m.startLineNumber, column: m.startColumn }, e), '')], true);
          }
        }
        if (/^No parameter named|^Multiple values for argument/.test(msg)) push(`Remove the argument “${name}”`, [edit(removeArgs(model, { lineNumber: m.startLineNumber, column: m.startColumn }, { lineNumber: m.endLineNumber, column: m.endColumn }), '')], true);
        if (/unexpected indent/.test(msg)) {
          let l = m.startLineNumber - 1;
          while (l > 0 && !model.getLineContent(l).trim()) l--;
          if (l > 0) push('Match the indentation of the previous line', [edit(new Range(m.startLineNumber, 1, m.startLineNumber, m.startColumn), lineIndent(model, l))], true);
        }
        if (/expected an indented block/.test(msg)) {
          let l = m.startLineNumber - 1;
          while (l > 0 && !model.getLineContent(l).trim()) l--;
          if (l > 0) push('Add a “pass” statement', [edit(new Range(m.startLineNumber, 1, m.startLineNumber, 1), lineIndent(model, l) + '    pass\n')], true);
        }
        if (/is not accessed/.test(msg) && name) {
          const line = m.startLineNumber, text = model.getLineContent(line);
          const mm2 = /^(\s*)(from\s+[\w.]+\s+import\s+|import\s+)(.+?)\s*$/.exec(text);
          if (mm2) {
            const parts = mm2[3].replace(/^\(|\)$/g, '').split(',').map((x) => x.trim()).filter(Boolean);
            const keep = parts.filter((x) => (x.split(/\s+as\s+/).pop().split('.')[0]) !== name);
            if (!keep.length) push(`Remove the unused import “${name}”`, [edit(new Range(line, 1, line + 1, 1), '')], true);
            else if (keep.length < parts.length) push(`Remove “${name}” from this import`, [edit(new Range(line, 1, line, text.length + 1), mm2[1] + mm2[2] + keep.join(', '))], true);
          }
        }
      }

      // --- javascript / typescript: argument count
      let mm = /^Expected (\d+)(?:-(\d+))? arguments?, but got (\d+)/.exec(msg);
      if (mm && (lang === 'javascript' || lang === 'typescript')) {
        const want = Number(mm[2] || mm[1]), got = Number(mm[3]);
        if (got > want) push('Remove the extra argument(s)', [edit(removeArgs(model, { lineNumber: m.startLineNumber, column: m.startColumn }, { lineNumber: m.endLineNumber, column: m.endColumn }), '')], true);
        else {
          const text = model.getValue();
          const start = model.getOffsetAt({ lineNumber: m.startLineNumber, column: m.startColumn });
          const open = text.indexOf('(', start);
          const close = open >= 0 ? callClose(model, model.getPositionAt(open + 1)) : -1;
          if (close >= 0) {
            const pos = model.getPositionAt(close);
            const fill = Array(want - got).fill('undefined').join(', ');
            push(`Pass the missing argument${want - got > 1 ? 's' : ''}: ${fill}`, [edit(new Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column), (text.slice(open + 1, close).trim() ? ', ' : '') + fill)], true);
          }
        }
      }

      // --- a missing symbol
      mm = /^'([;:)\]}])' expected|^expected '([;:)\]}])'\s*$/.exec(msg.split('\n')[0]);
      if (mm) {
        const ch = mm[1] || mm[2];
        push(`Insert “${ch}”`, [edit(new Range(m.startLineNumber, m.startColumn, m.startLineNumber, m.startColumn), ch)], true);
      }
      mm = /^'([(\[{])' was never closed/.exec(msg);
      if (mm) {
        const line = m.startLineNumber, text = model.getLineContent(line);
        push(`Close the “${mm[1]}” at the end of the line`, [edit(new Range(line, text.trimEnd().length + 1, line, text.trimEnd().length + 1), { '(': ')', '[': ']', '{': '}' }[mm[1]])], true);
      }
      if (/Unterminated string|unterminated string/i.test(msg)) {
        const q = model.getLineContent(m.startLineNumber)[m.startColumn - 1];
        if (q === '"' || q === "'" || q === '`') {
          const text = model.getLineContent(m.startLineNumber).trimEnd();
          push('Close the string', [edit(new Range(m.startLineNumber, text.length + 1, m.startLineNumber, text.length + 1), q)], true);
        }
      }
      if (/^Trailing comma/.test(msg)) push('Remove the trailing comma', [edit(range, '')], true);

      // --- html tags
      mm = /^<([\w:-]+)> is never closed/.exec(msg);
      if (mm) {
        const text = model.getLineContent(m.startLineNumber).trimEnd();
        push(`Add the closing </${mm[1]}> tag`, [edit(new Range(m.startLineNumber, text.length + 1, m.startLineNumber, text.length + 1), `</${mm[1]}>`)], true);
      }
      mm = /^Unexpected closing tag <\/([\w:-]+)>/.exec(msg);
      if (mm) push(`Remove the stray </${mm[1]}>`, [edit(new Range(m.startLineNumber, m.startColumn - 2, m.endLineNumber, m.endColumn + 1), '')], true);
      return out;
    }

    // fixes written by the language service itself (TypeScript / JavaScript)
    async function tsFixes(model, m) {
      const lang = model.getLanguageId();
      if (lang !== 'javascript' && lang !== 'typescript') return [];
      if (m.owner !== 'javascript' && m.owner !== 'typescript') return [];
      const code = Number(typeof m.code === 'object' && m.code ? m.code.value : m.code);
      if (!code) return [];
      try {
        const get = await (lang === 'typescript' ? monaco.languages.typescript.getTypeScriptWorker() : monaco.languages.typescript.getJavaScriptWorker());
        const w = await get(model.uri);
        const a = model.getOffsetAt({ lineNumber: m.startLineNumber, column: m.startColumn });
        const b = model.getOffsetAt({ lineNumber: m.endLineNumber, column: m.endColumn });
        const fixes = await w.getCodeFixesAtPosition(model.uri.toString(), a, b, [code], {}, {});
        return (fixes || []).map((f, i) => ({
          title: f.description.charAt(0).toUpperCase() + f.description.slice(1),
          preferred: i === 0,
          edits: f.changes.filter((c) => c.fileName === model.uri.toString() || monaco.Uri.parse(c.fileName).path === model.uri.path)
            .flatMap((c) => c.textChanges.map((t) => {
              const s = model.getPositionAt(t.span.start), e = model.getPositionAt(t.span.start + t.span.length);
              return edit(new Range(s.lineNumber, s.column, e.lineNumber, e.column), t.newText.replace(/\r\n/g, model.getEOL()));
            })),
        })).filter((f) => f.edits.length && !/^(Ignore this error|Disable checking)/i.test(f.title));
      } catch (_) { return []; }
    }

    function backendFixes(model, m) {
      const store = EX.fixStore && EX.fixStore.get(model);
      const list = store && store.get(m.startLineNumber + ':' + m.startColumn + ':' + m.message);
      if (!list) return [];
      const clamp = (l, c) => { l = Math.min(Math.max(l, 1), model.getLineCount()); return [l, Math.min(Math.max(c, 1), model.getLineMaxColumn(l))]; };
      return list.map((f, i) => ({
        title: f.title, preferred: i === 0,
        edits: f.edits.map((e) => { const [a, b] = clamp(e.line, e.col), [c, d] = clamp(e.endLine, e.endCol); return edit(new Range(a, b, c, d), e.text); }),
      }));
    }

    async function fixesFor(model, m) {
      const extra = []; for (const h of EX.extraFixes || []) { try { extra.push(...(await h(model, m, edit, Range))); } catch (_) {} }
      const all = [...backendFixes(model, m), ...extra, ...(await tsFixes(model, m)), ...heuristicFixes(model, m)];
      const seen = new Set();
      return all.filter((f) => { const k = JSON.stringify(f.edits.map((e) => [e.range.toString(), e.text])); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 4);
    }

    // what the code looks like after a fix
    function preview(model, fix) {
      const lines = fix.edits.flatMap((e) => [e.range.startLineNumber, e.range.endLineNumber]);
      const first = Math.max(1, Math.min(...lines)), last = Math.min(model.getLineCount(), Math.max(...lines));
      const apply = (from, to, edits) => {
        const base = model.getOffsetAt({ lineNumber: from, column: 1 });
        let text = model.getValueInRange(new Range(from, 1, to, model.getLineMaxColumn(to)));
        [...edits].sort((x, y) => model.getOffsetAt(y.range.getStartPosition()) - model.getOffsetAt(x.range.getStartPosition())).forEach((e) => {
          const a = model.getOffsetAt(e.range.getStartPosition()) - base, b = model.getOffsetAt(e.range.getEndPosition()) - base;
          text = text.slice(0, a) + e.text + text.slice(b);
        });
        return text.replace(/\n+$/, '');
      };
      if (last - first <= 6) {
        const rows = apply(first, last, fix.edits).split('\n');
        return rows.length > 6 ? rows.slice(0, 6).join('\n') + '\n…' : (rows.join('\n') || '(line removed)');
      }
      // an edit in several places: show each changed spot on its own, in file order
      const byLine = new Map();
      fix.edits.forEach((e) => { const k = e.range.startLineNumber; byLine.set(k, [...(byLine.get(k) || []), e]); });
      return [...byLine.entries()].sort((x, y) => x[0] - y[0]).map(([ln, es]) => apply(ln, ln, es)).join('\n⋯\n');
    }

    /* ---- hover: explanation, suggested code, and the one-click button ---- */
    const registry = new Map();
    let fixSeq = 0;
    const register = (model, fix) => {
      const id = 'f' + (++fixSeq);
      registry.set(id, { model, fix });
      if (registry.size > 300) registry.delete(registry.keys().next().value);
      return id;
    };
    async function applyFix(id) {
      const r = registry.get(id);
      if (!r || r.model.isDisposed()) return false;
      if (editor.getModel() !== r.model) editor.setModel(r.model);
      editor.pushUndoStop();
      editor.executeEdits('excalibur-fix', r.fix.edits.map((e) => ({ range: e.range, text: e.text, forceMoveMarkers: true })));
      editor.pushUndoStop();
      editor.focus();
      EX.toast && EX.toast('Applied: ' + r.fix.title);
      return true;
    }
    EX.intel = { applyFix, fixesFor, parameterRanges };

    // the built-in (Rust) knowledge base explains why a diagnostic happens; cached per language + message
    const whyCache = new Map();
    async function whyFor(model, m) {
      const key = model.getLanguageId() + '|' + m.message;
      if (whyCache.has(key)) return whyCache.get(key);
      let r = null;
      try { r = await EX.invoke('ai_why', { lang: model.getLanguageId(), message: m.message }, { quiet: true }); } catch (_) {}
      whyCache.set(key, r);
      return r;
    }
    const plainWhy = (r) => {
      if (!r) return '';
      const m = /\*\*Why:\*\*\s*([^\n]*)/.exec(r.body);
      return (m ? m[1] : r.body.split('\n')[0]).replace(/[*`]/g, '');
    };
    EX.intel = Object.assign(EX.intel || {}, { whyFor });

    monaco.languages.registerHoverProvider('*', {
      async provideHover(model, position) {
        const marks = monaco.editor.getModelMarkers({ resource: model.uri })
          .filter((m) => (m.severity === SEV.Error || m.severity === SEV.Warning) && rangeOf(m).containsPosition(position));
        if (!marks.length) return null;
        const m = marks[0];
        const contents = [];
        const why = explain(m);
        if (why) contents.push({ value: '**' + (m.severity === SEV.Error ? 'What went wrong' : 'Heads up') + '** — ' + why });
        const deep = await whyFor(model, m);
        if (deep) contents.push({ isTrusted: true, value: `**Why** — ${plainWhy(deep)}  [Learn more](command:excalibur.learn?${encodeURIComponent(JSON.stringify([deep.id]))} "Open the lesson")` });
        const fixes = await fixesFor(model, m);
        const lang = model.getLanguageId();
        const rows = fixes.map((f, i) => {
          const id = register(model, f);
          const link = `[✓ Apply](command:excalibur.fix?${encodeURIComponent(JSON.stringify([id]))} "${f.title.replace(/"/g, "'")}")`;
          const code = i === 0 ? `\n\n\`\`\`${lang}\n${preview(model, f)}\n\`\`\`` : '';
          return `${i === 0 ? '**Suggested fix** — ' : ''}${f.title}  ${link}${code}`;
        });
        if (rows.length) contents.push({ isTrusted: true, value: rows.join('\n\n') });
        if (!contents.length) return null;
        return { range: rangeOf(m), contents };
      },
    });
    // the markdown link is a normal anchor; catch the click before Monaco tries to open it
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a');
      if (!a) return;
      const href = a.getAttribute('data-href') || a.getAttribute('href') || '';
      if (href.startsWith('command:excalibur.learn')) {
        e.preventDefault(); e.stopImmediatePropagation();
        try { EX.assistant.openLesson(JSON.parse(decodeURIComponent(href.split('?')[1]))[0]); } catch (_) {}
        return;
      }
      if (!href.startsWith('command:excalibur.fix')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      try { applyFix(JSON.parse(decodeURIComponent(href.split('?')[1]))[0]); } catch (_) {}
    }, true);

    /* ---- lightbulb / Quick Fix menu (⌘.) ---- */
    monaco.languages.registerCodeActionProvider('*', {
      async provideCodeActions(model, range, context) {
        const actions = [];
        for (const m of context.markers) {
          if (m.severity !== SEV.Error && m.severity !== SEV.Warning) continue;
          for (const f of await fixesFor(model, m)) {
            actions.push({
              title: f.title, kind: 'quickfix', isPreferred: f.preferred, diagnostics: [m],
              edit: { edits: f.edits.map((e) => ({ resource: model.uri, textEdit: { range: e.range, text: e.text }, versionId: undefined })) },
            });
          }
        }
        return { actions, dispose() {} };
      },
    }, { providedCodeActionKinds: ['quickfix'] });
    editor.updateOptions({ lightbulb: { enabled: true } });

    paintParams();
    paintLens();

    /* ================================================================ fix card: the suggestion appears by itself */
    const CWP = monaco.editor.ContentWidgetPositionPreference;
    const card = document.createElement('div');
    card.className = 'fix-card';
    let cardPos = null, cardKey = null, dismissed = new Set(), cardTimer;
    const cardWidget = { getId: () => 'excalibur.fixcard', getDomNode: () => card, getPosition: () => (cardPos ? { position: cardPos, preference: [CWP.BELOW, CWP.ABOVE] } : null), allowEditorOverflow: false };
    let cardMounted = false;
    function hideCard() {
      clearTimeout(cardTimer);
      card.classList.remove('show');
      if (cardMounted) { editor.removeContentWidget(cardWidget); cardMounted = false; }
      cardPos = null; cardKey = null;
    }
    const markerKey = (m) => m.startLineNumber + ':' + m.startColumn + ':' + m.message;
    function markerAtCursor(model) {
      const pos = editor.getPosition();
      if (!pos) return null;
      const marks = monaco.editor.getModelMarkers({ resource: model.uri }).filter((m) => m.severity === SEV.Error || m.severity === SEV.Warning);
      return marks.find((m) => rangeOf(m).containsPosition(pos)) || marks.find((m) => m.startLineNumber === pos.lineNumber && !m.tags) || null;
    }
    async function showCard() {
      const model = editor.getModel();
      if (!model || !editor.hasTextFocus()) return hideCard();
      const m = markerAtCursor(model);
      if (!m || dismissed.has(markerKey(m))) return hideCard();
      const fixes = await fixesFor(model, m);
      if (!fixes.length || editor.getModel() !== model || markerAtCursor(model) !== m && markerKey(markerAtCursor(model) || {}) !== markerKey(m)) return hideCard();
      const top = fixes[0];
      const id = register(model, top);
      card.innerHTML = '';
      const head = document.createElement('div'); head.className = 'fc-head';
      head.innerHTML = '<span class="fc-dot"></span><span class="fc-title"></span><button class="fc-x" title="Dismiss (Esc)">×</button>';
      head.querySelector('.fc-title').textContent = top.title;
      const code = document.createElement('pre'); code.className = 'fc-code'; code.textContent = preview(model, top);
      const row = document.createElement('div'); row.className = 'fc-row';
      const apply = document.createElement('button'); apply.className = 'fc-apply'; apply.innerHTML = 'Apply fix <kbd>⌥↵</kbd>';
      row.appendChild(apply);
      if (fixes.length > 1) { const more = document.createElement('button'); more.className = 'fc-more'; more.textContent = (fixes.length - 1) + ' more…'; more.onclick = () => { editor.focus(); editor.trigger('card', 'editor.action.quickFix', null); }; row.appendChild(more); }
      const why = document.createElement('div'); why.className = 'fc-why';
      card.append(head, why, code, row);
      whyFor(model, m).then((r) => { const t = plainWhy(r); if (t) { why.textContent = t.length > 170 ? t.slice(0, 167) + '…' : t; why.classList.add('on'); if (cardMounted) editor.layoutContentWidget(cardWidget); } });
      apply.onclick = async () => { await applyFix(id); hideCard(); };
      head.querySelector('.fc-x').onclick = () => { dismissed.add(markerKey(m)); hideCard(); editor.focus(); };
      cardPos = { lineNumber: m.startLineNumber, column: m.startColumn };
      if (cardMounted) editor.layoutContentWidget(cardWidget); else { editor.addContentWidget(cardWidget); cardMounted = true; }
      requestAnimationFrame(() => card.classList.add('show'));
      cardKey = markerKey(m);
    }
    function scheduleCard(delay = 550) { clearTimeout(cardTimer); cardTimer = setTimeout(showCard, delay); }
    editor.onDidChangeModelContent(() => { dismissed = new Set([...dismissed].filter(() => false)); hideCard(); scheduleCard(900); });
    editor.onDidChangeCursorPosition((e) => { if (e.reason !== 2 || true) { const m = editor.getModel() && markerAtCursor(editor.getModel()); if (!m || markerKey(m) !== cardKey) { hideCard(); scheduleCard(); } } });
    editor.onDidChangeModel(hideCard);
    editor.onDidBlurEditorText(() => setTimeout(() => { if (!card.matches(':hover')) hideCard(); }, 150));
    monaco.editor.onDidChangeMarkers(() => scheduleCard(350));
    editor.onKeyDown((e) => { if (e.keyCode === monaco.KeyCode.Escape && cardPos) { const m = markerAtCursor(editor.getModel()); if (m) dismissed.add(markerKey(m)); hideCard(); } });
    editor.addAction({
      id: 'excalibur.applyTopFix', label: 'Excalibur: Apply Suggested Fix', keybindings: [monaco.KeyMod.Alt | monaco.KeyCode.Enter],
      async run() {
        const model = editor.getModel(); const m = model && markerAtCursor(model);
        if (!m) return;
        const f = (await fixesFor(model, m))[0];
        if (f) { await applyFix(register(model, f)); hideCard(); }
      },
    });

    /* ================================================================ crashes from the terminal land in the editor */
    const ANSI = /\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07]*(?:\x07|\x1b\\)|\x1b[()][A-Za-z0-9]/g;
    let outBuf = '', outTimer;
    const runtimeOwner = 'excalibur-runtime';
    function runtimeMark(path, line, col, endCol, message) {
      return EX.tabs.openFile(path).then(() => {
        const model = monaco.editor.getModels().find((x) => x.uri.fsPath === path || x.uri.path === path);
        if (!model || line > model.getLineCount()) return;
        const max = model.getLineMaxColumn(line);
        let a = Math.min(Math.max(col || 1, 1), max), b = Math.min(Math.max(endCol || max, a + 1), max);
        if (!col) { a = (/^\s*/.exec(model.getLineContent(line))[0].length) + 1; b = max; }
        const old = monaco.editor.getModelMarkers({ resource: model.uri, owner: runtimeOwner });
        monaco.editor.setModelMarkers(model, runtimeOwner, [...old, { severity: SEV.Error, message, source: 'crash', startLineNumber: line, startColumn: a, endLineNumber: line, endColumn: b }]);
        const off = model.onDidChangeContent(() => { monaco.editor.setModelMarkers(model, runtimeOwner, []); off.dispose(); });
        editor.revealLineInCenterIfOutsideViewport(line);
        editor.setPosition({ lineNumber: line, column: a });
      });
    }
    function parseCrash(text) {
      // Python
      const py = text.lastIndexOf('Traceback (most recent call last):');
      if (py >= 0) {
        const block = text.slice(py).split('\n');
        const frames = [];
        let msg = null;
        for (let i = 1; i < block.length; i++) {
          const f = /^\s*File "(.+)", line (\d+)(?:, in (.+))?$/.exec(block[i]);
          if (f) {
            const fr = { path: f[1], line: Number(f[2]), where: f[3] };
            const src = block[i + 1] || '', car = block[i + 2] || '';
            const c = /^(\s*)([~^]+)\s*$/.exec(car);
            if (c && /^\s{4}/.test(src)) { fr.caret = [c[1].length, c[2].length]; fr.shown = src; }
            frames.push(fr);
          } else if (/^\w[\w.]*(Error|Exception|Exit|Interrupt|Warning)\b.*$/.test(block[i]) || /^\w+: /.test(block[i]) && frames.length && !/^\s/.test(block[i])) { msg = block[i]; break; }
        }
        if (msg && frames.length) return { kind: 'python', msg, frames };
      }
      // Node
      const nd = /(\/[^\s:]+\.(?:m?js|cjs|ts)):(\d+)\n([^\n]*)\n(\s*)(\^+)\n\n?((?:\w+)?Error[^\n]*)/.exec(text);
      if (nd) return { kind: 'node', msg: nd[6], frames: [{ path: nd[1], line: Number(nd[2]), caret: [nd[4].length, nd[5].length], shown: nd[3], raw: true }] };
      // Rust panic
      const rs = /thread '[^']*' panicked at ([^\s:]+):(\d+):(\d+):\n([^\n]*)/.exec(text);
      if (rs) return { kind: 'rust', msg: 'panic: ' + rs[4], frames: [{ path: rs[1], line: Number(rs[2]), caret: [Number(rs[3]) - 1, 1], raw: true, rel: true }] };
      // Java
      const jv = /Exception in thread "[^"]*" ([^\n]+)\n\s+at [^\n(]*\(([\w$]+\.java):(\d+)\)/.exec(text);
      if (jv) return { kind: 'java', msg: jv[1], frames: [{ path: jv[2], line: Number(jv[3]), rel: true }] };
      return null;
    }
    async function surfaceCrash(text) {
      const c = parseCrash(text);
      if (!c) return;
      const models = monaco.editor.getModels();
      const resolve = (fr) => {
        if (!fr.rel) return fr.path;
        const hit = models.find((m) => (m.uri.fsPath || m.uri.path).endsWith('/' + fr.path.replace(/^\.?\//, '')));
        return hit ? (hit.uri.fsPath || hit.uri.path) : (EX.root ? EX.root + '/' + fr.path : null);
      };
      const mine = c.frames.filter((fr) => { fr.path = resolve(fr); return fr.path && !/\/(lib|site-packages|node_modules)\//.test(fr.path) && !/^node:/.test(fr.path); });
      if (!mine.length) return;
      const top = mine[mine.length - 1];
      let col = null, endCol = null;
      if (top.caret) {
        // Python prints the line without its indent, so shift back by the 4 spaces it adds and re-add the real indent
        const model = models.find((m) => (m.uri.fsPath || m.uri.path) === top.path);
        const orig = model && top.line <= model.getLineCount() ? model.getLineContent(top.line) : '';
        const ind = /^\s*/.exec(orig)[0].length;
        col = top.raw ? top.caret[0] + 1 : top.caret[0] - 4 + ind + 1;
        endCol = col + top.caret[1];
      }
      EX.runCrash = { ...c, top };
      await runtimeMark(top.path, top.line, col, endCol, 'Crashed here — ' + c.msg);
      EX.toast && EX.toast('Your program crashed: ' + c.msg.slice(0, 90) + ' (line ' + top.line + ')', 'error');
    }
    if (EX.terminal && EX.terminal.onOutput) {
      EX.terminal.onOutput((data) => {
        outBuf = (outBuf + data.replace(ANSI, '').replace(/\r/g, '')).slice(-30000);
        clearTimeout(outTimer);
        outTimer = setTimeout(() => { surfaceCrash(outBuf); }, 700);
      });
    }
    EX.crash = { parseCrash, surfaceCrash, clear() { outBuf = ''; monaco.editor.getModels().forEach((m) => monaco.editor.setModelMarkers(m, runtimeOwner, [])); } };

    /* ================================================================ auto-close tags (HTML, and JSX-style tags in JS / TS) */
    const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
    const TAG_LANGS = new Set(['html', 'javascript', 'typescript']);
    function openTagBefore(model, pos, lang) {
      const line = model.getLineContent(pos.lineNumber).slice(0, pos.column - 2); // text before the typed >
      const m = /<([A-Za-z][\w.:-]*)((?:"[^"]*"|'[^']*'|\{[^}]*\}|[^<>"'{}])*)$/.exec(line);
      if (!m || m[2].endsWith('/')) return null;
      if (lang === 'html' && VOID.has(m[1].toLowerCase())) return null;
      if (lang !== 'html') {
        // in JS / TS only treat it as a tag in expression position, never as `a < b` or a generic
        const before = line.slice(0, m.index).trimEnd();
        if (before && !/(?:[(=,:?&|{[]|=>|\breturn)$/.test(before)) return null;
      }
      return m[1];
    }
    function unclosedTag(model, pos) {
      const text = model.getValue().slice(0, model.getOffsetAt(pos));
      const stack = [];
      const re = /<(\/?)([A-Za-z][\w.:-]*)[^<>]*?(\/?)>/g;
      let m;
      while ((m = re.exec(text))) {
        const name = m[2];
        if (m[3] || VOID.has(name.toLowerCase())) continue;
        if (m[1]) { const i = stack.lastIndexOf(name); if (i >= 0) stack.length = i; } else stack.push(name);
      }
      return stack.pop() || null;
    }
    editor.onDidType((ch) => {
      const model = editor.getModel();
      if (!model) return;
      const lang = model.getLanguageId();
      if (!TAG_LANGS.has(lang) || (EX.store && !EX.store.isOn('autotags'))) return;
      const pos = editor.getPosition();
      if (ch === '>') {
        const name = openTagBefore(model, pos, lang);
        if (!name) return;
        const after = model.getValueInRange(new Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column + name.length + 3));
        if (after.startsWith('</' + name)) return;
        editor.executeEdits('autoclose-tag', [{ range: new Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column), text: `</${name}>` }], [new monaco.Selection(pos.lineNumber, pos.column, pos.lineNumber, pos.column)]);
      } else if (ch === '/') {
        const before = model.getValueInRange(new Range(pos.lineNumber, pos.column - 2, pos.lineNumber, pos.column));
        if (before !== '</') return;
        const name = unclosedTag(model, new monaco.Position(pos.lineNumber, pos.column - 2));
        if (!name) return;
        const next = model.getValueInRange(new Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column + 1));
        editor.executeEdits('close-tag', [{ range: new Range(pos.lineNumber, pos.column, pos.lineNumber, pos.column + (next === '>' ? 1 : 0)), text: name + '>' }]);
      }
    });

    /* ================================================================ spotlight: dim everything but the block you are in */
    const dimDeco = editor.createDecorationsCollection([]);
    let spotlight = false;
    try { spotlight = localStorage.getItem('ex.spotlight') === '1'; } catch (_) {}
    function blockAround(model, line) {
      const n = model.getLineCount();
      const isStart = (l) => { const t = model.getLineContent(l); return t.trim() && !/^\s/.test(t) && !/^[)}\]]/.test(t) && !/^(else|elif|except|finally|catch)\b/.test(t); };
      let a = Math.min(line, n);
      while (a > 1 && !isStart(a)) a--;
      let b = a + 1;
      while (b <= n && !isStart(b)) b++;
      b--;
      while (b > a && !model.getLineContent(b).trim()) b--;
      return [a, b];
    }
    function paintSpotlight() {
      const model = editor.getModel();
      if (!spotlight || !model) return dimDeco.clear();
      const [a, b] = blockAround(model, editor.getPosition().lineNumber);
      const ds = [];
      if (a > 1) ds.push({ range: new Range(1, 1, a - 1, model.getLineMaxColumn(a - 1)), options: { inlineClassName: 'ex-dim' } });
      if (b < model.getLineCount()) ds.push({ range: new Range(b + 1, 1, model.getLineCount(), model.getLineMaxColumn(model.getLineCount())), options: { inlineClassName: 'ex-dim' } });
      dimDeco.set(ds);
    }
    const stFocus = document.getElementById('stFocus');
    function setSpotlight(on) {
      spotlight = on;
      try { localStorage.setItem('ex.spotlight', on ? '1' : '0'); } catch (_) {}
      stFocus && stFocus.classList.toggle('on', on);
      document.body.classList.toggle('spotlight', on);
      paintSpotlight();
    }
    editor.onDidChangeCursorPosition(() => spotlight && paintSpotlight());
    editor.onDidChangeModelContent(() => spotlight && paintSpotlight());
    editor.onDidChangeModel(() => spotlight && paintSpotlight());
    stFocus && stFocus.addEventListener('click', () => setSpotlight(!spotlight));
    editor.addAction({ id: 'excalibur.spotlight', label: 'Excalibur: Toggle Spotlight (dim everything but the current block)', keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyMod.Shift | monaco.KeyCode.KeyF], run: () => setSpotlight(!spotlight) });
    setSpotlight(spotlight);

    /* ================================================================ insight: size and complexity of every function */
    const BRANCH = /\b(?:if|elif|for|while|case|catch|except|and|or|when)\b|&&|\|\||\?(?!\?)/g;
    monaco.languages.registerCodeLensProvider('*', {
      provideCodeLenses(model) {
        const lang = model.getLanguageId();
        if (!PARAM_LANGS.has(lang)) return { lenses: [], dispose() {} };
        const text = model.getValue();
        const mask = codeMask(text, lang);
        const codeOnly = text.split('').map((c, i) => (mask[i] || c === '\n' ? c : ' ')).join('');
        const lenses = [];
        for (const sc of functionScopes(text, mask, lang)) {
          if (sc.at < 0 || !sc.name) continue;
          const body = codeOnly.slice(sc.close, sc.to);
          const complexity = 1 + (body.match(BRANCH) || []).length;
          const from = model.getPositionAt(sc.at).lineNumber, to = model.getPositionAt(sc.to).lineNumber;
          const rating = complexity <= 5 ? 'simple' : complexity <= 10 ? 'moderate' : 'complex — consider splitting';
          const p = sc.names.length;
          lenses.push({
            range: new Range(from, 1, from, 1),
            command: { id: 'excalibur.noop', title: `ƒ ${p} param${p === 1 ? '' : 's'}  ·  ${to - from + 1} lines  ·  complexity ${complexity} (${rating})` },
          });
        }
        return { lenses, dispose() {} };
      },
      resolveCodeLens: (_m, lens) => lens,
    });
    const stInsight = document.getElementById('stInsight');
    let insight = false;
    try { insight = localStorage.getItem('ex.insight') === '1'; } catch (_) {}
    function setInsight(on) {
      insight = on;
      try { localStorage.setItem('ex.insight', on ? '1' : '0'); } catch (_) {}
      stInsight && stInsight.classList.toggle('on', on);
      editor.updateOptions({ codeLens: on });
    }
    stInsight && stInsight.addEventListener('click', () => setInsight(!insight));
    setInsight(insight);
  });
})();
