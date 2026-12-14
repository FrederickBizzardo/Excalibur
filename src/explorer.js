// File explorer: lazy tree, inline create/rename, context menu, resize + toggle.
(function () {
  const EX = (window.EX = window.EX || {});
  const { el, esc, path: P } = EX;
  const sidebar = document.getElementById('sidebar');
  const tree = document.getElementById('tree');
  const rootName = document.getElementById('rootName');
  const toggleBtn = document.getElementById('toggleSidebar');

  // `loose` holds files saved from a fresh start (no folder open): the explorer lists just those
  // until a folder is opened or the user creates something, which reveals the whole directory.
  const state = { root: null, loose: [], expanded: new Set(), selected: null, busy: false };

  /* ------------------------------------------------------------ icons */
  const CHEV = '<svg class="chev" viewBox="0 0 12 12"><path d="M4.5 2.5 8 6l-3.5 3.5"/></svg>';
  const FOLDER = '<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="#8a8a8a" stroke-width="1.4" stroke-linejoin="round"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12V4.5z"/></svg>';
  const EXT_COLOR = {
    js: '#E5C07B', mjs: '#E5C07B', cjs: '#E5C07B', jsx: '#E5C07B', ts: '#6FCFCF', tsx: '#6FCFCF',
    html: '#F0777F', htm: '#F0777F', css: '#7AA2F7', scss: '#E58AAE', json: '#9ECE8A', md: '#ACACAC',
    py: '#B79CFF', java: '#F59E7C', c: '#7FB5E8', h: '#7FB5E8', cpp: '#7FB5E8', hpp: '#7FB5E8', rs: '#E58AAE',
    go: '#6FCFCF', svg: '#F59E7C', png: '#9ECE8A', jpg: '#9ECE8A', toml: '#8a8a8a', yml: '#8a8a8a', yaml: '#8a8a8a', sh: '#9ECE8A',
  };
  function fileIcon(name) {
    const c = EXT_COLOR[P.ext(name)] || '#707070';
    return `<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="${c}" stroke-width="1.4" stroke-linejoin="round"><path d="M9.5 2H5A1.5 1.5 0 0 0 3.5 3.5v9A1.5 1.5 0 0 0 5 14h6a1.5 1.5 0 0 0 1.5-1.5V5L9.5 2z"/><path d="M9.5 2v3h3"/></svg>`;
  }

  /* ------------------------------------------------------------ rendering */
  const depthOf = (node) => Number(node.querySelector(':scope > .row').style.getPropertyValue('--d')) || 0;
  const nodeFor = (p) => [...tree.querySelectorAll('.tn')].find((n) => n.dataset.path === p);

  async function buildChildren(dir, depth) {
    const frag = document.createDocumentFragment();
    let entries = [];
    try { entries = await EX.fs.readDir(dir); } catch (e) { EX.toast('Could not read folder: ' + e, 'error'); }
    for (const en of entries) frag.appendChild(await buildNode(en, depth));
    return frag;
  }

  async function buildNode(en, depth) {
    const node = el('div', 'tn');
    node.dataset.path = en.path;
    node.dataset.dir = en.is_dir ? '1' : '';
    const row = el('div', 'row ' + (en.is_dir ? 'dir' : 'file'), CHEV + (en.is_dir ? FOLDER : fileIcon(en.name)) + `<span class="nm">${esc(en.name)}</span><span class="gb"></span>`);
    row.style.setProperty('--d', depth);
    if (en.path === state.selected) row.classList.add('sel');
    node.appendChild(row);
    if (en.is_dir) {
      const kids = el('div', 'kids');
      const inner = el('div', 'kids-in');
      kids.appendChild(inner);
      node.appendChild(kids);
      if (state.expanded.has(en.path)) {
        node.classList.add('open');
        inner.appendChild(await buildChildren(en.path, depth + 1));
        node.dataset.loaded = '1';
      }
    }
    return node;
  }

  async function render(keepScroll) {
    if (!state.root) return state.loose.length ? renderLoose() : renderEmpty();
    const y = tree.scrollTop;
    const frag = await buildChildren(state.root, 0);
    tree.classList.add('no-anim');
    tree.replaceChildren(frag);
    if (!tree.children.length) tree.appendChild(el('div', 'sb-empty', 'This folder is empty.<button class="ex-btn" id="emptyNew">New File</button>'));
    tree.scrollTop = keepScroll ? y : 0;
    requestAnimationFrame(() => tree.classList.remove('no-anim'));
    EX.git && EX.git.decorate();
    EX.git && EX.git.decorate();
  }

  async function renderLoose() {
    rootName.classList.add('hidden');
    const frag = document.createDocumentFragment();
    for (const p of state.loose) frag.appendChild(await buildNode({ name: P.basename(p), path: p, is_dir: false }, 0));
    tree.classList.add('no-anim');
    tree.replaceChildren(frag);
    tree.appendChild(el('div', 'sb-empty', 'Only your saved files are shown.<button class="ex-btn" data-act="open">Open Folder</button>'));
    requestAnimationFrame(() => tree.classList.remove('no-anim'));
  }

  // Switches from the loose-files view to a real folder (shows everything inside it).
  async function promote(dir) {
    const last = state.loose[state.loose.length - 1];
    const from = dir || (state.selected ? P.dirname(state.selected) : last ? P.dirname(last) : null);
    if (from) await openFolder(from);
  }

  function renderEmpty() {
    rootName.classList.add('hidden');
    tree.replaceChildren();
    const box = el('div', 'sb-empty', 'You have not opened a folder yet.<button class="ex-btn" data-act="open">Open Folder</button><button class="ex-btn" data-act="new">New File</button>');
    tree.appendChild(box);
  }

  async function refresh(keepScroll = true) {
    if (state.busy || (!state.root && !state.loose.length)) return;
    await render(keepScroll);
  }

  async function openFolder(root) {
    state.root = root;
    state.loose = [];
    state.expanded = new Set();
    state.selected = null;
    EX.root = root;
    rootName.innerHTML = `<svg class="ico" style="width:14px;height:14px" viewBox="0 0 16 16" fill="none" stroke="#b79cff" stroke-width="1.5" stroke-linejoin="round"><path d="M2 4.5A1.5 1.5 0 0 1 3.5 3h2.6l1.4 1.5h5A1.5 1.5 0 0 1 14 6v6a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 2 12V4.5z"/></svg><span>${esc(P.basename(root))}</span>`;
    rootName.title = root;
    rootName.classList.remove('hidden');
    await render(false);
    document.title = P.basename(root) + ' — Excalibur';
    try { const k = 'ex.recent'; const l = JSON.parse(localStorage.getItem(k)) || []; localStorage.setItem(k, JSON.stringify([root, ...l.filter((d) => d !== root)].slice(0, 6))); } catch (_) {}
    EX.git && EX.git.onRoot();
  }

  /* ------------------------------------------------------------ selection / expand */
  function select(p) {
    state.selected = p;
    tree.querySelectorAll('.row.sel').forEach((r) => r.classList.remove('sel'));
    const n = p && nodeFor(p);
    if (n) n.querySelector(':scope > .row').classList.add('sel');
  }

  async function setExpanded(node, open) {
    const p = node.dataset.path;
    if (open) {
      state.expanded.add(p);
      if (!node.dataset.loaded) {
        const inner = node.querySelector(':scope > .kids > .kids-in');
        inner.appendChild(await buildChildren(p, depthOf(node) + 1));
        node.dataset.loaded = '1';
        EX.git && EX.git.decorate();
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      }
      node.classList.add('open');
    } else {
      state.expanded.delete(p);
      node.classList.remove('open');
    }
  }

  async function ensureExpanded(dir) {
    if (dir === state.root) return;
    const n = nodeFor(dir);
    if (n && !n.classList.contains('open')) await setExpanded(n, true);
  }

  tree.addEventListener('click', async (e) => {
    const act = e.target.closest('[data-act]');
    if (act) return act.dataset.act === 'open' ? EX.pickFolder() : EX.tabs.newUntitled();
    if (e.target.id === 'emptyNew') return startCreate(state.root, false);
    const row = e.target.closest('.row');
    if (!row || e.target.closest('input')) return;
    const node = row.parentElement;
    select(node.dataset.path);
    if (node.dataset.dir) await setExpanded(node, !node.classList.contains('open'));
    else EX.tabs.openFile(node.dataset.path);
  });

  /* ------------------------------------------------------------ inline create / rename */
  function bindInput(input, row, { onCommit, onCancel }) {
    let done = false;
    const finish = async (commit) => {
      if (done) return;
      const v = input.value.trim();
      if (commit && v) {
        if (/[\\/]/.test(v) || v === '.' || v === '..') {
          row.classList.add('err'); setTimeout(() => row.classList.remove('err'), 400); input.focus(); return;
        }
        done = true;
        try { await onCommit(v); } catch (err) { EX.toast(String(err), 'error'); onCancel(); }
      } else { done = true; onCancel(); }
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      else if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(!!input.value.trim()));
    input.addEventListener('click', (e) => e.stopPropagation());
    setTimeout(() => input.focus(), 10);
  }

  async function startCreate(dir, isDir) {
    if (!state.root) {
      if (!state.loose.length) return EX.tabs.newUntitled();
      await promote(dir);
    }
    dir = dir || state.root;
    await ensureExpanded(dir);
    const container = dir === state.root ? tree : nodeFor(dir).querySelector(':scope > .kids > .kids-in');
    const depth = dir === state.root ? 0 : depthOf(nodeFor(dir)) + 1;
    tree.querySelector('.sb-empty')?.remove();
    const row = el('div', 'row ' + (isDir ? 'dir' : 'file'), `${CHEV}${isDir ? FOLDER : fileIcon('x')}<input class="create" spellcheck="false" placeholder="${isDir ? 'folder name' : 'file name'}" />`);
    row.style.setProperty('--d', depth);
    const wrap = el('div', 'tn born');
    wrap.appendChild(row);
    container.prepend(wrap);
    container.scrollIntoView?.({ block: 'nearest' });
    const input = row.querySelector('input');
    bindInput(input, row, {
      onCommit: async (name) => {
        const target = P.join(dir, name);
        if (isDir) await EX.fs.createDir(target); else await EX.fs.createFile(target);
        state.selected = target;
        await render(true);
        const n = nodeFor(target);
        if (n) n.classList.add('born');
        if (!isDir) EX.tabs.openFile(target);
      },
      onCancel: () => { wrap.remove(); if (!tree.children.length) render(true); },
    });
  }

  function startRename(p) {
    const node = nodeFor(p);
    if (!node) return;
    const row = node.querySelector(':scope > .row');
    const nm = row.querySelector('.nm');
    const old = P.basename(p);
    const input = el('input', 'rename');
    input.value = old;
    input.spellcheck = false;
    nm.replaceWith(input);
    setTimeout(() => {
      input.focus();
      const dot = old.lastIndexOf('.');
      input.setSelectionRange(0, dot > 0 && !node.dataset.dir ? dot : old.length);
    }, 10);
    bindInput(input, row, {
      onCommit: async (name) => {
        if (name === old) return render(true);
        const to = P.join(P.dirname(p), name);
        await EX.fs.rename(p, to);
        if (state.selected === p) state.selected = to;
        state.loose = state.loose.map((x) => (x === p ? to : x));
        const moved = [...state.expanded].filter((x) => x === p || x.startsWith(p + P.sep(p)));
        moved.forEach((x) => { state.expanded.delete(x); state.expanded.add(to + x.slice(p.length)); });
        EX.tabs.onRenamed(p, to);
        await render(true);
      },
      onCancel: () => render(true),
    });
  }

  async function remove(p) {
    const name = P.basename(p);
    const isDir = !!nodeFor(p)?.dataset.dir;
    const ok = await EX.modal({
      title: 'Move to Trash?',
      text: `“${name}”${isDir ? ' and everything inside it' : ''} will be moved to the Trash. You can restore it from there.`,
      buttons: [{ label: 'Cancel', value: false }, { label: 'Move to Trash', kind: 'danger', value: true }],
    });
    if (!ok) return;
    try {
      const n = nodeFor(p);
      if (n) { n.classList.add('dying'); await new Promise((r) => setTimeout(r, 280)); }
      await EX.fs.remove(p);
      EX.tabs.onDeleted(p);
      state.loose = state.loose.filter((x) => x !== p);
      if (state.selected === p) state.selected = null;
      await render(true);
      EX.toast(`Moved “${name}” to Trash`);
    } catch (err) {
      EX.toast(String(err), 'error');
      render(true);
    }
  }

  async function duplicate(p) {
    try {
      const np = await EX.fs.duplicate(p);
      if (!state.root) state.loose.push(np);
      state.selected = np;
      await render(true);
      nodeFor(np)?.classList.add('born');
    } catch (err) { EX.toast(String(err), 'error'); }
  }

  const copy = async (text, label) => {
    try { await navigator.clipboard.writeText(text); EX.toast(label + ' copied'); } catch (_) { EX.toast('Could not copy', 'error'); }
  };

  /* ------------------------------------------------------------ context menu */
  function parentDirOf(node) {
    if (!node) return state.root;
    return node.dataset.dir ? node.dataset.path : P.dirname(node.dataset.path);
  }

  tree.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    const node = e.target.closest('.row')?.parentElement || null;
    if (node) select(node.dataset.path);
    const p = node?.dataset.path;
    const isDir = !!node?.dataset.dir;
    const dir = parentDirOf(node);
    const items = [];

    if (!state.root && !state.loose.length) {
      items.push({ label: 'Open Folder…', action: () => EX.pickFolder() }, { label: 'New Untitled File', kbd: '⌘N', action: () => EX.tabs.newUntitled() });
      return EX.menu(e.clientX, e.clientY, items);
    }
    if (node && !isDir) items.push({ label: 'Open', action: () => EX.tabs.openFile(p) }, { sep: true });
    items.push(
      { label: 'New File', action: () => startCreate(dir, false) },
      { label: 'New Folder', action: () => startCreate(dir, true) },
    );
    if (node) {
      items.push(
        { sep: true },
        { label: 'Rename', kbd: 'F2', action: () => startRename(p) },
        { label: 'Duplicate', action: () => duplicate(p) },
        { sep: true },
        { label: 'Copy Path', action: () => copy(p, 'Path') },
        { label: 'Copy Relative Path', action: () => copy(P.relative(state.root, p), 'Relative path') },
        { label: 'Reveal in File Manager', action: () => EX.fs.reveal(p).catch((er) => EX.toast(String(er), 'error')) },
        ...(!state.root ? [{ label: 'Show Containing Folder', action: () => promote(P.dirname(p)) }] : []),
        { sep: true },
        { label: 'Move to Trash', kbd: '⌫', danger: true, action: () => remove(p) },
      );
    } else {
      items.push({ sep: true }, { label: 'Refresh', action: () => refresh() }, { label: 'Collapse All', action: collapseAll }, { label: 'Open Another Folder…', action: () => EX.pickFolder() });
    }
    EX.menu(e.clientX, e.clientY, items);
  });

  tree.addEventListener('keydown', (e) => {
    if (!state.selected || e.target.tagName === 'INPUT') return;
    if (e.key === 'F2') { e.preventDefault(); startRename(state.selected); }
    else if (e.key === 'Delete' || (e.key === 'Backspace' && (e.metaKey || e.ctrlKey))) { e.preventDefault(); remove(state.selected); }
    else if (e.key === 'Enter') { const n = nodeFor(state.selected); n && n.querySelector('.row').click(); }
  });

  function collapseAll() {
    state.expanded = new Set();
    tree.querySelectorAll('.tn.open').forEach((n) => n.classList.remove('open'));
  }

  function closeFolder() {
    state.root = null;
    state.loose = [];
    state.expanded = new Set();
    state.selected = null;
    EX.root = null;
    document.title = 'Excalibur';
    renderEmpty();
    EX.git && EX.git.onRoot();
  }

  // A file opened/saved without a folder: list just that file (see `loose` above).
  async function addLoose(p) {
    if (state.root) {
      if (p.startsWith(state.root + P.sep(state.root))) revealNew(p);
      return;
    }
    if (!state.loose.includes(p)) state.loose.push(p);
    state.selected = p;
    await render(false);
    const n = nodeFor(p);
    if (n) { n.classList.add('born'); n.scrollIntoView({ block: 'nearest' }); }
  }

  // Makes a (possibly brand-new) file visible: opens its folder if none is open, expands the
  // ancestors, plays the entrance animation on its row and selects it.
  async function revealNew(p) {
    if (!state.root) {
      // fresh start: list only the saved file, not its whole directory
      if (!state.loose.includes(p)) state.loose.push(p);
      state.selected = p;
      await render(false);
    } else if (!p.startsWith(state.root + P.sep(state.root))) {
      return; // saved outside the open project: nothing to show
    } else {
      let dir = P.dirname(p);
      const chain = [];
      while (dir !== state.root && dir.length > state.root.length) { chain.unshift(dir); dir = P.dirname(dir); }
      chain.forEach((d) => state.expanded.add(d));
      state.selected = p;
      await render(true);
    }
    setSidebar(true);
    state.selected = p;
    const n = nodeFor(p);
    if (!n) return;
    select(p);
    n.classList.remove('born');
    void n.offsetWidth;
    n.classList.add('born');
    n.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }

  /* ------------------------------------------------------------ header actions */
  const selectedDir = () => { const n = state.selected && nodeFor(state.selected); return n ? parentDirOf(n) : state.root; };
  const hasTree = () => state.root || state.loose.length;
  document.getElementById('exNewFile').addEventListener('click', () => (hasTree() ? startCreate(selectedDir(), false) : EX.tabs.newUntitled()));
  document.getElementById('exNewFolder').addEventListener('click', () => (hasTree() ? startCreate(selectedDir(), true) : EX.pickFolder()));
  document.getElementById('exRefresh').addEventListener('click', () => refresh());
  document.getElementById('exCollapse').addEventListener('click', collapseAll);
  rootName.addEventListener('click', () => select(null));

  /* ------------------------------------------------------------ toggle + resize */
  function setSidebar(open) {
    sidebar.dataset.open = String(open);
    toggleBtn.setAttribute('aria-pressed', String(open));
    try { localStorage.setItem('ex.sb.open', String(open)); } catch (_) {}
  }
  toggleBtn.addEventListener('click', () => setSidebar(sidebar.dataset.open !== 'true'));
  EX.explorer = {
    open: openFolder, close: closeFolder, addLoose, refresh, revealNew, reveal: (p) => { select(p); nodeFor(p)?.scrollIntoView({ block: 'nearest' }); },
    toggle: () => setSidebar(sidebar.dataset.open !== 'true'), startCreate, select,
    get root() { return state.root; },
  };
  EX.resizer(document.getElementById('sbResizer'), {
    axis: 'x', cssVar: '--sb-w', min: 170, def: 250, storeKey: 'ex.sb.w', max: () => Math.min(560, innerWidth - 320),
  });
  document.getElementById('sbResizer').addEventListener('pointerdown', () => { if (sidebar.dataset.open !== 'true') setSidebar(true); });
  try { if (localStorage.getItem('ex.sb.open') === 'false') sidebar.dataset.open = 'false', toggleBtn.setAttribute('aria-pressed', 'false'); } catch (_) {}

  // picking a folder (shared with the welcome screen + empty state)
  EX.pickFolder = async function () {
    try {
      const dir = await EX.dialog.pickFolder();
      if (!dir) return;
      // switching projects closes the open tabs, so offer to save unsaved work first
      if (EX.tabs.closeAll && !(await EX.tabs.closeAll())) return;
      await openFolder(dir);
      setSidebar(true);
      EX.sidebarView('files');
    } catch (err) { EX.toast(String(err), 'error'); }
  };

  // ---- Files / Git switch
  const sw = [...document.querySelectorAll('.sb-switch .sw')];
  const ind = document.querySelector('.sw-ind');
  const views = { files: document.getElementById('viewFiles'), git: document.getElementById('viewGit') };
  let currentView = 'files';
  function moveInd() {
    const b = sw.find((x) => x.dataset.view === currentView);
    if (b) { ind.style.width = b.offsetWidth + 'px'; ind.style.transform = `translateX(${b.offsetLeft}px)`; }
  }
  EX.sidebarView = function (v) {
    if (v === currentView && !views[v].hidden) return;
    currentView = v;
    sw.forEach((b) => b.classList.toggle('on', b.dataset.view === v));
    Object.entries(views).forEach(([k, node]) => {
      node.hidden = k !== v;
      if (k === v) { node.classList.remove('enter'); void node.offsetWidth; node.classList.add('enter'); }
    });
    moveInd();
    if (v === 'git' && EX.git) EX.git.refresh();
  };
  sw.forEach((b) => b.addEventListener('click', () => EX.sidebarView(b.dataset.view)));
  EX.sidebarShown = () => sidebar.dataset.open === 'true';
  EX.sidebarOpen = setSidebar;
  EX.sidebarCurrent = () => currentView;
  requestAnimationFrame(moveInd);
  setTimeout(moveInd, 600);

  // keep the tree in sync with changes made from the terminal / other apps
  let focusTimer;
  window.addEventListener('focus', () => {
    clearTimeout(focusTimer);
    focusTimer = setTimeout(() => { if (!tree.querySelector('input')) refresh(); }, 250);
  });

  // boot
  const folder = new URLSearchParams(location.search).get('folder');
  if (folder) openFolder(folder); else renderEmpty();
})();
