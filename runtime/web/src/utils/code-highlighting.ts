import { themeClassHighlighter } from "../../../extensions/viewers/editor/syntax-highlighter.js";
import {
  highlightTree,
  StreamLanguage,
  cssLanguage,
  cppLanguage,
  goLanguage,
  htmlLanguage,
  javascriptLanguage,
  jsxLanguage,
  tsxLanguage,
  typescriptLanguage,
  jsonLanguage,
  markdownLanguage,
  pythonLanguage,
  rustLanguage,
  StandardSQL,
  xmlLanguage,
  yamlLanguage,
  dockerFile,
  powerShell,
  ruby,
  shell,
  swift,
  toml,
  clojure,
  cmake,
  coffeeScript,
  crystal,
  cypher,
  d,
  diff,
  eiffel,
  elm,
  erlang,
  factor,
  forth,
  fortran,
  gas,
  gherkin,
  groovy,
  haskell,
  haxe,
  http,
  jinja2,
  julia,
  liveScript,
  lua,
  mathematica,
  fSharp,
  nginx,
  octave,
  oz,
  pascal,
  perl,
  properties,
  protobuf,
  pug,
  puppet,
  r,
  sas,
  sass,
  scheme,
  smalltalk,
  solr,
  sparql,
  stex,
  stylus,
  tcl,
  textile,
  turtle,
  vb,
  verilog,
  vhdl,
  wast,
  webIDL,
  xQuery,
} from '#editor-vendor/codemirror';

interface TokenSegment {
  from: number;
  to: number;
  cls: string;
}

const MAX_HIGHLIGHT_CHARS = 96 * 1024;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const LANGUAGE_LABEL_ALIASES: Record<string, string> = {
  js: 'JavaScript',
  javascript: 'JavaScript',
  ts: 'TypeScript',
  typescript: 'TypeScript',
  jsx: 'JSX',
  tsx: 'TSX',
  py: 'Python',
  python: 'Python',
  sh: 'Shell',
  shell: 'Shell',
  bash: 'Bash',
  zsh: 'Zsh',
  ps1: 'PowerShell',
  powershell: 'PowerShell',
  md: 'Markdown',
  markdown: 'Markdown',
  yml: 'YAML',
  yaml: 'YAML',
  json: 'JSON',
  html: 'HTML',
  css: 'CSS',
  sql: 'SQL',
  go: 'Go',
  c: 'C',
  cc: 'C++',
  cpp: 'C++',
  'c++': 'C++',
  cxx: 'C++',
  h: 'C/C++',
  hh: 'C++',
  hpp: 'C++',
  hxx: 'C++',
  rust: 'Rust',
  rs: 'Rust',
  ruby: 'Ruby',
  swift: 'Swift',
  toml: 'TOML',
  dockerfile: 'Dockerfile',
  asm: 'Gas',
  clj: 'Clojure',
  clojure: 'Clojure',
  cmake: 'CMake',
  coffee: 'CoffeeScript',
  coffeescript: 'CoffeeScript',
  conf: 'nginx',
  cr: 'Crystal',
  crystal: 'Crystal',
  cypher: 'Cypher',
  d: 'D',
  diff: 'Diff',
  eiffel: 'Eiffel',
  elm: 'Elm',
  erl: 'Erlang',
  erlang: 'Erlang',
  f90: 'Fortran',
  f95: 'Fortran',
  factor: 'Factor',
  feature: 'Gherkin',
  forth: 'Forth',
  fortran: 'Fortran',
  fsharp: 'ML',
  gas: 'Gas',
  gherkin: 'Gherkin',
  groovy: 'Groovy',
  haskell: 'Haskell',
  haxe: 'Haxe',
  hs: 'Haskell',
  http: 'HTTP',
  hx: 'Haxe',
  ini: 'Properties',
  jade: 'Pug',
  jinja: 'Jinja2',
  jinja2: 'Jinja2',
  jl: 'Julia',
  julia: 'Julia',
  latex: 'LaTeX',
  livescript: 'LiveScript',
  ls: 'LiveScript',
  lua: 'Lua',
  mathematica: 'Mathematica',
  matlab: 'Octave',
  ml: 'ML',
  nginx: 'nginx',
  ocaml: 'ML',
  octave: 'Octave',
  oz: 'Oz',
  pas: 'Pascal',
  pascal: 'Pascal',
  patch: 'Diff',
  perl: 'Perl',
  pl: 'Perl',
  pm: 'Perl',
  pp: 'Puppet',
  properties: 'Properties',
  proto: 'Protobuf',
  protobuf: 'Protobuf',
  pug: 'Pug',
  puppet: 'Puppet',
  r: 'R',
  rq: 'SPARQL',
  s: 'Gas',
  sas: 'SAS',
  sass: 'Sass',
  scheme: 'Scheme',
  scm: 'Scheme',
  scss: 'Sass',
  smalltalk: 'Smalltalk',
  sml: 'ML',
  sparql: 'SPARQL',
  st: 'Smalltalk',
  styl: 'Stylus',
  stylus: 'Stylus',
  sv: 'Verilog',
  tcl: 'Tcl',
  tex: 'LaTeX',
  textile: 'Textile',
  ttl: 'Turtle',
  turtle: 'Turtle',
  vb: 'VB',
  verilog: 'Verilog',
  vhdl: 'VHDL',
  wasm: 'WebAssembly',
  wast: 'WebAssembly',
  webidl: 'WebIDL',
  wl: 'Mathematica',
  xq: 'XQuery',
  xquery: 'XQuery',
};

