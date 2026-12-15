import { expect, test } from 'bun:test';

import {
  canOpenPeerOrigin,
  mergeActiveAndBranchChats,
  normalizeActiveChatRows,
  normalizeCurrentRootBranchRows,
} from '../../web/src/ui/app-chat-agents.js';

test('peer origins must be exact local sessions the viewer can open', () => {
  const inventory = [
    { chat_jid: 'web:source', agent_name: 'renamed' },
    { chat_jid: 'web:other', agent_name: 'old-name' },
    { chat_jid: 'web:archived', archived_at: '2026-01-01' },
    { chat_jid: 'web:denied', capabilities: { open: false } },
    { chat_jid: 'remote:peer' },
  ];
  expect(canOpenPeerOrigin('web:source', inventory)).toBe(true);
  for (const jid of ['web:archived', 'web:denied', 'web:missing', 'remote:peer', 'old-name', '']) {
    expect(canOpenPeerOrigin(jid, inventory)).toBe(false);
  }
});

test('normalizeActiveChatRows keeps only rows with non-empty chat and agent handles', () => {
  const valid = { chat_jid: 'chat:1', agent_name: '@alpha', extra: true };
  const rows = [
    valid,
    { chat_jid: 'chat:2', agent_name: '   ' },
    { chat_jid: '   ', agent_name: '@beta' },
    { chat_jid: 42, agent_name: '@gamma' },
    null,
  ];

  const normalized = normalizeActiveChatRows(rows);
  expect(normalized).toEqual([valid]);
  expect(normalized[0]).toBe(valid);
});

test('normalizeCurrentRootBranchRows only requires string payload fields', () => {
  const withEmptyHandle = { chat_jid: 'chat:1', agent_name: '' };
  const withHandle = { chat_jid: 'chat:2', agent_name: '@beta' };

  expect(
    normalizeCurrentRootBranchRows([
      withEmptyHandle,
      withHandle,
      { chat_jid: 'chat:3', agent_name: null },
      { chat_jid: null, agent_name: '@gamma' },
    ]),
  ).toEqual([withEmptyHandle, withHandle]);
});

test('activity cannot add sessions missing from the registry', () => {
  const active = [{ chat_jid: 'chat:1', agent_name: '@alpha' }];
  expect(mergeActiveAndBranchChats(active, [], 'chat:1')).toEqual([]);
  expect(mergeActiveAndBranchChats(active, null, 'chat:1')).toEqual([]);
  const branch = [{ chat_jid: 'chat:2', agent_name: '@beta' }];
  expect(mergeActiveAndBranchChats(active, branch, 'chat:1')).toEqual(branch);
});

test('activity enriches statuses without replacing registry metadata', () => {
  const active = [
    { chat_jid: 'chat:a', agent_name: '@active-a', is_active: true, activity_status: 'working', updated_at: '2025-01-01T00:00:00Z' },
    { chat_jid: 'chat:b', agent_name: '@active-b', is_active: null, source: 'active' },
    { chat_jid: 'chat:d', agent_name: '@active-d', is_active: false, source: 'active-false' },
  ];
  const branch = [
    { chat_jid: 'chat:d', agent_name: '@branch-d', is_active: true, archived_at: null, updated_at: '2026-01-04T00:00:00Z' },
    { chat_jid: 'chat:b', agent_name: '@branch-b', is_active: true, archived_at: null, updated_at: '2026-01-02T00:00:00Z' },
    { chat_jid: 'chat:c', agent_name: '@branch-c', is_active: false, archived_at: '2026-01-05T00:00:00Z', updated_at: '2026-01-05T00:00:00Z' },
    { chat_jid: 'chat:a', agent_name: '@branch-a', is_active: false, archived_at: null, updated_at: '2026-01-03T00:00:00Z', branchOnly: true },
  ];

  const merged = mergeActiveAndBranchChats(active, branch, 'chat:c');

  expect(merged.map((chat) => chat.chat_jid)).toEqual(['chat:c', 'chat:a', 'chat:b', 'chat:d']);
  expect(merged[1]).toMatchObject({
    chat_jid: 'chat:a',
    agent_name: '@branch-a',
    branchOnly: true,
    activity_status: 'working',
    is_active: true,
    updated_at: '2026-01-03T00:00:00Z',
  });
  expect(merged[2]).toMatchObject({
    chat_jid: 'chat:b',
    agent_name: '@branch-b',
    is_active: true,
    updated_at: '2026-01-02T00:00:00Z',
  });
  expect(merged[3]).toMatchObject({
    chat_jid: 'chat:d',
    agent_name: '@branch-d',
    is_active: false,
    updated_at: '2026-01-04T00:00:00Z',
  });
  expect(merged[0]).toBe(branch[2]);
});
