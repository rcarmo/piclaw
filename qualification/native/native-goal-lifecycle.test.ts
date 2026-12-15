import './src/test-guard.js';
import {expect,spyOn} from 'bun:test';
import {HostConversationRuntime} from '../../runtime/durable-engine/src/host-runtime.js';
import {parseModelFailure} from '../../runtime/durable-engine/src/host-model-failure.js';
import {isolatedApplicationTest} from './src/isolated-application-test.js';
import {nativeGoalFixture as fixture} from './src/native-goal-default-fixture.js';
import { installGoalFixture } from "./goal-fixture.js";
const applicationTest=isolatedApplicationTest(import.meta.url);

for(const transition of ['stop','pause','replace','clear'] as const)applicationTest(`native SDK Goal queue: ${transition} revokes an accepted continuation without retiring its history or replaying unrelated work`,async()=>{
  const f=await fixture(transition==='replace');
  try{
    const primary=await f.send('Unrelated ordinary primary');await f.entered.promise;
    expect(await f.command('/goal Original queued objective')).toMatchObject({status:'success'});
    await f.until(async()=> (await f.queue()).length===1);
    const queued=(await f.queue())[0]!,original=f.state()!;
    const userRows=f.root.query('SELECT rowid,id,content FROM messages WHERE is_bot_message=0 ORDER BY rowid').all();
    expect(userRows).toHaveLength(2);expect(queued.content).toContain('<piclaw_goal_input>');expect(f.calls()).toBe(1);
    if(transition==='stop')await f.stop();else await f.command(transition==='replace'?'/goal Fresh replacement objective':'/goal '+transition);
    if(transition==='replace')expect(f.state()!.goal_id).not.toBe(original.goal_id);
    else if(transition==='clear')expect(f.state()).toBeNull();
    else expect(f.state()).toMatchObject({status:transition==='stop'?'stopped':'paused',lifecycle_generation:2});
    f.held.release();await f.until(()=>f.status(queued.row_id)==='unanswered');
    expect(f.status(primary.submission_id)).toBe('done');
    if(transition==='replace'){
      // goal_complete persists during the tool round. The replacement turn
      // still has to enter the provider again and publish its own reply.
      const replies=f.root.query<{n:number},[]>("SELECT count(*) n FROM messages WHERE is_bot_message=1 AND content='Ordinary native reply'");
      await f.until(()=>replies.get()?.n===2);
      expect(f.state()).toMatchObject({objective:'Fresh replacement objective',status:'complete'});
      expect(f.calls()).toBe(3);
    } else expect(f.calls()).toBe(1); // Revoked Goal never entered a provider.
    expect(f.root.query('SELECT rowid,id,content FROM messages WHERE is_bot_message=0 ORDER BY rowid').all().slice(0,2)).toEqual(userRows);
    expect(f.root.query("SELECT state FROM service_effect_s01_sources WHERE source_id IN (SELECT id FROM messages WHERE is_bot_message=0 ORDER BY rowid LIMIT 2)").all()).toEqual([{state:'consumed'},{state:'consumed'}]);
    expect(f.root.query('SELECT * FROM service_effect_s01_operations').all()).toEqual([]);expect(f.root.query('SELECT * FROM service_effect_s02_commits').all()).toEqual([]);
    expect(f.root.query("SELECT * FROM service_effect_s01_decisions WHERE method='withdrawUnclaimedSource.v1'").all()).toEqual([]);
  }finally{await f.close();}
},30000);

applicationTest('native SDK Goal queue: explicit removal preserves the unrelated primary and Goal source history',async()=>{
  const f=await fixture();
  try{
    const primary=await f.send('Unrelated ordinary primary');await f.entered.promise;
    await f.command('/goal Remove queued continuation');await f.until(async()=> (await f.queue()).length===1);
    const queued=(await f.queue())[0]!,before=f.root.query('SELECT rowid,id,content FROM messages WHERE is_bot_message=0 ORDER BY rowid').all();
    await f.stop();
    const response=await f.channel.handleAgentQueueRemove(new Request('https://fixture/agent/queue-remove',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({chat_jid:'web:default',row_id:queued.row_id})}));
    expect(response.status).toBe(200);expect(await response.json()).toMatchObject({removed:true});expect(f.calls()).toBe(1);
    expect(f.status(queued.row_id)).toBe('unanswered');expect(f.root.query('SELECT rowid,id,content FROM messages WHERE is_bot_message=0 ORDER BY rowid').all()).toEqual(before);
    f.held.release();await f.until(()=>f.status(primary.submission_id)==='done');expect(f.calls()).toBe(1);
    const next=await f.send('Goal stopped? Explain as ordinary human input');await f.until(()=>f.status(next.submission_id)==='done');expect(f.calls()).toBe(2);
    expect(f.state()).toMatchObject({status:'stopped'});expect(f.root.query('SELECT * FROM service_effect_s01_operations').all()).toEqual([]);
  }finally{await f.close();}
},30000);

