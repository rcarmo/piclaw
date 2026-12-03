import { html, render, useState } from "../../../web/src/vendor/preact-htm.js";
import { ComposeBox } from "../../../web/src/components/compose-box.js";

const params = new URLSearchParams(location.search);
const OMIT = params.get("agents") === "omitted";
const SEND_FAILURE = params.get("send");
const MISSING_MODEL = SEND_FAILURE?.startsWith("missing-model") === true;
const GENERIC_SEND_ERROR = SEND_FAILURE === "generic-error";
const STALE_MISSING_MODEL = SEND_FAILURE === "missing-model-stale";
const initialAgents = [
  { chat_jid: "web:default", agent_name: "fixture" },
  { chat_jid: "web:research", agent_name: "research" },
];
const modelPayload = { current: null, model_options: [{ label: "fixture/model", provider: "fixture", id: "model", name: "Fixture model" }] };
const missingModelError = () => Object.assign(new Error("Select a model before sending a message."), { status: 409, payload: { error: "Select a model before sending a message.", code: "model_selection_required", accepted: false } });
const genericSendError = () => Object.assign(new Error("Message admission could not be confirmed."), { status: 503, payload: { error: "Message admission could not be confirmed." } });
let rejectMissingModel: ((error: Error) => void) | null = null;
Object.assign(window, { rejectFixtureMissingModel: () => { rejectMissingModel?.(missingModelError()); rejectMissingModel = null; }, hasPendingFixtureSend: () => rejectMissingModel !== null });
const services = MISSING_MODEL || GENERIC_SEND_ERROR ? {
  fetchCommands: async () => ({ commands: [] }),
  getAgentModels: async () => modelPayload,
  sendAgentMessage: async () => {
    if (GENERIC_SEND_ERROR) throw genericSendError();
    if (STALE_MISSING_MODEL) return new Promise((_resolve, reject) => { rejectMissingModel = reject; });
    throw missingModelError();
  },
} : { fetchCommands: async () => ({ commands: [] }) };
const capabilities = { speech: false, media: false, location: false, notifications: false, modelPicker: MISSING_MODEL || GENERIC_SEND_ERROR, commands: false };
function Fixture() {
  const [agents, setAgents] = useState(initialAgents);
  const [mounted, setMounted] = useState(true);
  const [chat, setChat] = useState("web:default");
  return html`<div>
    <button id="change-agents" onClick=${() => setAgents([{ chat_jid: "web:review", agent_name: "review" }, { chat_jid: "web:archived", agent_name: "retired", archived_at: "2026-01-01" }])}>Change agents</button>
    <button id="toggle-compose" onClick=${() => setMounted(value => !value)}>Toggle compose</button>
    <button id="change-chat" onClick=${() => setChat("web:other")}>Change chat</button>
    ${mounted && html`<${ComposeBox} onPost=${() => {}} currentChatJid=${chat} services=${services} capabilities=${capabilities} agentModelsPayload=${MISSING_MODEL || GENERIC_SEND_ERROR ? modelPayload : null} ...${OMIT ? {} : { activeChatAgents: agents }} />`}
  </div>`;
}
function ThinkingFixture() {
  const options = [
    { provider: 'fixture', id: 'plain-a', name: 'Plain A', reasoning: false, thinking_levels: ['off'] },
    { provider: 'fixture', id: 'plain-b', name: 'Plain B', reasoning: false, thinking_levels: ['off'] },
    { provider: 'fixture', id: 'reasoner', name: 'Reasoner', reasoning: true, thinking_levels: ['off', 'high'] },
  ];
  const [model, setModel] = useState('fixture/plain-a');
  const [thinking, setThinking] = useState('off');
  const descriptor = (model: string, thinking: string) => ({
    current: model, model_options: options, supports_thinking: model === 'fixture/reasoner', thinking_level: thinking,
  });
  const [provider] = useState(() => {
    let configured = 'fixture/plain-a', level = 'off';
    let pending: (() => void) | undefined;
    Object.assign(window, { thinkingSwitchPending: () => Boolean(pending), releaseThinkingSwitch: () => pending?.(), confirmedThinking: () => level });
    return {
      fetchCommands: async () => ({ commands: [] }),
      getAgentModels: async () => descriptor(configured, level),
      async sendAgentMessage(_agent: string, content: string) {
        if (content.startsWith('/model ')) {
          configured = content.slice(7);
          level = 'off';
          if (configured === 'fixture/plain-b') await new Promise<void>(resolve => { pending = () => { pending = undefined; resolve(); }; });
        } else if (content.startsWith('/thinking ')) {
          level = content.slice(10);
        }
        return { command: { status: 'success' } };
      },
    };
  });
  return html`<${ComposeBox}
    activeChatAgents=${initialAgents} currentChatJid="web:default" onSwitchChat=${() => {}}
    activeModel=${model} thinkingLevel=${thinking} supportsThinking=${model === 'fixture/reasoner'}
    agentModelsPayload=${descriptor(model, thinking)} services=${provider}
    capabilities=${{ speech: false, media: false, location: false, notifications: false, commands: false }}
    onModelStateChange=${(payload: { current: string; thinking_level: string }) => { setModel(payload.current); setThinking(payload.thinking_level); }}
  />`;
}
render(params.has('thinking') ? html`<${ThinkingFixture} />` : html`<${Fixture} />`, document.getElementById("app")!);
