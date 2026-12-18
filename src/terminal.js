// Integrated terminal: xterm.js in the webview, a real pty (portable-pty) in the Rust backend.
// Can be shown/hidden (⌘/Ctrl+J) without losing the running shell, and resized by dragging.
(function () {
  const EX = (window.EX = window.EX || {});
  const pane = document.getElementById('terminalPane');
  const container = document.getElementById('terminal');
  const btn = document.getElementById('toggleTerminal');
  if (!pane || !container) return;

  const params = new URLSearchParams(location.search);
  EX.cwd = params.get('folder') || null;

  let started = false;
  let fit = null;
  let term = null;
  let ptyId = null;
  let spawnedAt = 0;
  const outListeners = [];
  let onReady;
  const ready = new Promise((r) => { onReady = r; });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function termTheme() {
    const light = EX.theme() === 'light';
    return light
      ? { background: '#e5e6e8', foreground: '#34353c', cursor: '#7a56e0', cursorAccent: '#e5e6e8', selectionBackground: '#c9c2ee', black: '#34353c', brightBlack: '#6c6d76', red: '#c8323c', green: '#2f7d2a', yellow: '#946b00', blue: '#2b5fd0', magenta: '#a23c86', cyan: '#12787f', white: '#8a8b94', brightWhite: '#1c1c1f' }
      : { background: '#292929', foreground: '#ACACAC', cursor: '#B79CFF', cursorAccent: '#292929', selectionBackground: '#4A4A4A' };
  }
  document.addEventListener('ex-theme', () => { if (term) term.options.theme = termTheme(); });
  EX.settings.onChange(() => { if (term) { term.options.fontSize = EX.settings.get('termFont'); term.options.cursorBlink = !!EX.settings.get('termBlink'); refit(); } });

  function visible() { return pane.dataset.open === 'true'; }

  function refit() {
    if (!fit || !visible() || container.clientHeight < 24) return;
    try { fit.fit(); } catch (_) {}
  }

  EX.terminal = {
    isOpen: visible,
    set(open) {
      pane.dataset.open = String(open);
      btn.setAttribute('aria-pressed', String(open));
      try { localStorage.setItem('ex.term.open', String(open)); } catch (_) {}
      if (open) {
        if (!started) start();
        setTimeout(() => { refit(); term && term.focus(); }, 520);
      }
    },
    toggle() { this.set(!visible()); },
    // Types a command into the shell and presses Enter. Whatever was running (or half typed) is interrupted first.
    async run(text) {
      if (!window.__TAURI__) throw new Error('The terminal is only available in the desktop app.');
      if (!visible()) this.set(true);
      await Promise.race([ready, sleep(8000)]);
      if (ptyId === null) throw new Error('The terminal did not start.');
      const { invoke } = window.__TAURI__.core;
      // a shell that is still loading its profile must not be interrupted
      const age = Date.now() - spawnedAt;
      if (age < 2000) await sleep(2000 - age);
      else { await invoke('pty_write', { id: ptyId, data: '\x03' }); await sleep(160); }
      EX.crash && EX.crash.clear();
      await invoke('pty_write', { id: ptyId, data: text + '\r' });
      setTimeout(() => term && term.focus(), 200);
    },
    onOutput(fn) { outListeners.push(fn); },
    interrupt() {
      if (ptyId !== null) window.__TAURI__.core.invoke('pty_write', { id: ptyId, data: '\x03' });
    },
  };

  btn.addEventListener('click', () => EX.terminal.toggle());
  document.getElementById('termClose').addEventListener('click', () => EX.terminal.set(false));
  pane.addEventListener('transitionend', (e) => { if (e.propertyName === 'height') refit(); });

  EX.resizer(document.getElementById('termResizer'), {
    axis: 'y', invert: true, cssVar: '--term-h', min: 90, def: 220, storeKey: 'ex.term.h',
    max: () => Math.max(160, innerHeight - 220),
  });
  document.getElementById('termResizer').addEventListener('pointerdown', () => { if (!visible()) EX.terminal.set(true); });

  async function start() {
    started = true;
    const tauri = window.__TAURI__;
    if (!tauri) {
      container.textContent = 'Terminal is only available in the desktop app.';
      return;
    }
    const { invoke } = tauri.core;
    const { listen } = tauri.event;
    try {
      // Make sure the editor font is available before xterm measures character cells.
      try {
        const face = new FontFace('JetBrains-Regular', 'url(assets/fonts/JetBrainsMono-Regular.ttf)');
        document.fonts.add(await face.load());
      } catch (_) { /* falls back to monospace */ }
      // Prompt themes (oh-my-posh, powerlevel10k, starship) draw their icons with Nerd Font glyphs. Bundle the symbols
      // font so they render even when the user has no Nerd Font installed; installed ones are listed first.
      try {
        const sym = new FontFace('Symbols Nerd Font Mono', 'url(assets/fonts/SymbolsNerdFontMono-Regular.ttf)');
        document.fonts.add(await sym.load());
      } catch (_) {}

      term = new Terminal({
        fontFamily: "JetBrains-Regular, 'MesloLGS NF', 'MesloLGS Nerd Font', 'JetBrainsMono Nerd Font', 'JetBrainsMono NF', 'FiraCode Nerd Font', 'Hack Nerd Font', 'CaskaydiaCove Nerd Font', '0xProto Nerd Font Mono', 'Symbols Nerd Font Mono', monospace",
        allowTransparency: false,
        fontSize: EX.settings.get('termFont'),
        cursorBlink: !!EX.settings.get('termBlink'),
        allowProposedApi: true,
        theme: termTheme(),
      });
      fit = new FitAddon.FitAddon();
      term.loadAddon(fit);
      term.open(container);
      refit();

      const id = await invoke('pty_spawn', { cols: term.cols, rows: term.rows, cwd: EX.cwd });
      ptyId = id; spawnedAt = Date.now(); onReady();

      const unlisten = [
        await listen('pty-data', (e) => { if (e.payload.id === id) { term.write(e.payload.data); outListeners.forEach((f) => f(e.payload.data)); } }),
        await listen('pty-exit', (e) => {
          if (e.payload.id === id) term.write('\r\n\x1b[2m[process exited]\x1b[0m\r\n');
        }),
      ];

      term.onData((data) => invoke('pty_write', { id, data }));
      // The text reflows live while a panel slides (so the content animates with it), but the shell itself is only told
      // the final size once things settle: telling it at every frame makes it redraw its prompt at each width.
      let ptyTimer;
      term.onResize(({ cols, rows }) => {
        clearTimeout(ptyTimer);
        ptyTimer = setTimeout(() => invoke('pty_resize', { id, cols, rows }), 200);
      });

      let raf;
      new ResizeObserver(() => {
        cancelAnimationFrame(raf);
        raf = requestAnimationFrame(refit);
      }).observe(container);

      window.addEventListener('beforeunload', () => {
        unlisten.forEach((u) => u());
        invoke('pty_kill', { id });
      });
      if (visible()) term.focus();
    } catch (err) {
      container.textContent = 'Terminal failed to start: ' + err;
    }
  }

  // restore last visibility (default: open)
  let open = true;
  try { open = EX.settings.get('termOpen') && localStorage.getItem('ex.term.open') !== 'false'; } catch (_) {}
  pane.dataset.open = String(open);
  btn.setAttribute('aria-pressed', String(open));
  if (open) document.addEventListener('DOMContentLoaded', () => setTimeout(start, 650));
})();
