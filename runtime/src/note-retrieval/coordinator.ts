import { admitSqliteWrite } from "../db/sqlite-async-admission.js";
import { randomUUID } from 'node:crypto';
import { workspaceIndexPolicySnapshot } from '../core/workspace-index-policy.js';
import type { WorkspaceIndexPause, WorkspaceIndexPacing } from '../core/workspace-index-pacing.js';
import { lstatSync } from 'node:fs';
import { join } from 'node:path';
import { getDb, openWorkspaceIndexDatabase } from '../db/connection.js';
import { admitNoteIndexStore, captureNoteIndexBinding, receiveNoteIndexBinding, NoteIndexDenied } from './access.js';
import { ensureNoteSchema, NOTE_INDEX_FORMAT } from './schema.js';
import { CHUNKER_VERSION, chunkMarkdown, NoteChunkerExclusionError } from './chunker.js';
import { admittedNotePath, NOTE_LIMITS, NoteScanLimited, NoteSourceExcluded, readNote, walkNotes } from './files.js';

interface State { namespace:string|null; binding:string|null; format:string|null; published:number|null; staging:number|null; sequence:number; dirty:number; coverage:number; state:string; last_complete:number|null; reason:string|null; exclusions:number; writer_pid:number|null }
const tableExists=()=>Boolean(getDb().query("SELECT 1 FROM sqlite_master WHERE name='note_retrieval_state'").get());
const state=()=>getDb().query('SELECT * FROM note_retrieval_state WHERE id=1').get() as State;
const bindingKey=(binding:ReturnType<typeof captureNoteIndexBinding>)=>JSON.stringify(binding);
function completedPublication(row: State) {
  return row.published !== null && row.staging === null && row.writer_pid === null &&
    (row.state === 'ready' || (row.state === 'limited' && row.reason === 'excluded_sources' && row.exclusions > 0));
}
export function noteIndexStatus(): {state:string;lastComplete:number|null;generation:number|null;scopeDirty:number;coverage:number;refreshDue:boolean} {
  const {validate}=admitNoteIndexStore();validate();
  if(!tableExists())return {state:'never_indexed',lastComplete:null,generation:null,scopeDirty:0,coverage:0,refreshDue:true};
  const row=state();let bound=false;try{bound=row.binding===bindingKey(captureNoteIndexBinding())&&row.format===NOTE_INDEX_FORMAT;}catch{validate();}
  validate();const now=Date.now(),overdue=!row.last_complete||now<row.last_complete||now-row.last_complete>=NOTE_LIMITS.reconcileMs;
  return {state:!bound?'never_indexed':row.state==='ready'&&overdue?'stale':row.state,lastComplete:row.last_complete,generation:bound?row.published:null,
    scopeDirty:row.dirty,coverage:row.coverage,refreshDue:!bound||overdue||!completedPublication(row)};
}
/** Metadata invalidation only; never reads or writes note content. */
export function markNoteIndexDirty(paths?: string[]): void | Promise<void> {
  const {validate}=admitNoteIndexStore();validate();if(!tableExists())return;
  const accepted=paths?.filter(admittedNotePath);if(paths&&!accepted?.length)return;
  const db=getDb();const write=()=>{validate();db.query("UPDATE note_retrieval_state SET dirty=dirty+1,coverage=coverage+1,state='stale' WHERE id=1").run();
    const revision=state().dirty;
    for(const name of accepted||['*']) db.query('INSERT INTO note_retrieval_dirty VALUES(?,?,?) ON CONFLICT(path) DO UPDATE SET revision=excluded.revision,reason=excluded.reason').run(name,revision,'refresh_pending');
    validate();
  };
  if(db.inTransaction) write(); else return admitSqliteWrite(db,write,validate);
}

