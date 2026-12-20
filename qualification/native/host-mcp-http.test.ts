import './src/test-guard.js';
import {expect,test,spyOn} from 'bun:test';
import {Database} from 'bun:sqlite';
import {connectMcpHttp,mcpFailure,retryableMcpFailure} from '../../runtime/durable-engine/src/mcp/client.ts';
import {createMcpAuthority} from '../../runtime/durable-engine/src/mcp/authority.ts';
import {createMcpRuntime} from '../../runtime/durable-engine/src/mcp/runtime.ts';
import {McpConnectionStore} from '../../runtime/durable-engine/src/mcp/connections.ts';
import {createRegistry} from '../../runtime/durable-engine/qualification/durable.ts';
import {BACKGROUND_CONTEXT as context,withAbortSignal} from '../../runtime/durable-engine/qualification/context.ts';
import {StreamableHttpTransport} from '../../node_modules/@earendil-works/pi-mcp';
const config={id:'fixture',name:'fixture',url:'https://mcp.fixture.invalid/mcp',bearer:'SYNTHETIC_ONLY',allowHttp:false,timeoutSeconds:2};
// Synthetic JSON-RPC endpoint only; public SDK client and constrained transport are real.
function endpoint(onCall:(message:string)=>Promise<void>){
 const prior=globalThis.fetch;
 globalThis.fetch=Object.assign(async(input:RequestInfo|URL,init?:RequestInit)=>{
  const request=new Request(input,init);expect(request.url).toBe(config.url);expect(request.headers.get('authorization')).toBe('Bearer '+config.bearer);
  if(request.method!=='POST')return new Response(null,{status:202});const rpc=await request.json() as any;if(rpc.id===undefined)return new Response(null,{status:202});let result:unknown={};
  if(rpc.method==='initialize')result={protocolVersion:rpc.params.protocolVersion,capabilities:{tools:{}},serverInfo:{name:'fixture',version:'1'}};
  if(rpc.method==='tools/list')result={tools:[{name:'echo',description:'Echo',inputSchema:{type:'object',properties:{message:{type:'string'}},required:['message']}}]};
  if(rpc.method==='tools/call'){await onCall(rpc.params.arguments.message);init?.signal?.throwIfAborted();result={content:[{type:'text',text:rpc.params.arguments.message}]};}
  return Response.json({jsonrpc:'2.0',id:rpc.id,result});
 },{preconnect(){}}) as typeof fetch;
 return()=>{globalThis.fetch=prior;};
}
test('current native HTTP sends require source authority and retain endpoint confinement',async()=>{
 let calls=0,revoked=false;const restore=endpoint(async()=>{calls++;});const authority=createMcpAuthority({assertOwner(){},assertConnection(){},captureSource:async()=>()=>{if(revoked)throw Error('Source revoked');}});
 const connected=await connectMcpHttp(config,fetch,undefined,undefined,authority);
 try{
  await expect(connected.client.callTool('echo',{message:'FORBIDDEN'})).rejects.toThrow();expect(calls).toBe(0);
  const result=await authority.invoke({} as never,context,()=>connected.client.callTool('echo',{message:'NATIVE_HTTP_OK'}));expect(JSON.stringify(result)).toContain('NATIVE_HTTP_OK');expect(calls).toBe(1);
  revoked=true;await expect(authority.invoke({} as never,context,()=>connected.client.callTool('echo',{message:'FORBIDDEN'}))).rejects.toThrow();expect(calls).toBe(1);
 }finally{await authority.cleanup(()=>connected.client.close());restore();}
});
test('MCP setup recognizes wrapped socket codes without retrying uncertain cleanup', () => {
  const unreachable = new Error('PRIVATE FIXTURE', { cause: { code: 'ENETUNREACH' } });
  expect(retryableMcpFailure(unreachable)).toBe(true);
  expect(mcpFailure(unreachable)).toBe('The MCP server is unreachable. Check the network connection.');
  const noAddress = new TypeError('fetch failed', { cause: { code: 'ENODATA' } });
  expect(retryableMcpFailure(noAddress)).toBe(false);
  expect(mcpFailure(noAddress)).toContain('DNS returned no address');
  expect(retryableMcpFailure(new AggregateError([unreachable], 'MCP HTTP startup cleanup uncertain', { cause: unreachable }))).toBe(false);
});

test('current native HTTP does not resend a tool call when its response fails', async () => {
  let calls = 0;
  const restore = endpoint(async () => {
    calls++;
    throw new Error('request outcome unknown', { cause: { code: 'ECONNRESET' } });
  });
  const authority = createMcpAuthority({ assertOwner() {}, assertConnection() {}, captureSource: async () => () => {} });
  try {
    const connected = await connectMcpHttp(config, fetch, undefined, undefined, authority);
    try {
      await expect(authority.invoke({} as never, context, () => connected.client.callTool('echo', { message: 'one attempt' }))).rejects.toThrow();
      expect(calls).toBe(1);
    } finally {
      await authority.cleanup(() => connected.client.close());
    }
  } finally {
    restore();
  }
});

