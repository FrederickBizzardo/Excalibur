// Bundles Monaco (the ES-module build from the monaco-editor package) into src/monaco/ so the static frontend can load it:
//   src/monaco/monaco.js + monaco.css      the editor, with every built-in language
//   src/monaco/*.worker.js                 the editor, TypeScript/JavaScript, CSS, HTML and JSON workers
// Run with `bun run monaco` after changing the monaco-editor version in package.json.
const esbuild = require('esbuild');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'src', 'monaco');
const m = (p) => path.join(root, 'node_modules', 'monaco-editor', 'esm', 'vs', p);

// One small patch to Monaco's TypeScript mode: it reads `modeConfiguration` only once, when the language first activates.
// Re-reading it whenever setModeConfiguration() is called lets the app switch the built-in completions, hovers, signature
// help and definitions off while a real language server answers them (see src/ls.js), and back on if the server stops.
const dynamicTsMode = {
  name: 'dynamic-ts-mode',
  setup(build) {
    build.onLoad({ filter: /features[\\/]typescript[\\/]tsMode\.js$/ }, (args) => {
      const text = fs.readFileSync(args.path, 'utf8');
      const needle = '\n  registerProviders();\n';
      if (!text.includes(needle)) throw new Error('tsMode.js changed: update the dynamic-ts-mode patch in scripts/monaco.js');
      return { contents: text.replace(needle, needle + '  defaults.onDidChange(() => registerProviders());\n'), loader: 'js' };
    });
  },
};

async function build() {
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const entry = path.join(__dirname, 'monaco-entry.js');
  const common = { bundle: true, minify: true, format: 'iife', target: 'safari15', legalComments: 'none', logLevel: 'warning', loader: { '.ttf': 'file' }, assetNames: '[name]' };
  await esbuild.build({ ...common, entryPoints: { monaco: entry }, outdir: out, plugins: [dynamicTsMode] });
  await esbuild.build({
    ...common,
    entryPoints: {
      'editor.worker': m('editor/editor.worker.js'),
      'ts.worker': m('language/typescript/ts.worker.js'),
      'css.worker': m('language/css/css.worker.js'),
      'html.worker': m('language/html/html.worker.js'),
      'json.worker': m('language/json/json.worker.js'),
    },
    outdir: out,
  });
  const version = JSON.parse(fs.readFileSync(path.join(root, 'node_modules', 'monaco-editor', 'package.json'), 'utf8')).version;
  fs.writeFileSync(path.join(out, 'VERSION'), version + '\n');
  fs.copyFileSync(path.join(root, 'node_modules', 'monaco-editor', 'LICENSE'), path.join(out, 'LICENSE'));
  console.log('bundled monaco-editor', version, '->', path.relative(root, out));
}

module.exports = { build, bundled: () => fs.existsSync(path.join(out, 'monaco.js')) };
if (require.main === module) build().catch((e) => { console.error(e); process.exit(1); });
