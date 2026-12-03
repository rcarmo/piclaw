import './src/test-guard.js';
import { expect, test } from 'bun:test';
import { createHostChatTool } from '../../runtime/durable-engine/src/host-chat-tool.js';
import { setLocalChatTransport } from '../../runtime/src/extensions/chat-transport-registry.js';
import { createHostListToolsTool } from '../../runtime/durable-engine/src/host-list-tools-tool.js';
import { createHostDreamTools } from '../../runtime/durable-engine/src/host-dream-tools.js';
import { readForegroundMessages } from '../../runtime/durable-engine/src/host-workspace-search-tool.js';

const source = 'web:source';
function capture() {
  return {
    operation: { chatJid: source, primarySourceSeq: 1 },
    inputs: [{ chatJid: source, branchId: 'branch-source', sourceSeq: 1 }],
    native: { assertCurrent() {} },
    delegateModel: false,
  } as any;
}
const api = { conversationId: 7, taskId: 9, callId: 'chat-call' } as any;
const context = { abortSignal: undefined } as any;

test('native chat derives sender, resolves alias through transport and fences exact source', async () => {
  const captured = capture();
  let checks = 0, sends = 0;
  let seen: any;
  setLocalChatTransport({ id: 'local', async send(request) {
    sends++;
    seen = request;
    request.assertSourceCurrent?.();
    return { source_chat_jid: request.source_chat_jid, target_chat_jid: 'web:target', target_agent_name: 'target', relayed: true, queued: 'followup', submission_id: 23 };
  } });
  try {
    const tool = createHostChatTool({
      root: {} as any,
      assertOwner() {},
      runtime: () => ({
        async captureToolSource() { return captured; },
        assertCapturedSourceCurrent(inputs: any[]) { expect(inputs).toBe(captured.inputs); checks++; },
      } as any),
    });
    const result = await tool.execute({ target_agent_name: '@target', content: 'handoff', mode: 'queue' }, api, context);
    expect(sends).toBe(1);
    expect(seen.address).toMatchObject({ kind: 'local', targetKind: 'agent', target: 'target', raw: '@target' });
    expect(seen.source_chat_jid).toBe(source);
    expect(seen.mode).toBe('queue');
    expect(result.output?.[0]).toMatchObject({ text: 'Relayed to @target (web:target) and queued as a follow-up.' });
    expect(result.details).toMatchObject({ relayed: true, target_chat_jid: 'web:target' });
    expect(checks).toBeGreaterThanOrEqual(5);
  } finally { setLocalChatTransport(undefined); }
});

test('native list_tools follows the resolved SDK tool selection', async () => {
  const captured = capture();
  const registrations = [
    { name: 'chat', description: 'Send a handoff', parameters: {}, replay: 'unsafe' },
    { name: 'read', description: 'Read files', parameters: {}, replay: 'safe' },
  ] as any;
  const tool = createHostListToolsTool({ assertOwner() {}, runtime: () => ({
    async captureToolSource() { return captured; }, assertCapturedSourceCurrent() {},
  } as any) });
  const result = await tool.execute({ query: 'chat', include_parameters: true }, { ...api, agent: async () => ({ tools: registrations,
    callable: [{ name: 'not_offered', description: 'Chat transport internals' }], deferred: [{ name: 'deferred_chat' }] }) }, context);
  expect(JSON.stringify(result.output)).toContain('chat');
  expect(JSON.stringify(result.output)).not.toContain('not_offered');
  expect(JSON.stringify(result.output)).not.toContain('deferred_chat');
  expect(result.details).toMatchObject({ count: 1, tools: [{ name: 'chat', replay: 'unsafe', parameters: {} }] });
});


test('shared query tools route only absent Dream sources to foreground and deny ordinary message mutations', async () => {
  const captured = capture();
  let staleDream = false, foregroundFailure = false, searches = 0;
  const [messages, search] = createHostDreamTools({ assertOwner() {}, async capture() {
    if (staleDream) throw Error('Dream source revoked');
    return undefined;
  }, foreground: {
    messages: readForegroundMessages({ assertOwner() {}, runtime: () => ({
      async captureToolSource() { return captured; }, assertCapturedSourceCurrent() {},
    } as any) }),
    async search() {
      searches++;
      if (foregroundFailure) throw Error('private fixture error');
      return { output: [{ type: 'text', text: 'Foreground search' }] };
    },
  } });
  for (const args of [{ action: 'post', content: 'must not write' }, { action: 'get', row_ids: [1], chat_jid: '*' }]) {
    const result = await messages!.execute(args as never, api, context);
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.output)).toContain('read-only access to the current chat');
  }
  expect((await search!.execute({ query: 'anything' } as never, api, context)).output).toEqual([{ type: 'text', text: 'Foreground search' }]);
  foregroundFailure = true;
  await expect(search!.execute({ query: 'anything' } as never, api, context)).rejects.toThrow('Native foreground workspace search failed');
  staleDream = true;
  await expect(search!.execute({ query: 'anything' } as never, api, context)).rejects.toThrow('Native Dream tool failed');
  expect(searches).toBe(2);
});

test('native chat cancellation during transport validation does not start delivery', async () => {
  const captured = capture();
  const controller = new AbortController();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let sends = 0;
  setLocalChatTransport({ id: 'local', async validate() { entered.resolve(); await release.promise; },
    async send() { sends++; throw Error('unreachable'); } });
  try {
    const tool = createHostChatTool({ root: {} as any, assertOwner() {}, runtime: () => ({
      async captureToolSource() { return captured; }, assertCapturedSourceCurrent() {},
    } as any) });
    const pending = tool.execute({ target_chat_jid: 'web:target', content: 'cancel during validation' }, api,
      { ...context, abortSignal: controller.signal });
    await Promise.race([entered.promise, pending]);
    controller.abort(Error('cancelled before delivery'));
    release.resolve();
    await expect(pending).rejects.toThrow('cancelled before delivery');
    expect(sends).toBe(0);
  } finally { release.resolve(); setLocalChatTransport(undefined); }
});

test('native chat refuses a stale accepted source before transport send', async () => {
  const captured = capture();
  let allowed = true, sends = 0;
  setLocalChatTransport({ id: 'local', async send() { sends++; throw Error('unreachable'); } });
  try {
    const tool = createHostChatTool({
      root: {} as any,
      assertOwner() {},
      runtime: () => ({
        async captureToolSource() { return captured; },
        assertCapturedSourceCurrent() { if (!allowed) throw Error('stale source'); },
      } as any),
    });
    allowed = false;
    await expect(tool.execute({ target_chat_jid: 'web:target', content: 'stale' }, api, context)).rejects.toThrow('stale source');
    expect(sends).toBe(0);
  } finally { setLocalChatTransport(undefined); }
});
