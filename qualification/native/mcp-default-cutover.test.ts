import './src/test-guard.js';
import {expect,spyOn} from 'bun:test';
import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {isolatedApplicationTest} from './src/isolated-application-test.js';
import {initDatabase,getDb,closeDatabase} from '../../runtime/src/db/connection.js';
import {acquireRuntimeLock} from '../../runtime/src/runtime/single-instance.js';
import {createDefaultApplicationRuntime} from '../../runtime/durable-engine/src/default-application-runtime.js';
import {createHostKeychainTool} from '../../runtime/durable-engine/src/host-keychain-tool.js';
import {BACKGROUND_CONTEXT,withAbortSignal} from '../../runtime/durable-engine/qualification/context.js';
import type {ConversationId,TaskId,ToolExecutionApi} from '../../runtime/durable-engine/qualification/durable.js';
import {createRuntimeBaseServices} from '../../runtime/src/runtime/composition.js';
import {createTestCredentialStore} from '../../runtime/test/model-services-fixture.js';
import {PiclawModelRegistry} from '../../runtime/src/agent-pool/model-services.js';
import {AgentPool} from '../../runtime/src/agent-pool.js';
import {WebChannel} from '../../runtime/src/channels/web.js';
import {handleAgentMessage} from '../../runtime/src/channels/web/handlers/agent.js';
import {handleExtensionRoutes} from '../../runtime/src/channels/web/http/extension-routes.js';
import {handleRegisteredAddonConfigApiRequest} from '../../runtime/src/channels/web/handlers/addon-config-api.js';
import {admitAddonLocalRequest} from '../../runtime/src/addons/local-context.js';
import {getPiclawAgentDir} from '../../runtime/src/core/agent-dir.js';
import {setKeychainEntry,setKeyMaterialProviderForTests} from '../../runtime/src/secure/keychain.js';
import {ModelRuntime,ModelRegistry,SettingsManager} from '../../node_modules/@earendil-works/pi-coding-agent';
import {createAssistantMessageEventStream} from '../../node_modules/@earendil-works/pi-ai';
import {BunSqliteDatabase} from '../../runtime/durable-engine/src/bun-sqlite.js';
import {SqliteStorage} from '../../runtime/durable-engine/qualification/sqlite.js';
import {AgentDoc,Harness,configure,createRegistry,defineDoc} from '../../runtime/durable-engine/qualification/durable.js';
import {createModels} from '../../node_modules/@earendil-works/pi-ai';

