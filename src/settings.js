// Settings: opens as a tab (like VS Code), with categories on the left. Every control applies instantly and is
// remembered through EX.settings; extension-style switches share their state with the Store.
(function () {
  const EX = window.EX;
  const S = EX.settings;
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><circle cx="8" cy="8" r="2.4"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/></svg>';
  const ACCENTS = [['Violet', '#b79cff'], ['Blue', '#7aa2f7'], ['Teal', '#5fd0c2'], ['Green', '#9ece8a'], ['Pink', '#e58aae'], ['Orange', '#f59e7c']];
  let category = 'appearance';
  let query = '';

  const CATS = [
    ['appearance', 'Appearance', '<path d="M8 2a6 6 0 1 0 0 12 6 6 0 0 0 0-12z"/><path d="M8 2v12" /><path d="M8 5.2a2.8 2.8 0 0 1 0 5.6z" fill="currentColor"/>'],
    ['editor', 'Editor', '<path d="M3 3.5h10M3 6.5h7M3 9.5h10M3 12.5h5"/>'],
    ['intellisense', 'IntelliSense', '<path d="M8 2.2 9.4 6l3.8 1.4-3.8 1.4L8 12.6 6.6 8.8 2.8 7.4 6.6 6z"/>'],
    ['terminal', 'Terminal', '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M4.8 6.6 6.8 8 4.8 9.4M8.2 9.6h3"/>'],
    ['general', 'General', '<circle cx="8" cy="8" r="5.6"/><path d="M8 7.2v3.6M8 5.2v.1"/>'],
  ];

  const mk = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };

  /* ---------------------------------------------------------------- controls */
  function seg(opts, value, onPick) {
    const w = mk('div', 'sg-seg');
    opts.forEach(([v, label]) => {
      const b = mk('button', 'sg-seg-b' + (String(v) === String(value) ? ' on' : ''), esc(label));
      b.onclick = () => { w.querySelectorAll('.sg-seg-b').forEach((x) => x.classList.toggle('on', x === b)); onPick(v); };
      w.appendChild(b);
    });
    return w;
  }
  function toggle(value, onPick) {
    const b = mk('button', 'sg-switch' + (value ? ' on' : ''), '<i></i>');
    b.setAttribute('role', 'switch'); b.setAttribute('aria-checked', String(!!value));
    b.onclick = () => { const v = !b.classList.contains('on'); b.classList.toggle('on', v); b.setAttribute('aria-checked', String(v)); onPick(v); };
    return b;
  }
  function slider(min, max, step, value, onPick, unit) {
    const w = mk('div', 'sg-slider');
    const r = mk('input'); r.type = 'range'; r.min = min; r.max = max; r.step = step; r.value = value;
    const o = mk('span', 'sg-val', value + (unit || ''));
    const fill = () => r.style.setProperty('--p', ((r.value - min) / (max - min)) * 100 + '%');
    fill();
    r.oninput = () => { o.textContent = r.value + (unit || ''); fill(); onPick(Number(r.value)); };
    w.append(r, o);
    return w;
  }
  function select(opts, value, onPick) {
    const s = mk('select', 'sg-select');
    opts.forEach(([v, label]) => { const o = mk('option', '', esc(label)); o.value = v; if (v === value) o.selected = true; s.appendChild(o); });
    s.onchange = () => onPick(s.value);
    return s;
  }
  const extSwitch = (id) => toggle(EX.store ? EX.store.isOn(id) : false, (v) => EX.store && EX.store.setExt(id, v));
  const fade = () => { document.documentElement.classList.add('theme-fade'); setTimeout(() => document.documentElement.classList.remove('theme-fade'), 700); };

  /* ---------------------------------------------------------------- appearance: theme preview cards */
  function themeCards() {
    const w = mk('div', 'sg-themes');
    [['dark', 'Dark'], ['light', 'Light'], ['system', 'Match system']].forEach(([id, label]) => {
      const c = mk('button', 'sg-theme' + (S.get('theme') === id ? ' on' : ''), `
        <span class="sg-prev ${id}"><i class="pv-bar"></i><i class="pv-side"></i><i class="pv-l1"></i><i class="pv-l2"></i><i class="pv-l3"></i><i class="pv-l4"></i></span>
        <span class="sg-theme-n">${label}</span>`);
      c.onclick = () => { fade(); S.set('theme', id); w.querySelectorAll('.sg-theme').forEach((x) => x.classList.toggle('on', x === c)); };
      w.appendChild(c);
    });
    return w;
  }
  function accents() {
    const w = mk('div', 'sg-accents');
    ACCENTS.forEach(([n, c]) => {
      const b = mk('button', 'sg-acc' + (S.get('accent').toLowerCase() === c ? ' on' : ''), '<i></i>');
      b.style.setProperty('--c', c); b.title = n;
      b.onclick = () => { fade(); S.set('accent', c); w.querySelectorAll('.sg-acc').forEach((x) => x.classList.toggle('on', x === b)); };
      w.appendChild(b);
    });
    return w;
  }

  /* ---------------------------------------------------------------- the rows of every category */
  function rows() {
    const langs = [['plaintext', 'Plain Text'], ...(EX.LANGS || []).filter((l) => l.id !== 'plaintext').map((l) => [l.id, l.label])].sort((a, b) => (a[0] === 'plaintext' ? -1 : b[0] === 'plaintext' ? 1 : a[1].localeCompare(b[1])));
    return {
      appearance: [
        { t: 'Theme', d: 'Dark is the classic Excalibur look. Light is a soft grey that follows through the whole window.', c: themeCards, wide: true, k: 'theme dark light colour mode system' },
        { t: 'Accent colour', d: 'Buttons, the cursor and highlights.', c: accents, k: 'accent color colour highlight' },
        { t: 'Animations', d: 'Reduced turns off the larger motion effects.', c: () => seg([['full', 'Full'], ['reduced', 'Reduced']], S.get('motion'), (v) => S.set('motion', v)), k: 'animation motion reduce' },
      ],
      editor: [
        { t: 'Font size', d: 'The size of code in the editor.', c: () => slider(10, 24, 1, S.get('fontSize'), (v) => S.set('fontSize', v), ' px'), k: 'font size text' },
        { t: 'Line spacing', d: 'Space between lines.', c: () => seg([[1.4, 'Compact'], [1.67, 'Comfortable'], [2, 'Roomy']], S.get('lineSpacing'), (v) => S.set('lineSpacing', v)), k: 'line height spacing' },
        { t: 'Tab size', d: 'Spaces per indent level.', c: () => seg([[2, '2'], [4, '4'], [8, '8']], S.get('tabSize'), (v) => S.set('tabSize', v)), k: 'tab indent spaces' },
        { t: 'Line numbers', d: '', c: () => seg([['on', 'On'], ['relative', 'Relative'], ['off', 'Off']], S.get('lineNumbers'), (v) => S.set('lineNumbers', v)), k: 'line numbers gutter' },
        { t: 'Cursor style', d: '', c: () => seg([['line', 'Line'], ['block', 'Block'], ['underline', 'Underline']], S.get('cursorStyle'), (v) => S.set('cursorStyle', v)), k: 'cursor caret' },
        { t: 'Font ligatures', d: 'Join characters such as => and !=.', c: () => toggle(S.get('ligatures'), (v) => S.set('ligatures', v)), k: 'ligatures font' },
        { t: 'Word wrap', d: 'Wrap long lines instead of scrolling sideways.', c: () => extSwitch('wrap'), k: 'wrap lines' },
        { t: 'Minimap', d: 'A zoomed-out overview on the right edge.', c: () => extSwitch('minimap'), k: 'minimap overview' },
        { t: 'Rainbow brackets', d: 'Colour matching brackets by depth.', c: () => extSwitch('rainbow'), k: 'bracket pair colour rainbow' },
        { t: 'Show whitespace', d: 'Dots for spaces and arrows for tabs.', c: () => extSwitch('sticky'), k: 'whitespace spaces tabs' },
        { t: 'Smooth caret', d: 'The cursor glides between positions.', c: () => extSwitch('caret'), k: 'caret smooth cursor animation' },
        { t: 'Default language', d: 'The language of a new, empty file.', c: () => select(langs, S.get('defaultLang'), (v) => S.set('defaultLang', v)), k: 'default language new file' },
        { t: 'Auto save', d: 'Save files that already have a name.', c: () => seg([['off', 'Off'], ['afterDelay', 'After a pause'], ['onBlur', 'When the window loses focus']], S.get('autoSave'), (v) => S.set('autoSave', v)), k: 'auto save autosave' },
      ],
      intellisense: [
        { t: 'Suggestions while typing', d: 'Show the completion list as you type.', c: () => toggle(S.get('suggestions'), (v) => S.set('suggestions', v)), k: 'suggestions completion autocomplete' },
        { t: 'Parameter hints', d: 'Show a function\u2019s parameters while you type a call.', c: () => toggle(S.get('parameterHints'), (v) => S.set('parameterHints', v)), k: 'parameter hints signature' },
        { t: 'Hover documentation', d: 'Explain keywords, built-ins and framework names when you hover.', c: () => toggle(S.get('hoverDocs'), (v) => S.set('hoverDocs', v)), k: 'hover documentation docs' },
        { t: 'Error lens', d: 'Show the problem message at the end of the line.', c: () => extSwitch('errorlens'), k: 'error lens problem' },
        { t: 'Parameter colours', d: 'Highlight parameters inside function bodies.', c: () => extSwitch('params'), k: 'parameter colour highlight' },
        { t: 'Auto-close tags', d: 'Close HTML and JSX tags as you type.', c: () => extSwitch('autotags'), k: 'auto close tags html jsx' },
      ],
      terminal: [
        { t: 'Font size', d: '', c: () => slider(9, 22, 1, S.get('termFont'), (v) => S.set('termFont', v), ' px'), k: 'terminal font size' },
        { t: 'Blinking cursor', d: '', c: () => toggle(S.get('termBlink'), (v) => S.set('termBlink', v)), k: 'terminal cursor blink' },
        { t: 'Show the terminal when the editor opens', d: '', c: () => toggle(S.get('termOpen'), (v) => S.set('termOpen', v)), k: 'terminal open startup' },
      ],
      general: [
        { t: 'Check for updates automatically', d: 'Looks at the project\u2019s GitHub releases once a day.', c: () => toggle(S.get('autoUpdates'), (v) => S.set('autoUpdates', v)), k: 'updates automatic check' },
        { t: 'Check for updates now', d: '', c: () => { const b = mk('button', 'sg-btn', 'Check now'); b.onclick = () => EX.checkUpdates(true); return b; }, k: 'updates check now version' },
        { t: 'Welcome tour', d: 'See the introduction and set up your look again.', c: () => { const b = mk('button', 'sg-btn', 'Replay'); b.onclick = () => { try { localStorage.removeItem('ex.welcome'); } catch (_) {} EX.navigate('index.html?welcome=1', { clientX: innerWidth / 2, clientY: innerHeight / 2 }); }; return b; }, k: 'welcome tour onboarding intro' },
        { t: 'Reset all settings', d: 'Puts every setting back to its default. Your files are not touched.', c: () => { const b = mk('button', 'sg-btn danger', 'Reset'); b.onclick = async () => { const r = await EX.modal({ title: 'Reset all settings?', text: 'Theme, editor and terminal settings return to their defaults.', buttons: [{ label: 'Cancel', value: 'x' }, { label: 'Reset', kind: 'primary', value: 'go' }] }); if (r === 'go') { fade(); S.reset(); ['wrap', 'minimap', 'rainbow', 'sticky', 'caret', 'errorlens', 'params', 'autotags'].forEach((id) => EX.store && EX.store.setExt(id, EX.store.extensions.find((e) => e.id === id).def)); EX.tabs.refreshPages(); } }; return b; }, k: 'reset defaults' },
      ],
    };
  }

  /* ---------------------------------------------------------------- the page */
  function render(host) {
    const root = mk('div', 'sg');
    const nav = mk('nav', 'sg-nav');
    const search = mk('input', 'sg-search'); search.placeholder = 'Search settings'; search.spellcheck = false; search.value = query;
    nav.appendChild(search);
    const list = mk('div', 'sg-cats');
    CATS.forEach(([id, label, icon]) => {
      const b = mk('button', 'sg-cat' + (id === category && !query ? ' on' : ''), `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round">${icon}</svg><span>${label}</span>`);
      b.onclick = () => { category = id; query = ''; search.value = ''; paint(); };
      list.appendChild(b);
    });
    nav.appendChild(list);
    const ver = mk('div', 'sg-ver', 'Excalibur');
    try { window.__TAURI__.app.getVersion().then((v) => { ver.textContent = 'Excalibur ' + v; }); } catch (_) {}
    nav.appendChild(ver);
    const main = mk('div', 'sg-main');
    root.append(nav, main);
    host.appendChild(root);

    function paint() {
      const all = rows();
      list.querySelectorAll('.sg-cat').forEach((b, i) => b.classList.toggle('on', !query && CATS[i][0] === category));
      main.replaceChildren();
      const q = query.trim().toLowerCase();
      const groups = q ? CATS.map(([id, label]) => [label, all[id].filter((r) => (r.t + ' ' + r.d + ' ' + r.k).toLowerCase().includes(q))]).filter(([, r]) => r.length) : [[CATS.find((c) => c[0] === category)[1], all[category]]];
      if (!groups.length) main.appendChild(mk('p', 'sg-empty', 'No setting matches \u201c' + esc(query) + '\u201d.'));
      let n = 0;
      groups.forEach(([title, rs]) => {
        main.appendChild(mk('h1', 'sg-h', esc(title)));
        rs.forEach((r) => {
          const row = mk('div', 'sg-row' + (r.wide ? ' wide' : ''));
          row.style.setProperty('--i', n++);
          const t = mk('div', 'sg-t', `<b>${esc(r.t)}</b>${r.d ? `<small>${esc(r.d)}</small>` : ''}`);
          const c = mk('div', 'sg-c'); c.appendChild(r.c());
          row.append(t, c);
          main.appendChild(row);
        });
      });
      if (!q && category === 'general') {
        const about = mk('div', 'sg-about', `<h2>About</h2><p>Excalibur is a free, open source (MIT) code editor built with Tauri, Rust and Monaco. Everything you write stays on your computer.</p><div class="sg-links"><button class="sg-btn" data-u="https://github.com/FrederickBizzardo/Excalibur">GitHub \u2197</button><button class="sg-btn" data-u="https://github.com/FrederickBizzardo/Excalibur/issues/new">Report an issue \u2197</button><button class="sg-btn" data-u="https://github.com/FrederickBizzardo/Excalibur/releases">Releases \u2197</button></div>`);
        about.querySelectorAll('[data-u]').forEach((b) => { b.onclick = () => EX.invoke('open_url', { url: b.dataset.u }, { quiet: true }).catch(() => {}); });
        main.appendChild(about);
      }
    }
    search.oninput = () => { query = search.value; paint(); };
    paint();
  }

  EX.openSettings = (cat) => {
    if (cat) category = cat;
    if (EX.tabs && EX.tabs.openPage) EX.tabs.openPage({ id: 'settings', title: 'Settings', icon: ICON, render });
  };
  document.addEventListener('click', (e) => { if (e.target.closest && e.target.closest('#openSettings')) EX.openSettings(); });
  document.addEventListener('keydown', (e) => { if ((e.metaKey || e.ctrlKey) && e.key === ',') { e.preventDefault(); EX.openSettings(); } }, true);
  if (new URLSearchParams(location.search).get('settings')) setTimeout(() => EX.openSettings(), 1200);
})();
