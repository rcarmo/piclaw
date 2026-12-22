import { defineDoc, defineTool, type ConversationId, type TaskId } from '@earendil-works/pi-durable';
import { Type } from 'typebox';
import { parseSshFlag } from '../../src/extensions/ssh-core.js';
import type { HostConversationRuntime } from './host-runtime.js';

export type SshCall = { conversationId: ConversationId; taskId: TaskId; toolCallId: string };
export type HostSshProfile = { target: string; port: number; key: string; knownHosts: string };
const profileRef = Type.String({ minLength: 1, maxLength: 200 });
const parameters = Type.Object({
  action: Type.Union([Type.Literal('get'), Type.Literal('set'), Type.Literal('clear')]),
  chat_jid: Type.Optional(Type.String()),
  ssh_target: Type.Optional(Type.String({ minLength: 1, maxLength: 1024 })),
  ssh_port: Type.Optional(Type.Integer({ minimum: 1, maximum: 65535 })),
  private_key_keychain: Type.Optional(profileRef),
  known_hosts_keychain: Type.Optional(profileRef),
  strict_host_key_checking: Type.Optional(Type.Literal('yes')),
}, { additionalProperties: false });

// One ref-only profile per conversation. Forks start local. Never use a saved
// profile to redirect a different turn, and never adopt the legacy global transport.
export const HostSshDoc = defineDoc({ kind: 'app.host-ssh', version: 1, scope: 'conversation',
  history: 'latest', fork: 'initial', checkpointWhen: () => false,
  initial: (): { operation: string | null; profile: HostSshProfile | null } => ({ operation: null, profile: null }) });

export function checkedSshTarget(target: string) {
  const parsed = parseSshFlag(target);
  if (!/^(?:[\w][\w.-]*@)?(?:[\w][\w.-]*|\[[0-9a-fA-F:]+\])$/.test(parsed.remote) || /[\x00-\x1f\x7f]/.test(target))
    throw Error('Expected user@host or user@host:/remote/path');
  return parsed;
}

export function createHostSshTool(options: {
  runtime(): Pick<HostConversationRuntime, 'captureToolSource' | 'withSourceWriteGuard'>;
  assertOwner(): void;
  verify(profile: HostSshProfile, check: () => void, signal?: AbortSignal): Promise<void>;
}) {
  return defineTool({
    name: 'ssh', parameters, callers: ['model'], replay: 'unsafe', executionMode: 'sequential',
    description: 'Get, set or clear SSH redirection for the current turn. Set requires private-key and known_hosts Keychain entry names; host verification is mandatory. After setting, core file and shell tools run remotely until cleared or the turn ends. Use local_bash for an explicit local command.',
    async execute(args, api, context) {
      const checkOwner = () => { options.assertOwner(); context.abortSignal?.throwIfAborted(); };
      checkOwner();
      const runtime = options.runtime();
      const source = await runtime.captureToolSource(api.conversationId, api.taskId, api.callId);
      if (!source.native || source.delegateModel) throw Error('SSH control requires an accepted foreground turn');
      const check = () => { checkOwner(); source.native!.assertCurrent(); };
      check();
      if (args.chat_jid !== undefined && args.chat_jid !== source.operation.chatJid) throw Error('Cross-chat SSH control denied');
      const operation = source.operation.operationId;
      const text = (value: string) => ({ output: [{ type: 'text' as const, text: value }] });
      if (args.action === 'get') {
        const doc = await api.snapshot(HostSshDoc, api.conversationId, context);
        check();
        if (!doc?.profile) return text('No native SSH profile. Core tools run locally.');
        return text(`SSH profile: ${doc.profile.target} (port ${doc.profile.port}). Redirection is ${doc.operation === operation ? 'active for this turn' : 'inactive; use ssh set to reconnect'}.`);
      }
      let profile: HostSshProfile | null = null;
      if (args.action === 'set') {
        const target = args.ssh_target?.trim(), key = args.private_key_keychain?.trim(), knownHosts = args.known_hosts_keychain?.trim();
        if (!target || !key || !knownHosts) throw Error('SSH target, private-key reference and known_hosts reference are required');
        checkedSshTarget(target);
        profile = { target, key, knownHosts, port: args.ssh_port ?? 22 };
        await options.verify(profile, check, context.abortSignal);
        check();
      }
      await runtime.withSourceWriteGuard(check, () => api.commit(async tx => {
        check();
        const doc = await tx.doc(HostSshDoc, api.conversationId);
        check();
        doc.profile = profile;
        doc.operation = profile ? operation : null;
        check();
      }, context));
      check();
      return profile ? text(`SSH active for this turn: ${profile.target} (port ${profile.port}).`) : text('SSH cleared. Core tools run locally.');
    },
  });
}
