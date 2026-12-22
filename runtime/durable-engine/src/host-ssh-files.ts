import { createReadToolDefinition, createWriteToolDefinition, createEditToolDefinition, createFindToolDefinition, createLsToolDefinition, createGrepToolDefinition, truncateHead } from '@earendil-works/pi-coding-agent';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { sshQuote, type HostSshConnection } from './host-ssh-transport.js';

export function createHostSshFileTool(name: string, cwd: string, remote: HostSshConnection, track: <T>(operation: Promise<T>) => Promise<T>) {
  const remotePath = (value: string) => value === cwd || value.startsWith(`${cwd}/`) ? remote.cwd + value.slice(cwd.length) : remote.path(value);
  const path = (value: string) => sshQuote(remotePath(value));
  const resolvePath = (value: string) => resolve(cwd, value === '~' || value.startsWith('~/') ? homedir() + value.slice(1) : value);
  const checked = (command: string, input?: string) => track(remote.exec(command, { input }).then(result => {
    if (result.code !== 0) throw Error('Remote file operation failed');
    return result.stdout;
  }));
  const exists = (value: string) => track(remote.exec(`test -e ${path(value)}`).then(result => result.code === 0));
  const readFile = (value: string) => checked(`cat -- ${path(value)}`);
  const mkdir = async (value: string) => { await checked(`mkdir -p -- ${path(value)}`); };
  const writeFile = async (value: string, content: string) => { await checked(`cat > ${path(value)}`, content); };
  if (name === 'read') return createReadToolDefinition(cwd, { operations: {
    readFile,
    async access(value) { await checked(`test -r ${path(value)}`); },
    async detectImageMimeType(value) {
      const mime = (await checked(`file --mime-type -b -- ${path(value)} 2>/dev/null || true`)).toString().trim();
      return /^image\/(?:png|jpeg|gif|webp)$/.test(mime) ? mime : undefined;
    },
  } });
  if (name === 'write') return createWriteToolDefinition(cwd, { operations: { mkdir, writeFile } });
  if (name === 'edit') return createEditToolDefinition(cwd, { operations: { readFile, writeFile,
    async access(value) { await checked(`test -r ${path(value)} && test -w ${path(value)}`); },
  } });
  if (name === 'find') return createFindToolDefinition(cwd, { operations: { exists,
    async glob(pattern, dir, { limit, ignore }) {
      const args = ['--glob', '--color=never', '--hidden', '--no-require-git', '--max-results', String(limit)];
      for (const item of ignore) args.push('--exclude', item);
      if (pattern.includes('/')) { args.push('--full-path'); if (!pattern.startsWith('/') && !pattern.startsWith('**/')) pattern = `**/${pattern}`; }
      const root = remotePath(dir);
      const bytes = await checked(`if command -v fd >/dev/null; then set -- fd; else set -- fdfind; fi; "$1" ${[...args, '--', pattern, root].map(sshQuote).join(' ')}`);
      return bytes.toString().split('\n').filter(Boolean).map(file => file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file);
    },
  } });
  if (name === 'ls') return { ...createLsToolDefinition(cwd), async execute(_id: string, { path: dir = '.', limit = 100 }: { path?: string; limit?: number }) {
    const output = (await checked(`test -d ${path(resolvePath(dir))} && ls -1Ap -- ${path(resolvePath(dir))}`)).toString().split('\n').filter(Boolean);
    const count = Math.max(1, Math.floor(limit));
    const truncation = truncateHead(output.slice(0, count).join('\n'));
    return { content: [{ type: 'text' as const, text: truncation.content || '(empty directory)' }], details: output.length > count ? { entryLimitReached: count } : undefined };
  } };
  if (name === 'grep') return { ...createGrepToolDefinition(cwd), async execute(_id: string, input: { pattern: string; path?: string; context?: number; glob?: string; ignoreCase?: boolean; literal?: boolean; limit?: number }) {
    const args = ['--no-config', '--color=never', '--line-number', '--with-filename', '--hidden', '--max-count', String(Math.max(1, Math.floor(input.limit ?? 100)))];
    if (input.ignoreCase) args.push('--ignore-case');
    if (input.literal) args.push('--fixed-strings');
    if (input.glob) args.push('--glob', input.glob);
    if (input.context && input.context > 0) args.push('--context', String(Math.floor(input.context)));
    const result = await track(remote.exec(`rg ${[...args, '--', input.pattern, remotePath(resolvePath(input.path || '.'))].map(sshQuote).join(' ')}`));
    if (result.code !== 0 && result.code !== 1) throw Error('Remote ripgrep failed');
    const truncation = truncateHead(result.stdout.toString().trimEnd());
    return { content: [{ type: 'text' as const, text: truncation.content || 'No matches found' }], details: truncation.truncated ? { truncation } : undefined };
  } };
  throw Error('SSH file tool unavailable');
}