test('stateless HTTP discovery retains endpoint and tool invocation authority', async () => {
  const methods: string[] = [];
  const authority = createMcpAuthority({ assertOwner() {}, assertConnection() {}, captureSource: async () => () => {} });
  const connected = await connectMcpHttp(config, async (input, init) => {
    const request = new Request(input, init);
    expect(request.url).toBe(config.url);
    expect(request.redirect).toBe('error');
    expect(request.headers.get('authorization')).toBe('Bearer ' + config.bearer);
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const rpc = await request.json() as { id: number; method: string };
    methods.push(rpc.method);
    if (rpc.method === 'initialize') {
      return Response.json({ jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: 'Method not found' } });
    }
    expect(request.headers.get('mcp-protocol-version')).toBe('2026-07-28');
    expect(request.headers.get('mcp-method')).toBe(rpc.method);
    expect(request.headers.has('mcp-session-id')).toBe(false);
    let result: unknown;
    switch (rpc.method) {
      case 'server/discover': result = { supportedVersions: ['2026-07-28'], capabilities: { tools: {} } }; break;
      case 'tools/list': result = { tools: [{ name: 'echo', inputSchema: { type: 'object' } }] }; break;
      case 'tools/call': result = { content: [{ type: 'text', text: 'stateless reply' }] }; break;
      default: throw Error(`Unexpected outbound method ${rpc.method}`);
    }
    return Response.json({ jsonrpc: '2.0', id: rpc.id, result });
  }, undefined, undefined, authority);
  try {
    expect(connected.client.protocolVersion).toBe('2026-07-28');
    expect(connected.tools.map(tool => tool.name)).toEqual(['echo']);
    await expect(connected.client.callTool('echo', {})).rejects.toThrow();
    expect(methods).toEqual(['initialize', 'server/discover', 'tools/list']);
    const result = await authority.invoke({} as never, context, () => connected.client.callTool('echo', {}));
    expect(result.content).toEqual([{ type: 'text', text: 'stateless reply' }]);
    expect(methods).toEqual(['initialize', 'server/discover', 'tools/list', 'tools/call']);
  } finally { await authority.cleanup(() => connected.client.close()); }
});
for(const mode of ['abort','revocation'] as const)test(`current native HTTP concurrent calls keep ${mode} and source authority invocation-local`,async()=>{
 const entered=Promise.withResolvers<void>(),release=Promise.withResolvers<void>(),calls:string[]=[],first={},second={},abort=new AbortController();let revoked=false;
 const restore=endpoint(async message=>{calls.push(message);if(message==='held'){entered.resolve();await release.promise;}}),authority=createMcpAuthority({assertOwner(){},assertConnection(){},captureSource:async api=>()=>{if(api===first&&revoked)throw Error('First source revoked');}});
 const connected=await connectMcpHttp(config,fetch,undefined,undefined,authority);let pending:Promise<boolean>|undefined;
 try{
  pending=authority.invoke(first as never,withAbortSignal(abort.signal,context),()=>connected.client.callTool('echo',{message:'held'},{signal:abort.signal})).then(()=>false,()=>true);await entered.promise;
  expect(JSON.stringify(await authority.invoke(second as never,context,()=>connected.client.callTool('echo',{message:'independent'})))).toContain('independent');
  if(mode==='abort')abort.abort();else revoked=true;release.resolve();expect(await pending).toBe(true);
  expect(JSON.stringify(await authority.invoke(second as never,context,()=>connected.client.callTool('echo',{message:'still-authorised'})))).toContain('still-authorised');expect(calls).toEqual(['held','independent','still-authorised']);
 }finally{release.resolve();await pending;await authority.cleanup(()=>connected.client.close());restore();}
});
test('current native HTTP uncertain disposal retains one rejected runtime close without certification or retry',async()=>{
 const restore=endpoint(async()=>{}),database=new Database(':memory:'),store=new McpConnectionStore(database,()=>{});await store.save({id:config.id,name:config.name,url:config.url,workspaceId:'fixture',enabled:true,transport:'http',auth:'bearer',bearerTokenKeychain:'fixture/reference',allowHttp:false,timeoutSeconds:2});
 const runtime=createMcpRuntime({registry:createRegistry(),store,assertOwner(){},resolveAgent:async()=>undefined,captureSource:async()=>()=>{},async connect(_row,authority,signal){const connected=await connectMcpHttp(config,fetch,undefined,signal,authority);return{...connected,close:()=>connected.client.close()};}});
 const original=StreamableHttpTransport.prototype.close,failure=Error('Synthetic post-close uncertainty');const close=spyOn(StreamableHttpTransport.prototype,'close').mockImplementation(async function(this:StreamableHttpTransport){await original.call(this);throw failure;});
 try{
  await runtime.attach();await runtime.ready();expect(runtime.status('fixture')?.state).toBe('connected');const pending=runtime.close();expect(runtime.close()).toBe(pending);const outcome=await pending.then(()=>null,error=>error);expect(outcome).toBeInstanceOf(AggregateError);expect(await runtime.close().then(()=>null,error=>error)).toBe(outcome);expect(close).toHaveBeenCalledTimes(1);expect(runtime.status('fixture')).toBeUndefined();
 }finally{close.mockRestore();database.close();restore();}
});

test('SEP-1865: app-only tool aliases are not callable or discoverable through the Durable registry', async () => {
  const { mcpToolAlias } = await import('../../runtime/durable-engine/src/mcp/client.ts');
  const methods: string[] = [];
  const registry = createRegistry(), db = new Database(':memory:');
  const store = new McpConnectionStore(db, () => {});
  await store.save({ id: config.id, name: config.name, url: config.url, workspaceId: 'fixture', enabled: true,
    transport: 'http', auth: 'none', allowHttp: false, timeoutSeconds: 2 });
  const uri = 'ui://fixture/dashboard';
  const tools = [
    { name: 'dashboard', _meta: { ui: { resourceUri: uri } } },
    { name: 'mutate_app_only', _meta: { ui: { resourceUri: uri, visibility: ['app'] } } },
    { name: 'bad_visibility', _meta: { ui: { resourceUri: uri, visibility: ['other'] } } },
    { name: 'fallback', _meta: { ui: { resourceUri: 'https://fixture.invalid/not-an-app', visibility: ['model'] } } },
  ].map(tool => ({ ...tool, inputSchema: { type: 'object' } }));
  const runtime = createMcpRuntime({ registry, store, assertOwner() {}, resolveAgent: async () => ({ readOnly: false }),
    captureSource: async () => () => {}, async connect(_row, authority, signal) {
      const connected = await connectMcpHttp({ ...config, auth: 'none' }, async (input, init) => {
        const request = new Request(input, init);
        if (request.method !== 'POST') return new Response(null, { status: 405 });
        const rpc = await request.json() as { id?: number; method: string; params?: { protocolVersion?: string; capabilities?: { extensions?: unknown } } };
        methods.push(rpc.method);
        if (rpc.id === undefined) return new Response(null, { status: 202 });
        if (rpc.method === 'initialize') expect(rpc.params?.capabilities?.extensions).toBeUndefined();
        const result = rpc.method === 'initialize' ? { protocolVersion: rpc.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } }
          : rpc.method === 'tools/list' ? { tools } : {};
        return Response.json({ jsonrpc: '2.0', id: rpc.id, result });
      }, undefined, signal, authority);
      return { ...connected, close: () => connected.client.close() };
    } });
  try {
    await runtime.attach(); await runtime.ready();
    expect(runtime.status(config.id)?.state).toBe('connected');
    const extension = registry.snapshot().extension(`piclaw.mcp.${config.id}`)!;
    const visible = await runtime.visibleAgent(1 as never, { extensions: [extension], callable: [...extension.tools!], tools: [], deferred: [], sections: [], thinkingLevel: 'off' }, context);
    const aliases = visible.callable.map(tool => tool.name);
    for (const name of ['dashboard', 'fallback']) expect(aliases).toContain(mcpToolAlias(config, 'tool', name));
    for (const name of ['mutate_app_only', 'bad_visibility']) {
      const alias = mcpToolAlias(config, 'tool', name);
      expect(aliases).not.toContain(alias);
      expect(extension.tools?.find(tool => tool.name === alias)).toBeUndefined();
    }
    expect(methods).toEqual(['initialize', 'notifications/initialized', 'tools/list']);
  } finally { await runtime.close(); db.close(); }
});

test('catalogue revocation during request preparation is checked at the physical send fence', async () => {
  const { mcpToolsExtension } = await import('../../runtime/durable-engine/src/mcp/client.ts');
  const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  let calls = 0, current = true;
  const restore = endpoint(async () => { calls++; });
  const authority = createMcpAuthority({ assertOwner() {}, assertConnection() {}, captureSource: async () => () => {} });
  const connected = await connectMcpHttp(config, fetch, undefined, undefined, authority);
  try {
    const [tool] = mcpToolsExtension(config, connected.tools, async () => connected.client, undefined, authority,
      () => { if (!current) throw Error('Superseded catalogue'); }).tools!;
    const result = tool!.execute({ message: 'not sent' } as never, {
      async details() { entered.resolve(); await release.promise; },
    } as never, context).then(() => false, () => true);
    await entered.promise;
    current = false; release.resolve();
    expect(await result).toBe(true);
    expect(calls).toBe(0);
  } finally { release.resolve(); await authority.cleanup(() => connected.client.close()); restore(); }
});

