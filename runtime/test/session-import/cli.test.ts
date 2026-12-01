import { expect, test, spyOn } from 'bun:test';
import { dirname, join } from 'node:path';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, symlinkSync, statSync } from 'node:fs';
import { Database } from 'bun:sqlite';
import sharp from 'sharp';
import { handleCliOptions } from '../../src/cli.js';
const timestamp = '2026-01-01T00:00:00.000Z';
const jsonl = [
  { type: 'session', version: 3, id: 'offline-cli', timestamp, cwd: '/offline' },
  { type: 'message', id: 'user', parentId: null, timestamp, message: { role: 'user', content: 'CLI_PRIVATE_HISTORY', timestamp: 1 } },
].map(entry => JSON.stringify(entry)).join('\n') + '\n';

test('CLI one-shot import takes explicit offline source/fresh destination and emits counts/provenance without history content', async () => {
  const dir = mkdtempSync(join(process.env.PICLAW_WORKSPACE!, 'import-cli-'));
  const source = join(dir, 'source.jsonl'), destination = join(dir, 'new.sqlite');
  writeFileSync(source, jsonl); const before = readFileSync(source);
  const output: unknown[] = [], errors: unknown[] = [];
  const stdout = spyOn(console, 'log').mockImplementation(value => { output.push(value); });
  const stderr = spyOn(console, 'error').mockImplementation(value => { errors.push(value); });
  const exit = process.exitCode ?? 0;
  try {
    expect(await handleCliOptions(['session-import', '--source', source, '--destination', destination])).toBe(true);
    expect(errors).toEqual([]); expect(output).toHaveLength(1);
    expect(JSON.parse(String(output[0]))).toMatchObject({ format: 4, sourceVersion: 3, importedEntries: 1, excludedEntries: 0 });
    expect(String(output[0])).not.toContain('CLI_PRIVATE_HISTORY'); expect(readFileSync(source).equals(before)).toBe(true);
    expect(existsSync(destination)).toBe(true);
  } finally { stdout.mockRestore(); stderr.mockRestore(); process.exitCode = exit; rmSync(dir, { recursive: true, force: true }); }
});

test('CLI batch scopes leaf selection and naming to the preceding source', async () => {
  const dir = mkdtempSync(join(process.env.PICLAW_WORKSPACE!, 'import-cli-batch-'));
  const first = join(dir, 'first.jsonl'), second = join(dir, 'second.jsonl'), destination = join(dir, 'new.sqlite');
  const branch = (id: string) => JSON.stringify({ type: 'message', id, parentId: 'user', timestamp,
    message: { role: 'user', content: 'CLI_PRIVATE_HISTORY', timestamp: 2 } }) + '\n';
  writeFileSync(first, jsonl + branch('a') + branch('unselected-a'));
  writeFileSync(second, jsonl.replace('offline-cli', 'offline-cli-second') + branch('b') + branch('unselected-b'));
  const output: unknown[] = [];
  const stdout = spyOn(console, 'log').mockImplementation(value => { output.push(value); });
  const exit = process.exitCode ?? 0;
  try {
    await handleCliOptions(['session-import', '--destination', destination, '--source', first, '--leaf', 'a', '--name', 'First Work', '--source', second, '--leaf', 'b']);
    expect(output).toHaveLength(1);
    expect(JSON.parse(String(output[0]))).toMatchObject([
      { sourceSessionId: 'offline-cli', excludedEntries: 1, leaves: [{ sourceLeafId: 'a', name: 'First Work' }] },
      { sourceSessionId: 'offline-cli-second', excludedEntries: 1, leaves: [{ sourceLeafId: 'b', name: 'second' }] },
    ]);
    expect(String(output[0])).not.toContain('CLI_PRIVATE_HISTORY');
  } finally { stdout.mockRestore(); process.exitCode = exit; rmSync(dir, { recursive: true, force: true }); }
});

