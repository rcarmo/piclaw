import{test,expect}from'bun:test';import{mkdtempSync,mkdirSync,cpSync,rmSync,writeFileSync,readFileSync,symlinkSync}from'node:fs';import{basename,join,resolve}from'node:path';import{applicationAddonDiscovery,applicationAddonSourceProfiles,auditInstalledApplicationAddonSources,loadApplicationExtensionCatalog}from'../../runtime/durable-engine/src/host-extension-catalog';import{SettingsManager}from'../../node_modules/@earendil-works/pi-coding-agent';
const source=process.env.DURABLE_ADDONS_ROOT, autoresearch=process.env.DURABLE_AUTORESEARCH_ROOT;
if(!source||!autoresearch)throw Error('Pinned public add-on sources required');
function fixture(only?: string){
  const cwd=mkdtempSync(join(import.meta.dir,'.qualification-audit-'));
  const expected=auditInstalledApplicationAddonSources(cwd).expectedProfiles;
  // Installs each candidate package as published source; admission is by declared Core range.
  for(const profile of Object.values(applicationAddonSourceProfiles)){
    const dir=profile.name.replace('@rcarmo/piclaw-addon-','');
    if (only && dir !== only) continue;
    cpSync(resolve(dir==='autoresearch'?autoresearch!:source!,'addons',dir),join(cwd,'.pi/extensions/node_modules',profile.name),{recursive:true,filter:path=>!['node_modules','vendor','web','tests'].includes(basename(path))});
  }
  mkdirSync(join(cwd,'agent'));return{cwd,expected};
}
function cleanup(cwd:string){rmSync(cwd,{recursive:true,force:true});}
test('shared pre-evaluation audit accepts canonical backend source for all 21 packages including resource-only packages',()=>{const f=fixture();try{const result=auditInstalledApplicationAddonSources(f.cwd);expect(result.profiles.length).toBe(21);expect(result.profiles.some(p=>p.name==="@rcarmo/piclaw-addon-delegate")).toBe(false);expect(result.profiles.map(p=>p.name).sort()).toEqual(f.expected.map(p=>p.name).sort());expect(result.profiles.filter(p=>p.entry.endsWith('/package.json')).length).toBe(2);}finally{cleanup(f.cwd);}});
test('legacy EML alias alone remains supported but alias plus canonical is rejected',()=>{const f=fixture();try{const root=join(f.cwd,'.pi/extensions/node_modules'),canonical=join(root,'@rcarmo/piclaw-addon-eml-viewer'),alias=join(root,'piclaw-addon-eml-viewer');cpSync(canonical,alias,{recursive:true});expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow('Unqualified installed add-on package before evaluation');rmSync(canonical,{recursive:true});expect(auditInstalledApplicationAddonSources(f.cwd).profiles.length).toBe(21);}finally{cleanup(f.cwd);}});
test('extra alias for each of the 21 packages fails the same gate',()=>{const f=fixture();try{for(const p of f.expected){const alias=join(f.cwd,'.pi/extensions/node_modules/unqualified-alias');mkdirSync(alias);writeFileSync(join(alias,'package.json'),JSON.stringify({name:p.name,version:'1.0.0',piclaw:{compatibleVersions:'>=1.0.0'}}));expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow('Unqualified installed add-on package before evaluation');rmSync(alias,{recursive:true});}}finally{cleanup(f.cwd);}});
test('edited sources and versions are admitted; incompatible ranges, wrong manifests and escaped roots are rejected',()=>{const f=fixture();try{const pkg=join(f.cwd,'.pi/extensions/node_modules/@rcarmo/piclaw-addon-observability'),file=join(pkg,'index.ts'),original=readFileSync(file);const fingerprint=()=>auditInstalledApplicationAddonSources(f.cwd).profiles.find(p=>p.kind==='observability')!.sourceSha256;const before=fingerprint();writeFileSync(join(pkg,'compat/config.js'),'export {}');expect(fingerprint()).not.toBe(before);rmSync(join(pkg,'compat/config.js'));writeFileSync(file,original+'\n// edited');expect(auditInstalledApplicationAddonSources(f.cwd).profiles.length).toBe(21);writeFileSync(file,original);expect(fingerprint()).toBe(before);const manifest=join(pkg,'package.json'),bytes=readFileSync(manifest);const j=JSON.parse(bytes.toString());j.version='999.0.0';writeFileSync(manifest,JSON.stringify(j));expect(auditInstalledApplicationAddonSources(f.cwd).profiles.find(p=>p.kind==='observability')?.version).toBe('999.0.0');j.piclaw.compatibleVersions='>=99.0.0';writeFileSync(manifest,JSON.stringify(j));expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow('supports Core >=99.0.0');delete j.piclaw.compatibleVersions;writeFileSync(manifest,JSON.stringify(j));expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow('does not declare piclaw.compatibleVersions');j.piclaw.compatibleVersions='garbage';writeFileSync(manifest,JSON.stringify(j));expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow('invalid piclaw.compatibleVersions');j.piclaw.compatibleVersions='>=1.8.0';j.name='@rcarmo/piclaw-addon-other';writeFileSync(manifest,JSON.stringify(j));expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow();writeFileSync(manifest,bytes);const moved=pkg+'-saved';cpSync(pkg,moved,{recursive:true});rmSync(pkg,{recursive:true});symlinkSync(moved,pkg);expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow();}finally{cleanup(f.cwd);}});