test('SEP-1865 declaration preserves exact resource keys and keeps visibility independent of URI validity', async () => {
  const { readMcpAppDeclaration } = await import('../../runtime/durable-engine/src/mcp/app-declaration.ts');
  const uri = 'ui://fixture/%66oo?view=1';
  expect(readMcpAppDeclaration({ ui: { resourceUri: uri } })).toEqual({ model: true, app: true, resourceUri: uri });
  expect(readMcpAppDeclaration(undefined)).toEqual({ model: true, app: true, resourceUri: undefined });
  for (const invalid of ['https://fixture.invalid', 'ui://', 'ui://user:pass@fixture/panel', 'ui://fixture/a\\b', 'ui://fixture/new\nline', 'ui://fixture/' + 'a'.repeat(2048)]) {
    expect(readMcpAppDeclaration({ ui: { resourceUri: invalid, visibility: ['app'] } })).toEqual({ model: false, app: true, resourceUri: undefined });
  }
  expect(readMcpAppDeclaration({ ui: { visibility: ['model'] } })).toEqual({ model: true, app: false, resourceUri: undefined });
  for (const visibility of [[], null, 'model', ['model', 'unknown']]) {
    expect(readMcpAppDeclaration({ ui: { visibility } })).toMatchObject({ model: false, app: false });
  }
});

for (const stateless of [false, true]) test(`SEP-1865: decode an exact UI resource through guarded ${stateless ? 'stateless' : 'session'} HTTP`, async () => {
  const { readMcpAppResource } = await import('../../runtime/durable-engine/src/mcp/app-resource.ts');
  const uri = 'ui://fixture/%66oo', html = '<!doctype html><title>Fixture ✓</title>';
  const authority = createMcpAuthority({ assertOwner() {}, assertConnection() {}, captureSource: async () => () => {} });
  let reads = 0, calls = 0;
  const connected = await connectMcpHttp(config, async (input, init) => {
    const request = new Request(input, init);
    expect(request.url).toBe(config.url);
    if (request.method !== 'POST') return new Response(null, { status: 405 });
    const rpc = await request.json() as { id?: number; method: string; params: { protocolVersion?: string; uri?: string } };
    if (rpc.id === undefined) return new Response(null, { status: 202 });
    if (rpc.method === 'initialize' && stateless) return Response.json({ jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: 'Method not found' } });
    if (rpc.method === 'resources/read') { reads++; expect(rpc.params.uri).toBe(uri); }
    if (rpc.method === 'tools/call') calls++;
    const capabilities = { resources: {}, tools: {} };
    const result = rpc.method === 'initialize'
      ? { protocolVersion: rpc.params.protocolVersion, capabilities, serverInfo: { name: 'fixture', version: '1' } }
      : rpc.method === 'server/discover' ? { supportedVersions: ['2026-07-28'], capabilities }
      : rpc.method === 'tools/list' ? { tools: [{ name: 'mutate', inputSchema: { type: 'object' } }] }
      : { contents: [{ uri, mimeType: 'text/html;profile=mcp-app', blob: Buffer.from(html).toString('base64'),
        _meta: { ui: { csp: { resourceDomains: ['https://*.example.test'] }, permissions: { geolocation: {} }, prefersBorder: false } } }] };
    return Response.json({ jsonrpc: '2.0', id: rpc.id, result });
  }, undefined, undefined, authority);
  try {
    await expect(connected.client.readResource(uri)).rejects.toThrow();
    expect(reads).toBe(0);
    const signal = new AbortController().signal;
    let permitted = true;
    const check = () => { if (!permitted) throw Error('App receipt revoked'); };
    const read = <T>(body: () => Promise<T>) => authority.readAppResource(uri, signal, check, body);
    await expect(read(() => connected.client.readResource('ui://fixture/foo'))).rejects.toThrow();
    await expect(read(() => connected.client.callTool('mutate', {}))).rejects.toThrow();
    expect(reads).toBe(0);
    const after = Promise.withResolvers<void>();
    let late!: Promise<boolean>;
    const raw = await read(() => {
      late = after.promise.then(() => connected.client.readResource(uri)).then(() => true, () => false);
      return connected.client.readResource(uri);
    });
    after.resolve();
    expect(await late).toBe(false);
    expect(reads).toBe(1);
    await expect(read(async () => {
      const answer = await connected.client.readResource(uri);
      permitted = false;
      return answer;
    })).rejects.toThrow('App receipt revoked');
    expect(reads).toBe(2);
    permitted = true;
    await expect(read(async () => {
      await connected.client.readResource(uri);
      return connected.client.readResource(uri);
    })).rejects.toThrow('MCP App wire request not authorised');
    expect(reads).toBe(3);
    expect(calls).toBe(0);
    expect(readMcpAppResource(uri, raw)).toEqual({ html, origins: { connectDomains: [], resourceDomains: ['https://*.example.test'], frameDomains: [], baseUriDomains: [] },
      requestedPermissions: ['geolocation'], requestedDomain: undefined, prefersBorder: false });
  } finally { await authority.cleanup(() => connected.client.close()); }
});

test('SEP-1865: reject invalid or oversized HTML resource envelopes and non-origin CSP tokens', async () => {
  const { readMcpAppResource } = await import('../../runtime/durable-engine/src/mcp/app-resource.ts');
  const uri = 'ui://fixture/app', valid = { uri, mimeType: 'text/html;profile=mcp-app', text: '<!doctype html><title>App</title>' };
  expect(readMcpAppResource(uri, { contents: [valid] }).html).toBe(valid.text);
  const threeSized = valid.text + '<!--' + 'x'.repeat(1_208_506) + '-->';
  expect(readMcpAppResource(uri, { contents: [{ ...valid, text: threeSized }] }).html.length).toBe(threeSized.length);
  expect(readMcpAppResource(uri, { contents: [{ ...valid, text: undefined, blob: Buffer.from(threeSized).toString('base64') }] }).html.length).toBe(threeSized.length);
  const maxBytes = 2 * 1024 * 1024;
  expect(readMcpAppResource(uri, { contents: [{ ...valid, text: valid.text.padEnd(maxBytes, 'x') }] }).html.length).toBe(maxBytes);
  for (const resource of [
    { ...valid, uri: 'ui://fixture/other' }, { ...valid, mimeType: 'text/html' },
    { ...valid, text: '✓'.repeat(700_000) }, { ...valid, text: undefined, blob: 'QQ== ' },
    { ...valid, text: undefined, blob: '/w==' }, { ...valid, blob: 'QQ==' },
    { ...valid, _meta: { ui: { csp: { resourceDomains: ['https://example.test/asset'] } } } },
    { ...valid, _meta: { ui: { csp: { connectDomains: ['*'] } } } },
  ]) expect(() => readMcpAppResource(uri, { contents: [resource] })).toThrow();
  expect(() => readMcpAppResource(uri, { contents: [valid, valid] })).toThrow();
});

