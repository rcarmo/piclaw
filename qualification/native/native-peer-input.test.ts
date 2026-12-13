import {historicalExpenseRows} from '../../runtime/test/fixtures/historical-expense.js';
import './src/test-guard.js';
import {expect} from 'bun:test';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {isolatedApplicationTest} from './src/isolated-application-test.js';
import {nativeGoalFixture} from './src/native-goal-default-fixture.js';
import {createDirectChatToolRelayHandler} from '../../runtime/src/extensions/chat-tool-runtime.js';
import {setChatToolRelayFn} from '../../runtime/src/extensions/chat-tool.js';
import {assertNativeBranchPolicyIdle} from '../../runtime/src/db/native-routing-policy.js';
import {getCurrentTools} from '../../node_modules/@earendil-works/pi-ai';
const applicationTest=isolatedApplicationTest(import.meta.url);

applicationTest('pi-durable exposes chat and executes one accepted cross-session handoff',async()=>{
  let issued=false;
  let firstTools:string[]=[];
  const f=await nativeGoalFixture(false,false,(_attempt,transcript)=>{
    if(!issued){
      issued=true;
      firstTools=transcript.messages.flatMap((message:any)=>(message.toolsAdded??[]).map((tool:{name:string})=>tool.name));
      return [{type:'toolCall',id:'native-chat-handoff',name:'chat',arguments:{target_agent_name:'@target',content:'Native durable handoff',mode:'steer'}}];
    }
    const chatResult=transcript.messages.find((entry:any)=>entry.role==='toolResult'&&entry.toolName==='chat');
    return [{type:'text',text:chatResult ? (chatResult.isError ? 'Native handoff failed' : 'Native handoff acknowledged') : 'Target handled handoff'}];
  });
  try{
    const target=await f.pool.createRootChatSession('target');
    expect(target.agent_name).toBe('target');
    setChatToolRelayFn(createDirectChatToolRelayHandler(f.pool,{handleAgentMessage:f.channel.handleAgentMessage.bind(f.channel)},{getAgentDisplayName:()=> 'Fixture'}));
    await f.send('Delegate the work');
    await f.entered.promise;f.held.release();
    await f.until(()=>f.root.query("SELECT 1 FROM messages WHERE chat_jid=? AND is_bot_message=1 AND content=?").get('web:default','Native handoff acknowledged')!==null);
    await f.until(()=>f.root.query("SELECT 1 FROM messages WHERE chat_jid=? AND is_bot_message=1 AND content=?").get(target.chat_jid,'Target handled handoff')!==null);
    const rows=f.root.query("SELECT rowid,id,content_blocks FROM messages WHERE chat_jid=? AND is_bot_message=0 AND content LIKE '%Native durable handoff%'").all(target.chat_jid) as {rowid:number;id:string;content_blocks:string}[];
    expect(rows).toHaveLength(1);
    const row=rows[0]!;
    expect(row).toBeTruthy();
    const block=JSON.parse(row.content_blocks)[0];
    expect(block).toMatchObject({type:'peer_message',relay:'chat_tool',source_chat_jid:'web:default',target_chat_jid:target.chat_jid,body:'Native durable handoff'});
    const submissions=f.root.query("SELECT * FROM submissions WHERE json_extract(record,'$.type')='input' ORDER BY id").all();
    expect(submissions).toHaveLength(2);
    expect(f.root.query("SELECT 1 FROM entries WHERE json_extract(record,'$.kind')='host.accepted' AND json_extract(record,'$.data.sourceId')=?").get(row.id)).not.toBeNull();
    for(const name of ['chat','messages','search_workspace','list_tools']) expect(firstTools).toContain(name);
    expect(firstTools).toContain('attach_file');
    expect(f.calls()).toBe(3);
    setChatToolRelayFn(undefined);
    await f.reopen();
    expect(f.calls()).toBe(3);
    expect(f.root.query("SELECT * FROM submissions WHERE json_extract(record,'$.type')='input' ORDER BY id").all()).toEqual(submissions);
  }finally{setChatToolRelayFn(undefined);await f.close();}
},10000);

