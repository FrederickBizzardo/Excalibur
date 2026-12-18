// Tiny stand-in for the AMD loader the app used with older Monaco builds: the code asks for 'vs/editor/editor.main'
// with require([...], callback); this loads the bundled editor (monaco/monaco.js, built by scripts/monaco.js) once
// and calls back when `window.monaco` exists.
(function () {
  let loading = null;
  function load() {
    if (window.monaco) return Promise.resolve(window.monaco);
    if (loading) return loading;
    loading = new Promise((resolve, reject) => {
      const base = (document.currentScript && document.currentScript.src ? document.currentScript.src : location.href).replace(/[^/]*$/, '') + 'monaco/';
      const css = document.createElement('link');
      css.rel = 'stylesheet'; css.href = base + 'monaco.css';
      document.head.appendChild(css); // appended after the app's own styles, as the old loader did
      const s = document.createElement('script');
      s.src = base + 'monaco.js';
      s.onload = () => resolve(window.monaco);
      s.onerror = () => reject(new Error('Could not load the editor'));
      document.head.appendChild(s);
    });
    return loading;
  }
  window.require = function (deps, ok, fail) {
    const list = Array.isArray(deps) ? deps : [deps];
    if (!list.every((d) => d === 'vs/editor/editor.main')) { if (fail) setTimeout(() => fail(new Error('Unsupported module ' + list.join(', '))), 0); return; }
    load().then((m) => { if (ok) ok(m); }, (e) => { if (fail) fail(e); else console.error(e); });
  };
  window.require.config = function () {};
})();
