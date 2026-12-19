export interface McpAppRpc {
  jsonrpc: '2.0';
  id?: string | number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

/** Validates View → Host packets before either relay forwards or handles them.
 * Keep this function self-contained: the standalone sandbox embeds it as script
 * source. Host → View HTML uses the independent, larger resource limit. */
export function isMcpAppRpc(value: unknown): value is McpAppRpc {
  const plain = (item: unknown): item is Record<string, unknown> =>
    item !== null && typeof item === 'object' && Object.getPrototypeOf(item) === Object.prototype;
  const id = (item: unknown) => typeof item === 'string' ? item.length <= 128 : Number.isSafeInteger(item);
  if (!plain(value) || value.jsonrpc !== '2.0' || ('id' in value && !id(value.id))) return false;
  if ('method' in value) {
    if (typeof value.method !== 'string' || !value.method || value.method.length > 128 ||
      ('params' in value && !plain(value.params)) || 'result' in value || 'error' in value) return false;
  } else {
    if (!('id' in value) || 'params' in value || ('result' in value) === ('error' in value)) return false;
    if ('error' in value && (!plain(value.error) || !Number.isSafeInteger(value.error.code) || typeof value.error.message !== 'string')) return false;
  }

  // postMessage accepts cycles, typed arrays and other structured-clone data.
  // Only traverse bounded JSON. Charge repeated subtrees again, as JSON would.
  let nodes = 512, units = 16 * 1024;
  const seen = new Set<object>();
  const check = (item: unknown, depth: number): boolean => {
    if (--nodes < 0 || depth > 12) return false;
    if (typeof item === 'string') return (units -= item.length) >= 0;
    if (item === null || typeof item === 'boolean') return true;
    if (typeof item === 'number') return Number.isFinite(item);
    if ((!plain(item) && !Array.isArray(item)) || seen.has(item)) return false;
    seen.add(item);
    if (Array.isArray(item)) {
      if (item.length > nodes) return false;
      for (const child of item) if (!check(child, depth + 1)) return false;
    } else {
      for (const key in item) {
        if (!Object.hasOwn(item, key) || (units -= key.length) < 0 || !check(item[key], depth + 1)) return false;
      }
    }
    seen.delete(item);
    return true;
  };
  return check(value, 0);
}
