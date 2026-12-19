import type { AppBinding } from './app-receipt.ts';
import type { LiveMcpAppTask } from './app-live-task.ts';

type Attachment = { target: LiveMcpAppTask; binding: AppBinding; generation: string };
const LIFETIME_MS = 15 * 60_000;
const MAX_VIEWS = 128;

/** Ephemeral browser continuations own observation only. No task creation,
 * credential or executable RPC goes into this registry. */
export function createMcpAppLiveAttachments(now = Date.now) {
  const records = new Map<string, { scope: string; expires: number; attachment: Attachment }>();
  return {
    issue(scope: string, attachment: Attachment): string | undefined {
      const at = now();
      for (const [token, record] of records) if (record.expires <= at) records.delete(token);
      if (records.size >= MAX_VIEWS) return;
      const token = crypto.randomUUID();
      records.set(token, { scope, expires: at + LIFETIME_MS, attachment: structuredClone(attachment) });
      return token;
    },
    read(scope: string, token: string): Attachment | undefined {
      const record = records.get(token);
      if (!record) return;
      if (record.expires <= now()) { records.delete(token); return; }
      if (record.scope === scope) return structuredClone(record.attachment);
    },
  };
}
