// Self-isolating: forces PICLAW_DB_IN_MEMORY=1 via shared test helpers
import "../helpers.js";

import { beforeAll, describe, expect, test } from "bun:test";
import { getDb, initDatabase } from "../../src/db/connection.js";
import { getMessageByRowId } from "../../src/db/messages.js";
import { mcpAppReferencesForTool, projectTurnActivity, projectTurnStepDetail } from "../../src/channels/web/agent/turn-activity.js";
import { answerEntryIdFromMessageId, handleTurnActivity } from "../../src/channels/web/handlers/turn-activity.js";
import type { DurableTurnEntries } from "../../src/agent-pool/durable-runtime-adapter.js";

const assistant = (id: number, task: number, content: unknown[], stopReason = "toolUse", output = 10) =>
  ({ id, kind: "pi.assistant", byTaskId: task, model: [{ role: "assistant", content, stopReason, usage: { output }, timestamp: id }] });
const result = (id: number, task: number, callId: string, toolName: string, content: unknown[], extra: Record<string, unknown> = {}) =>
  ({ id, kind: "pi.tool-result", byTaskId: task, model: [{ role: "toolResult", toolCallId: callId, toolName, content, isError: false, ...extra }] });

function sampleTurn(): DurableTurnEntries {
  return {
    truncated: false,
    entries: [
      { id: 1, kind: "host.accepted", model: [{ role: "user", content: "do the thing" }] },
      assistant(2, 20, [
        { type: "thinking", thinking: "Plan: run the tests." },
        { type: "text", text: "Running the tests first." },
        { type: "toolCall", id: "call-a", name: "bash", arguments: { command: "bun test" } },
        { type: "toolCall", id: "call-b", name: "read", arguments: { path: "/tmp/a.txt" } },
      ]),
      result(3, 30, "call-a", "bash", [{ type: "text", text: "line1\nline2\n" + "x".repeat(2000) }], { durationMs: 4000 }),
      result(4, 31, "call-b", "read", [{ type: "text", text: "nope" }], { isError: true, durationMs: 50 }),
      { id: 5, kind: "host.accepted", model: [{ role: "user", content: "also check lint" }] },
      assistant(6, 21, [
        { type: "thinking", thinking: "Check the next result." },
        { type: "text", text: "Now checking lint." },
        { type: "toolCall", id: "call-c", name: "codemode", arguments: { code: "await tools.read({})" } },
      ]),
      result(7, 32, "call-c", "codemode", [{ type: "image", data: "AAAA", mimeType: "image/png" }],
        { durationMs: 900, details: { calls: [{ id: 1, name: "read", args: "{\"path\":\"/w/x.ts\"}", status: "ok", durationMs: 5 }, { id: 2, name: "bash", args: "{}", status: "error", durationMs: 7 }] } }),
      assistant(8, 22, [{ type: "thinking", thinking: "Done." }, { type: "text", text: "All finished." }], "stop", 40),
    ],
    tasks: {
      20: { kind: "pi.generation", startedAt: 1_000, endedAt: 2_000, outcome: "completed" },
      30: { kind: "pi.tool", startedAt: 2_000, endedAt: 6_000, outcome: "completed" },
      31: { kind: "pi.tool", startedAt: 2_000, endedAt: 2_050, outcome: "failed" },
      21: { kind: "pi.generation", startedAt: 6_000, endedAt: 7_000, outcome: "completed" },
      32: { kind: "pi.tool", startedAt: 7_000, endedAt: 7_900, outcome: "completed" },
      22: { kind: "pi.generation", startedAt: 7_900, endedAt: 9_000, outcome: "completed" },
    },
  };
}