const legacyParserCache = new WeakMap<object, { parse: (input: string) => any }>();
function getLegacyParser(mode: object) {
  let parser = legacyParserCache.get(mode);
  if (!parser) {
    parser = StreamLanguage.define(mode as any).parser;
    legacyParserCache.set(mode, parser);
  }
  return parser;
}

export function normalizeCodeLanguageLabel(lang: string): string {
  const raw = String(lang || '').trim().toLowerCase();
  if (!raw) return 'text';
  return LANGUAGE_LABEL_ALIASES[raw] || String(lang || '').trim();
}

export function parserForCodeFenceLanguage(lang: string): { parse: (input: string) => any } | null {
  const raw = String(lang || '').trim().toLowerCase();
  switch (raw) {
    case 'js':
    case 'javascript':
      return javascriptLanguage.parser;
    case 'ts':
    case 'typescript':
      return typescriptLanguage.parser;
    case 'jsx':
      return jsxLanguage.parser;
    case 'tsx':
      return tsxLanguage.parser;
    case 'py':
    case 'python':
      return pythonLanguage.parser;
    case 'json':
      return jsonLanguage.parser;
    case 'css':
      return cssLanguage.parser;
    case 'html':
      return htmlLanguage.parser;
    case 'xml':
      return xmlLanguage.parser;
    case 'yaml':
    case 'yml':
      return yamlLanguage.parser;
    case 'md':
    case 'markdown':
      return markdownLanguage.parser;
    case 'sql':
      return StandardSQL.language.parser;
    case 'go':
      return goLanguage.parser;
    case 'c':
    case 'cc':
    case 'cpp':
    case 'cxx':
    case 'c++':
    case 'h':
    case 'hh':
    case 'hpp':
    case 'hxx':
      return cppLanguage.parser;
    case 'sh':
    case 'bash':
    case 'shell':
    case 'zsh':
      return getLegacyParser(shell);
    case 'ps1':
    case 'powershell':
      return getLegacyParser(powerShell);
    case 'dockerfile':
      return getLegacyParser(dockerFile);
    case 'rb':
    case 'ruby':
      return getLegacyParser(ruby);
    case 'rs':
    case 'rust':
      return rustLanguage.parser;
    case 'swift':
      return getLegacyParser(swift);
    case 'toml':
      return getLegacyParser(toml);
    case 'asm':
      return getLegacyParser(gas);
    case 'clj':
      return getLegacyParser(clojure);
    case 'clojure':
      return getLegacyParser(clojure);
    case 'cmake':
      return getLegacyParser(cmake);
    case 'coffee':
      return getLegacyParser(coffeeScript);
    case 'coffeescript':
      return getLegacyParser(coffeeScript);
    case 'cr':
      return getLegacyParser(crystal);
    case 'crystal':
      return getLegacyParser(crystal);
    case 'cypher':
      return getLegacyParser(cypher);
    case 'd':
      return getLegacyParser(d);
    case 'diff':
      return getLegacyParser(diff);
    case 'eiffel':
      return getLegacyParser(eiffel);
    case 'elm':
      return getLegacyParser(elm);
    case 'erl':
      return getLegacyParser(erlang);
    case 'erlang':
      return getLegacyParser(erlang);
    case 'f90':
      return getLegacyParser(fortran);
    case 'f95':
      return getLegacyParser(fortran);
    case 'factor':
      return getLegacyParser(factor);
    case 'feature':
      return getLegacyParser(gherkin);
    case 'forth':
      return getLegacyParser(forth);
    case 'fortran':
      return getLegacyParser(fortran);
    case 'fsharp':
      return getLegacyParser(fSharp);
    case 'gas':
      return getLegacyParser(gas);
    case 'gherkin':
      return getLegacyParser(gherkin);
    case 'groovy':
      return getLegacyParser(groovy);
    case 'haskell':
      return getLegacyParser(haskell);
    case 'haxe':
      return getLegacyParser(haxe);
    case 'hs':
      return getLegacyParser(haskell);
    case 'http':
      return getLegacyParser(http);
    case 'hx':
      return getLegacyParser(haxe);
    case 'ini':
      return getLegacyParser(properties);
    case 'jade':
      return getLegacyParser(pug);
    case 'jinja':
      return getLegacyParser(jinja2);
    case 'jinja2':
      return getLegacyParser(jinja2);
    case 'jl':
      return getLegacyParser(julia);
    case 'julia':
      return getLegacyParser(julia);
    case 'latex':
      return getLegacyParser(stex);
    case 'livescript':
      return getLegacyParser(liveScript);
    case 'ls':
      return getLegacyParser(liveScript);
    case 'lua':
      return getLegacyParser(lua);
    case 'mathematica':
      return getLegacyParser(mathematica);
    case 'matlab':
      return getLegacyParser(octave);
    case 'ml':
      return getLegacyParser(fSharp);
    case 'mllike':
      return getLegacyParser(fSharp);
    case 'nginx':
      return getLegacyParser(nginx);
    case 'ocaml':
      return getLegacyParser(fSharp);
    case 'octave':
      return getLegacyParser(octave);
    case 'oz':
      return getLegacyParser(oz);
    case 'pas':
      return getLegacyParser(pascal);
    case 'pascal':
      return getLegacyParser(pascal);
    case 'patch':
      return getLegacyParser(diff);
    case 'perl':
      return getLegacyParser(perl);
    case 'pl':
      return getLegacyParser(perl);
    case 'pm':
      return getLegacyParser(perl);
    case 'pp':
      return getLegacyParser(puppet);
    case 'properties':
      return getLegacyParser(properties);
    case 'proto':
      return getLegacyParser(protobuf);
    case 'protobuf':
      return getLegacyParser(protobuf);
    case 'pug':
      return getLegacyParser(pug);
    case 'puppet':
      return getLegacyParser(puppet);
    case 'r':
      return getLegacyParser(r);
    case 'rq':
      return getLegacyParser(sparql);
    case 's':
      return getLegacyParser(gas);
    case 'sas':
      return getLegacyParser(sas);
    case 'sass':
      return getLegacyParser(sass);
    case 'scheme':
      return getLegacyParser(scheme);
    case 'scm':
      return getLegacyParser(scheme);
    case 'scss':
      return getLegacyParser(sass);
    case 'smalltalk':
      return getLegacyParser(smalltalk);
    case 'sml':
      return getLegacyParser(fSharp);
    case 'solr':
      return getLegacyParser(solr);
    case 'sparql':
      return getLegacyParser(sparql);
    case 'st':
      return getLegacyParser(smalltalk);
    case 'stex':
      return getLegacyParser(stex);
    case 'styl':
      return getLegacyParser(stylus);
    case 'stylus':
      return getLegacyParser(stylus);
    case 'sv':
      return getLegacyParser(verilog);
    case 'tcl':
      return getLegacyParser(tcl);
    case 'tex':
      return getLegacyParser(stex);
    case 'textile':
      return getLegacyParser(textile);
    case 'ttl':
      return getLegacyParser(turtle);
    case 'turtle':
      return getLegacyParser(turtle);
    case 'vb':
      return getLegacyParser(vb);
    case 'verilog':
      return getLegacyParser(verilog);
    case 'vhdl':
      return getLegacyParser(vhdl);
    case 'wasm':
      return getLegacyParser(wast);
    case 'wast':
      return getLegacyParser(wast);
    case 'webidl':
      return getLegacyParser(webIDL);
    case 'wl':
      return getLegacyParser(mathematica);
    case 'xq':
      return getLegacyParser(xQuery);
    case 'xquery':
      return getLegacyParser(xQuery);
    default:
      return null;
  }
}

