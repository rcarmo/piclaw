import assert from 'node:assert/strict';
import { createHash, X509Certificate } from 'node:crypto';
import { writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const root=process.env.PICLAW_QUALIFIED_CHECKOUT!;
const assets=import.meta.dir;
assert(root.startsWith('/') && root !== '/workspace/piclaw');
assert(process.env.TEST_ENGINE === 'chromium' || process.env.TEST_ENGINE === 'webkit');
const fixture=process.env.MCP_APP_FIXTURE!;
const workspace=process.env.PICLAW_WORKSPACE!;
assert(fixture.startsWith('/tmp/piclaw-mcp-apps.') && workspace===join(fixture,'workspace'));
const hostOrigin='https://classic.preview.test:35421', alternate='https://unpaired.preview.test:35421', sandboxOrigin='https://apps.isolated.test:35421';
const tls = { cert: Bun.file('/tmp/fixture.crt'), key: Bun.file('/tmp/fixture.key') };
const tlsFetch = (url:string, init?: RequestInit) => fetch(url, {...init, tls:{ca:readFileSync('/tmp/fixture.crt','utf8')}});
const sandboxHeaders: string[] = [];
const app=await import(root+'/node_modules/@earendil-works/pi-coding-agent/dist/index.js');
const { createAssistantMessageEventStream }=await import(root+'/node_modules/@earendil-works/pi-ai/dist/index.js');
const mod=(name:string)=>import(root+'/runtime/'+name);
const {initDatabase,getDb,closeDatabase}=await mod('src/db/connection.ts');
const {createDefaultApplicationRuntime}=await mod('durable-engine/src/default-application-runtime.ts');
const {McpConnectionStore}=await mod('durable-engine/src/mcp/connections.ts');
const {createRuntimeBaseServices}=await mod('src/runtime/composition.ts');
const {acquireRuntimeLock}=await mod('src/runtime/single-instance.ts');
const {getPiclawAgentDir}=await mod('src/core/agent-dir.ts');
const {getConfigPath}=await mod('src/core/config-context.ts');
const {AgentPool}=await mod('src/agent-pool.ts');
const {WebChannel}=await mod('src/channels/web.ts');
assert.equal(getConfigPath(),join(workspace,'.piclaw/config.json'));
assert(getPiclawAgentDir().startsWith(fixture+'/'));
const { webkit, chromium } = await import('playwright');
const bundle = await Bun.build({ entrypoints: [join(assets, 'mcp-app.ts')], target: 'browser' });
assert(bundle.success, 'Official Get Time bundle failed');
const moduleSource = await bundle.outputs[0]!.text();
assert(!/<\/script/i.test(moduleSource), 'Reference script is not safe to inline');
const htmlForTime = readFileSync(join(assets, 'mcp-app.html'), 'utf8').replace(
  '<script type="module" src="/src/mcp-app.ts"></script>', () => `<script type="module">${moduleSource}</script>`,
);
const time='2026-12-18T12:34:56.000Z';
const toolTime='get-time', resourceUri='ui://get-time/mcp-app.html';
const description='Returns the current server time.';
const toolCalls:string[]=[], reads:string[]=[], connections:unknown[]=[];
let advertisedApps=false;
// Real independent MCP server and transport from the checkout’s frozen SDK.
// The official quickstart action is instrumented with a fixed time and counters.
const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
const { WebStandardStreamableHTTPServerTransport } = await import('@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js');
const { getUiCapability, registerAppResource, RESOURCE_MIME_TYPE, RESOURCE_URI_META_KEY } = await import('@modelcontextprotocol/ext-apps/server');
const reference=new McpServer({name:'Get Time reference fixture',version:'1'});
const transport=new WebStandardStreamableHTTPServerTransport({sessionIdGenerator:()=>crypto.randomUUID(),enableJsonResponse:true,keepAliveMs:0});
// The SDK installs handlers and declares capabilities before connecting. Publish
// metadata after initialization, without trying to register another handler.
const tool=reference.registerTool(toolTime,{title:'Get Time',description,inputSchema:{}},async()=>{
 toolCalls.push(toolTime);return{content:[{type:'text',text:time}]};
});
const resource=registerAppResource(reference,resourceUri,resourceUri,{mimeType:RESOURCE_MIME_TYPE},async()=>{
 reads.push(resourceUri);return {contents:[{uri:resourceUri,mimeType:RESOURCE_MIME_TYPE,text:htmlForTime}]};
});
resource.disable();
reference.server.oninitialized=()=>{
 advertisedApps=getUiCapability(reference.server.getClientCapabilities())?.mimeTypes?.includes(RESOURCE_MIME_TYPE)===true;
 if(advertisedApps) {
  tool.update({_meta:{ui:{resourceUri},[RESOURCE_URI_META_KEY]:resourceUri}});
  resource.enable();
 }
};
await reference.connect(transport);
const mcp=Bun.serve({hostname:'127.0.0.1',port:0,fetch(request){
 return new URL(request.url).pathname==='/mcp'?transport.handleRequest(request):new Response(null,{status:404});
}});
const credentials={authPath:join(fixture,'fixture-auth.json'),drainErrors:()=>[],read:async()=>undefined,list:async()=>[],modify:async()=>{throw Error('credential writes forbidden')},delete:async()=>{throw Error('credential writes forbidden')}};
const model={provider:'fixture',id:'main',name:'Fixture',api:'openai-completions',baseUrl:'https://fixture.invalid',input:['text'],reasoning:false,contextWindow:128000,maxTokens:1000,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}};
let turns=0;
const stream=(_model:any,transcript:any)=>{
 const recent=transcript.messages.findLast((m:any)=>m.role==='user');
 const request=JSON.stringify(recent?.content);
 const last=transcript.messages.findLast((m:any)=>m.role!=='system');
 const isOrigin=request.includes('Inspect origin');
 const code=`const found=await searchTools(${JSON.stringify(description)},{limit:4});const tool=found.find(x=>x.description.includes(${JSON.stringify(description)}));if(!tool)throw Error('Reference get-time tool not found');return await tools[tool.name]({});`;
 const use=last?.role==='user';
 if(use) turns++;
 if(last?.role==='toolResult' && isOrigin) connections.push(JSON.parse(last.content[0].text));
 const message={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),content:use?[{type:'toolCall',id:'fixture-'+turns,name:isOrigin?'connection_info':'codemode',arguments:isOrigin?{}:{code}}]:[{type:'text',text:`Fixture settled ${turns}.`}],stopReason:use?'toolUse':'stop',usage:{input:2,output:1,cacheRead:0,cacheWrite:0,totalTokens:3,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
 const output=createAssistantMessageEventStream();queueMicrotask(()=>{output.push({type:'done',reason:message.stopReason,message});output.end(message)});return output;
};
let backend:any,pool:any,channel:any,base:any,owner:any;
let sidecar:ReturnType<typeof Bun.spawn>|undefined;
let proxy: ReturnType<typeof Bun.serve> | undefined;
let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
let stage = 'setup';
const errors: string[] = [];
const openResponses: import('playwright').Response[] = [];
const operationBodies: {phase?:string;challenge?:string}[] = [];
const config=(paired:boolean)=>writeFileSync(getConfigPath(),JSON.stringify({domains:{access:{mode:'single-user'}},...(paired?{mcpAppsPreview:{hostOrigin,sandboxOrigin},mcpAppsNegotiation:['fixture']}:{})}));
const origin=process.env.TEST_ENGINE==='chromium'?chromium:webkit;
try{
 config(true);
 sidecar=Bun.spawn([process.execPath,root+'/runtime/scripts/mcp-app-sandbox.ts',hostOrigin,sandboxOrigin,'35125'],{env:{HOME:join(fixture,'sandbox-home'),PATH:'/usr/bin:/bin',TMPDIR:'/tmp'},stdout:'inherit',stderr:'inherit'});
 const wait=async(fn:()=>Promise<boolean>|boolean,hint:string)=>{for(let i=0;i<200;i++){if(await fn())return;await Bun.sleep(50);}throw Error(hint);};
 stage = 'wait for loopback sandbox before starting TLS proxy';
 const sandboxHost = new URL(sandboxOrigin).host;
 const sandboxUpstream = 'http://127.0.0.1:35125/mcp-app-sandbox';
 // Bun 1.5 sets exit status 1 if a serve callback rejects, even if the
 // downstream readiness request recovers and all browser assertions pass.
 // Catch initial connection refusals at the probe, not inside a server.
 await wait(async () => {
  if (sidecar!.exitCode !== null) throw Error(`Sandbox exited before readiness (${sidecar!.exitCode})`);
  try { return (await fetch(sandboxUpstream, { method: 'HEAD', headers: { Host: sandboxHost } })).ok; }
  catch (error) {
   if ((error as { code?: string }).code !== 'ECONNREFUSED') throw error;
   return false;
  }
 }, 'Sandbox did not bind');
 stage = 'verify TLS sandbox routing and credential denial';
 proxy = Bun.serve({hostname:'127.0.0.1', port:35421, tls, async fetch(request) {
   const url = new URL(request.url);
   const host = request.headers.get('host');
   if (host === sandboxHost) {
     if (request.headers.has('cookie') || request.headers.has('authorization') || url.pathname !== '/mcp-app-sandbox' || url.search) return new Response(null,{status:404});
     sandboxHeaders.push(request.method);
     return fetch(sandboxUpstream,{method:request.method,headers:{host},redirect:'error'});
   }
   if (host !== new URL(hostOrigin).host && host !== new URL(alternate).host) return new Response(null,{status:404});
   const headers = new Headers(request.headers);
   headers.delete('host'); headers.delete('forwarded'); headers.delete('x-forwarded-port');
   headers.set('x-forwarded-proto','https');headers.set('x-forwarded-host',host);
   const body = request.method==='GET'||request.method==='HEAD' ? undefined : await request.arrayBuffer();
   return fetch('http://127.0.0.1:35124'+url.pathname+url.search,{method:request.method,headers,body,signal:request.signal,redirect:'manual'});
 }});
 const sg=await tlsFetch(sandboxOrigin+'/mcp-app-sandbox');
 assert.equal(sg.status,200);
 assert.equal(sg.headers.get('set-cookie'),null);
 assert(sg.headers.get('content-security-policy')?.includes('frame-ancestors '+hostOrigin));
 assert(!sg.headers.get('content-security-policy')?.includes('unsafe-eval'));
 assert.equal((await tlsFetch(sandboxOrigin+'/mcp-app-sandbox',{headers:{cookie:'fixture=1'}})).status,404);
 assert.equal((await tlsFetch(sandboxOrigin+'/mcp-app-sandbox',{headers:{authorization:'Bearer fixture-only'}})).status,404);
 assert.equal((await fetch('http://127.0.0.1:35125/mcp-app-sandbox')).status,404);
 assert.equal((await tlsFetch(sandboxOrigin+'/')).status,404);
 console.log('SIDECAR exact host, expected frame ancestor, no Set-Cookie; wrong host, cookies, auth and unrelated routes rejected');
 initDatabase();const db=getDb();
 owner=acquireRuntimeLock({lockPath:join(workspace,'owned-fixture.lock'),strictOwnership:true,disabled:false});
 const connectionsStore=new McpConnectionStore(db,()=>owner.assertCurrentOwner());
 await connectionsStore.save({id:'fixture',name:'fixture',workspaceId:createHash('sha256').update(workspace).digest('hex'),enabled:true,transport:'http',url:mcp.url.origin+'/mcp',auth:'none',allowHttp:true,timeoutSeconds:4});
 const modelRuntime=await app.ModelRuntime.create({credentials,modelsPath:null,modelsStore:{read:async()=>undefined,write:async()=>{},delete:async()=>{}},allowModelNetwork:false,refreshOnCreate:false});
 modelRuntime.registerNativeProvider({id:'fixture',name:'Fixture',getModels:()=>[model],auth:{apiKey:{name:'Fixture',resolve:async()=>({auth:{},source:'fixture'})}},stream,streamSimple:stream});
 await modelRuntime.refresh({allowNetwork:false});await modelRuntime.getAvailable();
 const modelRegistry=new app.ModelRegistry(modelRuntime);
 const settings=app.SettingsManager.create(workspace,getPiclawAgentDir());settings.setDefaultModelAndProvider('fixture','main');await settings.flush();
 base=createRuntimeBaseServices({dataDir:join(fixture,'data')});
 backend=await createDefaultApplicationRuntime(owner,async()=>({modelRuntime,modelRegistry,credentialStore:credentials,agentDir:getPiclawAgentDir()}));
 pool=new AgentPool({credentialStore:credentials,modelRuntime,modelRegistry,...backend.sessionOptions});
 stage = 'start Classic and Durable';
 channel=new WebChannel(backend.bind({queue:base.queue,agentPool:pool}));backend.attachChannel(channel);await channel.start();
 stage = 'verify exact ingress origins';
 const path='/agent/default/message';
 const connSend=async(origin:string,sendOrigin:boolean)=>{
  const id=turns+1;
  const res=await tlsFetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json',...(sendOrigin?{Origin:origin}:{})},body:JSON.stringify({content:'Inspect origin '+(connections.length+1)})});
  assert.equal(res.status,201,await res.text());
  await wait(()=>!!db.query('SELECT 1 FROM messages WHERE content=?').get(`Fixture settled ${id}.`),'Reply not persisted');
 };
 await connSend(hostOrigin,true);await connSend(alternate,true);await connSend(hostOrigin,false);
 assert.deepEqual(connections,[{available:true,channel:'classic',origin:hostOrigin,route:'trusted_proxy',sandbox_configured:true},{available:true,channel:'classic',origin:alternate,route:'trusted_proxy',sandbox_configured:false},{available:false,reason:'No verified Classic connection for this turn.'}]);
 const frameSrc=(res:Response)=>(res.headers.get('content-security-policy')??'').match(/frame-src[^;]*;/)?.[0];
 assert.equal(frameSrc(await tlsFetch(hostOrigin)),`frame-src 'self' ${sandboxOrigin};`);assert.equal(frameSrc(await tlsFetch(alternate)),"frame-src 'self';");
 console.log('CONNECTION',JSON.stringify(connections));
 stage = 'launch browser';
 const sandboxRequestsBeforeBrowser = sandboxHeaders.length;
 const cert = new X509Certificate(readFileSync('/tmp/fixture.crt'));
 const pin = createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64');
 browser=await origin.launch({headless:true,timeout:10000,...(process.env.TEST_ENGINE==='chromium'?{args:['--no-proxy-server','--ignore-certificate-errors-spki-list='+pin]}:{})});
 const context=await browser.newContext({viewport:{width:1180,height:740},ignoreHTTPSErrors:process.env.TEST_ENGINE==='webkit',serviceWorkers:'block'});
 await context.addCookies([{name:'classic_probe',value:'fixture-only',url:hostOrigin}]);
 const page=await context.newPage();
 console.log('ENGINE',process.env.TEST_ENGINE);
 page.setDefaultTimeout(5_000);
 const frameWrites: string[] = [];
 page.on('request', request => {
  if (!['GET', 'HEAD'].includes(request.method()) && request.frame() !== page.mainFrame())
    frameWrites.push(new URL(request.url()).pathname);
 });
 page.on('pageerror',e=>{if(errors.length<20)errors.push(e.message);});
 const isOpen = (response: import('playwright').Response) => {
  const url = new URL(response.url());
  return url.origin === hostOrigin && url.pathname === '/agent/mcp-app/open' && !url.searchParams.has('check');
 };
 page.on('response',response=>{
  if(isOpen(response))openResponses.push(response);
  const url=new URL(response.url());
  if(url.origin===hostOrigin&&url.pathname==='/agent/mcp-app/operation') operationBodies.push(response.request().postDataJSON() as {phase?:string;challenge?:string});
 });
 stage = 'navigate paired Classic';
 const matched=await page.goto(hostOrigin,{waitUntil:'domcontentloaded',timeout:10_000});assert.equal(matched?.status(),200);
 await page.locator('.compose-box textarea').waitFor({timeout:10000});
 const submit=async(prompt:string)=>{
  const next=turns+1;
  const field=page.locator('.compose-box textarea');await field.fill(prompt);await field.press('Enter');
  const row=page.locator('.post').filter({has:page.locator('.post-content',{hasText:`Fixture settled ${next}.`})});
  await row.waitFor({timeout:12000});
  await row.locator('.turn-activity-header').click();
  await row.locator('.turn-activity-tool-header').filter({hasText:'codemode'}).click();
  return row;
 };
 const readButton=(row:any)=>row.getByRole('button',{name:'Open app',exact:true});
 const inner=()=>page.frameLocator('iframe[title="MCP App"]').frameLocator('iframe[title="MCP App"]');
 const open=async(row:any)=>{
  const [response] = await Promise.all([
   page.waitForResponse(isOpen, {timeout:5500}), readButton(row).click(),
  ]);
  assert.equal(response.status(),200);
  assert.equal((await response.json()).sandboxOrigin,sandboxOrigin);
  const sandboxFrame=page.frameLocator('iframe[title="MCP App"]');
  await sandboxFrame.locator('iframe[title="MCP App"]').waitFor({timeout:10000});
  return inner();
 };
 const closePane = async () => {
  await page.getByRole('button', {name:'Close MCP App', exact:true}).click();
  await page.locator('iframe[title="MCP App"]').waitFor({state:'detached', timeout:8500});
 };
 stage = 'commit Get Time result through Durable';
 await wait(()=>advertisedApps,'MCP SDK did not receive the advertised HTML capability');
 const timeRow=await submit('Run Get Time fixture');
 assert.equal(await page.locator('iframe[title="MCP App"]').count(),0);
 await timeRow.locator('pre.turn-activity-output').filter({hasText:time}).waitFor();
 stage = 'open and render the first saved view';
 const timeApp=await open(timeRow);
 await timeApp.getByText(time,{exact:true}).waitFor({timeout:9000});
 stage = 'approve one app-initiated same-server effect over TLS';
 const issue=page.waitForResponse(response=>new URL(response.url()).pathname==='/agent/mcp-app/operation'&&response.request().postDataJSON().phase==='request',{timeout:5_500});
 await timeApp.getByRole('button',{name:'Get Server Time'}).click();
 const issued=await issue;
 if(!issued.ok())throw Error(`MCP App consent issue failed (${issued.status()}, ${issued.headers()['x-mcp-app-reason']??'no reason'})`);
 const confirmation=page.getByRole('dialog',{name:'Allow MCP App action'});
 await confirmation.waitFor({timeout:5_000});
 assert.match(await confirmation.locator('p').textContent()??'',/MCP server “fixture”/);
 assert.match(await confirmation.locator('pre').textContent()??'',/"name": "get-time"/);
 const approved=page.waitForResponse(response=>new URL(response.url()).pathname==='/agent/mcp-app/operation'&&response.request().postDataJSON().phase==='approve', {timeout:5_500});
 await confirmation.getByRole('button',{name:'Allow once',exact:true}).click();
 assert.equal((await approved).status(),200);
 await timeApp.getByText(time,{exact:true}).waitFor({timeout:9_000});
 assert.deepEqual(toolCalls,[toolTime,toolTime]);
 assert.deepEqual(operationBodies.map(body=>body.phase),['request','approve']);
 stage = 'close and reopen without replay';
 await closePane();
 const reopened=await open(timeRow);await reopened.getByText(time,{exact:true}).waitFor({timeout:9000});
 assert.deepEqual(toolCalls,[toolTime,toolTime]);assert.equal(reads.filter(r=>r===resourceUri).length,2);
 await closePane();
 console.log('GET_TIME saved result → explicit Open app → official timestamp; trusted approval sent one refresh; close/reopen used 2 resource reads and no replay');
 assert.deepEqual(sandboxHeaders.slice(sandboxRequestsBeforeBrowser), ['GET','GET'], 'Each open must reach the separate cookie-free sidecar');
 assert.deepEqual(frameWrites,[],'A sandbox frame attempted an HTTP write');
 assert.equal(openResponses.length,2);
 const previousOpen=openResponses.at(-1);
 assert(previousOpen);
 const previousUrl=new URL(previousOpen.url());
 const unmatched=await tlsFetch(alternate+previousUrl.pathname+previousUrl.search,{method:'POST',headers:{Origin:alternate}});assert.equal(unmatched.status,404);
 stage = 'verify revoked pairing and saved text fallback';
 config(false);
 const stale=await tlsFetch(hostOrigin+previousUrl.pathname+previousUrl.search,{method:'POST',headers:{Origin:hostOrigin}});assert.equal(stale.status,404);
 await page.reload({waitUntil:'domcontentloaded',timeout:10_000});
 const row=page.locator('.post').filter({has:page.locator('.post-content',{hasText:`Fixture settled ${turns}.`})});
 await row.locator('.turn-activity-header').click();await row.locator('.turn-activity-tool-header').filter({hasText:'codemode'}).click();
 await row.locator('pre.turn-activity-output').filter({hasText:time}).waitFor();
 assert.equal(await readButton(row).count(),0);
 assert.equal(advertisedApps,true);
 console.log('FALLBACK unmatched origin and removed pair deny opens; reloaded Classic preserves saved text with no Open app; HTML capability advertised on explicit connection');
}catch(error){
 throw new Error(`Negotiated Get Time ${process.env.TEST_ENGINE} fixture failed at ${stage}`,{cause:error});
}finally{
 try {
  try {await browser?.close();await channel?.stop();await base?.queue.shutdown();await pool?.shutdown();await backend?.close();if(owner){await closeDatabase();owner.release();}}
  finally {proxy?.stop(true);sidecar?.kill();await sidecar?.exited;mcp.stop(true);await reference.close();}
 } catch (error) {
  throw new Error(`Negotiated Get Time ${process.env.TEST_ENGINE} cleanup failed`, { cause: error });
 }
}
console.log('COUNTS',JSON.stringify({toolCalls,reads,opens:openResponses.length,errors}));
