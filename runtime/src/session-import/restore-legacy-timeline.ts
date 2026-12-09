import { durableIndexedText } from '../db/durable-indexed-text.js';
import { Database } from 'bun:sqlite';
import { createHash } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { getRuntimeConfigPaths } from '../core/config.js';
import { closeDatabase, getDb, initDatabase, ensureChatBranch, renameChatBranchIdentity } from '../db.js';
import { attachMediaToMessageInDatabase } from '../db/media.js';
import { acquireRuntimeLock } from '../runtime/single-instance.js';
import { planLegacyTimeline } from './legacy-timeline-plan.js';

export type TimelineMigrationMapping = { sourceChatJid: string; targetChatJid: string; handle: string };
const receiptKey='offline.v3.timeline-copy.v1';
const fields='id,chat_jid,sender,sender_name,content,screen_hint,content_blocks,link_previews,annotations,thread_id,timestamp,is_from_me,is_bot_message,is_terminal_agent_reply,is_steering_message';
type LegacyRow = { rid: number; id: string; chat_jid: string; sender: string | null; sender_name: string | null; content: string | null;
  screen_hint: string | null; content_blocks: string | null; link_previews: string | null; annotations: string | null;
  thread_id: number | null; timestamp: string; is_from_me: number | null; is_bot_message: number | null;
  is_terminal_agent_reply: number | null; is_steering_message: number | null };
// Match local, root-relative media references, not paths on external hosts.
const refs=()=>/(?:(?<![A-Za-z0-9_./-])\/media\/|"media_id"\s*:\s*)(\d+)\b/g;
const n=(db:Database,sql:string)=>Number(db.query(sql).values()[0]?.[0]);
const mediaFields='filename,content_type,data,thumbnail,metadata,created_at';
function sealMedia(hash: ReturnType<typeof createHash>, id: number, row: readonly unknown[] | undefined) {
  hash.update(JSON.stringify([id, row?.map(cell=>cell instanceof Uint8Array ? { bytes:cell.byteLength } : cell)]));
  for (const cell of row??[]) if (cell instanceof Uint8Array) hash.update(cell);
}

/** Copy Root timeline data into an already-native, private offline candidate.
 * Does not touch SDK store rows, old task state, credentials or provider settings. */
