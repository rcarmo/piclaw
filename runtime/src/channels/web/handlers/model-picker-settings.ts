import { captureHostDatabaseBinding, getDb } from '../../../db/connection.js';
import { extensionKvGet, extensionKvSet } from '../../../db/extension-kv.js';
import { admitSqliteWrite, isSqliteContention } from '../../../db/sqlite-async-admission.js';
import { captureWebRequestAuthority } from '../auth/auth-gateway.js';
import { canPrincipalAct } from '../auth/principal.js';
import { isSingleUserAccess } from '../../../core/config-access.js';
import type { WebChannelLike } from '../core/web-channel-contracts.js';
import { checkCsrfOrigin } from '../http/security.js';
import { isJsonObjectRecord } from '../json-body.js';
import { createLogger } from '../../../utils/logger.js';

const log = createLogger('web.model-picker');
const isExactModelId = (value: unknown): value is string => typeof value === 'string'
  && value.length <= 512 && /^[^/\s\x00-\x1f\x7f]+\/[^\s\x00-\x1f\x7f]+$/.test(value);

const namespace = 'piclaw-ui';
const key = 'model-picker';
const maxModels = 1000;
type PickerPreferences = { revision: number; enabled: boolean; model_ids: string[] };

/** Presentation preference only. Does not grant model access or change session/default models. */
export function readModelPickerPreferences(): PickerPreferences {
  const defaults = { revision: 0, enabled: false, model_ids: [] };
  try { return extensionKvGet<PickerPreferences>(namespace, key, 'global') ?? defaults; }
  catch (error) {
    if (error instanceof Error && error.message === 'Database not initialized') return defaults;
    throw error;
  }
}

class StalePickerPreferences extends Error {}
class InvalidPickerSelection extends Error {}
class PickerAuthorityChanged extends Error {}

export async function handleModelPickerSettings(channel: Pick<WebChannelLike, 'authGateway' | 'agentPool' | 'broadcastEvent' | 'json'>, req: Request): Promise<Response> {
  if (!req.headers.has('origin') || !checkCsrfOrigin(req)) return channel.json({ error: 'Origin not allowed.' }, 403);
  const principal = channel.authGateway.getPrincipal?.(req, true);
  if (!isSingleUserAccess() || !principal || principal.mode !== 'single-user' || !canPrincipalAct(principal, 'instance.configure')) {
    return channel.json({ error: 'Only the instance owner can change enabled models.' }, 403);
  }
  try {
    const binding = captureHostDatabaseBinding(), gateway = channel.authGateway, request = captureWebRequestAuthority(gateway, req);
    const authorise = () => {
      binding();
      try {
        if (channel.authGateway !== gateway) throw Error('Settings request gateway changed.');
        request();
      } catch (error) { throw new PickerAuthorityChanged('Settings request authority changed.', { cause: error }); }
    };
    let bytes = 0;
    const body = req.body?.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        bytes += chunk.byteLength;
        if (bytes > 1024 * 1024) throw Error('Enabled models request is too large.');
        controller.enqueue(chunk);
      },
    }), { signal: AbortSignal.any([req.signal, AbortSignal.timeout(10_000)]) });
    const payload: unknown = await new Response(body).json().catch(() => null);
    if (!isJsonObjectRecord(payload)) return channel.json({ error: 'JSON body must be an object.' }, 400);
    const { revision, enabled, model_ids } = payload;
    if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0 || typeof enabled !== 'boolean'
        || !Array.isArray(model_ids) || model_ids.length > maxModels || !model_ids.every(isExactModelId)) {
      return channel.json({ error: 'Expected a revision, picker filter and exact provider/model IDs.' }, 400);
    }
    authorise();
    const ids = [...new Set<string>(model_ids)].sort();
    const available = new Set(channel.agentPool.getAvailableModelPickerIds());
    const database = getDb();
    const next = await admitSqliteWrite(database, () => {
      const current = readModelPickerPreferences();
      if (current.revision !== revision) throw new StalePickerPreferences('Enabled models changed in another window. Reload the selection before editing.');
      const retained = new Set(current.model_ids);
      if (ids.some(id => !retained.has(id) && !available.has(id))) throw new InvalidPickerSelection('Only currently available models can be added.');
      if (enabled && !ids.some(id => available.has(id))) throw new InvalidPickerSelection('Enable at least one available model or turn off the picker filter.');
      const next = { revision: revision + 1, enabled, model_ids: ids };
      if (Buffer.byteLength(JSON.stringify(next)) > 65_536) throw new InvalidPickerSelection('The enabled-model list is too large. Remove some models and try again.');
      extensionKvSet(namespace, key, next, 'global');
      return next;
    }, authorise, req.signal, undefined, authorise);
    try { channel.broadcastEvent('model_picker_scope_changed', next); }
    catch (error) { log.warn('Enabled models saved without live notification', { error }); }
    return channel.json({ ok: true, model_picker: next });
  } catch (error) {
    if (error instanceof StalePickerPreferences) return channel.json({ error: error.message }, 409);
    if (isSqliteContention(error)) return channel.json({ error: 'Settings storage is busy. Retry shortly.' }, 503);
    if (error instanceof PickerAuthorityChanged) return channel.json({ error: error.message }, 403);
    if (error instanceof InvalidPickerSelection) return channel.json({ error: error.message }, 400);
    log.warn('Enabled models could not be saved', { error });
    return channel.json({ error: 'Could not save enabled models.' }, 500);
  }
}