test('CLI migrates only compatible avatars from explicit config and matching archive cache', async () => {
  const dir = mkdtempSync(join(process.env.PICLAW_WORKSPACE!, 'import-cli-avatars-'));
  const archive = join(dir, 'archive'), cache = join(archive, 'avatars');
  const config = join(archive, 'config.json'), source = join(archive, 'old.jsonl');
  const state = join(dir, 'output', '.piclaw'), destination = join(state, 'store', 'messages.db');
  mkdirSync(cache, { recursive: true }); mkdirSync(dirname(destination), { recursive: true });
  const rgba = { r: 12, g: 34, b: 56, alpha: 0.5 };
  const image = await sharp({ create: { width: 3, height: 2, channels: 4, background: rgba } }).png().toBuffer();
  const retiredUrl = 'http://retired.local:18081/media/5/thumbnail';
  const legacy = { assistant: { assistantAvatar: retiredUrl, assistantName: 'Do not import' },
    user: { userAvatar: `data:image/png;base64,${image.toString('base64')}`, userAvatarBackground: 'clear' },
    auth: { token: 'DO_NOT_COPY' } };
  const configText = JSON.stringify(legacy);
  writeFileSync(config, configText);
  writeFileSync(source, jsonl);
  writeFileSync(join(cache, 'agent.json'), JSON.stringify({ source: retiredUrl, file: '/retired/not-read.png', contentType: 'image/png' }));
  writeFileSync(join(cache, 'agent.png'), image);
  const output = spyOn(console, 'log').mockImplementation(() => {});
  const errors = spyOn(console, 'error').mockImplementation(() => {});
  const exit = process.exitCode ?? 0;
  const invoke = (avatarConfig: string, extra: string[] = []) => handleCliOptions(['session-import', '--source', source, '--destination', destination, '--avatar-config', avatarConfig, ...extra]);
  try {
    await invoke(config, ['--source', join(archive, 'missing.jsonl')]);
    expect(process.exitCode).toBe(1);
    expect(existsSync(destination)).toBe(false); expect(existsSync(join(state, 'config.json'))).toBe(false);
    process.exitCode = exit;
    await invoke(join(archive, 'missing.json'));
    expect(process.exitCode).toBe(1);
    expect(existsSync(destination)).toBe(false); expect(existsSync(join(state, 'config.json'))).toBe(false);
    process.exitCode = exit;
    const targetConfig = join(state, 'config.json'), other = join(dir, 'other.json');
    writeFileSync(other, '{"untouched":true}'); symlinkSync(other, targetConfig);
    await invoke(config);
    expect(process.exitCode).toBe(1); expect(existsSync(destination)).toBe(false);
    expect(readFileSync(other, 'utf8')).toBe('{"untouched":true}'); rmSync(targetConfig);
    process.exitCode = exit;
    await invoke(config);
    expect(process.exitCode).toBe(exit);
    const stateConfig = JSON.parse(readFileSync(targetConfig, 'utf8'));
    expect(Object.keys(stateConfig)).toEqual(['domains']);
    expect(Object.keys(stateConfig.domains)).toEqual(['identity']);
    expect(Object.keys(stateConfig.domains.identity).sort()).toEqual(['assistantAvatar', 'userAvatar', 'userAvatarBackground']);
    expect(stateConfig.domains.identity.userAvatarBackground).toBe('clear');
    for (const key of ['assistantAvatar', 'userAvatar']) {
      const [prefix, payload] = stateConfig.domains.identity[key].split(',');
      expect(prefix).toBe('data:image/webp;base64');
      expect(await sharp(Buffer.from(payload, 'base64')).metadata()).toMatchObject({ width: 3, height: 2, hasAlpha: true });
    }
    expect(statSync(targetConfig).mode & 0o777).toBe(0o600);
    const db = new Database(destination, { readonly: true });
    try {
      expect(db.query('SELECT count(*) AS n FROM tasks').get()).toEqual({ n: 0 });
      expect(db.query('SELECT count(*) AS n FROM submissions').get()).toEqual({ n: 0 });
    } finally { db.close(); }
    expect(readFileSync(config, 'utf8')).toBe(configText);
    expect(readFileSync(source, 'utf8')).toBe(jsonl);
    expect(readFileSync(join(cache, 'agent.png')).equals(image)).toBe(true);
  } finally { output.mockRestore(); errors.mockRestore(); process.exitCode = exit; rmSync(dir, { recursive: true, force: true }); }
});

for (const args of [[], ['--source', 'missing.jsonl'], ['--leaf', 'a', '--source', 'x', '--destination', 'z'], ['--name', 'early', '--source', 'x', '--destination', 'z'], ['--source', 'x', '--name', 'one', '--name', 'two', '--destination', 'z'], ['--source', 'x', '--destination', 'y', '--destination', 'z'], ['--unknown', 'x', '--destination', 'z']]) test('CLI rejects missing or ambiguous import options without selecting a default source/store', async () => {
  const errors: unknown[] = [], exit = process.exitCode ?? 0;
  const stderr = spyOn(console, 'error').mockImplementation(value => { errors.push(value); });
  try { expect(await handleCliOptions(['session-import', ...args])).toBe(true); expect(process.exitCode).toBe(1); expect(errors).toHaveLength(1); }
  finally { stderr.mockRestore(); process.exitCode = exit; }
});

test('CLI help offers explicit fresh-destination import and removes the retired in-place access-migration commands', async () => {
  const output: unknown[] = []; const stdout = spyOn(console, 'log').mockImplementation(value => { output.push(value); });
  try { await handleCliOptions(['--help']); expect(String(output[0])).toContain('session-import --source <v3.jsonl> --destination <fresh-v4.sqlite>'); expect(String(output[0])).not.toContain('access-migration'); }
  finally { stdout.mockRestore(); }
});
