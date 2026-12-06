import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { chmodSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { createModels, fauxAssistantMessage, fauxProvider } from '@earendil-works/pi-ai';
import { Harness, UserEntry, createRegistry } from '@earendil-works/pi-durable';
import { SqliteStorage } from '@earendil-works/pi-durable/storage/sqlite';
import { initializeDatabaseSchema } from '../../src/db/connection.js';
import { restoreLegacyTimeline } from '../../src/session-import/restore-legacy-timeline.js';
import { BunSqliteDatabase } from '../src/bun-sqlite.js';
import { ApplicationConversations } from '../src/application-conversations-doc.js';
import { renderContinuation, restoreSessionContinuity, type TimelineContextRow } from '../src/offline-session-continuity.js';

const date='2024-01-02T03:04:05.000Z';
const model={provider:'faux',modelId:'faux-1'};
const row=(content:string,role:'user'|'assistant'|'status'='user'):TimelineContextRow=>({rowid:1,timestamp:date,content,
  is_bot_message:Number(role!=='user'),is_terminal_agent_reply:Number(role==='assistant'),is_steering_message:0});

test('budget is based on bytes, not dates or message count; quote dialogue without replaying commands and status posts',()=>{
  const chosen=renderContinuation([row('later reply','assistant'),row('private status','status'),row('/bash something'),row('earlier question')],1024);
  expect(chosen.text!.indexOf('earlier question')).toBeLessThan(chosen.text!.indexOf('later reply'));
  expect(chosen.text).not.toContain('private status');
  expect(chosen.text).not.toContain('/bash');
  expect(chosen.text).toContain('2024-01-02');
  const long=renderContinuation([row('Ω'.repeat(10_000)+'tail'),row('older')],1024);
  expect(long).toMatchObject({included:1,omitted:1,clipped:1});
  expect(long.text).toContain('tail');
  expect(Buffer.byteLength(long.text!.split('\n').at(-1)!)).toBeLessThan(1024);
});

for (const existingPost of [true,false]) test(`first SDK request sees migrated context and Classic can allocate new posts (${existingPost?'existing':'empty'} timeline)`, async()=>{
  const dir=mkdtempSync(join(process.env.PICLAW_WORKSPACE!, 'session-continuity-'));
  const source=join(dir,'legacy.db'),candidate=join(dir,'candidate.db');
  chmodSync(dir,0o700);
  try {
    using old=new Database(source);
    old.exec(`CREATE TABLE chat_cursors(inflight_message_id TEXT);
      CREATE TABLE chat_branches(branch_id TEXT,chat_jid TEXT,parent_branch_id TEXT,agent_name TEXT,archived_at TEXT);
      CREATE TABLE chats(jid TEXT,name TEXT);
      CREATE TABLE messages(id TEXT,chat_jid TEXT,sender TEXT,sender_name TEXT,content TEXT,screen_hint TEXT,content_blocks TEXT,
        link_previews TEXT,annotations TEXT,thread_id INTEGER,timestamp TEXT,is_from_me INTEGER,is_bot_message INTEGER,is_terminal_agent_reply INTEGER,is_steering_message INTEGER);
      CREATE TABLE media(id INTEGER,filename TEXT,content_type TEXT,data BLOB,thumbnail BLOB,metadata TEXT,created_at TEXT);
      CREATE TABLE message_media(message_rowid INTEGER,media_id INTEGER);
      INSERT INTO chat_branches VALUES('first','web:original',NULL,'original',NULL),('second','web:old',NULL,'old',NULL),('arch','web:archive',NULL,'archive','2024-01-01');
      INSERT INTO chats VALUES ('web:original','Original title'),('web:old','Old title'),('web:archive','Archived');
      INSERT INTO messages(id,chat_jid,timestamp,content,is_bot_message,is_terminal_agent_reply,is_steering_message,thread_id)
        VALUES('first-msg','web:original','${date}','LEGACY CARRY ME /media/42 /media/43 /media/1',0,0,0,1),('reply','web:original','${date}','a reply',1,1,0,1),
        ('inactive','web:old','${date}','INACTIVE CONTEXT',0,0,0,3),('archive','web:archive','${date}','DO NOT CARRY',0,0,0,4);
      INSERT INTO media VALUES (42,'small.bin','application/octet-stream',X'4142',NULL,NULL,'${date}'),(43,'private.bin','application/octet-stream',X'4344',NULL,NULL,'${date}');
      INSERT INTO message_media VALUES (1,42),(4,43);`);
    const emptySessions=Array.from({length:34},(_,i)=>({sourceChatJid:`web:empty-${i}`,targetChatJid:`web:empty-${i}`,handle:`empty-${i}`}));
    for (const {sourceChatJid,handle} of emptySessions) {
      old.query('INSERT INTO chats VALUES (?,?)').run(sourceChatJid,handle);
      old.query('INSERT INTO chat_branches VALUES (?,?,NULL,?,NULL)').run(handle,sourceChatJid,handle);
    }
    old.close();const unchanged=readFileSync(source);
    using sqlite=new Database(candidate);
    initializeDatabaseSchema(sqlite);
    sqlite.exec(`INSERT INTO chats VALUES ('web:renamed','Original',NULL),('web:old','Old',NULL);
      INSERT INTO chat_branches(branch_id,chat_jid,root_chat_jid,agent_name,created_at,updated_at) VALUES
      ('v4-a','web:renamed','web:renamed','wrong-generated-name','${date}','${date}');
      ${existingPost ? "INSERT INTO messages(rowid,id,chat_jid,content,timestamp,is_bot_message) VALUES (10,'post-v4','web:renamed','NEWER V4 POST','2026-12-06T00:00:00.000Z',0);" : ''}
      INSERT INTO media(id,filename,content_type,data) VALUES(1,'existing.bin','application/octet-stream',X'FF');`);
    sqlite.close();chmodSync(candidate,0o600);
    const models=createModels(), faux=fauxProvider({tokensPerSecond:100_000});models.setProvider(faux.provider);
    const open=()=>SqliteStorage.open(new BunSqliteDatabase(candidate,undefined,{create:false,checkpoint:'builtin'}));
    const seed=await Harness.open(await open(),{models,registry:createRegistry()},context);
    const root=await seed.root(context);
    const existing=await seed.createConversation({ownership:{kind:'ownerless'}},context);
    await root.configure({model},context);await existing.configure({model},context);
    await seed.commit(async tx=>{
      const app=await tx.doc(ApplicationConversations,root.id);
      app.domain='fixture-domain';
      app.bindings.push({chatJid:'web:renamed',branchId:'v4-a',conversationId:existing.id,sessionId:'fixture-session'});
      await tx.appendEntry(UserEntry,existing.id,{model:[{role:'user',timestamp:0,content:'V4 NEWER MESSAGE'}]});
    },context);
    await seed.close(context);
    const sessions=[{sourceChatJid:'web:original',targetChatJid:'web:renamed',handle:'original'},{sourceChatJid:'web:old',targetChatJid:'web:old',handle:'old'},...emptySessions];
    await expect(restoreLegacyTimeline({source,candidate,sessions:sessions.slice(0,32)})).rejects.toThrow('Mapping must cover every');
    const timeline=await restoreLegacyTimeline({source,candidate,sessions});
    expect(timeline).toMatchObject({sessions:36,legacyMessages:3,preservedMessages:Number(existingPost),media:1,linkedMedia:1,unresolvedThreads:0,missingMedia:1,excludedMediaReferences:1});
    expect(await restoreLegacyTimeline({source,candidate,sessions})).toMatchObject({alreadyCopied:true});
    using copied=new Database(candidate,{readonly:true});
    const output=copied.query('SELECT rowid,thread_id,content FROM messages WHERE chat_jid=? ORDER BY rowid').all('web:renamed') as {rowid:number;thread_id:number;content:string}[];
    if (existingPost) expect(output.at(-1)).toMatchObject({rowid:10,content:'NEWER V4 POST'});
    else expect(output.map(row=>row.rowid)).toEqual([1,2]);
    expect(output[0]?.content).toBe('LEGACY CARRY ME /media/2 #unavailable-legacy-media-43 #unavailable-legacy-media-1');
    expect(output[1]?.thread_id).toBe(output[0]?.rowid);
    expect(copied.query('SELECT name FROM chats WHERE jid=?').values('web:renamed')).toEqual([['Original title']]);
    copied.close();
    const report=await restoreSessionContinuity({source,candidate,sessions});
    expect(report).toMatchObject({importedContext:2,existingContexts:1,providerRequests:0,quickCheck:'ok'});
    expect(report.sessions[0]).toMatchObject({previousModelMessages:1,activeModelMessages:2});
    expect(report.sessions[1]).toMatchObject({previousModelMessages:0,activeModelMessages:1});
    const repeated=await restoreSessionContinuity({source,candidate,sessions});
    expect(repeated.sessions.map(s=>s.activeModelMessages)).toEqual([2,1,...emptySessions.map(()=>0)]);
    expect(readFileSync(source)).toEqual(unchanged);
    const resumed=await Harness.open(await open(),{models,registry:createRegistry()},context);
    try {
      let requests=0;
      faux.setResponses([request=>{
        requests++;
        const actual=JSON.stringify(request.messages);
        expect(actual).toContain('LEGACY CARRY ME');
        expect(actual).toContain('V4 NEWER MESSAGE');
        expect(actual).toContain('resume the work');
        expect(actual).not.toContain('INACTIVE CONTEXT');
        expect(actual).not.toContain('DO NOT CARRY');
        return fauxAssistantMessage('continuity verified');
      }]);
      const c=(await resumed.conversation(existing.id,context))!;
      const pending=await c.submit({type:'input',content:'resume the work'},context);
      resumed.resume();
      expect((await pending.wait(context)).status).toBe('done');expect(requests).toBe(1);
    } finally {await resumed.close(context);}
    using damage=new Database(candidate,{create:false});
    const next = damage.query("INSERT INTO messages(id,chat_jid,content,timestamp) VALUES ('next','web:renamed','new Classic post',?)").run(date);
    expect(Number(next.lastInsertRowid)).toBeGreaterThan(existingPost?10:3);
    damage.query("UPDATE media SET data=X'00' WHERE id=2").run();
    await expect(restoreLegacyTimeline({source,candidate,sessions})).rejects.toThrow('previously copied timeline differs');
    damage.query("UPDATE media SET data=X'4142' WHERE id=2").run();
    expect(await restoreLegacyTimeline({source,candidate,sessions})).toMatchObject({alreadyCopied:true});
    damage.query("UPDATE messages SET content='edited since migration' WHERE id='first-msg'").run();
    damage.close();
    await expect(restoreLegacyTimeline({source,candidate,sessions})).rejects.toThrow('previously copied timeline differs');
  } finally {rmSync(dir,{recursive:true,force:true});}
},15000);
