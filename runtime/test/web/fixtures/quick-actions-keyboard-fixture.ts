import { html, render } from '../../../web/src/vendor/preact-htm.js';
import { TimelineQuickActions } from '../../../web/src/components/timeline-quick-actions.js';
// Installed before the component's capture listener, as an embedded control can be.
window.addEventListener('keydown', event => { if ((window as any).consumeKey) event.preventDefault(); }, true);
const agents = Array.from({ length: 14 }, (_, index) => ({
  chat_jid: `web:session-${index + 1}`,
  agent_name: `session-${index + 1}`,
  session_name: 'Fixture session',
}));
render(html`<${TimelineQuickActions}
  currentChatJid="web:fixture"
  activeChatAgents=${agents}
  onSwitchChat=${(chatJid: string) => { (window as any).selectedQuickAction = chatJid; }}
/>`, document.getElementById('root'));
(window as any).keyboardFixtureReady = true;