applicationTest('native handoff identity is atomic and exact across retries and reopen',async()=>{
  const f=await nativeGoalFixture(false,false,()=>[{type:'text',text:'Target settled the single handoff'}]);
  const direct=()=>createDirectChatToolRelayHandler(f.pool,{handleAgentMessage:f.channel.handleAgentMessage.bind(f.channel)},{getAgentDisplayName:()=> 'Fixture'});
  try{
    const sender=await f.pool.createRootChatSession('handoff-sender');
    const target=await f.pool.createRootChatSession('handoff-target');
    const other=await f.pool.createRootChatSession('handoff-other');
    const request={source_chat_jid:sender.chat_jid,target_chat_jid:target.chat_jid,mode:'queue' as const,
      content:'Exact duplicate handoff',nativeRelayId:`native-chat:${'a'.repeat(64)}`,assertSourceCurrent:()=>f.owner.assertCurrentOwner()};
    const relay=direct();
    const receipts=await Promise.all([relay(request),relay(request)]);
    expect(receipts.filter(item=>item.created===true)).toHaveLength(1);
    const first=receipts.find(item=>item.created===true)!;
    expect(first.submission_id).toBeGreaterThan(0);
    const duplicate=await relay(request);
    expect(duplicate).toMatchObject({created:false,row_id:first.row_id,submission_id:first.submission_id});
    await expect(relay({...request,content:'Changed payload'})).rejects.toThrow('identity conflict');
    await expect(relay({...request,mode:'steer'})).rejects.toThrow('identity conflict');
    await expect(relay({...request,target_chat_jid:other.chat_jid})).rejects.toThrow('identity conflict');
    expect(f.root.query('SELECT chat_jid,content FROM messages WHERE id=?').all(request.nativeRelayId)).toEqual([
      {chat_jid:target.chat_jid,content:expect.stringContaining(request.content)},
    ]);
    f.held.release();
    await f.until(()=>f.status(first.submission_id!)==='done' && f.root.query('SELECT 1 FROM messages WHERE chat_jid=? AND content=? AND is_terminal_agent_reply=1').get(target.chat_jid,'Target settled the single handoff')!==null);
    await f.reopen();
    // Reattach can be reconciling existing input/publication without a model run.
    // Wait for the real archive guard before exercising the policy mutation.
    await f.until(()=>{
      try {
        f.root.transaction(()=>assertNativeBranchPolicyIdle(f.root,target.branch_id)).immediate();
        return true;
      } catch(error) {
        if(error instanceof Error && ['Native branch has active native controls','Native branch has accepted, queued or uncertain work','Native branch has live SDK work'].includes(error.message)) return false;
        throw error;
      }
    });
    const readOnlyChannel=f.channel;
    readOnlyChannel.dispatchAcceptedInput=async()=>{throw Error('An exact hand-off retry must not dispatch')};
    expect(await direct()(request)).toMatchObject({created:false,row_id:first.row_id,submission_id:first.submission_id});
    expect(f.calls()).toBe(1);
    expect(f.root.query("SELECT id FROM submissions WHERE json_extract(record,'$.type')='input'").all()).toEqual([{id:first.submission_id}]);
    const archived=await f.pool.pruneChatBranch(target.chat_jid);
    expect(archived.archived_at).toBeTruthy();
    await expect(direct()(request)).rejects.toThrow('Unknown target chat');
    expect(f.root.query('SELECT chat_jid FROM messages WHERE id=?').all(request.nativeRelayId)).toEqual([{chat_jid:target.chat_jid}]);
  }finally{await f.close();}
},15000);

applicationTest('saved handoff with uncertain SDK placement never dispatches on retry',async()=>{
  const f=await nativeGoalFixture();
  try{
    const sender=await f.pool.createRootChatSession('lost-ack-sender');
    const target=await f.pool.createRootChatSession('lost-ack-target');
    let dispatches=0;
    f.channel.dispatchAcceptedInput=async()=>{ dispatches++; throw Error('Fixture SDK placement unavailable'); };
    const relay=createDirectChatToolRelayHandler(f.pool,{handleAgentMessage:f.channel.handleAgentMessage.bind(f.channel)});
    const request={source_chat_jid:sender.chat_jid,target_chat_jid:target.chat_jid,mode:'steer' as const,
      content:'Saved before SDK placement',nativeRelayId:`native-chat:${'b'.repeat(64)}`,assertSourceCurrent:()=>f.owner.assertCurrentOwner()};
    const first=await relay(request);
    expect(first).toMatchObject({status:'placement_unconfirmed',relayed:false,thread_id:expect.any(Number)});
    expect(await relay(request)).toEqual(first);
    expect(dispatches).toBe(1);
    expect(f.root.query('SELECT chat_jid FROM messages WHERE id=?').all(request.nativeRelayId)).toEqual([{chat_jid:target.chat_jid}]);
    expect(f.root.query('SELECT id FROM submissions').all()).toEqual([]);
    expect(f.calls()).toBe(0);
  }finally{await f.close();}
},10000);