describe("turn activity projection", () => {
  test("shows one tool-style row per committed optimiser operation without inflating tool counts", () => {
    const entry = (id: number, name: string, status: string, output: unknown, operation = name) => ({
      id, kind: 'piclaw.token-optimizer.operation', data: { id: operation, name, status, startedAt: 2_100, at: 2_500,
        input: { reason: 'verification-debt', prompt: 'PRIVATE_SIDE_PROMPT' }, output },
    });
    const sample = sampleTurn();
    const turn = { ...sample, entries: [...sample.entries.slice(0, 3),
      entry(9, 'optimizer.goal-check', 'running', null),
      entry(10, 'optimizer.learn', 'complete', { changes: { facts: [], suggestedTools: [], withdrawnTools: [] } }),
      ...sample.entries.slice(3),
      entry(11, 'optimizer.goal-check', 'complete', { delivery: 'simulated', evidence: 'PRIVATE_EVIDENCE' }),
      entry(12, 'optimizer.loop-judge', 'failed', { error: 'PRIVATE_PROVIDER_ERROR' }),
    ] };
    const activity = projectTurnActivity(turn, 8);
    expect(activity.tools).toBe(3);expect(activity.errors).toBe(1);expect(activity.tool_ms).toBe(4_900);
    const operations = activity.steps.filter(step => step.kind === 'optimizer');
    expect(operations.map(step => [step.id, step.tool?.title, step.tool?.status])).toEqual([
      ['optimizer:9', 'Optimiser · Flagged unverified edits (Watch only)', 'ok'],
      ['optimizer:12', 'Optimiser · Check whether the run is stuck', 'error'],
    ]);
    expect(activity.steps.findIndex(step => step.id === 'optimizer:9')).toBeLessThan(activity.steps.findIndex(step => step.id === 'input:5'));
    const detail = projectTurnStepDetail(turn, 'optimizer:9');
    expect(detail).toMatchObject({ kind: 'optimizer', output: 'Observed only. No advice was sent.' });
    expect(projectTurnStepDetail(turn, 'optimizer:11')).toBeNull();
    expect(projectTurnStepDetail(turn, 'tool:optimizer.goal-check')).toBeNull();
    expect(JSON.stringify([activity, detail, projectTurnStepDetail(turn,'optimizer:12')])).not.toContain('PRIVATE_');
  });
  test("orders thinking, commentary, steering and tool steps and keeps the final answer in the post", () => {
    const activity = projectTurnActivity(sampleTurn(), 8);
    expect(activity.steps.map((step) => step.id)).toEqual([
      "thinking:2:0", "text:2:1", "tool:call-a", "tool:call-b", "input:5", "thinking:6:0", "text:6:1", "tool:call-c", "thinking:8:0",
    ]);
    expect(activity.steps.some((step) => step.text === "All finished.")).toBe(false);
    expect(activity.duration_ms).toBe(8_000);
    expect(activity.output_tokens).toBe(60);
    expect(activity.tools).toBe(3);
    expect(activity.errors).toBe(1);
    // Parallel calls count once: [2000,6000) ∪ [2000,2050) ∪ [7000,7900).
    expect(activity.tool_ms).toBe(4_900);
  });

  test("summarises tools with bounded previews, image counts and nested code-mode calls", () => {
    const activity = projectTurnActivity(sampleTurn(), 8);
    const [bash, read, codemode] = activity.steps.filter((step) => step.kind === "tool").map((step) => step.tool!);
    expect(bash.title).toBe("bash: bun test");
    expect(bash.status).toBe("ok");
    expect(bash.duration_ms).toBe(4_000);
    expect(bash.output_chars).toBe(2012);
    expect(bash.output_lines).toBe(3);
    expect(bash.output_preview.length).toBeLessThanOrEqual(801);
    expect(read.status).toBe("error");
    expect(codemode.images).toBe(1);
    expect(JSON.stringify(codemode)).not.toContain("AAAA");
    expect(codemode.nested?.map((call) => [call.title, call.status])).toEqual([["read: /w/x.ts", "ok"], ["bash", "error"]]);
  });

  test("marks unanswered tool calls as running and aborted tasks as aborted", () => {
    const turn = sampleTurn();
    const entries = turn.entries.filter((entry) => entry.id !== 4);
    const activity = projectTurnActivity({ ...turn, entries, tasks: { ...turn.tasks, 30: { ...turn.tasks[30]!, outcome: "aborted" } } }, 8);
    const tools = activity.steps.filter((step) => step.kind === "tool").map((step) => step.tool!);
    expect(tools[0]!.status).toBe("aborted");
    expect(tools[1]!.status).toBe("running");
  });

  test("reads full step detail with output paging", () => {
    const turn = sampleTurn();
    const tool = projectTurnStepDetail(turn, "tool:call-a", 6);
    expect(tool?.args).toContain("\"command\": \"bun test\"");
    expect(tool?.output?.startsWith("line2")).toBe(true);
    expect(tool?.output_offset).toBe(6);
    expect(tool?.output_chars).toBe(2012);
    expect(tool?.input).toEqual({ original: '{"command":"bun test"}', readable: { kind: "shell", label: "Command", language: "shell", text: "bun test", only: true } });
    expect(projectTurnStepDetail(turn, "tool:call-c")?.input?.readable).toMatchObject({ kind: "code", label: "Script" });
    expect(projectTurnStepDetail(turn, "thinking:2:0")?.text).toBe("Plan: run the tests.");
    expect(projectTurnStepDetail(turn, "input:5")?.text).toBe("also check lint");
    expect(projectTurnStepDetail(turn, "thinking:2:1")).toBeNull();
    expect(projectTurnStepDetail(turn, "tool:missing")).toBeNull();
  });
});

