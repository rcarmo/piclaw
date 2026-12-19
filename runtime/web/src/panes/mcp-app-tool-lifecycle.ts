type JsonObject = Record<string, unknown>;
export type McpAppToolOutcome = { kind: 'result'; result: JsonObject } | { kind: 'cancelled' };

/** Deliver the host-owned input and terminal outcome for one attachment only.
 * This is a presentation port, not authority to start or cancel a tool. */
export function createMcpAppToolLifecycle(args: JsonObject, notify: (method: string, params: JsonObject) => void, initial?: McpAppToolOutcome) {
  let phase: 'uninitialized' | 'displayed' | 'closed' = 'uninitialized';
  let outcome = initial;
  const deliverOutcome = () => {
    if (phase !== 'displayed' || !outcome) return;
    if (outcome.kind === 'result') notify('ui/notifications/tool-result', outcome.result);
    else notify('ui/notifications/tool-cancelled', { reason: 'Tool execution cancelled' });
  };
  return {
    initialized() {
      if (phase !== 'uninitialized') return;
      phase = 'displayed';
      notify('ui/notifications/tool-input', { arguments: args });
      deliverOutcome();
    },
    settle(next: McpAppToolOutcome) {
      if (phase === 'closed' || outcome) return;
      outcome = next;
      deliverOutcome();
    },
    close() { phase = 'closed'; outcome = undefined; },
  };
}