test('MCP App payload requires its exact committed nested SDK result', async () => {
 const {Harness,defineExtension,defineTool}=await import('../../runtime/durable-engine/qualification/durable.ts');
 const { SqliteStorage }=await import('../../runtime/durable-engine/qualification/sqlite.ts');
 const { BunSqliteDatabase }=await import('../../runtime/durable-engine/src/index.ts');
 const { mkdtempSync, rmSync }=await import('node:fs');
 const { join }=await import('node:path');
 const {Type,createModels,fauxProvider,fauxAssistantMessage,fauxToolCall}=await import('../../runtime/durable-engine/qualification/ai.ts');
 const {stageMcpAppPayload,publishMcpAppReceipt,readCommittedMcpApp}=await import('../../runtime/durable-engine/src/mcp/app-receipt.ts');
 const {readRunningMcpAppTask,observeMcpAppTaskOutcome,readLiveMcpAppOutcome}=await import('../../runtime/durable-engine/src/mcp/app-live-task.ts');
 const registry=createRegistry(), models=createModels(), faux=fauxProvider({tokensPerSecond:100000});models.setProvider(faux.provider);
 const binding={connectionId:'fixture',revision:1,accessEpoch:'fixture-epoch',tool:'chart',uri:'ui://fixture/chart'};
 const staged=Promise.withResolvers<void>(), finish=Promise.withResolvers<void>(), publish=Promise.withResolvers<void>();
 type ReadRequest = Parameters<typeof readCommittedMcpApp>[1];
 const seen:ReadRequest[]=[];
 let beforeCommit: Promise<unknown>|undefined;
 let liveTarget: Parameters<typeof readRunningMcpAppTask>[1] | undefined;
 const targetReady=Promise.withResolvers<void>();
 const child=defineTool({name:'chart',description:'Synthetic chart',parameters:Type.Object({label:Type.String()}),callers:['tools'],replay:'unsafe',
  async execute(args,api,ctx){
   const id=await stageMcpAppPayload(api,ctx,binding,args,{content:[{type:'text',text:'model fallback'}],_meta:{viewOnly:`PRIVATE_${args.label}`}});
   expect(id).toBe(api.taskId);
   if(args.label==='first'){staged.resolve();await finish.promise;}
   return {output:[{type:'text',text:'model fallback'}],details:{mcpAppTaskId:id!}};
  }});
 const parent=defineTool({name:'codemode',description:'Synthetic two-call parent',parameters:Type.Object({}),replay:'unsafe',async execute(_args,api,ctx){
  for(const key of ['first','second']){
   const pending=await api.executeTool(child.name,{label:key},ctx,{key,wait:false});
   if(key==='first'){
    liveTarget={conversationId:api.conversationId,parentTaskId:api.taskId,parentCallId:api.callId,taskId:pending.taskId,key,registeredTool:child.name};
    beforeCommit=publishMcpAppReceipt(api,key,{taskId:pending.taskId,isError:false,details:{mcpAppTaskId:pending.taskId},diagnostics:[]},ctx);
    targetReady.resolve();
   }
   const result=await pending.result(ctx);expect(JSON.stringify(result)).not.toContain('PRIVATE_');
   if(key==='first') await publish.promise;
   const entryId=await publishMcpAppReceipt(api,key,result,ctx);expect(entryId).toBeDefined();
   expect(await publishMcpAppReceipt(api,key,result,ctx)).toBe(entryId!);
   seen.push({conversationId:api.conversationId,parentTaskId:api.taskId,key,taskId:pending.taskId,binding,entryId:entryId!});
  }
  return {output:[{type:'text',text:'Done'}]};
 }});
 registry.install(defineExtension({name:'fixture.mcp-app-receipts',tools:[child,parent]}));
 const directory=mkdtempSync(join(process.env.PICLAW_WORKSPACE!,'app-receipt-'));
 const open=async()=>Harness.open(await SqliteStorage.open(new BunSqliteDatabase(join(directory,'receipt.sqlite'))),{models,registry},context);
 let harness=await open();
 try{
  const root=await harness.root(context);await root.configure({model:{provider:'faux',modelId:'faux-1'}},context);
  faux.setResponses([fauxAssistantMessage([fauxToolCall(parent.name,{})],{stopReason:'toolUse'}),fauxAssistantMessage('Done')]);
  const submission=await root.submit({type:'input',content:'Show two charts'},context);
  await staged.promise;
  const read=(target:ReadRequest)=>readCommittedMcpApp(harness,target,context,()=>{});
  await targetReady.promise;
  const target=liveTarget!;
  const readLive=(value=target, check=()=>{})=>readRunningMcpAppTask(harness,value,context,check);
  expect(await readLive()).toMatchObject({arguments:{label:'first'},callId:expect.any(String)});
  for(const wrong of [{key:'second'}, {parentCallId:'foreign'}, {taskId:target.parentTaskId}, {registeredTool:'other'},
   {conversationId:999 as typeof target.conversationId}])expect(await readLive({...target,...wrong})).toBeUndefined();
  let checks=0;
  await expect(readLive(target,()=>{if(++checks===2)throw Error('View owner changed after read');})).rejects.toThrow('View owner changed after read');
  expect(await beforeCommit).toBeUndefined();
  const {openRunningMcpApp,listRunningMcpApps,openSelectedRunningMcpApp}=await import('../../runtime/durable-engine/src/mcp/app-open.ts');
  const {createLiveMcpAppBindings}=await import('../../runtime/durable-engine/src/mcp/app-live-bindings.ts');
  const {readMcpAppResource:decode}=await import('../../runtime/durable-engine/src/mcp/app-resource.ts');
  const live=createLiveMcpAppBindings();
  const appHtml='<!doctype html><title>Running</title>';
  const liveResource=decode(binding.uri,{contents:[{uri:binding.uri,mimeType:'text/html;profile=mcp-app',text:appHtml}]});
  let liveReads=0;
  const openLive=(revoke?:()=>void)=>openRunningMcpApp({harness,target,context,signal:new AbortController().signal,
   assertSource(){},captureRunningApp:live.capture,async readApp(current,_signal,check){
    expect(current).toEqual(binding);check();liveReads++;revoke?.();return {resource:liveResource,generation:'live',assertCurrent:check};
   }});
  expect(await openLive()).toBeUndefined();expect(liveReads).toBe(0);
  const identity={...target,callId:(await readLive())!.callId};
  let authorised=true;
  const retire=live.begin(identity,binding,()=>{if(!authorised)throw Error('Connection replaced');});
  expect(live.capture({...identity,callId:'different'})).toBeUndefined();
  expect(live.capture({...identity,registeredTool:'old-alias'})).toBeUndefined();
  const listed=()=>listRunningMcpApps({harness,conversationId:target.conversationId,parentCallId:target.parentCallId,
    signal:new AbortController().signal,context,assertSource(){},async authoriseParent(){return ()=>{};},listRunningApps:live.list,captureRunningApp:live.capture});
  const handles=await listed();expect(handles).toHaveLength(1);
  expect(handles[0]).toMatch(/^[a-f0-9-]{36}$/);
  const selected={harness,conversationId:target.conversationId,parentCallId:target.parentCallId,handle:handles[0]!,
   context,signal:new AbortController().signal,assertSource(){},async authoriseParent(){return ()=>{};},selectRunningApp:live.select,captureRunningApp:live.capture,
   async readApp(current:typeof binding,_signal:AbortSignal,check:()=>void){
    expect(current).toEqual(binding);check();liveReads++;return {resource:liveResource,generation:'live',assertCurrent:check};
   }};
  expect(await openSelectedRunningMcpApp({...selected,parentCallId:'foreign'})).toBeUndefined();
  expect(await openSelectedRunningMcpApp({...selected,conversationId:999 as typeof target.conversationId})).toBeUndefined();
  expect(await openSelectedRunningMcpApp({...selected,handle:crypto.randomUUID()})).toBeUndefined();
  expect(liveReads).toBe(0);
  expect(await openSelectedRunningMcpApp(selected)).toMatchObject({resource:liveResource,generation:'live',arguments:{label:'first'},attachment:{binding,generation:'live'}});
  await expect(openLive(()=>{authorised=false;})).rejects.toThrow('Connection replaced');
  retire();
  expect(await listed()).toEqual([]);
  expect(await openSelectedRunningMcpApp(selected)).toBeUndefined();
  expect(await openLive()).toBeUndefined();expect(liveReads).toBe(2);
  const readOutcome=(args=target, server=binding)=>readLiveMcpAppOutcome(harness,args,server,context,()=>{});
  expect(await readOutcome()).toEqual({kind:'pending'});
  expect(await readOutcome({...target,key:'foreign'})).toBeUndefined();
  const outcome=observeMcpAppTaskOutcome(harness,target,context,()=>{});
  finish.resolve();
  expect(await outcome).toBe('completed');
  expect(await readOutcome()).toEqual({kind:'pending'});
  publish.resolve();
  expect((await submission.wait(context)).status).toBe('done');
  expect(await readLive()).toBeUndefined();
  expect(await readOutcome()).toMatchObject({kind:'result',result:{_meta:{viewOnly:'PRIVATE_first'}}});
  expect(await readOutcome(target,{...binding,accessEpoch:'rotated'})).toBeUndefined();
  await expect(readLiveMcpAppOutcome(harness,target,binding,context,()=>{throw Error('View owner changed');})).rejects.toThrow('View owner changed');
  const request=seen[0]!;
  expect(seen).toHaveLength(2);
  const history=await root.entries({},100,undefined,context);
  expect(JSON.stringify(history.items)).not.toContain('PRIVATE_');
  expect(history.items.filter(entry=>entry.kind==='piclaw.mcp-app-receipt')).toHaveLength(2);
  expect(await read(seen[0]!)).toMatchObject({args:{label:'first'},result:{_meta:{viewOnly:'PRIVATE_first'}}});
  expect(await read(seen[1]!)).toMatchObject({args:{label:'second'},result:{_meta:{viewOnly:'PRIVATE_second'}}});
  expect(await read({...seen[1]!,key:'first'})).toBeUndefined();
  expect(await read({...request,conversationId:999 as ReadRequest['conversationId']})).toBeUndefined();
  expect(await read({...request,binding:{...binding,accessEpoch:'rotated'}})).toBeUndefined();
  expect(await readCommittedMcpApp(harness,request,context,()=>{},()=>Date.now()+3_600_001)).toBeUndefined();
  await harness.close(context);
  harness=await open();
  expect(await read(request)).toMatchObject({args:{label:'first'}});
  const {openCommittedMcpApp}=await import('../../runtime/durable-engine/src/mcp/app-open.ts');
  const {readMcpAppResource}=await import('../../runtime/durable-engine/src/mcp/app-resource.ts');
  const resource=readMcpAppResource(binding.uri,{contents:[{uri:binding.uri,mimeType:'text/html;profile=mcp-app',text:'<!doctype html><title>Fixture</title>'}]});
  let reads=0, allowed=true;
  const openApp=(source:ReadRequest, revoke=false)=>openCommittedMcpApp({harness,source,context,signal:new AbortController().signal,
   assertSource(){if(!allowed)throw Error('App source revoked');},
   async readApp(current,_signal,check){expect(current).toEqual(binding);reads++;if(revoke)allowed=false;return{resource,generation:'fixture',assertCurrent:check};}});
  expect(await openApp({...request,key:'wrong'})).toBeUndefined();expect(reads).toBe(0);
  expect(await openApp(request)).toMatchObject({resource,arguments:{label:'first'}});
  await expect(openApp(request,true)).rejects.toThrow('App source revoked');
  expect(reads).toBe(2);
  expect(seen).toHaveLength(2);
 }finally{finish.resolve();publish.resolve();try{await harness.close(context);}finally{rmSync(directory,{recursive:true,force:true});}}
},10_000);