describe("GET /agent/turn-activity", () => {
  const chat = "web:turn-activity";
  let replyId = "", legacyId = "", userId = "", failedId = "";
  beforeAll(() => {
    initDatabase();
    const db = getDb();
    db.prepare("INSERT OR IGNORE INTO chats(jid, name) VALUES (?, ?)").run(chat, chat);
    const insert = (id: string, bot: number) => String(db.prepare(`INSERT INTO messages(id, chat_jid, sender, sender_name, content, timestamp, is_from_me, is_bot_message, is_terminal_agent_reply)
      VALUES (?, ?, 'web-agent', 'agent', 'text', '2026-11-11T00:00:00.000Z', 0, ?, ?)`).run(id, chat, bot, bot).lastInsertRowid);
    replyId = insert("native-answer:inc:7:8", 1);
    legacyId = insert("legacy-reply", 1);
    userId = insert("native-answer:inc:7:9", 0);
    // A model-error reply has no answer entry, so there is no turn to read.
    failedId = insert("native-answer:inc:7:failed-10", 1);
  });

  test("flags durable replies for on-demand activity", () => {
    expect(getMessageByRowId(chat, Number(replyId))?.data.turn_activity).toBe(true);
    expect(getMessageByRowId(chat, Number(legacyId))?.data.turn_activity).toBeUndefined();
    expect(getMessageByRowId(chat, Number(userId))?.data.turn_activity).toBeUndefined();
    expect(getMessageByRowId(chat, Number(failedId))?.data.turn_activity).toBeUndefined();
  });
  const request = (params: Record<string, string>) => new URL(`http://local/agent/turn-activity?${new URLSearchParams(params)}`);

  test("parses only native answer ids", () => {
    expect(answerEntryIdFromMessageId("native-answer:inc:7:8")).toBe(8);
    expect(answerEntryIdFromMessageId("web-123")).toBeNull();
    expect(answerEntryIdFromMessageId("native-answer:inc:7:0")).toBeNull();
  });

  test("returns the projection for a stored reply and one step on request", async () => {
    const seen: Array<[string, number]> = [];
    const pool = { getTurnEntriesForChat: async (jid: string, answer: number) => { seen.push([jid, answer]); return sampleTurn(); } };
    const list = await handleTurnActivity(pool, request({ chat_jid: chat, message_id: replyId }));
    expect(list.status).toBe(200);
    expect((await list.json()).tools).toBe(3);
    const step = await handleTurnActivity(pool, request({ chat_jid: chat, message_id: replyId, step: "tool:call-b" }));
    const detail = await step.json() as any;
    expect(detail.output).toBe("nope");
    // A read with nothing else emitted offers only the model's view.
    expect(detail.emitted).toBeNull();
    expect(seen).toEqual([[chat, 8], [chat, 8]]);
  });

  test("reads committed commentary in order during a live turn without including the closing answer", async () => {
    const seen: Array<[string, number | undefined]> = [];
    const pool = { getTurnEntriesForChat: async (jid: string, answer?: number) => { seen.push([jid, answer]); return sampleTurn(); } };
    const response = await handleTurnActivity(pool, request({ chat_jid: chat, live: "1" }));
    expect(response.status).toBe(200);
    const body = await response.json() as any;
    expect(body.answer_entry_id).toBeNull();
    // A live read can race with settlement. The committed closing answer is still not commentary.
    expect(body.steps.map((step: any) => step.id)).toEqual([
      "thinking:2:0", "text:2:1", "tool:call-a", "tool:call-b", "input:5", "thinking:6:0", "text:6:1", "tool:call-c", "thinking:8:0",
    ]);
    expect(body.steps.filter((step: any) => step.kind === "text").map((step: any) => step.text)).toEqual(["Running the tests first.", "Now checking lint."]);
    expect(seen).toEqual([[chat, undefined]]);
    const step = await handleTurnActivity(pool, request({ chat_jid: chat, live: "1", step: "tool:call-b" }));
    expect((await step.json()).output).toBe("nope");
    const commentary = await handleTurnActivity(pool, request({ chat_jid: chat, live: "1", step: "text:6:1" }));
    expect(await commentary.json()).toMatchObject({ kind: "text", text: "Now checking lint." });
  });

  test("answers 400 for missing parameters and a uniform 404 otherwise", async () => {
    const pool = { getTurnEntriesForChat: async () => sampleTurn() };
    expect((await handleTurnActivity(pool, request({ chat_jid: chat }))).status).toBe(400);
    for (const [params, reader] of [
      [{ chat_jid: "web:other", message_id: replyId }, pool],
      [{ chat_jid: chat, message_id: "native-answer:inc:7:8" }, pool],
      [{ chat_jid: chat, message_id: legacyId }, pool],
      [{ chat_jid: chat, message_id: userId }, pool],
      [{ chat_jid: chat, message_id: replyId }, { getTurnEntriesForChat: async () => null }],
      [{ chat_jid: chat, message_id: replyId }, { getTurnEntriesForChat: async () => { throw new Error("Host binding conflict"); } }],
      [{ chat_jid: chat, message_id: replyId }, undefined],
      [{ chat_jid: chat, message_id: replyId, step: "tool:missing" }, pool],
    ] as const) {
      const response = await handleTurnActivity(reader as never, request(params as Record<string, string>));
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "Not found" });
    }
  });
});