applicationTest('the default SDK offers and executes foreground history, workspace and discovery tools',async()=>{
  const replies: any[]=[];
  let offered: string[]=[];
  const f=await nativeGoalFixture(false,false,(attempt,transcript)=>{
    if(attempt===1){
      offered=getCurrentTools(transcript.messages).map(tool=>tool.name).sort();
      return [
        {type:'toolCall',id:'foreground-history',name:'messages',arguments:{query:'ForegroundHistorySentinel',limit:1}},
        {type:'toolCall',id:'foreground-cross-chat',name:'messages',arguments:{action:'search',query:'ForegroundHistorySentinel',chat_jid:'*'}},
        {type:'toolCall',id:'foreground-mutation',name:'messages',arguments:{action:'post',content:'Unapproved post fixture'}},
        {type:'toolCall',id:'foreground-index',name:'search_workspace',arguments:{query:'ForegroundIndexSentinel',scope:'notes',limit:1}},
        {type:'toolCall',id:'foreground-discovery',name:'list_tools',arguments:{}},
      ];
    }
    replies.push(...transcript.messages.filter((entry:any)=>entry.role==='toolResult'));
    return [{type:'text',text:'Finished the foreground tool checks'}];
  });
  try{
    const notes=join(process.env.PICLAW_WORKSPACE!,'notes');
    mkdirSync(notes,{recursive:true});
    writeFileSync(join(notes,'foreground-index.md'),'ForegroundIndexSentinel');
    await f.send('ForegroundHistorySentinel');
    await f.entered.promise;
    f.held.release();
    await f.until(()=>f.root.query('SELECT 1 FROM messages WHERE content=?').get('Finished the foreground tool checks')!==null);
    for(const [name,expected] of [['messages','ForegroundHistorySentinel'],['search_workspace','notes/foreground-index.md']]){
      const reply=replies.find(result=>result.toolName===name && !result.isError);
      expect(reply?.isError).toBe(false);
      expect(JSON.stringify(reply?.content)).toContain(expected!);
    }
    const denied=replies.filter(result=>result.toolName==='messages' && result.isError);
    expect(denied).toHaveLength(2);
    for(const result of denied) expect(JSON.stringify(result.content)).toContain('read-only access to the current chat');
    expect(f.root.query("SELECT 1 FROM messages WHERE content='Unapproved post fixture'").get()).toBeNull();
    const discovery=replies.find(result=>result.toolName==='list_tools');
    expect(discovery?.isError).toBe(false);
    const text=discovery.content.filter((part: {type:string})=>part.type==='text').map((part: {text:string})=>part.text).join('\n');
    expect([...text.matchAll(/^• (\S+) — /gm)].map(match=>match[1]).sort()).toEqual(offered);
    expect(offered).toContain('chat');
  }finally{await f.close();}
},15000);