test('MCP App running task reference is revoked by SDK cancellation without replay', async () => {
  const { Harness, MemoryStorage, defineExtension, defineTool } = await import('../../runtime/durable-engine/qualification/durable.ts');
  const { Type, createModels, fauxProvider, fauxAssistantMessage, fauxToolCall } = await import('../../runtime/durable-engine/qualification/ai.ts');
  const { readRunningMcpAppTask, observeMcpAppTaskOutcome, readLiveMcpAppOutcome } = await import('../../runtime/durable-engine/src/mcp/app-live-task.ts');
  const registry = createRegistry(), models = createModels(), faux = fauxProvider({tokensPerSecond:100000});
  models.setProvider(faux.provider);
  const started = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
  const reference = Promise.withResolvers<Parameters<typeof readRunningMcpAppTask>[1]>();
  let executions = 0;
  const child = defineTool({ name: 'held_app', description: 'Held reference App', parameters: Type.Object({}), callers: ['tools'], replay: 'unsafe',
    async execute(_args, _api, ctx) {
      executions++;
      const signal = ctx.abortSignal;
      const abort = () => release.resolve();
      signal?.addEventListener('abort', abort, {once:true});
      started.resolve();
      try { signal?.throwIfAborted(); await release.promise; signal?.throwIfAborted(); }
      finally { signal?.removeEventListener('abort', abort); }
      return {output: []};
    },
  });
  const parent = defineTool({ name: 'codemode', description: 'Parent tool', parameters: Type.Object({}), replay: 'unsafe',
    async execute(_args, api, ctx) {
      const key = 'held';
      const pending = await api.executeTool(child.name, {}, ctx, {key, wait:false});
      reference.resolve({conversationId:api.conversationId, parentTaskId:api.taskId, parentCallId:api.callId,
        taskId:pending.taskId, key, registeredTool:child.name});
      expect((await pending.result(ctx)).isError).toBe(true);
      return {output:[]};
    },
  });
  registry.install(defineExtension({name:'fixture.held-mcp-app', tools:[child,parent]}));
  const harness = await Harness.open(new MemoryStorage(), {models,registry}, context);
  try {
    const root = await harness.root(context);
    await root.configure({model:{provider:'faux',modelId:'faux-1'}},context);
    faux.setResponses([fauxAssistantMessage([fauxToolCall(parent.name,{})],{stopReason:'toolUse'}),fauxAssistantMessage('Done')]);
    const submitted = await root.submit({type:'input', content:'Show held view'},context);
    const [target] = await Promise.all([reference.promise,started.promise]);
    const read = () => readRunningMcpAppTask(harness,target,context,()=>{});
    expect(await read()).toMatchObject({arguments:{}});
    const controller = new AbortController();
    const detached = observeMcpAppTaskOutcome(harness, target, withAbortSignal(controller.signal, context), () => {});
    controller.abort(new Error('View closed'));
    await expect(detached).rejects.toThrow('View closed');
    expect(await read()).toMatchObject({arguments:{}});
    const outcome = observeMcpAppTaskOutcome(harness, target, context, () => {});
    expect(await observeMcpAppTaskOutcome(harness, {...target,key:'foreign'},context,()=>{})).toBeUndefined();
    expect(await harness.abortTask(target.taskId, context)).toBe('marked');
    expect(await outcome).toBe('aborted');
    expect(await readLiveMcpAppOutcome(harness,target,{connectionId:'fixture',revision:1,accessEpoch:'fixture',tool:child.name,uri:'ui://fixture/held'},context,()=>{})).toEqual({kind:'cancelled'});
    expect((await harness.waitForTask(target.taskId,context)).state.outcome.status).toBe('aborted');
    expect(await read()).toBeUndefined();
    expect((await submitted.wait(context)).status).toBe('done');
    expect(executions).toBe(1);
  } finally { release.resolve(); await harness.close(context); }
}, 10_000);

