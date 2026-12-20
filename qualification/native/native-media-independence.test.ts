import './src/test-guard.js';
import { expect, spyOn } from 'bun:test';
import { createHash } from 'node:crypto';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { WebAuthGateway } from '../../runtime/src/channels/web/auth/auth-gateway.js';
import { TotpFailureTracker } from '../../runtime/src/channels/web/auth/totp-failure-tracker.js';
import { WebauthnChallengeTracker } from '../../runtime/src/channels/web/auth/webauthn-challenges.js';
import { createWebSession } from '../../runtime/src/db/web-sessions.js';
import { BunSqliteDatabase } from '../../runtime/durable-engine/src/bun-sqlite.js';
import { SqliteEntryReader } from '../../runtime/durable-engine/src/sqlite-entry-reader.js';
import { SqliteStorage } from '../../runtime/durable-engine/qualification/sqlite.js';
import { commitWrites } from '../../runtime/durable-engine/qualification/testing.js';
import { Harness, createRegistry, type ConversationId, type EntryId, type EntryRecord, type StorageWrite } from '../../runtime/durable-engine/qualification/durable.js';
import { createModels } from '../../runtime/durable-engine/qualification/ai.js';
import { context } from './src/fixture.js';
import { get, type IncomingMessage } from 'node:http';
import { get as getTls } from 'node:https';
import { Readable } from 'node:stream';
import { existsSync, readFileSync, readlinkSync, readdirSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { attachMediaToMessageInDatabase, createMediaInDatabase } from '../../runtime/src/db/media.js';
import { storeMessageInDatabase } from '../../runtime/src/db/messages.js';
import { isolatedApplicationTest } from './src/isolated-application-test.js';
import { nativeGoalFixture } from './src/native-goal-default-fixture.js';

const applicationTest = isolatedApplicationTest(import.meta.url);
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR00AAAAASUVORK5CYII=', 'base64');
const text = Buffer.from('Committed attachment in the other session\n');
const tool: {type: string; id: string; name: string; arguments: {command: string}} = {
  type: 'toolCall', id: 'media-independent-shell', name: 'bash',
  arguments: {command: 'touch probe-entered; for i in $(seq 1 200); do test ! -f probe-release || exit 0; sleep 0.05; done; exit 1'},
};

applicationTest('serves committed media in a separate chat before provider, shell tool or detached WAL writer finishes', async () => {
  const f = await nativeGoalFixture(false, false, (attempt) => attempt === 1 ? [tool] : [{type:'text', text:'done'}]);
  const workspace = process.env.PICLAW_WORKSPACE!;
  const entered = join(workspace, 'probe-entered'), release = join(workspace, 'probe-release');
  const target = await f.pool.createRootChatSession('media-other-session');
  writeFileSync(join(workspace, 'probe.txt'), text);
  writeFileSync(join(workspace, 'probe.png'), png);
  const [fileId, imageId] = f.root.transaction(() => {
    const file = createMediaInDatabase(f.root, 'probe.txt', 'text/plain', text, null, { size:text.length });
    const image = createMediaInDatabase(f.root, 'probe.png', 'image/png', png, png, { size:png.length });
    const rowid = storeMessageInDatabase(f.root, {id:'media-probe',chat_jid:target.chat_jid,sender:'assistant',sender_name:'Fixture',content:'Already committed',timestamp:new Date().toISOString(),is_from_me:true,is_bot_message:true});
    attachMediaToMessageInDatabase(f.root, rowid, [file, image], { index:false });
    return [file, image];
  }).immediate();
  const server = Bun.serve({ hostname:'127.0.0.1', port:0, fetch:req => f.channel.handleRequest(req) });
  const read = (path: string, range?:string) => new Promise<{status:number; body:Buffer; elapsedMs:number; disposition?:string}>( (resolve,reject) => {
    const start = performance.now();
    const req = get(new URL(path, server.url), {headers:range ? {Range:range} : undefined}, res => {
      const chunks:Buffer[] = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => resolve({status:res.statusCode!, body:Buffer.concat(chunks), elapsedMs:performance.now()-start, disposition:res.headers['content-disposition']}));
    });
    req.setTimeout(3000, () => req.destroy(Error('media probe timeout')));
    req.on('error', reject);
  });
  const downloads = async (label:string) => {
    const results = await Promise.all([
      read(`/media/${fileId}/info`), read(`/media/${fileId}`), read(`/media/${imageId}`), read(`/media/${imageId}/thumbnail`),
      read('/workspace/raw?path=probe.txt&download=1'), read('/workspace/raw?path=probe.png'), read(`/media/${imageId}`, 'bytes=0-9'),
    ]);
    expect(results.map(x => x.status)).toEqual([200,200,200,200,200,200,206]);
    expect(JSON.parse(results[0]!.body.toString())).toMatchObject({filename:'probe.txt',content_type:'text/plain'});
    expect(results[1]!.disposition).toContain('attachment; filename="probe.txt"');
    expect(results[2]!.disposition).toContain('inline; filename="probe.png"');
    expect(results.slice(1).map(x => x.body)).toEqual([text,png,png,text,png,png.subarray(0,10)]);
    console.log(JSON.stringify({ label, statuses:results.map(x=>x.status), maxMs: Math.round(Math.max(...results.map(x=>x.elapsedMs))) }));
  };
  const blocker = new Database(f.root.filename, {create:false});
  try {
    const active = await f.send('Run a local tool in this session');
    await f.entered.promise;
    await downloads('provider still held');
    expect(f.status(active.submission_id)).toBe('placed');
    expect(existsSync(entered)).toBe(false);
    f.held.release();
    await f.until(() => existsSync(entered));
    await downloads('shell tool still running');
    expect(f.calls()).toBe(1);
    expect(existsSync(release)).toBe(false);
    blocker.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE');
    try {
      await downloads('shell tool and detached WAL writer both held');
      expect(blocker.inTransaction).toBe(true);
    } finally { blocker.exec('ROLLBACK'); }
    writeFileSync(release, '');
    await f.until(() => f.status(active.submission_id) === 'done');
    expect(f.calls()).toBe(2);
  } finally { writeFileSync(release, ''); blocker.close(); server.stop(true); await f.close(); }
}, 30_000);

