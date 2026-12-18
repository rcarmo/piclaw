import {AsyncLocalStorage} from 'node:async_hooks';
import type {Context} from '@earendil-works/chord/context';
import type {ToolExecutionApi} from '@earendil-works/pi-durable';
type Invocation={kind:'call';check():void}|{kind:'app-resource';uri:string;check():void}|{kind:'cleanup'};
/** Invocation-local effect fences around the public SDK transport; the SDK remains the executor. */
export function createMcpAuthority(options:{assertOwner():void;assertCleanupOwner?():void;assertConnection():void;captureSource(api:ToolExecutionApi):Promise<()=>void>}){
 const scopes=new AsyncLocalStorage<Invocation>();
 const metadata=new Set(['initialize','server/discover','notifications/initialized','ping','tools/list','resources/list','resources/templates/list']);
 return{
  async invoke<T>(api:ToolExecutionApi,context:Context,body:()=>Promise<T>,assertPublication?:()=>void):Promise<T>{
   options.assertOwner();options.assertConnection();context.abortSignal?.throwIfAborted();
   const source=await options.captureSource(api);
   const check=()=>{options.assertOwner();options.assertConnection();context.abortSignal?.throwIfAborted();source();assertPublication?.();};
   check();return scopes.run({kind:'call',check},async()=>{const result=await body();check();return result;});
  },
  /** The composition root supplies a live, authorised receipt check. This grant
   * permits only the explicitly bound resource, never an app-initiated effect. */
  async readAppResource<T>(uri:string,signal:AbortSignal,assertReceipt:()=>void,body:()=>Promise<T>):Promise<T>{
   let active=true;
   const check=()=>{if(!active)throw Error('MCP App resource grant expired');options.assertOwner();options.assertConnection();signal.throwIfAborted();assertReceipt();};
   check();
   return scopes.run({kind:'app-resource',uri,check},async()=>{
    try{const result=await body();check();return result;}finally{active=false;}
   });
  },
  /** Run only the existing client's disposal under an explicit bounded cleanup grant. */
  cleanup<T>(body:()=>Promise<T>):Promise<T>{(options.assertCleanupOwner??options.assertOwner)();return scopes.run({kind:'cleanup'},body);},
  /** Called immediately before each physical fetch/stdin write, after any awaited preparation. */
  assertSend(method:string|undefined,httpMethod='POST',params?:{uri?:unknown}){
   const scope=scopes.getStore();
   if(scope?.kind==='cleanup'){
    (options.assertCleanupOwner??options.assertOwner)();
    if(httpMethod==='DELETE'&&method===undefined||httpMethod==='POST'&&method==='notifications/cancelled')return;
    throw Error('MCP cleanup cannot invoke a tool or read a resource');
   }
   options.assertOwner();options.assertConnection();
   if(scope?.kind==='call'){scope.check();return;}
   if(scope?.kind==='app-resource'){
    scope.check();
    if(httpMethod==='POST'&&(method==='notifications/cancelled'||(method==='resources/read'&&params?.uri===scope.uri)))return;
    throw Error('MCP App resource grant does not permit this request');
   }
   if(httpMethod==='GET'||method!==undefined&&metadata.has(method))return;
   throw Error('MCP invocation source authority is required');
  },
 };
}
export type McpAuthority=ReturnType<typeof createMcpAuthority>;
