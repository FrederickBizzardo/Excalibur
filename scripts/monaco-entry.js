// Entry for the Monaco bundle: exposes `window.monaco` and tells Monaco where its workers are.
import * as monaco from 'monaco-editor/editor/editor.main.js';

// the TypeScript API lives at monaco.typescript in current Monaco; the app (and most examples) use monaco.languages.typescript
if (!monaco.languages.typescript && monaco.typescript) monaco.languages.typescript = monaco.typescript;
// the same goes for the JSON, CSS and HTML language-service APIs (monaco.json / monaco.css / monaco.html)
for (const k of ['json', 'css', 'html']) if (monaco[k] && !monaco.languages[k]) monaco.languages[k] = monaco[k];
window.monaco = monaco;

// document.currentScript is only set while the bundle itself runs, so the folder is worked out here
const base = (document.currentScript && document.currentScript.src ? document.currentScript.src : location.href).replace(/[^/]*$/, '');
self.MonacoEnvironment = {
  getWorkerUrl(_id, label) {
    const file = label === 'typescript' || label === 'javascript' ? 'ts' : label === 'css' || label === 'scss' || label === 'less' ? 'css'
      : label === 'html' || label === 'handlebars' || label === 'razor' ? 'html' : label === 'json' ? 'json' : 'editor';
    return base + file + '.worker.js';
  },
};
