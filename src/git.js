// Source control: drives the user's `git` through the Rust `git_exec` command.
// Panel, status bar, diff viewer, editor gutter marks and explorer badges all read from one state object.
(function () {
  const EX = (window.EX = window.EX || {});
  const { el, esc, path: P } = EX;
  const view = document.getElementById('viewGit');
  if (!view) return;

  const G = (EX.git = {
    repo: null, isRepo: false, error: null, state: null, noCommits: false,
    branch: null, detached: null, upstream: null, ahead: 0, behind: 0,
    staged: [], changes: [], conflicts: [], log: [], map: new Map(), busy: 0,
  });
  const norm = (p) => p.replace(/\\/g, '/');
  const open = { conflicts: true, staged: true, changes: true, history: true };

  /* ------------------------------------------------------------ git plumbing */
  let queue = Promise.resolve();
  function exec(args, { cwd, stdin } = {}) {
    const run = async () => {
      const r = await EX.invoke('git_exec', { cwd: cwd || G.repo || EX.root, args, stdin: stdin == null ? null : stdin });
      if (r.code !== 0) throw new Error((r.stderr || r.stdout || 'git exited with code ' + r.code).trim());
      return r.stdout;
    };
    const p = queue.then(run, run); // one git command at a time (avoids index.lock clashes)
    queue = p.catch(() => {});
    return p;
  }
  const relOf = (abs) => { const a = norm(abs), r = norm(G.repo || ''); return r && a.startsWith(r + '/') ? a.slice(r.length + 1) : null; };
  const absOf = (rel) => (G.repo.replace(/[\\/]+$/, '') + '/' + rel);
  const sleep = (t) => new Promise((r) => setTimeout(r, t));

  function fail(label, e) {
    const msg = String(e && e.message ? e.message : e).split('\n').filter(Boolean).slice(0, 4).join('\n');
    EX.toast(label + ' failed\n' + msg, 'error');
  }
  function setBusy(on) {
    G.busy += on ? 1 : -1;
    const b = G.busy > 0;
    document.getElementById('gRefresh')?.classList.toggle('spin', b);
    document.getElementById('stSync')?.classList.toggle('spin', b);
  }
  async function act(label, fn, o = {}) {
    setBusy(true);
    try {
      const r = await fn();
      await refresh();
      if (o.reload) afterWorktree();
      return r === undefined ? true : r;
    } catch (e) {
      fail(label, e);
      await refresh().catch(() => {});
      return false;
    } finally { setBusy(false); }
  }
  function afterWorktree() {
    EX.explorer && EX.explorer.refresh();
    EX.tabs && EX.tabs.reloadClean && EX.tabs.reloadClean().then(() => G.gutter());
  }

  /* ------------------------------------------------------------ status */
  function parseBranch(line) {
    G.noCommits = false; G.detached = null; G.upstream = null; G.ahead = 0; G.behind = 0;
    if (line.startsWith('No commits yet on ')) { G.branch = line.slice(18); G.noCommits = true; return; }
    if (line.startsWith('Initial commit on ')) { G.branch = line.slice(18); G.noCommits = true; return; }
    if (line.startsWith('HEAD (no branch)')) { G.branch = null; G.detached = 'detached'; return; }
    const m = line.match(/^(.+?)(?:\.\.\.(\S+))?(?: \[(.*)\])?$/);
    if (!m) { G.branch = line; return; }
    G.branch = m[1]; G.upstream = m[2] || null;
    if (m[3]) {
      G.ahead = +(m[3].match(/ahead (\d+)/) || [0, 0])[1];
      G.behind = +(m[3].match(/behind (\d+)/) || [0, 0])[1];
    }
  }

  function parseStatus(out) {
    const parts = out.split('\0');
    G.staged = []; G.changes = []; G.conflicts = []; G.map = new Map();
    for (let i = 0; i < parts.length; i++) {
      const e = parts[i];
      if (!e) continue;
      if (e.startsWith('## ')) { parseBranch(e.slice(3)); continue; }
      const X = e[0], Y = e[1], rel = e.slice(3);
      let orig = null;
      if (X === 'R' || X === 'C' || Y === 'R' || Y === 'C') orig = parts[++i];
      const item = { rel, orig, X, Y, abs: absOf(rel) };
      const key = norm(item.abs);
      if (X === 'U' || Y === 'U' || (X === 'A' && Y === 'A') || (X === 'D' && Y === 'D')) { G.conflicts.push({ ...item, code: 'C' }); G.map.set(key, 'C'); continue; }
      if (X === '?') { G.changes.push({ ...item, code: 'U' }); G.map.set(key, 'U'); continue; }
      if (X !== ' ' && X !== '!') G.staged.push({ ...item, code: X });
      if (Y !== ' ' && Y !== '!') G.changes.push({ ...item, code: Y });
      G.map.set(key, Y !== ' ' ? Y : X);
    }
  }

  async function detectState() {
    G.state = null;
    try { await exec(['rev-parse', '-q', '--verify', 'MERGE_HEAD']); G.state = 'merge'; return; } catch (_) {}
    for (const name of ['rebase-merge', 'rebase-apply']) {
      try {
        const p = (await exec(['rev-parse', '--git-path', name])).trim();
        await EX.fs.readDir(/^([a-zA-Z]:)?[\\/]/.test(p) ? p : absOf(p));
        G.state = 'rebase'; return;
      } catch (_) {}
    }
  }

  async function loadLog() {
    try {
      const out = await exec(['log', '-n', '40', '--pretty=format:%H%x1f%h%x1f%an%x1f%ar%x1f%s%x1f%D%x1e']);
      G.log = out.split('\x1e').map((r) => r.replace(/^\n/, '')).filter(Boolean).map((r) => {
        const [hash, short, author, when, subject, refs] = r.split('\x1f');
        return { hash, short, author, when, subject, refs: (refs || '').split(', ').filter(Boolean) };
      });
    } catch (_) { G.log = []; }
  }

  function reset() {
    Object.assign(G, { repo: null, isRepo: false, state: null, branch: null, detached: null, upstream: null, ahead: 0, behind: 0, staged: [], changes: [], conflicts: [], log: [], map: new Map(), noCommits: false });
  }

  let refreshing = null, again = false;
  function refresh() {
    if (refreshing) { again = true; return refreshing; }
    refreshing = (async () => {
      try { await doRefresh(); }
      finally { refreshing = null; if (again) { again = false; refresh(); } }
    })();
    return refreshing;
  }
  async function doRefresh() {
    G.error = null;
    if (!EX.root) { reset(); return update(); }
    try {
      G.repo = (await exec(['rev-parse', '--show-toplevel'], { cwd: EX.root })).trim();
      G.isRepo = true;
    } catch (e) {
      reset();
      G.error = /not a git repository/i.test(e.message) ? null : e.message;
      return update();
    }
    try {
      parseStatus(await exec(['status', '--porcelain=v1', '-b', '-z', '-uall']));
      await detectState();
      await loadLog();
    } catch (e) { G.error = e.message; }
    update();
  }

  let touchTimer;
  G.touch = () => { clearTimeout(touchTimer); touchTimer = setTimeout(refresh, 250); };
  G.onRoot = () => { reset(); G.logOpen = new Map(); refresh(); };
  G.refresh = refresh;

  /* ------------------------------------------------------------ icons */
  const S = (d) => `<svg viewBox="0 0 16 16">${d}</svg>`;
  const IC = {
    branch: S('<circle cx="4.5" cy="3.5" r="1.6"/><circle cx="4.5" cy="12.5" r="1.6"/><circle cx="11.5" cy="6" r="1.6"/><path d="M4.5 5.1v5.8M11.5 7.6c0 2.2-3 2-6.1 3.3"/>'),
    fetch: S('<path d="M8 2.5v7M5 7l3 3 3-3M3 13h10"/>'),
    pull: S('<path d="M8 2.5v9M4.8 8.3 8 11.5l3.2-3.2"/>'),
    push: S('<path d="M8 13.5v-9M4.8 7.7 8 4.5l3.2 3.2"/>'),
    refresh: S('<path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3"/>'),
    more: S('<circle cx="3.5" cy="8" r=".9" fill="currentColor"/><circle cx="8" cy="8" r=".9" fill="currentColor"/><circle cx="12.5" cy="8" r=".9" fill="currentColor"/>'),
    plus: S('<path d="M8 3.5v9M3.5 8h9"/>'),
    minus: S('<path d="M3.5 8h9"/>'),
    undo: S('<path d="M4.5 6.5H10a3 3 0 0 1 0 6H6M4.5 6.5 7 4M4.5 6.5 7 9"/>'),
    file: S('<path d="M9.5 2H5A1.5 1.5 0 0 0 3.5 3.5v9A1.5 1.5 0 0 0 5 14h6a1.5 1.5 0 0 0 1.5-1.5V5L9.5 2z"/><path d="M9.5 2v3h3"/>'),
    chev: S('<path d="M4.5 6.5 8 10l3.5-3.5"/>'),
    chevR: S('<path d="M6 4l4 4-4 4"/>'),
    check: S('<path d="M3 8.5 6.5 12 13 4.5"/>'),
  };

  /* ------------------------------------------------------------ skeleton */
  view.innerHTML = `
    <div class="git-bar" id="gBar">
      <button class="gbranch" id="gBranch" title="Switch branch">${IC.branch}<span id="gBranchName">—</span></button>
      <span class="spacer"></span>
      <button class="sb-ic" id="gFetch" title="Fetch">${IC.fetch}</button>
      <button class="sb-ic" id="gPull" title="Pull">${IC.pull}<i class="cnt" id="gBehind" hidden></i></button>
      <button class="sb-ic" id="gPush" title="Push">${IC.push}<i class="cnt" id="gAhead" hidden></i></button>
      <button class="sb-ic" id="gRefresh" title="Refresh">${IC.refresh}</button>
      <button class="sb-ic" id="gMore" title="More actions">${IC.more}</button>
    </div>
    <div id="gBanner" class="gnote" hidden></div>
    <div class="git-commit" id="gCommitBox">
      <textarea id="gMsg" placeholder="Message (⌘/Ctrl+Enter to commit)" spellcheck="false"></textarea>
      <div class="split-btn"><button class="main" id="gCommit">${IC.check.replace('<svg', '<svg width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"')}<span>Commit</span></button><button class="more" id="gCommitMore" title="More commit options">${IC.chev}</button></div>
    </div>
    <div id="gLists"></div>
    <div class="gnote" id="gNote" hidden></div>`;
  const $ = (s) => view.querySelector(s);
  const lists = $('#gLists');

  /* ------------------------------------------------------------ rendering */
  let lastSig = '', prevKeys = new Set(), prevHashes = new Set();
  function rowHTML(it, kind, i) {
    const name = P.basename(it.rel), dir = it.rel.includes('/') ? it.rel.slice(0, it.rel.lastIndexOf('/')) : '';
    const key = kind + '|' + it.rel;
    const fresh = prevKeys.has(key) ? '' : ' new';
    const btn = (a, ic, t) => `<button class="sb-ic" data-a="${a}" title="${t}">${ic}</button>`;
    let acts = btn('open', IC.file, 'Open file');
    if (kind === 'staged') acts += btn('unstage', IC.minus, 'Unstage');
    else { if (it.code !== 'C') acts += btn('discard', IC.undo, it.code === 'U' ? 'Delete file' : 'Discard changes'); acts += btn('stage', IC.plus, it.code === 'C' ? 'Mark as resolved' : 'Stage'); }
    return `<div class="grow${fresh}" data-key="${esc(key)}" style="--i:${Math.min(i, 14)}" title="${esc(it.rel)}"><span class="gs s-${it.code}">${it.code === 'C' ? '!' : it.code}</span><span class="gname">${esc(name)}</span><span class="gdir">${esc(dir)}</span><div class="gact">${acts}</div></div>`;
  }
  function section(id, title, items, kind, acts) {
    if (!items.length && id !== 'history') return '';
    const body = id === 'history'
      ? (G.log.length ? G.log.map((c, i) => commitHTML(c, i)).join('') : '<div class="gempty">No commits yet.</div>')
      : items.map((it, i) => rowHTML(it, kind, i)).join('');
    return `<div class="gsec${open[id] ? ' open' : ''}" data-sec="${id}"><div class="gsec-h">${IC.chevR.replace('<svg', '<svg class="chev"')}<span>${title}</span><span class="n">${id === 'history' ? G.log.length : items.length}</span><div class="acts">${acts || ''}</div></div><div class="gsec-b"><div>${body}</div></div></div>`;
  }
  function commitHTML(c, i) {
    const refs = c.refs.map((r) => `<span class="ref${r.startsWith('HEAD') ? ' head' : ''}">${esc(r.replace('HEAD -> ', ''))}</span>`).join('');
    const files = G.logOpen && G.logOpen.get(c.hash);
    return `<div class="gcommit-wrap" data-hash="${c.hash}"><div class="gcommit${prevHashes.has(c.hash) ? '' : ' new'}" data-hash="${c.hash}" style="--i:${Math.min(i, 14)}"><div class="t">${esc(c.subject)}</div><div class="m"><span class="h">${c.short}</span><span>${esc(c.author)}</span><span>${esc(c.when)}</span>${refs}</div></div>${files ? '<div class="gcommit-files">' + files.map((f, j) => rowHTMLCommit(f, j, c.hash)).join('') + '</div>' : ''}</div>`;
  }
  function rowHTMLCommit(f, i, hash) {
    const name = P.basename(f.rel);
    return `<div class="grow new" data-ckey="${hash}|${esc(f.rel)}" style="--i:${Math.min(i, 14)}" title="${esc(f.rel)}"><span class="gs s-${f.code}">${f.code}</span><span class="gname">${esc(name)}</span><span class="gdir">${esc(f.rel.includes('/') ? f.rel.slice(0, f.rel.lastIndexOf('/')) : '')}</span></div>`;
  }

  function renderLists() {
    const sig = JSON.stringify([G.staged, G.changes, G.conflicts, G.log.map((c) => c.hash + c.refs), [...(G.logOpen || [])].map(([k, v]) => k + v.length), open, G.noCommits]);
    if (sig === lastSig) return;
    lastSig = sig;
    const secAct = (a, ic, t) => `<button class="sb-ic" data-sa="${a}" title="${t}">${ic}</button>`;
    let html = '';
    html += section('conflicts', 'Merge Conflicts', G.conflicts, 'conflicts', secAct('stage-conflicts', IC.plus, 'Mark all resolved'));
    html += section('staged', 'Staged Changes', G.staged, 'staged', secAct('unstage-all', IC.minus, 'Unstage all'));
    html += section('changes', 'Changes', G.changes, 'changes', secAct('discard-all', IC.undo, 'Discard all') + secAct('stage-all', IC.plus, 'Stage all'));
    if (!G.staged.length && !G.changes.length && !G.conflicts.length) html += '<div class="gempty">✓ Working tree clean — nothing to commit.</div>';
    html += section('history', 'Commits', [], 'history');
    const y = lists.scrollTop;
    lists.innerHTML = html;
    lists.scrollTop = y;
    prevKeys = new Set([...lists.querySelectorAll('.grow[data-key]')].map((n) => n.dataset.key));
    prevHashes = new Set(G.log.map((c) => c.hash));
  }

  function renderBanner() {
    const b = $('#gBanner');
    if (!G.state) { b.hidden = true; return; }
    b.hidden = false;
    const merge = G.state === 'merge';
    b.innerHTML = `<div>${merge ? 'A merge is in progress.' : 'A rebase is in progress.'}<br><span style="color:#707070">${G.conflicts.length ? 'Resolve the conflicts, stage the files, then continue.' : 'No conflicts left — you can continue.'}</span></div><div style="display:flex;gap:8px;width:100%"><button class="ex-btn" data-b="abort" style="flex:1">Abort</button><button class="ex-btn" data-b="continue" style="flex:1">Continue</button></div>`;
  }

  function update() {
    // badge
    const total = new Set([...G.staged, ...G.changes, ...G.conflicts].map((x) => x.rel)).size;
    const badge = document.getElementById('gitBadge');
    badge.textContent = total > 99 ? '99+' : total;
    badge.classList.toggle('on', total > 0 && G.isRepo);

    // panel states
    const note = $('#gNote');
    const live = G.isRepo;
    ['gBar', 'gCommitBox', 'gLists'].forEach((id) => { document.getElementById(id).hidden = !live; });
    note.hidden = live;
    if (!live) {
      $('#gBanner').hidden = true;
      if (!EX.root) note.innerHTML = 'No folder is open, so there is nothing to track yet.<button class="ex-btn" data-n="init-pick">Initialize Repository…</button><button class="ex-btn" data-n="open">Open Folder</button><button class="ex-btn" data-n="clone">Clone Repository…</button>';
      else if (G.error) note.innerHTML = '<span>' + esc(G.error) + '</span>';
      else note.innerHTML = 'This folder is not a Git repository yet.<button class="ex-btn" data-n="init">Initialize Repository</button><button class="ex-btn" data-n="clone">Clone Repository…</button>';
    } else {
      $('#gBranchName').textContent = G.branch || G.detached || 'HEAD';
      const set = (id, n) => { const e = document.getElementById(id); e.hidden = !n; e.textContent = n || ''; };
      set('gAhead', G.ahead); set('gBehind', G.behind);
      $('#gCommit span').textContent = G.state === 'merge' ? 'Commit Merge' : 'Commit';
      renderBanner();
      renderLists();
    }

    // status bar
    const sb = (id, show) => { document.getElementById(id).hidden = !show; };
    sb('stBranch', live); sb('stSync', live); sb('stChanges', live && total > 0);
    if (live) {
      document.getElementById('stBranchName').textContent = G.branch || G.detached || 'HEAD';
      document.getElementById('stSyncText').textContent = (G.behind ? '↓' + G.behind + ' ' : '') + (G.ahead ? '↑' + G.ahead : '') || '';
      document.getElementById('stChanges').textContent = '● ' + total + (total === 1 ? ' change' : ' changes');
    }
    G.decorate();
    G.gutter();
  }

  /* ------------------------------------------------------------ explorer badges */
  G.decorate = function () {
    const nodes = document.querySelectorAll('#tree .tn');
    if (!nodes.length) return;
    const keys = [...G.map.keys()];
    nodes.forEach((n) => {
      const row = n.firstElementChild;
      if (!row) return;
      const p = norm(n.dataset.path);
      let code = G.map.get(p) || '';
      let shown = code;
      if (!code && n.dataset.dir && keys.some((k) => k.startsWith(p + '/'))) { code = 'dir'; shown = ''; }
      if (row.dataset.g !== code) { if (code) row.dataset.g = code; else delete row.dataset.g; }
      const gb = row.querySelector('.gb');
      if (gb) gb.textContent = shown === 'C' ? '!' : shown;
    });
  };

  /* ------------------------------------------------------------ editor gutter marks */
  let gut = null, gutToken = 0;
  G.gutter = async function () {
    const ed = EX.editor;
    if (!ed || !window.monaco) return;
    if (!gut) gut = ed.createDecorationsCollection([]);
    const t = EX.tabs && EX.tabs.active && EX.tabs.active();
    const token = ++gutToken;
    const code = t && t.path && G.isRepo ? G.map.get(norm(t.path)) : null;
    const rel = code ? relOf(t.path) : null;
    if (!rel) return gut.set([]);
    const mk = (a, b, cls) => ({ range: new monaco.Range(a, 1, b, 1), options: { isWholeLine: true, linesDecorationsClassName: cls } });
    let decos = [];
    try {
      if (code === 'U' || (code === 'A' && G.noCommits)) decos = [mk(1, Math.max(1, t.model.getLineCount()), 'gg-add')];
      else {
        const diff = await exec(['diff', 'HEAD', '-U0', '--no-color', '--', rel]);
        const re = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm;
        let m;
        while ((m = re.exec(diff))) {
          const oldN = m[2] === undefined ? 1 : +m[2], start = +m[3], n = m[4] === undefined ? 1 : +m[4];
          if (n === 0) decos.push(mk(Math.max(1, start), Math.max(1, start), 'gg-del'));
          else decos.push(mk(start, start + n - 1, oldN === 0 ? 'gg-add' : 'gg-mod'));
        }
      }
    } catch (_) { decos = []; }
    if (token === gutToken) gut.set(decos);
  };

  /* ------------------------------------------------------------ diff viewer */
  let diffEd = null, diffModels = [];
  const dv = document.getElementById('diffView');
  const wrap = document.getElementById('editorWrap');
  const showAt = async (spec) => { try { return await exec(['show', spec]); } catch (_) { return ''; } };
  const workingText = (abs) => EX.fs.readFile(abs).catch(() => '');

  async function showDiff({ title, sub, path, original, modified }) {
    if (!window.monaco) return EX.toast('The editor is still loading — try again in a moment');
    const [o, m] = await Promise.all([original(), modified()]);
    closeDiff(true);
    const lang = EX.langForPath(path);
    const om = monaco.editor.createModel(o, lang), mm = monaco.editor.createModel(m, lang);
    diffModels = [om, mm];
    const body = document.getElementById('dvBody');
    if (!diffEd) {
      diffEd = monaco.editor.createDiffEditor(body, {
        theme: 'excalibur', readOnly: true, originalEditable: false, automaticLayout: true,
        fontFamily: 'JetBrains-Regular, monospace', fontSize: 12, lineHeight: 20,
        renderSideBySide: true, scrollBeyondLastLine: false, minimap: { enabled: false },
        renderOverviewRuler: false, padding: { top: 8 }, fixedOverflowWidgets: true,
      });
    }
    diffEd.setModel({ original: om, modified: mm });
    document.getElementById('dvTitle').textContent = title;
    document.getElementById('dvSub').textContent = sub || '';
    dv.classList.add('show');
    wrap.classList.add('diffing');
  }
  function closeDiff(quiet) {
    if (!quiet && !dv.classList.contains('show')) return;
    dv.classList.remove('show');
    wrap.classList.remove('diffing');
    if (quiet) { if (diffEd) diffEd.setModel(null); diffModels.forEach((x) => x.dispose()); diffModels = []; return; }
    setTimeout(() => { if (!dv.classList.contains('show') && diffEd) { diffEd.setModel(null); diffModels.forEach((x) => x.dispose()); diffModels = []; } }, 520);
  }
  document.getElementById('dvClose').addEventListener('click', () => closeDiff());
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dv.classList.contains('show') && !document.querySelector('.modal-back, .ctx')) closeDiff();
  }, true);

  function openItemDiff(it, kind) {
    const name = P.basename(it.rel);
    const head = (rel) => (G.noCommits ? Promise.resolve('') : showAt('HEAD:' + rel));
    if (kind === 'staged') {
      return showDiff({ title: name, sub: 'Staged changes · HEAD ↔ Index', path: it.rel, original: () => head(it.orig || it.rel), modified: () => showAt(':' + it.rel) });
    }
    if (kind === 'conflicts') {
      return showDiff({ title: name, sub: 'Merge conflict · HEAD ↔ Working Tree', path: it.rel, original: () => head(it.rel), modified: () => workingText(it.abs) });
    }
    return showDiff({ title: name, sub: it.code === 'U' ? 'New file' : 'Changes · Index ↔ Working Tree', path: it.rel, original: () => (it.code === 'U' ? Promise.resolve('') : showAt(':' + it.rel)), modified: () => workingText(it.abs) });
  }

  /* ------------------------------------------------------------ operations */
  const stage = (rels) => act('Stage', () => exec(['add', '-A', '--', ...rels]));
  const unstage = (rels) => act('Unstage', () => (G.noCommits ? exec(['rm', '--cached', '-r', '-q', '--', ...rels]) : exec(['reset', '-q', 'HEAD', '--', ...rels])));

  async function discard(it) {
    const untracked = it.code === 'U';
    const ok = await EX.modal({
      title: untracked ? 'Delete this new file?' : 'Discard changes?',
      text: untracked ? `“${P.basename(it.rel)}” is not tracked by Git and will be permanently deleted.` : `Your changes to “${P.basename(it.rel)}” will be lost. This cannot be undone.`,
      buttons: [{ label: 'Cancel', value: false }, { label: untracked ? 'Delete' : 'Discard', kind: 'danger', value: true }],
    });
    if (!ok) return;
    await act('Discard', async () => { if (untracked) await exec(['clean', '-f', '--', it.rel]); else await exec(['checkout', '--', it.rel]); }, { reload: true });
    EX.tabs.reloadFromDisk && EX.tabs.reloadFromDisk(it.abs);
  }
  async function discardAll() {
    const untracked = G.changes.filter((c) => c.code === 'U').length;
    const ok = await EX.modal({
      title: 'Discard all changes?',
      text: `Every unstaged change will be reverted${untracked ? ` and ${untracked} new file${untracked > 1 ? 's' : ''} deleted` : ''}. Staged changes are kept. This cannot be undone.`,
      buttons: [{ label: 'Cancel', value: false }, { label: 'Discard All', kind: 'danger', value: true }],
    });
    if (!ok) return;
    act('Discard', async () => {
      if (G.changes.some((c) => c.code !== 'U')) await exec(['checkout', '--', '.']);
      if (untracked) await exec(['clean', '-fd']);
    }, { reload: true });
  }

  async function needIdentity(run) {
    try { return await run(); } catch (e) {
      if (!/tell me who you are|empty ident|unable to auto-detect/i.test(e.message)) throw e;
      const v = await EX.prompt({
        title: 'Who are you?', text: 'Git needs a name and email to label your commits. They are saved for this repository only.',
        fields: [{ name: 'name', label: 'Name', placeholder: 'Your Name' }, { name: 'email', label: 'Email', placeholder: 'you@example.com' }], ok: 'Save & Commit',
      });
      if (!v) throw new Error('Commit cancelled');
      await exec(['config', 'user.name', v.name]);
      await exec(['config', 'user.email', v.email]);
      return run();
    }
  }

  async function commit({ push: andPush = false, amend = false } = {}) {
    const ta = $('#gMsg');
    const msg = ta.value.trim();
    if (!amend && !msg && G.state !== 'merge') { EX.toast('Write a commit message first'); ta.focus(); return; }
    if (!G.staged.length && !amend && !G.state) {
      if (!G.changes.length) return EX.toast('Nothing to commit');
      const ok = await EX.modal({ title: 'Nothing is staged', text: 'Stage all your changes and commit them?', buttons: [{ label: 'Cancel', value: false }, { label: 'Stage All & Commit', kind: 'primary', value: true }] });
      if (!ok) return;
      setBusy(true); try { await exec(['add', '-A']); } catch (e) { setBusy(false); return fail('Stage', e); } setBusy(false);
    }
    const ok = await act('Commit', async () => {
      const args = ['commit'];
      if (amend) args.push('--amend');
      if (msg) args.push('-F', '-'); else args.push('--no-edit');
      await needIdentity(() => exec(args, { stdin: msg || null }));
    });
    if (ok) {
      ta.value = '';
      EX.toast(amend ? 'Commit amended' : 'Committed');
      if (andPush) await push();
    }
  }

  async function remotes() { return (await exec(['remote'])).split('\n').map((s) => s.trim()).filter(Boolean); }
  async function ensureRemote() {
    const r = await remotes();
    if (r.length) return r.includes('origin') ? 'origin' : r[0];
    const v = await EX.prompt({
      title: 'Add a remote', text: 'This repository has no remote yet. Paste the URL of an (empty) repository on GitHub, GitLab, …',
      fields: [{ name: 'name', label: 'Name', value: 'origin' }, { name: 'url', label: 'URL', placeholder: 'https://github.com/you/repo.git' }], ok: 'Add Remote',
    });
    if (!v) return null;
    await exec(['remote', 'add', v.name, v.url]);
    return v.name;
  }

  async function push({ force = false } = {}) {
    if (!G.branch) return EX.toast('Create or switch to a branch before pushing');
    return act('Push', async () => {
      if (!G.upstream) {
        const r = await ensureRemote();
        if (!r) return;
        await exec(['push', '-u', r, G.branch]);
      } else await exec(force ? ['push', '--force-with-lease'] : ['push']);
      EX.toast('Pushed to ' + (G.upstream || 'remote'));
    });
  }
  async function pull(mode) {
    if (!G.branch) return EX.toast('You are not on a branch');
    return act('Pull', async () => {
      try { await exec(mode === 'rebase' ? ['pull', '--rebase'] : ['pull', '--no-rebase']); }
      catch (e) {
        if (/no tracking information|no upstream/i.test(e.message)) {
          const r = await ensureRemote();
          if (!r) return;
          await exec(['fetch', r]);
          await exec(['branch', '--set-upstream-to=' + r + '/' + G.branch, G.branch]).catch(() => {});
          return EX.toast('Fetched — run Pull again once the branch exists on the remote');
        }
        throw e;
      }
      EX.toast('Up to date');
    }, { reload: true });
  }
  const fetchAll = () => act('Fetch', async () => { await exec(['fetch', '--all', '--prune']); EX.toast('Fetched'); });
  async function sync() { if (G.behind || !G.ahead) await pull(); if (G.ahead || !G.upstream) await push(); }

  async function branchNameOk(name) {
    if (!name || name.startsWith('-')) return false;
    try { await exec(['check-ref-format', '--branch', name]); return true; } catch (_) { return false; }
  }
  async function newBranch(from) {
    const v = await EX.prompt({ title: 'Create branch', text: from ? 'Starting at ' + from : '', fields: [{ name: 'name', label: 'Branch name', placeholder: 'feature/my-change' }], ok: 'Create & Switch' });
    if (!v) return;
    if (!(await branchNameOk(v.name))) return EX.toast('That is not a valid branch name', 'error');
    act('Create branch', () => exec(from ? ['checkout', '-b', v.name, from] : ['checkout', '-b', v.name]), { reload: true });
  }
  const checkout = (name) => act('Checkout', () => exec(['checkout', name]), { reload: true });
  const checkoutRemote = (name) => act('Checkout', () => exec(['checkout', '--track', name]), { reload: true });

  async function listBranches() {
    const out = await exec(['branch', '-a', '--format=%(refname)\t%(refname:short)\t%(HEAD)']);
    const local = [], remote = [];
    out.split('\n').filter(Boolean).forEach((l) => {
      const [ref, short, head] = l.split('\t');
      if (ref.startsWith('refs/heads/')) local.push({ name: short, head: head === '*' });
      else if (ref.startsWith('refs/remotes/') && !ref.endsWith('/HEAD')) remote.push({ name: short });
    });
    return { local, remote };
  }
  async function branchMenu(x, y) {
    if (!G.isRepo) return;
    let b;
    try { b = await listBranches(); } catch (e) { return fail('Branches', e); }
    const items = [{ label: 'Create New Branch…', action: () => newBranch() }, { sep: true }];
    b.local.forEach((br) => items.push({ label: (br.head ? '✓  ' : '    ') + br.name, action: () => !br.head && checkout(br.name) }));
    const localNames = new Set(b.local.map((l) => l.name));
    const rem = b.remote.filter((r) => !localNames.has(r.name.replace(/^[^/]+\//, '')));
    if (rem.length) { items.push({ sep: true }); rem.forEach((r) => items.push({ label: '⇣  ' + r.name, action: () => checkoutRemote(r.name) })); }
    items.push({ sep: true },
      { label: 'Merge Branch Into Current…', action: () => pickBranch('Merge into ' + (G.branch || 'HEAD'), b.local.filter((l) => !l.head), (n) => mergeBranch(n)) },
      { label: 'Rebase Current Onto…', action: () => pickBranch('Rebase onto', b.local.filter((l) => !l.head), (n) => act('Rebase', () => exec(['rebase', n]), { reload: true })) },
      { label: 'Delete Branch…', danger: true, action: () => pickBranch('Delete branch', b.local.filter((l) => !l.head), deleteBranch) });
    EX.menu(x, y, items);
  }
  function pickBranch(title, list, fn, at) {
    if (!list.length) return EX.toast('There are no other branches');
    const r = at || { x: innerWidth / 2 - 100, y: innerHeight / 3 };
    EX.menu(r.x, r.y, [{ label: title, action: () => {} }, { sep: true }, ...list.map((b) => ({ label: b.name, action: () => fn(b.name) }))]);
  }
  function mergeBranch(name) {
    act('Merge', async () => {
      try { await exec(['merge', '--no-edit', name]); EX.toast('Merged ' + name); }
      catch (e) { if (/CONFLICT|Automatic merge failed/i.test(e.message)) EX.toast('Merge has conflicts — resolve them in the Merge Conflicts list', 'error'); else throw e; }
    }, { reload: true });
  }
  async function deleteBranch(name) {
    const ok = await EX.modal({ title: 'Delete branch?', text: `The local branch “${name}” will be deleted.`, buttons: [{ label: 'Cancel', value: false }, { label: 'Delete', kind: 'danger', value: true }] });
    if (!ok) return;
    setBusy(true);
    try { await exec(['branch', '-d', name]); }
    catch (e) {
      if (/not fully merged/i.test(e.message)) {
        const force = await EX.modal({ title: 'Branch is not fully merged', text: `“${name}” has commits that are not in any other branch. Delete it anyway?`, buttons: [{ label: 'Keep', value: false }, { label: 'Delete Anyway', kind: 'danger', value: true }] });
        if (force) await exec(['branch', '-D', name]).catch((e2) => fail('Delete branch', e2));
      } else fail('Delete branch', e);
    } finally { setBusy(false); }
    refresh();
  }

  async function tag(at) {
    const v = await EX.prompt({ title: 'Create tag', text: at ? 'On commit ' + at.slice(0, 7) : 'On the current commit', fields: [{ name: 'name', label: 'Tag name', placeholder: 'v1.0.0' }, { name: 'msg', label: 'Message (optional — makes it an annotated tag)', required: false }], ok: 'Create Tag' });
    if (!v) return;
    if (v.name.startsWith('-')) return EX.toast('Invalid tag name', 'error');
    act('Tag', () => exec(['tag', ...(v.msg ? ['-a', v.name, '-m', v.msg] : [v.name]), ...(at ? [at] : [])]));
  }

  async function stash(untracked) {
    if (!G.staged.length && !G.changes.length) return EX.toast('No changes to stash');
    const v = await EX.prompt({ title: 'Stash changes', fields: [{ name: 'msg', label: 'Message (optional)', required: false }], ok: 'Stash' });
    if (!v) return;
    act('Stash', async () => { await exec(['stash', 'push', ...(untracked ? ['--include-untracked'] : []), ...(v.msg ? ['-m', v.msg] : [])]); EX.toast('Changes stashed'); }, { reload: true });
  }
  const stashPop = (ref = 'stash@{0}') => act('Stash pop', async () => { await exec(['stash', 'pop', ref]); EX.toast('Stash applied'); }, { reload: true });
  async function stashMenu(x, y) {
    let list;
    try { list = (await exec(['stash', 'list'])).split('\n').filter(Boolean); } catch (e) { return fail('Stash', e); }
    if (!list.length) return EX.toast('There are no stashes');
    EX.menu(x, y, list.map((l) => {
      const ref = l.split(':')[0];
      return { label: l.length > 48 ? l.slice(0, 47) + '…' : l, action: () => EX.menu(x, y, [
        { label: 'Apply ' + ref, action: () => act('Stash apply', () => exec(['stash', 'apply', ref]), { reload: true }) },
        { label: 'Pop ' + ref, action: () => stashPop(ref) },
        { sep: true },
        { label: 'Drop ' + ref, danger: true, action: () => act('Stash drop', () => exec(['stash', 'drop', ref])) },
      ]) };
    }));
  }

  async function init() {
    if (!EX.root) return EX.toast('Open a folder first');
    setBusy(true);
    try { await exec(['init', '-b', 'main'], { cwd: EX.root }).catch(() => exec(['init'], { cwd: EX.root })); EX.toast('Initialized an empty repository'); }
    catch (e) { fail('Init', e); } finally { setBusy(false); }
    await refresh();
  }

  G.clone = () => EX.cloneRepo();

  async function mergeAbortOrContinue(which) {
    const merge = G.state === 'merge';
    if (which === 'abort') {
      const ok = await EX.modal({ title: merge ? 'Abort merge?' : 'Abort rebase?', text: 'This returns the repository to how it was before it started.', buttons: [{ label: 'Keep Going', value: false }, { label: 'Abort', kind: 'danger', value: true }] });
      if (ok) act('Abort', () => exec(merge ? ['merge', '--abort'] : ['rebase', '--abort']), { reload: true });
    } else {
      if (G.conflicts.length) return EX.toast('Resolve and stage the conflicting files first', 'error');
      act('Continue', () => (merge ? needIdentity(() => exec(['commit', '--no-edit'])) : exec(['rebase', '--continue'])), { reload: true });
    }
  }

  /* ------------------------------------------------------------ commit history */
  async function toggleCommit(hash) {
    G.logOpen = G.logOpen || new Map();
    if (G.logOpen.has(hash)) G.logOpen.delete(hash);
    else {
      try {
        const out = await exec(['show', '--name-status', '--format=', '-M', hash]);
        G.logOpen.set(hash, out.split('\n').filter(Boolean).map((l) => {
          const p = l.split('\t');
          return { code: p[0][0], rel: p[p.length - 1], orig: p.length > 2 ? p[1] : null };
        }));
      } catch (e) { return fail('Show commit', e); }
    }
    lastSig = '';
    renderLists();
  }
  function openCommitFile(hash, rel) {
    const f = G.logOpen.get(hash).find((x) => x.rel === rel);
    const c = G.log.find((x) => x.hash === hash);
    showDiff({
      title: P.basename(rel), sub: `${c.short} · ${c.subject}`, path: rel,
      original: () => (f.code === 'A' ? Promise.resolve('') : showAt(hash + '^:' + (f.orig || rel))),
      modified: () => (f.code === 'D' ? Promise.resolve('') : showAt(hash + ':' + rel)),
    });
  }
  function commitMenu(e, hash) {
    const c = G.log.find((x) => x.hash === hash);
    const copy = (t, l) => navigator.clipboard.writeText(t).then(() => EX.toast(l + ' copied'));
    const reset = async (mode) => {
      if (mode === 'hard') {
        const ok = await EX.modal({ title: 'Hard reset?', text: `Your branch will move to ${c.short} and every uncommitted change will be lost.`, buttons: [{ label: 'Cancel', value: false }, { label: 'Hard Reset', kind: 'danger', value: true }] });
        if (!ok) return;
      }
      act('Reset', () => exec(['reset', '--' + mode, hash]), { reload: true });
    };
    EX.menu(e.clientX, e.clientY, [
      { label: 'Copy Commit Hash', action: () => copy(hash, 'Hash') },
      { label: 'Copy Message', action: () => copy(c.subject, 'Message') },
      { sep: true },
      { label: 'Checkout (Detached)', action: () => checkout(hash) },
      { label: 'Create Branch Here…', action: () => newBranch(hash) },
      { label: 'Create Tag Here…', action: () => tag(hash) },
      { sep: true },
      { label: 'Cherry-pick', action: () => act('Cherry-pick', () => exec(['cherry-pick', hash]), { reload: true }) },
      { label: 'Revert Commit', action: () => act('Revert', () => exec(['revert', '--no-edit', hash]), { reload: true }) },
      { sep: true },
      { label: 'Reset Here (Soft)', action: () => reset('soft') },
      { label: 'Reset Here (Mixed)', action: () => reset('mixed') },
      { label: 'Reset Here (Hard)', danger: true, action: () => reset('hard') },
    ]);
  }

  /* ------------------------------------------------------------ menus (panel + native menu bar) */
  function moreMenu(btn) {
    const r = btn.getBoundingClientRect();
    EX.menu(r.right - 220, r.bottom + 6, [
      { label: 'Fetch', action: fetchAll },
      { label: 'Pull', action: () => pull() },
      { label: 'Pull (Rebase)', action: () => pull('rebase') },
      { label: G.upstream ? 'Push' : 'Publish Branch', action: () => push() },
      { label: 'Push (Force with Lease)…', danger: true, action: async () => {
        const ok = await EX.modal({ title: 'Force push?', text: 'This overwrites the remote branch with yours (only if nobody else pushed in the meantime).', buttons: [{ label: 'Cancel', value: false }, { label: 'Force Push', kind: 'danger', value: true }] });
        if (ok) push({ force: true });
      } },
      { sep: true },
      { label: 'Stage All', action: () => act('Stage', () => exec(['add', '-A'])) },
      { label: 'Unstage All', action: () => unstage(['.']) },
      { label: 'Discard All Changes…', danger: true, action: discardAll },
      { sep: true },
      { label: 'Stash Changes…', action: () => stash(false) },
      { label: 'Stash (Include Untracked)…', action: () => stash(true) },
      { label: 'Pop Latest Stash', action: () => stashPop() },
      { label: 'Browse Stashes…', action: () => stashMenu(r.right - 220, r.bottom + 6) },
      { sep: true },
      { label: 'Create Branch…', action: () => newBranch() },
      { label: 'Create Tag…', action: () => tag() },
      { label: 'Push Tags', action: () => act('Push tags', async () => { await exec(['push', '--tags']); EX.toast('Tags pushed'); }) },
      { sep: true },
      { label: 'Add Remote…', action: async () => {
        const v = await EX.prompt({ title: 'Add remote', fields: [{ name: 'name', label: 'Name', value: 'origin' }, { name: 'url', label: 'URL' }], ok: 'Add' });
        if (v) act('Add remote', () => exec(['remote', 'add', v.name, v.url]));
      } },
      { label: 'Show Remotes', action: async () => { try { EX.toast((await exec(['remote', '-v'])).trim() || 'No remotes configured'); } catch (e) { fail('Remotes', e); } } },
    ]);
  }

  function commitMoreMenu(btn) {
    const r = btn.getBoundingClientRect();
    EX.menu(r.right - 200, r.top - 140, [
      { label: 'Commit', action: () => commit() },
      { label: 'Commit & Push', action: () => commit({ push: true }) },
      { label: 'Commit & Sync', action: async () => { await commit(); if (!G.staged.length) sync(); } },
      { sep: true },
      { label: 'Amend Last Commit', action: () => commit({ amend: true }) },
    ]);
  }

  const needRepo = () => { if (G.isRepo) return true; EX.toast(EX.root ? 'This folder is not a Git repository — use Git → Initialize Repository' : 'Open a folder first'); return false; };
  G.menu = async function (id) {
    const centre = { x: innerWidth / 2 - 110, y: innerHeight / 3 };
    switch (id) {
      case 'git-init': return init();
      case 'git-clone': {
        const dir = await G.clone();
        if (dir && EX.tabs.closeAll && (await EX.tabs.closeAll())) { await EX.explorer.open(dir); EX.sidebarOpen(true); EX.sidebarView('git'); }
        return;
      }
      case 'git-refresh': return refresh();
    }
    if (!needRepo()) return;
    switch (id) {
      case 'git-commit': EX.sidebarOpen(true); EX.sidebarView('git'); return setTimeout(() => $('#gMsg').focus(), 80);
      case 'git-stage-all': return act('Stage', () => exec(['add', '-A']));
      case 'git-unstage-all': return unstage(['.']);
      case 'git-pull': return pull();
      case 'git-push': return push();
      case 'git-fetch': return fetchAll();
      case 'git-sync': return sync();
      case 'git-branch-new': return newBranch();
      case 'git-checkout': return branchMenu(centre.x, centre.y);
      case 'git-merge': { const b = await listBranches(); return pickBranch('Merge into ' + (G.branch || 'HEAD'), b.local.filter((l) => !l.head), mergeBranch, centre); }
      case 'git-tag': return tag();
      case 'git-stash': return stash(false);
      case 'git-stash-pop': return stashPop();
    }
  };

  /* ------------------------------------------------------------ events */
  $('#gBranch').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(); branchMenu(r.left, r.bottom + 6); });
  $('#gFetch').addEventListener('click', fetchAll);
  $('#gPull').addEventListener('click', () => pull());
  $('#gPush').addEventListener('click', () => push());
  $('#gRefresh').addEventListener('click', refresh);
  $('#gMore').addEventListener('click', (e) => moreMenu(e.currentTarget));
  $('#gCommit').addEventListener('click', () => commit());
  $('#gCommitMore').addEventListener('click', (e) => commitMoreMenu(e.currentTarget));
  $('#gMsg').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); commit(); } });
  document.getElementById('stBranch').addEventListener('click', (e) => { const r = e.currentTarget.getBoundingClientRect(); branchMenu(r.left, r.top - 12); });
  document.getElementById('stSync').addEventListener('click', sync);
  document.getElementById('stChanges').addEventListener('click', () => { EX.sidebarOpen(true); EX.sidebarView('git'); });
  document.getElementById('stChanges').classList.remove('static');
  $('#gBanner').addEventListener('click', (e) => { const b = e.target.closest('[data-b]'); if (b) mergeAbortOrContinue(b.dataset.b); });
  $('#gNote').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-n]');
    if (!b) return;
    if (b.dataset.n === 'open') EX.pickFolder();
    else if (b.dataset.n === 'init') init();
    else if (b.dataset.n === 'init-pick') {
      // choose a folder, then turn it into a repository unless it already is one
      await EX.pickFolder();
      if (!EX.root) return;
      EX.sidebarView('git');
      await refresh();
      if (!G.isRepo) await init();
    }
    else if (b.dataset.n === 'clone') G.menu('git-clone');
  });

  const findItem = (key) => {
    const [kind, ...rest] = key.split('|');
    const rel = rest.join('|');
    const list = kind === 'staged' ? G.staged : kind === 'conflicts' ? G.conflicts : G.changes;
    return [list.find((x) => x.rel === rel), kind];
  };
  lists.addEventListener('click', (e) => {
    const sa = e.target.closest('[data-sa]');
    if (sa) {
      e.stopPropagation();
      const a = sa.dataset.sa;
      if (a === 'stage-all') stage(G.changes.map((x) => x.rel));
      else if (a === 'unstage-all') unstage(G.staged.map((x) => x.rel));
      else if (a === 'stage-conflicts') stage(G.conflicts.map((x) => x.rel));
      else if (a === 'discard-all') discardAll();
      return;
    }
    const head = e.target.closest('.gsec-h');
    if (head) { const s = head.parentElement; const id = s.dataset.sec; open[id] = !open[id]; s.classList.toggle('open', open[id]); lastSig = ''; return; }
    const crow = e.target.closest('[data-ckey]');
    if (crow) { const [h, ...r] = crow.dataset.ckey.split('|'); return openCommitFile(h, r.join('|')); }
    const commitEl = e.target.closest('.gcommit');
    if (commitEl) return toggleCommit(commitEl.dataset.hash);
    const row = e.target.closest('.grow[data-key]');
    if (!row) return;
    const [it, kind] = findItem(row.dataset.key);
    if (!it) return;
    const act2 = e.target.closest('[data-a]');
    if (act2) {
      e.stopPropagation();
      const a = act2.dataset.a;
      if (a === 'open') return EX.tabs.openFile(it.abs);
      if (a === 'stage') return stage([it.rel]);
      if (a === 'unstage') return unstage([it.rel]);
      if (a === 'discard') return discard(it);
      return;
    }
    openItemDiff(it, kind);
  });
  lists.addEventListener('dblclick', (e) => {
    const row = e.target.closest('.grow[data-key]');
    if (!row) return;
    const [it] = findItem(row.dataset.key);
    if (it && it.code !== 'D') EX.tabs.openFile(it.abs);
  });
  lists.addEventListener('contextmenu', (e) => {
    const c = e.target.closest('.gcommit');
    if (c) { e.preventDefault(); return commitMenu(e, c.dataset.hash); }
    const row = e.target.closest('.grow[data-key]');
    if (!row) return;
    e.preventDefault();
    const [it, kind] = findItem(row.dataset.key);
    if (!it) return;
    const items = [{ label: 'Open Changes', action: () => openItemDiff(it, kind) }, { label: 'Open File', action: () => it.code !== 'D' && EX.tabs.openFile(it.abs) }, { sep: true }];
    if (kind === 'staged') items.push({ label: 'Unstage', action: () => unstage([it.rel]) });
    else items.push({ label: it.code === 'C' ? 'Mark as Resolved' : 'Stage', action: () => stage([it.rel]) }, ...(it.code !== 'C' ? [{ label: it.code === 'U' ? 'Delete File…' : 'Discard Changes…', danger: true, action: () => discard(it) }] : []));
    items.push({ sep: true }, { label: 'Copy Path', action: () => navigator.clipboard.writeText(it.abs).then(() => EX.toast('Path copied')) }, { label: 'Reveal in File Manager', action: () => EX.fs.reveal(it.abs).catch((er) => fail('Reveal', er)) });
    EX.menu(e.clientX, e.clientY, items);
  });

  // keep everything live: window focus, periodic poll while the window is in use
  window.addEventListener('focus', () => { if (EX.root) G.touch(); });
  setInterval(() => { if (G.isRepo && document.hasFocus() && !G.busy && !document.querySelector('.modal-back')) refresh(); }, 6000);

  if (EX.root) refresh(); else update();
})();