applicationTest('native SDK Goal queue: revocation during credential await denies the provider without revoking ordinary successor input',async()=>{
  const f=await fixture(false,true);
  try{
    const primary=await f.send('Unrelated ordinary primary');await f.entered.promise;
    await f.command('/goal Revoke at the actual post-auth boundary');await f.until(async()=> (await f.queue()).length===1);
    const queued=(await f.queue())[0]!;
    f.held.release();await f.authEntered.promise;expect(f.status(primary.submission_id)).toBe('done');
    // The completed ordinary turn may already have admitted its legitimate
    // Goal continuation. Stopping must create no additional input after this.
    const before=f.root.query('SELECT rowid,id,content FROM messages WHERE is_bot_message=0 ORDER BY rowid').all();
    await f.stop();f.authReleased.release();await f.until(()=>['done','unanswered'].includes(f.status(queued.row_id)??''));
    expect(f.status(queued.row_id)).toBe('unanswered');expect(f.calls()).toBe(1);
    expect(f.root.query('SELECT rowid,id,content FROM messages WHERE is_bot_message=0 ORDER BY rowid').all()).toEqual(before);
    const next=await f.send('Ordinary successor after stopping the Goal');await f.until(()=>f.status(next.submission_id)==='done');expect(f.calls()).toBe(2);
    expect(f.state()).toMatchObject({status:'stopped'});expect(f.root.query('SELECT * FROM service_effect_s01_operations').all()).toEqual([]);
  }finally{await f.close();}
},30000);

applicationTest('clearing a Goal once keeps receipts for multiple stale continuations without publishing cancellations',async()=>{
  const f=await fixture(false,true);
  try{
    const primary=await f.send('Unrelated ordinary primary');await f.entered.promise;
    expect(await f.command('/goal Revoke these in-flight continuations')).toMatchObject({status:'success'});
    await f.until(async()=> (await f.queue()).length===1);
    f.held.release();await f.authEntered.promise;
    expect(f.status(primary.submission_id)).toBe('done');
    const goalSources=()=>f.root.query<{source_id:string;submission_id:number},[]>(`SELECT b.source_id,b.submission_id FROM piclaw_durable_bindings_v1 b
      JOIN messages m ON m.chat_jid=b.chat_jid AND m.id=b.source_id WHERE m.sender='goal' AND b.submission_id IS NOT NULL ORDER BY b.submission_id`).all();
    await f.until(()=>goalSources().length===2);
    const sources=goalSources();
    expect(sources.map(source=>source.source_id.split(':')[0]).sort()).toEqual(['goal-command','goal-continuation']);
    expect(new Set(sources.map(source=>source.submission_id)).size).toBe(2);
    const clear=await f.send('/goal clear');
    expect(clear.command).toMatchObject({status:'success',message:'Goal cleared'});
    expect(f.state()).toBeNull();
    f.authReleased.release();
    await f.until(()=>sources.every(({submission_id})=>f.status(submission_id)==='unanswered'));
    const receipts=sources.map(({submission_id})=>f.root.query<{reason:string;detail:string},[number]>(
      "SELECT json_extract(record,'$.reason') reason,json_extract(record,'$.detail') detail FROM submissions WHERE id=?",
    ).get(submission_id));
    expect(receipts.map(receipt=>[receipt?.reason,parseModelFailure(receipt?.detail)?.category])).toEqual([
      ['model_error','goal_lifecycle'],['model_error','goal_lifecycle'],
    ]);
    expect(f.calls()).toBe(1); // No provider stream for either revoked input.
    const next=await f.send('Continue as ordinary human input');await f.until(()=>f.status(next.submission_id)==='done');
    const replies=()=>f.root.query<{content:string},[]>("SELECT content FROM messages WHERE is_bot_message=1 ORDER BY rowid").all().map(row=>row.content);
    await f.until(()=>replies().filter(text=>text==='Ordinary native reply').length===2);
    const before=replies();
    expect(before).toEqual(['Ordinary native reply','Goal cleared','Ordinary native reply']);
    await f.reopen();
    expect(f.state()).toBeNull();expect(replies()).toEqual(before);expect(f.calls()).toBe(2);
    expect(sources.every(({submission_id})=>f.status(submission_id)==='unanswered')).toBe(true);
  }finally{await f.close();}
},30000);

