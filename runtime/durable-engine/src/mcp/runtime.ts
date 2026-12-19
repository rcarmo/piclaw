// Outbound discovery/lifecycle port of Kintsugi b8469c29; MIT — see UPSTREAM-LICENSE.
import type {Context} from '@earendil-works/chord/context';
import type {Registry,ConversationId,ToolExecutionApi,Agent,Extension} from '@earendil-works/pi-durable';
import {McpConnectionClosedError,type McpClient,type Tool as McpTool} from '@earendil-works/pi-mcp';
import {createMcpAuthority,type McpAuthority} from './authority.ts';
import {mcpToolsExtension,mcpFailure,retryableMcpFailure,lostMcpSession} from './client.ts';
import type {McpConnection,McpConnectionStore} from './connections.ts';
import type {AppBinding} from './app-receipt.ts';
import {readMcpAppDeclaration} from './app-declaration.ts';
import {readMcpAppResource} from './app-resource.ts';
import {createLiveMcpAppBindings} from './app-live-bindings.ts';
import {selectMcpAppOperation} from './app-operation-catalogue.ts';
import type {McpAppWireOperation} from './app-wire-grant.ts';
import type {JsonValue} from '@earendil-works/chord/json';
import {isDeepStrictEqual} from 'node:util';
export interface McpConnectionStatus {state:'connecting'|'retrying'|'connected'|'unavailable';tools:string[];message:string;nextRetryAt?:number}
export interface ConnectedMcp {client:McpClient;tools:McpTool[];close():Promise<void>;assertCurrent?():void}
export interface McpRuntimeOptions {
 registry:Registry;store:McpConnectionStore;assertOwner():void;assertCleanupOwner?():void;
 resolveAgent(id:ConversationId):Promise<{readOnly:boolean}|undefined>;
 captureSource(api:ToolExecutionApi):Promise<()=>void>;
 /** Enable only when the application owns a qualified authenticated App surface. */
 appReceipts?:()=>boolean;
 connect(config:McpConnection,authority:McpAuthority,signal:AbortSignal):Promise<ConnectedMcp>;
}
const retryDelays=[1000,5000,15000];
type Attempt={abort:AbortController;connection?:ConnectedMcp;dispose?:()=>Promise<boolean>;publication?:Extension;appGeneration?:string;unlisten?:()=>void;healthy?:ReturnType<typeof setTimeout>;apps?:ReadonlyMap<string,string>;tools?:readonly McpTool[];authority?:McpAuthority};
type Slot={config:McpConnection;failures:number;attempt?:Attempt;timer?:ReturnType<typeof setTimeout>};
/** The SDK owns calls. This pool retries setup only and never replays a remote invocation. */
export function createMcpRuntime(options:McpRuntimeOptions){
 const slots=new Map<string,Slot>(),queue=new Set<Slot>(),pending=new Set<Promise<void>>(),waiters=new Set<()=>void>(),statuses=new Map<string,McpConnectionStatus>(),cleanupErrors:unknown[]=[];
 const liveApps=createLiveMcpAppBindings();
 let closed=false,active=0,unwatch:(()=>void)|undefined,closing:Promise<void>|undefined;
 const current=(slot:Slot)=>{if(closed||slots.get(slot.config.id)!==slot)return false;try{options.assertOwner();const row=options.store.credential(slot.config.id);return row?.enabled===true&&row.revision===slot.config.revision&&row.accessEpoch===slot.config.accessEpoch;}catch{return false;}};
 const live=(slot:Slot,attempt:Attempt)=>slot.attempt===attempt&&current(slot);
 function drained(){if(!pending.size&&!queue.size&&!active){for(const resolve of waiters)resolve();waiters.clear();}}
 function ready(){return !pending.size&&!queue.size&&!active?Promise.resolve():new Promise<void>(resolve=>waiters.add(resolve));}
 function track(body:()=>Promise<void>){const job=Promise.resolve().then(body).finally(()=>{pending.delete(job);drained();});pending.add(job);return job;}
 async function discard(authority:McpAuthority,connection:ConnectedMcp){try{await authority.cleanup(()=>connection.close());return true;}catch(error){cleanupErrors.push(new Error(mcpFailure(error)));return false;}}
 function withdraw(slot:Slot){
  clearTimeout(slot.timer);slot.timer=undefined;queue.delete(slot);
  const attempt=slot.attempt;slot.attempt=undefined;
  if(!attempt)return;
  clearTimeout(attempt.healthy);attempt.unlisten?.();
  if(attempt.publication)options.registry.uninstall(attempt.publication);
  attempt.abort.abort();
  if(attempt.dispose)track(async()=>{await attempt.dispose!();});
 }
 function failed(slot:Slot,attempt:Attempt,error:unknown){
  if(!live(slot,attempt))return;
  withdraw(slot);slot.failures++;
  const delay=retryDelays[slot.failures-1];
  if(retryableMcpFailure(error)&&delay!==undefined){
   statuses.set(slot.config.id,{state:'retrying',tools:[],nextRetryAt:Date.now()+delay,message:`${mcpFailure(error)} Retrying connection in ${delay/1000}s.`});
   slot.timer=setTimeout(()=>{slot.timer=undefined;track(async()=>{
    if(!current(slot))return;
    if(attempt.dispose&&!await attempt.dispose()){
     if(current(slot))statuses.set(slot.config.id,{state:'unavailable',tools:[],message:'MCP cleanup is uncertain. Resolve it before reconnecting.'});return;
    }
    if(current(slot)){queue.add(slot);pump();}
   });},delay);slot.timer.unref();
  }else statuses.set(slot.config.id,{state:'unavailable',tools:[],message:mcpFailure(error)});
 }
 async function discover(slot:Slot){
  const attempt:Attempt={abort:new AbortController()};slot.attempt=attempt;
  const signal=attempt.abort.signal;
  const authority=createMcpAuthority({assertOwner:options.assertOwner,assertCleanupOwner:options.assertCleanupOwner,
   assertConnection(){if(!live(slot,attempt))throw Error('MCP connection changed');attempt.connection?.assertCurrent?.();},
   captureSource:async api=>{
    const identity=await options.resolveAgent(api.conversationId);
    if(!identity||identity.readOnly)throw Error('MCP conversation authority unavailable');
    return options.captureSource(api);
   }});
  statuses.set(slot.config.id,{state:'connecting',tools:[],message:'Discovering MCP tools…'});
  try{
   const connection=await options.connect(slot.config,authority,AbortSignal.any([signal,AbortSignal.timeout(slot.config.timeoutSeconds*1000)]));
   if(!live(slot,attempt)){await discard(authority,connection);return;}
   if(connection.client.connectionState!=='connected'){const disposed=await discard(authority,connection);failed(slot,attempt,disposed?new McpConnectionClosedError():Error('MCP startup cleanup uncertain'));return;}
   attempt.connection=connection;
   let disposal:Promise<boolean>|undefined;attempt.dispose=()=>disposal??=discard(authority,connection);
   const onClose=connection.client.onClose(()=>failed(slot,attempt,new McpConnectionClosedError()));
   const publish=(tools:McpTool[])=>{
    const assertPublication=()=>{
     if(attempt.publication!==next)throw Error('MCP catalogue changed; discover the tool again');
    };
    const next=mcpToolsExtension(slot.config,tools,async id=>{
     const identity=await options.resolveAgent(id);options.assertOwner();
     if(!live(slot,attempt)||attempt.publication!==next||!identity||identity.readOnly)throw Error('MCP catalogue, connection or conversation changed; discover the tool again');
     if(connection.client.connectionState!=='connected')throw Error('MCP connection is recovering');
     connection.assertCurrent?.();return connection.client;
    },error=>{if(lostMcpSession(error))failed(slot,attempt,error);},authority,assertPublication,options.appReceipts?{accessEpoch:slot.config.accessEpoch,enabled:options.appReceipts,
     begin(identity,binding){return liveApps.begin(identity,binding,()=>{
      options.assertOwner();assertPublication();
      if(!options.appReceipts?.()||!live(slot,attempt)||connection.client.connectionState!=='connected'||attempt.apps?.get(binding.tool)!==binding.uri)
       throw Error('MCP App running publication changed');
      connection.assertCurrent?.();
     });}}:undefined);
    const apps=new Map<string,string>();
    if(options.appReceipts) for(const tool of tools){
     const declaration=readMcpAppDeclaration(tool._meta);
     if(declaration.model&&declaration.resourceUri)apps.set(tool.name,declaration.resourceUri);
    }
    options.registry.install(next);attempt.publication=next;attempt.apps=apps;attempt.tools=tools;attempt.authority=authority;attempt.appGeneration=options.appReceipts?crypto.randomUUID():undefined;
    statuses.set(slot.config.id,{state:'connected',tools:tools.map(t=>t.name),message:'Connected'});
   };
   let refreshing:Promise<void>|undefined,again=false;
   const changed=()=>{
    if(!live(slot,attempt))return;
    if(refreshing){again=true;return refreshing;}
    refreshing=track(async()=>{
     try{do{
      again=false;
      const tools=await connection.client.listTools({signal:AbortSignal.any([signal,AbortSignal.timeout(slot.config.timeoutSeconds*1000)])});
      if(!live(slot,attempt))return;
      if(!again)publish(tools);
     }while(again);}
     catch(error){failed(slot,attempt,error);}
     finally{refreshing=undefined;}
    });
    return refreshing;
   };
   const listChanged=connection.client.serverCapabilities?.tools?.listChanged===true;
   const onChanged=connection.client.onNotification('notifications/tools/list_changed',()=>{if(listChanged)changed();});
   attempt.unlisten=()=>{onClose();onChanged();};
   // The first list preceded notification registration. Reconcile after subscribing.
   if(listChanged)await changed();else publish(connection.tools);
   if(!live(slot,attempt))return;
   attempt.healthy=setTimeout(()=>{if(live(slot,attempt))slot.failures=0;},30000);attempt.healthy.unref();
  }catch(error){if(error instanceof AggregateError)cleanupErrors.push(new Error(mcpFailure(error)));failed(slot,attempt,error);}
 }
 function pump(){while(!closed&&active<4&&queue.size){const slot=queue.values().next().value!;queue.delete(slot);if(!current(slot))continue;active++;track(async()=>{try{if(current(slot))await discover(slot);}finally{active--;pump();}});}drained();}
 function refresh(){
  options.assertOwner();if(closed)return;const desired=options.store.list().filter(row=>row.enabled);
  for(const[id,slot]of slots)if(!desired.some(row=>row.id===id&&row.revision===slot.config.revision&&current(slot))){slots.delete(id);withdraw(slot);statuses.delete(id);}
  for(const row of desired)if(!slots.has(row.id)){
   const config=options.store.credential(row.id)!;
   const slot={config,failures:0};slots.set(row.id,slot);queue.add(slot);statuses.set(row.id,{state:'connecting',tools:[],message:'Waiting for discovery…'});
  }
  pump();
 }
 function appConnection(binding:AppBinding,signal:AbortSignal,assertReceipt:()=>void){
   options.assertOwner();assertReceipt();signal.throwIfAborted();
   const slot=slots.get(binding.connectionId),attempt=slot?.attempt,publication=attempt?.publication,generation=attempt?.appGeneration;
   if(!options.appReceipts?.()||!slot||!attempt?.connection||!attempt.authority||!publication||!generation)throw Error('MCP App connection unavailable');
   const {client}=attempt.connection;
   const check=()=>{
    signal.throwIfAborted();assertReceipt();
    if(!options.appReceipts?.()||!live(slot,attempt)||attempt.publication!==publication||slot.config.revision!==binding.revision||slot.config.accessEpoch!==binding.accessEpoch||
       attempt.apps?.get(binding.tool)!==binding.uri||client.connectionState!=='connected')throw Error('MCP App declaration or connection changed');
   };
   check();
   return {slot,attempt,authority:attempt.authority,client,check,generation};
 }
 return{
  async attach(){options.assertOwner();if(unwatch||closed)throw Error('MCP runtime already attached or closed');unwatch=options.store.watch(async()=>refresh());refresh();},ready,
  reconnect(id:string){options.assertOwner();const slot=slots.get(id);if(slot){slots.delete(id);withdraw(slot);statuses.delete(id);}refresh();},
  status(id:string){options.assertOwner();return statuses.get(id)?structuredClone(statuses.get(id)!):undefined;},
  captureRunningApp: liveApps.capture,
  listRunningApps: liveApps.list,
  selectRunningApp: liveApps.select,
  /** The mounted view check shares the resource read's fence but makes no MCP request. */
  checkApp(binding:AppBinding,signal:AbortSignal,assertReceipt:()=>void){
   return appConnection(binding,signal,assertReceipt).generation;
  },
  /** Only called with a committed receipt and a current browser admission fence. */
  /** Capture and revalidate a complete, schema-checked operation from the
   * owning publication. The returned closure still needs operator consent and
   * a committed Durable effect receipt before the host can consume it. */
  async appOperation(binding:AppBinding,operation:McpAppWireOperation,signal:AbortSignal,assertReceipt:()=>void){
   const {slot,attempt,authority,client,check,generation}=appConnection(binding,signal,assertReceipt);
   const scoped=AbortSignal.any([signal,attempt.abort.signal,AbortSignal.timeout(slot.config.timeoutSeconds*1000)]);
   const current=async()=>{
    check();
    const tools=attempt.tools;
    if(!tools)throw Error('MCP App operation publication changed');
    const resources=client.serverCapabilities?.resources?await client.listResources({signal:scoped}):[];
    check();
    return selectMcpAppOperation({tools,resources,appResourceUri:binding.uri},operation);
   };
   const selected=await current();
   if(!selected)throw Error('MCP App operation is not declared');
   let sent=false;
   return {
    generation,
    checkCurrent:check,
    async assertCurrent(){if(!(await current()))throw Error('MCP App operation publication changed');},
    async send(approved:McpAppWireOperation,wireCheck:()=>void):Promise<JsonValue>{
     if(!isDeepStrictEqual(approved,operation))throw Error('MCP App operation changed');
     if(sent)throw Error('MCP App operation has already been sent');
     sent=true;
     const selection=await current();check();
     if(!selection)throw Error('MCP App operation publication changed');
     wireCheck();
     return await authority.confirmedWire(approved,scoped,()=>{check();wireCheck();},async()=>{
      const result=approved.method==='tools/call'
       ? await client.callTool(approved.name,approved.arguments,{signal:scoped})
       : await client.readResource(approved.uri,{signal:scoped});
      check();return JSON.parse(JSON.stringify(result)) as JsonValue;
     });
    },
   };
  },
  async readApp(binding:AppBinding,signal:AbortSignal,assertReceipt:()=>void){
   const {slot,attempt,authority,client,check,generation}=appConnection(binding,signal,assertReceipt);
   const scoped=AbortSignal.any([signal,attempt.abort.signal,AbortSignal.timeout(slot.config.timeoutSeconds*1000)]);
   const resource=await authority.readAppResource(binding.uri,scoped,check,async()=>readMcpAppResource(binding.uri,await client.readResource(binding.uri,{signal:scoped})));
   return {resource,assertCurrent:check,generation};
  },
  async visibleAgent(id:ConversationId,agent:Agent,context:Context):Promise<Agent>{
   const identity=await options.resolveAgent(id);context.abortSignal?.throwIfAborted();options.assertOwner();
   const visible=new Set<Extension>();
   if(identity&&!identity.readOnly)for(const slot of slots.values()){
    const publication=slot.attempt?.publication;
    if(publication&&current(slot))visible.add(publication);
   }
   const providers=new Map<string,Extension>();
   // Match the SDK's last selected tool registration; names alone are not connection identity.
   for(const extension of agent.extensions)for(const tool of extension.tools??[])providers.set(tool.name,extension);
   return{...agent,extensions:agent.extensions.filter(extension=>!extension.name.startsWith('piclaw.mcp.')||visible.has(extension)),
    callable:agent.callable.filter(tool=>{const provider=providers.get(tool.name);return !tool.name.startsWith('mcp__')||(provider!==undefined&&visible.has(provider));})};
  },
  close(){return closing??=(async()=>{(options.assertCleanupOwner??options.assertOwner)();closed=true;liveApps.close();unwatch?.();for(const[id,slot]of slots){slots.delete(id);withdraw(slot);statuses.delete(id);}await ready();if(cleanupErrors.length)throw new AggregateError(cleanupErrors,'MCP cleanup uncertain');})();},
 };
}
