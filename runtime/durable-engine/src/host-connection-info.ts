import { defineTool } from '@earendil-works/pi-durable';
import { Type } from 'typebox';
import { readAcceptedClassicConnection } from '../../src/channels/web/auth/connection-info.js';
import { mcpAppOriginsForClassic } from '../../src/channels/web/http/security.js';
import type { HostConversationRuntime } from './host-runtime.js';

export function createHostConnectionInfoTool(options: {
  assertOwner(): void;
  runtime(): Pick<HostConversationRuntime, 'captureToolSource' | 'assertCapturedSourceCurrent'>;
}) {
  const text = (value: object) => ({ output: [{ type: 'text' as const, text: JSON.stringify(value) }] });
  const unavailable = () => text({ available: false, reason: 'No verified Classic connection for this turn.' });
  return defineTool({
    name: 'connection_info', description: 'Read the verified browser-facing Classic origin for this exact turn, and whether a sandbox is configured for it. No network or configuration changes.',
    parameters: Type.Object({}, { additionalProperties: false }), callers: ['model'], replay: 'safe',
    async execute(_args, api, context) {
      const check = () => { options.assertOwner(); context.abortSignal?.throwIfAborted(); };
      check();
      const runtime = options.runtime();
      // Detached/scheduled tasks can have no live Classic input. Do not look up
      // another turn by chat, and do not expose source-authority errors.
      const captured = await runtime.captureToolSource(api.conversationId, api.taskId, api.callId).catch(() => undefined);
      check();
      if (!captured?.native || captured.delegateModel || captured.inputs.length !== 1) return unavailable();
      const input = captured.inputs[0]!;
      if (input.conversationId !== api.conversationId) return unavailable();
      runtime.assertCapturedSourceCurrent(captured.inputs);
      const connection = readAcceptedClassicConnection(input.chatJid, input.sourceId);
      if (!connection) return unavailable();
      return text({ available: true, channel: 'classic', ...connection, sandbox_configured: !!mcpAppOriginsForClassic(connection.origin) });
    },
  });
}
