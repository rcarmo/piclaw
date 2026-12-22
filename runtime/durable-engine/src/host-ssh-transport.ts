import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { getKeychainEntry } from '../../src/secure/keychain.js';
import { killProcessTree, registerProcess, unregisterProcess } from '../../src/utils/process-tracker.js';
import { checkedSshTarget, type HostSshProfile } from './host-ssh-tool.js';

export const sshQuote = (value: string) => `'${value.replaceAll("'", "'\"'\"'")}'`;
const maxBytes = 16 * 1024 * 1024;

type RunOptions = { input?: string; timeout?: number; stream?: (bytes: Buffer, channel: 'stdout' | 'stderr') => void };
export type HostSshConnection = {
  cwd: string;
  path(value: string): string;
  exec(command: string, options?: RunOptions): Promise<{ code: number; stdout: Buffer; stderr: Buffer }>;
  dispose(): void;
};

/** A tool invocation owns its OpenSSH children and identity material. No SSH
 * config, agent, forwards, shared socket or remote replay is inherited. */
export async function connectHostSsh(profile: HostSshProfile, check: () => void, signal?: AbortSignal): Promise<HostSshConnection> {
  const guard = () => { check(); signal?.throwIfAborted(); };
  guard();
  if (process.platform === 'win32') throw Error('Native SSH is not available on Windows');
  const target = checkedSshTarget(profile.target);
  const key = await getKeychainEntry(profile.key);
  guard();
  const knownHosts = await getKeychainEntry(profile.knownHosts);
  guard();
  const destination = target.remote.includes('@') ? target.remote : `${key.username ?? ''}@${target.remote}`;
  if (!/^[\w][\w.-]*@/.test(destination)) throw Error('An SSH username is required');
  if (key.secret.length > 65536 || !knownHosts.secret.trim() || knownHosts.secret.length > 1024 * 1024) throw Error('Invalid SSH Keychain entry size');
  const dir = mkdtempSync(join(tmpdir(), 'piclaw-native-ssh-'));
  const identity = join(dir, 'identity'), hosts = join(dir, 'known_hosts');
  let closed = false;
  const dispose = () => { closed = true; rmSync(dir, { recursive: true, force: true }); };
  const raw = async (command: string, options: RunOptions = {}) => {
    guard();
    if (closed) throw Error('SSH connection is closed');
    const child = spawn('ssh', ['-F', 'none', '-T', '-p', String(profile.port), '-i', identity,
      '-o', 'IdentityAgent=none', '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'PasswordAuthentication=no',
      '-o', 'StrictHostKeyChecking=yes', '-o', `UserKnownHostsFile=${hosts}`, '-o', 'GlobalKnownHostsFile=none',
      '-o', 'ClearAllForwardings=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=15', '-o', 'ServerAliveCountMax=2', '--', destination, command],
    { detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const pid = child.pid;
    if (pid) registerProcess(pid);
    const stop = () => { if (pid) killProcessTree(pid); };
    const out: Buffer[] = [], err: Buffer[] = [];
    let failure: unknown, bytes = 0;
    const fail = (error: unknown) => { if (!failure) { failure = error; stop(); } };
    const timer = setTimeout(() => fail(Error('SSH request timed out; remote outcome may be unknown')), Math.min(300, Math.max(1, options.timeout ?? 30)) * 1000);
    signal?.addEventListener('abort', stop, { once: true });
    try {
      const code = await new Promise<number | null>(resolve => {
        child.on('error', fail);
        child.once('close', resolve);
        const consume = (sink: Buffer[], channel: 'stdout' | 'stderr') => (chunk: Buffer) => {
          if (failure) return;
          try {
            guard(); bytes += chunk.length;
            if (bytes > maxBytes) throw Error('SSH response exceeded its byte limit');
            if (options.stream) options.stream(chunk, channel);
            else sink.push(chunk);
          } catch (error) { fail(error); }
        };
        child.stdout.on('data', consume(out, 'stdout'));
        child.stderr.on('data', consume(err, 'stderr'));
        child.stdin.on('error', (error: NodeJS.ErrnoException) => { if (error.code !== 'EPIPE') fail(error); });
        child.stdin.end(options.input);
      });
      guard();
      if (failure) throw failure;
      if (code === null || code === 255) throw Error('SSH connection failed; remote outcome may be unknown');
      return { code, stdout: Buffer.concat(out), stderr: Buffer.concat(err) };
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      if (pid) unregisterProcess(pid);
    }
  };
  try {
    writeFileSync(identity, key.secret.endsWith('\n') ? key.secret : key.secret + '\n', { mode: 0o600, flag: 'wx' });
    writeFileSync(hosts, knownHosts.secret, { mode: 0o600, flag: 'wx' });
    const path = target.remotePath;
    const cd = path === '~' ? 'cd -- "$HOME"' : path?.startsWith('~/') ? `cd -- "$HOME"/${sshQuote(path.slice(2))}` : path ? `cd -- ${sshQuote(path)}` : ':';
    const handshake = await raw(`${cd} && printf '%s\\0%s\\0' "$HOME" "$PWD"`);
    const [home, cwd, trailing] = handshake.stdout.toString('utf8').split('\0');
    if (handshake.code !== 0 || !home?.startsWith('/') || !cwd?.startsWith('/') || trailing !== '') throw Error('SSH remote directory is unavailable');
    const localHome = homedir();
    return { cwd, path: value => value === localHome || value.startsWith(`${localHome}/`) ? home + value.slice(localHome.length) : value,
      exec: (command, options) => raw(`cd -- ${sshQuote(cwd)} && {\n${command}\n}`, options), dispose };
  } catch (error) { dispose(); throw error; }
}