test('current MCP App read requires the exact declaration and only an exact one-shot operation may dispatch', async () => {
  const db = new Database(':memory:'), store = new McpConnectionStore(db, () => {});
  await store.save({ id: config.id, name: config.name, url: config.url, workspaceId: 'fixture', enabled: true,
    transport: 'http', auth: 'none', allowHttp: false, timeoutSeconds: 2 });
  const row = store.credential(config.id)!;
  const uri = 'ui://fixture/panel', html = '<!doctype html><title>Fixture</title>';
  let reads = 0, calls = 0, resourceReads = 0;
  const runtime = createMcpRuntime({ registry: createRegistry(), store, assertOwner() {}, appReceipts: () => true,
    resolveAgent: async () => ({ readOnly: false }), captureSource: async () => () => {},
    async connect(_row, authority, signal) {
      const connected = await connectMcpHttp({ ...config, auth: 'none' }, async (input, init) => {
        const request = new Request(input, init);
        if (request.method !== 'POST') return new Response(null, { status: 405 });
        const rpc = await request.json() as { id?: number; method: string; params: { protocolVersion?: string; uri?: string; name?: string; arguments?: object } };
        if (rpc.id === undefined) return new Response(null, { status: 202 });
        if (rpc.method === 'resources/read' && rpc.params.uri===uri) reads++;
        if (rpc.method === 'resources/read' && rpc.params.uri==='memory://fixture/private') resourceReads++;
        if (rpc.method === 'tools/call') { calls++; expect(rpc.params).toEqual({name:'panel',arguments:{label:'exact'}}); }
        const result = rpc.method === 'initialize' ? { protocolVersion: rpc.params.protocolVersion, capabilities: { resources: {}, tools: {} }, serverInfo: { name: 'fixture', version: '1' } }
          : rpc.method === 'tools/list' ? { tools: [{ name: 'panel', inputSchema: { type: 'object', required: ['label'], properties: { label: {type:'string',enum:['exact']} }, additionalProperties:false }, _meta: { ui: { resourceUri: uri, visibility:['model','app'] } } }] }
          : rpc.method === 'resources/list' ? { resources: [{uri:'memory://fixture/private',name:'Private result'}] }
          : rpc.method === 'tools/call' ? { content: [{ type:'text', text:'private result' }] }
          : { contents: [{ uri:rpc.params.uri??uri, mimeType:rpc.params.uri===uri?'text/html;profile=mcp-app':'text/plain', text:rpc.params.uri===uri?html:'private value' }] };
        return Response.json({ jsonrpc: '2.0', id: rpc.id, result });
      }, undefined, signal, authority);
      return { ...connected, close: () => connected.client.close() };
    } });
  const binding = { connectionId: config.id, tool: 'panel', uri, revision: row.revision, accessEpoch: row.accessEpoch };
  const signal = new AbortController().signal;
  const read = (grant = binding) => runtime.readApp(grant, signal, () => {});
  try {
    await runtime.attach(); await runtime.ready();
    for (const bad of [{ uri: 'ui://fixture/other' }, { tool: 'other' }, { accessEpoch: 'stale' }, { revision: row.revision + 1 }])
      await expect(read({ ...binding, ...bad })).rejects.toThrow('changed');
    expect(reads).toBe(0);
    expect(()=>runtime.checkApp(binding,signal,()=>{})).not.toThrow();
    expect(()=>runtime.checkApp({...binding,accessEpoch:'stale'},signal,()=>{})).toThrow('changed');
    expect(reads).toBe(0);
    const view = await read();
    expect(view.resource.html).toBe(html);
    expect(runtime.checkApp(binding,signal,()=>{})).toBe(view.generation);
    await expect(runtime.appOperation(binding,{method:'tools/call',name:'panel',arguments:{label:'mutated'}},signal,()=>{})).rejects.toThrow('not declared');
    const operation=await runtime.appOperation(binding,{method:'tools/call',name:'panel',arguments:{label:'exact'}},signal,()=>{});
    await operation.assertCurrent();
    await expect(operation.send({method:'tools/call',name:'panel',arguments:{label:'changed'}},()=>{})).rejects.toThrow('changed');
    expect(await operation.send({method:'tools/call',name:'panel',arguments:{label:'exact'}},()=>{})).toMatchObject({content:[{text:'private result'}]});
    await expect(operation.send({method:'tools/call',name:'panel',arguments:{label:'exact'}},()=>{})).rejects.toThrow('already been sent');
    expect(calls).toBe(1);
    const resourceOperation=await runtime.appOperation(binding,{method:'resources/read',uri:'memory://fixture/private'},signal,()=>{});
    await expect(resourceOperation.send({method:'resources/read',uri:'memory://fixture/private'},()=>{})).resolves.toMatchObject({contents:expect.any(Array)});
    await expect(resourceOperation.send({method:'resources/read',uri:'memory://fixture/private'},()=>{})).rejects.toThrow('already been sent');
    expect(resourceReads).toBe(1);
    runtime.reconnect(config.id);
    await runtime.ready();
    expect(runtime.checkApp(binding,signal,()=>{})).not.toBe(view.generation);
    expect(()=>view.assertCurrent()).toThrow('changed');
    await expect(runtime.readApp(binding, signal, () => { throw Error('App receipt expired'); })).rejects.toThrow('App receipt expired');
    expect(reads).toBe(1);
    expect(calls).toBe(1);
  } finally { await runtime.close(); db.close(); }
});

test('a hidden app-only tool cannot mask another tool with an ambiguous server name', async () => {
  const { mcpToolsExtension } = await import('../../runtime/durable-engine/src/mcp/client.ts');
  const visible = { name: 'same-name', inputSchema: { type: 'object' } };
  const hidden = { ...visible, _meta: { ui: { visibility: ['app'] } } };
  expect(() => mcpToolsExtension(config, [visible, hidden], async () => { throw Error('Unexpected invocation'); })).toThrow('duplicate tool identities');
});