applicationTest("native scheduling tools use accepted session scope and commit S07 definitions", async () => {
  const { createTask, getTaskById, logTaskRun } = await import("../../runtime/src/db/tasks.js");
  const { readScheduledDefinition } = await import("../../runtime/src/db/scheduled-task-definitions.js");
  const due = "2099-01-01T00:00:00.000Z";
  const outside = "task-other-session";
  const reply = "Finished native scheduling checks";
  const receipts = new Map<string, { toolCallId: string; isError: boolean; content: unknown }>();
  let offered: string[] = [];
  let own = "";
  const call = (id: string, args: Record<string, unknown>, name = "scheduled_tasks") => ({ type: "toolCall", id, name, arguments: args });
  const f = await nativeGoalFixture(false, false, (attempt, transcript) => {
    for (const entry of transcript.messages) if (entry.role === "toolResult") receipts.set(entry.toolCallId, entry);
    if (attempt === 1) {
      offered = getCurrentTools(transcript.messages).map(tool => tool.name);
      return [call("create-cron", { action: "create", schedule_type: "cron", schedule_value: "0 9 * * *", timezone: "UTC", prompt: "own scheduled fixture" }),
        call("alias", { schedule_type: "once", schedule_value: due, prompt: "compat scheduled fixture" }, "schedule_task"),
        call("invalid-zone", { schedule_type: "cron", schedule_value: "0 9 * * *", timezone: "Invalid/Zone", prompt: "invalid scheduled fixture" }, "schedule_task"),
        call("target-other", { action: "create", chat_jid: "web:other", schedule_type: "once", schedule_value: due, prompt: "denied fixture" }),
        call("read-other", { action: "get", id: outside, include_run_logs: true }),
        call("delete-other", { action: "delete", id: outside })];
    }
    if (attempt === 2) {
      own = (f.root.query("SELECT id FROM scheduled_tasks WHERE prompt='own scheduled fixture'").get() as { id: string } | null)?.id ?? "missing";
      if (own !== "missing") logTaskRun({ task_id: own, run_at: new Date().toISOString(), status: "error", result: null, error: "own recent failure", duration_ms: 10 });
      return [call("list", { action: "list" }), call("get", { action: "get", id: own, include_run_logs: true }), call("pause", { action: "pause", id: own })];
    }
    return [{ type: "text", text: reply }];
  });
  try {
    createTask({ id: outside, chat_jid: "web:other", prompt: "outside private prompt", schedule_type: "once", schedule_value: due, next_run: due, status: "active", created_at: new Date().toISOString() });
    await f.send("Exercise the native scheduling tools");
    await f.entered.promise;
    f.held.release();
    await f.until(() => f.root.query("SELECT 1 FROM messages WHERE content=?").get(reply) !== null);
    expect(offered).toContain("scheduled_tasks"); expect(offered).toContain("schedule_task");
    for (const id of ["create-cron", "alias", "list", "get", "pause"]) expect(receipts.get(id)?.isError).toBe(false);
    for (const id of ["invalid-zone", "target-other", "read-other", "delete-other"]) expect(receipts.get(id)?.isError).toBe(true);
    expect(JSON.stringify(receipts.get("list")?.content)).toContain("Active 2");
    expect(JSON.stringify([...receipts.values()])).not.toContain("outside private prompt");
    expect(JSON.stringify(receipts.get("get")?.content)).toContain("own recent failure");
    expect(readScheduledDefinition(f.root, own, 1).snapshot).toMatchObject({ chatJid: "web:default", timezone: "UTC" });
    expect(getTaskById(own)).toMatchObject({ status: "paused", next_run: expect.stringMatching(/T09:00:00\.000Z$/) });
    expect(getTaskById(outside)?.status).toBe("active");
    expect(f.root.query("SELECT COUNT(*) AS n FROM service_effect_s07_tasks").get()).toEqual({ n: 3 });
  } finally { await f.close(); }
}, 15_000);

