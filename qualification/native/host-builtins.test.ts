import "./src/test-guard.js";
import { expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../runtime/durable-engine/qualification/context.ts";
import { createHostBuiltinTools } from "../../runtime/durable-engine/src/host-builtins.ts";
import { createModels, createProvider, type AssistantMessage, type Model } from '../../runtime/durable-engine/qualification/ai.ts';
import { AssistantMessageEventStream } from '../../runtime/durable-engine/qualification/event-stream.ts';
import { Harness, MemoryStorage, createRegistry, defineExtension } from '../../runtime/durable-engine/qualification/durable.ts';

import { listTrackedProcesses, killProcessTree } from "../../runtime/src/utils/process-tracker.js";

const api = { callId: "builtin-test", output() {}, async details() {} };

for (const cancellation of ["invocation", "lifetime", "overflow"] as const) test(`find is responsive, bounded and joins its tracked process on ${cancellation}`, async () => {
  const cwd = mkdtempSync(join(tmpdir(), "host-find-'$-"));
  const previousPath = process.env.PATH;
  const before = listTrackedProcesses();
  const controller = new AbortController();
  const pidFile = join(cwd, "fd.pid");
  writeFileSync(join(cwd, "fd"), `#!${process.execPath}\nimport { writeFileSync, renameSync } from 'node:fs';\nwriteFileSync(${JSON.stringify(pidFile + '.tmp')}, String(process.pid));\nrenameSync(${JSON.stringify(pidFile + '.tmp')}, ${JSON.stringify(pidFile)});\n${cancellation === "overflow" ? "setInterval(() => process.stdout.write('x'.repeat(65536)), 1);" : "setInterval(() => {}, 1000);"}\n`);
  chmodSync(join(cwd, "fd"), 0o700);
  process.env.PATH = cwd;
  const [tool] = createHostBuiltinTools({ cwd, names: ["find"], signal: cancellation === "lifetime" ? controller.signal : undefined, authority: { assertAllowed() {} } });
  let pid: number | undefined;
  const watchdog = setTimeout(() => controller.abort(), 3000);
  try {
    const execution = tool!.execute({ pattern: "*.txt" } as never, api as never,
      cancellation === "invocation" ? withAbortSignal(controller.signal, context) : context).then(() => null, error => error);
    // The child atomically publishes the complete PID; file existence is readiness.
    // This timer cannot run with the former spawnSync implementation.
    for (let i = 0; i < 200 && !existsSync(pidFile); i++) await Bun.sleep(5);
    expect(existsSync(pidFile)).toBe(true);
    pid = Number(readFileSync(pidFile, "utf8"));
    expect(pid).toBeGreaterThan(0);
    if (cancellation !== "overflow") {
      expect(listTrackedProcesses()).toContain(pid);
      controller.abort();
    }
    expect(await execution).toBeInstanceOf(Error);
    expect(() => process.kill(pid!, 0)).toThrow();
    expect(listTrackedProcesses()).toEqual(before);
  } finally {
    clearTimeout(watchdog); controller.abort();
    if (pid) { try { process.kill(pid, 0); killProcessTree(pid); } catch {} }
    process.env.PATH = previousPath;
    rmSync(cwd, { recursive: true, force: true });
  }
}, 5000);

test("find rechecks owner after SDK exists await and never starts fd on owner loss", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "host-find-owner-"));
  const previousPath = process.env.PATH;
  const sentinel = join(cwd, "spawned");
  writeFileSync(join(cwd, "fd"), `#!${process.execPath}\nrequire('node:fs').writeFileSync(${JSON.stringify(sentinel)}, 'forbidden');\n`);
  chmodSync(join(cwd, "fd"), 0o700);
  process.env.PATH = cwd;
  let allowed = true, checks = 0;
  const before = listTrackedProcesses();
  const [tool] = createHostBuiltinTools({ cwd, names: ["find"], authority: { assertAllowed() {
    if (!allowed) throw Error("PRIVATE_OWNER");
    if (++checks === 3) queueMicrotask(() => { allowed = false; });
  } } });
  try {
    await expect(tool!.execute({ pattern: "*" } as never, api as never, context)).rejects.toThrow("Host tool authority unavailable");
    expect(checks).toBe(3);
    expect(existsSync(sentinel)).toBe(false);
    expect(listTrackedProcesses()).toEqual(before);
  } finally { process.env.PATH = previousPath; rmSync(cwd, { recursive: true, force: true }); }
});