applicationTest('Classic HTTP remains responsive during a large committed SDK context read', async () => {
  const cookie = 'fixture-media-independence';
  const f = await nativeGoalFixture(false, false, undefined, channel => {
    channel.authGateway = new WebAuthGateway({accessMode:'single-user',passkeyMode:'',totpSecret:'fixture-only',internalSecret:'',hasTls:false,sessionTtlSeconds:3600},
      {json:channel.json.bind(channel),challenges:new WebauthnChallengeTracker(),failureTracker:new TotpFailureTracker()});
  });
  createWebSession(cookie,'default',3600,'totp');
  const file = createMediaInDatabase(f.root,'probe.md','text/markdown',text,null,{size:text.length});
  const path = join(process.env.PICLAW_WORKSPACE!,'large-context.sqlite');
  using root = new Database(path);
  root.exec('PRAGMA journal_mode=WAL');
  const open = async (committedEntryWorker: boolean) => Harness.open(await SqliteStorage.open(
    new BunSqliteDatabase(path,{root,assertOwner:()=>f.owner.assertCurrentOwner(),fenceTransactions:true},{committedEntryWorker,checkpoint:'builtin'})),
    {registry:createRegistry(),models:createModels({authContext:{env:async()=>undefined,fileExists:async()=>false}})},context);
  // Use the public storage producer while the history fixture is offline. No
  // SDK table rewrites and no provider calls are needed to create this input.
  const seed = await SqliteStorage.open(new BunSqliteDatabase(path,undefined,{checkpoint:'builtin'}));
  const bytes = 20 * 1024, count = 1800, payload = 'ab01234567'.repeat(bytes / 10 + 1).slice(0,bytes);
  const conversationId = 1 as ConversationId;
  try {
    await commitWrites(seed,[{type:'conversation',value:{id:conversationId}}],context);
    for (let base=0;base<count;base+=100) {
      const writes: StorageWrite[] = [];
      for (let i=base;i<Math.min(base+100,count);i++) {
        const id = await seed.mintId() as EntryId;
        writes.push({type:'entry',value:{id,conversationId,kind:'fixture.payload',model:[{role:'user',timestamp:i,content:`${i}:${payload}`}]}});
      }
      await commitWrites(seed,writes,context);
    }
  } finally { await seed.close(context); }
  let begin: (() => void) | undefined, scanning = false;
  let releaseRead: (() => void) | undefined;
  const server = Bun.serve({hostname:'127.0.0.1',port:0,fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === '/fixture-begin') {
      const start = begin;
      if (!start) return new Response(null,{status:409});
      begin = undefined;
      setTimeout(start,10);
      return new Response(null,{status:204});
    }
    const active = scanning;
    return f.channel.handleRequest(req).then(response => {
      response.headers.set('x-fixture-scanning', String(active));
      response.headers.set('x-fixture-scan-at-response', String(scanning));
      if (req.method === 'POST' && path === '/agent/default/message') releaseRead?.();
      return response;
    });
  }});
  const probe = `
    const [base, cookie, file, chat] = process.argv.slice(1);
    const headers = {cookie:'piclaw_session='+cookie};
    const get = async (path) => {
      const at = performance.now();
      const r = await fetch(new URL(path,base),{headers,signal:AbortSignal.timeout(6000)});
      const ms = performance.now()-at;
      const body = await r.text();
      return {ms,active:r.headers.get('x-fixture-scanning')==='true',status:r.status,...(path===file?{body}:{})};
    };
    const start = await get('/fixture-begin'); if(start.status!==204) throw Error('Fixture did not start');
    const submission = (async () => {
      await Bun.sleep(16);
      const at = performance.now();
      const message = 'Independent input while reading history';
      const r = await fetch(new URL('/agent/default/message?chat_jid='+chat,base), {method:'POST',
        headers:{...headers,origin:base,'content-type':'application/json'},
        body:JSON.stringify({content:message}),signal:AbortSignal.timeout(6000)});
      return {ms:performance.now()-at,status:r.status,active:r.headers.get('x-fixture-scan-at-response')==='true',body:await r.json()};
    })();
    const probes = [];
    for(let i=0;i<20;i++) {
      probes.push(...await Promise.all([file,'/agent/models?chat_jid='+chat,'/agent/branches','/agent/status?chat_jid='+chat].map(get)));
      await Bun.sleep(6);
    }
    console.log(JSON.stringify({probes,submission:await submission}));`;
  try {
    const denied = await f.channel.handleRequest(new Request(new URL(`/media/${file}`,server.url)));
    expect(denied.status).toBe(302);
    const receipts = [];
    for (const worker of [false,true]) {
      const harness = await open(worker);
      const gate = Promise.withResolvers<void>();
      releaseRead = gate.resolve;
      let held = false;
      const originalRead = SqliteEntryReader.prototype.read;
      const readSpy = worker ? spyOn(SqliteEntryReader.prototype, 'read').mockImplementation(async function(this:SqliteEntryReader, ...args:Parameters<typeof originalRead>) {
        const result = await originalRead.apply(this,args);
        if (scanning && !held && args[1][0] === conversationId) {
          held = true;
          await gate.promise;
        }
        return result;
      }) : undefined;
      try {
        const conversation = (await harness.conversation(conversationId,context))!;
        const completion = Promise.withResolvers<{ms:number;entries:readonly EntryRecord[]}>();
        void completion.promise.catch(() => {});
        const loop = monitorEventLoopDelay({resolution:1});
        loop.enable();
        begin = () => {
          scanning = true;
          const at = performance.now();
          void conversation.context(context).then(view => {
            scanning = false;
            const ms = performance.now()-at;
            expect(view.entries.length).toBe(count);
            expect(view.messages.length).toBe(count);
            completion.resolve({ms,entries:view.entries});
          }).catch(completion.reject);
        };
        const client = Bun.spawn([process.execPath,'--no-env-file','-e',probe,server.url.origin,cookie,`/media/${file}`,encodeURIComponent('web:default')],
          {stdout:'pipe',stderr:'pipe'});
        try {
          const [exit,out,err] = await Promise.all([client.exited,new Response(client.stdout).text(),new Response(client.stderr).text()]);
          expect(exit,err).toBe(0);
          const result = await completion.promise;
          loop.disable();
          const {probes:reads,submission} = JSON.parse(out) as {
            probes:{status:number;ms:number;active:boolean;body?:string}[];
            submission:{status:number;ms:number;active:boolean;body:{row_id:number;created:boolean}};
          };
          expect(reads.every(r => r.status===200 && (r.body===undefined || r.body===text.toString()))).toBe(true);
          expect([201,202]).toContain(submission.status);
          expect(submission.body.created).toBe(true);
          expect(f.root.query('SELECT chat_jid, content FROM messages WHERE rowid=?').get(submission.body.row_id))
            .toEqual({chat_jid:'web:default',content:'Independent input while reading history'});
          if (worker) {
            expect(held).toBe(true);
            expect(submission.active).toBe(true);
            expect(reads.filter(r=>r.active).length).toBeGreaterThanOrEqual(4);
          }
          f.held.release();
          await f.until(() => !!f.root.query(`SELECT 1 FROM messages WHERE thread_id=? AND is_terminal_agent_reply=1`).get(submission.body.row_id));
          const sorted = reads.map(r=>r.ms).sort((a,b)=>a-b);
          const hash = createHash('sha256');
          for (const entry of result.entries) hash.update(JSON.stringify(entry));
          receipts.push({worker,ms:result.ms,digest:hash.digest('hex'),overlap:reads.filter(r=>r.active).length,p95Ms:sorted[75],maxMs:sorted.at(-1),loopMaxMs:loop.max/1e6,
            submission:{status:submission.status,ms:submission.ms,completedDuringRead:submission.active}});
        } finally { loop.disable(); }
      } finally { gate.resolve(); releaseRead = undefined; readSpy?.mockRestore(); await harness.close(context); }
    }
    expect(receipts[0]!.digest).toBe(receipts[1]!.digest);
    expect(f.calls()).toBe(2);
    console.log(JSON.stringify({activeEntries:count,fixturePayloadBytes:count*bytes,receipts}));
  } finally { server.stop(true); await f.close(); }
}, 30_000);

