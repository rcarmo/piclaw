import type { ConversationId, TaskId } from '@earendil-works/pi-durable';
import type { AppBinding } from './app-receipt.ts';

export type McpAppInvocation = { conversationId: ConversationId; taskId: TaskId; callId: string; registeredTool: string };

/** Register only from the selected, authorised tool immediately before its
 * body runs. An alias can survive a connection rebuild; it is never sufficient
 * by itself to authorise a live view against the new connection. */
export function createLiveMcpAppBindings() {
  const active = new Map<TaskId, { identity: McpAppInvocation; binding: AppBinding; handle: string; check(): void }>();
  return {
    begin(identity: McpAppInvocation, binding: AppBinding, check: () => void): () => void {
      check();
      if (active.size >= 128 || active.has(identity.taskId)) return () => {};
      const entry = { identity: Object.freeze({ ...identity }), binding: Object.freeze({ ...binding }), handle: crypto.randomUUID(), check };
      active.set(identity.taskId, entry);
      return () => { if (active.get(identity.taskId) === entry) active.delete(identity.taskId); };
    },
    capture(identity: McpAppInvocation) {
      const entry = active.get(identity.taskId);
      if (!entry || entry.identity.conversationId !== identity.conversationId || entry.identity.callId !== identity.callId ||
          entry.identity.registeredTool !== identity.registeredTool) return;
      const taskId = identity.taskId;
      const assertCurrent = () => {
        if (active.get(taskId) !== entry) throw Error('MCP App running invocation ended');
        entry.check();
      };
      assertCurrent();
      return { binding: entry.binding, assertCurrent };
    },
    // These lookups remain internal. Callers must prove conversation and exact
    // running-parent authority before showing a handle or reading its resource.
    list(conversationId: ConversationId) {
      return Array.from(active.values()).filter(entry => entry.identity.conversationId === conversationId)
        .map(({identity, handle}) => ({identity, handle}));
    },
    select(conversationId: ConversationId, handle: string) {
      for (const entry of active.values()) {
        if (entry.identity.conversationId !== conversationId || entry.handle !== handle) continue;
        entry.check();
        return entry.identity;
      }
    },
    close() { active.clear(); },
  };
}
