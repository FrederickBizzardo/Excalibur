// Welcome screen: shown once to anyone who has not completed it (a first install, or someone upgrading from v0.0.1,
// which had none). Finishing or skipping stores `ex.welcome`, so later updates never show it again.
(function () {
  const EX = window.EX;
  const KEY = 'ex.welcome';
  const done = () => { try { return !!localStorage.getItem(KEY); } catch (_) { return true; } };
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const TOTAL = 6;
  const ACCENTS = [['Violet', '#b79cff'], ['Blue', '#7aa2f7'], ['Teal', '#5fd0c2'], ['Green', '#9ece8a'], ['Pink', '#e58aae'], ['Orange', '#f59e7c']];
  const LANGS = [
    ['python', 'Python', 'python.svg', '#5B9BD5'], ['javascript', 'JavaScript', 'javascript.svg', '#F7DF1E'], ['typescript', 'TypeScript', 'typescript.svg', '#3C8CE8'], ['rust', 'Rust', 'rust.svg', '#DEA584'], ['go', 'Go', 'go.svg', '#00ADD8'],
    ['java', 'Java', 'openjdk.svg', '#F89820'], ['cpp', 'C++', 'cplusplus.svg', '#659AD2'], ['csharp', 'C#', 'csharp.svg', '#B57CD8'], ['php', 'PHP', 'php.svg', '#8892BF'], ['ruby', 'Ruby', 'ruby.svg', '#E5484D'],
    ['swift', 'Swift', 'swift.svg', '#F05138'], ['kotlin', 'Kotlin', 'kotlin.svg', '#A97BFF'], ['html', 'Web (HTML)', 'html5.svg', '#E96228'], ['sql', 'SQL', 'sqlite.svg', '#6FB3E0'], ['plaintext', 'A bit of everything', '', '#9a9aa2'],
  ];
  const CODE = [['def', 'k'], [' ', ''], ['greet', 'f'], ['(name):\n    ', ''], ['message', ''], [' = ', ''], ['f"Hello, ', 's'], ['{name}', 'p'], ['!"', 's'], ['\n    ', ''], ['return', 'k'], [' message\n\n', ''], ['print', 'f'], ['(greet(', ''], ['"Excalibur"', 's'], ['))', '']];
  const choice = { theme: EX.settings.get('theme') === 'light' ? 'light' : 'dark', accent: EX.settings.get('accent'), lang: 'plaintext', fontSize: EX.settings.get('fontSize'), errorlens: true, minimap: true, autotags: true, hover: true };

  const mask = (text, d) => `<span class="m"><span style="--d:${d}">${text}</span></span>`;
  const word = (w) => `<div class="wl-word" aria-label="${w}">${[...w].map((c, i) => `<span class="c"><b style="--i:${i}">${c}</b></span>`).join('')}</div>`;
  const check = '<svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7"/></svg>';
  const mock = (kind) => `<span class="wl-mock ${kind}"><i class="tb"></i><i class="sb"></i><i class="dot d1"></i><i class="dot d2"></i><i class="dot d3"></i><i class="ln l1"></i><i class="ln l2"></i><i class="ln l3"></i><i class="ln l4"></i><i class="ln l5"></i><i class="ln l6"></i></span>`;

  function build() {
    const root = document.createElement('div');
    root.className = 'wl'; root.dataset.step = '0';
    root.innerHTML = `
      <div class="wl-bg"><i class="b1"><b></b></i><i class="b2"><b></b></i><i class="b3"><b></b></i><span class="wl-grid"></span><span class="wl-noise"></span><span class="wl-glow"></span></div>
      <header class="wl-top"><div class="wl-brand"><img src="assets/images/logo.png" alt="" />Excalibur</div><div class="wl-right"><span class="wl-count"><b id="wlN">01</b> / 0${TOTAL}</span><button class="wl-skip" id="wlSkip">Skip</button></div></header>
      <main class="wl-stage">
        <section class="wl-step">
          <div class="wl-logo-wrap fx" style="--d:0"><img class="wl-logo" src="assets/images/logo.png" alt="Excalibur" draggable="false" /></div>
          ${word('EXCALIBUR')}
          ${mask('<p class="wl-p" style="margin-top:26px">A quiet place to write code. Real errors, one-click fixes and built-in lessons, all offline.</p>', 900)}
          <div class="wl-marquee fx" style="--d:1200"><div><span>Offline</span><span>Open source</span><span>80 languages</span><span>One-click fixes</span><span>Learn as you go</span><span>Offline</span><span>Open source</span><span>80 languages</span><span>One-click fixes</span><span>Learn as you go</span></div></div>
        </section>
        <section class="wl-step">
          <div class="wl-eyebrow fx" style="--d:0">Step one</div>
          <h2 class="wl-h">${mask('Choose your <em>look.</em>', 80)}</h2>
          ${mask('<p class="wl-p">Dark is the classic. Light is a soft grey that carries through the whole window. Pick one; you can change it any time in Settings.</p>', 220)}
          <div class="wl-themes">
            <button class="wl-tc fx" style="--d:350" data-theme="dark">${mock('dark')}<b>Dark</b><small>Deep charcoal. Easy on the eyes, the way Excalibur has always looked.</small><span class="chk">${check}</span></button>
            <button class="wl-tc fx" style="--d:450" data-theme="light">${mock('light')}<b>Light</b><small>Calm, bright grey: soft, never glaring white.</small><span class="chk">${check}</span></button>
          </div>
          <button class="wl-sys fx" style="--d:600" id="wlSys">Match my Mac automatically</button>
        </section>
        <section class="wl-step">
          <div class="wl-eyebrow fx" style="--d:0">Step two</div>
          <h2 class="wl-h">${mask('Pick a <em>spark.</em>', 80)}</h2>
          ${mask('<p class="wl-p">The colour of buttons, switches and your cursor.</p>', 220)}
          <div class="wl-swatches">${ACCENTS.map(([n, c], i) => `<button class="wl-sw fx" style="--d:${320 + i * 70};--c:${c}" data-c="${c}"><span>${n}</span></button>`).join('')}</div>
          <div class="wl-demo fx" style="--d:900"><span class="d-btn">Install</span><span class="d-sw"></span><span class="d-code">print("hello")</span></div>
        </section>
        <section class="wl-step">
          <div class="wl-eyebrow fx" style="--d:0">Step three</div>
          <h2 class="wl-h sm">${mask('What do you write <em>most?</em>', 80)}</h2>
          ${mask('<p class="wl-p">New files will start in this language. You can still switch any file at any time.</p>', 220)}
          <div class="wl-langs">${LANGS.map(([id, label, icon, c], i) => `<button class="wl-lg" style="--i:${i};--c:${c}" data-l="${id}">${icon ? `<i style="-webkit-mask-image:url('assets/icons/frameworks/${icon}');mask-image:url('assets/icons/frameworks/${icon}')"></i>` : '<i style="-webkit-mask-image:url(\'assets/icons/frameworks/apple.svg\');mask-image:url(\'assets/icons/frameworks/apple.svg\');opacity:.0"></i>'}<b>${esc(label)}</b></button>`).join('')}</div>
        </section>
        <section class="wl-step">
          <div class="wl-eyebrow fx" style="--d:0">Step four</div>
          <h2 class="wl-h sm">${mask('Tune the <em>editor.</em>', 80)}</h2>
          <div class="wl-edit">
            <div class="wl-code fx" style="--d:300"><div class="bar"><i></i><i></i><i></i></div><pre id="wlCode"></pre></div>
            <div class="wl-opts fx" style="--d:450">
              <div class="wl-opt"><span>Font size<small>Live in the preview</small></span><input type="range" id="wlFs" min="10" max="20" step="1" value="${choice.fontSize}" /></div>
              <div class="wl-opt"><span>Error lens<small>Problems explained at the end of the line</small></span><button class="wl-sws on" data-o="errorlens"></button></div>
              <div class="wl-opt"><span>Minimap<small>Overview of the file on the right</small></span><button class="wl-sws on" data-o="minimap"></button></div>
              <div class="wl-opt"><span>Auto-close tags<small>HTML and JSX</small></span><button class="wl-sws on" data-o="autotags"></button></div>
              <div class="wl-opt"><span>Hover documentation<small>Explains keywords and built-ins</small></span><button class="wl-sws on" data-o="hover"></button></div>
            </div>
          </div>
        </section>
        <section class="wl-step" id="wlDone">
          <svg class="wl-ring" viewBox="0 0 100 100"><circle pathLength="1" cx="50" cy="50" r="44"/><path pathLength="1" d="M31 52 L45 66 L70 36"/></svg>
          <h2 class="wl-h">${mask("You're <em>all set.</em>", 80)}</h2>
          ${mask('<p class="wl-p">Excalibur is ready. Everything here can be changed later in Settings (press <b>\u2318,</b>).</p>', 220)}
          <div class="wl-sum fx" style="--d:420" id="wlSum"></div>
        </section>
      </main>
      <footer class="wl-foot"><button class="wl-back" id="wlBack">\u2190 Back</button><div class="wl-progress"><i id="wlBar"></i></div><button class="wl-btn" id="wlNext"><span id="wlNextT">Begin</span><span class="arr">\u2192</span></button></footer>`;
    return root;
  }

  function show() {
    if (document.getElementById('wl')) return;
    const root = build(); root.id = 'wl';
    document.body.appendChild(root);
    const steps = [...root.querySelectorAll('.wl-step')];
    const next = root.querySelector('#wlNext'), nextT = root.querySelector('#wlNextT'), back = root.querySelector('#wlBack'), bar = root.querySelector('#wlBar'), count = root.querySelector('#wlN');
    let cur = -1, busy = false, typer = null;

    // magnetic buttons and the cursor glow
    // Pointer-follow: raw positions are only recorded here; a single requestAnimationFrame loop eases toward them, so
    // the glow glides and the background layers drift in parallax instead of jumping with every mouse event.
    const glow = root.querySelector('.wl-glow');
    const ptr = { x: innerWidth / 2, y: innerHeight * 0.4, gx: innerWidth / 2, gy: innerHeight * 0.4, nx: 0, ny: 0, tx: 0, ty: 0 };
    const still = EX.settings.get('motion') === 'reduced' || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.addEventListener('pointermove', (e) => { ptr.x = e.clientX; ptr.y = e.clientY; ptr.tx = Math.max(-1, Math.min(1, (e.clientX / innerWidth - 0.5) * 2)); ptr.ty = Math.max(-1, Math.min(1, (e.clientY / innerHeight - 0.5) * 2)); root.classList.add('moved'); });
    root.addEventListener('pointerleave', () => { ptr.tx = 0; ptr.ty = 0; });
    let last = performance.now(), raf = 0;
    const tick = (now) => {
      if (!root.isConnected) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      const k = 1 - Math.pow(0.0008, dt);        // frame-rate independent easing
      const kp = 1 - Math.pow(0.02, dt);
      ptr.gx += (ptr.x - ptr.gx) * k; ptr.gy += (ptr.y - ptr.gy) * k;
      ptr.nx += (ptr.tx - ptr.nx) * kp; ptr.ny += (ptr.ty - ptr.ny) * kp;
      if (!still) {
        glow.style.transform = `translate3d(${ptr.gx.toFixed(1)}px, ${ptr.gy.toFixed(1)}px, 0)`;
        root.style.setProperty('--nx', ptr.nx.toFixed(4)); root.style.setProperty('--ny', ptr.ny.toFixed(4));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', () => { last = performance.now(); });
    root.querySelectorAll('.wl-btn, .wl-back, .wl-skip').forEach((b) => {
      b.addEventListener('pointermove', (e) => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.18}px, ${(e.clientY - r.top - r.height / 2) * 0.25}px)`; });
      b.addEventListener('pointerleave', () => { b.style.transform = ''; });
    });

    function typeCode() {
      const pre = root.querySelector('#wlCode'); clearInterval(typer); pre.innerHTML = '<span class="cur"></span>';
      let i = 0, j = 0, html = '';
      typer = setInterval(() => {
        if (i >= CODE.length) { clearInterval(typer); return; }
        const [t, c] = CODE[i]; j++;
        const part = esc(t.slice(0, j));
        pre.innerHTML = html + (c ? `<span class="${c}">${part}</span>` : part) + '<span class="cur"></span>';
        if (j >= t.length) { html += c ? `<span class="${c}">${esc(t)}</span>` : esc(t); i++; j = 0; }
      }, 38);
    }
    function summary() {
      const L = LANGS.find((l) => l[0] === choice.lang);
      const acc = ACCENTS.find((a) => a[1] === choice.accent);
      root.querySelector('#wlSum').innerHTML = [['Theme', EX.settings.get('theme') === 'system' ? 'Match system' : choice.theme === 'light' ? 'Light' : 'Dark'], ['Accent', acc ? acc[0] : 'Custom'], ['New files', L && L[0] !== 'plaintext' ? L[1] : 'Plain text'], ['Font', choice.fontSize + ' px']].map(([a, b]) => `<span class="wl-chip">${a}: <b>${esc(b)}</b></span>`).join('');
    }
    function go(n) {
      if (busy || n < 0 || n >= TOTAL) return;
      busy = true;
      const old = steps[cur];
      if (old) { old.classList.remove('on'); old.classList.add('out'); setTimeout(() => old.classList.remove('out'), 700); }
      cur = n;
      root.dataset.step = String(n);
      setTimeout(() => { steps[n].classList.add('on'); if (n === 4) typeCode(); if (n === 5) summary(); busy = false; }, old ? 450 : 80);
      bar.style.width = (n / (TOTAL - 1)) * 100 + '%';
      count.textContent = '0' + (n + 1);
      nextT.textContent = n === 0 ? 'Begin' : n === TOTAL - 1 ? 'Start coding' : 'Continue';
    }
    function finish(ev) {
      EX.settings.set({ theme: EX.settings.get('theme') === 'system' ? 'system' : choice.theme, accent: choice.accent, defaultLang: choice.lang, fontSize: choice.fontSize, hoverDocs: choice.hover });
      try {
        const k = 'ex.store.installed'; const st = JSON.parse(localStorage.getItem(k) || '{}');
        Object.assign(st, { errorlens: choice.errorlens, minimap: choice.minimap, autotags: choice.autotags });
        localStorage.setItem(k, JSON.stringify(st));
        localStorage.setItem(KEY, '1');
        window.__TAURI__ && window.__TAURI__.app && window.__TAURI__.app.getVersion().then((v) => localStorage.setItem('ex.welcome.v', v)).catch(() => {});
      } catch (_) {}
      const r = next.getBoundingClientRect();
      root.style.transformOrigin = '50% 50%';
      root.style.clipPath = `circle(0 at ${r.left + r.width / 2}px ${r.top + r.height / 2}px)`;
      root.classList.add('leaving');
      setTimeout(() => root.remove(), 1000);
    }
    next.onclick = () => (cur === TOTAL - 1 ? finish() : go(cur + 1));
    back.onclick = () => go(cur - 1);
    root.querySelector('#wlSkip').onclick = () => finish();
    document.addEventListener('keydown', function key(e) {
      if (!document.getElementById('wl')) { document.removeEventListener('keydown', key); return; }
      if (e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); next.click(); } else if (e.key === 'ArrowLeft') { e.preventDefault(); back.click(); }
    });

    // ---- step 1: theme (a circular reveal from the click)
    const setTheme = (id, ev) => {
      choice.theme = id;
      root.querySelectorAll('.wl-tc').forEach((b) => b.classList.toggle('sel', b.dataset.theme === id));
      root.querySelector('#wlSys').classList.remove('sel');
      const apply = () => EX.settings.set('theme', id);
      if (document.startViewTransition && !(EX.settings.get('motion') === 'reduced')) {
        document.documentElement.style.setProperty('--rx', (ev ? ev.clientX : innerWidth / 2) + 'px'); document.documentElement.style.setProperty('--ry', (ev ? ev.clientY : innerHeight / 2) + 'px');
        try { document.startViewTransition(apply); return; } catch (_) {}
      }
      document.documentElement.classList.add('theme-fade'); apply(); setTimeout(() => document.documentElement.classList.remove('theme-fade'), 700);
    };
    root.querySelectorAll('.wl-tc').forEach((b) => { b.onclick = (e) => setTheme(b.dataset.theme, e); });
    root.querySelector('#wlSys').onclick = (e) => { root.querySelectorAll('.wl-tc').forEach((b) => b.classList.remove('sel')); e.currentTarget.classList.add('sel'); EX.settings.set('theme', 'system'); choice.theme = EX.theme(); };
    root.querySelector(`.wl-tc[data-theme="${choice.theme}"]`).classList.add('sel');

    // ---- step 2: accent
    root.querySelectorAll('.wl-sw').forEach((b) => {
      b.classList.toggle('sel', b.dataset.c === choice.accent.toLowerCase());
      b.onclick = () => { choice.accent = b.dataset.c; root.querySelectorAll('.wl-sw').forEach((x) => x.classList.toggle('sel', x === b)); EX.settings.set('accent', b.dataset.c); };
    });
    // ---- step 3: language
    root.querySelectorAll('.wl-lg').forEach((b) => { b.onclick = () => { choice.lang = b.dataset.l; root.querySelectorAll('.wl-lg').forEach((x) => x.classList.toggle('sel', x === b)); }; });
    // ---- step 4: editor
    const fs = root.querySelector('#wlFs'); const code = root.querySelector('.wl-code');
    const paintFs = () => { fs.style.setProperty('--p', ((fs.value - 10) / 10) * 100 + '%'); code.style.setProperty('--fs', fs.value * 1.08 + 'px'); };
    fs.oninput = () => { choice.fontSize = Number(fs.value); paintFs(); }; paintFs();
    root.querySelectorAll('.wl-sws').forEach((b) => { b.onclick = () => { const v = !b.classList.contains('on'); b.classList.toggle('on', v); choice[b.dataset.o] = v; }; });

    go(0);
  }

  EX.welcome = { show, done };
  const forced = new URLSearchParams(location.search).get('welcome');
  if (document.querySelector('.stage') && (forced || !done())) {
    if (forced) { try { localStorage.removeItem(KEY); } catch (_) {} }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
  }
})();