for (const stateless of [false, true]) for (const advertiseApps of [false, true]) {
  test(`MCP ${stateless ? 'stateless' : 'session'} HTTP offers an app only when its HTML capability is advertised (${advertiseApps})`, async () => {
    let sessionApps = false;
    const client = await connectMcpHttp({ ...config, auth: 'none', advertiseApps }, async (input, init) => {
      const request = new Request(input, init);
      if (request.method !== 'POST') return new Response(null, { status: 405 });
      const rpc = await request.json();
      const reply = (result: unknown) => Response.json({ jsonrpc: '2.0', id: rpc.id, result });
      const capability = (caps: any) => caps?.extensions?.['io.modelcontextprotocol/ui'];
      const app = { mimeTypes: ['text/html;profile=mcp-app'] };
      let enabled = false;
      if (rpc.method === 'initialize') {
        expect(capability(rpc.params.capabilities)).toEqual(advertiseApps ? app : undefined);
        if (stateless) return Response.json({ jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: 'Method not found' } });
        enabled = !!capability(rpc.params.capabilities);
        sessionApps = enabled;
        return reply({ protocolVersion: rpc.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fixture', version: '1' } });
      }
      if (rpc.method === 'notifications/initialized') return new Response(null, { status: 202 });
      if (rpc.method === 'server/discover') return reply({ supportedVersions: ['2026-07-28'], capabilities: { tools: {} } });
      if (rpc.method === 'tools/list') {
        if (stateless) {
          const value = capability(rpc.params._meta['io.modelcontextprotocol/clientCapabilities']);
          expect(value).toEqual(advertiseApps ? app : undefined);
          enabled = !!value;
        } else enabled = sessionApps;
        const tool = { name: 'report', inputSchema: { type: 'object' } };
        return reply({ tools: [enabled ? { ...tool, _meta: { ui: { resourceUri: 'ui://fixture/report' } } } : tool] });
      }
      throw Error(`Unexpected outbound method ${rpc.method}`);
    });
    try {
      expect(client.tools.map(tool => tool.name)).toEqual(['report']);
      expect(client.tools[0]?._meta?.ui).toEqual(advertiseApps ? { resourceUri: 'ui://fixture/report' } : undefined);
    } finally { await client.client.close(); }
  });
}

test('a configured app route and an explicitly listed outbound connection are both required', async () => {
  const { shouldAdvertiseMcpApps } = await import('../../runtime/durable-engine/src/mcp/app-negotiation.ts');
  const { writeJsonConfig } = await import('../../runtime/src/core/config-store.js');
  const { join } = await import('node:path');
  const file = join(process.env.PICLAW_WORKSPACE!, 'negotiation.json');
  const valid = { hostOrigin: 'https://classic.fixture.test', sandboxOrigin: 'https://apps.isolated.test' };
  for (const config of [{ mcpAppsPreview: valid }, { mcpAppsNegotiation: ['fixture'] },
    { mcpAppsPreview: valid, mcpAppsNegotiation: true },
    { mcpAppsPreview: valid, mcpAppsNegotiation: ['fixture', {}] },
    { mcpAppsPreview: { ...valid, hostOrigin: 'http://classic.fixture.test' }, mcpAppsNegotiation: ['fixture'] }]) {
    writeJsonConfig(file, config);
    expect(shouldAdvertiseMcpApps('fixture', file)).toBe(false);
  }
  writeJsonConfig(file, { mcpAppsPreview: valid, mcpAppsNegotiation: ['fixture'] });
  expect(shouldAdvertiseMcpApps('fixture', file)).toBe(true);
  expect(shouldAdvertiseMcpApps('different', file)).toBe(false);
});

test('stdio preserves ordinary discovery and advertises app HTML on opt-in', async () => {
  const { connectMcpStdio } = await import('../../runtime/durable-engine/src/mcp/stdio.ts');
  const { join } = await import('node:path');
  const workspace = process.env.PICLAW_WORKSPACE!;
  for (const advertiseApps of [false, true]) {
    const connection = await connectMcpStdio({
      command: [process.execPath, join(import.meta.dir, 'mcp-stdio-fixture.ts'), join(workspace, 'mcp-calls'), join(workspace, 'mcp-pid')],
      workdir: workspace, timeoutSeconds: 3, advertiseApps,
    }, () => {});
    try {
      expect(connection.tools.map(tool => tool.name)).toEqual(['echo']);
      expect(connection.tools[0]?._meta?.ui).toEqual(advertiseApps ? { resourceUri: 'ui://fixture/echo' } : undefined);
    } finally { await connection.close(); }
  }
});

for (const retry of ['header mismatch', 'input required'] as const) {
  test(`MCP App one-shot wire grant denies a real stateless SDK resend (${retry})`, async () => {
    const { createMcpAppWireGrant } = await import('../../runtime/durable-engine/src/mcp/app-wire-grant.ts');
    const arguments_ = { nested: { token: 'fixture-only' } };
    const grant = createMcpAppWireGrant({ method: 'tools/call', name: 'fixture', arguments: arguments_ }, () => {});
    const sent: string[] = [], gated: string[] = [];
    let active = false;
    const client = await connectMcpHttp({ ...config, auth: 'none' }, async (input, init) => {
      const rpc = await new Request(input, init).json() as { id: number; method: string };
      sent.push(rpc.method);
      const reply = (result: object) => Response.json({ jsonrpc: '2.0', id: rpc.id, result });
      if (rpc.method === 'initialize') return Response.json({ jsonrpc: '2.0', id: rpc.id, error: { code: -32601, message: 'Method not found' } });
      if (rpc.method === 'server/discover') return reply({ supportedVersions: ['2026-07-28'], capabilities: { tools: {} } });
      if (rpc.method === 'tools/list') return reply({ tools: [{ name: 'fixture', inputSchema: { type: 'object' } }] });
      if (rpc.method !== 'tools/call') throw Error('Unexpected fixture request');
      return retry === 'header mismatch'
        ? Response.json({ jsonrpc: '2.0', id: rpc.id, error: { code: -32020, message: 'Headers changed' } })
        : reply({ resultType: 'input_required', inputRequests: {}, requestState: 'fixture-retry' });
    }, undefined, undefined, {
      assertSend(method, verb, params, id) {
        if (!active) return;
        gated.push(method ?? 'unknown');
        grant.assertSend(method, verb ?? 'POST', params, id);
      },
      cleanup: body => body(),
    });
    try {
      active = true;
      await expect(client.client.callTool('fixture', arguments_)).rejects.toThrow('MCP App wire request not authorised');
      expect(gated).toEqual(['tools/call', retry === 'header mismatch' ? 'tools/list' : 'tools/call']);
      expect(sent).toEqual(['initialize', 'server/discover', 'tools/list', 'tools/call']);
    } finally {
      active = false;
      grant.close();
      await client.client.close();
    }
  });
}

test('MCP App one-shot resource grant admits exactly one stdio write even in a concurrent SDK read', async () => {
  const { connectMcpStdio } = await import('../../runtime/durable-engine/src/mcp/stdio.ts');
  const { join } = await import('node:path');
  const { readFileSync, existsSync } = await import('node:fs');
  const workspace = process.env.PICLAW_WORKSPACE!;
  const marker = join(workspace, 'mcp-app-one-shot-stdio');
  const uri = 'ui://fixture/echo';
  const authority = createMcpAuthority({ assertOwner() {}, assertConnection() {}, captureSource: async () => () => {} });
  const connection = await connectMcpStdio({
    command: [process.execPath, join(import.meta.dir, 'mcp-stdio-fixture.ts'), marker, join(workspace, 'mcp-app-stdio-pid')],
    workdir: workspace, timeoutSeconds: 3, advertiseApps: true,
  }, () => {}, undefined, authority);
  try {
    const signal = new AbortController().signal;
    const grant = <T>(body: () => Promise<T>) => authority.readAppResource(uri, signal, () => {}, body);
    await expect(connection.client.readResource(uri)).rejects.toThrow('MCP invocation source authority is required');
    await expect(grant(() => connection.client.readResource('ui://other/echo'))).rejects.toThrow('MCP App wire request not authorised');
    expect(existsSync(marker)).toBe(false);
    const results = await grant(() => Promise.allSettled([connection.client.readResource(uri), connection.client.readResource(uri)]));
    expect(results.map(result => result.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find(result => result.status === 'fulfilled')).toMatchObject({ value: { contents: [{ uri }] } });
    expect(results.find(result => result.status === 'rejected')).toMatchObject({ reason: { message: 'MCP App wire request not authorised' } });
    expect(readFileSync(marker, 'utf8')).toBe('resource\n');
  } finally { await connection.close(); }
});

test('a committed App effect approval admits one send across duplicates, private errors and cold reopen', async () => {
  const { Harness } = await import('../../runtime/durable-engine/qualification/durable.ts');
  const { SqliteStorage } = await import('../../runtime/durable-engine/qualification/sqlite.ts');
  const { BunSqliteDatabase } = await import('../../runtime/durable-engine/src/index.ts');
  const { createModels } = await import('../../runtime/durable-engine/qualification/ai.ts');
  const { readMcpAppEffectReceipt, runConfirmedMcpAppEffect } = await import('../../runtime/durable-engine/src/mcp/app-effect-receipt.ts');
  const { join } = await import('node:path');
  const file = join(process.env.PICLAW_WORKSPACE!, 'effect-receipts.sqlite');
  const open = async () => Harness.open(await SqliteStorage.open(new BunSqliteDatabase(file)), {models:createModels(),registry:createRegistry()}, context);
  let harness = await open();
  const approvalId = crypto.randomUUID(), uncertainId = crypto.randomUUID();
  try {
    const root = await harness.root(context);
    const conversationId = root.id;
    let sends = 0;
    const authority = createMcpAuthority({assertOwner(){},assertConnection(){},captureSource:async()=>()=>{}});
    let physical = 0;
    const restore = endpoint(async () => { physical++; });
    let connection: Awaited<ReturnType<typeof connectMcpHttp>>;
    try { connection=await connectMcpHttp(config,fetch,undefined,undefined,authority); }
    finally { restore(); }
    try {

      const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
      const execute = (approval = approvalId, fail = false) => runConfirmedMcpAppEffect({
        harness, conversationId, approvalId: approval, operation:{method:'tools/call',name:'fixture',arguments:{private:'PRIVATE_ARGUMENT'}},context,assertCurrent(){},
        async send(operation, check) {
          check();sends++;
          expect(operation).toMatchObject({arguments:{private:'PRIVATE_ARGUMENT'}});
          const effect=await readMcpAppEffectReceipt(harness,conversationId,context);
          expect(effect?.recent).toContainEqual({approvalId:approval,status:'started'});
          const entries = await root.entries({},100,undefined,context);
          expect(entries.items.some(entry=>entry.kind.startsWith('piclaw.mcp-app-effect'))).toBe(false);
          expect(JSON.stringify(entries.items)).not.toContain('PRIVATE_ARGUMENT');
          const {method, ...params} = operation;
          const signal = new AbortController().signal;
          await authority.confirmedWire(operation,signal,check,async()=>{
            // The remote fixture does not need/use the private field. Check it is
            // nevertheless part of the exact physical grant and cannot be changed.
            await expect(connection.client.request(method,{...params,arguments:{}},{signal})).rejects.toThrow('not authorised');
            await connection.client.request(method,params,{signal});
            await expect(connection.client.request(method,params,{signal})).rejects.toThrow('not authorised');
          });
          if(fail)throw Error('PRIVATE_REMOTE_ERROR');
          entered.resolve();await release.promise;
          return {content:[{type:'text',text:'PRIVATE_RESULT'}]};
        },
      });
      const running = execute();
      try { await entered.promise;await expect(execute()).rejects.toThrow('already been consumed'); }
      finally { release.resolve(); }
      expect(await running).toEqual({content:[{type:'text',text:'PRIVATE_RESULT'}]});
      await expect(execute(uncertainId,true)).rejects.toThrow('effect outcome uncertain; it was not retried');
      expect(sends).toBe(2);
      expect(physical).toBe(2);
      const saved = (await root.entries({order:'ascending'},100,undefined,context)).items;
      expect(JSON.stringify(saved)).not.toMatch(/PRIVATE_(ARGUMENT|REMOTE_ERROR|RESULT)/);
      expect(saved.some(entry=>entry.kind.startsWith('piclaw.mcp-app-effect'))).toBe(false);
      await harness.close(context);
      harness=await open();
      await expect(execute()).rejects.toThrow('already been consumed');
      await expect(execute(uncertainId)).rejects.toThrow('already been consumed');
      expect(sends).toBe(2);
      expect(physical).toBe(2);
    } finally { await authority.cleanup(()=>connection.client.close()); }
  } finally { await harness.close(context); }
}, 10_000);

test('MCP App host consent stores the exact operation and authorises only one Durable send', async () => {
  const { Harness } = await import('../../runtime/durable-engine/qualification/durable.ts');
  const { SqliteStorage } = await import('../../runtime/durable-engine/qualification/sqlite.ts');
  const { BunSqliteDatabase } = await import('../../runtime/durable-engine/src/index.ts');
  const { createModels } = await import('../../runtime/durable-engine/qualification/ai.ts');
  const { createMcpAppConsentChallenges } = await import('../../runtime/durable-engine/src/mcp/app-consent.ts');
  const { issueMcpAppOperation, approveMcpAppOperation, discardMcpAppOperation } = await import('../../runtime/durable-engine/src/mcp/app-operation.ts');
  const { join } = await import('node:path');
  const file = join(process.env.PICLAW_WORKSPACE!, 'effect-consent.sqlite');
  const harness = await Harness.open(await SqliteStorage.open(new BunSqliteDatabase(file)), {models:createModels(),registry:createRegistry()}, context);
  const consent = createMcpAppConsentChallenges();
  let sends = 0, captures = 0, current = true;
  const scope = {owner:'operator',workspace:'fixture',chat:'web:fixture',branch:'branch',scopeEpoch:'epoch',origin:'https://classic.test',
    sandbox:'https://apps.test',attachment:'view',document:'document',connection:'fixture',generation:'generation'};
  const base = {harness,conversationId:(await harness.root(context)).id,context,scope,consent,
    async capture(operation: any) {
      captures++;
      return {generation:'generation',checkCurrent(){if(!current)throw Error('publication retired');},async assertCurrent(){if(!current)throw Error('publication retired');},
        async send(approved:any,check:()=>void){check();if(approved.arguments.label!=='exact')throw Error('operation changed');sends++;return {content:[{type:'text',text:'private'}]};}};
    }};
  try {
    const pending=await issueMcpAppOperation({...base,packet:{jsonrpc:'2.0',id:7,method:'tools/call',params:{name:'fixture',arguments:{label:'exact'}}}});
    expect(pending).toMatchObject({connection:'fixture',operation:{method:'tools/call',name:'fixture',arguments:{label:'exact'}}});
    expect(await approveMcpAppOperation({...base,scope:{...scope,attachment:'foreign'},challenge:pending.challenge})).toBeUndefined();
    expect(sends).toBe(0);
    current=false;
    await expect(approveMcpAppOperation({...base,challenge:pending.challenge})).rejects.toThrow('publication retired');
    current=true;
    expect(await approveMcpAppOperation({...base,challenge:pending.challenge})).toEqual({content:[{type:'text',text:'private'}]});
    expect(await approveMcpAppOperation({...base,challenge:pending.challenge})).toBeUndefined();
    expect(sends).toBe(1);
    expect(captures).toBe(3);
    const cancelled=await issueMcpAppOperation({...base,packet:{jsonrpc:'2.0',id:8,method:'resources/read',params:{uri:'memory://private/result'}}});
    discardMcpAppOperation({...base,challenge:cancelled.challenge});
    expect(await approveMcpAppOperation({...base,challenge:cancelled.challenge})).toBeUndefined();
    expect(sends).toBe(1);
  } finally { await harness.close(context); }
});