test("existing host builtins execute read/write/edit/ls/find/bash with actual files and native results", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "host-builtins-"));
  const tools = createHostBuiltinTools({ cwd, authority: { assertAllowed() {} } });
  const run = (name: string, args: unknown) => tools.find(tool => tool.name === name)!.execute(args as never, api as never, context);
  try {
    expect(tools.map(tool => tool.name)).toEqual(["read", "bash", "edit", "write", "find", "ls", "grep"]);
    await run("write", { path: "nested/a.txt", content: "before" });
    expect((await run("read", { path: "nested/a.txt" })).output).toEqual([{ type: "text", text: "before" }]);
    const edited = await run("edit", { path: "nested/a.txt", edits: [{ oldText: "before", newText: "after" }] });
    expect(readFileSync(join(cwd, "nested/a.txt"), "utf8")).toBe("after");
    expect(JSON.stringify(edited.details)).toContain("before");
    expect(JSON.stringify((await run("ls", { path: "nested" })).output)).toContain("a.txt");
    expect(JSON.stringify((await run("find", { pattern: "*.txt" })).output)).toContain("nested/a.txt");
    expect(JSON.stringify((await run("bash", { command: "printf host-builtin-bash" })).output)).toContain("host-builtin-bash");
    for (const tool of tools) expect(tool.replay).toBe("unsafe");
    expect(JSON.stringify((await run("grep", { pattern: "after", path: "nested" })).output)).toContain("a.txt:1: after");
    expect(createHostBuiltinTools({ cwd, authority: { assertAllowed() {} }, names: ["read"] }).map(tool => tool.name)).toEqual(["read"]);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

for (const outcome of ['overlap', 'unknown', 'authority'] as const) test(`native edit projects ${outcome} safely through the Harness`, async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'host-edit-validation-'));
  const path = 'PRIVATE_EDIT_PATH.txt';
  const original = 'PRIVATE_FIRST_LINE\r\nPRIVATE_SECOND_LINE\r\n';
  writeFileSync(join(cwd, path), original);
  let checks = 0;
  const [tool] = createHostBuiltinTools({ cwd, names: ['edit'], authority: { assertAllowed() {} },
    captureSourceGuard: async () => () => {
      if (++checks === 4 && outcome === 'authority') {
        // A transient failure at the write fence has the SDK's exact overlap
        // spelling; a later successful check must not turn it into validation.
        throw Error(`edits[0] and edits[1] overlap in ${path}. Merge them into one edit or target disjoint regions.`);
      }
    },
  });
  const registry = createRegistry();
  const extension = defineExtension({ name: 'host-edit-validation', tools: [tool!] });
  registry.install(extension);
  const model: Model<'openai-completions'> = { id: 'fixture', name: 'Fixture', provider: 'host-edit-validation', api: 'openai-completions',
    baseUrl: 'https://fixture.invalid', input: ['text'], reasoning: false, contextWindow: 10000, maxTokens: 100,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
  const stream = (_model: unknown, transcript: { messages: readonly { role: string }[] }) => {
    const call = transcript.messages.at(-1)?.role === 'user';
    const args = { path: outcome === 'unknown' ? `${path}/not-a-file` : path, edits: [
      { oldText: outcome === 'overlap' ? 'PRIVATE_FIRST_LINE\nPRIVATE_SECOND_LINE' : 'PRIVATE_FIRST_LINE', newText: 'PRIVATE_REPLACEMENT' },
      { oldText: 'PRIVATE_SECOND_LINE', newText: 'PRIVATE_OTHER_REPLACEMENT' },
    ] };
    const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      timestamp: 1, stopReason: call ? 'toolUse' : 'stop',
      content: call ? [{ type: 'toolCall', id: 'edit-validation', name: 'edit', arguments: args }] : [{ type: 'text', text: 'done' }],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const output = new AssistantMessageEventStream();
    output.push({ type: 'done', reason: call ? 'toolUse' : 'stop', message }); output.end(); return output;
  };
  const forbidden = async (): Promise<never> => { throw Error('Ambient credentials forbidden'); };
  const models = createModels({ authContext: { env: forbidden, fileExists: forbidden } });
  models.setProvider(createProvider({ id: model.provider, models: [model],
    auth: { apiKey: { name: 'Fixture', resolve: async () => ({ auth: {}, source: 'fixture' }) } },
    api: { stream, streamSimple: stream } }));
  const harness = await Harness.open(new MemoryStorage(), { models, registry }, context);
  try {
    const root = await harness.root(context, { agent: { model: { provider: model.provider, modelId: model.id }, extensions: [extension], tools: [tool!] } });
    const input = { type: 'input' as const, requestId: 'edit-validation', content: 'edit fixture' };
    await (await root.submit(input, context)).wait(context);
    expect(readFileSync(join(cwd, path), 'utf8')).toBe(original);
    const entries = (await root.entries({}, 100, undefined, context)).items;
    const results = entries.flatMap(entry => entry.model ?? []).filter(message => message.role === 'toolResult');
    expect(results).toHaveLength(1);
    expect(results[0]?.isError).toBe(true);
    const output = JSON.stringify(results[0]?.content);
    expect(output).toContain(outcome === 'overlap' ? 'Edit replacements overlap. Merge them into one edit or target disjoint regions.' : 'Host tool execution failed');
    expect(output).not.toContain('PRIVATE_');
    expect(tool?.replay).toBe('unsafe');
    const before = checks;
    await (await root.submit(input, context)).wait(context);
    expect(checks).toBe(before);
    expect(readFileSync(join(cwd, path), 'utf8')).toBe(original);
  } finally { await harness.close(context); rmSync(cwd, { recursive: true, force: true }); }
});