applicationTest('ordinary input keeps its terminal notice when Goal policy denies the request',async()=>{
  const f=await fixture();
  try {
    const addon=installGoalFixture();
    f.scope(()=>{
      addon.createThreadGoal('web:default','An existing usage-limited Goal');
      addon.patchThreadGoal('web:default',{status:'usage_limited'});
    });
    const input=await f.send('Ordinary input must not disappear');
    const notice=()=>f.root.query<{content:string},[string]>("SELECT content FROM messages WHERE is_bot_message=1 AND instr(content,?)>0").get(`Reference: native submission ${input.submission_id}.`);
    await f.until(()=>notice()!==null);
    expect(f.status(input.submission_id)).toBe('unanswered');expect(f.calls()).toBe(0);
  }finally{await f.close();}
},30000);

applicationTest('native SDK Goal queue: revocation between the prompt hook and source capture cannot renew stale Goal authority',async()=>{
  const f=await fixture();let goalReads=0,stopped=false;
  const original=HostConversationRuntime.prototype.readCapturedInputText;
  const read=spyOn(HostConversationRuntime.prototype,'readCapturedInputText').mockImplementation(async function(this:HostConversationRuntime,...args:Parameters<typeof original>){
    const texts=await original.apply(this,args);
    if(texts.some(text=>text.includes('<piclaw_goal_input>'))&&++goalReads===2){await f.stop();stopped=true;}
    return texts;
  });
  try{
    const primary=await f.send('Unrelated ordinary primary');await f.entered.promise;
    await f.command('/goal Revoke before a new source grant is captured');await f.until(async()=> (await f.queue()).length===1);
    const queued=(await f.queue())[0]!;f.held.release();await f.until(()=>['done','unanswered'].includes(f.status(queued.row_id)??''));
    expect(stopped).toBe(true);expect(f.status(primary.submission_id)).toBe('done');expect(f.status(queued.row_id)).toBe('unanswered');expect(f.calls()).toBe(1);
    const next=await f.send('Ordinary successor keeps its own authority');await f.until(()=>f.status(next.submission_id)==='done');expect(f.calls()).toBe(2);
    expect(f.state()).toMatchObject({status:'stopped'});
  }finally{read.mockRestore();await f.close();}
},30000);

applicationTest('native SDK Goal completion withdraws an older queued Goal command without a false failure notice',async()=>{
  const {pathToFileURL}=await import('node:url');
  const {join}=await import('node:path');
  const f=await fixture();
  try{
    const primary=await f.send('Finish unrelated running work');await f.entered.promise;
    await f.command('/goal Already completed objective');await f.until(async()=> (await f.queue()).length===1);
    const queued=(await f.queue())[0]!;
    const original=f.root.query('SELECT id,content FROM messages WHERE is_bot_message=0 ORDER BY rowid').all();
    const addon=installGoalFixture();
    const complete=addon.createGoalTools(()=> 'web:default').find((tool:any)=>tool.name==='goal_complete')!;
    await f.scope(()=>complete.execute('external-completion',{summary:'Verified complete before queued command ran',evidence:['Authorized completion while an ordinary turn was active']},undefined,undefined,{} as never));
    expect(f.state()).toMatchObject({status:'complete',lifecycle_generation:2});
    const human=await f.send('Keep this human follow-up','queue');
    f.held.release();
    await f.until(()=>f.status(queued.row_id)==='unanswered'&&f.status(human.submission_id)==='done');
    expect(f.status(primary.submission_id)).toBe('done');expect(f.calls()).toBe(2);
    const status=f.root.query("SELECT json_extract(record,'$.reason') reason FROM submissions WHERE id=?").get(queued.row_id);
    expect(status).toEqual({reason:'aborted'});
    expect(f.root.query('SELECT id,content FROM messages WHERE is_bot_message=0 ORDER BY rowid').all().slice(0,2)).toEqual(original);
    const replies=f.root.query('SELECT content FROM messages WHERE is_bot_message=1').all() as {content:string}[];
    expect(replies).toHaveLength(2);expect(replies.every(row=>!row.content.includes('Turn failed'))).toBe(true);
    expect(f.root.query('SELECT * FROM service_effect_s01_operations').all()).toEqual([]);
  }finally{await f.close();}
},30000);