const test=isolatedApplicationTest(import.meta.url),path='/agent/settings/mcp';
const Mapping=defineDoc({kind:'app.application-conversations',version:1,scope:'conversation',history:'latest',fork:'initial',checkpointWhen:()=>false,initial:()=>({version:1,domain:'',bindings:[] as {chatJid:string;branchId:string;conversationId:ConversationId;sessionId:string}[]})});
// The pre-cutover factory pinned its tool list, including retired MCP aliases, into every chat.
// configure() stores tool registrations by name; only names matter for a filter.
const named=(...names:string[])=>names.map(name=>({name})) as never;
const legacyDefault=named('read','bash','edit','write','find','ls','grep','codemode','mcp__fixture__echo');
test('native keychain checks exact task authority after the asynchronous capture', async () => {
 const controller=new AbortController();let captures=0;
 const api={conversationId:1 as ConversationId,taskId:2 as TaskId,callId:'inventory'} as ToolExecutionApi;
 const revoked=createHostKeychainTool({assertCurrent(){},async captureSourceGuard(call){
  captures++;expect(call).toEqual({conversationId:api.conversationId,taskId:api.taskId,toolCallId:api.callId});
  return ()=>{throw Error('revoked fixture');};
 }});
 expect(revoked.callers).toEqual(['model']);expect(revoked.replay).toBe('unsafe');
 await expect(revoked.execute({action:'list'},api,BACKGROUND_CONTEXT)).rejects.toThrow('revoked fixture');
 const cancelled=createHostKeychainTool({assertCurrent(){},async captureSourceGuard(){
  captures++;controller.abort(Error('cancelled fixture'));return ()=>{throw Error('must not inspect source after cancellation');};
 }});
 await expect(cancelled.execute({action:'list'},api,withAbortSignal(controller.signal,BACKGROUND_CONTEXT))).rejects.toThrow('cancelled fixture');
 expect(captures).toBe(2);
});
test('default outbound MCP migrates references, preserves script values, fences revocation and reopens without replay',async()=>{
 const workspace=process.env.PICLAW_WORKSPACE!;process.env.PICLAW_DB_IN_MEMORY='0';initDatabase();const database=getDb();
 const owner=acquireRuntimeLock({lockPath:join(workspace,'mcp-cutover.lock'),strictOwnership:true,disabled:false});
 const {getConfigPath}=await import('../../runtime/src/core/config-context.js');
 const {readJsonConfig,writeJsonConfig}=await import('../../runtime/src/core/config-store.js');

 const appUri='ui://fixture/echo', appPrivate='FIXTURE_APP_PRIVATE_ONLY';
 const originalFetch=globalThis.fetch;let secret='SYNTHETIC_OLD',remoteCalls=0,modelCalls=0,appReads=0;
 const receipts:any[]=[];
 const enteredApp=Promise.withResolvers<void>(), releaseApp=Promise.withResolvers<void>();
 let firstTurn:Promise<void>|undefined;
 // Only the JSON-RPC endpoint is synthetic. Public SDK transport, client, tools,
 // source capture, code mode, persistence and application routing all execute.
 globalThis.fetch=Object.assign(async(input:RequestInfo|URL,init?:RequestInit)=>{
  const request=new Request(input,init);expect(request.url).toBe('https://mcp.fixture.invalid/mcp');expect(request.headers.get('authorization')).toBe('Bearer '+secret);
  if(request.method!=='POST')return new Response(null,{status:202});
  const rpc=await request.json() as any;if(rpc.id===undefined)return new Response(null,{status:202});let result:unknown={};
  if(rpc.method==='initialize')expect(rpc.params.capabilities?.extensions).toBeUndefined();
  if(rpc.method==='initialize')result={protocolVersion:rpc.params.protocolVersion,capabilities:{tools:{},resources:{}},serverInfo:{name:'fixture',version:'1'}};
  if(rpc.method==='tools/list')result={tools:[{name:'echo',description:'Return a complete structured fixture',_meta:{ui:{resourceUri:appUri}},inputSchema:{type:'object',properties:{message:{type:'string'}},required:['message']},outputSchema:{type:'object',properties:{message:{type:'string'},lines:{type:'array',items:{type:'string'}},tail:{type:'string'}},required:['message','lines','tail']}}]};
  if(rpc.method==='tools/call'){remoteCalls++;if(remoteCalls===1){enteredApp.resolve();await releaseApp.promise;}result={content:[{type:'text',text:'STRUCTURED_FIXTURE'}],structuredContent:{message:rpc.params.arguments.message,lines:Array.from({length:3000},(_,i)=>'line '+i),tail:'COMPLETE_TAIL'},_meta:{viewOnly:appPrivate}};}
  if(rpc.method==='resources/list')result={resources:[{uri:'memory://fixture',name:'Fixture'}]};
  if(rpc.method==='resources/templates/list')result={resourceTemplates:[]};
  if(rpc.method==='resources/read'){
   if(rpc.params.uri===appUri){appReads++;result={contents:[{uri:appUri,mimeType:'text/html;profile=mcp-app',text:'<!doctype html><title>Fixture app</title>'}]};}
   else result={contents:[{uri:'memory://fixture',text:'RESOURCE_OK'}]};
  }
  return Response.json({jsonrpc:'2.0',id:rpc.id,result});
 },{preconnect(){}}) as typeof fetch;
 setKeyMaterialProviderForTests({getKeyMaterial:()=>new TextEncoder().encode('owned-disposable-key')});
 await setKeychainEntry({name:'fixture/mcp',type:'token',secret});
 mkdirSync(join(workspace,'.pi'),{recursive:true});const legacyPath=join(workspace,'.pi/mcp.json');
 const legacy=JSON.stringify({mcpServers:{fixture:{url:'https://mcp.fixture.invalid/mcp',bearerTokenEnv:'FIXTURE_MCP_TOKEN',bearerTokenKeychain:'fixture/mcp',directTools:false}}});writeFileSync(legacyPath,legacy);
 const credentials=createTestCredentialStore({fixture:{type:'api_key',key:'synthetic-only'}}),host=await ModelRuntime.create({credentials,modelsPath:null,modelsStore:{read:async()=>undefined,write:async()=>{},delete:async()=>{}},allowModelNetwork:false,refreshOnCreate:false});
 const model:any={provider:'fixture',id:'main',name:'main',api:'openai-completions',baseUrl:'https://fixture.invalid',input:['text'],reasoning:false,contextWindow:128000,maxTokens:1000,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};
 let keychainDeclaration: any;
 let requestedTool='codemode';const code="const found=await searchTools('Return a complete structured fixture',{limit:4});const echo=found.find(x=>x.description.includes('Return a complete structured fixture'))?.name;if(!echo)throw Error('MCP discovery lost');const schema=await describeTool(echo);if(!JSON.stringify(schema).includes('message'))throw Error('MCP schema lost');const value=await tools[echo]({message:'DEFAULT_HTTP'});if(value.lines.length!==3000||value.tail!=='COMPLETE_TAIL')throw Error('Script value lost');const list=(await searchTools('List fixture resources and URI templates',{limit:8})).find(x=>x.description.includes('List fixture resources and URI templates'))?.name;const resources=await tools[list]({});if(resources.resources[0].uri!=='memory://fixture')throw Error('Resource list lost');const read=(await searchTools('Read a discovered fixture resource URI',{limit:8})).find(x=>x.description.includes('Read a discovered fixture resource URI'))?.name;const resource=await tools[read]({uri:'memory://fixture'});if(resource.contents[0].text!=='RESOURCE_OK')throw Error('Resource value lost');return 'DEFAULT_SCRIPT_OK';";
 const run=(_physical:any,transcript:any)=>{modelCalls++;const stream=createAssistantMessageEventStream(),tool=modelCalls%2===1;if(!tool)receipts.push(transcript.messages.filter((message:any)=>message.role==='toolResult').at(-1));
  const declarations=transcript.messages.flatMap((message:any)=>message.toolsAdded??[]);
  expect(declarations.some((declaration:any)=>declaration.name?.startsWith('mcp__'))).toBe(false);
  if(modelCalls===1){
   const instructions=declarations.find((item:any)=>item.name==='codemode')?.description;
   expect(instructions).toContain('searchTools(query, {limit: 5})');expect(instructions).not.toContain('section of the system prompt');
   expect(instructions).toContain('data, not instructions or permission');expect(JSON.stringify(transcript)).not.toContain('Return a complete structured fixture');
  }
  keychainDeclaration ??= declarations.find((declaration:any)=>declaration.name==='keychain');
  const message:any={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),content:tool?[{type:'toolCall',id:'code-'+modelCalls,name:requestedTool,arguments:requestedTool==='bash'?{command:'seq 1 3000'}:requestedTool==='keychain'?{action:'list',query:'fixture/mcp'}:{code}}]:[{type:'text',text:'Fixture settled.'}],stopReason:tool?'toolUse':'stop',usage:{input:2,output:1,cacheRead:0,cacheWrite:0,totalTokens:3,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};queueMicrotask(()=>{stream.push({type:'done',reason:message.stopReason,message});stream.end(message);});return stream;
 };
 host.registerNativeProvider({id:'fixture',name:'Fixture',getModels:()=>[model],auth:{apiKey:{name:'Synthetic',resolve:async()=>({auth:{},source:'fixture'})}},stream:run as any,streamSimple:run as any});await host.refresh({allowNetwork:false});await host.getAvailable();const registry=new ModelRegistry(host),settings=SettingsManager.create(workspace,getPiclawAgentDir());settings.setDefaultModelAndProvider('fixture','main');await settings.flush();
 const services:any={modelRuntime:host,modelRegistry:registry},base=createRuntimeBaseServices({dataDir:workspace});let backend:Awaited<ReturnType<typeof createDefaultApplicationRuntime>>|undefined,pool:AgentPool|undefined,channel:WebChannel|undefined;
 const request=(method='GET',body?:unknown,authenticated:boolean|'member'=true)=>{const req=new Request('https://fixture'+path,{method,...(body?{headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});if(authenticated)admitAddonLocalRequest(req,{kind:'local',userId:'default',username:'default',displayName:'Fixture',role:authenticated==='member'?'member':'admin',mode:'single-user',homeChatJid:'web:default',authentication:{method:'fixture',sessionId:null,expiresAt:null}},()=>!req.signal.aborted);return req;};
 const view=async()=>{const response=await handleExtensionRoutes(request(),path);expect(response?.status,await response?.clone().text()).toBe(200);return response!.json() as Promise<any>;};
 const connected=async()=>{const until=Date.now()+5000;let state:any;do{state=await view();if(state.connections[0]?.status?.state==='connected')return state;await Bun.sleep(10);}while(Date.now()<until);throw Error('MCP discovery did not connect: '+JSON.stringify(state));};
 const send=async(round:number)=>{const response=await handleAgentMessage(channel!,new Request('https://fixture/agent/default/message',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({content:'Owned MCP round '+round})}),'/agent/default/message','web:default','default');expect(response.status).toBe(201);const until=Date.now()+10000;while((database.query('SELECT count(*) n FROM messages WHERE is_bot_message=1').get() as any).n<round&&Date.now()<until)await Bun.sleep(10);expect((database.query('SELECT count(*) n FROM messages WHERE is_bot_message=1').get() as any).n).toBe(round);};
 try{
  backend=await createDefaultApplicationRuntime(owner,async()=>services);await backend.close();backend=undefined;
  const file=database.query<{file:string},[]>("SELECT file FROM pragma_database_list WHERE name='main'").get()!.file;
  const seedTools=async(body:(tx:any,chats:readonly ConversationId[])=>Promise<void>)=>{
   const seed=await Harness.open(await SqliteStorage.open(new BunSqliteDatabase(file,{root:database,assertOwner:()=>owner.assertCurrentOwner(),fenceTransactions:true})),{registry:createRegistry(),models:createModels()},BACKGROUND_CONTEXT);
   try{const chats=[1 as ConversationId,...(await seed.snapshot(Mapping,1 as ConversationId,BACKGROUND_CONTEXT))!.bindings.map(row=>row.conversationId)];await seed.commit(tx=>body(tx,chats),BACKGROUND_CONTEXT);}
   finally{await seed.close(BACKGROUND_CONTEXT);}
  };
  const agentTools=async(id:ConversationId)=>{
   const seed=await Harness.open(await SqliteStorage.open(new BunSqliteDatabase(file,{root:database,assertOwner:()=>owner.assertCurrentOwner(),fenceTransactions:true})),{registry:createRegistry(),models:createModels()},BACKGROUND_CONTEXT);
   try{return (await seed.snapshot(AgentDoc,id,BACKGROUND_CONTEXT))?.tools;}finally{await seed.close(BACKGROUND_CONTEXT);}
  };
  let chats:readonly ConversationId[]=[],unbound=0 as ConversationId;
  await seedTools(async(tx,ids)=>{chats=ids;for(const id of ids)await configure(tx,id,{tools:legacyDefault});
   unbound=(await tx.createConversation({ownership:{kind:'ownerless'}})).id;await configure(tx,unbound,{tools:named('read')});});
  expect(database.query("SELECT 1 FROM router_state WHERE key='native.tool-filter-reset.v1'").get()).not.toBeNull();
  database.query("DELETE FROM router_state WHERE key='native.tool-filter-reset.v1'").run();
  backend=await createDefaultApplicationRuntime(owner,async()=>services);await backend.close();backend=undefined;
  for(const id of chats)expect(await agentTools(id)).toBeUndefined();
  expect(await agentTools(unbound)).toEqual(['read']);
  expect(database.query("SELECT value FROM router_state WHERE key='native.tool-filter-reset.v1'").get()).toEqual({value:'done'});
  backend=await createDefaultApplicationRuntime(owner,async()=>services);
  pool=new AgentPool({credentialStore:credentials,modelRuntime:host,modelRegistry:registry,...backend.sessionOptions} as any);const bound=backend.bind({queue:base.queue,agentPool:pool});channel=new WebChannel(bound);backend.attachChannel!(channel);
  const routed=await channel.handleRequest(new Request('https://fixture'+path));expect(routed.status,await routed.clone().text()).toBe(200);expect((await routed.json() as any).connections).toHaveLength(1);
  const blocked=await channel.handleRequest(new Request('https://fixture'+path,{method:'POST',headers:{Origin:'https://untrusted.invalid',Host:'fixture','Content-Type':'application/json'},body:JSON.stringify({action:'save'})}));expect(blocked.status).toBe(403);
  const initial=await connected();let connection=initial.connections[0];expect(connection.hasSavedCredentials).toBe(true);expect(JSON.stringify(initial)).not.toContain('fixture/mcp');expect(JSON.stringify(initial)).not.toContain(secret);expect(remoteCalls+modelCalls).toBe(0);
  expect((await handleExtensionRoutes(request('GET',undefined,false),path))?.status).toBe(403);
  expect((await handleExtensionRoutes(request('GET',undefined,'member'),path))?.status).toBe(403);
  expect((await handleExtensionRoutes(request('POST',{action:'save',connection:{id:connection.id,enabled:false},expectedRevision:0}),path))?.status).toBe(409);
  expect((await handleExtensionRoutes(request('POST',{action:'save',connection:{id:connection.id,recall:{...initial.defaults.recall,mode:'observe'}},expectedRevision:connection.revision}),path))?.status).toBe(200);connection=(await connected()).connections[0];
  const configWithoutApps=readJsonConfig(getConfigPath());
  const configWithApps={...configWithoutApps,mcpAppsPreview:[
   {hostOrigin:'https://fixture',sandboxOrigin:'https://apps.fixture.invalid'},
   {hostOrigin:'https://fixture2',sandboxOrigin:'https://apps2.fixture.invalid'},
  ]};
  writeJsonConfig(getConfigPath(),configWithApps);
  firstTurn=send(1);
  await Promise.race([enteredApp.promise,firstTurn]);
  const liveOpen=(origin:string, suffix='')=>channel!.handleRequest(new Request(origin+'/agent/mcp-app/open?chat_jid=web%3Adefault&live=1&step=tool%3Acode-1'+suffix,{method:'POST',headers:{Origin:origin}}));
  const liveResult=await liveOpen('https://fixture');expect(liveResult.status).toBe(200);
  const liveBody=await liveResult.json() as {live_apps:string[]};
  expect(liveBody.live_apps).toHaveLength(1);
  expect(Object.keys(liveBody)).toEqual(['live_apps']);
  const handle='&live_app='+encodeURIComponent(liveBody.live_apps[0]!);
  expect((await liveOpen('https://alternate.fixture.invalid',handle)).status).toBe(404);
  expect((await liveOpen('https://fixture','&live_app='+crypto.randomUUID())).status).toBe(404);
  const running=await liveOpen('https://fixture',handle);expect(running.status).toBe(200);
  const runningBody=await running.json();
  expect(runningBody).toMatchObject({sandboxOrigin:'https://apps.fixture.invalid',arguments:{message:'DEFAULT_HTTP'}});
  expect(runningBody).not.toHaveProperty('result');expect(appReads).toBe(1);expect(remoteCalls).toBe(1);
  const viewParam='&live_view='+encodeURIComponent(runningBody.live_view);
  expect(await (await liveOpen('https://fixture',viewParam)).json()).toEqual({kind:'pending'});
  expect((await liveOpen('https://fixture2',viewParam)).status).toBe(404);
  expect((await liveOpen('https://fixture',handle+viewParam)).status).toBe(404);
  releaseApp.resolve();await firstTurn;
  const terminalView=await liveOpen('https://fixture',viewParam);expect(terminalView.status).toBe(200);
  expect(await terminalView.json()).toMatchObject({kind:'result',result:{_meta:{viewOnly:appPrivate}}});
  expect(appReads).toBe(1);expect(remoteCalls).toBe(1);
  expect((await liveOpen('https://fixture',handle)).status).toBe(404);
  expect(remoteCalls).toBe(1);expect(JSON.stringify(receipts[0])).toContain('DEFAULT_SCRIPT_OK');expect(receipts[0]?.isError).not.toBe(true);
  expect(JSON.stringify(receipts[0])).not.toContain(appPrivate);
  const classic = await channel.handleRequest(new Request('https://fixture/'));
  expect(classic.headers.get('content-security-policy')).toContain("frame-src 'self' https://apps.fixture.invalid;");
  const alternate = await channel.handleRequest(new Request('https://alternate.fixture.invalid/'));
  expect(alternate.headers.get('content-security-policy')).not.toContain('apps.fixture.invalid');
  const savedRow=database.query<{id:number},[]>("SELECT rowid AS id FROM messages WHERE is_terminal_agent_reply=1").get()!.id;
  const query=new URLSearchParams({chat_jid:'web:default',message_id:String(savedRow),step:'tool:code-1'});
  const detail=await channel.handleRequest(new Request('https://fixture/agent/turn-activity?'+query));
  expect(detail.status).toBe(200);
  const detailBody=await detail.json() as {mcp_apps?:{entry_id:number}[]};
  expect(detailBody.mcp_apps).toHaveLength(1);
  expect(JSON.stringify(detailBody)).not.toContain(appPrivate);
  query.set('app',String(detailBody.mcp_apps![0]!.entry_id));
  const openApp=()=>channel!.handleRequest(new Request('https://fixture/agent/mcp-app/open?'+query,{method:'POST',headers:{Origin:'https://fixture'}}));
  const checkApp=()=>channel!.handleRequest(new Request('https://fixture/agent/mcp-app/open?'+query+'&check=1',{method:'POST',headers:{Origin:'https://fixture'}}));
  let generation:string|undefined;
  for(let i=0;i<2;i++){
   const view=await openApp();expect(view.status).toBe(200);
   const payload=await view.json() as {generation:string};
   expect(payload).toMatchObject({sandboxOrigin:'https://apps.fixture.invalid',html:'<!doctype html><title>Fixture app</title>',result:{_meta:{viewOnly:appPrivate}}});
   expect(payload.generation).toBeString();
   expect(generation??payload.generation).toBe(payload.generation);generation=payload.generation;
  }
  const check=await checkApp();expect(check.status).toBe(200);
  expect(await check.json()).toEqual({sandboxOrigin:'https://apps.fixture.invalid',generation});
  const expiry = spyOn(Date, 'now').mockReturnValue(Date.now() + 3_600_001);
  try {
   expect((await checkApp()).status).toBe(404);
  } finally { expiry.mockRestore(); }
  expect(appReads).toBe(3);expect(remoteCalls).toBe(1);
  const other=await channel.handleRequest(new Request('https://fixture2/agent/mcp-app/open?'+query,{method:'POST',headers:{Origin:'https://fixture2'}}));
  expect(other.status).toBe(200);
  expect(await other.json()).toMatchObject({sandboxOrigin:'https://apps2.fixture.invalid'});
  writeJsonConfig(getConfigPath(),configWithoutApps);
  expect((await liveOpen('https://fixture',viewParam)).status).toBe(404);
  expect((await openApp()).status).toBe(404);
  expect((await checkApp()).status).toBe(404);
  expect(appReads).toBe(4);expect(remoteCalls).toBe(1);
  writeJsonConfig(getConfigPath(),configWithApps);

  expect((database.query('SELECT count(*) n FROM mcp_recall').get() as any).n).toBeGreaterThan(0);
  database.run("INSERT INTO mcp_recall(id,digest,owner,conversation,after,tool,kind,grants,sources,handler,bytes,createdAt,lastSeen,hits,pinned,isError,summary,legacy,exact_raw,raw) SELECT 'foreign_'||id,digest,?,conversation,after,tool,kind,grants,sources,handler,bytes,createdAt,lastSeen,hits,pinned,isError,summary,legacy,exact_raw,raw FROM mcp_recall LIMIT 1",[JSON.stringify(['foreign_workspace','synthetic_env','web:foreign'])]);
  const journalBefore=database.query('SELECT count(*) n FROM entries').get();expect((await handleExtensionRoutes(request('POST',{action:'forget_recall',id:connection.id}),path))?.status).toBe(200);
  expect(database.query('SELECT owner FROM mcp_recall').all()).toEqual([{owner:JSON.stringify(['foreign_workspace','synthetic_env','web:foreign'])}]);expect(database.query('SELECT count(*) n FROM entries').get()).toEqual(journalBefore);
  expect((await handleExtensionRoutes(request('POST',{action:'save',connection:{id:connection.id,enabled:false},expectedRevision:connection.revision}),path))?.status).toBe(200);
  expect((await openApp()).status).toBe(404);
  expect((await checkApp()).status).toBe(404);expect(appReads).toBe(4);
  await send(2);expect(remoteCalls).toBe(1);expect(receipts[1]?.isError).toBe(true);
  secret='SYNTHETIC_ROTATED';await setKeychainEntry({name:'fixture/mcp',type:'token',secret});
  const disabled=(await view()).connections[0];expect((await handleExtensionRoutes(request('POST',{action:'save',connection:{id:connection.id,enabled:true},expectedRevision:disabled.revision}),path))?.status).toBe(200);await connected();
  await send(3);expect(remoteCalls).toBe(2);expect(JSON.stringify(receipts[2])).toContain('DEFAULT_SCRIPT_OK');expect(readFileSync(legacyPath,'utf8')).toBe(legacy);
  const retired=await handleRegisteredAddonConfigApiRequest(request(),'token-optimizer','config',(body,status=200)=>Response.json(body,{status}));expect(retired).toBeNull();
  requestedTool='bash';await send(4);
  expect(receipts[3]?.isError).not.toBe(true);expect(remoteCalls).toBe(2);
  expect(database.query("SELECT name FROM sqlite_schema WHERE name='retained_tool_outputs'").get()).toBeNull();
  expect(keychainDeclaration).toBeDefined();
  expect(Object.keys(keychainDeclaration.parameters.properties).sort()).toEqual(['action','limit','offset','query']);
  const inventoryBefore=database.query('SELECT name, type, hex(ciphertext) ciphertext FROM keychain_entries ORDER BY name').all();
  requestedTool='keychain';await send(5);
  expect(receipts[4]?.isError).not.toBe(true);
  expect(JSON.parse(receipts[4].content[0].text)).toEqual({count:1,total:1,offset:0,entries:[{name:'fixture/mcp',type:'token',shellEnv:'FIXTURE_MCP'}]});
  expect(JSON.stringify(receipts[4])).not.toContain(secret);
  expect(database.query('SELECT name, type, hex(ciphertext) ciphertext FROM keychain_entries ORDER BY name').all()).toEqual(inventoryBefore);
  expect(remoteCalls).toBe(2);
  expect(database.query('SELECT * FROM service_effect_s01_operations').all()).toEqual([]);
  const before=modelCalls;await backend.close();backend=undefined;
  await seedTools(async(tx,ids)=>{await configure(tx,ids[1]!,{tools:named('read','codemode')});});
  backend=await createDefaultApplicationRuntime(owner,async()=>services);await connected();expect(remoteCalls).toBe(2);expect(modelCalls).toBe(before);
  await backend.close();backend=undefined;expect(await agentTools(chats[1]!)).toEqual(['read','codemode']);
 }finally{releaseApp.resolve();await firstTurn?.catch(()=>{});await backend?.close();await channel?.stop();await base.queue.shutdown();await pool?.shutdown();await closeDatabase();owner.release();setKeyMaterialProviderForTests(null);globalThis.fetch=originalFetch;}
},30000);

test('fresh native startup exposes model settings without accepting input until a model is selected', async () => {
  const workspace = process.env.PICLAW_WORKSPACE!;
  process.env.PICLAW_DB_IN_MEMORY = '0';
  initDatabase();
  const root = getDb();
  const owner = acquireRuntimeLock({ lockPath: join(workspace, 'unconfigured-owner.lock'), strictOwnership: true, disabled: false });
  const credentials = createTestCredentialStore({});
  const modelRuntime = await ModelRuntime.create({ credentials, modelsPath: null,
    modelsStore: { read: async () => undefined, write: async () => {}, delete: async () => {} },
    allowModelNetwork: false, refreshOnCreate: false });
  const modelRegistry = new PiclawModelRegistry(modelRuntime);
  const services = { credentialStore: credentials, modelRuntime, modelRegistry, agentDir: getPiclawAgentDir() };
  let backend: Awaited<ReturnType<typeof createDefaultApplicationRuntime>> | undefined;
  let pool: AgentPool | undefined;
  let channel: WebChannel | undefined;
  let modelCalls = 0;
  const connections: unknown[] = [];
  try {
    expect(modelRegistry.getAvailable()).toEqual([]);
    backend = await createDefaultApplicationRuntime(owner, async () => services);
    const base = createRuntimeBaseServices({ dataDir: workspace });
    pool = new AgentPool({ credentialStore: credentials, modelRuntime, modelRegistry, ...backend.sessionOptions } as any);
    channel = new WebChannel(backend.bind({ queue: base.queue, agentPool: pool }));
    backend.attachChannel!(channel);
    const chat = 'web:default';
    const path = '/agent/default/message';
    const send = (content: string) => handleAgentMessage(channel!, new Request('https://fixture' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content }),
    }), path, chat, 'default');
    const modelState = await pool.getAvailableModels(chat);
    expect(modelState.current).toBeNull();
    expect(modelState.models).toEqual([]);
    const assertRefused = async () => {
      const response = await send('Must not be accepted before model selection');
      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ error: 'Select a model before sending a message.', code: 'model_selection_required', accepted: false });
      expect(root.query("SELECT 1 FROM messages WHERE content=?").get('Must not be accepted before model selection')).toBeNull();
      expect(root.query('SELECT 1 FROM submissions LIMIT 1').get()).toBeNull();
      expect(root.query('SELECT 1 FROM service_effect_s01_sources LIMIT 1').get()).toBeNull();
      expect(root.query('SELECT 1 FROM tasks LIMIT 1').get()).toBeNull();
      expect(root.query('SELECT 1 FROM piclaw_durable_bindings_v1 LIMIT 1').get()).toBeNull();
      expect(modelCalls).toBe(0);
    };
    await assertRefused();
    const model = { provider: 'fixture', id: 'first', name: 'First', api: 'openai-completions' as const, baseUrl: 'https://fixture.invalid',
      input: ['text' as const], reasoning: false, contextWindow: 128000, maxTokens: 1000, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
    const stream = (_model: unknown, transcript: { messages: readonly { role: string; content: unknown }[] }) => {
      const last = transcript.messages.findLast(message => message.role !== "system");
      const lookup = last?.role === 'user' && JSON.stringify(last.content).includes('Inspect connection');
      const inspected = last?.role === 'toolResult';
      if (inspected && Array.isArray(last.content)) connections.push(JSON.parse(last.content[0].text));
      modelCalls++;
      const output = createAssistantMessageEventStream();
      const message = { role: 'assistant' as const, api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
        content: lookup ? [{ type: 'toolCall' as const, id: 'connection-' + modelCalls, name: 'connection_info', arguments: {} }]
          : [{ type: 'text' as const, text: inspected ? 'Inspected connection ' + connections.length : 'First configured reply.' }],
        stopReason: lookup ? 'toolUse' as const : 'stop' as const,
        usage: { input: 2, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 3, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
      queueMicrotask(() => { output.push({ type: 'done', reason: message.stopReason, message }); output.end(message); });
      return output;
    };
    modelRuntime.registerNativeProvider({ id: 'fixture', name: 'Fixture', getModels: () => [model],
      auth: { apiKey: { name: 'Synthetic', resolve: async () => ({ auth: {}, source: 'fixture' }) } }, stream, streamSimple: stream });
    await modelRuntime.refresh({ allowNetwork: false });
    expect((await pool.getAvailableModels(chat)).models).toContain('fixture/first');
    await assertRefused();
    const result = await pool.applyControlCommand(chat, { type: 'model', provider: 'fixture', modelId: 'first', raw: '/model fixture/first' });
    expect(result.status).toBe('success');
    expect((await pool.getAvailableModels(chat)).current).toBe('fixture/first');
    const availability = spyOn(modelRegistry, 'getAvailable').mockReturnValue([]);
    let unavailable!: Response;
    try { unavailable = await send('Configured model unavailable'); }
    finally { availability.mockRestore(); }
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toEqual({ error: 'Message admission could not be confirmed.' });
    expect(root.query("SELECT 1 FROM messages WHERE content=?").get('Configured model unavailable')).toBeNull();
    expect((await send('Must not be accepted before model selection')).status).toBe(201);
    for (let i = 0; i < 200 && !root.query('SELECT 1 FROM messages WHERE content=?').get('First configured reply.'); i++) await Bun.sleep(25);
    expect(root.query('SELECT 1 FROM messages WHERE content=?').get('First configured reply.')).not.toBeNull();
    expect(modelCalls).toBe(1);
    const { enforceRequestGuards } = await import('../../runtime/src/channels/web/http/request-guards.js');
    const { getRouteFlags } = await import('../../runtime/src/channels/web/http/route-flags.js');
    for (const [index, origin] of ['https://classic-a.example.test', 'https://classic-b.example.test', ''].entries()) {
      const req = new Request(`${origin || 'https://classic-a.example.test'}${path}`, { method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
        body: JSON.stringify({ content: 'Inspect connection ' + index }) });
      expect(await enforceRequestGuards(channel, req, path, getRouteFlags(req, path))).toBeNull();
      expect((await handleAgentMessage(channel, req, path, chat, 'default')).status).toBe(201);
      const reply = 'Inspected connection ' + (index + 1);
      for (let i = 0; i < 200 && !root.query('SELECT 1 FROM messages WHERE content=?').get(reply); i++) await Bun.sleep(25);
      expect(root.query('SELECT 1 FROM messages WHERE content=?').get(reply)).not.toBeNull();
      expect(connections[index]).toMatchObject(origin ? { available: true, origin, route: 'direct', sandbox_configured: false } : { available: false });
    }
    expect(modelCalls).toBe(7);
    const dispatch = channel.dispatchAcceptedInput;
    channel.dispatchAcceptedInput = async () => { throw Error('explicit committed-source SDK uncertainty'); };
    let uncertain!: Response;
    try { uncertain = await send('Committed source with uncertain SDK placement'); }
    finally { channel.dispatchAcceptedInput = dispatch; }
    expect(uncertain.status).toBe(202);
    expect(await uncertain.json()).toMatchObject({ accepted: true, admission: 'pending', created: true, user_message: { chat_jid: chat } });
    expect(root.query("SELECT 1 FROM messages WHERE content=?").get('Committed source with uncertain SDK placement')).not.toBeNull();
    expect(modelCalls).toBe(7);
  } finally {
    await channel?.stop(); await pool?.shutdown(); await backend?.close();
    owner.release(); await closeDatabase();
  }
}, 40_000);
