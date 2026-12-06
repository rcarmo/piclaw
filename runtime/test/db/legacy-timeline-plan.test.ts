import { expect,test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtempSync,readFileSync,rmSync } from 'node:fs';
import { join } from 'node:path';
import { planLegacyTimeline } from '../../src/session-import/legacy-timeline-plan.js';

const cutoff='2026-11-06T17:29:00.000Z';
function fixture(body: (file: string, database: Database) => void) {
  const dir=mkdtempSync(join(process.env.PICLAW_WORKSPACE!, 'timeline-plan-'));
  const file=join(dir,'legacy.db');
  const db=new Database(file,{create:true});
  try {
    db.exec(`CREATE TABLE chats(jid TEXT,name TEXT);
      CREATE TABLE chat_branches(branch_id TEXT,chat_jid TEXT,parent_branch_id TEXT,agent_name TEXT,archived_at TEXT);
      CREATE TABLE chat_cursors(chat_jid TEXT,inflight_message_id TEXT);
      CREATE TABLE messages(chat_jid TEXT,timestamp TEXT,content TEXT);
      INSERT INTO chats VALUES ('web:root','Original root'),('web:root:branch:leaf','Original leaf title'),('web:archived','Archive'),('web:archived:branch:leaf','Child of archive');
      INSERT INTO chat_branches VALUES ('root','web:root',NULL,'root',NULL),('leaf','web:root:branch:leaf','root','original-leaf',NULL),
        ('archive','web:archived',NULL,'archived','2026-11-05'),('hidden','web:archived:branch:leaf','archive','hidden',NULL);
      INSERT INTO messages VALUES ('web:root','2024-01-01T10:00:00.000Z','inactive'),
        ('web:root:branch:leaf','2026-06-01T10:00:00.000Z','OLD_PRIVATE_MESSAGE'),('web:root:branch:leaf','${cutoff}','RECENT_PRIVATE_MESSAGE'),
        ('web:archived','2026-11-09T10:00:00.000Z','archived'),('web:archived:branch:leaf','2026-11-10T10:00:00.000Z','archived ancestor'),
        ('web:unknown','2026-11-09T10:00:00.000Z','unknown'),('telegram:non-web','2026-11-10T10:00:00.000Z','unselected');`);
    body(file,db);
  } finally { db.close(); rmSync(dir,{recursive:true,force:true}); }
}

test('includes long-inactive and empty sessions, retaining original names and timeline counts', () => fixture((file) => {
  const empty = new Database(file);
  empty.exec(`INSERT INTO chats VALUES ('web:empty','No timeline'); INSERT INTO chat_branches VALUES ('empty','web:empty',NULL,'empty',NULL);`);
  empty.close();
  const before=readFileSync(file);
  const plan=planLegacyTimeline(file);
  expect(plan.sessions).toEqual([
    { chatJid:'web:empty',branchId:'empty',originalHandle:'empty',originalTitle:'No timeline',parentChatJid:null,parentSelected:true,lastActivity:null,timelineRows:0 },
    { chatJid:'web:root',branchId:'root',originalHandle:'root',originalTitle:'Original root',parentChatJid:null,parentSelected:true,lastActivity:'2024-01-01T10:00:00.000Z',timelineRows:1 },
    { chatJid:'web:root:branch:leaf',branchId:'leaf',originalHandle:'original-leaf',originalTitle:'Original leaf title',
    parentChatJid:'web:root',parentSelected:true,lastActivity:cutoff,timelineRows:2 }]);
  expect(plan.skipped).toEqual([{chatJid:'web:archived',reason:'archived'},{chatJid:'web:archived:branch:leaf',reason:'archived'},{chatJid:'web:unknown',reason:'unregistered'}]);
  expect(plan.blockers).toEqual([]);
  expect(JSON.stringify(plan)).not.toContain('PRIVATE_MESSAGE');
  expect(readFileSync(file)).toEqual(before);
}));

test('selects every chat beyond the separate JSONL importer’s 32-source limit', () => fixture((file,db) => {
  db.transaction(() => {
    const chat=db.query('INSERT INTO chats VALUES (?,?)');
    const branch=db.query('INSERT INTO chat_branches VALUES (?,?,NULL,?,NULL)');
    const message=db.query('INSERT INTO messages VALUES (?,?,?)');
    for (let i=0;i<80;i++) {
      const handle=`bulk-${String(i).padStart(2,'0')}`;
      const jid=`web:${handle}`;
      chat.run(jid,handle);
      branch.run(handle,jid,handle);
      message.run(jid,'2026-06-01T10:00:00.000Z','older visible message');
      message.run(jid,cutoff,'qualifying activity');
    }
  }).immediate();
  const plan=planLegacyTimeline(file);
  expect(plan.blockers).toEqual([]);
  expect(plan.sessions).toHaveLength(82);
  expect(plan.sessions.filter(s=>s.originalHandle.startsWith('bulk-')).map(s=>s.originalHandle))
    .toEqual(Array.from({length:80},(_,i)=>`bulk-${String(i).padStart(2,'0')}`));
  expect(plan.sessions.reduce((n,s)=>n+s.timelineRows,0)).toBe(163);
}));

test('reports name conflicts rather than generating suffixed handles', () => fixture((file,db) => {
  db.exec(`UPDATE chat_branches SET agent_name='original-leaf' WHERE branch_id='root'; INSERT INTO messages VALUES ('web:root','${cutoff}','also selected');`);
  expect(planLegacyTimeline(file).blockers).toEqual([
    {chatJid:'web:root',reason:'duplicate-original-handle'},{chatJid:'web:root:branch:leaf',reason:'duplicate-original-handle'},
  ]);
}));

test('reports broken lineage, accepts the legacy default and refuses unsupported stores', () => fixture((file,db) => {
  db.exec(`INSERT INTO chats VALUES ('web:default','Default'); INSERT INTO messages VALUES ('web:default','${cutoff}','default history');`);
  expect(planLegacyTimeline(file).sessions[0]).toMatchObject({chatJid:'web:default',originalHandle:'default'});
  db.exec(`UPDATE chat_branches SET parent_branch_id='missing' WHERE branch_id='leaf'`);
  const broken=planLegacyTimeline(file);
  expect(broken.blockers).toEqual([{chatJid:'web:root:branch:leaf',reason:'missing-ancestor'}]);
  expect(broken.sessions.find(s=>s.branchId==='leaf')).toMatchObject({missingAncestor:'missing',parentSelected:false});
  db.exec(`PRAGMA application_id=1346978612`);
  expect(() => planLegacyTimeline(file)).toThrow('legacy PiClaw v3 database');
}));