test("revocation after SDK read await prevents actual edit write; no private errors escape", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "host-edit-fence-"));
  const file = join(cwd, "a.txt"); writeFileSync(file, "original");
  let checks = 0, allowed = true;
  const [tool] = createHostBuiltinTools({ cwd, names: ["edit"], authority: { assertAllowed() {
    if (!allowed) throw Error("PRIVATE_OWNER_CONTEXT");
    checks++;
    // initial bridge, invocation, access, readFile. Revoke in the SDK's
    // await continuation gap, AFTER the actual read but BEFORE its write.
    if (checks === 4) queueMicrotask(() => { allowed = false; });
  } } });
  try {
    await expect(tool!.execute({ path: "a.txt", edits: [{ oldText: "original", newText: "changed" }] } as never, api as never, context)).rejects.toThrow("Host tool authority unavailable");
    expect(checks).toBe(4);
    expect(readFileSync(file, "utf8")).toBe("original");
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test("caller mutation cannot replace captured authority during an SDK await", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "host-captured-fence-"));
  let allowed = true;
  const authority = { assertAllowed() { if (!allowed) throw Error("PRIVATE"); } };
  const options = { cwd, names: ["write"], authority };
  const [tool] = createHostBuiltinTools(options);
  try {
    const execution = tool!.execute({ path: "new/a.txt", content: "denied" } as never, api as never, context);
    allowed = false;
    authority.assertAllowed = () => {};
    options.authority = { assertAllowed() {} };
    await expect(execution).rejects.toThrow("Host tool authority unavailable");
    expect(existsSync(join(cwd, "new"))).toBe(false);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test("revocation while SDK mutation queue awaits prevents mkdir and file creation", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "host-write-fence-"));
  let allowed = true;
  const [tool] = createHostBuiltinTools({ cwd, names: ["write"], authority: { assertAllowed() { if (!allowed) throw Error("PRIVATE"); } } });
  try {
    const execution = tool!.execute({ path: "new/a.txt", content: "denied" } as never, api as never, context);
    allowed = false;
    await expect(execution).rejects.toThrow("Host tool authority unavailable");
    expect(existsSync(join(cwd, "new"))).toBe(false);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test('private Dream tools: message effects use the captured source after the admission await',async()=>{
  const {createHostDreamTools}=await import('../../runtime/durable-engine/src/host-dream-tools.ts');
  const {initDatabase,getDb,closeDatabase}=await import('../../runtime/src/db/connection.js');initDatabase();const db=getDb();
  let allowed=true,captures=0;const guard=()=>{if(!allowed)throw Error('Dream source revoked');};
  const tools=createHostDreamTools({assertOwner:guard,async capture(){captures++;await Promise.resolve();return{chatJid:'dream:private-tool-fixture',assertCurrent:guard};}});
  const invoke=(args:unknown)=>tools[0]!.execute(args as never,{...api,conversationId:18,taskId:19} as never,context);
  try{
    const before=db.query('SELECT count(*) AS n FROM messages').get();
    const pending=invoke({action:'add',content:'FORBIDDEN_DREAM_MESSAGE'});allowed=false;
    await expect(pending).rejects.toThrow('Native Dream tool failed');expect(db.query('SELECT count(*) AS n FROM messages').get()).toEqual(before);
    allowed=true;const result=await invoke({action:'search',query:'absent-dream-message',chat_jid:'*',limit:1});
    expect(JSON.stringify(result.output)).not.toContain('FORBIDDEN_DREAM_MESSAGE');expect(captures).toBe(2);
    expect(tools.map(tool=>tool.name)).toEqual(['messages','search_workspace']);expect(tools.every(tool=>tool.replay==='unsafe')).toBe(true);
  }finally{await closeDatabase();}
});

test('private Dream tools: stale workspace search joins inline refresh and never launches a background writer',async()=>{
  const {createHostDreamTools}=await import('../../runtime/durable-engine/src/host-dream-tools.ts');
  const {initDatabase,closeDatabase}=await import('../../runtime/src/db/connection.js');initDatabase();
  const {getWorkspaceDir}=await import('../../runtime/src/core/config-context.js');
  const {mkdirSync}=await import('node:fs');const cwd=getWorkspaceDir();mkdirSync(join(cwd,'notes'),{recursive:true});writeFileSync(join(cwd,'notes','dream-source-search.md'),'DREAM_SEARCH_OWNED_SENTINEL');
  const search=await import('../../runtime/src/workspace-search.js');let background=0,checks=0;
  search.setBackgroundWorkspaceIndexRefreshRequesterForTests(()=>{background++;});
  const guard=()=>{checks++;};const tools=createHostDreamTools({assertOwner:guard,async capture(){return{chatJid:'dream:private-tool-fixture',assertCurrent:guard};}});
  try{
    const result=await tools[1]!.execute({query:'DREAM_SEARCH_OWNED_SENTINEL',scope:'notes',limit:1} as never,{...api,conversationId:18,taskId:19} as never,context);
    expect(JSON.stringify(result.output)).toContain('dream-source-search.md');expect(background).toBe(0);expect(checks).toBeGreaterThan(5);
    expect(search.getWorkspaceIndexStatus({scope:'notes'}).state).toBe('ready');
  }finally{search.setBackgroundWorkspaceIndexRefreshRequesterForTests(null);rmSync(join(cwd,'notes','dream-source-search.md'));await closeDatabase();}
});

test('private Dream tools: index access snapshots retain and latch the invocation effect fence',async()=>{
  const {withWorkspaceIndexAuthority,workspaceIndexAccess}=await import('../../runtime/src/core/workspace-index-access.js');
  let allowed=true,checks=0;const assert=()=>{checks++;if(!allowed)throw Error('lease changed');};
  const snapshot=withWorkspaceIndexAuthority(assert,()=>workspaceIndexAccess());
  await Promise.resolve();allowed=false;expect(()=>snapshot.validate()).toThrow('Workspace index access denied');
  allowed=true;expect(()=>snapshot.validate()).toThrow('Workspace index access denied');expect(checks).toBeGreaterThan(2);
  expect(()=>workspaceIndexAccess().validate()).not.toThrow();
});

test('private Dream tools: revocation across actual index traversal await prevents the file commit',async()=>{
  const {createHostDreamTools}=await import('../../runtime/durable-engine/src/host-dream-tools.ts');
  const {initDatabase,getDb,closeDatabase}=await import('../../runtime/src/db/connection.js');initDatabase();const db=getDb();
  const {getWorkspaceDir}=await import('../../runtime/src/core/config-context.js');const {mkdirSync}=await import('node:fs');
  const fs=(await import('node:fs/promises')).default;const {spyOn}=await import('bun:test');const cwd=getWorkspaceDir(),file=join(cwd,'notes','dream-revoked-search.md');mkdirSync(join(cwd,'notes'),{recursive:true});writeFileSync(file,'DREAM_REVOKED_SEARCH_SENTINEL');
  let allowed=true,revoked=false;const guard=()=>{if(!allowed)throw Error('PRIVATE_DREAM_LEASE');};
  const original=fs.readdir,read=spyOn(fs,'readdir').mockImplementation((async(...args:Parameters<typeof original>)=>{const result=await original(...args);if(String(args[0])===join(cwd,'notes')){allowed=false;revoked=true;}return result;}) as typeof original);
  const tools=createHostDreamTools({assertOwner:guard,async capture(){return{chatJid:'dream:private-tool-fixture',assertCurrent:guard};}});
  try{
    await expect(tools[1]!.execute({query:'DREAM_REVOKED_SEARCH_SENTINEL',scope:'notes',refresh:true} as never,{...api,conversationId:18,taskId:19} as never,context)).rejects.toThrow('Native Dream tool failed');
    expect(revoked).toBe(true);expect(db.query('SELECT path FROM workspace_files WHERE path=?').all('notes/dream-revoked-search.md')).toEqual([]);
  }finally{read.mockRestore();rmSync(file);await closeDatabase();}
});

test('private Dream tools: message post awaits committed storage before the registered broadcast',async()=>{
  const {createHostDreamTools}=await import('../../runtime/durable-engine/src/host-dream-tools.ts');
  const {setMessagesPostFn}=await import('../../runtime/src/extensions/messages-crud.js');
  const {initDatabase,getDb,closeDatabase}=await import('../../runtime/src/db/connection.js');initDatabase();
  const {admitSqliteWrite}=await import('../../runtime/src/db/sqlite-async-admission.js');
  const {storeChatMetadata,storeMessage}=await import('../../runtime/src/db.js');const chat='dream:private-broadcast-fixture';storeChatMetadata(chat,new Date().toISOString());
  let broadcasts=0;setMessagesPostFn(async(chatJid,content,isBot,_media,_blocks,authorise,signal)=>{
    if (!authorise) throw Error('Native source authority missing');
    const row=await admitSqliteWrite(getDb(),()=>storeMessage({id:'dream-broadcast-fixture',chat_jid:chatJid,sender:'fixture',sender_name:'Fixture',content,timestamp:new Date().toISOString(),is_from_me:isBot,is_bot_message:isBot}),authorise,signal);
    expect(getDb().inTransaction).toBe(false);broadcasts++;return row;
  });
  const tools=createHostDreamTools({assertOwner(){},async capture(){return{chatJid:chat,assertCurrent(){}};}});
  try{
    const result=await tools[0]!.execute({action:'post',content:'DREAM_BROADCAST_PARITY'} as never,{...api,conversationId:18,taskId:19} as never,context);
    expect(broadcasts).toBe(1);expect(JSON.stringify(result.output)).not.toContain('error');
  }finally{setMessagesPostFn(undefined);await closeDatabase();}
});

test("native scheduling rolls back if the accepted source is lost before commit", async () => {
  const { createHostScheduledTaskTools } = await import("../../runtime/durable-engine/src/host-scheduled-tasks-tool.js");
  const { initDatabase, getDb, closeDatabase } = await import("../../runtime/src/db/connection.js");
  initDatabase();
  const root = getDb();
  let checks = 0;
  const [, create] = createHostScheduledTaskTools({ root, assertOwner() {}, runtime: () => ({
    async captureToolSource() {
      return { operation: { chatJid: "web:schedule-revoked", primarySourceSeq: 1 },
        inputs: [{ chatJid: "web:schedule-revoked", branchId: "main", sourceSeq: 1 }],
        native: { assertCurrent() { if (++checks === 3) throw Error("Scheduling source revoked"); } } } as never;
    },
    assertCapturedSourceCurrent() {},
  }) });
  try {
    await expect(create!.execute({ schedule_type: "interval", schedule_value: 60_000, prompt: "No task should escape" } as never,
      { ...api, conversationId: 1, taskId: 2 } as never, context)).rejects.toThrow("Scheduling source revoked");
    expect(checks).toBe(3);
    expect(root.query("SELECT task_id FROM service_effect_s07_tasks").all()).toEqual([]);
    expect(root.query("SELECT id FROM scheduled_tasks").all()).toEqual([]);
  } finally { await closeDatabase(); }
});

test('edit receipts show a bounded diff and image reads label the requested path', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'host-builtin-receipts-'));
  const tools = createHostBuiltinTools({ cwd, names: ['edit', 'read'], authority: { assertAllowed() {} } });
  const run = (name: string, args: unknown) => tools.find(tool => tool.name === name)!.execute(args as never, api as never, context);
  try {
    writeFileSync(join(cwd, 'edit.txt'), 'original\n');
    const replacement = Array.from({ length: 180 }, (_, i) => `replacement ${i}: ${'x'.repeat(48)}`).join('\n');
    const edited = await run('edit', { path: 'edit.txt', edits: [{ oldText: 'original', newText: replacement }] });
    expect(readFileSync(join(cwd, 'edit.txt'), 'utf8')).toBe(`${replacement}\n`);
    expect(JSON.stringify(edited.output)).toContain('replacement 0:');
    expect(JSON.stringify(edited.output)).toContain('Diff excerpt limited');
    expect(JSON.stringify(edited.output)).not.toContain('replacement 179:');
    expect(JSON.stringify(edited.details)).toContain('replacement 179:');
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAAE0lEQVQImWP4z8DwnwGM/zMwAAAf7gP9qS/A4gAAAABJRU5ErkJggg==';
    const filename = 'chart $&.png';
    writeFileSync(join(cwd, filename), Buffer.from(png, 'base64'));
    const image = await run('read', { path: filename });
    expect(image.output).toContainEqual(expect.objectContaining({ type: 'text', text: expect.stringContaining(`Read image file ${filename} [image/png]`) }));
    expect(image.output).toContainEqual(expect.objectContaining({ type: 'image', mimeType: 'image/png', data: png }));
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

test('an edit with a very wide line still returns a changed fragment, not just an omission note', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'host-wide-edit-receipt-'));
  const [tool] = createHostBuiltinTools({ cwd, names: ['edit'], authority: { assertAllowed() {} } });
  try {
    const end = 'x'.repeat(5000);
    writeFileSync(join(cwd, 'wide.txt'), `CONTEXT ${end}\nORIGINAL ${end}\n`);
    const result = await tool!.execute({ path: 'wide.txt', edits: [{ oldText: 'ORIGINAL', newText: 'CHANGED' }] } as never, api as never, context);
    const excerpt = result.output?.filter(item => item.type === 'text').map(item => item.text).at(-1) ?? '';
    expect(excerpt.length).toBeLessThan(3050);
    expect(excerpt).toContain('ORIGINAL xxx');
    expect(excerpt).toContain('Diff excerpt limited');
    expect(result.details).toMatchObject({ diff: expect.stringContaining(`CHANGED ${end}`) });
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});
