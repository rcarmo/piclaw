import {AsyncLocalStorage} from 'node:async_hooks';
import type {Context} from '@earendil-works/chord/context';
import type {ToolExecutionApi} from '@earendil-works/pi-durable';
import {createMcpAppWireGrant,type McpAppWireOperation} from './app-wire-grant.ts';
type Invocation={kind:'call';check():void}|{kind:'app-wire';grant:ReturnType<typeof createMcpAppWireGrant>}|{kind:'cleanup'};
/** Invocation-local effect fences around the public SDK transport; the SDK remains the executor. */
export function createMcpAuthority(options:{assertOwner():void;assertCleanupOwner?():void;assertConnection():void;captureSource(api:ToolExecutionApi):Promise<()=>void>}){
 const scopes=new AsyncLocalStorage<Invocation>();
 const confirmedWire=async<T>(operation:McpAppWireOperation,signal:AbortSignal,assertReceipt:()=>void,body:()=>Promise<T>):Promise<T>=>{
  const check=()=>{options.assertOwner();options.assertConnection();signal.throwIfAborted();assertReceipt();};
  check();
  const grant=createMcpAppWireGrant(operation,check);
  return scopes.run({kind:'app-wire',grant},async()=>{
   try{const result=await body();check();return result;}finally{grant.close();}
  });
 };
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
   return confirmedWire({method:'resources/read',uri},signal,assertReceipt,body);
  },
  /** Internal only; caller must already have committed the exact consent receipt. */
  confirmedWire,
  /** Run only the existing client's disposal under an explicit bounded cleanup grant. */
  cleanup<T>(body:()=>Promise<T>):Promise<T>{(options.assertCleanupOwner??options.assertOwner)();return scopes.run({kind:'cleanup'},body);},
  /** Called immediately before each physical fetch/stdin write, after any awaited preparation. */
  assertSend(method:string|undefined,httpMethod='POST',params?:object,id?:unknown){
   const scope=scopes.getStore();
   if(scope?.kind==='cleanup'){
    (options.assertCleanupOwner??options.assertOwner)();
    if(httpMethod==='DELETE'&&method===undefined||httpMethod==='POST'&&method==='notifications/cancelled')return;
    throw Error('MCP cleanup cannot invoke a tool or read a resource');
   }
   options.assertOwner();options.assertConnection();
   if(scope?.kind==='call'){scope.check();return;}
   if(scope?.kind==='app-wire'){scope.grant.assertSend(method,httpMethod,params,id);return;}
   if(httpMethod==='GET'||method!==undefined&&metadata.has(method))return;
   throw Error('MCP invocation source authority is required');
  },
 };
}
export type McpAuthority=ReturnType<typeof createMcpAuthority>;