export function highlightCodeToHtml(code: string, lang: string): string {
  if (String(code || '').length > MAX_HIGHLIGHT_CHARS) return escapeHtml(code);
  const parser = parserForCodeFenceLanguage(lang);
  if (!parser) return escapeHtml(code);

  const tokens: TokenSegment[] = [];
  try {
    const tree = parser.parse(code);
    highlightTree(tree, themeClassHighlighter, (from, to, cls) => {
      if (!cls || from >= to) return;
      tokens.push({ from, to, cls });
    });
  } catch {
    return escapeHtml(code);
  }

  if (!tokens.length) return escapeHtml(code);
  tokens.sort((a, b) => a.from - b.from || a.to - b.to);

  let cursor = 0;
  let html = '';
  for (const token of tokens) {
    if (token.from > cursor) html += escapeHtml(code.slice(cursor, token.from));
    html += `<span class="${escapeHtml(token.cls)}">${escapeHtml(code.slice(token.from, token.to))}</span>`;
    cursor = Math.max(cursor, token.to);
  }
  if (cursor < code.length) html += escapeHtml(code.slice(cursor));
  return html;
}

export function highlightCodeLinesAsHtml(code: string, lang: string): string[] {
  const lines = String(code || '').split('\n');
  if (!code) return lines;
  if (String(code || '').length > MAX_HIGHLIGHT_CHARS) return lines.map((line) => escapeHtml(line) || '&nbsp;');

  const parser = parserForCodeFenceLanguage(lang);
  if (!parser) return lines.map((line) => escapeHtml(line));

  const tokens: TokenSegment[] = [];
  try {
    const tree = parser.parse(code);
    highlightTree(tree, themeClassHighlighter, (from, to, cls) => {
      if (!cls || from >= to) return;
      tokens.push({ from, to, cls });
    });
  } catch {
    return lines.map((line) => escapeHtml(line));
  }

  if (!tokens.length) return lines.map((line) => escapeHtml(line));
  tokens.sort((a, b) => a.from - b.from || a.to - b.to);

  const lineStarts: number[] = [];
  let pos = 0;
  for (const line of lines) {
    lineStarts.push(pos);
    pos += line.length + 1;
  }

  const result: string[] = [];
  let tokenIndex = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const start = lineStarts[i];
    const end = start + lines[i].length;
    let html = '';
    let cursor = start;

    while (tokenIndex < tokens.length && tokens[tokenIndex].to <= start) tokenIndex += 1;

    for (let j = tokenIndex; j < tokens.length; j += 1) {
      const token = tokens[j];
      if (token.from >= end) break;

      const tokenFrom = Math.max(start, token.from);
      const tokenTo = Math.min(end, token.to);
      if (tokenFrom > cursor) html += escapeHtml(code.slice(cursor, tokenFrom));
      if (tokenTo > tokenFrom) html += `<span class="${escapeHtml(token.cls)}">${escapeHtml(code.slice(tokenFrom, tokenTo))}</span>`;
      cursor = Math.max(cursor, tokenTo);
    }

    if (cursor < end) html += escapeHtml(code.slice(cursor, end));
    result.push(html || '&nbsp;');
  }

  return result;
}
export function extensionToLanguage(filePath: string): string {
    const ext = (filePath.match(/\.([^.]+)$/) || [])[1]?.toLowerCase() || '';
    // Direct extension mapping — covers the most common cases
    const map: Record<string, string> = {
        ts: 'typescript', tsx: 'tsx', js: 'javascript', jsx: 'jsx', mjs: 'javascript', cjs: 'javascript',
        py: 'python', rb: 'ruby', rs: 'rust', go: 'go', java: 'java',
        c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hpp: 'cpp', hxx: 'cpp',
        cs: 'csharp', swift: 'swift', kt: 'kotlin',
        sh: 'shell', bash: 'bash', zsh: 'zsh', fish: 'shell',
        ps1: 'powershell', psm1: 'powershell',
        json: 'json', yaml: 'yaml', yml: 'yaml', toml: 'toml',
        xml: 'xml', html: 'html', htm: 'html', css: 'css', scss: 'sass', sass: 'sass',
        sql: 'sql', graphql: 'graphql', gql: 'graphql',
        dockerfile: 'dockerfile', makefile: 'makefile',
        lua: 'lua', perl: 'perl', pl: 'perl', pm: 'perl',
        r: 'r', jl: 'julia', hs: 'haskell', erl: 'erlang',
        clj: 'clojure', scm: 'scheme', elm: 'elm',
        ex: 'elixir', exs: 'elixir',
        proto: 'protobuf', tf: 'hcl',
        diff: 'diff', patch: 'diff',
        ini: 'properties', conf: 'nginx', cfg: 'properties',
        v: 'verilog', sv: 'verilog', vhd: 'vhdl', vhdl: 'vhdl',
        pas: 'pascal', f90: 'fortran', f95: 'fortran',
        cmake: 'cmake', groovy: 'groovy', gradle: 'groovy',
        tex: 'stex', latex: 'stex', bib: 'stex',
        d: 'd', nim: 'nim', zig: 'zig',
        pug: 'pug', jade: 'pug', styl: 'stylus',
        coffee: 'coffeescript',
        tcl: 'tcl', ml: 'mllike', sml: 'mllike', fs: 'mllike',
        wasm: 'wast', wat: 'wast',
        pp: 'puppet', feature: 'gherkin',
        ttl: 'turtle', rq: 'sparql', xq: 'xquery',
    };
    // Special filenames
    const basename = filePath.split('/').pop()?.toLowerCase() || '';
    if (basename === 'dockerfile' || basename.startsWith('dockerfile.')) return 'dockerfile';
    if (basename === 'makefile' || basename === 'gnumakefile') return 'cmake'; // close enough
    if (basename === '.env' || basename.endsWith('.env')) return 'properties';
    if (basename === 'cmakelists.txt') return 'cmake';
    if (basename === 'vagrantfile' || basename === 'rakefile' || basename === 'gemfile') return 'ruby';

    return map[ext] || '';
}
