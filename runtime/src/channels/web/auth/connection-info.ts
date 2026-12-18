import { getRequestOriginParts } from '../http/client.js';

export type ClassicConnection = Readonly<{ origin: string; route: 'direct' | 'trusted_proxy' }>;
const admitted = new WeakMap<Request, { value: ClassicConnection; expires: number }>();
const accepted = new Map<string, { value: ClassicConnection; expires: number }>();
const TTL = 15 * 60 * 1000;
const LIMIT = 2048;

/** An origin is never a full URL; reject paths, credentials and header lists. */
export function canonicalWebOrigin(value: string): string | undefined {
  if (value.length > 300 || !/^https?:\/\/[^\s/?#@,\\]+$/i.test(value)) return;
  try { return new URL(value).origin; } catch { return undefined; }
}

export function effectiveWebOrigin(req: Request, trustProxy?: boolean): string | undefined {
  const { proto, host } = getRequestOriginParts(req, trustProxy);
  return canonicalWebOrigin(`${proto}://${host}`);
}

/** Only the authenticated HTTP guard may grant this exact Request provenance.
 * Require browser Origin to agree with the effective server-side origin. */
export function admitClassicConnection(req: Request, sessionExpires: number | null, now = Date.now(), trustProxy?: boolean): void {
  admitted.delete(req);
  const origin = effectiveWebOrigin(req, trustProxy);
  const supplied = canonicalWebOrigin(req.headers.get('origin') ?? '');
  const expires = Math.min(now + TTL, sessionExpires ?? Infinity);
  if (!origin || supplied !== origin || !Number.isFinite(expires) || expires <= now) return;
  const route = origin === effectiveWebOrigin(req, false) ? 'direct' : 'trusted_proxy';
  admitted.set(req, { value: Object.freeze({ origin, route }), expires });
}

/** Only after the message writer commits, and before SDK dispatch. Never bind
 * a forwarded/relay request or make an accepted message depend on telemetry. */
export function rememberAcceptedClassicConnection(req: Request, chat: string, sourceId: string, now = Date.now()): void {
  const record = admitted.get(req);
  admitted.delete(req);
  if (!record || record.expires <= now) return;
  const key = JSON.stringify([chat, sourceId]);
  if (accepted.has(key)) return;
  while (accepted.size >= LIMIT) accepted.delete(accepted.keys().next().value!);
  accepted.set(key, record);
}

export function readAcceptedClassicConnection(chat: string, sourceId: string, now = Date.now()): ClassicConnection | undefined {
  const key = JSON.stringify([chat, sourceId]);
  const record = accepted.get(key);
  if (!record) return;
  if (record.expires <= now) { accepted.delete(key); return; }
  return record.value;
}