/** Reconcile external edits without staging another generation when all source revisions and exclusions match. */
async function matchesPublishedNotes(db: ReturnType<typeof getDb>, workspace: string, row: State, check: () => void, pause?: WorkspaceIndexPause) {
  if (!completedPublication(row) || !row.namespace) return false;
  const sources = db.query<{path:string;revision:string}, [number, number]>(
    'SELECT path,revision FROM note_retrieval_sources WHERE generation=? LIMIT ?',
  ).all(row.published!, NOTE_LIMITS.files + 1);
  // Excluded symlinks count against the walk's entry limit, not its file limit.
  const exclusions = db.query<{path:string;reason:string}, [number]>('SELECT path,reason FROM note_retrieval_dirty LIMIT ?').all(NOTE_LIMITS.entries + 1);
  if (sources.length > NOTE_LIMITS.files || sources.length + exclusions.length > NOTE_LIMITS.entries ||
      exclusions.length !== row.exclusions || exclusions.some(entry => entry.reason !== 'excluded_sources')) return false;
  const expected = new Map<string, string | null>(sources.map(source => [source.path, source.revision]));
  for (const {path} of exclusions) {
    if (expected.has(path)) return false;
    expected.set(path, null);
  }
  const changed = new Error('published notes differ');
  let publishedBytes = 0;
  let unavailablePath: string | undefined;
  try {
    await walkNotes(workspace, check, async path => {
      if (!expected.has(path)) throw changed;
      const revision = expected.get(path);
      try {
        const source = await readNote(workspace, path, check);
        // Each read is bounded; excluded content does not consume the publication's source-byte limit.
        if (revision === null) {
          chunkMarkdown(source.bytes, row.namespace!, path);
          throw changed; // The formerly excluded note is now eligible.
        }
        publishedBytes += source.bytes.length;
        if (source.revision !== revision || publishedBytes > NOTE_LIMITS.sourceBytes) throw changed;
      } catch (error) {
        if (error === changed) throw error;
        check(); // Revocation, cancellation and deadline are not source failures.
        if (error instanceof NoteSourceExcluded || error instanceof NoteChunkerExclusionError) {
          if (revision !== null) throw changed;
        } else {
          unavailablePath = path;
          throw changed;
        }
      }
      expected.delete(path);
    }, pause);
    return expected.size === 0;
  } catch (error) {
    if (error === changed) return unavailablePath === undefined ? false : { unavailablePath };
    throw error;
  }
}

