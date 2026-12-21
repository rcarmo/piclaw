export type CompiledBuildIdentity = Readonly<{
  version: string;
  sdkVersion: string;
  codexSha256: string;
  erasureSha256: string;
  companionSha256?: string;
  addonPeers?: Readonly<Record<string, string>>;
  addonLoaderSha256?: string;
}>;

declare const __PICLAW_COMPILED_IDENTITY__: CompiledBuildIdentity | undefined;

// The Unix target uses Bun's $bunfs URL. Windows compiled entrypoints expose a
// drive-backed URL, so use the embedded, compile-time identity as the primary
// signal. File-based source installs have no such identity define.
export function isCompiledCore(
  importUrl = import.meta.url,
  identity = typeof __PICLAW_COMPILED_IDENTITY__ === 'undefined' ? undefined : __PICLAW_COMPILED_IDENTITY__,
): boolean {
  return Boolean(identity) || importUrl.startsWith('file:///$bunfs/');
}

export function compiledBuildIdentity(): CompiledBuildIdentity | undefined {
  if (!isCompiledCore()) return undefined;
  const identity = typeof __PICLAW_COMPILED_IDENTITY__ === 'undefined' ? undefined : __PICLAW_COMPILED_IDENTITY__;
  if (!identity || typeof identity.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(identity.version)) {
    throw Error('Compiled PiClaw has no verified build identity');
  }
  return identity;
}