test('MCP App references come only from the successful matching Code Mode task', () => {
  const sample = sampleTurn();
  const call = result(40, 32, 'call-c', 'codemode', []);
  const entries = [
    { id: 32, kind: 'piclaw.mcp-app-receipt', byTaskId: 31, data: { key: 'other', taskId: 92 } },
    { id: 33, kind: 'piclaw.mcp-app-receipt', byTaskId: 32, data: { key: 'first', taskId: 93, private: 'do not project' } },
    { id: 34, kind: 'piclaw.mcp-app-receipt', byTaskId: 32, data: { key: 'second', taskId: 94 } },
    { id: 35, kind: 'piclaw.mcp-app-receipt', byTaskId: 32, data: { key: 'invalid', taskId: -1 } },
    call,
    { id: 41, kind: 'piclaw.mcp-app-receipt', byTaskId: 32, data: { key: 'too late', taskId: 95 } },
  ];
  const turn = { ...sample, entries };
  expect(mcpAppReferencesForTool(turn, 'call-c')).toEqual([
    { entryId: 33, parentTaskId: 32, key: 'first', taskId: 93 },
    { entryId: 34, parentTaskId: 32, key: 'second', taskId: 94 },
  ]);
  expect(mcpAppReferencesForTool(turn, 'wrong-call')).toEqual([]);
  expect(mcpAppReferencesForTool({ ...turn, tasks: {} }, 'call-c')).toEqual([]);
  expect(mcpAppReferencesForTool({ ...turn, entries: [entries[1]!, result(40, 32, 'call-c', 'codemode', [], { isError: true })] }, 'call-c')).toEqual([]);
});

