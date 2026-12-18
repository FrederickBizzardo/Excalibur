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
  // (extra languages register their badges in langs.js)
  // Languages get a coloured badge with their letters; media and other formats get a drawn glyph.
  const G_GREEN = '#9ECE8A', G_RED = '#F0777F', G_YEL = '#E5C07B', G_ORG = '#F59E7C', G_BLUE = '#7FB5E8', G_PUR = '#B79CFF', G_TEAL = '#6FCFCF', G_PINK = '#E58AAE', G_GREY = '#8a8a8a';
  const BADGES = {
    js: ['JS', G_YEL], mjs: ['JS', G_YEL], cjs: ['JS', G_YEL], jsx: ['JSX', G_YEL, 5], ts: ['TS', G_TEAL], tsx: ['TSX', G_TEAL, 5],
    py: ['Py', G_PUR], pyw: ['Py', G_PUR], ipynb: ['Nb', G_ORG], java: ['Jv', G_ORG], jar: ['Jar', G_ORG, 5], kt: ['Kt', G_PUR], swift: ['Sw', G_ORG],
    c: ['C', G_BLUE], h: ['H', G_BLUE], cpp: ['C+', G_BLUE], cc: ['C+', G_BLUE], hpp: ['H+', G_BLUE], cs: ['C#', G_GREEN],
    rs: ['Rs', G_PINK], go: ['Go', G_TEAL], rb: ['Rb', G_RED], php: ['PHP', G_PUR, 5], lua: ['Lu', G_BLUE], dart: ['Da', G_TEAL], r: ['R', G_BLUE], scala: ['Sc', G_RED],
    html: ['<>', G_RED], htm: ['<>', G_RED], xml: ['<>', G_ORG], vue: ['Vu', G_GREEN], svelte: ['Sv', G_ORG], astro: ['As', G_ORG],
    css: ['#', G_BLUE, 8], scss: ['Sc', G_PINK], sass: ['Sa', G_PINK], less: ['Ls', G_BLUE],
    json: ['{}', G_GREEN, 7.4], jsonc: ['{}', G_GREEN, 7.4], md: ['M↓', G_GREY, 6], mdx: ['M↓', G_GREY, 6],
    sh: ['>_', G_GREEN, 6], bash: ['>_', G_GREEN, 6], zsh: ['>_', G_GREEN, 6], fish: ['>_', G_GREEN, 6], ps1: ['>_', G_BLUE, 6], bat: ['>_', G_GREY, 6],
    sql: ['SQL', G_BLUE, 5], pdf: ['PDF', G_RED, 5], ttf: ['Aa', G_GREY, 7], otf: ['Aa', G_GREY, 7], woff: ['Aa', G_GREY, 7], woff2: ['Aa', G_GREY, 7],
    exe: ['01', G_GREY, 6.4], dll: ['01', G_GREY, 6.4], so: ['01', G_GREY, 6.4], dylib: ['01', G_GREY, 6.4], bin: ['01', G_GREY, 6.4], o: ['01', G_GREY, 6.4], dmg: ['01', G_GREY, 6.4], app: ['01', G_GREY, 6.4],
  };
  Object.entries(EX.LANG_BADGES || {}).forEach(([ext, [t, c]]) => { if (!BADGES[ext]) BADGES[ext] = [t, c, t.length >= 4 ? 4.2 : t.length === 3 ? 5 : undefined].filter((x) => x !== undefined); });
  const ICON_BY_KIND = {
    image: ['<rect x="2" y="3" width="12" height="10" rx="2"/><circle cx="5.7" cy="6.5" r="1.1"/><path d="M2.4 12l3.6-3.6 2.4 2.4 2-2 3.2 3.2"/>', G_GREEN],
    video: ['<rect x="2" y="3.5" width="12" height="9" rx="2"/><path d="M6.9 6.1v3.8l3.2-1.9z" fill="currentColor"/>', G_RED],
    audio: ['<path d="M6 11.6V4.2l6-1.6v7.2"/><circle cx="4.6" cy="11.6" r="1.5"/><circle cx="10.6" cy="9.8" r="1.5"/>', G_YEL],
    archive: ['<path d="M9.5 2H5A1.5 1.5 0 0 0 3.5 3.5v9A1.5 1.5 0 0 0 5 14h6a1.5 1.5 0 0 0 1.5-1.5V5L9.5 2z"/><path d="M7 3.2h1.6M7 5h1.6M7 6.8h1.6"/><rect x="6.4" y="8.4" width="2.8" height="3" rx=".8"/>', G_ORG],
    data: ['<ellipse cx="8" cy="4.5" rx="5" ry="1.9"/><path d="M3 4.5v7c0 1 2.2 1.9 5 1.9s5-.9 5-1.9v-7M3 8c0 1 2.2 1.9 5 1.9s5-.9 5-1.9"/>', G_BLUE],
    config: ['<path d="M2.5 5h4.2M10.3 5h3.2M2.5 11h2.7M8.8 11h4.7"/><circle cx="8.5" cy="5" r="1.7"/><circle cx="7" cy="11" r="1.7"/>', G_GREY],
    text: ['<path d="M9.5 2H5A1.5 1.5 0 0 0 3.5 3.5v9A1.5 1.5 0 0 0 5 14h6a1.5 1.5 0 0 0 1.5-1.5V5L9.5 2z"/><path d="M9.5 2v3h3M6 8h4.2M6 10.4h4.2"/>', G_GREY],
    git: ['<path d="M8 2.2 13.8 8 8 13.8 2.2 8z"/><circle cx="8" cy="8" r="1.2" fill="currentColor"/>', G_ORG],
    lock: ['<rect x="3.5" y="7" width="9" height="6.5" rx="1.6"/><path d="M5.6 7V5.4a2.4 2.4 0 0 1 4.8 0V7"/>', G_GREY],
    page: ['<path d="M9.5 2H5A1.5 1.5 0 0 0 3.5 3.5v9A1.5 1.5 0 0 0 5 14h6a1.5 1.5 0 0 0 1.5-1.5V5L9.5 2z"/><path d="M9.5 2v3h3"/>', '#707070'],
  };
  const KIND_OF = {};
  const kind = (k, list) => list.split(' ').forEach((e) => { KIND_OF[e] = k; });
  kind('image', 'png jpg jpeg gif webp bmp ico icns svg avif tiff tif heic psd ai fig sketch');
  kind('video', 'mp4 mov mkv avi webm m4v wmv flv mpg mpeg 3gp');
  kind('audio', 'mp3 wav flac aac ogg m4a aiff opus mid midi');
  kind('archive', 'zip tar gz tgz bz2 xz 7z rar zst iso');
  kind('data', 'csv tsv xlsx xls db sqlite sqlite3 parquet numbers');
  kind('config', 'yml yaml toml ini env conf cfg properties editorconfig plist');
  kind('text', 'txt log rtf doc docx odt pages');
  kind('lock', 'lock pem key crt cer');
  const NAME_KIND = { '.gitignore': 'git', '.gitattributes': 'git', '.gitmodules': 'git', '.env': 'config', dockerfile: 'config', makefile: 'config', license: 'text', readme: 'text', 'package-lock.json': 'lock', 'cargo.lock': 'lock', 'bun.lockb': 'lock' };

  // Official logos (Simple Icons) for languages, frameworks and well-known files, drawn in the brand colour.
  const L = (f, c) => [f, c];
  const LOGO_EXT = {
    js: L('javascript', '#F7DF1E'), mjs: L('javascript', '#F7DF1E'), cjs: L('javascript', '#F7DF1E'), jsx: L('react', '#61DAFB'), ts: L('typescript', '#3C8CE8'), tsx: L('react', '#61DAFB'),
    py: L('python', '#5B9BD5'), pyw: L('python', '#5B9BD5'), ipynb: L('jupyter', '#F37626'), java: L('openjdk', '#F89820'), jar: L('openjdk', '#F89820'), kt: L('kotlin', '#A97BFF'), kts: L('kotlin', '#A97BFF'),
    swift: L('swift', '#F05138'), c: L('c', '#8AA9D6'), h: L('c', '#8AA9D6'), cpp: L('cplusplus', '#659AD2'), cc: L('cplusplus', '#659AD2'), hpp: L('cplusplus', '#659AD2'), cs: L('csharp', '#B57CD8'),
    rs: L('rust', '#DEA584'), go: L('go', '#00ADD8'), rb: L('ruby', '#E5484D'), php: L('php', '#8892BF'), lua: L('lua', '#6C74D8'), dart: L('dart', '#40C4FF'), r: L('r', '#3E86D8'), scala: L('scala', '#E8504D'),
    pl: L('perl', '#7A86D8'), pm: L('perl', '#7A86D8'), jl: L('julia', '#A56BC0'), ex: L('elixir', '#A279D4'), exs: L('elixir', '#A279D4'), erl: L('erlang', '#E0526A'), hs: L('haskell', '#A27DD4'), ml: L('ocaml', '#EE8A2A'),
    zig: L('zig', '#F7A41D'), nim: L('nim', '#FFE953'), clj: L('clojure', '#5881D8'), coffee: L('coffeescript', '#C8A078'), fs: L('fsharp', '#4BA3D6'), fsx: L('fsharp', '#4BA3D6'), pas: L('delphi', '#EE3E52'),
    html: L('html5', '#E96228'), htm: L('html5', '#E96228'), css: L('css3', '#4C9BE8'), scss: L('sass', '#E58AAE'), sass: L('sass', '#E58AAE'), less: L('less', '#5B8BD6'),
    vue: L('vuedotjs', '#42B883'), svelte: L('svelte', '#FF5A2A'), astro: L('astro', '#FF5D01'),
    json: L('json', '#E5C07B'), jsonc: L('json', '#E5C07B'), md: L('markdown', '#8FB0FF'), mdx: L('markdown', '#8FB0FF'), yml: L('yaml', '#F0777F'), yaml: L('yaml', '#F0777F'), toml: L('toml', '#C8A078'),
    sh: L('gnubash', '#4EAA25'), bash: L('gnubash', '#4EAA25'), zsh: L('gnubash', '#4EAA25'), ps1: L('powershell', '#5391FE'),
    sql: L('sqlite', '#6FB3E0'), sqlite: L('sqlite', '#6FB3E0'), db: L('sqlite', '#6FB3E0'), graphql: L('graphql', '#E10098'), gql: L('graphql', '#E10098'), tf: L('terraform', '#8C5CD8'), sol: L('solidity', '#B0B0B0'),
    wasm: L('webassembly', '#7B6CF0'), tex: L('latex', '#3F9E5A'), prisma: L('prisma', '#6FB3E0'), m: L('apple', '#B5B5B5'),
  };
  const LOGO_NAME = {
    'package.json': L('npm', '#E5484D'), 'package-lock.json': L('npm', '#E5484D'), 'pnpm-lock.yaml': L('pnpm', '#F9AD00'), 'yarn.lock': L('yarn', '#2C8EBB'), 'bun.lock': L('bun', '#F5E9D8'), 'bun.lockb': L('bun', '#F5E9D8'),
    'cargo.toml': L('rust', '#DEA584'), 'cargo.lock': L('rust', '#DEA584'), dockerfile: L('docker', '#2496ED'), 'docker-compose.yml': L('docker', '#2496ED'), 'compose.yaml': L('docker', '#2496ED'), '.dockerignore': L('docker', '#2496ED'),
    '.gitignore': L('git', '#F05133'), '.gitattributes': L('git', '#F05133'), '.gitmodules': L('git', '#F05133'), makefile: L('cmake', '#7A9CC6'), 'cmakelists.txt': L('cmake', '#7A9CC6'),
    'tsconfig.json': L('typescript', '#3C8CE8'), 'vite.config.js': L('vite', '#9F7BFF'), 'vite.config.ts': L('vite', '#9F7BFF'), 'tailwind.config.js': L('tailwindcss', '#38BDF8'), 'tailwind.config.ts': L('tailwindcss', '#38BDF8'),
    '.eslintrc': L('eslint', '#8080F2'), '.eslintrc.json': L('eslint', '#8080F2'), 'eslint.config.js': L('eslint', '#8080F2'), '.prettierrc': L('prettier', '#F7B93E'), 'jest.config.js': L('jest', '#C21325'), 'vitest.config.ts': L('vitest', '#6E9F18'),
    'readme.md': L('readme', '#8FB0FF'), 'readme': L('readme', '#8FB0FF'), 'build.gradle': L('gradle', '#7DB3D6'), 'build.gradle.kts': L('gradle', '#7DB3D6'), 'pom.xml': L('apachemaven', '#C71A36'), 'gemfile': L('ruby', '#E5484D'), 'rakefile': L('ruby', '#E5484D'),
    'requirements.txt': L('python', '#5B9BD5'), 'pyproject.toml': L('python', '#5B9BD5'), 'go.mod': L('go', '#00ADD8'), 'go.sum': L('go', '#00ADD8'), 'composer.json': L('php', '#8892BF'), 'nginx.conf': L('nginx', '#3FB950'),
    'next.config.js': L('nextdotjs', '#E6E6E6'), 'astro.config.mjs': L('astro', '#FF5D01'), 'svelte.config.js': L('svelte', '#FF5A2A'), 'nuxt.config.ts': L('nuxt', '#00DC82'),
  };
  const logoSpan = ([f, c]) => `<span class="ico logo" style="background:${c};-webkit-mask-image:url('assets/icons/frameworks/${f}.svg');mask-image:url('assets/icons/frameworks/${f}.svg')"></span>`;
  function fileIcon(name) {
    const lower = name.toLowerCase();
    const ext = P.ext(name).toLowerCase();
    const svg = (inner, c) => `<svg class="ico" viewBox="0 0 16 16" fill="none" stroke="${c}" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" style="color:${c}">${inner}</svg>`;
    const badge = ([label, c, size]) => svg(`<rect x="1.6" y="2.2" width="12.8" height="11.6" rx="3.2" fill="${c}" fill-opacity=".16" stroke-width="1.2"/><text x="8" y="${size && size < 7 ? 10.6 : 11}" text-anchor="middle" font-size="${size || 6.6}" font-weight="700" font-family="JetBrains-Bold, monospace" fill="${c}" stroke="none">${label.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</text>`, c);
    if (LOGO_NAME[lower]) return logoSpan(LOGO_NAME[lower]);
    if (/^dockerfile\./i.test(name)) return logoSpan(LOGO_NAME.dockerfile);
    if (/^\.env/.test(lower) || /^\.?env\./.test(lower)) { const [g, c] = ICON_BY_KIND.config; return svg(g, c); }
    if (NAME_KIND[lower]) { const [g, c] = ICON_BY_KIND[NAME_KIND[lower]]; return svg(g, c); }
    if (LOGO_EXT[ext]) return logoSpan(LOGO_EXT[ext]);
    if (BADGES[ext]) return badge(BADGES[ext]);
    const k = KIND_OF[ext];
    if (k) { const [g, c] = ICON_BY_KIND[k]; return svg(g, c); }
    const [g, c] = ICON_BY_KIND.page;
    return svg(g, c);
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

  // Renders are queued so two of them (e.g. a drop and a window-focus refresh) never interleave.
  let queue = Promise.resolve();
  function render(keepScroll) {
    queue = queue.then(() => doRender(keepScroll)).catch(() => {});
    return queue;
  }

  // Brings a folder's DOM in line with the disk without touching nodes that did not change,
  // so open folders stay open, scroll stays put and nothing flickers.
  async function reconcile(dir, inner, depth) {
    let entries = [];
    try { entries = await EX.fs.readDir(dir); } catch (e) { EX.toast('Could not read folder: ' + e, 'error'); return; }
    const existing = new Map();
    [...inner.children].forEach((c) => {
      if (c.classList.contains('tn') && !c.querySelector(':scope > .row input')) existing.set(c.dataset.path, c);
      else c.remove(); // leftovers: inline inputs, empty-folder notes
    });
    const keep = new Set();
    let cursor = inner.firstElementChild;
    for (const en of entries) {
      let node = existing.get(en.path);
      if (node && !!node.dataset.dir !== en.is_dir) { node.remove(); node = null; }
      if (!node) node = await buildNode(en, depth);
      else if (en.is_dir) {
        const kidsIn = node.querySelector(':scope > .kids > .kids-in');
        if (node.dataset.loaded && state.expanded.has(en.path)) await reconcile(en.path, kidsIn, depth + 1);
        else if (node.dataset.loaded) { kidsIn.replaceChildren(); delete node.dataset.loaded; node.classList.remove('open'); }
      }
      keep.add(en.path);
      if (node !== cursor) inner.insertBefore(node, cursor);
      else cursor = cursor.nextElementSibling;
    }
    existing.forEach((n, p) => { if (!keep.has(p)) n.remove(); });
  }

  async function doRender(keepScroll) {
    if (!state.root) return state.loose.length ? renderLoose() : renderEmpty();
    const y = tree.scrollTop;
    const kids = [...tree.children];
    if (keepScroll && kids.length && kids.every((c) => c.classList.contains('tn'))) {
      await reconcile(state.root, tree, 0);
      if (!tree.children.length) tree.appendChild(el('div', 'sb-empty', 'This folder is empty.<button class="ex-btn" id="emptyNew">New File</button>'));
      tree.scrollTop = y;
      EX.git && EX.git.decorate();
      return;
    }
    const frag = await buildChildren(state.root, 0);
    tree.classList.add('no-anim');
    tree.replaceChildren(frag);
    if (!tree.children.length) tree.appendChild(el('div', 'sb-empty', 'This folder is empty.<button class="ex-btn" id="emptyNew">New File</button>'));
    tree.scrollTop = keepScroll ? y : 0;
    requestAnimationFrame(() => tree.classList.remove('no-anim'));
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
    EX.recent.push(root, 'folder');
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


  /* ------------------------------------------------------------ drag & drop (pointer based, so it works in every webview) */
  let drag = null;
  let swallowClick = false;
  tree.addEventListener('click', (e) => { if (swallowClick) { e.stopPropagation(); e.preventDefault(); swallowClick = false; } }, true);
  tree.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !state.root || e.target.closest('input')) return;
    const row = e.target.closest('.row');
    const node = row && row.parentElement;
    if (!node || !node.classList.contains('tn')) return;
    drag = { src: node.dataset.path, node, row, x: e.clientX, y: e.clientY, on: false, target: null, ghost: null, hover: null, timer: 0 };
  });

  const inside = (p, dir) => p === dir || p.startsWith(dir + P.sep(dir));
  function dropTarget(x, y) {
    const el = document.elementFromPoint(x, y);
    if (!el || !tree.contains(el)) return null;
    const tn = el.closest('.tn');
    let dir = state.root, row = null;
    if (tn) {
      if (tn.dataset.dir) { dir = tn.dataset.path; row = tn.querySelector(':scope > .row'); }
      else {
        const par = tn.parentElement.closest('.tn');
        dir = par ? par.dataset.path : state.root;
        row = par ? par.querySelector(':scope > .row') : null;
      }
    }
    const src = drag.src;
    if (inside(dir, src) || P.dirname(src) === dir) return { dir: null, row: null, invalid: true };
    return { dir, row };
  }
  function clearDrop() {
    tree.querySelectorAll('.drop').forEach((r) => r.classList.remove('drop'));
    tree.classList.remove('drop-root');
  }
  function endDrag() {
    if (!drag) return;
    clearTimeout(drag.timer);
    drag.ghost && drag.ghost.remove();
    drag.row.classList.remove('dragging');
    clearDrop();
    document.body.classList.remove('is-dragging');
    drag = null;
  }
  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.on = true;
      const sel = window.getSelection && window.getSelection();
      if (sel) sel.removeAllRanges();
      drag.row.classList.add('dragging');
      document.body.classList.add('is-dragging');
      const g = el('div', 'drag-ghost', drag.row.querySelector('.ico').outerHTML + '<span>' + esc(P.basename(drag.src)) + '</span>');
      document.body.appendChild(g);
      drag.ghost = g;
    }
    drag.ghost.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 10}px)`;
    // edge auto-scroll
    const r = tree.getBoundingClientRect();
    if (e.clientY < r.top + 28) tree.scrollTop -= 10; else if (e.clientY > r.bottom - 28) tree.scrollTop += 10;
    const t = dropTarget(e.clientX, e.clientY);
    clearDrop();
    drag.target = t && !t.invalid ? t.dir : null;
    drag.ghost.classList.toggle('no', !drag.target);
    if (t && !t.invalid) {
      if (t.row) t.row.classList.add('drop'); else tree.classList.add('drop-root');
    }
    // open a collapsed folder when hovering it for a moment
    const hov = t && t.row ? t.row.parentElement : null;
    if (hov !== drag.hover) {
      clearTimeout(drag.timer);
      drag.hover = hov;
      if (hov && !hov.classList.contains('open')) drag.timer = setTimeout(() => setExpanded(hov, true), 650);
    }
  });
  document.addEventListener('pointerup', async () => {
    if (!drag) return;
    const d = drag;
    endDrag();
    if (!d.on) return;
    swallowClick = true;
    setTimeout(() => { swallowClick = false; }, 60);
    if (d.target) await moveEntry(d.src, d.target);
  });
  // a press on a row must never start a text selection (the drag class only lands after the first few pixels)
  document.addEventListener('selectstart', (e) => { if (drag) e.preventDefault(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag) endDrag(); });
  window.addEventListener('blur', endDrag);

  async function moveEntry(src, dir) {
    const to = P.join(dir, P.basename(src));
    try {
      await EX.fs.rename(src, to); // refuses to overwrite an existing item
    } catch (err) { EX.toast(String(err).replace(/^Error: /, ''), 'error'); return; }
    if (state.selected && inside(state.selected, src)) state.selected = to + state.selected.slice(src.length);
    const moved = [...state.expanded].filter((x) => inside(x, src));
    moved.forEach((x) => { state.expanded.delete(x); state.expanded.add(to + x.slice(src.length)); });
    if (dir !== state.root) state.expanded.add(dir);
    EX.tabs.onRenamed(src, to);
    await render(true);
    if (dir !== state.root) await ensureExpanded(dir);
    EX.toast('Moved ' + P.basename(src) + ' to ' + (dir === state.root ? P.basename(state.root) : P.basename(dir)));
    EX.git && EX.git.touch && EX.git.touch();
  }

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
  EX.fileIcon = fileIcon;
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
  const views = { files: document.getElementById('viewFiles'), git: document.getElementById('viewGit'), store: document.getElementById('viewStore') };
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
