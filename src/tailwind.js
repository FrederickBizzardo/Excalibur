// Tailwind CSS IntelliSense.
// 1. Official: installing the pack downloads Tailwind Labs' own language server (`@tailwindcss/language-server`, the engine
//    behind their VS Code extension) with npm and talks to it over the Language Server Protocol. It reads the project's
//    own tailwind.config (custom colours, plugins) and answers completions and hovers itself.
// 2. Fallback (no Node.js / no npm): the official default theme and palette from the `tailwindcss` package are downloaded
//    and the class list is derived from them in the browser. Less complete, but still sourced from Tailwind's files.
(function () {
  const EX = window.EX;
  const VERSION = '3.4.17';
  const BASE = 'https://cdn.jsdelivr.net/npm/tailwindcss@' + VERSION + '/';
  const KEY = 'ex.tailwind.' + VERSION;
  let data = null; // { classes: [[name, css, color?]], variants: [[name, doc]] }

  /* ------------------------------------------------------------ fetching the official files */
  async function get(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error('Could not download ' + url.replace(BASE, '') + ' (' + r.status + ')');
    return r.text();
  }
  function loadTheme(configSrc, colorsSrc) {
    const colors = new Function('log', colorsSrc.replace(/^\s*import[^\n]*\n/m, '').replace('export default', 'return'))({ warn() {} });
    ['lightBlue', 'warmGray', 'trueGray', 'coolGray', 'blueGray'].forEach((k) => { try { delete colors[k]; } catch (_) {} });
    const mod = { exports: {} };
    new Function('module', 'require', configSrc)(mod, () => ({}));
    const raw = mod.exports.theme;
    const cache = {};
    const neg = (scale) => { const o = {}; Object.keys(scale || {}).forEach((k) => { const v = scale[k]; if (v === '0' || v === '0px' || k === 'auto') return; o['-' + k] = typeof v === 'string' ? (v.startsWith('-') ? v.slice(1) : '-' + v) : v; }); return o; };
    const theme = (path, dflt) => {
      const parts = String(path).split('.');
      let cur = resolve(parts[0]);
      for (let i = 1; i < parts.length && cur != null; i++) cur = cur[parts[i]];
      return cur == null ? dflt : cur;
    };
    function resolve(key) {
      if (key in cache) return cache[key];
      cache[key] = {};
      let v = raw[key];
      if (typeof v === 'function') v = v({ theme, colors, negative: neg, breakpoints: (s) => s });
      return (cache[key] = v || {});
    }
    return { resolve, colors };
  }

  /* ------------------------------------------------------------ utility generators (what each theme key produces) */
  const flat = (obj, prefix = '') => Object.entries(obj || {}).flatMap(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? flat(v, prefix + (k === 'DEFAULT' ? '' : k + '-')) : [[(prefix + (k === 'DEFAULT' ? '' : k)).replace(/-$/, ''), v]]));
  const isColor = (v) => typeof v === 'string' && /^(#|rgb|hsl|transparent|currentColor|inherit)/.test(v);
  const css = (props, v) => props.map((p) => p + ': ' + v + ';').join('\n');

  function build(T) {
    const out = [];
    const add = (name, c, color) => out.push(color ? [name, c, color] : [name, c]);
    const scale = (prefix, props, key, neg) => flat(T.resolve(key)).forEach(([k, v]) => {
      if (typeof v !== 'string' && typeof v !== 'number') return;
      add(k === '' ? prefix : prefix + '-' + k, css(props, v));
      if (neg && /^[0-9.]+$|^[0-9]+\/[0-9]+$|^full$/.test(k) && !/^0$/.test(k) && typeof v === 'string') add('-' + prefix + '-' + k, css(props, '-' + v));
    });
    const colorsOf = (prefix, props) => flat(T.colors).forEach(([k, v]) => { if (isColor(v)) add(prefix + '-' + k, css(props, v), v); });
    const sp = 'spacing';
    [['p', ['padding']], ['px', ['padding-left', 'padding-right']], ['py', ['padding-top', 'padding-bottom']], ['pt', ['padding-top']], ['pr', ['padding-right']], ['pb', ['padding-bottom']], ['pl', ['padding-left']],
      ['gap', ['gap']], ['gap-x', ['column-gap']], ['gap-y', ['row-gap']], ['space-x', ['margin-left /* between children */']], ['space-y', ['margin-top /* between children */']],
      ['scroll-m', ['scroll-margin']], ['scroll-p', ['scroll-padding']], ['indent', ['text-indent']]].forEach(([p, pr]) => scale(p, pr, p.startsWith('space') ? 'space' : p === 'indent' ? 'textIndent' : p.startsWith('scroll') ? 'spacing' : p.startsWith('gap') ? 'gap' : 'padding'));
    [['m', ['margin']], ['mx', ['margin-left', 'margin-right']], ['my', ['margin-top', 'margin-bottom']], ['mt', ['margin-top']], ['mr', ['margin-right']], ['mb', ['margin-bottom']], ['ml', ['margin-left']]].forEach(([p, pr]) => scale(p, pr, 'margin', true));
    [['inset', ['inset']], ['inset-x', ['left', 'right']], ['inset-y', ['top', 'bottom']], ['top', ['top']], ['right', ['right']], ['bottom', ['bottom']], ['left', ['left']]].forEach(([p, pr]) => scale(p, pr, 'inset', true));
    [['w', ['width'], 'width'], ['h', ['height'], 'height'], ['min-w', ['min-width'], 'minWidth'], ['min-h', ['min-height'], 'minHeight'], ['max-w', ['max-width'], 'maxWidth'], ['max-h', ['max-height'], 'maxHeight'], ['size', ['width', 'height'], 'size'], ['basis', ['flex-basis'], 'flexBasis'],
      ['translate-x', ['transform: translateX'], 'translate'], ['translate-y', ['transform: translateY'], 'translate'], ['rotate', ['transform: rotate'], 'rotate'], ['scale', ['transform: scale'], 'scale'], ['skew-x', ['transform: skewX'], 'skew'], ['skew-y', ['transform: skewY'], 'skew'],
      ['rounded', ['border-radius'], 'borderRadius'], ['rounded-t', ['border-top-left-radius', 'border-top-right-radius'], 'borderRadius'], ['rounded-b', ['border-bottom-left-radius', 'border-bottom-right-radius'], 'borderRadius'], ['rounded-l', ['border-top-left-radius', 'border-bottom-left-radius'], 'borderRadius'], ['rounded-r', ['border-top-right-radius', 'border-bottom-right-radius'], 'borderRadius'],
      ['border', ['border-width'], 'borderWidth'], ['border-x', ['border-left-width', 'border-right-width'], 'borderWidth'], ['border-y', ['border-top-width', 'border-bottom-width'], 'borderWidth'], ['border-t', ['border-top-width'], 'borderWidth'], ['border-r', ['border-right-width'], 'borderWidth'], ['border-b', ['border-bottom-width'], 'borderWidth'], ['border-l', ['border-left-width'], 'borderWidth'],
      ['ring', ['box-shadow: ring width'], 'ringWidth'], ['ring-offset', ['ring-offset-width'], 'ringOffsetWidth'], ['outline', ['outline-width'], 'outlineWidth'], ['outline-offset', ['outline-offset'], 'outlineOffset'],
      ['shadow', ['box-shadow'], 'boxShadow'], ['opacity', ['opacity'], 'opacity'], ['z', ['z-index'], 'zIndex'], ['order', ['order'], 'order'], ['grow', ['flex-grow'], 'flexGrow'], ['shrink', ['flex-shrink'], 'flexShrink'], ['flex', ['flex'], 'flex'],
      ['leading', ['line-height'], 'lineHeight'], ['tracking', ['letter-spacing'], 'letterSpacing'], ['font', ['font-weight'], 'fontWeight'], ['columns', ['columns'], 'columns'], ['line-clamp', ['-webkit-line-clamp'], 'lineClamp'], ['aspect', ['aspect-ratio'], 'aspectRatio'],
      ['grid-cols', ['grid-template-columns'], 'gridTemplateColumns'], ['grid-rows', ['grid-template-rows'], 'gridTemplateRows'], ['col', ['grid-column'], 'gridColumn'], ['col-start', ['grid-column-start'], 'gridColumnStart'], ['col-end', ['grid-column-end'], 'gridColumnEnd'], ['row', ['grid-row'], 'gridRow'], ['row-start', ['grid-row-start'], 'gridRowStart'], ['row-end', ['grid-row-end'], 'gridRowEnd'], ['auto-cols', ['grid-auto-columns'], 'gridAutoColumns'], ['auto-rows', ['grid-auto-rows'], 'gridAutoRows'],
      ['blur', ['filter: blur'], 'blur'], ['brightness', ['filter: brightness'], 'brightness'], ['contrast', ['filter: contrast'], 'contrast'], ['grayscale', ['filter: grayscale'], 'grayscale'], ['hue-rotate', ['filter: hue-rotate'], 'hueRotate'], ['invert', ['filter: invert'], 'invert'], ['saturate', ['filter: saturate'], 'saturate'], ['sepia', ['filter: sepia'], 'sepia'], ['drop-shadow', ['filter: drop-shadow'], 'dropShadow'],
      ['backdrop-blur', ['backdrop-filter: blur'], 'backdropBlur'], ['backdrop-brightness', ['backdrop-filter: brightness'], 'backdropBrightness'], ['backdrop-opacity', ['backdrop-filter: opacity'], 'backdropOpacity'],
      ['duration', ['transition-duration'], 'transitionDuration'], ['delay', ['transition-delay'], 'transitionDelay'], ['ease', ['transition-timing-function'], 'transitionTimingFunction'], ['transition', ['transition-property'], 'transitionProperty'], ['animate', ['animation'], 'animation'], ['cursor', ['cursor'], 'cursor'], ['list', ['list-style-type'], 'listStyleType'], ['object', ['object-position'], 'objectPosition'], ['origin', ['transform-origin'], 'transformOrigin'], ['underline-offset', ['text-underline-offset'], 'textUnderlineOffset'], ['decoration', ['text-decoration-thickness'], 'textDecorationThickness'],
    ].forEach(([p, pr, key]) => {
      const neg = ['translate-x', 'translate-y', 'rotate', 'skew-x', 'skew-y', 'z', 'order', 'hue-rotate', 'scale'].includes(p);
      flat(T.resolve(key)).forEach(([k, v]) => {
        const val = Array.isArray(v) ? v.join(', ') : v;
        if (typeof val !== 'string' && typeof val !== 'number') return;
        add(k === '' ? p : p + '-' + k, css(pr, val));
        if (neg && k && !/^0(px)?$/.test(k) && k !== 'auto' && k !== 'px' && /^[0-9.]+$|\//.test(k)) add('-' + p + '-' + k, css(pr, typeof val === 'string' && /^[0-9.]/.test(val) ? '-' + val : val));
      });
    });
    // font sizes (value is [size, {lineHeight}]) and families
    flat(T.resolve('fontSize')).forEach(([k, v]) => { const sz = Array.isArray(v) ? v[0] : v; const lh = Array.isArray(v) && v[1] && v[1].lineHeight; if (typeof sz === 'string') add('text-' + k, 'font-size: ' + sz + ';' + (lh ? '\nline-height: ' + lh + ';' : '')); });
    Object.entries(T.resolve('fontFamily')).forEach(([k, v]) => add('font-' + k, 'font-family: ' + (Array.isArray(v) ? v.join(', ') : v) + ';'));
    // colours for every colour utility
    [['text', ['color']], ['bg', ['background-color']], ['border', ['border-color']], ['border-x', ['border-left-color', 'border-right-color']], ['border-y', ['border-top-color', 'border-bottom-color']], ['border-t', ['border-top-color']], ['border-b', ['border-bottom-color']], ['border-l', ['border-left-color']], ['border-r', ['border-right-color']],
      ['ring', ['--tw-ring-color']], ['ring-offset', ['--tw-ring-offset-color']], ['outline', ['outline-color']], ['fill', ['fill']], ['stroke', ['stroke']], ['from', ['--tw-gradient-from']], ['via', ['--tw-gradient-via']], ['to', ['--tw-gradient-to']], ['divide', ['border-color /* between children */']], ['accent', ['accent-color']], ['caret', ['caret-color']], ['decoration', ['text-decoration-color']], ['shadow', ['--tw-shadow-color']], ['placeholder', ['color /* placeholder */']],
    ].forEach(([p, pr]) => colorsOf(p, pr));
    return out;
  }

  // keyword utilities (no theme value): display, flex, grid, position, text/overflow/etc.
  const STATIC = `
block:display: block; inline-block:display: inline-block; inline:display: inline; flex:display: flex; inline-flex:display: inline-flex; grid:display: grid; inline-grid:display: inline-grid; contents:display: contents; hidden:display: none; table:display: table; flow-root:display: flow-root;
static:position: static; fixed:position: fixed; absolute:position: absolute; relative:position: relative; sticky:position: sticky;
visible:visibility: visible; invisible:visibility: hidden; collapse:visibility: collapse;
flex-row:flex-direction: row; flex-row-reverse:flex-direction: row-reverse; flex-col:flex-direction: column; flex-col-reverse:flex-direction: column-reverse; flex-wrap:flex-wrap: wrap; flex-wrap-reverse:flex-wrap: wrap-reverse; flex-nowrap:flex-wrap: nowrap;
items-start:align-items: flex-start; items-end:align-items: flex-end; items-center:align-items: center; items-baseline:align-items: baseline; items-stretch:align-items: stretch;
justify-normal:justify-content: normal; justify-start:justify-content: flex-start; justify-end:justify-content: flex-end; justify-center:justify-content: center; justify-between:justify-content: space-between; justify-around:justify-content: space-around; justify-evenly:justify-content: space-evenly; justify-stretch:justify-content: stretch;
justify-items-center:justify-items: center; justify-self-center:justify-self: center; self-auto:align-self: auto; self-start:align-self: flex-start; self-end:align-self: flex-end; self-center:align-self: center; self-stretch:align-self: stretch;
content-center:align-content: center; content-start:align-content: flex-start; content-end:align-content: flex-end; content-between:align-content: space-between; place-items-center:place-items: center; place-content-center:place-content: center; place-self-center:place-self: center;
text-left:text-align: left; text-center:text-align: center; text-right:text-align: right; text-justify:text-align: justify; text-start:text-align: start; text-end:text-align: end;
text-wrap:text-wrap: wrap; text-nowrap:text-wrap: nowrap; text-balance:text-wrap: balance; text-ellipsis:text-overflow: ellipsis; text-clip:text-overflow: clip; truncate:overflow: hidden;\ntext-overflow: ellipsis;\nwhite-space: nowrap;
uppercase:text-transform: uppercase; lowercase:text-transform: lowercase; capitalize:text-transform: capitalize; normal-case:text-transform: none; italic:font-style: italic; not-italic:font-style: normal;
underline:text-decoration-line: underline; overline:text-decoration-line: overline; line-through:text-decoration-line: line-through; no-underline:text-decoration-line: none; antialiased:-webkit-font-smoothing: antialiased; subpixel-antialiased:-webkit-font-smoothing: auto;
whitespace-normal:white-space: normal; whitespace-nowrap:white-space: nowrap; whitespace-pre:white-space: pre; whitespace-pre-line:white-space: pre-line; whitespace-pre-wrap:white-space: pre-wrap; break-normal:overflow-wrap: normal; break-words:overflow-wrap: break-word; break-all:word-break: break-all;
overflow-auto:overflow: auto; overflow-hidden:overflow: hidden; overflow-clip:overflow: clip; overflow-visible:overflow: visible; overflow-scroll:overflow: scroll; overflow-x-auto:overflow-x: auto; overflow-y-auto:overflow-y: auto; overflow-x-hidden:overflow-x: hidden; overflow-y-hidden:overflow-y: hidden; overflow-y-scroll:overflow-y: scroll;
border-solid:border-style: solid; border-dashed:border-style: dashed; border-dotted:border-style: dotted; border-double:border-style: double; border-none:border-style: none; divide-x:border-right-width: 1px /* between children */; divide-y:border-bottom-width: 1px /* between children */;
object-contain:object-fit: contain; object-cover:object-fit: cover; object-fill:object-fit: fill; object-none:object-fit: none; bg-cover:background-size: cover; bg-contain:background-size: contain; bg-center:background-position: center; bg-no-repeat:background-repeat: no-repeat; bg-repeat:background-repeat: repeat; bg-fixed:background-attachment: fixed; bg-clip-text:background-clip: text;
bg-none:background-image: none; bg-gradient-to-t:background-image: linear-gradient(to top, var(--tw-gradient-stops)); bg-gradient-to-r:background-image: linear-gradient(to right, var(--tw-gradient-stops)); bg-gradient-to-b:background-image: linear-gradient(to bottom, var(--tw-gradient-stops)); bg-gradient-to-l:background-image: linear-gradient(to left, var(--tw-gradient-stops)); bg-gradient-to-br:background-image: linear-gradient(to bottom right, var(--tw-gradient-stops)); bg-gradient-to-tr:background-image: linear-gradient(to top right, var(--tw-gradient-stops));
pointer-events-none:pointer-events: none; pointer-events-auto:pointer-events: auto; select-none:user-select: none; select-text:user-select: text; select-all:user-select: all; resize:resize: both; resize-none:resize: none; appearance-none:appearance: none; sr-only:position: absolute;\nwidth: 1px;\nheight: 1px;\noverflow: hidden;\nclip: rect(0, 0, 0, 0);
mx-auto:margin-left: auto;\nmargin-right: auto; my-auto:margin-top: auto;\nmargin-bottom: auto; container:width: 100%; /* plus a max-width at each breakpoint */ box-border:box-sizing: border-box; box-content:box-sizing: content-box; float-left:float: left; float-right:float: right; clear-both:clear: both; isolate:isolation: isolate;
transform:transform: translate(var(--tw-translate-x), var(--tw-translate-y)) rotate(var(--tw-rotate)) skew(var(--tw-skew-x), var(--tw-skew-y)) scale(var(--tw-scale-x), var(--tw-scale-y)); transform-none:transform: none; transition-none:transition-property: none; filter:filter: var(--tw-blur) var(--tw-brightness) …; blur:filter: blur(8px); backdrop-blur:backdrop-filter: blur(8px);
shadow-none:box-shadow: 0 0 #0000; ring-inset:--tw-ring-inset: inset; outline-none:outline: 2px solid transparent;\noutline-offset: 2px; outline-dashed:outline-style: dashed; list-inside:list-style-position: inside; list-outside:list-style-position: outside; align-top:vertical-align: top; align-middle:vertical-align: middle; align-bottom:vertical-align: bottom;
mix-blend-multiply:mix-blend-mode: multiply; mix-blend-screen:mix-blend-mode: screen; will-change-transform:will-change: transform; touch-none:touch-action: none; snap-x:scroll-snap-type: x var(--tw-scroll-snap-strictness); snap-center:scroll-snap-align: center; snap-start:scroll-snap-align: start; scroll-smooth:scroll-behavior: smooth; font-bold:font-weight: 700;`;
  function statics() { return STATIC.split(/;\s*(?=[a-z\-0-9]+:)/).map((s) => s.trim()).filter(Boolean).map((s) => { const i = s.indexOf(':'); return [s.slice(0, i), s.slice(i + 1).trim().replace(/;$/, '') + ';'].map((x, k) => (k === 1 ? x.replace(/\\n/g, '\n') : x)); }); }

  /* ------------------------------------------------------------ variants (hover:, md:, dark: ...) */
  function variants(T) {
    const out = [];
    Object.entries(T.resolve('screens')).forEach(([k, v]) => out.push([k, '@media (min-width: ' + (typeof v === 'string' ? v : v.min || v) + ')']));
    [['hover', ':hover'], ['focus', ':focus'], ['focus-within', ':focus-within'], ['focus-visible', ':focus-visible'], ['active', ':active'], ['visited', ':visited'], ['disabled', ':disabled'], ['enabled', ':enabled'], ['checked', ':checked'], ['required', ':required'], ['invalid', ':invalid'], ['placeholder', '::placeholder'], ['first', ':first-child'], ['last', ':last-child'], ['odd', ':nth-child(odd)'], ['even', ':nth-child(even)'], ['empty', ':empty'],
      ['group-hover', '.group:hover &'], ['group-focus', '.group:focus &'], ['peer-checked', '.peer:checked ~ &'], ['peer-focus', '.peer:focus ~ &'], ['before', '::before'], ['after', '::after'], ['selection', '::selection'], ['marker', '::marker'], ['file', '::file-selector-button'],
      ['dark', '@media (prefers-color-scheme: dark)  /* or .dark & with darkMode: "class" */'], ['print', '@media print'], ['motion-safe', '@media (prefers-reduced-motion: no-preference)'], ['motion-reduce', '@media (prefers-reduced-motion: reduce)'], ['portrait', '@media (orientation: portrait)'], ['landscape', '@media (orientation: landscape)'], ['rtl', '[dir="rtl"] &'], ['ltr', '[dir="ltr"] &'], ['open', '[open]'], ['supports-[…]', '@supports (…)'], ['aria-checked', '[aria-checked="true"]'], ['aria-expanded', '[aria-expanded="true"]'], ['aria-selected', '[aria-selected="true"]'],
    ].forEach((x) => out.push(x));
    return out;
  }

  /* ------------------------------------------------------------ install / state */
  async function download() {
    const [cfg, colors] = await Promise.all([get(BASE + 'stubs/config.full.js'), get(BASE + 'src/public/colors.js')]);
    const T = loadTheme(cfg, colors);
    const seen = new Set();
    const classes = [...build(T), ...statics()].filter(([n]) => (seen.has(n) ? false : seen.add(n)));
    const d = { version: VERSION, classes, variants: variants(T) };
    try { localStorage.setItem(KEY, JSON.stringify(d)); } catch (_) {}
    data = d;
    return d;
  }
  function cached() {
    if (data) return data;
    try { const c = localStorage.getItem(KEY); if (c) data = JSON.parse(c); } catch (_) {}
    return data;
  }
  const on = () => !!(EX.store && EX.store.isOn('tailwind'));
  let lsReady = false;
  EX.tailwind = {
    version: VERSION,
    mode: () => (lsReady ? 'official-server' : cached() ? 'offline-theme' : 'none'),
    // returns a one-line description of what was installed
    async install() {
      let st = null;
      try { st = await EX.invoke('tw_status', {}, { quiet: true }); } catch (_) {}
      if (st && st.node && st.npm) {
        try {
          if (!st.installed) await EX.invoke('tw_install', {}, { quiet: true });
          await startServer();
          const v = (await EX.invoke('tw_status', {}, { quiet: true })).version;
          return 'Official Tailwind language server ' + v + ' running (reads your tailwind.config)';
        } catch (err) { console.warn('[Excalibur] tailwind server:', EX.errText(err)); }
      }
      const d = cached() || (await download());
      return 'Offline mode: ' + d.classes.length + ' classes from the official Tailwind ' + d.version + ' theme' + (st && !(st.node && st.npm) ? ' (install Node.js for the full official server)' : '');
    },
    async remove() { data = null; try { localStorage.removeItem(KEY); } catch (_) {} await stopServer(); try { await EX.invoke('tw_remove', {}, { quiet: true }); } catch (_) {} },
    count: () => (cached() ? cached().classes.length : 0),
    start: () => startServer().catch(() => {}),
  };

  /* ------------------------------------------------------------ completions + hover */
  const LANGS = ['html', 'javascript', 'typescript', 'css', 'scss', 'less', 'php', 'ruby', 'razor', 'handlebars', 'twig', 'liquid', 'pug', 'markdown', 'xml'];
  const CLASS_CTX = /(?:\bclass|\bclassName|\bclass:list|\[class\]|\bclassNames?|\btw|\bcn|\bclsx|\bcva|\btwMerge)\s*[=(:]?\s*[{\[(]?\s*(?:[`"'][^`"']*|[^`"']*\s)$/;
  const APPLY_CTX = /@apply\s+[^;{}]*$/;
  function inClass(model, pos) {
    const from = Math.max(1, pos.lineNumber - 6);
    const before = model.getValueInRange({ startLineNumber: from, startColumn: 1, endLineNumber: pos.lineNumber, endColumn: pos.column });
    if (APPLY_CTX.test(before)) return true;
    const lang = model.getLanguageId();
    if (lang === 'css' || lang === 'scss' || lang === 'less') return false;
    const m = /(?:\bclass|\bclassName|:class|\bclass:list|\[class\]|\[ngClass\])\s*=\s*(?:\{\s*)?(?:`|"|')([^"'`]*)$/.exec(before) || /(?:\bcn|\bclsx|\bcva|\btw|\btwMerge|\bclassNames)\(\s*(?:[^()]*?,\s*)?(?:`|"|')([^"'`]*)$/.exec(before);
    return !!m;
  }
  const hexOf = (c) => (c && /^#/.test(c) ? c : null);
  require(['vs/editor/editor.main'], function () {
    const monaco = window.monaco;
    LANGS.forEach((lang) => EX.safe(() => {
      monaco.languages.registerCompletionItemProvider(lang, {
        triggerCharacters: ['"', "'", ' ', '-', ':', '/', '['],
        provideCompletionItems(model, pos) {
          if (!on() || lsReady) return null;
          const d = cached(); if (!d || !inClass(model, pos)) return null;
          const line = model.getLineContent(pos.lineNumber).slice(0, pos.column - 1);
          const tok = /[^\s"'`{}()]*$/.exec(line)[0];
          const colon = tok.lastIndexOf(':');
          const startCol = pos.column - (tok.length - (colon + 1));
          const range = { startLineNumber: pos.lineNumber, endLineNumber: pos.lineNumber, startColumn: startCol, endColumn: pos.column };
          const K = monaco.languages.CompletionItemKind;
          const items = d.classes.map(([name, c, color]) => ({
            label: name, kind: color ? K.Color : K.Constant, range, insertText: name, sortText: '1' + name,
            detail: c.split('\n')[0].slice(0, 64), documentation: { value: '```css\n.' + name.replace(/[:/.]/g, '\\$&') + ' {\n' + c.split('\n').map((l) => '  ' + l).join('\n') + '\n}\n```\n*Tailwind CSS ' + d.version + '*' },
            ...(hexOf(color) ? { documentation: hexOf(color) } : {}),
          }));
          if (colon < 0) d.variants.forEach(([n, doc]) => items.push({ label: n + ':', kind: K.Keyword, range, insertText: n + ':', sortText: '2' + n, command: { id: 'editor.action.triggerSuggest' }, detail: 'variant', documentation: { value: '`' + doc + '`' } }));
          return { suggestions: items };
        },
      });
      monaco.languages.registerHoverProvider(lang, {
        provideHover(model, pos) {
          if (!on() || lsReady) return null;
          const d = cached(); if (!d || !inClass(model, pos)) return null;
          const line = model.getLineContent(pos.lineNumber);
          let s = pos.column - 1, e = pos.column - 1;
          while (s > 0 && /[^\s"'`{}()]/.test(line[s - 1])) s--;
          while (e < line.length && /[^\s"'`{}()]/.test(line[e])) e++;
          const word = line.slice(s, e); if (!word) return null;
          const parts = word.split(':'); const util = parts.pop(); const vs = parts;
          const hit = d.classes.find(([n]) => n === util.replace(/^!/, ''));
          if (!hit) return null;
          const vdocs = vs.map((v) => (d.variants.find(([n]) => n === v) || [v, '?'])[1]);
          const body = hit[1].split('\n').map((l) => '  ' + l).join('\n');
          const sel = '.' + word.replace(/[:/.]/g, '\\$&');
          const css = vdocs.length ? vdocs.map((v) => (v.startsWith('@') ? v + ' { ' + sel + ' { … } }' : sel + v)).join(' + ') + ' {\n' + body + '\n}' : sel + ' {\n' + body + '\n}';
          return { range: new monaco.Range(pos.lineNumber, s + 1, pos.lineNumber, e + 1), contents: [{ value: '```css\n' + css + '\n```' }, { value: '*Tailwind CSS ' + d.version + '*' }] };
        },
      });
    }, null, 'tailwind ' + lang));
  });

  /* ------------------------------------------------------------ Language Server Protocol client */
  const SID = 'tailwind';
  let nextId = 0, pending = {}, docs = new Map(), ws = null, unlisten = [], starting = null, serverInfo = null;
  const rpc = (method, params) => new Promise((res, rej) => { const id = ++nextId; pending[id] = [res, rej]; send({ jsonrpc: '2.0', id, method, params }); setTimeout(() => { if (pending[id]) { delete pending[id]; rej(new Error('timeout ' + method)); } }, 15000); });
  const notify = (method, params) => send({ jsonrpc: '2.0', method, params });
  const send = (o) => EX.invoke('lsp_send', { id: SID, message: JSON.stringify(o) }, { quiet: true }).catch(() => {});
  const LSP_LANG = { html: 'html', javascript: 'javascript', typescript: 'typescript', css: 'css', scss: 'scss', less: 'less', php: 'php', vue: 'vue', svelte: 'svelte', markdown: 'markdown', ruby: 'erb', razor: 'razor', handlebars: 'handlebars', twig: 'twig', liquid: 'liquid', pug: 'jade' };
  const EXT = { html: 'html', javascript: 'js', typescript: 'ts', css: 'css', scss: 'scss', less: 'less', php: 'php', markdown: 'md', ruby: 'erb', razor: 'cshtml', handlebars: 'hbs', twig: 'twig', liquid: 'liquid', pug: 'pug' };
  function docUri(model) {
    const lang = model.getLanguageId();
    const p = model.uri.scheme === 'file' ? model.uri.fsPath : null;
    if (p) {
      const ext = (p.split('.').pop() || '').toLowerCase();
      if (!p.startsWith(ws)) return null;
      return { uri: 'file://' + encodeURI(p), languageId: ext === 'jsx' ? 'javascriptreact' : ext === 'tsx' ? 'typescriptreact' : ext === 'vue' ? 'vue' : ext === 'svelte' ? 'svelte' : LSP_LANG[lang] || lang };
    }
    return { uri: 'file://' + encodeURI(ws) + '/untitled-' + (model.id || 'x').replace(/\W/g, '') + '.' + (EXT[lang] || 'html'), languageId: LSP_LANG[lang] || lang };
  }
  function openModel(model) {
    if (!lsReady || docs.has(model.uri.toString()) || !LSP_LANG[model.getLanguageId()] && !/\.(jsx|tsx|vue|svelte)$/.test(model.uri.path)) return;
    const d = docUri(model); if (!d) return;
    const entry = { uri: d.uri, version: 1, lang: d.languageId };
    docs.set(model.uri.toString(), entry);
    notify('textDocument/didOpen', { textDocument: { uri: d.uri, languageId: d.languageId, version: 1, text: model.getValue() } });
    model.onDidChangeContent(() => { entry.version++; notify('textDocument/didChange', { textDocument: { uri: d.uri, version: entry.version }, contentChanges: [{ text: model.getValue() }] }); });
    model.onWillDispose(() => { docs.delete(model.uri.toString()); notify('textDocument/didClose', { textDocument: { uri: d.uri } }); });
    model.onDidChangeLanguage(() => { /* reopen under the new language */ notify('textDocument/didClose', { textDocument: { uri: d.uri } }); docs.delete(model.uri.toString()); openModel(model); });
  }
  const cfg = () => ({ tailwindCSS: { includeLanguages: {}, classAttributes: ['class', 'className', 'ngClass', 'class:list'], classFunctions: ['clsx', 'cn', 'cva', 'tw', 'twMerge'], validate: true, emmetCompletions: false, experimental: { classRegex: [] }, lint: { cssConflict: 'warning', invalidApply: 'error', invalidScreen: 'error', invalidVariant: 'error', invalidConfigPath: 'error', invalidTailwindDirective: 'error', recommendedVariantOrder: 'warning' }, colorDecorators: true, hovers: true, suggestions: true, codeActions: true, rootFontSize: 16, showPixelEquivalents: true }, editor: { tabSize: 2 } });
  function onMessage(m) {
    if (m.id !== undefined && m.method) { // request from the server
      let result = null;
      if (m.method === 'workspace/configuration') result = (m.params.items || []).map((i) => (i.section === 'tailwindCSS' ? cfg().tailwindCSS : i.section === 'editor' ? cfg().editor : null));
      else if (m.method === '@/tailwindCSS/getConfiguration') result = cfg().tailwindCSS;
      else if (m.method === 'workspace/workspaceFolders') result = [{ uri: 'file://' + encodeURI(ws), name: 'workspace' }];
      send({ jsonrpc: '2.0', id: m.id, result });
    } else if (m.id !== undefined && pending[m.id]) { const [res, rej] = pending[m.id]; delete pending[m.id]; m.error ? rej(new Error(m.error.message)) : res(m.result); }
  }
  async function startServer() {
    if (lsReady) return;
    if (starting) return starting;
    starting = (async () => {
      ws = EX.root || (await EX.invoke('tw_scratch', {}, { quiet: true }));
      const ev = window.__TAURI__.event;
      unlisten.push(await ev.listen('lsp-message', (e) => { if (e.payload.id === SID) { try { onMessage(JSON.parse(e.payload.data)); } catch (_) {} } }));
      unlisten.push(await ev.listen('lsp-exit', (e) => { if (e.payload === SID) { lsReady = false; docs.clear(); } }));
      await EX.invoke('lsp_start', { id: SID }, { quiet: true });
      const root = 'file://' + encodeURI(ws);
      serverInfo = await rpc('initialize', { processId: null, clientInfo: { name: 'Excalibur' }, rootUri: root, workspaceFolders: [{ uri: root, name: 'workspace' }],
        capabilities: { workspace: { configuration: true, workspaceFolders: true }, textDocument: { synchronization: { didSave: false }, completion: { completionItem: { documentationFormat: ['markdown', 'plaintext'], snippetSupport: false, resolveSupport: { properties: ['documentation', 'detail'] } } }, hover: { contentFormat: ['markdown', 'plaintext'] } } } });
      notify('initialized', {});
      lsReady = true;
      monaco_ready.then((monaco) => monaco.editor.getModels().forEach(openModel));
    })().finally(() => { starting = null; });
    return starting;
  }
  async function stopServer() { if (!lsReady && !serverInfo) return; lsReady = false; docs.clear(); serverInfo = null; try { await EX.invoke('lsp_stop', { id: SID }, { quiet: true }); } catch (_) {} unlisten.forEach((u) => u()); unlisten = []; }
  const monaco_ready = new Promise((r) => require(['vs/editor/editor.main'], () => r(window.monaco)));
  monaco_ready.then((monaco) => {
    monaco.editor.onDidCreateModel(openModel);
    const K = monaco.languages.CompletionItemKind;
    const toMd = (c) => (typeof c === 'string' ? { value: c } : Array.isArray(c) ? { value: c.map((x) => (typeof x === 'string' ? x : '```' + (x.language || '') + '\n' + x.value + '\n```')).join('\n\n') } : c && c.language ? { value: '```' + c.language + '\n' + c.value + '\n```' } : c && c.value ? { value: c.value } : null);
    const rangeOf = (r) => new monaco.Range(r.start.line + 1, r.start.character + 1, r.end.line + 1, r.end.character + 1);
    const pos = (p) => ({ line: p.lineNumber - 1, character: p.column - 1 });
    Object.keys(LSP_LANG).concat(['javascript', 'typescript']).filter((v, i, a) => a.indexOf(v) === i).forEach((lang) => EX.safe(() => {
      monaco.languages.registerCompletionItemProvider(lang, {
        triggerCharacters: ['"', "'", '`', ' ', '-', ':', '/', '[', '(', ',', '.', '!', '@'],
        async provideCompletionItems(model, p) {
          if (!on() || !lsReady) return null;
          const entry = docs.get(model.uri.toString()); if (!entry) return null;
          let r; try { r = await rpc('textDocument/completion', { textDocument: { uri: entry.uri }, position: pos(p), context: { triggerKind: 1 } }); } catch (_) { return null; }
          const items = (r && r.items) || r || [];
          const word = model.getWordUntilPosition(p);
          return { incomplete: !!(r && r.isIncomplete), suggestions: items.map((it) => {
            const te = it.textEdit; const range = te && (te.range || te.replace) ? rangeOf(te.range || te.replace) : new monaco.Range(p.lineNumber, word.startColumn, p.lineNumber, p.column);
            const col = it.kind === 16;
            return { label: it.label, kind: col ? K.Color : it.kind === 14 ? K.Keyword : K.Constant, range, insertText: (te && te.newText) || it.insertText || it.label, sortText: it.sortText, filterText: it.filterText, detail: it.detail, documentation: typeof it.documentation === 'string' ? it.documentation : toMd(it.documentation), command: it.command && it.command.command === 'editor.action.triggerSuggest' ? { id: 'editor.action.triggerSuggest', title: '' } : undefined, _lsp: it };
          }) };
        },
        async resolveCompletionItem(item) {
          if (!lsReady || !item._lsp || item.documentation) return item;
          try { const r = await rpc('completionItem/resolve', item._lsp); const d = r.documentation; item.documentation = typeof d === 'string' ? d : toMd(d); if (r.detail) item.detail = r.detail; } catch (_) {}
          return item;
        },
      });
      monaco.languages.registerHoverProvider(lang, {
        async provideHover(model, p) {
          if (!on() || !lsReady) return null;
          const entry = docs.get(model.uri.toString()); if (!entry) return null;
          let r; try { r = await rpc('textDocument/hover', { textDocument: { uri: entry.uri }, position: pos(p) }); } catch (_) { return null; }
          if (!r || !r.contents) return null;
          const md = toMd(r.contents); if (!md) return null;
          return { range: r.range ? rangeOf(r.range) : undefined, contents: [md, { value: '*Tailwind CSS language server (official)*' }] };
        },
      });
    }, null, 'tailwind lsp ' + lang));
  });
  // resume after a restart when the pack is already installed
  window.addEventListener('load', () => setTimeout(() => { if (on()) startServer().catch(() => {}); }, 2500));
})();
