import './src/test-guard.js';
import { expect } from 'bun:test';
import { isolatedApplicationTest } from './src/isolated-application-test.js';
import { nativeGoalFixture } from './src/native-goal-default-fixture.js';
import { createUser } from '../../runtime/src/db/users.js';
import { assignRootOwner } from '../../runtime/src/db/session-ownership.js';

const applicationTest = isolatedApplicationTest(import.meta.url);
const source = 'web:default';

applicationTest('native fork publishes a new route with an as-of transcript and no duplicated host posts', async () => {
  const transcripts: unknown[][] = [];
  const f = await nativeGoalFixture(false, false, (attempt, transcript) => {
    transcripts.push(structuredClone(transcript.messages));
    return [{ type: 'text', text: `Fixture reply ${attempt}` }];
  });
  const fork = (chat: string, agentName: string) => f.channel.handleAgentBranchFork(new Request('https://fixture/agent/branch-fork', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source_chat_jid: chat, agent_name: agentName }),
  }));
  const send = async (chat: string, content: string) => {
    const reply = await f.channel.handleAgentMessage(new Request(`https://fixture/agent/default/message?chat_jid=${encodeURIComponent(chat)}`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ content }),
    }), '/agent/default/message');
    expect(reply.status).toBe(201);
    const { submission_id } = await reply.json() as { submission_id: number };
    await f.until(() => f.status(submission_id) === 'done' && !!f.root.query('SELECT 1 FROM messages WHERE chat_jid=? AND is_terminal_agent_reply=1').get(chat));
  };
  const snapshot = () => ({
    conversations: f.root.query('SELECT * FROM conversations ORDER BY id').all(),
    branches: f.root.query('SELECT * FROM chat_branches ORDER BY branch_id').all(),
    chats: f.root.query('SELECT * FROM chats ORDER BY jid').all(),
    bindings: f.root.query("SELECT * FROM documents WHERE owner_id=1 AND retired_at IS NULL ORDER BY id").all(),
  });
  try {
    const first = await f.send('Shared parent context'); await f.entered.promise;
    const queued = await f.send('Do not fork the queued or live run', 'queue');
    const busy = await fork(source, 'research');
    expect(busy.status).toBe(400);
    expect(await busy.json()).toMatchObject({ error: expect.stringContaining('source chat is still active') });
    await f.channel.handleAgentQueueRemove(new Request('https://fixture/agent/queue-remove', {
      method: 'POST', body: JSON.stringify({ chat_jid: source, row_id: queued.submission_id }),
    }));
    f.held.release();
    await f.until(() => f.status(first.submission_id) === 'done' && !!f.root.query('SELECT 1 FROM messages WHERE chat_jid=? AND is_terminal_agent_reply=1').get(source));

    const before = snapshot();
    f.root.exec(`CREATE TRIGGER fixture_fork_failure BEFORE INSERT ON chat_branches WHEN new.parent_branch_id IS NOT NULL
      BEGIN SELECT RAISE(ABORT, 'fixture fork rollback'); END;`);
    try {
      const failed = await fork(source, 'research');
      expect(failed.status).toBe(400);
      expect(await failed.json()).toMatchObject({ error: expect.stringContaining('fixture fork rollback') });
      expect(snapshot()).toEqual(before);
    } finally { f.root.exec('DROP TRIGGER fixture_fork_failure'); }
    // The SDK seals the failed storage session even after a successful SQL rollback.
    await f.reopen();
    const reopened = snapshot();
    expect(reopened).toEqual(before);

    const denied = new AbortController(); denied.abort();
    await expect(f.pool.createForkedChatBranch(source, { signal: denied.signal })).rejects.toMatchObject({ name: 'AbortError' });
    await expect(f.pool.createForkedChatBranch(source, { authorise() { throw Error('revoked caller'); } })).rejects.toThrow('revoked caller');
    expect(snapshot()).toEqual(before);
    expect((await fork('web:missing', 'research')).status).toBe(400);
    expect(snapshot()).toEqual(before);

    const response = await fork(source, 'research');
    const body = await response.json() as { branch?: { chat_jid: string; branch_id: string; root_chat_jid: string; parent_branch_id: string; agent_name: string }; error?: string };
    expect(response.status, body.error).toBe(201);
    const branch = body.branch!;
    expect(branch).toMatchObject({ root_chat_jid: source, agent_name: 'research', archived_at: null });
    expect(branch.parent_branch_id).toBe((before.branches.find((row: any) => row.chat_jid === source) as any).branch_id);
    expect(f.root.query('SELECT count(*) AS n FROM messages WHERE chat_jid=?').get(branch.chat_jid)).toEqual({ n: 0 });
    const parentPort = f.backend.sessionOptions.getDurableSession!(source)!;
    const childPort = f.backend.sessionOptions.getDurableSession!(branch.chat_jid)!;
    expect(childPort.sessionId).not.toBe(parentPort.sessionId);
    expect(await childPort.readModel!()).toBe(await parentPort.readModel!());
    const childTree = await f.pool.getSessionTreeForChat(branch.chat_jid);
    expect(JSON.stringify(childTree)).toContain('Shared parent context');
    expect(JSON.stringify(childTree)).not.toContain('Do not fork the queued or live run');
    await f.reopen();
    expect(await f.pool.getSessionTreeForChat(branch.chat_jid)).toEqual(childTree);
    await send(source, 'Parent addition after the fork');
    await send(branch.chat_jid, 'Child follow-up');
    expect(JSON.stringify(transcripts.at(-1))).toContain('Shared parent context');
    expect(JSON.stringify(transcripts.at(-1))).not.toContain('Parent addition after the fork');
    expect(JSON.stringify(transcripts.at(-1))).not.toContain('Do not fork the queued or live run');
    expect(JSON.stringify(await f.pool.getSessionTreeForChat(source))).not.toContain('Child follow-up');
    const nested = await fork(branch.chat_jid, 'nested');
    expect(nested.status).toBe(201);
    const nestedBranch = (await nested.json() as { branch: { chat_jid: string; parent_branch_id: string; root_chat_jid: string } }).branch;
    expect(nestedBranch).toMatchObject({ parent_branch_id: branch.branch_id, root_chat_jid: source });
    expect(JSON.stringify(await f.pool.getSessionTreeForChat(nestedBranch.chat_jid))).toContain('Child follow-up');

    const empty = await f.pool.createRootChatSession('empty-source');
    const emptyFork = await fork(empty.chat_jid, 'research');
    const emptyForkBody = await emptyFork.json() as { branch?: { chat_jid: string; parent_branch_id: string; agent_name: string }; error?: string };
    expect(emptyFork.status, emptyForkBody.error).toBe(201);
    expect(emptyForkBody.branch).toMatchObject({ parent_branch_id: empty.branch_id, agent_name: 'research-2' });
    await f.pool.pruneChatBranch(emptyForkBody.branch!.chat_jid);
    expect((await fork(emptyForkBody.branch!.chat_jid, 'archived-child')).status).toBe(400);
    const privateRoot = await f.pool.createRootChatSession('owner-only');
    const owner = createUser(f.root, { username: 'owner-fixture', displayName: 'Owner Fixture' });
    assignRootOwner(f.root, privateRoot.chat_jid, owner.id);
    const beforePrivateFork = snapshot();
    expect((await fork(privateRoot.chat_jid, 'private-child')).status).toBe(400);
    expect(snapshot()).toEqual(beforePrivateFork);
  } finally { await f.close(); }
}, 30_000);