export async function restoreLegacyTimeline(options: {source:string;candidate:string; sessions:readonly TimelineMigrationMapping[]}) {
  const source=realpathSync(options.source), candidate=resolve(options.candidate), dir=dirname(candidate);
  const file=lstatSync(candidate), original=lstatSync(source);
  if(candidate!==realpathSync(candidate)||!file.isFile()||file.nlink!==1||(file.mode&0o077)||(lstatSync(dir).mode&0o077)
    ||(file.dev===original.dev&&file.ino===original.ino)) throw Error('Expected a separate private v4 candidate');
  if (!Array.isArray(options.sessions) || !options.sessions.length) throw Error('Expected a complete session mapping');
  const plan=planLegacyTimeline(source);
  const patches=new Map(options.sessions.map(x=>[x.sourceChatJid,x]));
  if (patches.size!==options.sessions.length || new Set(options.sessions.map(x=>x.targetChatJid)).size!==options.sessions.length
    || plan.sessions.length!==options.sessions.length || plan.blockers.some(b=>b.reason!=='missing-ancestor') || plan.sessions.some(s=>{
      const target=patches.get(s.chatJid); return !target || target.handle!==s.originalHandle || !/^web:[a-zA-Z0-9:._-]+$/.test(target.targetChatJid);
    })) throw Error('Mapping must cover every non-archived session with its original handle and an unambiguous destination');
  const lock=acquireRuntimeLock({lockPath:join(dir,'runtime.lock'),strictOwnership:true,maintenance:true});
  const check=()=>{lock.assertCurrentOwner();const current=lstatSync(candidate);if(current.dev!==file.dev||current.ino!==file.ino)throw Error('Candidate identity changed');};
  let sourceDb: Database | undefined;
  let rootOpened = false;
  try{
    check();
    const legacy = sourceDb = new Database(source,{readonly:true,create:false});
    {
      using inspect = new Database(candidate,{readonly:true,create:false});
      if (!inspect.query(`SELECT 1 FROM documents WHERE owner_id=1 AND kind=? AND retired_at IS NULL`).get(durableIndexedText(inspect)('app.application-conversations'))) throw Error('Candidate must already have a native application manifest');
    }
    initDatabase({...getRuntimeConfigPaths(),databasePath:candidate,storeDir:dir});
    rootOpened = true;
    const db=getDb();
    return legacy.transaction(()=>db.transaction(()=>{
      check();
      if(db.query(`SELECT 1 FROM tasks WHERE status<>'terminal' UNION ALL SELECT 1 FROM submissions WHERE status NOT IN ('done','unanswered')
        UNION ALL SELECT 1 FROM service_effect_s01_chats WHERE active_operation_id IS NOT NULL
        UNION ALL SELECT 1 FROM service_effect_s01_sources WHERE state NOT IN ('consumed','disposed')
        UNION ALL SELECT 1 FROM service_effect_s01_operations WHERE phase<>'terminal'
        UNION ALL SELECT 1 FROM service_effect_s01_queued_inputs WHERE state NOT IN ('consumed','disposed') LIMIT 1`).get()) throw Error('Candidate has unsettled work');
      const rows=(legacy.query(`SELECT rowid rid,${fields} FROM messages ORDER BY rowid`).all() as LegacyRow[]).filter(r=>patches.has(r.chat_jid));
      if(rows.length!==plan.sessions.reduce((sum,s)=>sum+s.timelineRows,0) || rows.some(r=>!r.id || !Number.isSafeInteger(r.rid)||r.rid<=0)) throw Error('Source timeline changed');
      const seal=createHash('sha256');seal.update(JSON.stringify(plan.sessions));for(const row of rows)seal.update(JSON.stringify(row));seal.update(JSON.stringify(options.sessions));
      const copiedRowsHash = (first: number, last: number) => {
        const hash = createHash('sha256');
        for (const row of db.query(`SELECT rowid,${fields} FROM messages WHERE rowid BETWEEN ? AND ? ORDER BY rowid`).iterate(first, last)) {
          hash.update(JSON.stringify(row));
        }
        const mediaIds = new Set<number>();
        for (const link of db.query<{message_rowid:number;media_id:number},[number,number]>(
          'SELECT message_rowid,media_id FROM message_media WHERE message_rowid BETWEEN ? AND ? ORDER BY message_rowid,media_id').iterate(first,last)) {
          hash.update(JSON.stringify(link)); mediaIds.add(link.media_id);
        }
        const readMedia = db.query(`SELECT ${mediaFields} FROM media WHERE id=?`);
        for (const id of mediaIds) sealMedia(hash,id,readMedia.values(id)[0]);
        return hash.digest('hex');
      };
      const countBefore = n(db,'SELECT count(*) FROM messages');
      const min=Math.min(0,n(db,'SELECT coalesce(min(rowid),0) FROM messages'));
      // An empty candidate can retain positive v3 row IDs. Inserting only
      // negative IDs into an empty table would make SQLite assign the next
      // ordinary post a nonpositive ID, which the web admission path refuses.
      if (countBefore && n(db,'SELECT max(rowid) FROM messages') <= 0) {
        throw Error('Candidate has no positive timeline row ID to preserve ordinary post allocation');
      }
      const offset=countBefore ? n(legacy,'SELECT coalesce(max(rowid),0) FROM messages')-min+1 : 0;
      const rowMap=new Map(rows.map(r=>[r.rid,{target:r.rid-offset,chat:r.chat_jid}]));
      const firstRow=rows.length ? rows[0]!.rid-offset : 0, lastRow=rows.length ? rows.at(-1)!.rid-offset : -1;
      if (!Number.isSafeInteger(firstRow) || !Number.isSafeInteger(lastRow)) throw Error('Historical row ID range is not representable');
      const oldMedia=legacy.query(`SELECT ${mediaFields} FROM media WHERE id=?`);
      const links=legacy.query<{message_rowid:number;media_id:number;chat_jid:string|null},[]>(`SELECT a.message_rowid,a.media_id,m.chat_jid FROM message_media a LEFT JOIN messages m ON m.rowid=a.message_rowid ORDER BY 1,2`).all();
      const attached=new Map<number,Set<number>>(), mediaOwners=new Map<number,Set<string|null>>();
      const add=(rid:number,id:number)=>{const a=attached.get(rid)??new Set<number>();a.add(id);attached.set(rid,a);};
      for (const link of links) {
        const owners=mediaOwners.get(link.media_id)??new Set<string|null>();owners.add(link.chat_jid);mediaOwners.set(link.media_id,owners);
        if(rowMap.has(link.message_rowid))add(link.message_rowid,link.media_id);
      }
      let excludedMediaReferences=0;
      for(const r of rows)for(const value of [r.content,r.content_blocks,r.link_previews])for(const hit of value?.matchAll(refs())??[]) {
        const id=Number(hit[1]), owners=mediaOwners.get(id);
        if (owners && !owners.has(r.chat_jid)) { excludedMediaReferences++; continue; }
        add(r.rid,id);
      }
      for (const [rid,ids] of attached) seal.update(JSON.stringify([rid,[...ids].sort((a,b)=>a-b)]));
      const referencedIds = new Set([...attached.values()].flatMap(ids=>[...ids]));
      const prev=db.query<{value:string},[string]>('SELECT value FROM router_state WHERE key=?').get(receiptKey);
      if (prev) {
        for (const id of referencedIds) sealMedia(seal,id,oldMedia.values(id)[0]);
        const saved=JSON.parse(prev.value);
        if (saved.fingerprint!==seal.digest('hex') || !Number.isSafeInteger(saved.firstRow) || !Number.isSafeInteger(saved.lastRow)
          || copiedRowsHash(saved.firstRow, saved.lastRow)!==saved.copiedRowsHash) throw Error('Source or previously copied timeline differs from receipt');
        for (const m of options.sessions) {
          if (!db.query('SELECT 1 FROM chat_branches WHERE chat_jid=? AND agent_name=? AND archived_at IS NULL').get(m.targetChatJid,m.handle)) throw Error('Previously copied session identity changed');
        }
        return {...saved,alreadyCopied:true};
      }
      const media=new Map<number,number>();
      const missingMedia:number[]=[];
      const insertMedia=db.prepare('INSERT INTO media(filename,content_type,data,thumbnail,metadata,created_at) VALUES (?,?,?,?,?,?)');
      for(const id of referencedIds){
        const data=oldMedia.values(id)[0];sealMedia(seal,id,data);if(!data){missingMedia.push(id);continue;}
        media.set(id,Number(insertMedia.run(...data).lastInsertRowid));
      }
      // Missing and differently owned IDs must not fall through to an unrelated
      // attachment with the same numeric ID in the new store.
      const rewrite=(rid:number,value:string|null)=>value?.replace(refs(),(match,id)=>{
        const next=attached.get(rid)?.has(Number(id)) ? media.get(Number(id)) : undefined;
        if (next!==undefined) return match.slice(0,-id.length)+next;
        return match.startsWith('/media/') ? `#unavailable-legacy-media-${id}` : `${match.slice(0,-id.length)}null`;
      })??null;
      for(const s of plan.sessions){
        const target=patches.get(s.chatJid)!.targetChatJid;
        const existing=db.query<{archived_at:string|null;agent_name:string},[string]>('SELECT archived_at,agent_name FROM chat_branches WHERE chat_jid=?').get(target);
        if(existing?.archived_at)throw Error('Mapped candidate session is archived');
        db.query(`INSERT INTO chats(jid,name,last_message_time) VALUES(?,?,?) ON CONFLICT(jid) DO UPDATE SET name=excluded.name`).run(target,s.originalTitle,s.lastActivity);
        const branch=existing?renameChatBranchIdentity({chat_jid:target,agent_name:s.originalHandle}):ensureChatBranch({chat_jid:target,agent_name:s.originalHandle});
        if(branch.agent_name!==s.originalHandle)throw Error('Original session handle conflicts');
      }
      const insert=db.prepare(`INSERT INTO messages(rowid,${fields}) VALUES (${Array.from({length:16},()=>'?').join(',')})`);
      let unresolvedThreads=0, linkedMedia=0;
      for(const r of rows){
        const dst=rowMap.get(r.rid)!;
        const thread=r.thread_id===null?undefined:rowMap.get(r.thread_id);
        if(r.thread_id!==null&&thread?.chat!==r.chat_jid)unresolvedThreads++;
        insert.run(dst.target,r.id,patches.get(r.chat_jid)!.targetChatJid,r.sender,r.sender_name,rewrite(r.rid,r.content),r.screen_hint,
          rewrite(r.rid,r.content_blocks),rewrite(r.rid,r.link_previews),r.annotations,r.thread_id===null?null:thread?.chat===r.chat_jid?thread.target:dst.target,
          r.timestamp,r.is_from_me,r.is_bot_message,r.is_terminal_agent_reply,r.is_steering_message);
        const ids=[...(attached.get(r.rid)??[])].flatMap(id=>media.has(id)?[media.get(id)!]:[]);
        attachMediaToMessageInDatabase(db,dst.target,ids);linkedMedia+=ids.length;
      }
      for(const m of options.sessions)db.query('UPDATE chats SET last_message_time=(SELECT max(timestamp) FROM messages WHERE chat_jid=?) WHERE jid=?').run(m.targetChatJid,m.targetChatJid);
      if(n(db,'SELECT count(*) FROM messages')!==countBefore+rows.length)throw Error('Copy changed existing timeline rows');
      check();
      const report={fingerprint:seal.digest('hex'),firstRow,lastRow,copiedRowsHash:copiedRowsHash(firstRow,lastRow),sessions:plan.sessions.length,legacyMessages:rows.length,preservedMessages:countBefore,media:media.size,linkedMedia,missingMedia:missingMedia.length,
        excludedMediaReferences,unresolvedThreads,missingAncestors:plan.blockers.filter(c=>c.reason==='missing-ancestor').length};
      db.query('INSERT INTO router_state(key,value) VALUES (?,?)').run(receiptKey,JSON.stringify(report));
      return {...report,alreadyCopied:false};
    }).immediate())();
  }finally{
    try{sourceDb?.close();if (rootOpened) await closeDatabase();}finally{lock.release();}
  }
}
