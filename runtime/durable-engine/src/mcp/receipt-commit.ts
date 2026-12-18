import {StorageRequestError} from '@earendil-works/pi-durable';
import type {Context} from '@earendil-works/chord/context';

/** Request-local SDK denials do not latch storage; owner, abort and storage failures still propagate. */
export async function optionalMcpReceipt<T>(context:Context,body:()=>Promise<T>):Promise<T|undefined>{
 try{return await body();}catch(error){context.abortSignal?.throwIfAborted();if(!(error instanceof StorageRequestError))throw error;}
}
