import { expect, test } from 'bun:test';
import { inventorySource } from '../../../scripts/qualification/compiled-core-inventory.ts';

test('separates runtime imports, erased types and runtime-only file edges', () => {
  const source = [
    'type Config = import("./config").Config;',
    'const fixed = import("./fixed.js");',
    'const plugin = import(qualified.path);',
    'const root = import.meta.dir;',
    'const url = new URL("./worker.ts", import.meta.url);',
    'new Worker(url);',
    'Bun.resolveSync(`${name}/package.json`, root);',
    'Bun.spawn([process.execPath, url.pathname]);',
    'const asset = "runtime.wasm";',
    'const api = <Config>config; // no JSX in a .ts file',
    '// import(neverExecuted);',
  ].join('\n');
  const rows = inventorySource('fixture.ts', source, false);
  expect(rows.map(({ line, kind }) => [line, kind])).toEqual([
    [1, 'erased-type-import'], [2, 'literal-runtime-import'], [3, 'computed-runtime-import'],
    [4, 'module-relative-path'], [5, 'module-relative-url'], [6, 'worker'],
    [7, 'runtime-resolution'], [8, 'child-process'], [9, 'metadata-or-native-asset'],
  ]);
  expect(rows[1]).toMatchObject({ file: 'fixture.ts', operand: '"./fixed.js"', inCompiledGraph: false });
  expect(inventorySource('entry.tsx', '<div/>; import(path);', true)).toEqual([
    { file: 'entry.tsx', line: 1, kind: 'computed-runtime-import', operand: 'path', inCompiledGraph: true },
  ]);
});
