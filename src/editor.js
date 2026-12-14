// Monaco editor: custom theme + syntax colours, per-language intellisense, tabs, saving, language dock.
(function () {
  const EX = (window.EX = window.EX || {});
  const { el, esc, path: P } = EX;
  const $ = (s) => document.querySelector(s);

  /* ------------------------------------------------------------ languages */
  const LANGS = [
    { id: 'plaintext', label: 'Plain Text', color: '#707070', ext: ['txt', 'log', ''] },
    { id: 'html', label: 'HTML', color: '#F0777F', ext: ['html', 'htm'] },
    { id: 'css', label: 'CSS', color: '#7AA2F7', ext: ['css'] },
    { id: 'javascript', label: 'JavaScript', color: '#E5C07B', ext: ['js', 'mjs', 'cjs', 'jsx'] },
    { id: 'typescript', label: 'TypeScript', color: '#6FCFCF', ext: ['ts', 'tsx'] },
    { id: 'json', label: 'JSON', color: '#9ECE8A', ext: ['json'] },
    { id: 'python', label: 'Python', color: '#B79CFF', ext: ['py'] },
    { id: 'java', label: 'Java', color: '#F59E7C', ext: ['java'] },
    { id: 'cpp', label: 'C++', color: '#7FB5E8', ext: ['c', 'h', 'cpp', 'cc', 'hpp'] },
    { id: 'rust', label: 'Rust', color: '#E58AAE', ext: ['rs'] },
  ];
  const DEFAULT_EXT = { plaintext: 'txt', html: 'html', css: 'css', javascript: 'js', typescript: 'ts', json: 'json', python: 'py', java: 'java', cpp: 'cpp', rust: 'rs' };
  // languages that can be executed (HTML / CSS / JSON / plain text are not programs)
  const RUNNABLE = { javascript: 1, typescript: 1, python: 1, java: 1, cpp: 1, rust: 1 };
  EX.langForPath = (p) => langForPath(p);
  const langById = (id) => LANGS.find((l) => l.id === id) || LANGS[0];
  const langForPath = (p) => {
    const e = P.ext(p);
    return (LANGS.find((l) => l.ext.includes(e)) || LANGS[0]).id;
  };

  /* ------------------------------------------------------------ syntax palette */
  const C = {
    decl: 'B79CFF',      // function, def, class, const, let, fn, import …
    modifier: 'F59E7C',  // static, public, async, final, pub, mut …
    control: 'E58AAE',   // if, for, return, try, match …
    constant: 'E5C07B',  // true, null, None, self …
    type: '6FCFCF',      // Types, int, string …
    func: '7AA2F7',      // foo( … )
    string: '9ECE8A',
    number: 'F2A66B',
    comment: '6E6E6E',
    punct: '8A8A8A',
    ident: 'D6D6D6',
  };

  function keywordLanguage(o) {
    const slash = !o.hash;
    return {
      defaultToken: '',
      decl: o.decl, modifier: o.modifier, control: o.control, constant: o.constant, types: o.types || [],
      tokenizer: {
        root: [
          ...(slash ? [[/\/\/.*$/, 'comment'], [/\/\*/, 'comment', '@comment']] : [[/#.*$/, 'comment']]),
          ...(o.cpp ? [[/#\s*[a-z]+/, 'keyword.decl']] : []),
          ...(o.triple ? [[/"""/, 'string', '@tdq'], [/'''/, 'string', '@tsq']] : []),
          [/"/, 'string', '@dq'],
          ...(o.charLit ? [[/'(?:\\.|[^\\'])'/, 'string']] : [[/'/, 'string', '@sq']]),
          ...(o.backtick ? [[/`/, 'string', '@bt']] : []),
          [/0[xX][\da-fA-F_]+|\d[\d_]*(\.\d+)?([eE][+-]?\d+)?/, 'number'],
          ...(o.annotation ? [[/@[A-Za-z_][\w.]*/, 'annotation']] : []),
          ...(o.macros ? [[/[a-zA-Z_]\w*!/, 'function']] : []),
          [/[a-zA-Z_$][\w$]*(?=\s*\()/, { cases: { '@decl': 'keyword.decl', '@modifier': 'keyword.modifier', '@control': 'keyword.control', '@constant': 'constant', '@types': 'type', '@default': 'function' } }],
          [/[A-Z][\w$]*/, { cases: { '@constant': 'constant', '@decl': 'keyword.decl', '@default': 'type' } }],
          [/[a-zA-Z_$][\w$]*/, { cases: { '@decl': 'keyword.decl', '@modifier': 'keyword.modifier', '@control': 'keyword.control', '@constant': 'constant', '@types': 'type', '@default': 'identifier' } }],
          [/[{}()[\]]/, 'delimiter.bracket'],
          [/[;,.:]/, 'delimiter'],
          [/[=+\-*/%<>!&|^~?]+/, 'operator'],
        ],
        comment: [[/[^/*]+/, 'comment'], [/\*\//, 'comment', '@pop'], [/[/*]/, 'comment']],
        dq: [[/[^\\"]+/, 'string'], [/\\./, 'string.escape'], [/"/, 'string', '@pop'], [/$/, 'string', '@pop']],
        sq: [[/[^\\']+/, 'string'], [/\\./, 'string.escape'], [/'/, 'string', '@pop'], [/$/, 'string', '@pop']],
        bt: [[/[^\\`$]+/, 'string'], [/\\./, 'string.escape'], [/\$\{[^}]*\}/, 'string.escape'], [/\$/, 'string'], [/`/, 'string', '@pop']],
        tdq: [[/[^\\"]+/, 'string'], [/\\./, 'string.escape'], [/"""/, 'string', '@pop'], [/"/, 'string']],
        tsq: [[/[^\\']+/, 'string'], [/\\./, 'string.escape'], [/'''/, 'string', '@pop'], [/'/, 'string']],
      },
    };
  }

  const JS_WORDS = {
    decl: ['function', 'class', 'const', 'let', 'var', 'import', 'export', 'from', 'default', 'extends', 'interface', 'type', 'enum', 'namespace', 'declare', 'module', 'as'],
    modifier: ['static', 'async', 'await', 'public', 'private', 'protected', 'readonly', 'abstract', 'get', 'set', 'new', 'typeof', 'instanceof', 'of', 'in', 'delete', 'void', 'implements', 'override', 'keyof'],
    control: ['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'return', 'throw', 'try', 'catch', 'finally', 'yield', 'with'],
    constant: ['true', 'false', 'null', 'undefined', 'this', 'super', 'NaN', 'Infinity'],
    types: ['string', 'number', 'boolean', 'any', 'unknown', 'never', 'object', 'symbol', 'bigint'],
  };
  const TOKENIZERS = {
    javascript: keywordLanguage({ ...JS_WORDS, backtick: true, annotation: true }),
    typescript: keywordLanguage({ ...JS_WORDS, backtick: true, annotation: true }),
    python: keywordLanguage({
      hash: true, triple: true, annotation: true,
      decl: ['def', 'class', 'lambda', 'import', 'from', 'as', 'global', 'nonlocal'],
      modifier: ['async', 'await', 'with', 'pass', 'del', 'assert', 'and', 'or', 'not', 'in', 'is'],
      control: ['if', 'elif', 'else', 'for', 'while', 'break', 'continue', 'return', 'try', 'except', 'finally', 'raise', 'yield', 'match', 'case'],
      constant: ['True', 'False', 'None', 'self', 'cls'],
      types: ['int', 'str', 'float', 'bool', 'list', 'dict', 'set', 'tuple', 'bytes', 'object'],
    }),
    java: keywordLanguage({
      annotation: true,
      decl: ['class', 'interface', 'enum', 'record', 'package', 'import', 'extends', 'implements', 'new', 'var'],
      modifier: ['public', 'private', 'protected', 'static', 'final', 'abstract', 'synchronized', 'volatile', 'transient', 'native', 'default', 'throws', 'instanceof'],
      control: ['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'return', 'throw', 'try', 'catch', 'finally'],
      constant: ['true', 'false', 'null', 'this', 'super'],
      types: ['int', 'long', 'double', 'float', 'boolean', 'char', 'byte', 'short', 'void'],
    }),
    cpp: keywordLanguage({
      cpp: true,
      decl: ['class', 'struct', 'enum', 'union', 'namespace', 'template', 'typename', 'using', 'typedef', 'new', 'delete', 'operator'],
      modifier: ['static', 'const', 'constexpr', 'virtual', 'override', 'final', 'public', 'private', 'protected', 'inline', 'extern', 'volatile', 'mutable', 'explicit', 'friend', 'auto'],
      control: ['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'return', 'throw', 'try', 'catch', 'goto'],
      constant: ['true', 'false', 'nullptr', 'NULL', 'this'],
      types: ['int', 'long', 'double', 'float', 'bool', 'char', 'short', 'void', 'unsigned', 'signed', 'size_t'],
    }),
    rust: keywordLanguage({
      macros: true, charLit: true,
      decl: ['fn', 'struct', 'enum', 'impl', 'trait', 'mod', 'use', 'let', 'type', 'const', 'crate', 'where', 'as'],
      modifier: ['pub', 'mut', 'static', 'async', 'await', 'unsafe', 'move', 'ref', 'dyn', 'extern'],
      control: ['if', 'else', 'for', 'while', 'loop', 'match', 'break', 'continue', 'return', 'in'],
      constant: ['true', 'false', 'self', 'Self', 'None', 'Some', 'Ok', 'Err'],
      types: ['i8', 'i16', 'i32', 'i64', 'u8', 'u16', 'u32', 'u64', 'usize', 'isize', 'f32', 'f64', 'bool', 'str', 'char'],
    }),
  };

  /* completion data for languages Monaco has no built-in service for */
  const SNIPPETS = {
    python: [
      ['def', 'def ${1:name}(${2:args}):\n\t${0:pass}', 'Function definition'],
      ['class', 'class ${1:Name}:\n\tdef __init__(self${2}):\n\t\t${0:pass}', 'Class definition'],
      ['for', 'for ${1:item} in ${2:iterable}:\n\t${0:pass}', 'for loop'],
      ['if', 'if ${1:condition}:\n\t${0:pass}', 'if statement'],
      ['try', 'try:\n\t${1:pass}\nexcept ${2:Exception} as ${3:e}:\n\t${0:raise}', 'try / except'],
      ['main', 'if __name__ == "__main__":\n\t${0:main()}', 'script entry point'],
      ['with', 'with ${1:open(path)} as ${2:f}:\n\t${0:pass}', 'context manager'],
    ],
    java: [
      ['main', 'public static void main(String[] args) {\n\t${0}\n}', 'main method'],
      ['sout', 'System.out.println(${0});', 'print line'],
      ['class', 'public class ${1:Name} {\n\t${0}\n}', 'class'],
      ['for', 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ${1:i}++) {\n\t${0}\n}', 'for loop'],
      ['if', 'if (${1:condition}) {\n\t${0}\n}', 'if statement'],
      ['try', 'try {\n\t${1}\n} catch (${2:Exception} ${3:e}) {\n\t${0}\n}', 'try / catch'],
    ],
    cpp: [
      ['main', 'int main(int argc, char** argv) {\n\t${0}\n\treturn 0;\n}', 'main function'],
      ['cout', 'std::cout << ${1} << std::endl;', 'print'],
      ['include', '#include <${1:iostream}>', 'include header'],
      ['for', 'for (int ${1:i} = 0; ${1:i} < ${2:n}; ++${1:i}) {\n\t${0}\n}', 'for loop'],
      ['class', 'class ${1:Name} {\npublic:\n\t${0}\n};', 'class'],
      ['if', 'if (${1:condition}) {\n\t${0}\n}', 'if statement'],
    ],
    rust: [
      ['fn', 'fn ${1:name}(${2}) ${3:-> ${4:()} }{\n\t${0}\n}', 'function'],
      ['main', 'fn main() {\n\t${0}\n}', 'main function'],
      ['println', 'println!("${1}"${2});', 'print line'],
      ['struct', 'struct ${1:Name} {\n\t${0}\n}', 'struct'],
      ['impl', 'impl ${1:Name} {\n\t${0}\n}', 'impl block'],
      ['match', 'match ${1:value} {\n\t${2:_} => ${0},\n}', 'match expression'],
      ['for', 'for ${1:item} in ${2:iter} {\n\t${0}\n}', 'for loop'],
    ],
  };
  const BUILTINS = {
    python: ['print', 'len', 'range', 'enumerate', 'zip', 'map', 'filter', 'sorted', 'sum', 'min', 'max', 'open', 'isinstance', 'input', 'abs', 'any', 'all'],
    java: ['String', 'System', 'Math', 'List', 'ArrayList', 'Map', 'HashMap', 'Integer', 'Optional', 'Arrays', 'Collections'],
    cpp: ['std', 'cout', 'cin', 'endl', 'vector', 'string', 'map', 'unordered_map', 'set', 'sort', 'make_unique', 'make_shared'],
    rust: ['Vec', 'String', 'Option', 'Result', 'Box', 'HashMap', 'println', 'format', 'vec', 'Ok', 'Err', 'Some', 'None'],
  };

  /* ------------------------------------------------------------ boot Monaco */
  require.config({ paths: { vs: 'package/min/vs' } });
  require(['vs/editor/editor.main'], function () {
    const monaco = window.monaco;
    let editor;
    const tabs = [];
    let active = null;
    let seq = 0;

    /* ---- theme ---- */
    const rules = [
      { token: '', foreground: C.ident },
      { token: 'identifier', foreground: C.ident },
      { token: 'keyword', foreground: C.decl },
      { token: 'keyword.decl', foreground: C.decl, fontStyle: 'bold' },
      { token: 'keyword.modifier', foreground: C.modifier },
      { token: 'keyword.control', foreground: C.control },
      { token: 'constant', foreground: C.constant },
      { token: 'type', foreground: C.type },
      { token: 'type.identifier', foreground: C.type },
      { token: 'function', foreground: C.func },
      { token: 'annotation', foreground: C.modifier },
      { token: 'string', foreground: C.string },
      { token: 'string.escape', foreground: 'D7BA7D' },
      { token: 'number', foreground: C.number },
      { token: 'comment', foreground: C.comment, fontStyle: 'italic' },
      { token: 'operator', foreground: C.punct },
      { token: 'delimiter', foreground: C.punct },
      { token: 'delimiter.bracket', foreground: 'A0A0A0' },
      { token: 'regexp', foreground: 'E58AAE' },
      // html / css / json
      { token: 'tag', foreground: 'F0777F' },
      { token: 'metatag', foreground: C.decl },
      { token: 'attribute.name', foreground: C.constant },
      { token: 'attribute.value', foreground: C.string },
      { token: 'attribute.value.number', foreground: C.number },
      { token: 'attribute.value.unit', foreground: C.number },
      { token: 'delimiter.html', foreground: C.punct },
      { token: 'tag.css', foreground: 'F0777F' },
      { token: 'attribute.name.css', foreground: C.func },
      { token: 'attribute.value.css', foreground: C.string },
      { token: 'string.key.json', foreground: C.func },
      { token: 'string.value.json', foreground: C.string },
      { token: 'keyword.json', foreground: C.constant },
    ];
    const symbol = (n, c) => ({ [`symbolIcon.${n}Foreground`]: '#' + c });
    monaco.editor.defineTheme('excalibur', {
      base: 'vs-dark',
      inherit: true,
      rules,
      colors: {
        'editor.background': '#292929',
        'editor.foreground': '#D6D6D6',
        'editor.selectionBackground': '#4A4A4A',
        'editor.inactiveSelectionBackground': '#3a3a3a',
        'editor.selectionHighlightBackground': '#3d3a48',
        'editor.wordHighlightBackground': '#3d3a4866',
        'editor.lineHighlightBackground': '#2e2e2e',
        'editor.lineHighlightBorder': '#00000000',
        'editorCursor.foreground': '#B79CFF',
        'editorLineNumber.foreground': '#575757',
        'editorLineNumber.activeForeground': '#ACACAC',
        'editorIndentGuide.background1': '#363636',
        'editorIndentGuide.activeBackground1': '#555555',
        'editorBracketMatch.background': '#b79cff22',
        'editorBracketMatch.border': '#b79cff66',
        'editorBracketHighlight.foreground1': '#B79CFF',
        'editorBracketHighlight.foreground2': '#7AA2F7',
        'editorBracketHighlight.foreground3': '#E5C07B',
        'editorGutter.background': '#292929',
        'editorWidget.background': '#282828',
        'editorWidget.border': '#454545',
        'editorWidget.foreground': '#ACACAC',
        'editorSuggestWidget.background': '#282828',
        'editorSuggestWidget.border': '#454545',
        'editorSuggestWidget.foreground': '#ACACAC',
        'editorSuggestWidget.selectedForeground': '#FFFFFF',
        'editorSuggestWidget.selectedBackground': '#3a3a3a',
        'editorSuggestWidget.highlightForeground': '#B79CFF',
        'editorSuggestWidget.focusHighlightForeground': '#CDBBFF',
        'editorSuggestWidgetStatus.foreground': '#707070',
        'editorHoverWidget.background': '#282828',
        'editorHoverWidget.border': '#454545',
        'list.hoverBackground': '#333333',
        'list.focusBackground': '#3a3a3a',
        'list.highlightForeground': '#B79CFF',
        'input.background': '#1f1f1f',
        'input.border': '#454545',
        'focusBorder': '#B79CFF55',
        'scrollbarSlider.background': '#4a4a4a66',
        'scrollbarSlider.hoverBackground': '#5a5a5aaa',
        'scrollbarSlider.activeBackground': '#707070aa',
        'minimap.background': '#292929',
        'minimapSlider.background': '#4a4a4a44',
        'peekViewEditor.background': '#262626',
        'peekViewResult.background': '#262626',
        'peekViewTitle.background': '#262626',
        ...symbol('keyword', C.decl), ...symbol('function', C.func), ...symbol('method', C.func),
        ...symbol('class', C.constant), ...symbol('interface', C.type), ...symbol('variable', 'D6D6D6'),
        ...symbol('field', 'D6D6D6'), ...symbol('property', C.type), ...symbol('constant', C.number),
        ...symbol('module', C.control), ...symbol('snippet', C.string), ...symbol('text', '8A8A8A'),
        ...symbol('enum', C.constant), ...symbol('enumMember', C.number), ...symbol('constructor', C.func),
        ...symbol('struct', C.constant), ...symbol('color', C.modifier), ...symbol('file', '8A8A8A'),
        ...symbol('reference', '8A8A8A'), ...symbol('unit', C.number), ...symbol('value', C.number),
        ...symbol('typeParameter', C.type), ...symbol('operator', C.control), ...symbol('event', C.modifier),
        ...symbol('folder', '8A8A8A'), ...symbol('namespace', C.control),
      },
    });

    /* ---- TypeScript/JS service ---- */
    const ts = monaco.languages.typescript;
    [ts.javascriptDefaults, ts.typescriptDefaults].forEach((d) => {
      d.setCompilerOptions({ target: ts.ScriptTarget.ES2020, allowNonTsExtensions: true, allowJs: true, checkJs: false, lib: ['es2020', 'dom', 'dom.iterable'] });
      d.setDiagnosticsOptions({ noSemanticValidation: true, noSyntaxValidation: false });
      d.setEagerModelSync(true);
    });

    /* ---- custom tokenizers (applied after Monaco's lazy language modules load) ---- */
    async function installTokenizers() {
      for (const id of Object.keys(TOKENIZERS)) {
        const tmp = monaco.editor.createModel('', id);
        const reg = monaco.languages.getLanguages().find((l) => l.id === id);
        try {
          if (reg && reg.loader) await Promise.race([reg.loader(), new Promise((r) => setTimeout(r, 600))]);
        } catch (_) {}
        monaco.languages.setMonarchTokensProvider(id, TOKENIZERS[id]);
        tmp.dispose();
      }
    }

    /* ---- completion providers for languages without a built-in service ---- */
    function installProviders() {
      const K = monaco.languages.CompletionItemKind;
      Object.keys(SNIPPETS).forEach((id) => {
        const words = TOKENIZERS[id];
        const kw = [...words.decl, ...words.modifier, ...words.control, ...words.constant];
        monaco.languages.registerCompletionItemProvider(id, {
          provideCompletionItems(model, pos) {
            const w = model.getWordUntilPosition(pos);
            const range = { startLineNumber: pos.lineNumber, endLineNumber: pos.lineNumber, startColumn: w.startColumn, endColumn: w.endColumn };
            const seen = new Set();
            const out = [];
            const add = (label, kind, extra) => { if (!seen.has(label)) { seen.add(label); out.push({ label, kind, range, insertText: label, ...extra }); } };
            SNIPPETS[id].forEach(([label, text, doc]) => {
              seen.add(label);
              out.push({ label, kind: K.Snippet, range, insertText: text, insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, detail: 'snippet', documentation: doc, sortText: '0' + label });
            });
            kw.forEach((k) => add(k, K.Keyword, { sortText: '1' + k }));
            words.types.forEach((t) => add(t, K.TypeParameter, { sortText: '2' + t }));
            BUILTINS[id].forEach((b) => add(b, K.Function, { sortText: '2' + b }));
            const text = model.getValue();
            const current = w.word;
            (text.match(/[A-Za-z_]\w{2,}/g) || []).forEach((t) => { if (t !== current) add(t, K.Variable, { sortText: '3' + t, detail: 'in file' }); });
            return { suggestions: out };
          },
        });
      });
    }

    /* ---- per-language intellisense behaviour ---- */
    function applyLanguage(id) {
      const plain = id === 'plaintext';
      editor.updateOptions({
        quickSuggestions: plain ? false : { other: true, comments: false, strings: ['html', 'css', 'json'].includes(id) },
        suggestOnTriggerCharacters: !plain,
        wordBasedSuggestions: 'off', // only the selected language's own completions
        parameterHints: { enabled: !plain },
        acceptSuggestionOnEnter: plain ? 'off' : 'on',
        tabCompletion: plain ? 'off' : 'on',
        snippetSuggestions: 'top',
        hover: { enabled: !plain },
        occurrencesHighlight: plain ? 'off' : 'singleFile',
        matchBrackets: plain ? 'never' : 'always',
        autoClosingBrackets: plain ? 'never' : 'languageDefined',
        autoClosingQuotes: plain ? 'never' : 'languageDefined',
        folding: !plain,
      });
      paintLangButton(id);
    }

    /* ------------------------------------------------------------ editor */
    editor = monaco.editor.create($('#container'), {
      model: null,
      theme: 'excalibur',
      fontFamily: 'JetBrains-Regular, monospace',
      fontSize: 12,
      fontLigatures: true,
      lineHeight: 20,
      automaticLayout: true,
      renderLineHighlight: 'none',
      smoothScrolling: true,
      cursorBlinking: 'smooth',
      cursorSmoothCaretAnimation: 'on',
      scrollBeyondLastLine: false,
      fixedOverflowWidgets: true,
      padding: { top: 4, bottom: 70 },
      bracketPairColorization: { enabled: true },
      guides: { bracketPairs: false, indentation: true },
      roundedSelection: true,
      suggestFontSize: 12,
      suggestLineHeight: 26,
      suggest: { showIcons: true, showStatusBar: false, preview: true, previewMode: 'subwordSmart', insertMode: 'replace', shareSuggestSelections: true },
      suggestSelection: 'first',
      minimap: { enabled: true, renderCharacters: false, scale: 1 },
      overviewRulerBorder: false,
      hideCursorInOverviewRuler: true,
    });
    EX.editor = editor;

    /* ------------------------------------------------------------ tabs */
    const tabsEl = $('#tabs');
    const containerEl = $('#container');
    const welcome = $('#welcome');

    function updateEmpty() {
      const none = tabs.length === 0;
      containerEl.classList.toggle('empty', none);
      welcome.classList.toggle('show', none);
      $('#langDock').style.display = none ? 'none' : '';
      if (none) paintLangButton('plaintext');
    }

    function renderTab(t) {
      if (!t.el) {
        t.el = el('div', 'tab', '<span class="tab-name"></span><button class="tab-x" title="Close (⌘W)"><img src="assets/images/close2.svg" alt="close"/></button>');
        t.el.addEventListener('click', (e) => { if (!e.target.closest('.tab-x')) activate(t); });
        t.el.addEventListener('auxclick', (e) => { if (e.button === 1) closeTab(t); });
        t.el.querySelector('.tab-x').addEventListener('click', (e) => { e.stopPropagation(); closeTab(t); });
        tabsEl.appendChild(t.el);
      }
      t.el.querySelector('.tab-name').textContent = t.name;
      t.el.title = t.path || t.name;
      t.el.classList.toggle('dirty', t.dirty);
    }

    function makeTab({ path, content, name, language }) {
      const uri = path ? monaco.Uri.file(path) : monaco.Uri.parse('untitled:///' + (++seq) + '/' + name);
      const stale = monaco.editor.getModel(uri);
      if (stale) stale.dispose();
      const model = monaco.editor.createModel(content, language, uri);
      const t = { path: path || null, name, model, dirty: false, saved: model.getAlternativeVersionId(), view: null, el: null };
      model.onDidChangeContent(() => {
        const d = model.getAlternativeVersionId() !== t.saved;
        if (d !== t.dirty) { t.dirty = d; renderTab(t); }
      });
      tabs.push(t);
      renderTab(t);
      return t;
    }

    function activate(t, instant) {
      if (active === t) return;
      if (active) active.view = editor.saveViewState();
      active = t;
      tabs.forEach((x) => x.el.classList.toggle('active', x === t));
      editor.setModel(t.model);
      if (t.view) editor.restoreViewState(t.view);
      applyLanguage(t.model.getLanguageId());
      t.el.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
      updateEmpty();
      if (!instant) { containerEl.classList.remove('swap'); void containerEl.offsetWidth; containerEl.classList.add('swap'); }
      if (t.path) EX.explorer && EX.explorer.select && EX.explorer.select(t.path);
      EX.git && EX.git.gutter();
      editor.focus();
    }

    async function closeTab(t, force) {
      if (t.dirty && !force) {
        activate(t, true);
        const choice = await EX.modal({
          title: 'Save changes?',
          text: `“${t.name}” has unsaved changes. Do you want to save them before closing?`,
          buttons: [{ label: 'Cancel', value: 'cancel' }, { label: "Don't Save", value: 'discard' }, { label: 'Save', kind: 'primary', value: 'save' }],
        });
        if (!choice || choice === 'cancel') return;
        if (choice === 'save' && !(await save(t))) return;
      }
      const i = tabs.indexOf(t);
      tabs.splice(i, 1);
      t.el.classList.add('closing');
      setTimeout(() => t.el.remove(), 260);
      if (active === t) {
        active = null;
        const next = tabs[i] || tabs[i - 1];
        if (next) activate(next); else { editor.setModel(null); updateEmpty(); }
      }
      setTimeout(() => t.model.dispose(), 300);
    }

    function newUntitled() {
      const n = tabs.filter((t) => !t.path).length + 1;
      const t = makeTab({ path: null, content: '', name: n === 1 ? 'Untitled' : 'Untitled ' + n, language: 'plaintext' });
      activate(t);
      return t;
    }

    async function openFile(path) {
      const existing = tabs.find((t) => t.path === path);
      if (existing) return activate(existing);
      try {
        const content = await EX.fs.readFile(path);
        const t = makeTab({ path, content, name: P.basename(path), language: langForPath(path) });
        activate(t);
      } catch (err) { EX.toast(String(err), 'error'); }
    }

    // swaps the model behind a tab (new path / language) while keeping text, view and dirty state
    function rebind(t, path) {
      const old = t.model;
      const wasActive = active === t;
      const text = old.getValue();
      const dirty = t.dirty;
      const view = wasActive ? editor.saveViewState() : t.view;
      t.path = path;
      t.name = P.basename(path);
      const uri = monaco.Uri.file(path);
      const stale = monaco.editor.getModel(uri);
      if (stale && stale !== old) stale.dispose();
      const model = monaco.editor.createModel(text, P.ext(path) ? langForPath(path) : old.getLanguageId(), uri);
      t.model = model;
      t.saved = dirty ? -1 : model.getAlternativeVersionId();
      t.dirty = dirty;
      model.onDidChangeContent(() => {
        const d = model.getAlternativeVersionId() !== t.saved;
        if (d !== t.dirty) { t.dirty = d; renderTab(t); }
      });
      if (wasActive) { editor.setModel(model); if (view) editor.restoreViewState(view); applyLanguage(model.getLanguageId()); }
      old.dispose();
      renderTab(t);
    }

    async function save(t = active, forceDialog = false) {
      if (!t) return false;
      try {
        let path = forceDialog ? null : t.path;
        if (!path) {
          // the suggested file name takes its extension from the language picked for this tab
          const ext = DEFAULT_EXT[t.model.getLanguageId()] || 'txt';
          const base = /\.[^\\/]+$/.test(t.name) ? t.name : t.name + '.' + ext;
          path = await EX.dialog.saveAs(EX.root ? P.join(EX.root, base) : base);
          if (!path) return false;
        }
        await EX.fs.writeFile(path, t.model.getValue());
        const isNew = path !== t.path;
        const wasLoose = !EX.root;
        if (isNew) rebind(t, path);
        t.saved = t.model.getAlternativeVersionId();
        t.dirty = false;
        renderTab(t);
        EX.toast('Saved ' + t.name);
        if (EX.explorer) { if (isNew) EX.explorer.revealNew(path); else EX.explorer.refresh(); }
        if (EX.git) { EX.git.touch(); EX.git.gutter(); }
        return true;
      } catch (err) { EX.toast('Save failed: ' + err, 'error'); return false; }
    }

    /* ---- unsaved-changes guard ---- */
    async function guardDirty(list = tabs.filter((t) => t.dirty)) {
      if (!list.length) return true;
      const many = list.length > 1;
      const names = list.map((t) => '“' + t.name + '”').join(', ');
      const choice = await EX.modal({
        title: many ? `Save changes to ${list.length} files?` : 'Save changes?',
        text: `${names} ${many ? 'have' : 'has'} unsaved changes. If you don't save, your changes will be lost.`,
        buttons: [{ label: 'Cancel', value: 'cancel' }, { label: "Don't Save", value: 'discard' }, { label: many ? 'Save All' : 'Save', kind: 'primary', value: 'save' }],
      });
      if (choice === 'discard') return true;
      if (choice !== 'save') return false;
      for (const t of list) { activate(t, true); if (!(await save(t))) return false; }
      return true;
    }

    async function closeAll() {
      if (!(await guardDirty())) return false;
      tabs.slice().forEach((t) => closeTab(t, true));
      return true;
    }

    async function closeFolder() {
      if (!EX.explorer.root && !document.querySelector('#tree .tn')) return;
      if (!(await closeAll())) return;
      EX.explorer.close();
    }

    async function openFilePicker() {
      try {
        const picked = await window.__TAURI__.dialog.open({ multiple: false, directory: false });
        if (!picked) return;
        await openFile(picked);
        EX.explorer.addLoose(picked);
      } catch (err) { EX.toast(String(err), 'error'); }
    }

    // re-reads a file from disk into its open tab (after discard / checkout / pull …)
    async function reloadTab(t) {
      if (!t.path || t.dirty) return;
      try {
        const text = await EX.fs.readFile(t.path);
        if (text === t.model.getValue()) return;
        t.model.pushEditOperations([], [{ range: t.model.getFullModelRange(), text }], () => null);
        t.saved = t.model.getAlternativeVersionId();
        t.dirty = false;
        renderTab(t);
      } catch (_) { /* file may have been removed */ }
    }

    EX.leaveGuard = () => guardDirty();

    EX.tabs = {
      openFile, newUntitled, save, closeAll, guardDirty,
      active: () => active,
      hasDirty: () => tabs.some((t) => t.dirty),
      reloadFromDisk: (path) => { const t = tabs.find((x) => x.path === path); return t ? reloadTab(t) : null; },
      reloadClean: () => Promise.all(tabs.map(reloadTab)),
      onRenamed(from, to) {
        const sep = P.sep(from);
        tabs.forEach((t) => {
          if (!t.path) return;
          if (t.path === from) rebind(t, to);
          else if (t.path.startsWith(from + sep)) rebind(t, to + t.path.slice(from.length));
        });
      },
      onDeleted(path) {
        const sep = P.sep(path);
        tabs.filter((t) => t.path && (t.path === path || t.path.startsWith(path + sep))).forEach((t) => closeTab(t, true));
      },
    };

    /* ------------------------------------------------------------ language dock */
    const dock = $('#langDock');
    const card = $('#polyglot');
    const btn = $('#toggleLang');
    const label = $('#langLabel');

    LANGS.forEach((l, i) => {
      const b = el('button', 'lang-item', `<span class="dot"></span><span>${esc(l.label)}</span><svg class="tick" viewBox="0 0 12 12"><path d="M2 6.5 4.8 9 10 3.2"/></svg>`);
      b.style.setProperty('--i', i);
      b.style.setProperty('--lc', l.color);
      b.dataset.id = l.id;
      b.setAttribute('role', 'option');
      b.addEventListener('click', () => {
        if (active) { monaco.editor.setModelLanguage(active.model, l.id); applyLanguage(l.id); }
        closeCard();
        editor.focus();
      });
      card.appendChild(b);
    });

    function paintLangButton(id) {
      const l = langById(id);
      if (label.textContent !== l.label) {
        label.textContent = l.label;
        label.classList.remove('swap'); void label.offsetWidth; label.classList.add('swap');
      }
      btn.style.setProperty('--lc', l.color);
      const rb = document.getElementById('runBtn');
      if (rb) {
        const can = !!RUNNABLE[id];
        rb.style.setProperty('--lc', l.color);
        rb.dataset.show = String(can);
        rb.tabIndex = can ? 0 : -1;
        if (can) {
          document.getElementById('runLabel').textContent = 'Run ' + l.label;
          rb.title = 'Run ' + l.label + ' (F5)';
        }
      }
      card.querySelectorAll('.lang-item').forEach((b) => b.classList.toggle('sel', b.dataset.id === id));
    }
    const openCard = () => { card.classList.add('open'); btn.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); };
    function closeCard() { card.classList.remove('open'); btn.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); }
    btn.addEventListener('click', () => (card.classList.contains('open') ? closeCard() : openCard()));
    // dismiss when the user clicks / scrolls / types anywhere else, or the window loses focus
    document.addEventListener('pointerdown', (e) => { if (card.classList.contains('open') && !dock.contains(e.target)) closeCard(); }, true);
    document.addEventListener('wheel', (e) => { if (card.classList.contains('open') && !card.contains(e.target)) closeCard(); }, { passive: true, capture: true });
    window.addEventListener('blur', closeCard);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeCard(); }, true);
    editor.onDidFocusEditorText(closeCard);


    /* ---- run the active file (checks the toolchain first, then uses the terminal) ---- */
    let running = false;
    async function runActive(checkOnly = false) {
      const t = active;
      if (!t || running) return;
      const lang = t.model.getLanguageId();
      if (!RUNNABLE[lang]) { EX.toast(langById(lang).label + ' files can\u2019t be run \u2014 pick a programming language first', 'error'); return; }
      if (!window.__TAURI__) { EX.toast('Running programs needs the desktop app', 'error'); return; }
      running = true;
      const rb = document.getElementById('runBtn');
      rb.classList.add('checking');
      try {
        for (;;) {
          // 1. is everything this language needs installed? (before saving or running anything)
          const guess = t.path || ((EX.root ? EX.root + '/' : '') + 'Untitled.' + (DEFAULT_EXT[lang] || 'txt'));
          const plan = await EX.invoke('run_prepare', { lang, path: guess });
          if (!plan.ok) {
            if (plan.note) { EX.toast(plan.note, 'error'); return; }
            rb.classList.remove('checking');
            const again = await EX.requirements(plan);
            rb.classList.add('checking');
            if (again === 'retry') continue;
            return;
          }
          if (checkOnly) { rb.classList.remove('checking'); await EX.requirements(plan); return; }
          // 2. the program on disk must be what is in the editor
          if (!t.path || t.dirty) { if (!(await save(t))) return; }
          // 3. build the final command for the real path and run it in the terminal
          const real = await EX.invoke('run_prepare', { lang, path: t.path });
          if (!real.ok || !real.command) { await EX.requirements(real); return; }
          await EX.terminal.run(real.command);
          return;
        }
      } catch (err) {
        EX.toast('Could not run: ' + err, 'error');
      } finally {
        running = false;
        rb.classList.remove('checking');
      }
    }
    document.getElementById('runBtn').addEventListener('click', () => runActive());

    /* ------------------------------------------------------------ shortcuts + buttons */
    window.addEventListener('keydown', (e) => {
      if (EX.nativeMenu) return; // the native menu owns these accelerators
      if (e.key === 'F5') { e.preventDefault(); runActive(); return; }
      const mod = e.metaKey || e.ctrlKey;
      if (!mod || e.altKey) return;
      const k = e.key.toLowerCase();
      const run = (fn) => { e.preventDefault(); fn(); };
      if (k === 's') run(() => save());
      else if (k === 'n') run(newUntitled);
      else if (k === 'w') run(() => active && closeTab(active));
      else if (k === 'b') run(() => EX.explorer.toggle());
      else if (k === 'j') run(() => EX.terminal.toggle());
    }, true);

    /* ---- native menu ---- */
    EX.onMenu(async (id) => {
      switch (id) {
        case 'new-file': return newUntitled();
        case 'open-file': return openFilePicker();
        case 'open-folder': return EX.pickFolder();
        case 'save': return save();
        case 'save-as': return save(active, true);
        case 'close-file': return active && closeTab(active);
        case 'close-folder': return closeFolder();
        case 'go-home': if (await guardDirty()) EX.navigate('index.html'); return;
        case 'toggle-explorer':
          if (EX.sidebarCurrent() !== 'files' && EX.sidebarShown()) return EX.sidebarView('files');
          EX.sidebarView('files'); return EX.explorer.toggle();
        case 'toggle-git':
          if (EX.sidebarCurrent() === 'git' && EX.sidebarShown()) return EX.explorer.toggle();
          EX.sidebarOpen(true); return EX.sidebarView('git');
        case 'toggle-terminal': return EX.terminal.toggle();
        case 'run-file': return runActive();
        case 'run-check': return runActive(true);
        case 'run-stop': return EX.terminal.interrupt();
        default: if (id.startsWith('git-') && EX.git) return EX.git.menu(id);
      }
    });

    // closing the window with unsaved work asks first
    try {
      const w = window.__TAURI__.window.getCurrentWindow();
      w.onCloseRequested(async (ev) => {
        if (!tabs.some((t) => t.dirty)) return;
        ev.preventDefault();
        if (await guardDirty()) w.destroy();
      });
    } catch (_) { /* running outside Tauri */ }

    editor.onDidChangeCursorPosition((e) => {
      const el2 = document.getElementById('stPos');
      if (el2) el2.textContent = `Ln ${e.position.lineNumber}, Col ${e.position.column}`;
    });

    $('#newTab').addEventListener('click', newUntitled);
    $('#wNew').addEventListener('click', newUntitled);
    $('#wOpen').addEventListener('click', () => EX.pickFolder());
    tabsEl.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { tabsEl.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });

    /* ------------------------------------------------------------ start */
    document.fonts.load('12px JetBrains-Regular').catch(() => {}).finally(() => monaco.editor.remeasureFonts());
    installProviders();
    installTokenizers();
    updateEmpty();
    const q = new URLSearchParams(location.search);
    if (q.get('file')) { const f = q.get('file'); openFile(f).then(() => EX.explorer.addLoose(f)); }
    else if (!q.get('folder')) newUntitled();
  });
})();
