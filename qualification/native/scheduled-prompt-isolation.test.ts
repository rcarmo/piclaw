import './src/test-guard.js';
import {expect,spyOn,test} from 'bun:test';
import {barrier} from './src/fixture.js';
import {nativeGoalFixture} from './src/native-goal-default-fixture.js';
import {createTask} from '../../runtime/src/db/tasks.js';
import {startSchedulerLoop,stopSchedulerLoop,type SchedulerDeps} from '../../runtime/src/task-scheduler.js';
import * as stores from '../../runtime/src/service-effects/current-piclaw/scheduled-run-store.js';
import {HostConversationRuntime} from '../../runtime/durable-engine/src/host-runtime.js';
import {modelFailureNotice,parseModelFailure} from '../../runtime/durable-engine/src/host-model-failure.js';

test('expired scheduled prompt authority does not abort a concurrent foreground generation',async()=>{
  const f=await nativeGoalFixture(),entered=barrier(),expired=barrier();
  const capture=HostConversationRuntime.prototype.captureRunSource;
  let submissionId:number|undefined,leaseExpiresAt:number|undefined;
  const makeStore=stores.createCurrentPiclawScheduledRunStore;
  const storeSpy=spyOn(stores,'createCurrentPiclawScheduledRunStore').mockImplementation((db,options)=>{
    const result=makeStore(db,options);
    if(result.ok){
      const claim=result.value.claimDue.bind(result.value);
      result.value.claimDue=async request=>{
        const claimed=await claim({...request,leaseDurationMs:2_500});
        if(claimed.ok&&claimed.value[0])leaseExpiresAt=Date.parse(claimed.value[0].record.leaseExpiresAt);
        return claimed;
      };
    }
    return result;
  });
  const captureSpy=spyOn(HostConversationRuntime.prototype,'captureRunSource').mockImplementation(async function(this:HostConversationRuntime,conversationId,taskId){
    const scheduled=f.root.query("SELECT source_id,submission_id FROM piclaw_durable_bindings_v1 WHERE conversation_id=? AND operation_id LIKE 'native-scheduled:%'").get(conversationId) as {source_id:string;submission_id:number}|null;
    if(scheduled&&!submissionId){
      submissionId=scheduled.submission_id;
      entered.release();await expired.promise;
    }
    return capture.call(this,conversationId,taskId);
  });
  const sent:string[]=[];let stop:(()=>Promise<void>)|undefined;
  try{
    const primary=await f.send('Keep this foreground request running');await f.entered.promise;
    const steered=await f.send('Keep this instruction in the same foreground run','steer');
    const due=new Date(Date.now()-1000).toISOString();
    createTask({id:'expire-at-prompt',chat_jid:'web:default',prompt:'Must not reach the provider',task_kind:'agent',schedule_type:'once',schedule_value:due,next_run:due,status:'active',notify_on_complete:false,created_at:due});
    const deps:SchedulerDeps={queue:f.channel.queue,agentPool:f.pool,sendMessage:async(_chat,text)=>{sent.push(text);}};
    stop=startSchedulerLoop(deps);
    await entered.promise;await stop();
    expect(submissionId).toBeGreaterThan(0);expect(f.status(submissionId!)).toBe('placed');
    if(leaseExpiresAt===undefined)throw Error('Scheduled lease missing');
    await f.until(()=>Date.now()>=leaseExpiresAt!);
    expired.release();await f.until(()=>f.status(submissionId!)==='unanswered');
    expect(f.calls()).toBe(1); // The held foreground generation is the only provider call.
    const {detail}=f.root.query("SELECT json_extract(record,'$.detail') AS detail FROM submissions WHERE id=?").get(submissionId!) as {detail:string};
    f.held.release();await f.until(()=>['done','unanswered'].includes(f.status(primary.submission_id)??''));
    expect(f.status(primary.submission_id)).toBe('done');
    await f.until(()=>f.status(steered.submission_id)==='done');
    expect(parseModelFailure(detail)).toMatchObject({phase:'source',category:'scheduled_source_lost'});
    expect(modelFailureNotice(detail,submissionId!)).toContain('Piclaw stopped only this run');
    expect(modelFailureNotice(detail,submissionId!)).not.toContain('Upstream error');expect(sent).toEqual([]);
    const before=f.calls(),next=await f.send('Fresh request after scheduled expiry');
    await f.until(()=>f.status(next.submission_id)==='done');
    stop=startSchedulerLoop(deps);
    const occurrence=()=>f.root.query("SELECT state,result_status,error_code FROM service_effect_s07_occurrences WHERE task_id='expire-at-prompt'").get() as {state:string;result_status:string|null;error_code:string|null}|null;
    await f.until(()=>occurrence()?.state==='completed');
    expect(occurrence()).toEqual({state:'completed',result_status:'error',error_code:'scheduled_run_interrupted'});
    expect(f.calls()).toBe(before+1);expect(sent).toEqual([]);
    expect(f.root.query("SELECT count(*) AS n FROM submissions WHERE json_extract(request_id,'$') LIKE 'scheduled:%'").get()).toEqual({n:1});
  }finally{expired.release();f.held.release();captureSpy.mockRestore();storeSpy.mockRestore();await stop?.();await stopSchedulerLoop();await f.close();}
},30_000);