test('MCP App open grants no payload outside the exact saved reply, request and branch', async () => {
  const { createMcpAppOpenHandler } = await import('../../src/channels/web/handlers/mcp-app-open.js');
  const { admitAddonLocalRequest, withAddonLocalRequest } = await import('../../src/addons/local-context.js');
  const chat = 'web:mcp-app-open-fixture';
  const db = getDb();
  db.prepare('INSERT OR IGNORE INTO chats(jid, name) VALUES (?, ?)').run(chat, chat);
  const row = db.prepare(`INSERT INTO messages(id, chat_jid, sender, sender_name, content, timestamp, is_from_me, is_bot_message, is_terminal_agent_reply)
    VALUES ('native-answer:fixture:7:41', ?, 'web-agent', 'agent', 'text', '2026-11-11T00:00:00.000Z', 0, 1, 1)`).run(chat).lastInsertRowid;
  const principal = { kind: 'local', userId: 'default', username: 'local', displayName: 'Local', role: 'admin', mode: 'single-user',
    homeChatJid: 'web:default', authentication: { method: 'none', sessionId: null, expiresAt: null } } as const;
  const path = '/agent/mcp-app/open';
  let valid = true, changeBranch = false, changeAuth = false, opens = 0, operations = 0;
  let branch = 'original';
  const request = (override = {}, authenticated = true) => {
    const params = new URLSearchParams({ chat_jid: chat, message_id: String(row), step: 'tool:call-c', app: '39', ...override });
    const req = new Request(`http://local${path}?${params}`, { method: 'POST' });
    if (authenticated) admitAddonLocalRequest(req, principal, () => valid);
    return req;
  };
  const workspaceId = await withAddonLocalRequest(request(), async context => context?.workspaceId);
  expect(workspaceId).toBeDefined();
  const sample = sampleTurn();
  const turn = { ...sample, entries: [
    ...sample.entries.slice(0, 6),
    { id: 39, kind: 'piclaw.mcp-app-receipt', byTaskId: 32, data: { key: 'nested', taskId: 90 } },
    result(40, 32, 'call-c', 'codemode', []),
  ] };
  const detail = request();
  const detailUrl = new URL(detail.url);
  const pool = { getTurnEntriesForChat: async () => turn };
  expect(await (await handleTurnActivity(pool, detailUrl)).json()).not.toHaveProperty('mcp_apps');
  expect(await (await handleTurnActivity(pool, detailUrl, { mcpApps: true })).json()).toMatchObject({ mcp_apps: [{ entry_id: 39 }] });
  detailUrl.searchParams.set('live', '1');
  expect(await (await handleTurnActivity(pool, detailUrl, { mcpApps: true })).json()).not.toHaveProperty('mcp_apps');

  const handler = createMcpAppOpenHandler({ workspaceId: workspaceId!, assertOwner() {},
    resolveActiveTarget: target => ({ chatJid: target, branchId: branch, conversationId: 7, incarnation: 'fixture' }),
    async readTurn(target, answer) {
      expect(target.chatJid).toBe(chat); expect(answer).toBe(41);
      if (changeBranch) branch = 'different';
      return turn;
    },
    async open(_target, ref, _signal, check) {
      check(); opens++; expect(ref).toMatchObject({ entryId: 39, parentTaskId: 32, key: 'nested', taskId: 90 });
      if (changeAuth) valid = false;
      return { html: 'PRIVATE_FIXTURE_HTML' };
    },
    async operation(target, identity, input, _signal, check) {
      check(); operations++; expect(target.chatJid).toBe(chat); expect(identity).toMatchObject({kind:'saved',reference:{entryId:39,key:'nested'}});
      if(input.phase!=='request') throw Error('unexpected phase');
      return {challenge:crypto.randomUUID(),operation:input.packet};
    },
  });
  for (const denied of [request({}, false), request({ chat_jid: 'web:other' }), request({ step: 'tool:wrong' }), request({ app: '40' })]) {
    expect((await handler(denied, path))?.status).toBe(404);
  }
  expect(opens).toBe(0);
  const allowed = await handler(request(), path);
  expect(allowed?.status).toBe(200);
  expect(allowed?.headers.get('cache-control')).toBe('private, no-store');
  expect(await allowed?.json()).toEqual({ html: 'PRIVATE_FIXTURE_HTML' });
  changeBranch = true;
  expect((await handler(request(), path))?.status).toBe(404);
  expect(opens).toBe(1);
  changeBranch = false; changeAuth = true;
  const revoked = await handler(request(), path);
  expect(revoked?.status).toBe(404);
  expect(await revoked?.text()).not.toContain('PRIVATE_FIXTURE_HTML');
  expect(opens).toBe(2);

  valid = true;
  const operationPath='/agent/mcp-app/operation';
  const operationRequest=(body:unknown, authenticated=true)=>{
    const params=new URLSearchParams({chat_jid:chat,message_id:String(row),step:'tool:call-c',app:'39'});
    const req=new Request(`http://local${operationPath}?${params}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(authenticated)admitAddonLocalRequest(req,principal,()=>valid);
    return req;
  };
  const packet={jsonrpc:'2.0',id:7,method:'tools/call',params:{name:'fixture',arguments:{label:'exact'}}};
  const malformedOperation=await handler(operationRequest({phase:'request',packet,destination:'forged'}),operationPath);
  expect(malformedOperation?.status).toBe(404);
  expect(malformedOperation?.headers.get('x-mcp-app-reason')).toBe('invalid-operation');
  expect((await handler(operationRequest({phase:'request',packet},false),operationPath))?.status).toBe(404);
  expect(await (await handler(operationRequest({phase:'request',packet}),operationPath))?.json()).toMatchObject({operation:packet});
  expect(operations).toBe(1);

  valid = true;
  const handle = crypto.randomUUID();
  const liveReq = (change: Record<string,string> = {}, authorised = true) => {
    const params = new URLSearchParams({chat_jid:chat,step:'tool:call-c',live:'1',...change});
    const req = new Request(`http://local${path}?${params}`,{method:'POST'});
    if (authorised) admitAddonLocalRequest(req, principal, () => valid);
    return req;
  };
  let liveReads = 0, liveOperations = 0, revokeLive = false;
  const liveHandler = createMcpAppOpenHandler({workspaceId:workspaceId!,assertOwner(){},
    resolveActiveTarget: id => id === chat ? {chatJid:chat,branchId:branch,conversationId:7,incarnation:'fixture'} : undefined,
    async readTurn() { throw Error('Live discovery cannot read the saved reply'); },
    async open() { throw Error('Live discovery cannot open a saved reply'); },
    async live(target,callId,selected,_request,check) {
      check();liveReads++;
      if(target.conversationId!==7 || callId!=='call-c' || (selected!==null && selected!==handle))return;
      if(revokeLive)valid=false;
      return selected===null ? {live_apps:[handle]} : {html:'PRIVATE_LIVE_HTML'};
    },
    async operation(target,identity,input,_signal,check){
      check();liveOperations++;
      expect(target.chatJid).toBe(chat);expect(identity.kind).toBe('live');
      if(identity.kind!=='live'||input.phase!=='request')throw Error('unexpected live operation');
      return {challenge:crypto.randomUUID(),connection:'fixture',operation:input.packet};
    },
  });
  for (const denied of [liveReq({},false),liveReq({chat_jid:'web:foreign'}),liveReq({message_id:String(row)}),
    liveReq({check:'1'}),liveReq({resource_uri:'ui://forged/echo'}),liveReq({live_app:'not-a-uuid'})]) {
    expect((await liveHandler(denied,path))?.status).toBe(404);
  }
  expect(liveReads).toBe(0);
  expect(await (await liveHandler(liveReq(),path))?.json()).toEqual({live_apps:[handle]});
  expect((await liveHandler(liveReq({live_app:crypto.randomUUID()}),path))?.status).toBe(404);
  expect(await (await liveHandler(liveReq({live_app:handle}),path))?.json()).toEqual({html:'PRIVATE_LIVE_HTML'});
  const liveView=crypto.randomUUID();
  const liveOperation=new Request(`http://local${operationPath}?${new URLSearchParams({chat_jid:chat,step:'tool:call-c',live:'1',live_view:liveView})}`,
    {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({phase:'request',packet})});
  admitAddonLocalRequest(liveOperation,principal,()=>valid);
  expect(await (await liveHandler(liveOperation,operationPath))?.json()).toMatchObject({connection:'fixture',operation:packet});
  expect(liveOperations).toBe(1);
  revokeLive=true;
  const liveRevoked=await liveHandler(liveReq({live_app:handle}),path);
  expect(liveRevoked?.status).toBe(404);
  expect(await liveRevoked?.text()).not.toContain('PRIVATE_LIVE_HTML');
});
