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

      term = new Terminal({
        fontFamily: 'JetBrains-Regular, monospace',
        fontSize: 12,
        cursorBlink: true,
        allowProposedApi: true,
        theme: {
          background: '#292929',
          foreground: '#ACACAC',
          cursor: '#B79CFF',
          cursorAccent: '#292929',
          selectionBackground: '#4A4A4A',
        },
      });
      fit = new FitAddon.FitAddon();
      term.loadAddon(fit);
      term.open(container);
      refit();

      const id = await invoke('pty_spawn', { cols: term.cols, rows: term.rows, cwd: EX.cwd });

      const unlisten = [
        await listen('pty-data', (e) => { if (e.payload.id === id) term.write(e.payload.data); }),
        await listen('pty-exit', (e) => {
          if (e.payload.id === id) term.write('\r\n\x1b[2m[process exited]\x1b[0m\r\n');
        }),
      ];

      term.onData((data) => invoke('pty_write', { id, data }));
      term.onResize(({ cols, rows }) => invoke('pty_resize', { id, cols, rows }));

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
  try { open = localStorage.getItem('ex.term.open') !== 'false'; } catch (_) {}
  pane.dataset.open = String(open);
  btn.setAttribute('aria-pressed', String(open));
  if (open) document.addEventListener('DOMContentLoaded', () => setTimeout(start, 650));
})();