test('ambiguous resource-only aliases stay inactive at startup; strict audit still rejects them', async () => {
  const { cwd } = fixture('eml-viewer');
  try {
    const root = join(cwd, '.pi/extensions/node_modules');
    const canonical = join(root, '@rcarmo/piclaw-addon-eml-viewer'), alias = join(root, 'piclaw-addon-eml-viewer');
    cpSync(canonical, alias, { recursive: true });
    expect(() => auditInstalledApplicationAddonSources(cwd)).toThrow('Unqualified installed add-on package before evaluation');
    const catalog = await loadApplicationExtensionCatalog({ cwd, agentDir: join(cwd, 'agent'), settingsManager: SettingsManager.inMemory() });
    try {
      const admitted = applicationAddonDiscovery(catalog, () => {});
      expect(admitted(canonical)).toBe(false);
      expect(admitted(alias)).toBe(false);
      expect(catalog.errors).toEqual([]);
    } finally { catalog.runtime.invalidate('fixture ended'); }
  } finally { cleanup(cwd); }
});

test('eml-viewer without the required native descriptor is inactive before evaluation', async () => {
  const { cwd } = fixture('eml-viewer');
  try {
    const pkg = join(cwd, '.pi/extensions/node_modules/@rcarmo/piclaw-addon-eml-viewer');
    const marker = join(cwd, 'EVALUATED');
    rmSync(join(pkg, 'native-resources.ts'));
    writeFileSync(join(pkg, 'index.ts'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)}, 'unexpected'); export default function () {}`);
    expect(() => auditInstalledApplicationAddonSources(cwd)).toThrow('missing the required native resource descriptor');
    const catalog = await loadApplicationExtensionCatalog({ cwd, agentDir: join(cwd, 'agent'), settingsManager: SettingsManager.inMemory() });
    try {
      expect(catalog.extensions).toEqual([]);
      expect(await Bun.file(marker).exists()).toBe(false);
    } finally { catalog.runtime.invalidate('fixture ended'); }
  } finally { cleanup(cwd); }
});

test('retired Regrets remains on disk without being loaded', async () => {
  const cwd = mkdtempSync(join(import.meta.dir, '.qualification-audit-'));
  try {
    const pkg = join(cwd, '.pi/extensions/node_modules/@rcarmo/piclaw-addon-late-night-regrets');
    mkdirSync(pkg, { recursive: true });
    mkdirSync(join(cwd, 'agent'));
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@rcarmo/piclaw-addon-late-night-regrets', version: '0.2.3', pi: { extensions: ['index.ts'] } }));
    const marker = join(cwd, 'evaluated');
    const entry = `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(marker)},'unexpected'); export default () => {};`;
    writeFileSync(join(pkg, 'index.ts'), entry);
    expect(() => auditInstalledApplicationAddonSources(cwd)).toThrow('Unqualified installed add-on package before evaluation');
    const catalog = await loadApplicationExtensionCatalog({ cwd, agentDir: join(cwd, 'agent'), settingsManager: SettingsManager.inMemory() });
    try {
      expect(catalog.extensions).toEqual([]);
      expect(catalog.errors).toEqual([]);
      expect(await Bun.file(marker).exists()).toBe(false);
      expect(readFileSync(join(pkg, 'index.ts'), 'utf8')).toBe(entry);
    } finally { catalog.runtime.invalidate('fixture ended'); }
  } finally { cleanup(cwd); }
});

test('installer preflight decides by the declared Core range, not by version', async()=>{
  const {inspectAddonInstall}=await import('../../runtime/durable-engine/src/host-extension-catalog.ts');
  for(const name of ['@rcarmo/piclaw-addon-proxmox','@rcarmo/piclaw-addon-portainer'] as const){
    expect(inspectAddonInstall(name,'0.1.99')).toEqual({supportedVersion:'0.1.99'});
    expect(inspectAddonInstall(name,'0.1.99',undefined,'>=1.8.0')).toEqual({supportedVersion:'0.1.99'});
    expect(inspectAddonInstall(name,'0.1.99',undefined,'>=99.0.0')).toEqual({supportedVersion:null,problem:expect.stringContaining('supports Core >=99.0.0')});
    expect(inspectAddonInstall(name,'0.1.99',undefined,'nonsense')?.problem).toContain('invalid piclaw.compatibleVersions');
  }
});

test('installer preflight inspects the downloaded package declaration before activation', async()=>{
  const {inspectAddonInstall}=await import('../../runtime/durable-engine/src/host-extension-catalog.ts');
  const f=fixture();
  try{
    expect(inspectAddonInstall('@rcarmo/piclaw-addon-observability','0.1.23')).toEqual({supportedVersion:'0.1.23'});
    expect(inspectAddonInstall('@rcarmo/piclaw-addon-goal','0.1.52')).toEqual({supportedVersion:'built-in',problem:expect.stringContaining('retired Goal add-on')});
    const pkg=join(f.cwd,'.pi/extensions/node_modules/@rcarmo/piclaw-addon-observability');
    const file=join(pkg,'index.ts'),bytes=readFileSync(file);
    writeFileSync(file,bytes+'\n// edited');
    expect(inspectAddonInstall('@rcarmo/piclaw-addon-observability','0.1.26',pkg)).toEqual({supportedVersion:'0.1.26'});
    writeFileSync(file,bytes);
    const manifest=join(pkg,'package.json'),manifestBytes=readFileSync(manifest,'utf8');
    writeFileSync(manifest,manifestBytes.replace('"compatibleVersions": ">=2.0.0"','"compatibleVersions": ">=99.0.0"'));
    expect(inspectAddonInstall('@rcarmo/piclaw-addon-observability','0.1.26',pkg)?.problem).toContain('supports Core >=99.0.0');
    writeFileSync(manifest,manifestBytes);
    expect(auditInstalledApplicationAddonSources(f.cwd).profiles.length).toBe(21);
    expect(inspectAddonInstall('@third-party/unmanaged','1.0.0')).toEqual({supportedVersion:null,problem:expect.stringContaining('no native binding')});
    const codex='@rcarmo/piclaw-addon-codex-conversion',codexDir=join(f.cwd,'.pi/extensions/node_modules',codex);
    expect(inspectAddonInstall(codex,'0.2.3',codexDir)).toEqual({supportedVersion:'0.2.3'});
    expect(inspectAddonInstall(codex,'0.2.4')).toEqual({supportedVersion:'0.2.4'});
    expect(inspectAddonInstall(codex,'0.2.4',codexDir)?.problem).toContain('does not match');
    const codexManifest=join(codexDir,'package.json'), codexBytes=readFileSync(codexManifest,'utf8');
    writeFileSync(codexManifest,codexBytes.replace('"version": "0.2.3"','"version": "0.2.4"'));
    expect(inspectAddonInstall(codex,'0.2.4',codexDir)).toEqual({supportedVersion:'0.2.4'});
    expect(auditInstalledApplicationAddonSources(f.cwd).profiles.length).toBe(21);
  }finally{cleanup(f.cwd);}
});

test('actual SDK Harness emits native spans through the add-on adapter without content or execution ownership', async()=>{
 const installed=fixture();
 try{
 const {installApprovedAddonsFixture}=await import('./installed-addons-fixture.ts');
 installApprovedAddonsFixture(installed.cwd, ["observability"]);
 expect(auditInstalledApplicationAddonSources(installed.cwd).profiles.length).toBe(21);
 const {openFixture,context}=await import('./src/fixture.ts');
 const {Harness,MemoryStorage}=await import('../../runtime/durable-engine/qualification/durable.ts');
 const {pathToFileURL}=await import('node:url');
 const helper=pathToFileURL(join(installed.cwd,'.pi/extensions/node_modules/@rcarmo/piclaw-addon-observability/native-telemetry.ts')).href;
 const {createOtelTelemetryContext}=await import(helper);
 const api=await import(import.meta.resolve('@opentelemetry/api',helper));
 const sdk=await import(import.meta.resolve('@opentelemetry/sdk-trace-base',helper));
 const exporter=new sdk.InMemorySpanExporter(),provider=new sdk.BasicTracerProvider({spanProcessors:[new sdk.SimpleSpanProcessor(exporter)]});
 const telemetry=createOtelTelemetryContext(()=>provider.getTracer('native-integration'),()=>api.metrics.getMeter('native-integration'));
 const f=await openFixture({acquired:true});await f.close();
 const harness=await Harness.open(new MemoryStorage(),{models:f.models,registry:f.registry,telemetry,settings:{retry:{enabled:false},compaction:{enabled:false}}},context);
 try{
  const root=await harness.root(context,{agent:{model:{provider:'qualification',modelId:'synthetic'},extensions:[],tools:[]}});
  const result=await root.submit({type:'input',requestId:'observability-adapter',content:'PRIVATE PROMPT MUST NOT BE EXPORTED'},context);
  expect((await result.wait(context)).status).toBe('done');expect(f.host.modelCalls).toBe(1);
 }finally{await harness.close(context);}
 await provider.forceFlush();
 const spans=exporter.getFinishedSpans();expect(spans.some((s:any)=>s.name==='pi.durable.submit')).toBe(true);expect(spans.some((s:any)=>s.name==='pi.durable.phase')).toBe(true);
 expect(JSON.stringify(spans.map((s:any)=>({name:s.name,attributes:s.attributes,events:s.events,status:s.status})))).not.toContain('PRIVATE PROMPT');
 const runtime=readFileSync(new URL('../../runtime/durable-engine/src/default-application-runtime.ts',import.meta.url),'utf8');
 expect(runtime).toContain('telemetry: observability?.addon.createNativeTelemetryContext()');
 expect(runtime).toContain('observability?.addon.shutdownObservabilityRuntime()');
 await provider.shutdown();
 }finally{cleanup(installed.cwd);}
});

test('tool summary shadows are part of the observed source snapshot',()=>{
 const f=fixture();
 try{
  const pkg=join(f.cwd,'.pi/extensions/node_modules/@rcarmo/piclaw-addon-code-review');
  const fingerprint=()=>auditInstalledApplicationAddonSources(f.cwd).profiles.find(p=>p.kind==='code_review')!.sourceSha256;
  const before=fingerprint();
  for(const file of ['summary.js','compat/tool-call-summary.js','compat/package.json']){
   const path=join(pkg,file);writeFileSync(path,file.endsWith('.json')?'{}':'export {}');
   expect(fingerprint()).not.toBe(before);
   rmSync(path);
  }
  expect(fingerprint()).toBe(before);
  expect(auditInstalledApplicationAddonSources(f.cwd).profiles.length).toBe(21);
 }finally{cleanup(f.cwd);}
});
