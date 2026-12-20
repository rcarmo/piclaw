const retryableSocketCodes = new Set([
  "ECONNREFUSED", "ECONNRESET", "EAI_AGAIN", "ENOTFOUND", "ENETUNREACH", "EHOSTUNREACH", "ETIMEDOUT",
  "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_SOCKET",
]);

export function isRetryableSocketCode(code: string): boolean {
  return retryableSocketCodes.has(code);
}

/** Read known codes from bounded cause chains without invoking diagnostic accessors. */
export function readSocketErrorCode(error: unknown): string | undefined {
  const seen = new Set<object>();
  let value = error;
  try {
    for (let depth = 0; depth < 8 && value && typeof value === "object" && !seen.has(value); depth++) {
      seen.add(value);
      const code: unknown = Object.getOwnPropertyDescriptor(value, "code")?.value;
      if (typeof code === "string" && (code === "ENODATA" || isRetryableSocketCode(code))) return code;
      value = Object.getOwnPropertyDescriptor(value, "cause")?.value;
    }
  } catch {
    // External error objects may be proxies. An unreadable code provides no evidence.
    return undefined;
  }
  return undefined;
}