for(const ingress of ['peer-http','chat-tool','runtime-message'] as const)for(const busy of [false,true])applicationTest(`actual ${ingress} input preserves SDK receipt and metadata with stale activity: busy=${busy}`,async()=>{
  const proof=join(process.env.PICLAW_WORKSPACE!,'native-peer-proof.txt');writeFileSync(proof,'Native relay tool source proof');
  const contexts:any[]=[];
  const f=await nativeGoalFixture(false,false,(attempt,transcript)=>{contexts.push(structuredClone(transcript));return busy&&attempt===1?[{type:'toolCall',id:'native-relay-read',name:'read',arguments:{path:proof}}]:[{type:'text',text:'Relay handled by the actual SDK'}];});
  try{
    const source=await f.pool.createRootChatSession('native-relay-source');
    const target='web:default';
    let primary:any;
    if(busy){primary=await f.send('Keep the primary SDK turn open');await f.entered.promise;}
    // Deliberately contradict the real SDK state. These flags cannot choose placement.
    f.pool.isStreaming=()=>!busy;f.pool.isActive=()=>!busy;
    (f.channel as any).getQueuedFollowupCount=()=>{throw Error('Host queue cannot choose relay placement');};
    f.channel.resumeChat=()=>{throw Error('SDK relay must not wake a host worker');};
    // These ingress paths need an exact receipt even beyond the browser deadline.
    const dispatch=f.channel.dispatchAcceptedInput!.bind(f.channel);
    f.channel.dispatchAcceptedInput=async (...args)=>{await Bun.sleep(125);return dispatch(...args);};
    let receipt:any;
    if(ingress==='peer-http'){
      const response=await f.channel.handleAgentPeerMessage(new Request('https://fixture/agent/peer-message',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({source_chat_jid:source.chat_jid,target_chat_jid:target,content:'Relay payload body',mode:'steer'})}));
      expect(response.status).toBe(201);receipt=await response.json();expect(receipt.relayed).toBe(true);
    }else if(ingress==='chat-tool'){
      const relay=createDirectChatToolRelayHandler(f.pool,{handleAgentMessage:f.channel.handleAgentMessage.bind(f.channel)},{getAgentDisplayName:()=> 'Fixture'});
      receipt=await relay({source_chat_jid:source.chat_jid,target_chat_jid:target,content:'Relay payload body',mode:'steer'});expect(receipt.relayed).toBe(true);
    }else receipt=await f.channel.enqueueAgentMessage({chatJid:target,content:'Relay payload body',mode:'steer',contentBlocks:[{type:'relay_fixture',source_chat_jid:source.chat_jid}],threadId:busy?primary.thread_id:null});
    expect(receipt.created).toBe(true);expect(Number.isSafeInteger(receipt.row_id)&&receipt.row_id>0).toBe(true);expect(Number.isSafeInteger(receipt.submission_id)&&receipt.submission_id>0).toBe(true);
    expect(receipt.user_message).toBeUndefined();expect(receipt.queued).toBe(busy?'steer':undefined);
    if(ingress==='runtime-message'&&busy){expect(receipt.thread_id).toBe(primary.thread_id);expect(receipt.row_id).not.toBe(receipt.thread_id);}
    const row=f.root.query('SELECT rowid,id,chat_jid,content,content_blocks FROM messages WHERE rowid=?').get(receipt.row_id) as {rowid:number;id:string;chat_jid:string;content:string;content_blocks:string};
    expect(row.chat_jid).toBe(target);expect(row.content).toContain('Relay payload body');
    const blocks=JSON.parse(row.content_blocks);
    expect(blocks[0]).toMatchObject({type:ingress==='runtime-message'?'relay_fixture':'peer_message',source_chat_jid:source.chat_jid,...(ingress!=='runtime-message'?{target_chat_jid:target,body:'Relay payload body'}:{})});
    if(ingress==='chat-tool')expect(blocks[0]).toMatchObject({relay:'chat_tool',reply_to:{chat_jid:source.chat_jid},source_session_tree:{chat_jid:source.chat_jid},target_session_tree:{chat_jid:target}});
    if(busy){expect((await f.queue()).map(item=>item.row_id)).toEqual([receipt.submission_id]);const timeline=await (await f.channel.handleTimeline(50,undefined,target)).json() as any;expect(timeline.posts.some((post:any)=>post.id===receipt.row_id)).toBe(false);}
    else{await f.entered.promise;expect(f.status(receipt.submission_id)).not.toBe('queued');}
    f.held.release();await f.until(()=>f.status(receipt.submission_id)==='done');await f.until(()=>f.root.query('SELECT 1 FROM messages WHERE is_bot_message=1 AND content=?').get('Relay handled by the actual SDK')!==null);
    expect(f.calls()).toBe(busy?2:1);expect(JSON.stringify(contexts)).toContain('Relay payload body');
    const entries=f.root.query("SELECT record FROM entries WHERE json_extract(record,'$.kind')='host.accepted'").all() as {record:string}[];
    expect(entries.filter(entry=>JSON.parse(entry.record).data.sourceId===row.id)).toHaveLength(1);
    const inputs=f.root.query("SELECT * FROM submissions WHERE json_extract(record,'$.type')='input' ORDER BY id").all();expect(inputs).toHaveLength(busy?2:1);
    const sdk=f.root.query('SELECT * FROM submissions ORDER BY id').all(),history=f.root.query('SELECT * FROM entries ORDER BY id').all(),sources=f.root.query('SELECT * FROM service_effect_s01_sources ORDER BY source_seq').all();
    await f.reopen();expect(f.calls()).toBe(busy?2:1);expect(f.root.query('SELECT * FROM submissions ORDER BY id').all()).toEqual(sdk);expect(f.root.query('SELECT * FROM entries ORDER BY id').all()).toEqual(history);expect(f.root.query('SELECT * FROM service_effect_s01_sources ORDER BY source_seq').all()).toEqual(sources);
    for(const table of ['service_effect_s01_operations','service_effect_s02_commits','budget_work','budget_request_reservations','budget_usage_events'])expect(table.startsWith('budget_') ? historicalExpenseRows(f.root,[table])[0] : f.root.query(`SELECT * FROM ${table}`).all()).toEqual([]);
  }finally{await f.close();}
},15000);
