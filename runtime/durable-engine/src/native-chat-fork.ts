import type { Database } from 'bun:sqlite';
import type { SqliteExecutor } from '@earendil-works/pi-durable/storage/sqlite';
import { normalizeBranchAgentName } from '../../src/db/chat-branches.js';
import { ChatAccessDenied, getRootOwnership } from '../../src/db/session-ownership.js';
import type { ChatBranchRecord } from '../../src/db/types.js';

export interface NativeForkSource {
  branch_id: string;
  root_chat_jid: string;
  agent_name: string;
}

/** Validate an unarchived, unowned source and its root family. */
export function readNativeForkSource(root: Database, chat: string): NativeForkSource {
  const row = root.query(`SELECT branch_id, root_chat_jid, agent_name FROM chat_branches
    WHERE chat_jid=? AND archived_at IS NULL AND handle_owner_id=''`).get(chat) as NativeForkSource | null;
  if (!row || getRootOwnership(root, chat)) throw new ChatAccessDenied();
  return row;
}

/** The SDK writer transaction owns host publication too; use its executor. */
export async function insertNativeFork(tx: SqliteExecutor, source: NativeForkSource, identity: { chatJid: string; branchId: string }, at: string, requestedName?: string | null): Promise<ChatBranchRecord> {
  const base = normalizeBranchAgentName(requestedName || source.agent_name).slice(0, 80) || 'branch';
  const used = new Set((await tx.all<{ agent_name: string }>(`SELECT agent_name FROM chat_branches
    WHERE archived_at IS NULL AND handle_owner_id='' AND (agent_name=? OR agent_name GLOB ?)`, base, `${base}-*`)).map(row => row.agent_name));
  let name = base;
  for (let suffix = 2; used.has(name); suffix++) name = `${base}-${suffix}`;
  await tx.run('INSERT INTO chats(jid,name,last_message_time) VALUES (?,?,?)', identity.chatJid, name, at);
  await tx.run(`INSERT INTO chat_branches(branch_id,chat_jid,root_chat_jid,parent_branch_id,agent_name,created_at,updated_at,archived_at,handle_owner_id)
    VALUES (?,?,?,?,?,?,?,NULL,'')`, identity.branchId, identity.chatJid, source.root_chat_jid, source.branch_id, name, at, at);
  return { branch_id: identity.branchId, chat_jid: identity.chatJid, root_chat_jid: source.root_chat_jid,
    parent_branch_id: source.branch_id, agent_name: name, display_name: null, archived_at: null, created_at: at, updated_at: at };
}
