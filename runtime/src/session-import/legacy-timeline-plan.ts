import { Database } from 'bun:sqlite';
import { resolve } from 'node:path';

interface LegacyBranch {
  branch_id: string;
  chat_jid: string;
  parent_branch_id: string | null;
  agent_name: string;
  archived_at: string | null;
  title: string | null;
}

/** Inventory all non-archived web sessions, including those with no timeline rows. */
export function planLegacyTimeline(source: string) {
  const database = new Database(resolve(source), { readonly: true, create: false });
  try {
    return database.transaction(() => {
      const applicationId = database.query('PRAGMA application_id').values()[0]?.[0];
      const columns = database.query('PRAGMA table_info(chat_cursors)').values().map(row => row[1]);
      if (applicationId !== 0 || !columns.includes('inflight_message_id')) {
        throw Error('Expected a legacy PiClaw v3 database');
      }
      const branches = database.query<LegacyBranch, []>(`SELECT b.branch_id,b.chat_jid,b.parent_branch_id,b.agent_name,b.archived_at,c.name AS title
        FROM chat_branches b LEFT JOIN chats c ON c.jid=b.chat_jid`).all();
      const byId = new Map(branches.map(branch => [branch.branch_id, branch]));
      const byJid = new Map(branches.map(branch => [branch.chat_jid, branch]));
      // Pre-registry v3 default chats have no branch row. Do not infer identity or
      // archive state for any other unregistered chat.
      const activity = database.query<{ chat_jid: string; total: number; lastActivity: string | null }, []>(`SELECT chat_jid,count(*) total,max(timestamp) lastActivity
        FROM messages WHERE chat_jid LIKE 'web:%' GROUP BY chat_jid`).all();
      const byActivity = new Map(activity.map(row => [row.chat_jid, row]));
      const defaultChat = database.query<{ name: string | null }, []>("SELECT name FROM chats WHERE jid='web:default'").get();
      const jids = new Set([...branches.map(branch => branch.chat_jid).filter(jid => jid.startsWith('web:')), ...byActivity.keys()]);
      if (defaultChat) jids.add('web:default');
      const skipped: { chatJid: string; reason: string }[] = [];
      const sessions = [...jids].sort().flatMap(chat_jid => {
        const branch = byJid.get(chat_jid);
        if (!branch && chat_jid !== 'web:default') {
          skipped.push({ chatJid: chat_jid, reason: 'unregistered' });
          return [];
        }
        const seen = new Set<string>();
        let missingAncestor: string | null = null;
        for (let ancestor = branch; ancestor;) {
          if (ancestor.archived_at !== null) {
            skipped.push({ chatJid: chat_jid, reason: 'archived' });
            return [];
          }
          if (seen.has(ancestor.branch_id)) throw Error('Legacy branch graph has a cycle');
          seen.add(ancestor.branch_id);
          const parent: string | null = ancestor.parent_branch_id;
          ancestor = parent ? byId.get(parent) : undefined;
          if (parent && !ancestor) missingAncestor = parent;
        }
        return [{ chatJid: chat_jid, branchId: branch?.branch_id ?? null, originalHandle: branch?.agent_name ?? 'default',
          originalTitle: branch ? branch.title : (defaultChat?.name ?? null),
          parentChatJid: branch?.parent_branch_id ? (byId.get(branch.parent_branch_id)?.chat_jid ?? null) : null,
          ...(missingAncestor ? { missingAncestor } : {}), lastActivity: byActivity.get(chat_jid)?.lastActivity ?? null,
          timelineRows: byActivity.get(chat_jid)?.total ?? 0 }];
      });
      const selected = new Set(sessions.map(session => session.chatJid));
      const handleUse = new Map<string, number>();
      for (const session of sessions) {
        const handle = session.originalHandle.toLowerCase();
        handleUse.set(handle, (handleUse.get(handle) ?? 0) + 1);
      }
      const blockers = sessions.flatMap(session => {
        const { originalHandle, chatJid } = session;
        const reasons = [];
        if (session.missingAncestor) reasons.push('missing-ancestor');
        if (!/^[a-z0-9_-]{1,64}$/.test(originalHandle) || (originalHandle === 'default') !== (chatJid === 'web:default')) reasons.push('unsupported-original-handle');
        if (handleUse.get(originalHandle.toLowerCase())! > 1) reasons.push('duplicate-original-handle');
        return reasons.map(reason => ({ chatJid, reason }));
      });
      return { sessions: sessions.map(session => ({ ...session,
        parentSelected: !session.missingAncestor && (session.parentChatJid === null || selected.has(session.parentChatJid)) })), skipped, blockers };
    })();
  } finally { database.close(); }
}
