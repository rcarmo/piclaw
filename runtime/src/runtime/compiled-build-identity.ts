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

// Bun's executable namespace. File-based installs continue to validate their
// actual package graph even if somebody supplies a build define or environment variable.
export function isCompiledCore(): boolean {
  return import.meta.url.startsWith('file:///$bunfs/');
}

export function compiledBuildIdentity(): CompiledBuildIdentity | undefined {
  if (!isCompiledCore()) return undefined;
  const identity = typeof __PICLAW_COMPILED_IDENTITY__ === 'undefined' ? undefined : __PICLAW_COMPILED_IDENTITY__;
  if (!identity || typeof identity.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[\w.-]+)?$/.test(identity.version)) {
    throw Error('Compiled PiClaw has no verified build identity');
  }
  return identity;
}
