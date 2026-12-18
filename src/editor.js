// Monaco editor: custom theme + syntax colours, per-language intellisense, tabs, saving, language dock.
(function () {
  const EX = (window.EX = window.EX || {});
  const { el, esc, path: P } = EX;
  const $ = (s) => document.querySelector(s);

  /* ------------------------------------------------------------ languages */
  const LANGS = [
    { id: 'plaintext', label: 'Plain Text', color: '#707070', ext: ['txt', 'log', ''] },
    { id: 'html', label: 'HTML', color: '#F0777F', ext: ['html', 'htm', 'vue', 'svelte', 'astro'] },
    { id: 'css', label: 'CSS', color: '#7AA2F7', ext: ['css'] },
    { id: 'javascript', label: 'JavaScript', color: '#E5C07B', ext: ['js', 'mjs', 'cjs', 'jsx'] },
    { id: 'typescript', label: 'TypeScript', color: '#6FCFCF', ext: ['ts', 'tsx'] },
    { id: 'json', label: 'JSON', color: '#9ECE8A', ext: ['json'] },
    { id: 'python', label: 'Python', color: '#B79CFF', ext: ['py'] },
    { id: 'java', label: 'Java', color: '#F59E7C', ext: ['java'] },
    { id: 'cpp', label: 'C++', color: '#7FB5E8', ext: ['c', 'h', 'cpp', 'cc', 'hpp'] },
    { id: 'rust', label: 'Rust', color: '#E58AAE', ext: ['rs'] },
  ];
  (EX.MORE_LANGS || []).forEach((l) => { if (!LANGS.some((x) => x.id === l.id) && !LANGS.some((x) => x.ext.some((e) => l.ext.includes(e) && e === ''))) LANGS.push(l); });
  const DEFAULT_EXT = { plaintext: 'txt', html: 'html', css: 'css', javascript: 'js', typescript: 'ts', json: 'json', python: 'py', java: 'java', cpp: 'cpp', rust: 'rs', php: 'php' };
  LANGS.forEach((l) => { if (!(l.id in DEFAULT_EXT)) DEFAULT_EXT[l.id] = l.ext[0] || 'txt'; });
  // languages that can be executed (HTML / CSS / JSON / plain text are not programs)
  const RUNNABLE = { javascript: 1, typescript: 1, python: 1, java: 1, cpp: 1, rust: 1, go: 1, ruby: 1, php: 1, perl: 1, lua: 1, r: 1, julia: 1, elixir: 1, dart: 1, swift: 1, shell: 1, powershell: 1, coffeescript: 1, clojure: 1, scala: 1, csharp: 1, kotlin: 1, fsharp: 1, pascal: 1, 'objective-c': 1 };
  EX.langForPath = (p) => langForPath(p);
  const langById = (id) => LANGS.find((l) => l.id === id) || LANGS[0];
  const langForPath = (p) => {
    const base = (p || '').split(/[\\/]/).pop();
    if (/^Dockerfile(\..*)?$/i.test(base)) return 'dockerfile';
    if (/^(Makefile|makefile|GNUmakefile)$/.test(base)) return 'shell';
    if (/^(Gemfile|Rakefile|Podfile|Vagrantfile)$/.test(base)) return 'ruby';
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
    ident: 'E6E6E6',
    placeholder: '4FC3F7', // {name}  %s  ${x}  — the part of a string that is replaced by a value
    param: 'F2B27C',
  };

  // the bits of a string that get replaced by values: {name}  {}  %s  %d  ${x}
  function placeholderRules(kind) {
    if (kind === 'printf') return [[/%[-#+0,(]*\d*(?:\.\d+)?(?:ll|l|h|z)?[sdifxXcobeEgGaAnpu%]/, 'string.placeholder']];
    if (kind === 'python') return [
      [/%(?:\([^)]*\))?[-#+0 ]*\d*(?:\.\d+)?[sdifrxXeEgGc%]/, 'string.placeholder'],
      [/\{\{|\}\}/, 'string'],
      [/\{[\w.\[\]]*(?:![rsa])?(?::[^}'"]*)?\}/, 'string.placeholder'],
    ];
    if (kind === 'brace') return [[/\{\{|\}\}/, 'string'], [/\{[\w.]*(?::[^}"]*)?\}/, 'string.placeholder']];
    return [];
  }
  function quoted(q, ph) {
    const ex = ph.length ? '%{}' : '';
    return [...ph, [new RegExp('[^\\\\' + q + ex + ']+'), 'string'], ...(ph.length ? [[/[%{}]/, 'string']] : []), [/\\./, 'string.escape'], [new RegExp(q), 'string', '@pop'], [/$/, 'string', '@pop']];
  }
  // Python f-strings: {expression!r:format} gets its own colours
  function fstring(q, triple) {
    const end = triple ? new RegExp(q + q + q) : new RegExp(q);
    return [
      [/\{\{|\}\}/, 'string'],
      [/\{/, { token: 'string.placeholder', next: '@fexpr' }],
      [new RegExp('[^\\\\' + q + '{}]+'), 'string'],
      [/\\./, 'string.escape'],
      [end, 'string', '@pop'],
      ...(triple ? [[new RegExp(q), 'string'], [/[{}]/, 'string']] : [[/[{}]/, 'string'], [/$/, 'string', '@pop']]),
    ];
  }

  function keywordLanguage(o) {
    const slash = !o.hash;
    const ph = placeholderRules(o.ph);
    return {
      defaultToken: '',
      decl: o.decl, modifier: o.modifier, control: o.control, constant: o.constant, types: o.types || [],
      tokenizer: {
        root: [
          ...(slash ? [[/\/\/.*$/, 'comment'], [/\/\*/, 'comment', '@comment']] : [[/#.*$/, 'comment']]),
          ...(o.cpp ? [[/#\s*[a-z]+/, 'keyword.decl']] : []),
          ...(o.triple ? [
            [/(?:[rR]?[fF]|[fF][rR]?)"""/, 'string', '@ftdq'], [/(?:[rR]?[fF]|[fF][rR]?)'''/, 'string', '@ftsq'],
            [/(?:[rR]?[fF]|[fF][rR]?)"/, 'string', '@fdq'], [/(?:[rR]?[fF]|[fF][rR]?)'/, 'string', '@fsq'],
            [/"""/, 'string', '@tdq'], [/'''/, 'string', '@tsq'],
          ] : []),
          [/"/, 'string', '@dq'],
          ...(o.charLit ? [[/'(?:\\.|[^\\'])'/, 'string']] : [[/'/, 'string', '@sq']]),
          ...(o.backtick ? [[/`/, 'string', '@bt']] : []),
          [/0[xX][\da-fA-F_]+|\d[\d_]*(\.\d+)?([eE][+-]?\d+)?/, 'number'],
          ...(o.annotation ? [[/@[A-Za-z_][\w.]*/, 'annotation']] : []),
          ...(o.macros ? [[/[a-zA-Z_]\w*!/, 'function']] : []),
          [/(\.)([a-zA-Z_$][\w$]*)(?=\s*\()/, ['delimiter', 'function.method']],
          [/(\.)([a-zA-Z_$][\w$]*)/, ['delimiter', 'variable.property']],
          [/[a-zA-Z_$][\w$]*(?=\s*\()/, { cases: { '@decl': 'keyword.decl', '@modifier': 'keyword.modifier', '@control': 'keyword.control', '@constant': 'constant', '@types': 'type', '@default': 'function' } }],
          [/[A-Z][A-Z0-9_]+\b/, { cases: { '@constant': 'constant', '@decl': 'keyword.decl', '@default': 'constant.upper' } }],
          [/[A-Z][\w$]*/, { cases: { '@constant': 'constant', '@decl': 'keyword.decl', '@default': 'type' } }],
          [/[a-zA-Z_$][\w$]*/, { cases: { '@decl': 'keyword.decl', '@modifier': 'keyword.modifier', '@control': 'keyword.control', '@constant': 'constant', '@types': 'type', '@default': 'identifier' } }],
          [/[{}()[\]]/, 'delimiter.bracket'],
          [/[;,.:]/, 'delimiter'],
          [/[=+\-*/%<>!&|^~?]+/, 'operator'],
        ],
        comment: [[/[^/*]+/, 'comment'], [/\*\//, 'comment', '@pop'], [/[/*]/, 'comment']],
        dq: quoted('"', ph),
        sq: quoted("'", ph),
        fdq: fstring('"'), fsq: fstring("'"), ftdq: fstring('"', true), ftsq: fstring("'", true),
        fexpr: [
          [/\}/, { token: 'string.placeholder', next: '@pop' }],
          [/![rsa]/, 'string.placeholder.spec'],
          [/:[^}]*(?=\})/, 'string.placeholder.spec'],
          [/[A-Za-z_]\w*/, 'variable.placeholder'],
          [/\d[\d._]*/, 'number'],
          [/'[^']*'|"[^"]*"/, 'string'],
          [/[^{}A-Za-z_\d'"!:]+/, 'delimiter'],
          [/./, 'delimiter'],
        ],
        bt: [[/[^\\`$]+/, 'string'], [/\\./, 'string.escape'], [/\$\{[^}]*\}/, 'string.placeholder'], [/\$/, 'string'], [/`/, 'string', '@pop']],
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
      hash: true, triple: true, annotation: true, ph: 'python',
      decl: ['def', 'class', 'lambda', 'import', 'from', 'as', 'global', 'nonlocal'],
      modifier: ['async', 'await', 'with', 'pass', 'del', 'assert', 'and', 'or', 'not', 'in', 'is'],
      control: ['if', 'elif', 'else', 'for', 'while', 'break', 'continue', 'return', 'try', 'except', 'finally', 'raise', 'yield', 'match', 'case'],
      constant: ['True', 'False', 'None', 'self', 'cls'],
      types: ['int', 'str', 'float', 'bool', 'list', 'dict', 'set', 'tuple', 'bytes', 'object'],
    }),
    java: keywordLanguage({
      annotation: true, ph: 'printf',
      decl: ['class', 'interface', 'enum', 'record', 'package', 'import', 'extends', 'implements', 'new', 'var'],
      modifier: ['public', 'private', 'protected', 'static', 'final', 'abstract', 'synchronized', 'volatile', 'transient', 'native', 'default', 'throws', 'instanceof'],
      control: ['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'return', 'throw', 'try', 'catch', 'finally'],
      constant: ['true', 'false', 'null', 'this', 'super'],
      types: ['int', 'long', 'double', 'float', 'boolean', 'char', 'byte', 'short', 'void'],
    }),
    cpp: keywordLanguage({
      cpp: true, ph: 'printf',
      decl: ['class', 'struct', 'enum', 'union', 'namespace', 'template', 'typename', 'using', 'typedef', 'new', 'delete', 'operator'],
      modifier: ['static', 'const', 'constexpr', 'virtual', 'override', 'final', 'public', 'private', 'protected', 'inline', 'extern', 'volatile', 'mutable', 'explicit', 'friend', 'auto'],
      control: ['if', 'else', 'for', 'while', 'do', 'switch', 'case', 'break', 'continue', 'return', 'throw', 'try', 'catch', 'goto'],
      constant: ['true', 'false', 'nullptr', 'NULL', 'this'],
      types: ['int', 'long', 'double', 'float', 'bool', 'char', 'short', 'void', 'unsigned', 'signed', 'size_t'],
    }),
    rust: keywordLanguage({
      macros: true, charLit: true, ph: 'brace',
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
      { token: 'string.placeholder', foreground: C.placeholder, fontStyle: 'bold' },
      { token: 'string.placeholder.spec', foreground: C.placeholder, fontStyle: 'italic' },
      { token: 'variable.placeholder', foreground: C.placeholder },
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
      // a richer palette: member access, constants, markup, SQL, config files
      { token: 'variable.property', foreground: '9CDCFE' },
      { token: 'function.method', foreground: 'B5C8FF' },
      { token: 'constant.upper', foreground: 'FFB86C' },
      { token: 'variable', foreground: 'F2F2F2' },
      { token: 'variable.predefined', foreground: 'FF9E64' },
      { token: 'variable.parameter', foreground: C.param, fontStyle: 'italic' },
      { token: 'variable.language', foreground: 'FF9E64', fontStyle: 'italic' },
      { token: 'namespace', foreground: 'F0C674' },
      { token: 'predefined', foreground: 'C3A6FF' },
      { token: 'predefined.sql', foreground: 'C3A6FF' },
      { token: 'operator.sql', foreground: 'F2A66B' },
      { token: 'operator.scss', foreground: 'F2A66B' },
      { token: 'keyword.sql', foreground: C.control, fontStyle: 'bold' },
      { token: 'keyword.flow', foreground: C.control },
      { token: 'keyword.json', foreground: C.constant },
      { token: 'number.hex', foreground: 'FFB86C' },
      { token: 'number.float', foreground: C.number },
      { token: 'number.octal', foreground: 'FFB86C' },
      { token: 'number.binary', foreground: 'FFB86C' },
      { token: 'string.sql', foreground: C.string },
      { token: 'string.html', foreground: C.string },
      { token: 'string.yaml', foreground: C.string },
      { token: 'string.link', foreground: '7AA2F7', fontStyle: 'underline' },
      { token: 'string.target', foreground: 'F0C674' },
      { token: 'type.yaml', foreground: 'F0777F' },
      { token: 'tag.yaml', foreground: 'C3A6FF' },
      { token: 'meta.tag', foreground: 'F0777F' },
      { token: 'tag.id.pug', foreground: 'F0C674' },
      { token: 'tag.class.pug', foreground: 'E5C07B' },
      { token: 'attribute.name.html', foreground: 'E5C07B' },
      { token: 'attribute.value.html', foreground: C.string },
      { token: 'delimiter.html', foreground: '8A8A8A' },
      { token: 'delimiter.xml', foreground: '8A8A8A' },
      { token: 'tag.xml', foreground: 'F0777F' },
      { token: 'metatag.xml', foreground: C.decl },
      { token: 'metatag.html', foreground: C.decl },
      { token: 'comment.doc', foreground: '7C8F6E', fontStyle: 'italic' },
      { token: 'comment.block', foreground: C.comment, fontStyle: 'italic' },
      { token: 'strong', foreground: 'F2A66B', fontStyle: 'bold' },
      { token: 'emphasis', foreground: 'E5C07B', fontStyle: 'italic' },
      { token: 'keyword.md', foreground: 'F0777F', fontStyle: 'bold' },
      { token: 'variable.source', foreground: '9ECE8A' },
      { token: 'variable.name', foreground: 'F2F2F2' },
      { token: 'key', foreground: C.func },
      { token: 'attribute.name.css', foreground: '9CDCFE' },
      { token: 'attribute.value.hex.css', foreground: 'FFB86C' },
      { token: 'attribute.value.number.css', foreground: C.number },
      { token: 'tag.id.css', foreground: 'F0C674' },
      { token: 'tag.class.css', foreground: 'E5C07B' },
      { token: 'annotation', foreground: 'FF9E64' },
      { token: 'type.identifier', foreground: C.type },
    ];
    const symbol = (n, c) => ({ [`symbolIcon.${n}Foreground`]: '#' + c });
    const DARK_THEME = {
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
        'editorBracketHighlight.foreground4': '#E58AAE',
        'editorBracketHighlight.foreground5': '#9ECE8A',
        'editorBracketHighlight.foreground6': '#6FCFCF',
        'editorGutter.background': '#292929',
        'editorError.foreground': '#F0777F',
        'editorWarning.foreground': '#E5C07B',
        'editorInfo.foreground': '#7AA2F7',
        'editorHint.foreground': '#8A8A8A',
        'editorOverviewRuler.errorForeground': '#F0777Faa',
        'editorOverviewRuler.warningForeground': '#E5C07Baa',
        'editorOverviewRuler.infoForeground': '#7AA2F7aa',
        'editorMarkerNavigation.background': '#2d2d2d',
        'editorMarkerNavigationError.background': '#4a2a2e',
        'editorMarkerNavigationWarning.background': '#4a4128',
        'editorMarkerNavigationInfo.background': '#27364f',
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
    };
    monaco.editor.defineTheme('excalibur', DARK_THEME);

    // Light theme: derived from the dark one so the two always stay in step. Greys are reflected, bright syntax colours
    // are deepened so they read on a light background.
    const hsl = (hex) => { const [r, g, b] = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; let h = 0, sat = 0; if (d) { sat = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; } return [h, sat, l]; };
    const rgbHex = (h, sat, l) => { const q = l < 0.5 ? l * (1 + sat) : l + sat - l * sat, p = 2 * l - q; const f = (t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; }; return [f(h + 1 / 3), f(h), f(h - 1 / 3)].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join(''); };
    const lightHex = (raw, fg) => {
      const m = /^#?([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(raw); if (!m) return raw;
      const [h, sat, l] = hsl('#' + m[1]); const a = m[2] || '';
      if (sat < 0.14) return '#' + rgbHex(0.65, 0.05, Math.min(0.97, Math.max(0.05, 1.065 - l))) + a;
      if (!fg || l <= 0.55) return '#' + m[1] + a;
      return '#' + rgbHex(h, Math.min(1, sat * 0.8), Math.min(0.55, Math.max(0.34, 0.54 - 0.45 * (l - 0.55)))) + a;
    };
    const LIGHT_COLORS = {};
    Object.entries(DARK_THEME.colors).forEach(([k, v]) => { LIGHT_COLORS[k] = lightHex(v, /Foreground$|foreground/.test(k) && !/Background/.test(k)); });
    Object.assign(LIGHT_COLORS, { 'editor.background': '#e5e6e8', 'editorGutter.background': '#e5e6e8', 'editor.lineHighlightBackground': '#dcdde1', 'minimap.background': '#e5e6e8', 'editorCursor.foreground': '#7a56e0', 'editor.selectionBackground': '#c9c2ee', 'editor.inactiveSelectionBackground': '#d6d3ea', 'editorLineNumber.foreground': '#9b9ca4', 'editorLineNumber.activeForeground': '#4a4b55', 'editorIndentGuide.background1': '#d3d4d9', 'editorIndentGuide.activeBackground1': '#b4b5bd', 'editorWidget.background': '#eeeef0', 'editorSuggestWidget.background': '#eeeef0', 'editorHoverWidget.background': '#eeeef0', 'editorSuggestWidget.selectedBackground': '#dcdbf0', 'input.background': '#e2e3e6' });
    const LIGHT_RULES = DARK_THEME.rules.map((r) => ({ ...r, foreground: r.foreground ? lightHex('#' + r.foreground, true).slice(1) : r.foreground }));
    monaco.editor.defineTheme('excalibur-light', { base: 'vs', inherit: true, rules: LIGHT_RULES, colors: LIGHT_COLORS });
    EX.monacoTheme = () => (EX.theme() === 'light' ? 'excalibur-light' : 'excalibur');
    // the cursor, bracket matching and selection follow the accent colour
    function defineAccentThemes() {
      const a = (EX.settings.get('accent') || '#b79cff').toLowerCase();
      const ink = EX.accentInk ? EX.accentInk(a) : a;
      const pick = (colors, c) => ({ ...colors, 'editorCursor.foreground': c, 'editorBracketMatch.background': c + '22', 'editorBracketMatch.border': c + '66', 'editorBracketHighlight.foreground1': c });
      monaco.editor.defineTheme('excalibur', { ...DARK_THEME, colors: pick(DARK_THEME.colors, a) });
      monaco.editor.defineTheme('excalibur-light', { base: 'vs', inherit: true, rules: LIGHT_RULES, colors: pick(LIGHT_COLORS, ink) });
    }
    EX.defineAccentThemes = defineAccentThemes;

    /* ---- TypeScript/JS service ---- */
    // When the real TypeScript language server is running it answers completions, hovers, signature help and definitions;
    // the editor's built-in service keeps doing diagnostics and code fixes, and answers everything if no server is available.
    (function () {
      const orig = monaco.editor.createWebWorker;
      const QUIET = new Set(['getCompletionsAtPosition', 'getCompletionEntryDetails', 'getQuickInfoAtPosition', 'getSignatureHelpItems', 'getDefinitionAtPosition']);
      const wrap = (p) => (p && typeof p === 'object' ? new Proxy(p, { get(t, k) { const v = t[k]; return QUIET.has(k) && typeof v === 'function' ? (...a) => (EX.ls && EX.ls.isReady('typescript') && !EX.ls.keepBuiltin ? Promise.resolve(undefined) : v.apply(t, a)) : v; } }) : p);
      monaco.editor.createWebWorker = function (opts) {
        const w = orig.call(this, opts);
        if (!opts || !/tsWorker/.test(opts.moduleId || '')) return w;
        return new Proxy(w, { get(t, k) {
          const v = t[k];
          if (k === 'getProxy') return () => v.call(t).then(wrap);
          if (k === 'withSyncedResources') return (r) => v.call(t, r).then(wrap);
          return typeof v === 'function' ? v.bind(t) : v;
        } });
      };
    })();
    const ts = monaco.languages.typescript;
    const NODE_GLOBALS = 'declare var require: any; declare var module: any; declare var exports: any; declare var process: any; declare var global: any; declare var Buffer: any; declare var __dirname: string; declare var __filename: string;';
    [ts.javascriptDefaults, ts.typescriptDefaults].forEach((d) => {
      d.setCompilerOptions({
        target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.NodeJs,
        allowNonTsExtensions: true, jsx: ts.JsxEmit.Preserve, allowJs: true, checkJs: true, noEmit: true, esModuleInterop: true, allowSyntheticDefaultImports: true,
        lib: ['es2020', 'dom', 'dom.iterable'],
      });
      // syntax + semantic errors (undefined names, wrong argument counts / types, ...) like VS Code;
      // module resolution is skipped because there is no node_modules in the editor's virtual file system
      d.setDiagnosticsOptions({ noSemanticValidation: false, noSyntaxValidation: false, diagnosticCodesToIgnore: [2307, 2792, 7016, 2580, 2591, 1259, 80001, 80006] });
      d.addExtraLib(NODE_GLOBALS, 'ts:excalibur-node-globals.d.ts');
      d.setEagerModelSync(true);
    });
    monaco.languages.json.jsonDefaults.setDiagnosticsOptions({ validate: true, allowComments: false, trailingCommas: 'error', enableSchemaRequest: false });

    /* ---- custom tokenizers (applied after Monaco's lazy language modules load) ---- */
    // plain text has no built-in pairs: give it the usual ones so typing ( { [ \" ' ` closes them everywhere
    monaco.languages.setLanguageConfiguration('plaintext', {
      brackets: [['(', ')'], ['[', ']'], ['{', '}']],
      autoClosingPairs: [{ open: '(', close: ')' }, { open: '[', close: ']' }, { open: '{', close: '}' }, { open: '"', close: '"', notIn: ['string'] }, { open: "'", close: "'", notIn: ['string'] }, { open: '`', close: '`' }],
      surroundingPairs: [{ open: '(', close: ')' }, { open: '[', close: ']' }, { open: '{', close: '}' }, { open: '"', close: '"' }, { open: "'", close: "'" }, { open: '`', close: '`' }],
    });

    async function installTokenizers() {
      // Monaco loads each language's own tokenizer lazily and would overwrite ours if it finished afterwards,
      // so wait for the real loader to complete first (however slow the disk or webview is), then apply ours.
      await Promise.all(Object.keys(TOKENIZERS).map(async (id) => {
        const tmp = monaco.editor.createModel('', id);
        const reg = monaco.languages.getLanguages().find((l) => l.id === id);
        try {
          if (reg && reg.loader) await Promise.race([reg.loader(), new Promise((r) => setTimeout(r, 15000))]);
        } catch (_) {}
        const apply = () => {
          try { monaco.languages.setMonarchTokensProvider(id, TOKENIZERS[id]); }
          catch (err) { EX.tokenizerError = (EX.tokenizerError || '') + id + ': ' + err + '\n'; console.error('tokenizer', id, err); }
        };
        apply();
        // Monaco's own lazy loader finishes a little after its promise resolves and would put its tokenizer back
        [250, 1000, 2500, 6000].forEach((ms) => setTimeout(apply, ms));
        tmp.dispose();
      }));
      EX.tokenizersReady = true;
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

    /* ---- the other languages: keywords, starter snippets and names from the file itself ---- */
    function installGenericProviders() {
      const K = monaco.languages.CompletionItemKind;
      const skip = new Set(['plaintext', 'html', 'css', 'javascript', 'typescript', 'json', ...Object.keys(SNIPPETS)]);
      LANGS.filter((l) => !skip.has(l.id)).forEach((l) => {
        const kws = ((EX.KEYWORDS && EX.KEYWORDS[l.id]) || '').split(/\s+/).filter(Boolean);
        const snips = (EX.SNIPS && EX.SNIPS[l.id]) || [];
        monaco.languages.registerCompletionItemProvider(l.id, {
          provideCompletionItems(model, pos) {
            const w = model.getWordUntilPosition(pos);
            const range = { startLineNumber: pos.lineNumber, endLineNumber: pos.lineNumber, startColumn: w.startColumn, endColumn: w.endColumn };
            const seen = new Set();
            const out = [];
            snips.forEach(([label, text, doc]) => { seen.add(label); out.push({ label, kind: K.Snippet, range, insertText: text, insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet, detail: 'snippet', documentation: doc, sortText: '0' + label }); });
            kws.forEach((k) => { if (!seen.has(k)) { seen.add(k); out.push({ label: k, kind: K.Keyword, range, insertText: k, sortText: '1' + k }); } });
            (model.getValue().match(/[A-Za-z_$][\w$]{2,}/g) || []).forEach((t) => { if (t !== w.word && !seen.has(t)) { seen.add(t); out.push({ label: t, kind: K.Variable, range, insertText: t, sortText: '3' + t, detail: 'in file' }); } });
            return { suggestions: out };
          },
        });
      });
    }

    /* ---- per-language intellisense behaviour ---- */
    function applyLanguage(id) {
      const plain = id === 'plaintext';
      editor.updateOptions({
        quickSuggestions: plain || !EX.settings.get('suggestions') ? false : { other: true, comments: false, strings: ['html', 'css', 'json'].includes(id) },
        suggestOnTriggerCharacters: !plain,
        wordBasedSuggestions: 'off', // only the selected language's own completions
        parameterHints: { enabled: !plain && !!EX.settings.get('parameterHints') },
        acceptSuggestionOnEnter: plain ? 'off' : 'on',
        tabCompletion: plain ? 'off' : 'on',
        snippetSuggestions: 'top',
        hover: { enabled: !plain },
        occurrencesHighlight: plain ? 'off' : 'singleFile',
        matchBrackets: plain ? 'never' : 'always',
        autoClosingBrackets: 'always',
        autoClosingQuotes: 'always',
        autoSurround: 'languageDefined',
        autoClosingOvertype: 'always',
        autoClosingDelete: 'always',
        folding: !plain,
      });
      paintLangButton(id);
      if (active) queueLint(active, 0);
    }

    /* ------------------------------------------------------------ editor */
    editor = monaco.editor.create($('#container'), {
      model: null,
      theme: EX.monacoTheme(),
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
    EX.LANGS = LANGS;

    /* ------------------------------------------------------------ settings -> editor */
    function applySettings() {
      const S = EX.settings;
      monaco.editor.setTheme(EX.monacoTheme());
      editor.updateOptions({
        fontSize: S.get('fontSize'),
        lineHeight: Math.round(S.get('fontSize') * S.get('lineSpacing')),
        lineNumbers: S.get('lineNumbers') === 'off' ? 'off' : S.get('lineNumbers') === 'relative' ? 'relative' : 'on',
        tabSize: S.get('tabSize'),
        detectIndentation: false,
        cursorStyle: S.get('cursorStyle'),
        fontLigatures: !!S.get('ligatures'),
        smoothScrolling: S.get('motion') !== 'reduced',
        cursorSmoothCaretAnimation: S.get('motion') !== 'reduced' && (!EX.store || EX.store.isOn('caret')) ? 'on' : 'off',
        cursorBlinking: S.get('motion') === 'reduced' ? 'solid' : 'smooth',
      });
      if (active && !active.page) applyLanguage(active.model.getLanguageId());
    }
    EX.applyEditorSettings = applySettings;
    setTimeout(applySettings, 0);
    EX.settings.onChange(() => applySettings());
    document.addEventListener('ex-theme', () => { EX.defineAccentThemes(); monaco.editor.setTheme(EX.monacoTheme()); });
    EX.defineAccentThemes();
    window.addEventListener('blur', () => { if (EX.settings.get('autoSave') === 'onBlur') tabs.forEach((t) => { if (t.dirty && t.path && !t.page) save(t); }); });

    /* ------------------------------------------------------------ tabs */
    const tabsEl = $('#tabs');
    const containerEl = $('#container');
    const welcome = $('#welcome');
    // "page" tabs (extension details, ...) share the tab bar with files but show a built page instead of the editor
    const pageView = el('div', '', '');
    pageView.id = 'pageView';
    $('#editorWrap').appendChild(pageView);

    function updateEmpty() {
      const none = tabs.length === 0;
      containerEl.classList.toggle('empty', none);
      if (none) pageView.classList.remove('show');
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
      if (t.page && t.page.icon) { if (!t.el.querySelector('.tab-ic')) t.el.insertAdjacentHTML('afterbegin', '<span class="tab-ic">' + t.page.icon + '</span>'); }
      else if (EX.fileIcon) {
        // the file's own logo: by its name, or by the language's usual extension while it is still untitled
        const lang = t.model && !t.model.isDisposed() ? t.model.getLanguageId() : 'plaintext';
        const nm = /\.[^./\\]+$/.test(t.name) || /^(Dockerfile|Makefile|Gemfile|Rakefile)/i.test(t.name) ? t.name : t.name + '.' + (t.ext || (lang === 'plaintext' ? 'txt' : DEFAULT_EXT[lang]) || 'txt');
        const html = EX.fileIcon(nm);
        const old = t.el.querySelector('.tab-ic');
        if (!old || old.dataset.n !== nm) { if (old) old.remove(); t.el.insertAdjacentHTML('afterbegin', '<span class="tab-ic" data-n="' + nm.replace(/"/g, '') + '">' + html + '</span>'); }
      }
      t.el.classList.toggle('page', !!t.page);
      t.el.title = t.path || t.name;
      t.el.classList.toggle('dirty', t.dirty);
    }

    function makeTab({ path, content, name, language, page }) {
      const uri = path ? monaco.Uri.file(path) : monaco.Uri.parse((page ? 'excalibur-page:///' : 'untitled:///') + (++seq) + '/' + encodeURIComponent(name));
      const stale = monaco.editor.getModel(uri);
      if (stale) stale.dispose();
      const model = monaco.editor.createModel(content, language, uri);
      const t = { path: path || null, page: page || null, name, model, dirty: false, saved: model.getAlternativeVersionId(), view: null, el: null };
      model.onDidChangeContent(() => {
        const d = model.getAlternativeVersionId() !== t.saved;
        if (d !== t.dirty) { t.dirty = d; renderTab(t); }
        queueLint(t);
        if (EX.settings.get('autoSave') === 'afterDelay' && t.path && !t.page) { clearTimeout(t.autoTimer); t.autoTimer = setTimeout(() => { if (t.dirty) save(t); }, 1000); }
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
      showPage(t);
      if (!instant) { containerEl.classList.remove('swap'); void containerEl.offsetWidth; containerEl.classList.add('swap'); }
      if (t.path) EX.explorer && EX.explorer.select && EX.explorer.select(t.path);
      EX.git && EX.git.gutter();
      countProblems();
      if (!t.page) editor.focus();
    }
    document.addEventListener('ex-lang', () => { if (active && !active.page) renderTab(active); });
    function showPage(t) {
      const isPage = !!(t && t.page);
      if (isPage) {
        pageView.replaceChildren();
        t.page.render(pageView, t);
        pageView.classList.remove('enter'); void pageView.offsetWidth; pageView.classList.add('enter');
        $('#langDock').style.display = 'none';
        const rb = document.getElementById('runBtn'); if (rb) rb.dataset.show = 'false';
      } else if (t) $('#langDock').style.display = '';
      pageView.classList.toggle('show', isPage);
    }
    function refreshPages() { if (active && active.page) { const y = pageView.scrollTop; pageView.replaceChildren(); active.page.render(pageView, active); pageView.scrollTop = y; } }
    function openPage(spec) {
      const ex = tabs.find((t) => t.page && t.page.id === spec.id);
      if (ex) { ex.page = spec; activate(ex); return ex; }
      const t = makeTab({ path: null, content: '', name: spec.title, language: 'plaintext', page: spec });
      activate(t);
      return t;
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
      const n = tabs.filter((t) => !t.path && !t.page).length + 1;
      const dl = EX.settings.get('defaultLang');
      const t = makeTab({ path: null, content: '', name: n === 1 ? 'Untitled' : 'Untitled ' + n, language: LANGS.some((l) => l.id === dl) ? dl : 'plaintext' });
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
        if (!EX.root) EX.recent.push(path, 'file'); // inside a project the project itself is the recent entry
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
          const ext = t.ext || DEFAULT_EXT[t.model.getLanguageId()] || 'txt';
          const base = /\.[^\\/]+$/.test(t.name) ? t.name : t.name + '.' + ext;
          path = await EX.dialog.saveAs(EX.root ? P.join(EX.root, base) : base);
          if (!path) return false;
        }
        await EX.fs.writeFile(path, t.model.getValue());
        const isNew = path !== t.path;
        const wasLoose = !EX.root;
        if (isNew) rebind(t, path);
        if (isNew && wasLoose) EX.recent.push(path, 'file');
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
        EX.recent.push(picked, 'file');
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
      openPage, refreshPages,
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


    /* ------------------------------------------------------------ problems (error / warning underlines) */
    // JavaScript, TypeScript, JSON and CSS are checked by Monaco's own language services. Everything else is checked
    // by the real toolchain in the Rust backend (python / clang / javac / rustc) against a scratch copy of the buffer,
    // so nothing has to be saved first. Results arrive as markers, which Monaco draws as squiggles, hovers and ruler marks.
    // languages checked inside the editor itself (Monaco workers / the HTML checker); everything else goes to the Rust checkers
    const IN_EDITOR = new Set(['plaintext', 'html', 'css', 'scss', 'less', 'javascript', 'typescript', 'json', 'markdown', 'yaml', 'xml', 'ini', 'restructuredtext', 'handlebars', 'liquid', 'twig', 'pug', 'razor']);
    const BACKEND_LINT = new Proxy({ python: 'Python', java: 'Java', cpp: 'C / C++', rust: 'Rust' }, {
      get: (t, id) => (typeof id !== 'string' ? undefined : t[id] || (IN_EDITOR.has(id) ? undefined : (LANGS.find((l) => l.id === id) || {}).label)),
    });
    EX.fixStore = new WeakMap();
    const lintState = new WeakMap();
    const warnedMissing = new Set();
    const SEVERITY = { error: monaco.MarkerSeverity.Error, warning: monaco.MarkerSeverity.Warning, info: monaco.MarkerSeverity.Info, hint: monaco.MarkerSeverity.Hint };

    function toMarker(model, d) {
      const lines = model.getLineCount();
      const line = Math.min(Math.max(d.line || 1, 1), lines);
      const max = model.getLineMaxColumn(line);
      let col = Math.min(Math.max(d.col || 1, 1), max);
      let endLine = d.endLine ? Math.min(d.endLine, lines) : line;
      let endCol;
      if (d.endCol && (endLine > line || d.endCol > col)) endCol = Math.min(d.endCol, model.getLineMaxColumn(endLine));
      else {
        // no end given: underline the word under the start (or one character)
        const w = model.getWordAtPosition({ lineNumber: line, column: col });
        endLine = line;
        endCol = w && w.startColumn <= col ? w.endColumn : Math.min(col + 1, max);
      }
      if (endLine === line && endCol <= col) { if (col > 1) col -= 1; else endCol = Math.min(col + 1, max); }
      return {
        severity: SEVERITY[d.severity] || SEVERITY.error, message: d.message, source: d.source || undefined, code: d.code || undefined,
        startLineNumber: line, startColumn: col, endLineNumber: endLine, endColumn: endCol,
        tags: d.unnecessary ? [monaco.MarkerTag.Unnecessary] : undefined,
      };
    }

    // HTML has no language-service diagnostics in Monaco, so unmatched / unclosed tags are found here.
    function htmlDiagnostics(model) {
      const text = model.getValue();
      const VOID = new Set('area base br col embed hr img input link meta param source track wbr'.split(' '));
      const OPTIONAL = new Set('html head body p li dt dd tr td th thead tbody tfoot colgroup option optgroup rt rp'.split(' '));
      const re = /<!--[\s\S]*?-->|<(script|style)\b(?:"[^"]*"|'[^']*'|[^>"'])*>[\s\S]*?<\/\1\s*>|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi;
      const out = [];
      const stack = [];
      const at = (index, len, severity, message) => {
        const a = model.getPositionAt(index), b = model.getPositionAt(index + len);
        out.push({ severity, message, source: 'html', startLineNumber: a.lineNumber, startColumn: a.column, endLineNumber: b.lineNumber, endColumn: b.column });
      };
      let m;
      while ((m = re.exec(text))) {
        if (!m[3]) continue; // comment, or a whole <script>/<style> block
        const name = m[3].toLowerCase();
        const nameAt = m.index + (m[2] ? 2 : 1);
        if (!m[2]) {
          if (VOID.has(name) || /\/\s*$/.test(m[4])) continue;
          stack.push({ name, at: nameAt, len: name.length });
        } else {
          let i = stack.length - 1;
          while (i >= 0 && stack[i].name !== name) i--;
          if (i < 0) { at(nameAt, name.length, 'error', `Unexpected closing tag </${name}> — there is no matching <${name}>`); continue; }
          for (let j = stack.length - 1; j > i; j--) if (!OPTIONAL.has(stack[j].name)) at(stack[j].at, stack[j].len, 'error', `<${stack[j].name}> is never closed`);
          stack.length = i;
        }
      }
      stack.forEach((s) => { if (!OPTIONAL.has(s.name)) at(s.at, s.len, 'error', `<${s.name}> is never closed`); });
      return out.map((o) => ({ ...o, severity: SEVERITY[o.severity] }));
    }

    function queueLint(t, delay = 450) {
      if (!t) return;
      const st = lintState.get(t) || {};
      lintState.set(t, st);
      clearTimeout(st.timer);
      st.timer = setTimeout(() => lintTab(t), delay);
    }

    async function lintTab(t) {
      const st = lintState.get(t) || {};
      lintState.set(t, st);
      const model = t.model;
      if (model.isDisposed()) return;
      const lang = model.getLanguageId();
      if (lang === 'html') { monaco.editor.setModelMarkers(model, 'excalibur', htmlDiagnostics(model)); return; }
      if (!BACKEND_LINT[lang] || !window.__TAURI__) { monaco.editor.setModelMarkers(model, 'excalibur', []); return; }
      if (st.running) { st.again = true; return; }
      st.running = true;
      const version = model.getVersionId();
      try {
        const dir = t.path ? P.dirname(t.path) : EX.root || null;
        const r = await EX.invoke('lint_run', { lang, name: t.name, text: model.getValue(), dir });
        if (model.isDisposed()) return;
        if (model.getVersionId() === version && model.getLanguageId() === lang) {
          // fixes suggested by the toolchain itself (clang fix-its, rustc suggestions) ride along per marker
          const fixes = new Map();
          const marks = r.diags.map((d) => {
            const m = toMarker(model, d);
            if (d.fixes && d.fixes.length) fixes.set(m.startLineNumber + ':' + m.startColumn + ':' + m.message, d.fixes);
            return m;
          });
          EX.fixStore.set(model, fixes);
          monaco.editor.setModelMarkers(model, 'excalibur', marks);
        }
        if (r.unavailable && !warnedMissing.has(lang)) {
          warnedMissing.add(lang);
          const m = r.unavailable;
          EX.toast('Install ' + m.name + ' to see ' + BACKEND_LINT[lang] + ' errors as you type' + (m.install[0] ? ' — ' + m.install[0] : ''));
        }
      } catch (_) {
        /* checker unavailable: leave the editor quiet */
      } finally {
        st.running = false;
        if (st.again) { st.again = false; queueLint(t, 0); }
      }
    }

    // problem counters in the status bar; click (or F8) to jump to the next problem
    const stProblems = document.getElementById('stProblems');
    function countProblems() {
      let e = 0, w = 0;
      if (active && !active.model.isDisposed()) {
        monaco.editor.getModelMarkers({ resource: active.model.uri }).forEach((m) => {
          if (m.severity === monaco.MarkerSeverity.Error) e++;
          else if (m.severity === monaco.MarkerSeverity.Warning) w++;
        });
      }
      document.getElementById('stErr').textContent = e;
      document.getElementById('stWarn').textContent = w;
      stProblems.classList.toggle('has-err', e > 0);
      stProblems.classList.toggle('has-warn', w > 0);
    }
    monaco.editor.onDidChangeMarkers(countProblems);
    stProblems.addEventListener('click', () => { editor.focus(); editor.trigger('problems', 'editor.action.marker.next', null); });

    /* ------------------------------------------------------------ language dock */
    const dock = $('#langDock');
    const card = $('#polyglot');
    const btn = $('#toggleLang');
    const label = $('#langLabel');

    // a search box that stays at the top of the card while the list scrolls
    const search = el('div', 'lang-search', '<svg viewBox="0 0 16 16"><circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3"/></svg><input type="text" placeholder="Search languages" spellcheck="false" autocomplete="off" aria-label="Search languages" /><span class="n"></span>');
    const searchInput = search.querySelector('input');
    const searchCount = search.querySelector('.n');
    const emptyNote = el('div', 'lang-empty', 'No language matches');
    emptyNote.hidden = true;
    card.appendChild(search);
    card.appendChild(emptyNote);
    function applyFilter() {
      const q = searchInput.value.trim().toLowerCase().replace(/^\./, '');
      let shown = 0;
      card.querySelectorAll('.lang-item').forEach((b) => {
        const l = b.dataset.id ? LANGS.find((x) => x.id === b.dataset.id) : null;
        const hay = (l ? l.label + ' ' + l.id + ' ' + l.ext.join(' ') : b.textContent).toLowerCase();
        const hit = !q || hay.includes(q);
        b.hidden = !hit;
        if (hit && b.dataset.id) shown++;
      });
      card.querySelectorAll('.lang-sep').forEach((n) => { const nx = [...card.querySelectorAll('.lang-item.fw')].some((b) => !b.hidden); n.hidden = !nx; });
      emptyNote.hidden = shown > 0 || [...card.querySelectorAll('.lang-item.fw')].some((b) => !b.hidden);
      searchCount.textContent = q ? String(shown) : String(LANGS.length);
    }
    searchInput.addEventListener('input', applyFilter);
    searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); const first = [...card.querySelectorAll('.lang-item')].find((b) => !b.hidden); if (first) first.click(); }
      e.stopPropagation();
      if (e.key === 'Escape') { closeCard(); editor.focus(); }
    });

    LANGS.forEach((l, i) => {
      const b = el('button', 'lang-item', `<span class="dot"></span><span>${esc(l.label)}</span><svg class="tick" viewBox="0 0 12 12"><path d="M2 6.5 4.8 9 10 3.2"/></svg>`);
      b.style.setProperty('--i', i);
      b.style.setProperty('--lc', l.color);
      b.dataset.id = l.id;
      b.setAttribute('role', 'option');
      b.addEventListener('click', () => {
        if (active) { active.framework = null; active.ext = null; monaco.editor.setModelLanguage(active.model, l.id); applyLanguage(l.id); }
        closeCard();
        editor.focus();
      });
      card.appendChild(b);
    });

    /* ---- frameworks: installed packs that apply to this file (React -> .jsx / .tsx, Vue -> .vue, ...) ---- */
    const FW_BY_EXT = { jsx: 'react', tsx: 'react', vue: 'vue', svelte: 'svelte', astro: 'astro' };
    const packs = () => (EX.store ? EX.store.packs : []);
    function frameworkOf(t) {
      if (!t) return null;
      const id = t.framework || FW_BY_EXT[P.ext(t.path || t.name || '')];
      return packs().find((p) => p.id === id) || null;
    }
    // [language, extension]: the framework's own extension, else the language's normal one (Flask -> .py)
    const fileFor = (pack, lang) => {
      const own = pack.file && (pack.file[lang] || pack.file._);
      if (own) return own;
      const d = DEFAULT_EXT[lang];
      return d && lang !== 'plaintext' && lang !== 'dockerfile' ? [lang, d] : null;
    };
    async function setFramework(pack) {
      const t = active;
      if (!t) return;
      const cur = t.model.getLanguageId();
      const target = fileFor(pack, cur);
      t.framework = pack.id;
      if (target) {
        const [lang, ext] = target;
        t.ext = ext;
        if (t.path && P.ext(t.path) !== ext) {
          const to = t.path.replace(/\.[^./\\]+$/, '') + '.' + ext;
          try { await EX.fs.rename(t.path, to); EX.tabs.onRenamed(t.path, to); EX.explorer && EX.explorer.refresh(); }
          catch (err) { EX.toast('Could not rename to .' + ext + ': ' + err, 'error'); }
        } else if (!t.path) {
          t.name = t.name.replace(/\.[^./\\]+$/, '');
          renderTab(t);
        }
        const now = active.model;
        if (now.getLanguageId() !== lang) monaco.editor.setModelLanguage(now, lang);
        applyLanguage(now.getLanguageId());
        EX.toast(pack.name + ' file: .' + ext);
      } else {
        paintLangButton(cur);
        EX.toast(pack.name + ' IntelliSense active for this file');
      }
    }
    function buildFrameworks() {
      card.querySelectorAll('.lang-item.fw, .lang-sep').forEach((n) => n.remove());
      if (!active) return;
      const lang = active.model.getLanguageId();
      const list = packs().filter((p) => EX.store.isOn(p.id) && p.langs.includes(lang));
      const sep = el('div', 'lang-sep', 'FRAMEWORKS');
      card.appendChild(sep);
      if (!list.length) {
        const hint = el('button', 'lang-item fw', '<span class="dot"></span><span>Get more in the Store</span>');
        hint.addEventListener('click', () => { closeCard(); EX.sidebarOpen && EX.sidebarOpen(true); EX.sidebarView('store'); });
        card.appendChild(hint);
        return;
      }
      const cur = frameworkOf(active);
      list.forEach((p) => {
        const f = fileFor(p, lang);
        const icon = p.mono ? `<span class="fwlogo" style="-webkit-mask-image:url('${EX.store.iconUrl(p)}');mask-image:url('${EX.store.iconUrl(p)}')"></span>` : `<img class="fwlogo" src="${EX.store.iconUrl(p)}" alt="" />`;
        const b = el('button', 'lang-item fw', `${icon}<span>${esc(p.name)}</span>${f ? `<span class="ext">.${f[1]}</span>` : ''}`);
        b.style.setProperty('--lc', p.color);
        if (cur && cur.id === p.id) b.classList.add('sel');
        b.addEventListener('click', () => { closeCard(); setFramework(p); editor.focus(); });
        card.appendChild(b);
      });
    }

    function paintLangButton(id) {
      const l = langById(id);
      const fw = frameworkOf(active);
      const text = fw ? fw.name : l.label;
      if (label.dataset.text !== text) {
        label.dataset.text = text;
        label.textContent = text;
        label.classList.remove('swap'); void label.offsetWidth; label.classList.add('swap');
      }
      // the extension files of this kind use, shown beside the name (Python .py, React .jsx, Kivy .py ...)
      const fname = active ? (active.path || active.name || '') : '';
      const fe = active && active.ext ? active.ext : (fname && P.ext(fname)) || (id === 'dockerfile' ? '' : DEFAULT_EXT[id]);
      label.querySelector('.fwext') && label.querySelector('.fwext').remove();
      if (fe && id !== 'plaintext') { const s = document.createElement('span'); s.className = 'fwext'; s.textContent = '.' + fe; label.appendChild(s); }
      btn.style.setProperty('--lc', fw ? fw.color : l.color);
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
      card.querySelectorAll('.lang-item:not(.fw)').forEach((b) => b.classList.toggle('sel', b.dataset.id === id));
      document.dispatchEvent(new CustomEvent('ex-lang'));
    }
    // what the Assistant needs to know about the file being edited
    EX.langLabel = (id) => (langById(id) || {}).label || '';
    EX.editorContext = () => {
      const t = active;
      if (!t || t.page || !t.model || t.model.isDisposed()) return { lang: '', framework: '', file: '', code: '', selection: '' };
      const fw = frameworkOf(t);
      const sel = editor.getSelection();
      return { model: t.model, lang: t.model.getLanguageId(), framework: fw ? fw.id : '', file: t.name || (t.path ? P.basename(t.path) : ''), code: t.model.getValue(), selection: sel && !sel.isEmpty() ? t.model.getValueInRange(sel) : '' };
    };
    // the list grows upwards from the button: cap it to the space actually available so the search bar is never clipped
    function fitCard() {
      const wrap = document.getElementById('editorWrap');
      if (!wrap) return;
      const room = btn.getBoundingClientRect().top - wrap.getBoundingClientRect().top - 24;
      card.style.maxHeight = Math.max(150, Math.min(420, room)) + 'px';
    }
    window.addEventListener('resize', () => { if (card.classList.contains('open')) fitCard(); });
    const openCard = () => { fitCard(); searchInput.value = ''; buildFrameworks(); applyFilter(); card.classList.add('open'); setTimeout(() => searchInput.focus({ preventScroll: true }), 160); btn.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); };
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
        case 'check-updates': return EX.checkUpdates(true);
        case 'open-settings': return EX.openSettings && EX.openSettings();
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
    // languages whose Monarch grammar ships with the app but that Monaco's registry does not list
    EX.safe(() => {
      const known = new Set(monaco.languages.getLanguages().map((l) => l.id));
      LANGS.filter((l) => !known.has(l.id) && l.id !== 'plaintext').forEach((l) => {
        monaco.languages.register({ id: l.id, extensions: (l.ext || []).map((e) => '.' + e) });
        require(['vs/basic-languages/' + l.id + '/' + l.id], (mod) => {
          EX.safe(() => {
            if (mod.language) monaco.languages.setMonarchTokensProvider(l.id, mod.language);
            if (mod.conf) monaco.languages.setLanguageConfiguration(l.id, mod.conf);
          }, null, 'load ' + l.id);
        }, () => {});
      });
    }, null, 'register languages');
    installProviders();
    installGenericProviders();
    installTokenizers();
    updateEmpty();
    const q = new URLSearchParams(location.search);
    if (q.get('file')) { const f = q.get('file'); openFile(f).then(() => EX.explorer.addLoose(f)); }
    else if (!q.get('folder')) newUntitled();
  });
})();