/** Sole content writer: requires and consumes the coordinator-owned inherited pipe. */
export async function runNoteIndexPhase(options: { rebuild?: boolean; reconcile?: boolean; signal?: AbortSignal; pacing?: WorkspaceIndexPacing } = {}): Promise<void> {
  const admission=receiveNoteIndexBinding(); // Before database open or option access.
  const { signal, pacing }=options;if(signal?.aborted)throw new Error('cancelled');
  const pause = pacing?.pause;
  openWorkspaceIndexDatabase(undefined,admission.validate,admission.binding.databaseIdentity);
  const db=getDb();admission.bindDatabase(db);admission.validate();
  const started=performance.now(),policy=workspaceIndexPolicySnapshot();
  const checkAuthority=()=>{admission.validate();policy.validate();if(signal?.aborted)throw new Error('cancelled');};
  const check=()=>{
    checkAuthority();
    // Do not spend the scan budget on intentional pacing. Cap the credit at
    // one scan budget so a paced worker still has a finite wall-time limit.
    const credit = Math.min(pacing?.pausedMs() ?? 0, NOTE_LIMITS.elapsedMs);
    if(performance.now()-started-credit>=NOTE_LIMITS.elapsedMs)throw new NoteScanLimited();
  };
  // Optional projection schema belongs to this fd3-admitted writer, never core startup.
  await admitSqliteWrite(db,()=>ensureNoteSchema(db),check,signal,undefined,check);
  check();
  const purge=(generation:number)=>{db.query('DELETE FROM note_retrieval_fts WHERE generation=?').run(generation);db.query('DELETE FROM note_retrieval_chunks WHERE generation=?').run(generation);db.query('DELETE FROM note_retrieval_sources WHERE generation=?').run(generation);};
  const deleteStagedPath=(generation:number,path:string)=>{db.query('DELETE FROM note_retrieval_fts WHERE generation=? AND path=?').run(generation,path);db.query('DELETE FROM note_retrieval_chunks WHERE generation=? AND path=?').run(generation,path);db.query('DELETE FROM note_retrieval_sources WHERE generation=? AND path=?').run(generation,path);};
  let captured!:State;let namespace='';let generation=0;let claimed=false;let dirtyPaths:string[]=[];let incremental=false;const binding=bindingKey(admission.binding);
  const prior = state();
  const reconcile = options.reconcile && !options.rebuild && prior.binding === binding && prior.format === NOTE_INDEX_FORMAT && completedPublication(prior);
  const stillCurrent = (current: State) => completedPublication(current) && current.sequence === prior.sequence &&
    current.published === prior.published && current.dirty === prior.dirty && current.coverage === prior.coverage &&
    current.last_complete === prior.last_complete;
  try {
    const comparison = reconcile && await matchesPublishedNotes(db, admission.binding.workspace, prior, check, pause);
    const wait = pause?.();
    if (wait) { await wait; check(); }
    if (comparison === true) {
      await admitSqliteWrite(db, () => {
        check();
        if (!stillCurrent(state())) throw new Error('superseded');
        db.query('UPDATE note_retrieval_state SET last_complete=? WHERE id=1').run(Date.now());
        check();
      }, check, signal, undefined, check);
      return;
    }
    await admitSqliteWrite(db,()=>{
      check();const row=state();
      if(row.writer_pid){let live=true;try{process.kill(row.writer_pid,0);}catch(error){if((error as NodeJS.ErrnoException).code==='ESRCH')live=false;}
        if(live)throw new Error('writer_busy');}
      // A crashed process owns no kernel resources now; reclaim the one slot first.
      if(row.staging!==null)purge(row.staging);
      const compatible=row.binding===binding&&row.format===NOTE_INDEX_FORMAT;
      namespace=compatible&&!options.rebuild&&row.namespace?row.namespace:randomUUID();
      generation=row.sequence+1;
      dirtyPaths=(db.query('SELECT path FROM note_retrieval_dirty ORDER BY path').all() as Array<{path:string}>).map(row=>row.path);
      // An observed external mismatch cannot be scoped to the explicit dirty markers.
      incremental=compatible&&!options.rebuild&&!reconcile&&row.reason!=='limit_exceeded'&&row.published!==null&&Boolean(row.last_complete)&&Date.now()>=row.last_complete!&&Date.now()-row.last_complete!<NOTE_LIMITS.reconcileMs&&dirtyPaths.length>0&&!dirtyPaths.includes('*');
      if(incremental&&row.published!==null){
        db.query('INSERT INTO note_retrieval_sources SELECT ?,path,revision,bytes,validated_at,dirty FROM note_retrieval_sources WHERE generation=?').run(generation,row.published);
        db.query('INSERT INTO note_retrieval_chunks(generation,path,chunk_id,revision,chunker,first_byte,after_last_byte,line_start,line_end,heading,kind,content) SELECT ?,path,chunk_id,revision,chunker,first_byte,after_last_byte,line_start,line_end,heading,kind,content FROM note_retrieval_chunks WHERE generation=?').run(generation,row.published);
        db.query('INSERT INTO note_retrieval_fts(content,heading,path,generation,chunk_id) SELECT content,heading,path,?,chunk_id FROM note_retrieval_fts WHERE generation=?').run(generation,row.published);
      }
      if (typeof comparison === 'object' && stillCurrent(row)) {
        // Retain evidence if the refresh fails, even when the read failure was transient.
        db.query("INSERT INTO note_retrieval_dirty VALUES(?,?,'source_unavailable') ON CONFLICT(path) DO UPDATE SET revision=excluded.revision,reason=excluded.reason").run(comparison.unavailablePath,row.dirty);
      }
      db.query("UPDATE note_retrieval_state SET staging=?,sequence=?,writer_pid=?,state='indexing',coverage=coverage+1,reason=NULL WHERE id=1").run(generation,generation,process.pid);
      captured=state();check();
    },check,signal,undefined,check);
    claimed=true;
    let sourceBytes=Number((db.query('SELECT coalesce(sum(bytes),0) value FROM note_retrieval_sources WHERE generation=?').get(generation) as {value:number}).value);
    let sourceCount=Number((db.query('SELECT count(*) value FROM note_retrieval_sources WHERE generation=?').get(generation) as {value:number}).value);
    const aggregate=db.query('SELECT count(*) chunks,coalesce(sum(length(cast(content as blob))),0) bytes FROM note_retrieval_chunks WHERE generation=?').get(generation) as {chunks:number;bytes:number};
    let chunkCount=Number(aggregate.chunks),contentBytes=Number(aggregate.bytes),exclusions=0,unavailable=0;
    const seen=new Set<string>();
    const excludedPaths: string[] = [];
    // Staging is unpublished: amortise FULL commits without holding a writer
    // across asynchronous reads. Bound retained source data and lock duration.
    const staged: Array<{ verify: () => void; write: () => void }> = [];
    let stagedBytes=0;
    const flush=async()=>{
      if(!staged.length)return;
      await admitSqliteWrite(db,()=>{
        check();if(state().dirty!==captured.dirty)throw new Error('superseded');
        for(const source of staged){check();source.verify();source.write();}
        // A later insert must not conceal a change to an earlier batch member.
        for(const source of staged){check();source.verify();}
        check();
      },check,signal,undefined,check);
      staged.length=0;stagedBytes=0;
    };
    const processSource=async(relative:string)=>{
      check();
      seen.add(relative);
      const previousSource=db.query('SELECT bytes FROM note_retrieval_sources WHERE generation=? AND path=?').get(generation,relative) as {bytes:number}|null;
      const previousChunks=db.query('SELECT count(*) chunks,coalesce(sum(length(cast(content as blob))),0) bytes FROM note_retrieval_chunks WHERE generation=? AND path=?').get(generation,relative) as {chunks:number;bytes:number};
      if(previousSource){sourceCount--;sourceBytes-=previousSource.bytes;chunkCount-=Number(previousChunks.chunks);contentBytes-=Number(previousChunks.bytes);}
      try { lstatSync(join(admission.binding.workspace,relative)); }
      catch(error){
        if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
        await admitSqliteWrite(db,()=>{check();if(state().dirty!==captured.dirty)throw new Error('superseded',{cause:error});deleteStagedPath(generation,relative);check();},check,signal,undefined,check);return;
      }
      try {
        const source=await readNote(admission.binding.workspace,relative,check);check();
        const parsed=chunkMarkdown(source.bytes,namespace,relative);
        const addedContent=parsed.chunks.reduce((sum,chunk)=>sum+Buffer.byteLength(chunk.text),0);
        // Only eligible notes consume the publication budget; the bounded walk
        // and per-file read limit still apply to every candidate.
        if(sourceCount+1>NOTE_LIMITS.files||sourceBytes+source.bytes.length>NOTE_LIMITS.sourceBytes||
           chunkCount+parsed.chunks.length>NOTE_LIMITS.chunks||contentBytes+addedContent>NOTE_LIMITS.contentBytes)throw new NoteScanLimited();
        // Re-read immediately before staging; metadata alone never proves equality.
        const again=await readNote(admission.binding.workspace,relative,check);check();
        if(again.revision!==source.revision)throw new Error('source_unavailable');
        const retainedBytes=source.bytes.length+addedContent;
        staged.push({verify:again.verify,write:()=>{
          // This writer exclusively owns the generation; source/chunks/FTS stage atomically.
          // A path absent from the existing lookup has nothing to replace (notably a full build).
          if(previousSource)deleteStagedPath(generation,relative);
          db.query('INSERT INTO note_retrieval_sources VALUES(?,?,?,?,?,?)').run(generation,relative,parsed.sourceRevision,source.bytes.length,Date.now(),captured.dirty);
          // Bun's SQLite string binding can strip an initial BOM. Bind raw UTF-8
          // and CAST to TEXT so stored content still matches the hashed byte range.
          for(const c of parsed.chunks){check();db.query('INSERT INTO note_retrieval_chunks(generation,path,chunk_id,revision,chunker,first_byte,after_last_byte,line_start,line_end,heading,kind,content) VALUES(?,?,?,?,?,?,?,?,?,?,?,CAST(? AS TEXT))').run(generation,relative,c.chunkId,parsed.sourceRevision,CHUNKER_VERSION,c.firstByte,c.afterLastByte,c.lineStart,c.lineEnd,JSON.stringify(c.headingPath),c.kind,Buffer.from(c.text,'utf8'));
            db.query('INSERT INTO note_retrieval_fts(content,heading,path,generation,chunk_id) VALUES(CAST(? AS TEXT),?,?,?,?)').run(Buffer.from(c.text,'utf8'),JSON.stringify(c.headingPath),relative,generation,c.chunkId);}
        }});stagedBytes+=retainedBytes;
        sourceCount++;sourceBytes+=source.bytes.length;chunkCount+=parsed.chunks.length;contentBytes+=addedContent;
      } catch(error){
        check();if(error instanceof NoteScanLimited||error instanceof NoteIndexDenied||(error as Error).message==='superseded')throw error;
        const excluded=error instanceof NoteSourceExcluded||error instanceof NoteChunkerExclusionError;
        if(excluded){exclusions++;excludedPaths.push(relative);}else unavailable++;
        // Authoritative exclusion removes this source only, even if the scan later stops.
        await admitSqliteWrite(db,()=>{check();const current=state();
          if(current.dirty!==captured.dirty)throw new Error('superseded',{cause:error});
          if(excluded)deleteStagedPath(generation,relative);
          db.query('INSERT INTO note_retrieval_dirty VALUES(?,?,?) ON CONFLICT(path) DO UPDATE SET revision=excluded.revision,reason=excluded.reason').run(relative,current.dirty,excluded?'excluded_sources':'source_unavailable');
          db.query('UPDATE note_retrieval_state SET coverage=coverage+1 WHERE id=1').run();check();
        },check,signal,undefined,check);
      }
      // A failed batch is fatal, not an exclusion attributed to the next path.
      if(staged.length>=16||stagedBytes>=1024*1024)await flush();
    };
    if(incremental){
      for(const relative of dirtyPaths){
        const wait = pause?.();
        if (wait) await wait;
        check();await processSource(relative);
      }
    } else await walkNotes(admission.binding.workspace, check, processSource, pause);
    check();await flush();
    const beforePublish = pause?.();
    if (beforePublish) { await beforePublish; check(); }
    // An unavailable source is not evidence for deletion; retain the prior publication.
    if(unavailable)throw new Error('source_unavailable');
    await admitSqliteWrite(db,()=>{
      check();const current=state();if(current.dirty!==captured.dirty||current.staging!==generation||current.writer_pid!==process.pid)throw new Error('superseded');
      if(!incremental){
        const staged=db.query('SELECT path FROM note_retrieval_sources WHERE generation=?').all(generation) as Array<{path:string}>;
        for(const row of staged)if(!seen.has(row.path))deleteStagedPath(generation,row.path);
      }
      if(current.published!==null)purge(current.published);
      db.query('DELETE FROM note_retrieval_dirty WHERE revision<=?').run(captured.dirty);
      for(const name of excludedPaths)db.query('INSERT INTO note_retrieval_dirty VALUES(?,?,?)').run(name,captured.dirty,'excluded_sources');
      db.query('UPDATE note_retrieval_state SET namespace=?,binding=?,format=?,published=?,staging=NULL,writer_pid=NULL,state=?,last_complete=?,coverage=coverage+1,reason=?,exclusions=? WHERE id=1').run(namespace,binding,NOTE_INDEX_FORMAT,generation,exclusions?'limited':'ready',incremental?captured.last_complete:Date.now(),exclusions?'excluded_sources':null,exclusions);
      check();
    },check,signal,undefined,check);
  } catch(error){
    // Revoked authority must not write even a failure marker into a replacement store.
    try {
      admission.validate();
      if (!claimed && reconcile && error instanceof NoteScanLimited) {
        // A comparison that used up the scan budget must not starve the next
        // full refresh. Keep the publication and its old freshness timestamp.
        await admitSqliteWrite(db, () => {
          if (stillCurrent(state())) db.query("UPDATE note_retrieval_state SET state='limited',reason='limit_exceeded',coverage=coverage+1 WHERE id=1").run();
        }, checkAuthority, signal, undefined, checkAuthority);
      }
      if(claimed)await admitSqliteWrite(db,()=>{admission.validate();const current=state();if(current.writer_pid!==process.pid||current.staging!==generation)return;purge(generation);db.query('UPDATE note_retrieval_state SET staging=NULL,writer_pid=NULL,state=?,reason=?,coverage=coverage+1 WHERE id=1').run(error instanceof NoteScanLimited?'limited':'stale',error instanceof NoteScanLimited?'limit_exceeded':(signal?.aborted || (error as Error).message==='cancelled')?'cancelled':'refresh_pending');admission.validate();},admission.validate,undefined,undefined,admission.validate);
    } catch(cleanup) {
      if(cleanup instanceof NoteIndexDenied) { cleanup.cause=error; throw cleanup; }
      throw new AggregateError([error,cleanup], "Note index cleanup incomplete", { cause: error });
    }
    throw error;
  }
}
