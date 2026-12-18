// Right-hand Learn panel: built-in lessons (from the Rust knowledge base) and real documentation from each language's
// or framework's official source, rendered with the editor's own syntax colours. Toggle with the top-bar button or ⇧⌘L.
(function () {
  const EX = window.EX;
  const $ = (s, r) => (r || document).querySelector(s);
  const KEY = 'ex.learn';
  const saved = (() => { try { return JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) { return {}; } })();
  const state = { open: !!saved.open, w: saved.w || 380, lesson: null, lang: '' };
  const persist = () => { try { localStorage.setItem(KEY, JSON.stringify({ open: state.open, w: state.w })); } catch (_) {} };
  const panel = $('#assistant');
  if (!panel) return;
  const list = $('#asLessons'), reader = $('#asLesson'), search = $('#asSearch');
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ------------------------------------------------------------ markdown -> html */
  const FENCE = { py: 'python', python3: 'python', rs: 'rust', js: 'javascript', mjs: 'javascript', jsx: 'javascript', node: 'javascript', ts: 'typescript', tsx: 'typescript', sh: 'shell', bash: 'shell', zsh: 'shell', console: 'shell', shell: 'shell', yml: 'yaml', 'c++': 'cpp', cs: 'csharp', vue: 'html', svelte: 'html', toml: 'ini', golang: 'go', rb: 'ruby', kt: 'kotlin', htm: 'html', dockerfile: 'dockerfile', docker: 'dockerfile', pwsh: 'powershell', objc: 'objective-c', md: 'markdown', pycon: 'python', ps1: 'powershell' };
  const fenceLang = (info, fallback) => {
    const t = (info || '').trim().split(/[\s,{:]/)[0].toLowerCase();
    if (!t) return fallback || 'plaintext';
    return FENCE[t] || t;
  };
  function inline(s) {
    return esc(noPromptText(s))
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1')
      .replace(/\[([^\]]+)\]\((https?:[^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, '<a href="#" data-ext="$2">$1</a>')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
      .replace(/(^|[\s(])_([^_\n]+)_(?=[\s).,;:]|$)/g, '$1<i>$2</i>')
      .replace(/(^|[^*\w])\*([^*\n]+)\*/g, '$1<i>$2</i>');
  }
  // Interactive-session transcripts (">>> x" lines with the output underneath) become plain code: prompts are dropped
  // and the printed results turn into "# ->" comments, so the block can be copied and run as it is.
  function stripPrompts(lines) {
    if (!lines.some((l) => /^\s*>>>(\s|$)/.test(l))) return lines;
    return lines.map((l) => {
      let m;
      if ((m = /^(\s*)>>>\s?(.*)$/.exec(l))) return m[1] + m[2];
      if ((m = /^(\s*)\.\.\.\s?(.*)$/.exec(l))) return m[1] + m[2];
      return l.trim() ? '# -> ' + l.trim() : l;
    }).filter((l, i, a) => !(l === '' && a[i - 1] === ''));
  }
  function noPromptText(t) { return t.replace(/`>>>`(\s*(and|or)\s*`\.\.\.`)?/g, 'the interactive prompt').replace(/>>>\s?/g, ''); }
  function md(src, fallbackLang) {
    const out = [];
    const lines = String(src).replace(/\r/g, '').split('\n');
    let i = 0, list = null, para = [], quote = [];
    const closeList = () => { if (list) { out.push(`</${list}>`); list = null; } };
    const flush = () => { if (para.length) { out.push(`<p>${inline(para.join(' '))}</p>`); para = []; } if (quote.length) { out.push(`<blockquote>${inline(quote.join(' '))}</blockquote>`); quote = []; } };
    while (i < lines.length) {
      const l = lines[i];
      const fence = l.match(/^\s*(```+|~~~+)\s*(.*)$/);
      if (fence) {
        flush(); closeList();
        const code = [];
        i++;
        while (i < lines.length && !/^\s*(```+|~~~+)\s*$/.test(lines[i])) code.push(lines[i++]);
        i++;
        const hadPrompts = code.some((c) => /^\s*>>>(\s|$)/.test(c));
        const lang = hadPrompts ? 'python' : fenceLang(fence[2], fallbackLang);
        if (hadPrompts) code.splice(0, code.length, ...stripPrompts(code));
        // `>>>` is not a Python operator (JavaScript and Java use it, so only touch Python blocks)
        if (lang === 'python') code.forEach((c, k) => { if (c.includes('>>>')) code[k] = c.replace(/>>>\s?/g, ''); });
        out.push(`<div class="as-code" data-lang="${esc(lang)}"><div class="as-code-bar"><span>${esc(lang === 'plaintext' ? 'text' : lang)}</span><span class="as-code-act"><button data-act="copy">Copy</button><button data-act="insert">Insert</button></span></div><pre><code>${esc(code.join('\n'))}</code></pre></div>`);
        continue;
      }
      let m;
      if (/^\s*\|.*\|\s*$/.test(l)) {
        flush(); closeList();
        const rows = [];
        while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) { if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())); i++; }
        out.push('<table>' + rows.map((r, k) => '<tr>' + r.map((c) => `<${k ? 'td' : 'th'}>${inline(c)}</${k ? 'td' : 'th'}>`).join('') + '</tr>').join('') + '</table>');
        continue;
      }
      if ((m = l.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/))) { flush(); closeList(); const n = Math.min(5, m[1].length + 2); out.push(`<h${n}>${inline(m[2].replace(/\{#[^}]*\}/g, ''))}</h${n}>`); }
      else if ((m = l.match(/^\s*[-*+]\s+(.*)/))) { flush(); if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul'; } out.push(`<li>${inline(m[1])}</li>`); }
      else if ((m = l.match(/^\s*\d+[.)]\s+(.*)/))) { flush(); if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol'; } out.push(`<li>${inline(m[1])}</li>`); }
      else if ((m = l.match(/^\s*>\s?(.*)/))) { if (para.length) flush(); closeList(); quote.push(m[1]); }
      else if (/^\s*(-{3,}|\*{3,})\s*$/.test(l)) { flush(); closeList(); out.push('<hr>'); }
      else if (!l.trim()) { flush(); closeList(); }
      else if (list && /^\s{2,}\S/.test(l)) { out[out.length - 1] = out[out.length - 1].replace(/<\/li>$/, ' ' + inline(l.trim()) + '</li>'); }
      else { if (quote.length) flush(); closeList(); para.push(l.trim()); }
      i++;
    }
    flush(); closeList();
    return out.join('');
  }
  EX.md = md;
  EX.colorizeCode = (root, lang) => colorize(root, lang);

  /* ------------------------------------------------------------ official sources -> markdown */
  function stripFront(s) { return s.replace(/^---\n[\s\S]*?\n---\n/, ''); }
  function cleanProse(s, host) {
    // work outside code fences only
    const parts = s.split(/(^```[\s\S]*?^```)/m);
    return parts.map((p, k) => {
      if (k % 2) return p;
      return p.replace(/<!--[\s\S]*?-->/g, '').replace(/<\/?[A-Za-z][^>]*>/g, '').replace(/\{\{[^}]*\}\}/g, (m) => {
        const q = /\(\s*"([^"]+)"(?:\s*,\s*"([^"]+)")?/.exec(m);
        return q ? '`' + (q[2] || q[1]).replace(/^.*[.]/, '') + '`' : '';
      }).replace(/\]\((\/[^)]*)\)/g, host ? '](' + host + '$1)' : ']()');
    }).join('');
  }
  function cleanCode(s, kind) {
    return s.replace(/^(```+[^\n]*\n)([\s\S]*?)(^```+\s*$)/gm, (m, a, body, c) => {
      if (kind === 'ts') body = body.split('\n').filter((l) => !/^\s*\/\/\s*(@|\^|---cut)/.test(l) && !/^\s*\/\/\s*\^\?/.test(l)).join('\n');
      if (kind === 'book') body = body.replace(/\{\{#(?:rustdoc_)?include\s+([^}]+)\}\}/g, (x, p) => '// (full listing: ' + p.trim().split('/').slice(-3).join('/') + ')');
      return a + body + c;
    });
  }
  function rstToMd(src) {
    const lines = src.replace(/\r/g, '').split('\n');
    const out = [], levels = [];
    const inl = (s) => s.replace(/``([^`]+)``/g, '`$1`').replace(/:[\w:]+:`([^`]+)`/g, (m, t) => { t = t.replace(/^[~!]/, ''); const mm = /^(.*?)\s*<[^>]+>$/.exec(t); return '`' + (mm ? mm[1] : t).replace(/^.*\./, (x) => x) + '`'; }).replace(/`([^`<]+?)\s*<(https?:[^>]+)>`_+/g, '[$1]($2)').replace(/\|[\w-]+\|/g, '');
    const ind = (l) => l.length - l.trimStart().length;
    const block = (start) => { let j = start; const b = []; while (j < lines.length && (!lines[j].trim() || ind(lines[j]) > 0)) b.push(lines[j++]); while (b.length && !b[b.length - 1].trim()) b.pop(); const base = Math.min(...b.filter((x) => x.trim()).map(ind), 99); return { text: b.map((x) => x.slice(Math.min(base, ind(x)))), next: j }; };
    const underline = /^([=\-~^"'`#*+])\1{2,}\s*$/;
    let i = 0;
    while (i < lines.length) {
      const l = lines[i], nx = lines[i + 1];
      if (underline.test(l) && lines[i + 2] && underline.test(lines[i + 2]) && lines[i + 1].trim()) {
        const ch = l[0] + 'o'; let lv = levels.indexOf(ch); if (lv < 0) { levels.push(ch); lv = levels.length - 1; }
        out.push('#'.repeat(Math.min(lv + 1, 4)) + ' ' + inl(lines[i + 1].trim())); i += 3; continue;
      }
      if (l.trim() && !/^\s/.test(l) && nx && underline.test(nx) && nx.trim().length >= l.trim().length - 1 && !underline.test(l)) {
        const ch = nx[0]; let lv = levels.indexOf(ch); if (lv < 0) { levels.push(ch); lv = levels.length - 1; }
        out.push('#'.repeat(Math.min(lv + 1, 4)) + ' ' + inl(l.trim())); i += 2; continue;
      }
      let m = /^\.\. ([\w-]+)::\s*(.*)$/.exec(l);
      if (m) {
        const b = block(i + 1); i = b.next;
        const name = m[1];
        if (name === 'code-block' || name === 'sourcecode') { const body = b.text.filter((x) => !/^\s*:\w[\w-]*:/.test(x)); while (body.length && !body[0].trim()) body.shift(); out.push('', '```' + (m[2] || 'python'), ...body, '```', ''); }
        else if (/^(note|warning|tip|important|caution|seealso|versionadded|versionchanged|deprecated)$/.test(name)) out.push('', '> **' + name[0].toUpperCase() + name.slice(1) + (m[2] ? ' ' + m[2] : '') + ':** ' + inl(b.text.join(' ').trim()), '');
        continue;
      }
      if (/^\.\. /.test(l) || /^\.\.$/.test(l)) { i = block(i + 1).next; continue; }
      if (/::\s*$/.test(l)) {
        const text = l.trim() === '::' ? '' : l.replace(/\s*::\s*$/, /\s::\s*$/.test(l) ? '' : ':');
        if (text) out.push(inl(text));
        let j = i + 1; while (j < lines.length && !lines[j].trim()) j++;
        if (j < lines.length && ind(lines[j]) > 0 && ind(l) < ind(lines[j])) {
          const b = block(j);
          out.push('', '```' + (/^\s*(>>>|\.\.\.)/.test(b.text[0]) ? 'python' : 'python'), ...b.text, '```', '');
          i = b.next; continue;
        }
        i++; continue;
      }
      out.push(inl(l)); i++;
    }
    return out.join('\n');
  }
  function toMarkdown(raw, kind) {
    if (kind === 'rst') return rstToMd(raw);
    let s = stripFront(raw);
    s = cleanCode(s, kind === 'md' ? 'book' : kind);
    return cleanProse(s, kind === 'mdn' ? 'https://developer.mozilla.org' : '');
  }

  /* ------------------------------------------------------------ colourise code with the editor theme */
  function colorize(root, fallback) {
    if (!window.monaco) return;
    root.querySelectorAll('.as-code').forEach((box) => {
      if (box.dataset.done) return;
      box.dataset.done = '1';
      const codeEl = box.querySelector('code');
      const text = codeEl.textContent;
      let lang = box.dataset.lang;
      if (!monaco.languages.getLanguages().some((l) => l.id === lang)) lang = lang === 'plaintext' ? 'plaintext' : (fallback && monaco.languages.getLanguages().some((l) => l.id === fallback) ? fallback : 'plaintext');
      if (lang === 'plaintext') return;
      EX.safe(() => monaco.editor.colorize(text, lang, { tabSize: 4 }).then((h) => { codeEl.innerHTML = h; }), null, 'colorize');
    });
  }

  /* ------------------------------------------------------------ open / close / resize */
  function apply(animate) {
    panel.dataset.open = String(state.open);
    panel.style.setProperty('--as-w', state.w + 'px');
    document.body.classList.toggle('as-open', state.open);
    const tb = $('#toggleAssistant'); if (tb) tb.setAttribute('aria-pressed', String(state.open));
    persist();
    if (state.open) loadList();
    if (EX.editor) { EX.editor.layout(); if (animate) setTimeout(() => EX.editor.layout(), 560); }
  }
  EX.assistant = {
    toggle(v) { state.open = v === undefined ? !state.open : v; apply(true); },
    show() { state.open = true; apply(true); },
    openLesson(id) { state.open = true; apply(true); openLesson(id); },
  };
  // delegated, so it works however the button is re-rendered, and a failure is reported instead of swallowed
  document.addEventListener('click', (e) => {
    if (!e.target.closest || !e.target.closest('#toggleAssistant')) return;
    try { EX.assistant.toggle(); } catch (err) { EX.toast('Could not open Learn: ' + EX.errText(err), 'error'); }
  });
  $('#asCollapse').addEventListener('click', () => EX.assistant.toggle(false));
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'l') { e.preventDefault(); EX.assistant.toggle(); } }, true);
  const rz = $('#asResizer');
  rz.addEventListener('pointerdown', (e) => {
    e.preventDefault(); rz.setPointerCapture(e.pointerId); document.body.classList.add('resizing'); panel.classList.add('dragging');
    const move = (ev) => { state.w = Math.max(300, Math.min(700, window.innerWidth - ev.clientX)); panel.style.setProperty('--as-w', state.w + 'px'); EX.editor && EX.editor.layout(); };
    const up = () => { rz.removeEventListener('pointermove', move); rz.removeEventListener('pointerup', up); document.body.classList.remove('resizing'); panel.classList.remove('dragging'); persist(); };
    rz.addEventListener('pointermove', move); rz.addEventListener('pointerup', up);
  });
  rz.addEventListener('dblclick', () => { state.w = 380; apply(); });

  /* ------------------------------------------------------------ actions inside the panel */
  const external = (url) => EX.invoke('open_url', { url }, { quiet: false }).catch(() => {});
  panel.addEventListener('click', (e) => {
    const a = e.target.closest('[data-ext]');
    if (a) { e.preventDefault(); external(a.dataset.ext); return; }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const code = b.closest('.as-code').dataset.raw || b.closest('.as-code').querySelector('code').textContent;
    if (b.dataset.act === 'copy') { navigator.clipboard && navigator.clipboard.writeText(code); EX.toast('Copied'); }
    else if (b.dataset.act === 'insert') {
      const ed = EX.editor;
      if (!ed || !EX.tabs.active()) { EX.toast('Open a file first', 'error'); return; }
      ed.executeEdits('learn', [{ range: ed.getSelection(), text: code + '\n', forceMoveMarkers: true }]);
      ed.focus(); EX.toast('Inserted into the editor');
    }
  });
  // keep the plain text of each block for Copy / Insert, since colourising replaces the markup
  const keepRaw = (root) => root.querySelectorAll('.as-code').forEach((b) => { if (!b.dataset.raw) b.dataset.raw = b.querySelector('code').textContent; });

  /* ------------------------------------------------------------ list view */
  let lastKey = '';
  const ctx = () => (EX.editorContext ? EX.editorContext() : { lang: '', framework: '' });
  const row = (cls, attrs, n, title, sub, tag) => `<button class="as-les ${cls}" ${attrs}><span class="n">${n}</span><span class="t"><b>${esc(title)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span>${tag ? `<span class="lv">${esc(tag)}</span>` : ''}</button>`;
  const docsFor = (c) => {
    const ids = [];
    if (c.framework) ids.push(c.framework);
    if (EX.store) EX.store.packs.filter((p) => EX.store.isOn(p.id) && p.langs.includes(c.lang) && !ids.includes(p.id)).forEach((p) => ids.push(p.id));
    ids.push(c.lang);
    return ids.filter((id) => EX.DOCS[id]).map((id) => ({ id, ...EX.DOCS[id] }));
  };
  async function loadList(force) {
    const c = ctx();
    const key = c.lang + '|' + c.framework + '|' + (EX.store ? EX.store.packs.filter((p) => EX.store.isOn(p.id)).length : 0);
    if (!force && key === lastKey && !state.lesson && !search.value) return;
    if (state.lesson && !force) return;
    lastKey = key;
    state.lesson = null; reader.hidden = true; list.hidden = false;
    $('#asLearnLang').textContent = (EX.langLabel && EX.langLabel(c.lang)) || 'General';
    let html = '';
    const sources = docsFor(c);
    sources.forEach((d) => {
      const name = (EX.store && EX.store.packs.find((p) => p.id === d.id) || {}).name || (EX.langLabel && EX.langLabel(d.id)) || d.id;
      html += `<div class="as-sec">OFFICIAL DOCS · ${esc(name).toUpperCase()}</div><div class="as-src-line">${esc(d.source)}</div>`;
      d.pages.forEach(([t, raw, kind, site], i) => { html += row('doc', `data-doc="${esc(d.id)}" data-i="${i}"`, '', t, 'Read here · from ' + d.source, 'official'); });
      d.links.forEach(([t, url]) => { html += row('link', `data-ext="${esc(url)}"`, '↗', t, url.replace(/^https?:\/\//, '').slice(0, 54)); });
    });
    try {
      const cat = await EX.invoke('ai_learn', { lang: c.lang || 'plaintext', framework: c.framework || null }, { quiet: true });
      const sec = (title, arr, plain) => !arr.length ? '' : `<div class="as-sec">${title}</div>` + arr.map((l, i) => row('', `data-lesson="${esc(l.id)}"`, plain ? '' : i + 1, l.title, l.summary, l.level > 1 ? (l.level === 2 ? 'Intermediate' : 'Advanced') : '')).join('');
      html += sec('BUILT-IN LESSONS (OFFLINE)', cat.lessons) + sec('FRAMEWORKS', cat.frameworks, true) + sec('RECIPES AND ERRORS EXPLAINED', cat.reference, true);
    } catch (err) { html += '<p class="as-note">Could not load the built-in lessons: ' + esc(EX.errText(err)) + '</p>'; }
    list.innerHTML = html || '<p class="as-note">Nothing here yet for this language.</p>';
  }

  /* ------------------------------------------------------------ reader */
  function showReader(title, badge, bodyHtml, extraHead) {
    list.hidden = true; reader.hidden = false;
    reader.innerHTML = `<div class="as-rhead"><button class="as-back">← All</button>${extraHead || ''}</div><div class="as-lbody"><div class="as-rtitle">${esc(title)}</div>${badge ? `<div class="as-badge">${badge}</div>` : ''}${bodyHtml}</div>`;
    reader.scrollTop = 0;
    keepRaw(reader); colorize(reader, ctx().lang);
  }
  async function openLesson(id) {
    try {
      const l = await EX.invoke('ai_lesson', { id }, { quiet: true });
      state.lesson = id;
      showReader(l.title, 'Built-in · works offline', md(l.body, l.lang));
    } catch (err) { EX.toast(EX.errText(err), 'error'); }
  }
  async function openDoc(srcId, i) {
    const d = EX.DOCS[srcId]; const [title, raw, kind, site] = d.pages[i];
    state.lesson = 'doc:' + srcId + i;
    const head = `<button class="as-open" data-ext="${esc(site)}">Open on website ↗</button>`;
    showReader(title, `Official · ${esc(d.source)}`, '<div class="as-loading"><span class="dots"><i></i><i></i><i></i></span> Fetching from the official repository…</div>', head);
    const cacheKey = 'ex.doc.' + raw;
    let text = null;
    try { text = localStorage.getItem(cacheKey); } catch (_) {}
    try {
      if (!text) {
        const src = await EX.invoke('doc_fetch', { url: raw }, { quiet: true });
        text = toMarkdown(src, kind);
        try { localStorage.setItem(cacheKey, text); } catch (_) { /* storage full: fine */ }
      }
      if (state.lesson !== 'doc:' + srcId + i) return;
      const lang = (srcId in { react: 1, vue: 1 }) ? 'javascript' : srcId;
      showReader(title, `Official · ${esc(d.source)}`, md(text, lang), head);
    } catch (err) {
      reader.querySelector('.as-lbody').innerHTML += `<p class="as-note">${esc(EX.errText(err))}</p><p><button class="as-open" data-ext="${esc(site)}">Open on website ↗</button></p>`;
      reader.querySelector('.as-loading') && reader.querySelector('.as-loading').remove();
    }
  }
  list.addEventListener('click', (e) => {
    const l = e.target.closest('[data-lesson]'); if (l) return openLesson(l.dataset.lesson);
    const d = e.target.closest('[data-doc]'); if (d) openDoc(d.dataset.doc, +d.dataset.i);
  });
  reader.addEventListener('click', (e) => { if (e.target.closest('.as-back')) { state.lesson = null; reader.hidden = true; list.hidden = false; } });

  let st;
  search.addEventListener('input', (e) => {
    clearTimeout(st);
    const q = e.target.value.trim();
    st = setTimeout(async () => {
      if (!q) { loadList(true); return; }
      const c = ctx();
      try {
        const hits = await EX.invoke('ai_search', { query: q, lang: c.lang || '', framework: c.framework || null }, { quiet: true });
        state.lesson = null; reader.hidden = true; list.hidden = false;
        const ql = q.toLowerCase();
        const docs = docsFor(c).flatMap((d) => [...d.pages.map(([t], i) => ({ t, d, i })).filter((x) => x.t.toLowerCase().includes(ql)).map((x) => row('doc', `data-doc="${esc(x.d.id)}" data-i="${x.i}"`, '', x.t, 'Official docs', 'official')), ...d.links.filter(([t]) => t.toLowerCase().includes(ql)).map(([t, url]) => row('link', `data-ext="${esc(url)}"`, '↗', t, url.replace(/^https?:\/\//, '').slice(0, 54)))]);
        list.innerHTML = docs.join('') + hits.map((h) => row('', `data-lesson="${esc(h.id)}"`, '', h.title, (h.kind === 'error' ? 'Error explained' : h.kind === 'snippet' ? 'Recipe' : 'Lesson') + ' · ' + h.lang)).join('') || '<p class="as-note">No match. Try another word.</p>';
      } catch (err) { list.innerHTML = '<p class="as-note">' + esc(EX.errText(err)) + '</p>'; }
    }, 180);
  });
  document.addEventListener('ex-lang', () => { if (state.open && !search.value && !state.lesson) loadList(); });
  apply(false);
})();
