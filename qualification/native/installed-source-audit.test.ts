import{test,expect}from'bun:test';import{mkdtempSync,mkdirSync,cpSync,rmSync,writeFileSync,readFileSync,symlinkSync}from'node:fs';import{dirname,join,resolve}from'node:path';import{applicationAddonDiscovery,applicationAddonSourceProfiles,auditInstalledApplicationAddonSources,loadApplicationExtensionCatalog}from'../../runtime/durable-engine/src/host-extension-catalog';import{SettingsManager}from'../../node_modules/@earendil-works/pi-coding-agent';
const source=process.env.DURABLE_ADDONS_ROOT, autoresearch=process.env.DURABLE_AUTORESEARCH_ROOT;
if(!source||!autoresearch)throw Error('Pinned public add-on sources required');
function fixture(only?: string){
  const cwd=mkdtempSync(join(import.meta.dir,'.qualification-audit-'));
  const expected=auditInstalledApplicationAddonSources(cwd).expectedProfiles;
  // This gate proves every pinned backend byte; browser/vendor assets are not execution proof.
  for(const profile of Object.values(applicationAddonSourceProfiles)){
    const dir=profile.name.replace('@rcarmo/piclaw-addon-','');
    if (only && dir !== only) continue;
    for(const file of new Set(['package.json',...Object.keys(profile.files)])){
      const target=join(cwd,'.pi/extensions/node_modules',profile.name,file);
      mkdirSync(dirname(target),{recursive:true});cpSync(resolve(dir==='autoresearch'?autoresearch!:source!,'addons',dir,file),target);
    }
  }
  mkdirSync(join(cwd,'agent'));return{cwd,expected};
}
function cleanup(cwd:string){rmSync(cwd,{recursive:true,force:true});}
test('shared pre-evaluation audit accepts canonical backend source for all 21 packages including resource-only packages',()=>{const f=fixture();try{const result=auditInstalledApplicationAddonSources(f.cwd);expect(result.profiles.length).toBe(21);expect(result.profiles.some(p=>p.name==="@rcarmo/piclaw-addon-delegate")).toBe(false);expect(result.profiles.map(p=>p.name).sort()).toEqual(f.expected.map(p=>p.name).sort());expect(result.profiles.filter(p=>p.entry.endsWith('/package.json')).length).toBe(2);}finally{cleanup(f.cwd);}});
test('legacy EML alias alone remains supported but alias plus canonical is rejected',()=>{const f=fixture();try{const root=join(f.cwd,'.pi/extensions/node_modules'),canonical=join(root,'@rcarmo/piclaw-addon-eml-viewer'),alias=join(root,'piclaw-addon-eml-viewer');cpSync(canonical,alias,{recursive:true});expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow('Unqualified installed add-on package before evaluation');rmSync(canonical,{recursive:true});expect(auditInstalledApplicationAddonSources(f.cwd).profiles.length).toBe(21);}finally{cleanup(f.cwd);}});
test('extra alias for each of the 21 packages fails the same gate',()=>{const f=fixture();try{for(const p of f.expected){const alias=join(f.cwd,'.pi/extensions/node_modules/unqualified-alias');mkdirSync(alias);writeFileSync(join(alias,'package.json'),JSON.stringify({name:p.name,version:p.version}));expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow('Unqualified installed add-on package before evaluation');rmSync(alias,{recursive:true});}}finally{cleanup(f.cwd);}});
test('shadows, source mutations, wrong manifests and escaped roots remain rejected',()=>{const f=fixture();try{const pkg=join(f.cwd,'.pi/extensions/node_modules/@rcarmo/piclaw-addon-observability'),file=join(pkg,'index.ts'),original=readFileSync(file);writeFileSync(join(pkg,'compat/config.js'),'throw Error("must not evaluate")');expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow();rmSync(join(pkg,'compat/config.js'));writeFileSync(file,'throw Error("must not evaluate")');expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow();writeFileSync(file,original);const manifest=join(pkg,'package.json'),bytes=readFileSync(manifest);const j=JSON.parse(bytes.toString());j.version='999.0.0';writeFileSync(manifest,JSON.stringify(j));expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow();writeFileSync(manifest,bytes);const moved=pkg+'-saved';cpSync(pkg,moved,{recursive:true});rmSync(pkg,{recursive:true});symlinkSync(moved,pkg);expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow();}finally{cleanup(f.cwd);}});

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

