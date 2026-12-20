import { closeSync, constants, fstatSync, linkSync, lstatSync, openSync, readSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { isIP } from 'node:net';
import { runRasterCodec } from "../utils/raster-codec.js";
import { detectRasterFormat } from "../utils/raster-format.js";
import { pickString } from '../core/config-helpers.js';
import { assertStillImageEnvelope, resizeBunStillImage, usesBunImagePreview } from '../utils/bun-image-preview.js';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_JSON_BYTES = 16 * 1024 * 1024;
const imageFormats = ['png', 'jpeg', 'webp', 'gif'] as const;

function readRegularFile(path: string, limit: number): Buffer {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
  try {
    const info = fstatSync(fd);
    if (!info.isFile() || info.size > limit) throw Error('Expected a bounded regular file');
    const bytes = Buffer.alloc(info.size + 1);
    let n = 0;
    while (n < bytes.length) {
      const count = readSync(fd, bytes, n, bytes.length - n, n);
      if (!count) break;
      n += count;
    }
    if (n !== info.size) throw Error('File changed during avatar import');
    return bytes.subarray(0, n);
  } finally { closeSync(fd); }
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function readObject(path: string): Record<string, unknown> {
  const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readRegularFile(path, MAX_JSON_BYTES)));
  const result = object(parsed);
  if (result !== parsed) throw Error('Expected a JSON object');
  return result;
}

function portableUrl(value: string): string | undefined {
  if (value.length > 4096) return undefined;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/\.$/, '');
    // The running avatar service performs its own public-address and DNS checks.
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || !host.includes('.')
      || /\.(?:local|localhost|internal|lan|home\.arpa)$/i.test(host) || isIP(host.replace(/^\[|\]$/g, ''))
      || /^\/media\/\d+(?:\/thumbnail)?\/?$/.test(url.pathname)) return undefined;
    return url.href;
  } catch { return undefined; }
}

async function rasterAvatar(bytes: Buffer, format: string, size: number): Promise<string | undefined> {
  // Match a raster signature before invoking a decoder; never load SVG or arbitrary legacy paths.
  const signature = format === 'png' ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
    : format === 'jpeg' ? bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
    : format === 'gif' ? /^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6))
    : format === 'webp' && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP';
  if (!signature || bytes.length > MAX_IMAGE_BYTES) return undefined;
  try {
    if (usesBunImagePreview(bytes)) {
      assertStillImageEnvelope(bytes);
      const { data } = await resizeBunStillImage(bytes, size, size, { format: 'webp', lossless: true });
      return `data:image/webp;base64,${data.toString('base64')}`;
    }
    const input = detectRasterFormat(bytes);
    if (input !== format) return undefined;
    const result = await runRasterCodec({ action: "resize", bytes, input, maxPixels: 16_000_000,
      format: "webp", width: size, height: size, lossless: true });
    return result.bytes && `data:image/webp;base64,${Buffer.from(result.bytes).toString("base64")}`;
  } catch { return undefined; }
}

function readCachedAvatar(cache: string, kind: 'agent' | 'user', source: string) {
  // Match the source but never follow the cache's recorded absolute `file` path.
  try {
    if (!lstatSync(cache).isDirectory()) return undefined;
    const metadata = readObject(join(cache, `${kind}.json`));
    if (metadata.source !== source) return undefined;
    const format = imageFormats.find(f => metadata.contentType === `image/${f}`);
    if (!format) return undefined;
    const bytes = readRegularFile(join(cache, `${kind}.${format === 'jpeg' ? 'jpg' : format}`), MAX_IMAGE_BYTES);
    return { bytes, format };
  } catch { return undefined; } // The offline archive may not contain a usable cache.
}

async function importAvatar(value: string, cache: string, kind: 'agent' | 'user'): Promise<string | undefined> {
  const size = kind === 'agent' ? 512 : 256;
  const inline = /^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(value);
  if (inline && inline[2]!.length <= Math.ceil(MAX_IMAGE_BYTES / 3) * 4) {
    const imported = await rasterAvatar(Buffer.from(inline[2]!, 'base64'), inline[1]!.toLowerCase(), size);
    if (imported) return imported;
  }
  const cached = readCachedAvatar(cache, kind, value);
  if (cached) {
    const imported = await rasterAvatar(cached.bytes, cached.format, size);
    if (imported) return imported;
  }
  return portableUrl(value);
}

/** Prepare an optional, avatar-only v4 profile before reserving the database. */
export async function prepareImportedAvatarConfig(sourceConfig: string, destination: string): Promise<(() => void) | undefined> {
  const storeDir = dirname(destination), stateDir = dirname(storeDir);
  if (basename(destination) !== 'messages.db' || basename(storeDir) !== 'store' || basename(stateDir) !== '.piclaw') {
    throw Error('Avatar import requires a fresh .piclaw/store/messages.db destination');
  }
  const target = join(stateDir, 'config.json');
  if (lstatSync(target, { throwIfNoEntry: false })) throw Error('Avatar import requires a fresh destination config.json');
  let config: Record<string, unknown>;
  try { config = readObject(sourceConfig); }
  catch { throw Error('Avatar import requires a bounded regular v3 JSON config file'); }
  const cache = join(dirname(sourceConfig), 'avatars');
  const identity: Record<string, string> = {};
  const assistantAvatar = pickString(object(config.assistant), ['assistantAvatar', 'assistant_avatar', 'agentAvatar', 'agent_avatar', 'avatar', 'ASSISTANT_AVATAR']);
  const userAvatar = pickString(object(config.user), ['userAvatar', 'user_avatar', 'avatar', 'PICLAW_USER_AVATAR']);
  const background = pickString(object(config.user), ['userAvatarBackground', 'user_avatar_background', 'userAvatarBg', 'user_avatar_bg', 'avatarBackground', 'avatar_background', 'PICLAW_USER_AVATAR_BACKGROUND'])?.toLowerCase();
  const agent = assistantAvatar && await importAvatar(assistantAvatar, cache, 'agent');
  const user = userAvatar && await importAvatar(userAvatar, cache, 'user');
  if (agent) identity.assistantAvatar = agent;
  if (user) identity.userAvatar = user;
  if (background && ['clear', 'transparent', 'default'].includes(background)) identity.userAvatarBackground = background;
  if (!Object.keys(identity).length) return undefined;
  const contents = JSON.stringify({ domains: { identity } }, null, 2) + '\n';
  return () => {
    const temporary = join(stateDir, `.avatar-import-${randomUUID()}.tmp`);
    writeFileSync(temporary, contents, { flag: 'wx', mode: 0o600 });
    try { linkSync(temporary, target); } // Never replace a concurrently created profile.
    finally { unlinkSync(temporary); }
  };
}
