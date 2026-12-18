// Shared runtime for every page: Tauri API wrappers, page transitions, toasts, context menus, modals.
(function () {
  const EX = (window.EX = window.EX || {});
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const EASE_IO = 'cubic-bezier(.76,0,.24,1)';
  const EASE_OUT = 'cubic-bezier(.16,1,.3,1)';
  // macOS draws the window buttons over our own top bar (no separate title bar): leave room for them and let the bar drag the window
  try { if (/Mac/i.test(navigator.platform) && window.__TAURI__) document.documentElement.classList.add('mac'); } catch (_) {}
  document.addEventListener('DOMContentLoaded', () => { ['#topbar', '#tabs', '.tb-right'].forEach((s) => { const e = document.querySelector(s); if (e) e.setAttribute('data-tauri-drag-region', ''); }); });
  EX.reduce = reduce; // (the Settings "Reduced" choice is applied through html[data-motion] and EX.settings.get('motion'))

  /* ---------------------------------------------------------------- settings and theme (shared by every page) */
  const SETTINGS_KEY = 'ex.settings';
  const DEFAULTS = {
    theme: 'dark', accent: '#b79cff', motion: 'full',
    fontSize: 12, lineSpacing: 1.67, lineNumbers: 'on', tabSize: 4, cursorStyle: 'line', ligatures: true, autoSave: 'off', formatOnSave: false, defaultLang: 'plaintext',
    suggestions: true, parameterHints: true, hoverDocs: true,
    termFont: 12, termBlink: true, termOpen: true,
    autoUpdates: true,
  };
  let settings = { ...DEFAULTS };
  try { settings = { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') }; } catch (_) {}
  const listeners = new Set();
  const saveSettings = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch (_) {} };
  const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  function lightInk(hex) { // the same accent, deepened so it reads as text on a light background
    let [r, g, b] = hex2rgb(hex).map((v) => v / 255);
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
    let h = 0, sat = 0;
    if (d) {
      sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
      h = mx === r ? ((g - b) / d + (g < b ? 6 : 0)) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
      h /= 6;
    }
    const l2 = Math.min(0.55, Math.max(0.34, 0.54 - 0.45 * (l - 0.55)));
    sat = Math.min(1, sat * 0.72);
    const q = l2 < 0.5 ? l2 * (1 + sat) : l2 + sat - l2 * sat, p = 2 * l2 - q;
    const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
    return '#' + [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  }
  const ACCENT_FAMILY = [["--kt1d1630","#1d1630","#1d1630"],["--kc8b2ff","#c8b2ff","#c8b2ff"],["--kb79cff","#b79cff","#b79cff"],["--ktb79cff","#b79cff","#491eba"],["--ka58aef","#a58aef","#a58aef"],["--kbda4ff","#bda4ff","#bda4ff"],["--ktcdbbff","#cdbbff","#431cae"],["--ktcfc2ff","#cfc2ff","#3b1cac"],["--kd6b8ff","#d6b8ff","#d6b8ff"],["--k8a5cf6","#8a5cf6","#8a5cf6"],["--k3b2a7a","#3b2a7a","#3b2a7a"],["--kte6c9ff","#e6c9ff","#671ba9"],["--kta98bff","#a98bff","#491fc1"],["--ktc9b3ff","#c9b3ff","#481db1"],["--k7a5cc8","#7a5cc8","#7a5cc8"],["--k9d75ff","#9d75ff","#9d75ff"],["--k5b4399","#5b4399","#5b4399"],["--ktd6c4ff","#d6c4ff","#471cab"],["--kte8d9ff","#e8d9ff","#501aa3"]];
  const systemLight = () => !!(window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
  // In "match system" mode the OS theme is read from the window itself: forcing the window to a theme also changes what
  // matchMedia reports, so matchMedia alone would just echo our own choice back.
  let osTheme = systemLight() ? 'light' : 'dark';
  const effectiveTheme = () => (settings.theme === 'system' ? osTheme : settings.theme === 'light' ? 'light' : 'dark');
  const hslOf = (hex) => { const [r, g, b] = hex2rgb(hex).map((v) => v / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; let h = 0, s = 0; if (d) { s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; } return [h, s, l]; };
  const hexOf = (h, s, l) => { h = ((h % 360) + 360) % 360 / 360; const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; }; return '#' + [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join(''); };
  // Every purple tint in the stylesheet (text, borders, glows) is a variable; an accent change rotates all of them to the
  // new hue, keeping each one's own lightness, so the whole app follows rather than just the buttons.
  function paintAccent(t) {
    const root = document.documentElement;
    const a = (settings.accent || DEFAULTS.accent).toLowerCase();
    const names = ['--accent', ...ACCENT_FAMILY.map((f) => f[0])];
    if (a === DEFAULTS.accent) { names.forEach((n) => root.style.removeProperty(n)); root.style.removeProperty('--accent-rgb'); return; }
    const shift = hslOf(a)[0] - hslOf(DEFAULTS.accent)[0];
    root.style.setProperty('--accent', a);
    ACCENT_FAMILY.forEach(([name, dark, light]) => {
      if (name === '--kb79cff') { root.style.setProperty(name, a); return; }
      if (name === '--ktb79cff') { root.style.setProperty(name, t === 'light' ? lightInk(a) : a); return; }
      const [h, s, l] = hslOf(t === 'light' ? light : dark);
      root.style.setProperty(name, hexOf(h + shift, s, l));
    });
  }
  function applyTheme() {
    const t = effectiveTheme();
    const root = document.documentElement;
    root.dataset.theme = t;
    root.dataset.motion = settings.motion;
    paintAccent(t);
    try {
      const w = window.__TAURI__ && window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow();
      if (w) w.setTheme(settings.theme === 'system' ? null : t).then(() => (settings.theme === 'system' ? w.theme().then((x) => { if (x && x !== osTheme) { osTheme = x; applyTheme(); } }) : null)).catch(() => {});
    } catch (_) {}
    document.dispatchEvent(new CustomEvent('ex-theme', { detail: t }));
  }
  // follow the Mac when it switches between light and dark while "match system" is on
  try {
    const w = window.__TAURI__ && window.__TAURI__.window && window.__TAURI__.window.getCurrentWindow();
    if (w && w.onThemeChanged) w.onThemeChanged((e) => { osTheme = e.payload === 'light' ? 'light' : 'dark'; if (settings.theme === 'system') applyTheme(); });
  } catch (_) {}
  EX.settings = {
    defaults: DEFAULTS,
    get: (k) => settings[k],
    all: () => ({ ...settings }),
    set(k, v) {
      if (typeof k === 'object') Object.assign(settings, k); else settings[k] = v;
      saveSettings();
      if (typeof k === 'object' || ['theme', 'accent', 'motion'].includes(k)) applyTheme();
      listeners.forEach((f) => { try { f(k, v); } catch (_) {} });
    },
    reset() { settings = { ...DEFAULTS }; saveSettings(); applyTheme(); listeners.forEach((f) => { try { f('*'); } catch (_) {} }); },
    onChange: (f) => { listeners.add(f); return () => listeners.delete(f); },
    theme: effectiveTheme,
    applyTheme,
  };
  EX.theme = effectiveTheme;
  EX.accentInk = lightInk;
  applyTheme();
  try { if (!(window.__TAURI__ && window.__TAURI__.window)) matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => { osTheme = systemLight() ? 'light' : 'dark'; if (settings.theme === 'system') applyTheme(); }); } catch (_) {}

  /* ---------------------------------------------------------------- Tauri API (read lazily) */
  // Every backend call goes through here: failures become readable messages (and a toast unless the caller handles it)
  // instead of silent unhandled rejections.
  EX.errText = (e) => {
    if (e == null) return 'Unknown error';
    if (typeof e === 'string') return e;
    return e.message || (e.toString && e.toString() !== '[object Object]' ? e.toString() : JSON.stringify(e));
  };
  EX.invoke = async (cmd, args, opts) => {
    try {
      if (!window.__TAURI__) throw new Error('This feature needs the desktop app');
      return await window.__TAURI__.core.invoke(cmd, args);
    } catch (e) {
      const err = new Error(EX.errText(e));
      err.command = cmd;
      err.toString = () => err.message; // callers print errors with String(err) / string concatenation
      console.warn('[Excalibur] ' + cmd + ' failed:', err.message);
      throw err; // callers decide; anything nobody catches is reported once by the global handler
    }
  };
  // Run anything that must never take the editor down: logs, optionally toasts, and returns a fallback.
  EX.safe = (fn, fallback, label) => {
    try {
      const r = fn();
      return r && typeof r.then === 'function' ? r.catch((e) => { console.error('[Excalibur] ' + (label || 'task') + ':', e); return fallback; }) : r;
    } catch (e) { console.error('[Excalibur] ' + (label || 'task') + ':', e); return fallback; }
  };
  let lastErr = '', lastAt = 0;
  const report = (e, where) => {
    const msg = EX.errText(e && e.reason !== undefined ? e.reason : e && e.error ? e.error : e);
    console.error('[Excalibur] ' + where + ':', msg);
    if (e && (e.handled || (e.reason && e.reason.handled))) return;
    if (/ResizeObserver|Script error|Canceled|cancelled/i.test(msg)) return;
    const now = Date.now();
    if (msg === lastErr && now - lastAt < 4000) return;
    lastErr = msg; lastAt = now;
    try { EX.toast('Something went wrong: ' + msg.slice(0, 140), 'error'); } catch (_) {}
  };
  window.addEventListener('error', (e) => report(e, 'error'));
  window.addEventListener('unhandledrejection', (e) => { report(e, 'unhandled rejection'); e.preventDefault(); });
  EX.fs = {
    readDir: (path) => EX.invoke('fs_read_dir', { path }),
    readFile: (path) => EX.invoke('fs_read_file', { path }),
    writeFile: (path, content) => EX.invoke('fs_write_file', { path, content }),
    createFile: (path) => EX.invoke('fs_create_file', { path }),
    createDir: (path) => EX.invoke('fs_create_dir', { path }),
    rename: (from, to) => EX.invoke('fs_rename', { from, to }),
    remove: (path) => EX.invoke('fs_delete', { path }),
    duplicate: (path) => EX.invoke('fs_duplicate', { path }),
    reveal: (path) => EX.invoke('fs_reveal', { path }),
  };
  EX.dialog = {
    pickFolder: () => window.__TAURI__.dialog.open({ directory: true, multiple: false }),
    saveAs: (defaultPath) => window.__TAURI__.dialog.save({ defaultPath }),
  };

  /* ---------------------------------------------------------------- path helpers */
  const sepOf = (p) => (p.includes('\\') && !p.includes('/') ? '\\' : '/');
  EX.path = {
    sep: sepOf,
    join: (a, b) => a.replace(/[\\/]+$/, '') + sepOf(a) + b,
    dirname: (p) => p.replace(/[\\/][^\\/]*$/, '') || sepOf(p),
    basename: (p) => p.split(/[\\/]/).filter(Boolean).pop() || p,
    ext: (p) => {
      const b = EX.path.basename(p);
      const i = b.lastIndexOf('.');
      return i > 0 ? b.slice(i + 1).toLowerCase() : '';
    },
    relative: (root, p) => (root && p.startsWith(root) ? p.slice(root.length).replace(/^[\\/]/, '') : p),
  };

  /* ---------------------------------------------------------------- tiny DOM helper */
  EX.el = (tag, cls, html) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };
  EX.esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------------------------------------------------------------- page transitions */
  function overlay() {
    let o = document.getElementById('pt');
    if (!o) {
      o = EX.el('div', '', '<span class="pt-word">EXCALIBUR</span><span class="pt-bar"></span>');
      o.id = 'pt';
      document.body.appendChild(o);
    }
    return o;
  }

  async function enter() {
    const root = document.documentElement;
    if (!root.classList.contains('pt-cover')) return document.body.classList.add('is-ready');
    const o = overlay();
    root.classList.remove('pt-cover');
    if (reduce) { o.remove(); return document.body.classList.add('is-ready'); }
    const word = o.querySelector('.pt-word');
    const bar = o.querySelector('.pt-bar');
    word.animate(
      [{ opacity: 1, letterSpacing: '.5em', filter: 'blur(0)' }, { opacity: 0, letterSpacing: '1.1em', filter: 'blur(6px)' }],
      { duration: 380, easing: EASE_OUT, fill: 'forwards' }
    );
    await bar.animate([{ transform: 'scaleX(1)', transformOrigin: 'right' }, { transform: 'scaleX(0)', transformOrigin: 'right' }],
      { duration: 380, easing: EASE_IO, fill: 'forwards' }).finished;
    document.body.classList.add('is-ready');
    await o.animate([{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 100% 0)' }],
      { duration: 760, easing: EASE_IO, fill: 'forwards' }).finished;
    o.remove();
  }

  EX.navigate = async function (url, ev) {
    if (EX._leaving) return;
    EX._leaving = true;
    if (reduce) { location.href = url; return; }
    const x = ev && ev.clientX != null ? ev.clientX : innerWidth / 2;
    const y = ev && ev.clientY != null ? ev.clientY : innerHeight / 2;
    const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const o = overlay();
    o.classList.add('leaving');
    const word = o.querySelector('.pt-word');
    const bar = o.querySelector('.pt-bar');
    await o.animate(
      [{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${r}px at ${x}px ${y}px)` }],
      { duration: 640, easing: EASE_IO, fill: 'forwards' }
    ).finished;
    word.animate(
      [{ opacity: 0, letterSpacing: '1.1em', filter: 'blur(6px)' }, { opacity: 1, letterSpacing: '.5em', filter: 'blur(0)' }],
      { duration: 260, easing: EASE_OUT, fill: 'forwards' }
    );
    bar.animate([{ transform: 'scaleX(0)', transformOrigin: 'left' }, { transform: 'scaleX(1)', transformOrigin: 'left' }],
      { duration: 300, easing: EASE_IO, fill: 'forwards' });
    await new Promise((r2) => setTimeout(r2, 240));
    try { sessionStorage.setItem('pt', '1'); } catch (_) {}
    location.href = url;
  };

  document.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-nav]');
    if (!t || e.defaultPrevented) return;
    e.preventDefault();
    const at = { clientX: e.clientX, clientY: e.clientY };
    // pages can veto leaving (e.g. unsaved changes → ask to save first)
    if (EX.leaveGuard && !(await EX.leaveGuard())) return;
    EX.navigate(t.dataset.nav, at);
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) { EX._leaving = false; document.getElementById('pt')?.remove(); document.body.classList.add('is-ready'); }
  });

  /* ---------------------------------------------------------------- magnetic buttons + spotlight */
  function pointerFx() {
    if (reduce) return;
    document.addEventListener('pointermove', (e) => {
      document.documentElement.style.setProperty('--mx', e.clientX + 'px');
      document.documentElement.style.setProperty('--my', e.clientY + 'px');
      document.querySelectorAll('[data-magnetic]').forEach((b) => {
        const r = b.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height / 2);
        const d = Math.hypot(dx, dy);
        const pull = Math.max(0, 1 - d / 110);
        b.style.setProperty('--tx', (dx * 0.18 * pull).toFixed(1) + 'px');
        b.style.setProperty('--ty', (dy * 0.28 * pull).toFixed(1) + 'px');
      });
    }, { passive: true });
  }

  /* ---------------------------------------------------------------- split text for letter reveals */
  function splitText() {
    document.querySelectorAll('[data-split]').forEach((n) => {
      const text = n.textContent;
      n.setAttribute('aria-label', text);
      n.textContent = '';
      [...text].forEach((ch, i) => {
        const s = EX.el('span', 'ch');
        s.setAttribute('aria-hidden', 'true');
        s.style.setProperty('--i', i);
        s.textContent = ch === ' ' ? ' ' : ch;
        n.appendChild(s);
      });
    });
  }

  /* ---------------------------------------------------------------- recent projects / files (newest first, at most 4) */
  EX.recent = {
    max: 4,
    read() {
      try {
        const l = JSON.parse(localStorage.getItem('ex.recent')) || [];
        return l.map((x) => (typeof x === 'string' ? { path: x, kind: 'folder' } : x)).filter((x) => x && x.path).slice(0, 4);
      } catch (_) { return []; }
    },
    push(path, kind) {
      if (!path) return;
      try {
        const l = EX.recent.read().filter((x) => x.path !== path);
        localStorage.setItem('ex.recent', JSON.stringify([{ path, kind: kind || 'folder' }, ...l].slice(0, 4)));
      } catch (_) {}
    },
  };

  /* ---------------------------------------------------------------- toasts */
  EX.toast = function (msg, kind) {
    let box = document.getElementById('toasts');
    if (!box) { box = EX.el('div'); box.id = 'toasts'; document.body.appendChild(box); }
    const t = EX.el('div', 'toast ' + (kind || ''), '<span class="toast-dot"></span><span>' + EX.esc(msg) + '</span>');
    box.appendChild(t);
    const done = () => { t.classList.add('out'); setTimeout(() => t.remove(), 360); };
    setTimeout(done, kind === 'error' ? 4200 : 2400);
    t.addEventListener('click', done);
  };

  /* ---------------------------------------------------------------- context menu */
  let menuEl = null;
  EX.closeMenu = function () {
    if (!menuEl) return;
    const m = menuEl;
    menuEl = null;
    m.classList.add('out');
    setTimeout(() => m.remove(), 140);
  };
  EX.menu = function (x, y, items) {
    EX.closeMenu();
    const m = EX.el('div', 'ctx');
    let i = 0;
    items.forEach((it) => {
      if (it.sep) return m.appendChild(EX.el('div', 'ctx-sep'));
      const b = EX.el('button', 'ctx-item' + (it.danger ? ' danger' : ''),
        '<span class="ctx-label">' + EX.esc(it.label) + '</span>' + (it.kbd ? '<span class="ctx-kbd">' + EX.esc(it.kbd) + '</span>' : ''));
      b.style.setProperty('--i', i++);
      b.addEventListener('click', () => { EX.closeMenu(); setTimeout(it.action, 0); });
      m.appendChild(b);
    });
    document.body.appendChild(m);
    const w = m.offsetWidth, h = m.offsetHeight;
    const px = Math.min(x, innerWidth - w - 8), py = Math.min(y, innerHeight - h - 8);
    m.style.left = Math.max(8, px) + 'px';
    m.style.top = Math.max(8, py) + 'px';
    m.style.transformOrigin = `${x > px ? '100%' : '0'} ${y > py ? '100%' : '0'}`;
    menuEl = m;
  };
  document.addEventListener('pointerdown', (e) => { if (menuEl && !menuEl.contains(e.target)) EX.closeMenu(); }, true);
  window.addEventListener('blur', EX.closeMenu);
  window.addEventListener('resize', EX.closeMenu);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') EX.closeMenu(); });

  /* ---------------------------------------------------------------- modal */
  EX.modal = function ({ title, text, buttons }) {
    return new Promise((resolve) => {
      const back = EX.el('div', 'modal-back');
      const box = EX.el('div', 'modal', '<h3>' + EX.esc(title) + '</h3><p>' + EX.esc(text) + '</p><div class="modal-actions"></div>');
      const actions = box.querySelector('.modal-actions');
      const close = (v) => {
        document.removeEventListener('keydown', onKey, true);
        back.classList.add('out');
        setTimeout(() => back.remove(), 200);
        resolve(v);
      };
      const onKey = (e) => {
        if (e.key === 'Escape') { e.stopPropagation(); close(undefined); }
      };
      buttons.forEach((b, i) => {
        const btn = EX.el('button', 'modal-btn ' + (b.kind || ''), EX.esc(b.label));
        btn.addEventListener('click', () => close(b.value));
        actions.appendChild(btn);
        if (i === buttons.length - 1) setTimeout(() => btn.focus(), 30);
      });
      back.addEventListener('pointerdown', (e) => { if (e.target === back) close(undefined); });
      document.addEventListener('keydown', onKey, true);
      back.appendChild(box);
      document.body.appendChild(back);
    });
  };


  /* ---------------------------------------------------------------- run requirements checklist */
  // plan = { ok, label, found: [{name,path,version}], missing: [{name,why,install:[cmd],url}] }
  // resolves to 'retry' (user pressed Check Again) or undefined
  EX.requirements = function (plan) {
    return new Promise((resolve) => {
      const back = EX.el('div', 'modal-back');
      const box = EX.el('div', 'modal wide');
      const bad = plan.missing.length;
      box.innerHTML =
        '<h3>' + EX.esc(plan.ok ? 'Ready to run ' + plan.label : bad === 1 && plan.found.length === 0 ? 'Install this to run ' + plan.label : 'Missing tools for ' + plan.label) + '</h3>' +
        '<p>' + EX.esc(plan.ok
          ? 'Everything ' + plan.label + ' needs is installed.'
          : 'Excalibur checked this computer before running anything. Install what is marked below, then press Check Again.') + '</p>' +
        '<ul class="req"></ul><div class="modal-actions"></div>';
      const list = box.querySelector('.req');
      plan.found.forEach((f) => {
        const li = EX.el('li', 'ok', '<i></i><div><b>' + EX.esc(f.name) + '</b><span>' + EX.esc(f.version) + '</span><em>' + EX.esc(f.path) + '</em></div>');
        list.appendChild(li);
      });
      plan.missing.forEach((m) => {
        const li = EX.el('li', 'miss', '<i></i><div><b>' + EX.esc(m.name) + '</b><span>' + EX.esc(m.why) + '</span></div>');
        const d = li.querySelector('div');
        m.install.forEach((cmd) => {
          const row = EX.el('div', 'inst', '<code>' + EX.esc(cmd) + '</code><button type="button" title="Copy">Copy</button>');
          row.querySelector('button').addEventListener('click', async (e) => {
            try { await navigator.clipboard.writeText(cmd); e.target.textContent = 'Copied'; setTimeout(() => (e.target.textContent = 'Copy'), 1200); } catch (_) {}
          });
          d.appendChild(row);
        });
        if (m.url) d.appendChild(EX.el('em', '', 'or download from ' + EX.esc(m.url)));
        list.appendChild(li);
      });
      const actions = box.querySelector('.modal-actions');
      const close = (v) => {
        document.removeEventListener('keydown', onKey, true);
        back.classList.add('out');
        setTimeout(() => back.remove(), 200);
        resolve(v);
      };
      const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(undefined); } };
      const done = EX.el('button', 'modal-btn' + (plan.ok ? ' primary' : ''), plan.ok ? 'OK' : 'Close');
      done.addEventListener('click', () => close(undefined));
      actions.appendChild(done);
      if (!plan.ok) {
        const again = EX.el('button', 'modal-btn primary', 'Check Again');
        again.addEventListener('click', () => close('retry'));
        actions.appendChild(again);
      }
      back.addEventListener('pointerdown', (e) => { if (e.target === back) close(undefined); });
      document.addEventListener('keydown', onKey, true);
      back.appendChild(box);
      document.body.appendChild(back);
      setTimeout(() => (plan.ok ? done : actions.lastChild).focus(), 40);
    });
  };

  /* ---------------------------------------------------------------- text prompt (inputs in a modal) */
  // fields: [{ name, label, value, placeholder, multiline, required }] → resolves to { name: value } or null
  EX.prompt = function ({ title, text, fields, ok }) {
    return new Promise((resolve) => {
      const back = EX.el('div', 'modal-back');
      const box = EX.el('form', 'modal', '<h3>' + EX.esc(title) + '</h3>' + (text ? '<p>' + EX.esc(text) + '</p>' : '') + '<div class="fields"></div><div class="modal-actions"></div>');
      const holder = box.querySelector('.fields');
      const inputs = fields.map((f) => {
        const wrap = EX.el('label', 'field', '<span>' + EX.esc(f.label) + '</span>');
        const input = EX.el(f.multiline ? 'textarea' : 'input');
        input.name = f.name;
        input.value = f.value || '';
        input.placeholder = f.placeholder || '';
        input.spellcheck = false;
        if (f.multiline) input.rows = 3;
        wrap.appendChild(input);
        holder.appendChild(wrap);
        return [f, input];
      });
      const actions = box.querySelector('.modal-actions');
      const cancel = EX.el('button', 'modal-btn', 'Cancel');
      cancel.type = 'button';
      const submit = EX.el('button', 'modal-btn primary', EX.esc(ok || 'OK'));
      submit.type = 'submit';
      actions.append(cancel, submit);
      const close = (v) => {
        document.removeEventListener('keydown', onKey, true);
        back.classList.add('out');
        setTimeout(() => back.remove(), 200);
        resolve(v);
      };
      const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(null); } };
      box.addEventListener('submit', (e) => {
        e.preventDefault();
        const bad = inputs.find(([f, i]) => f.required !== false && !i.value.trim());
        if (bad) { bad[1].classList.add('bad'); bad[1].focus(); setTimeout(() => bad[1].classList.remove('bad'), 500); return; }
        const out = {};
        inputs.forEach(([f, i]) => { out[f.name] = i.value.trim(); });
        close(out);
      });
      box.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) box.requestSubmit();
      });
      cancel.addEventListener('click', () => close(null));
      back.addEventListener('pointerdown', (e) => { if (e.target === back) close(null); });
      document.addEventListener('keydown', onKey, true);
      back.appendChild(box);
      document.body.appendChild(back);
      setTimeout(() => inputs[0] && inputs[0][1].focus(), 40);
    });
  };

  /* ---------------------------------------------------------------- busy pill (long-running work) */
  EX.busy = function (text) {
    const pill = EX.el('div', 'busy', '<span class="spin"></span><span>' + EX.esc(text) + '</span>');
    document.body.appendChild(pill);
    return () => { pill.classList.add('out'); setTimeout(() => pill.remove(), 300); };
  };

  /* ---------------------------------------------------------------- updates (checks the project's GitHub releases) */
  // Downloads the new version, checks it, and swaps it in after a restart, all inside the app.
  EX.installUpdate = async function (r) {
    const box = EX.el('div', 'upd', '<div class="upd-card"><div class="upd-t">Updating Excalibur</div><div class="upd-s">Starting\u2026</div><div class="upd-bar"><i></i></div><div class="upd-x"></div></div>');
    document.body.appendChild(box);
    requestAnimationFrame(() => box.classList.add('on'));
    const bar = box.querySelector('.upd-bar i'), sub = box.querySelector('.upd-s'), extra = box.querySelector('.upd-x');
    let off = null;
    const close = () => { box.classList.remove('on'); setTimeout(() => box.remove(), 400); if (off) off(); };
    try { off = await window.__TAURI__.event.listen('update-progress', (e) => { const p = e.payload; sub.textContent = p.text + (p.phase === 'download' ? ' \u2014 ' + p.percent + '%' : '\u2026'); bar.style.width = (p.phase === 'download' ? p.percent * 0.8 : p.phase === 'verify' ? 85 : p.phase === 'prepare' ? 92 : 100) + '%'; }); } catch (_) {}
    try {
      await EX.invoke('update_download', { url: r.asset_url, sha256: r.sha256, size: r.asset_size });
      sub.textContent = 'Ready to install ' + r.latest;
      const ok = EX.tabs && EX.tabs.guardDirty ? await EX.tabs.guardDirty() : true; // offers to save open work first
      if (!ok) { sub.textContent = 'Update downloaded. Choose Check for Updates again when you are ready to restart.'; setTimeout(close, 3500); return; }
      sub.textContent = 'Restarting Excalibur\u2026';
      await EX.invoke('update_apply');
    } catch (err) {
      sub.textContent = 'The update could not be installed.';
      extra.innerHTML = '<p>' + EX.esc(EX.errText(err)) + '</p><div class="upd-btns"><button class="upd-b" data-a="web">Open the releases page</button><button class="upd-b" data-a="x">Close</button></div>';
      box.classList.add('err');
      extra.querySelector('[data-a="x"]').onclick = close;
      extra.querySelector('[data-a="web"]').onclick = () => { EX.invoke('open_url', { url: r.url }, { quiet: true }).catch(() => {}); close(); };
    }
  };
  EX.checkUpdates = async function (manual) {
    if (!window.__TAURI__) return;
    try {
      const r = await EX.invoke('update_check', {}, { quiet: true });
      try { localStorage.setItem('ex.update.checked', String(Date.now())); } catch (_) {}
      if (r.available) {
        const skip = (() => { try { return localStorage.getItem('ex.update.skip'); } catch (_) { return null; } })();
        if (!manual && skip === r.latest) return;
        const notes = (r.notes || '').replace(/[#*`]/g, '').replace(/\s+/g, ' ').slice(0, 240);
        const choice = await EX.modal({
          title: 'Excalibur ' + r.latest + ' is available',
          text: 'You have ' + r.current + '.' + (notes ? ' ' + notes + '\u2026' : '') + (r.can_install ? ' Excalibur can download, check and install it for you, then restart.' : ' Download the new version from the releases page, then replace the app.'),
          buttons: [{ label: 'Skip this version', value: 'skip' }, { label: 'Later', value: 'later' }, { label: r.can_install ? 'Install and restart' : 'Download', kind: 'primary', value: 'get' }],
        });
        if (choice === 'get') { if (r.can_install) EX.installUpdate(r); else EX.invoke('open_url', { url: r.url }, { quiet: true }); }
        else if (choice === 'skip') { try { localStorage.setItem('ex.update.skip', r.latest); } catch (_) {} }
      } else if (manual) {
        EX.toast(r.published ? 'Excalibur ' + r.current + ' is the latest version' : 'You are on ' + r.current + ' \u2014 no newer release has been published yet');
      }
    } catch (err) { if (manual) EX.toast(EX.errText(err), 'error'); }
  };
  // quietly look once a day
  window.addEventListener('load', () => {
    let last = 0; try { last = +localStorage.getItem('ex.update.checked') || 0; } catch (_) {}
    if (window.__TAURI__ && EX.settings.get('autoUpdates') && Date.now() - last > 864e5) setTimeout(() => EX.checkUpdates(false), 6000);
  });

  /* ---------------------------------------------------------------- native menu events */
  // The Rust side emits `menu-action` with the item id; pages register what each id does.
  EX.onMenu = function (handler) {
    const t = window.__TAURI__;
    if (t && t.event) t.event.listen('menu-action', (e) => handler(e.payload));
  };
  EX.nativeMenu = !!window.__TAURI__;


  /* ---------------------------------------------------------------- clone a repository (any page) */
  EX.cloneRepo = async function () {
    const v = await EX.prompt({ title: 'Clone repository', text: 'Paste the repository URL, then pick the folder to clone into.', fields: [{ name: 'url', label: 'Repository URL', placeholder: 'https://github.com/user/repo.git' }], ok: 'Choose Folder…' });
    if (!v || v.url.startsWith('-')) return null;
    let parent;
    try { parent = await EX.dialog.pickFolder(); } catch (_) { return null; }
    if (!parent) return null;
    const name = v.url.replace(/[\\/]+$/, '').split(/[\\/:]/).pop().replace(/\.git$/, '') || 'repository';
    const done = EX.busy('Cloning ' + name + '…');
    try {
      const r = await EX.invoke('git_exec', { cwd: parent, args: ['clone', '--', v.url, name], stdin: null });
      if (r.code !== 0) throw new Error((r.stderr || r.stdout || 'git clone failed').trim());
      EX.toast('Cloned ' + name);
      return EX.path.join(parent, name);
    } catch (e) {
      EX.toast('Clone failed\n' + String(e && e.message ? e.message : e).split('\n').slice(0, 4).join('\n'), 'error');
      return null;
    } finally { done(); }
  };

  /* ---------------------------------------------------------------- drag-to-resize helper */
  // axis 'x' resizes a width, 'y' resizes a height (dragging up grows it when `invert` is set).
  EX.resizer = function (handle, { axis, cssVar, min, max, def, storeKey, invert }) {
    const root = document.documentElement;
    const read = () => parseFloat(getComputedStyle(root).getPropertyValue(cssVar)) || def;
    const set = (v) => root.style.setProperty(cssVar, Math.round(Math.max(min, Math.min(max(), v))) + 'px');
    try { const s = localStorage.getItem(storeKey); if (s) set(parseFloat(s)); } catch (_) {}
    handle.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const start = axis === 'x' ? e.clientX : e.clientY;
      const base = read();
      document.body.classList.add('resizing');
      handle.classList.add('active');
      const move = (ev) => {
        const d = (axis === 'x' ? ev.clientX : ev.clientY) - start;
        set(base + (invert ? -d : d));
      };
      const up = () => {
        handle.removeEventListener('pointermove', move);
        handle.removeEventListener('pointerup', up);
        document.body.classList.remove('resizing');
        handle.classList.remove('active');
        try { localStorage.setItem(storeKey, String(read())); } catch (_) {}
      };
      handle.addEventListener('pointermove', move);
      handle.addEventListener('pointerup', up);
    });
    handle.addEventListener('dblclick', () => {
      set(def);
      try { localStorage.removeItem(storeKey); } catch (_) {}
    });
  };

  /* ---------------------------------------------------------------- boot */
  document.addEventListener('DOMContentLoaded', () => {
    splitText();
    pointerFx();
    enter();
  });
})();