applicationTest('authenticated workspace ranges preserve bytes and authority on HTTP and direct TLS', async () => {
  const cookie = 'fixture-workspace-range';
  const f = await nativeGoalFixture(false, false, undefined, channel => {
    channel.authGateway = new WebAuthGateway({accessMode:'single-user',passkeyMode:'',totpSecret:'fixture-only',internalSecret:'',hasTls:false,sessionTtlSeconds:3600},
      {json:channel.json.bind(channel),challenges:new WebauthnChallengeTracker(),failureTracker:new TotpFailureTracker()});
  });
  try {
    createWebSession(cookie,'default',3600,'totp');
    const workspace = process.env.PICLAW_WORKSPACE!;
    const payload = join(workspace, 'range.bin');
    const key = join(workspace, 'fixture.key');
    const cert = join(workspace, 'fixture.crt');
    const outside = join(process.env.TMPDIR!, 'workspace-range-outside');
    writeFileSync(outside, 'outside workspace');
    symlinkSync(outside, join(workspace, 'outside-link'));
    const generated = Bun.spawnSync(['openssl','req','-x509','-newkey','rsa:2048','-sha256','-nodes','-days','1',
      '-subj','/CN=localhost','-addext','subjectAltName=IP:127.0.0.1','-keyout',key,'-out',cert]);
    if (!generated.success) throw Error(`Could not create fixture TLS certificate: ${generated.stderr.toString()}`);
    for (const tls of [undefined, {key:Bun.file(key),cert:Bun.file(cert)}]) {
      writeFileSync(payload, '0123456789');
      const server = Bun.serve({hostname:'127.0.0.1',port:0,tls,fetch:req=>f.channel.handleRequest(req)});
      // As in the other native HTTP fixture, connect only to the loopback
      // listener. Never replace the network-denying global fetch guard.
      const readRaw = async (path: string, range = 'bytes=2-4', init: {auth?:false; method?:string; validator?:string; signal?:AbortSignal} = {}) => {
        const address = new URL(`/workspace/raw?download=1&path=${encodeURIComponent(path)}`, server.url);
        const incoming = await new Promise<IncomingMessage>((resolve, reject) => {
          const options = { method:init.method, signal:init.signal ?? AbortSignal.timeout(6000),
            headers:{Range:range, ...(init.auth === false ? {} : {Cookie:`piclaw_session=${cookie}`}), ...(init.validator ? {'If-Range':init.validator} : {})},
          };
          const request = tls ? getTls(address, {...options,ca:readFileSync(cert)}, resolve) : get(address, options, resolve);
          request.on('error', reject);
        });
        const headers = new Headers();
        for (const [name, value] of Object.entries(incoming.headers)) if (value !== undefined) headers.set(name, ([] as string[]).concat(value).join(', '));
        return new Response(Readable.toWeb(incoming) as ReadableStream<Uint8Array>, {status:incoming.statusCode!,headers});
      };
      try {
        expect((await readRaw('range.bin', undefined, {auth:false})).status).toBe(302);
        expect((await readRaw('outside-link')).status).toBe(400);
        expect((await readRaw('missing.bin')).status).toBe(404);
        const partial = await readRaw('range.bin');
        expect(partial.status).toBe(206);
        expect(partial.headers.get('content-range')).toBe('bytes 2-4/10');
        expect(partial.headers.get('content-disposition')).toContain('attachment;');
        expect(partial.headers.get('content-security-policy')).toContain("default-src 'self'");
        expect(await partial.text()).toBe('234');
        const head = await readRaw('range.bin', undefined, {method:'HEAD'});
        expect(head.status).toBe(200);
        expect(head.headers.get('content-length')).toBe('10');
        expect(await head.text()).toBe('');
        writeFileSync(payload, 'changed');
        const resume = await readRaw('range.bin', undefined, {validator:'"old"'});
        expect(resume.status).toBe(200);
        expect(await resume.text()).toBe('changed');
        if (process.platform === 'linux') {
          truncateSync(payload, 32 * 1024 * 1024);
          const abort = new AbortController();
          const transfer = await readRaw('range.bin', 'bytes=0-', {signal:abort.signal});
          expect(transfer.status).toBe(206);
          const reader = transfer.body!.getReader();
          const first = await reader.read();
          expect(first.done).toBe(false);
          expect(first.value!.byteLength).toBeLessThan(32 * 1024 * 1024);
          abort.abort();
          await reader.cancel().catch(() => undefined);
          await f.until(() => !readdirSync('/proc/self/fd').some(fd => {
            try { return readlinkSync(`/proc/self/fd/${fd}`) === payload; } catch { return false; }
          }));
        }
      } finally {server.stop(true);}
    }
  } finally {await f.close();}
}, 30_000);