test('installer preflight admits only the qualified infrastructure successors', async()=>{
  const {inspectAddonInstall}=await import('../../runtime/durable-engine/src/host-extension-catalog.ts');
  for(const [name,current,successor,next,label] of [
    ['@rcarmo/piclaw-addon-proxmox','0.1.14','0.1.15','0.1.16','proxmox'],
    ['@rcarmo/piclaw-addon-portainer','0.1.13','0.1.14','0.1.15','portainer'],
  ] as const){
    expect(inspectAddonInstall(name,successor)).toEqual({supportedVersion:successor});
    expect(inspectAddonInstall(name,next)).toEqual({
      supportedVersion:current,
      problem:expect.stringContaining(`requires ${label} ${current}, ${successor}`),
    });
  }
});

test('installer preflight shares exact native package proof before activation', async()=>{
  const {inspectAddonInstall}=await import('../../runtime/durable-engine/src/host-extension-catalog.ts');
  const f=fixture();
  try{
    const obs=inspectAddonInstall('@rcarmo/piclaw-addon-observability','0.1.23');
    expect(obs?.supportedVersion).toBe('0.1.26');
    expect(obs?.problem).toContain('This Core release requires Observability 0.1.26');
    expect(inspectAddonInstall('@rcarmo/piclaw-addon-goal','0.1.52')).toEqual({supportedVersion:'built-in',problem:expect.stringContaining('retired Goal add-on')});
    const pkg=join(f.cwd,'.pi/extensions/node_modules/@rcarmo/piclaw-addon-observability');
    const file=join(pkg,'index.ts'),bytes=readFileSync(file);
    writeFileSync(file,'throw Error("UNAPPROVED_MUST_NOT_EXECUTE")');
    expect(inspectAddonInstall('@rcarmo/piclaw-addon-observability','0.1.26',pkg)?.problem).toContain('does not match');
    expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow();
    writeFileSync(file,bytes);
    writeFileSync(join(pkg,'compat/config.js'),'throw Error("SHADOW_MUST_NOT_EXECUTE")');
    expect(inspectAddonInstall('@rcarmo/piclaw-addon-observability','0.1.26',pkg)?.problem).toContain('does not match');
    rmSync(join(pkg,'compat/config.js'));
    expect(auditInstalledApplicationAddonSources(f.cwd).profiles.length).toBe(21);
    expect(inspectAddonInstall('@third-party/unmanaged','1.0.0')).toEqual({supportedVersion:null,problem:expect.stringContaining('not approved')});
    const codex='@rcarmo/piclaw-addon-codex-conversion',codexDir=join(f.cwd,'.pi/extensions/node_modules',codex);
    expect(inspectAddonInstall(codex,'0.2.3',codexDir)).toEqual({supportedVersion:'0.2.3'});
    expect(inspectAddonInstall(codex,'0.2.4')).toEqual({supportedVersion:'0.2.4'});
    expect(inspectAddonInstall(codex,'0.2.4',codexDir)?.problem).toContain('does not match');
    const codexManifest=join(codexDir,'package.json'), codexBytes=readFileSync(codexManifest,'utf8');
    writeFileSync(codexManifest,codexBytes.replace('"version": "0.2.3"','"version": "0.2.4"'));
    expect(inspectAddonInstall(codex,'0.2.4',codexDir)?.problem).toContain('does not match');
    expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow('Unqualified installed add-on');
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

test('tool summary modules and helper scope cannot be shadowed before add-on evaluation',()=>{
 const f=fixture();
 try{
  const pkg=join(f.cwd,'.pi/extensions/node_modules/@rcarmo/piclaw-addon-code-review');
  for(const file of ['summary.js','compat/tool-call-summary.js','compat/package.json']){
   const path=join(pkg,file);writeFileSync(path,file.endsWith('.json')?'{}':'throw Error("UNAPPROVED_SUMMARY_MUST_NOT_EXECUTE")');
   expect(()=>auditInstalledApplicationAddonSources(f.cwd)).toThrow('Unqualified installed add-on package before evaluation');
   rmSync(path);
  }
  expect(auditInstalledApplicationAddonSources(f.cwd).profiles.length).toBe(21);
 }finally{cleanup(f.cwd);}
});
