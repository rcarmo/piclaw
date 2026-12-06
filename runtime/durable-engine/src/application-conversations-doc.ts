import { defineDoc } from '@earendil-works/pi-durable';

export type ApplicationMapping = { version: number; domain: string;
  bindings: { chatJid: string; branchId: string; conversationId: number; sessionId: string }[] };

export const ApplicationConversations = defineDoc({ kind: 'app.application-conversations', version: 1,
  scope: 'conversation', history: 'latest', fork: 'initial', checkpointWhen: () => false,
  initial: (): ApplicationMapping => ({ version: 1, domain: '', bindings: [] }) });
