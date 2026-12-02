import type { SettingsPaneDefinition } from './pane-registry.js';

type GoalUiRuntime = Pick<typeof import('../../vendor/preact-htm.js'), 'html' | 'useState' | 'useEffect' | 'useCallback' | 'useRef'> & {
  registerSettingsPane(pane: SettingsPaneDefinition): void;
  notifySettingsPanesChanged(): void;
};

type GoalResponse = {
  goal?: {
    objective?: string;
    status?: string;
    tokenBudget?: number | null;
    tokensUsed?: number;
    timeUsedSeconds?: number;
  } | null;
  remainingTokens?: number;
  continuationQueued?: boolean;
};

const API = '/agent/addons/api/goal/goal';
const DEFAULT_CHAT_JID = 'web:default';
const settingsStyles = `
.goal-settings { padding:.5rem 0;min-width:0; }
.goal-settings .settings-addon-section { margin-bottom:20px;min-width:0; }
.goal-settings .settings-addon-heading { margin:0 0 10px;font-size:1.1em;font-weight:600;color:var(--text-primary); }
.goal-settings .settings-addon-field { display:flex;flex-direction:column;align-items:flex-start;gap:6px;min-width:0;max-width:100%;margin-bottom:12px; }
.goal-settings .settings-addon-label { color:var(--text-secondary);font-size:.88em;font-weight:500; }
.goal-settings .settings-addon-control { box-sizing:border-box;min-width:0;max-width:100%;width:280px;padding:6px 10px;border:1px solid var(--border-color);border-radius:6px;background:var(--bg-primary);color:var(--text-primary);font:inherit;font-size:.88em; }
.goal-settings textarea.settings-addon-control { resize:vertical; }
.goal-settings .settings-addon-help { color:var(--text-secondary);font-size:max(12px,.84em);overflow-wrap:anywhere;margin:0 0 12px; }
.goal-settings .settings-addon-callout { margin:0 0 12px;padding:8px 12px;border:1px solid var(--border-color);border-left:3px solid var(--border-color);border-radius:6px;color:var(--text-primary); }
.goal-settings .settings-addon-actions { display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0;margin:0 0 12px; }
.goal-settings .settings-addon-status { color:var(--text-secondary);overflow-wrap:anywhere; }
.goal-settings .settings-addon-error { color:var(--danger-color);overflow-wrap:anywhere; }
.goal-settings .settings-addon-mono { font-family:var(--font-mono,ui-monospace,monospace); }
.goal-settings .settings-addon-control:focus-visible { outline:2px solid var(--accent-color);outline-offset:2px; }
.goal-settings :is(button,input,textarea):disabled { opacity:.5; }
@media(max-width:640px){ .goal-settings .settings-addon-field { align-items:stretch; } .goal-settings .settings-addon-control { width:100%; } }
`;

function normalizeChatJid(value: unknown): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed || DEFAULT_CHAT_JID;
}

function nonemptyChatJid(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function currentChatJid(): string {
  const web = (globalThis as any).__piclaw_web;
  const fromApi = nonemptyChatJid(web?.getCurrentChatJid?.());
  if (fromApi) return fromApi;
  const fromGlobal = nonemptyChatJid((globalThis as any).__piclawCurrentChatJid);
  if (fromGlobal) return fromGlobal;
  try {
    return normalizeChatJid(new URL(globalThis.location?.href || 'https://example.test/').searchParams.get('chat_jid'));
  } catch {
    return DEFAULT_CHAT_JID;
  }
}

function withChat(url: string, chatJid: string): string {
  return `${url}?chat_jid=${encodeURIComponent(normalizeChatJid(chatJid))}`;
}

async function requestJson(chatJid: string, options: RequestInit = {}): Promise<GoalResponse> {
  const response = await fetch(withChat(API, chatJid), options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok === false) throw new Error(payload?.error || `${response.status} ${response.statusText}`);
  return payload;
}

function positiveOrEmpty(value: string): number | null {
  const numeric = Number(value);
  return Number.isFinite(numeric) && numeric > 0 ? Math.trunc(numeric) : null;
}

function formatTokenCount(value: unknown): string {
  const numeric = Math.max(0, Math.trunc(Number(value) || 0));
  if (numeric < 1000) return String(numeric);
  const units = ['k', 'm', 'b', 't'];
  for (let index = 0; index < units.length; index += 1) {
    const scaled = numeric / (1000 ** (index + 1));
    if (scaled < 1000 || index === units.length - 1) {
      const decimals = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
      return `${scaled.toFixed(decimals).replace(/\.0+$|(?<=\.\d)0+$/g, '')}${units[index]}`;
    }
  }
  return String(numeric);
}

function statusLabel(status: unknown): string {
  return ({ active: 'active', paused: 'paused', blocked: 'blocked', usage_limited: 'usage limited', budget_limited: 'budget limited', complete: 'complete', stopped: 'stopped' } as Record<string, string>)[String(status)] || 'none';
}

export function registerGoalSettings(runtime: GoalUiRuntime) {
  const { html, useState, useEffect, useCallback, useRef, registerSettingsPane, notifySettingsPanesChanged } = runtime;

  function GoalSettingsPane() {
    const [chatJid, setChatJid] = useState(currentChatJid);
    const [response, setResponse] = useState<GoalResponse | null>(null);
    const [draftObjective, setDraftObjective] = useState('');
    const [draftBudget, setDraftBudget] = useState('');
    const [message, setMessage] = useState('');
    const [saving, setSaving] = useState(false);
    const chatRef = useRef(chatJid);
    const generationRef = useRef(0);
    const requestRef = useRef(0);
    const savingRef = useRef(false);
    const refreshPendingRef = useRef(false);
    const objectiveDirtyRef = useRef(false);
    const budgetDirtyRef = useRef(false);

    const isCurrent = (requestedChat: string, generation: number) =>
      chatRef.current === requestedChat && generationRef.current === generation;

    const applyResponse = (result: GoalResponse, saved?: { objective?: boolean; budget?: boolean }) => {
      setResponse(result);
      if (saved?.objective || !objectiveDirtyRef.current) {
        setDraftObjective(result.goal?.objective || '');
        if (saved?.objective) objectiveDirtyRef.current = false;
      }
      if (saved?.budget || !budgetDirtyRef.current) {
        setDraftBudget(result.goal?.tokenBudget == null ? '' : String(result.goal.tokenBudget));
        if (saved?.budget) budgetDirtyRef.current = false;
      }
    };

    const load = useCallback(async (requestedChat = chatRef.current) => {
      const chat = normalizeChatJid(requestedChat);
      const generation = generationRef.current;
      const request = ++requestRef.current;
      setMessage('');
      try {
        const result = await requestJson(chat);
        if (!isCurrent(chat, generation) || request !== requestRef.current) return;
        applyResponse(result);
      } catch (error) {
        if (isCurrent(chat, generation) && request === requestRef.current) setMessage(error instanceof Error ? error.message : String(error));
      }
    }, []);

    useEffect(() => {
      const update = () => {
        const next = currentChatJid();
        if (next === chatRef.current) return;
        generationRef.current += 1;
        requestRef.current += 1;
        savingRef.current = false;
        refreshPendingRef.current = false;
        objectiveDirtyRef.current = false;
        budgetDirtyRef.current = false;
        chatRef.current = next;
        setChatJid(next);
        setResponse(null);
        setDraftObjective('');
        setDraftBudget('');
        setSaving(false);
        setMessage('');
      };
      globalThis.addEventListener?.('piclaw:current-chat-changed', update);
      globalThis.addEventListener?.('popstate', update);
      return () => {
        globalThis.removeEventListener?.('piclaw:current-chat-changed', update);
        globalThis.removeEventListener?.('popstate', update);
      };
    }, []);

    useEffect(() => { void load(chatJid); }, [chatJid, load]);

    useEffect(() => {
      const handler = (event: Event) => {
        const detail = (event as CustomEvent)?.detail;
        const payload = detail?.payload || detail || {};
        if (payload?.key !== 'goal.thread-goal-updated' || normalizeChatJid(payload.chat_jid) !== chatRef.current) return;
        if (savingRef.current) { refreshPendingRef.current = true; return; }
        void load(chatRef.current);
      };
      globalThis.addEventListener?.('piclaw-extension-ui:status', handler);
      return () => globalThis.removeEventListener?.('piclaw-extension-ui:status', handler);
    }, [load]);

    const save = useCallback(async (patch: Record<string, unknown>, label = 'Saved goal.') => {
      const chat = chatRef.current;
      const generation = generationRef.current;
      const request = ++requestRef.current;
      savingRef.current = true;
      setSaving(true); setMessage('');
      try {
        const result = await requestJson(chat, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...patch, chat_jid: chat }),
        });
        if (!isCurrent(chat, generation) || request !== requestRef.current) return;
        applyResponse(result, { objective: 'objective' in patch, budget: 'token_budget' in patch });
        setMessage(`${label}${result.continuationQueued ? ' Server-side continuation queued.' : ''}`);
      } catch (error) {
        if (isCurrent(chat, generation) && request === requestRef.current) setMessage(error instanceof Error ? error.message : String(error));
      } finally {
        if (isCurrent(chat, generation) && request === requestRef.current) {
          savingRef.current = false;
          setSaving(false);
          if (refreshPendingRef.current) { refreshPendingRef.current = false; void load(chat); }
        }
      }
    }, [load]);

    const clear = useCallback(async () => {
      const chat = chatRef.current;
      const generation = generationRef.current;
      const request = ++requestRef.current;
      savingRef.current = true;
      setSaving(true); setMessage('');
      try {
        const result = await requestJson(chat, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ objective: '', chat_jid: chat }),
        });
        if (!isCurrent(chat, generation) || request !== requestRef.current) return;
        applyResponse(result, { objective: true, budget: true });
        setMessage('Cleared goal state.');
      } catch (error) {
        if (isCurrent(chat, generation) && request === requestRef.current) setMessage(error instanceof Error ? error.message : String(error));
      } finally {
        if (isCurrent(chat, generation) && request === requestRef.current) {
          savingRef.current = false;
          setSaving(false);
          if (refreshPendingRef.current) { refreshPendingRef.current = false; void load(chat); }
        }
      }
    }, [load]);

    const goal = response?.goal || null;
    const remaining = response?.remainingTokens;
    return html`
      <div data-settings-addon="goal" class="goal-settings">
        <style>${settingsStyles}</style>
        <section class="settings-addon-section">
          <h4 class="settings-addon-heading">Codex-style thread goal</h4>
          <p class="settings-addon-help">Chat: <code class="settings-addon-mono">${chatJid}</code></p>
          <div class="settings-addon-callout" role="status">
            <div><strong>Status:</strong> ${statusLabel(goal?.status)}</div>
            <div><strong>Tokens:</strong> ${formatTokenCount(goal?.tokensUsed || 0)}${goal?.tokenBudget == null ? ' / no budget' : ` / ${formatTokenCount(goal.tokenBudget)} (${formatTokenCount(remaining || 0)} remaining)`}</div>
            <div><strong>Time:</strong> ${goal?.timeUsedSeconds || 0}s</div>
          </div>
          <label class="settings-addon-field">
            <span class="settings-addon-label">Objective</span>
            <textarea class="settings-addon-control" rows="4" value=${draftObjective}
              placeholder="Describe the full goal objective. This replaces the current thread goal."
              onInput=${(event: Event) => { objectiveDirtyRef.current = true; setDraftObjective((event.currentTarget as HTMLTextAreaElement).value); }} disabled=${saving}></textarea>
          </label>
          <p class="settings-addon-help">Use /goal &lt;objective&gt; to start from chat, or save here to replace the thread goal and queue a server-side continuation.</p>
          <label class="settings-addon-field">
            <span class="settings-addon-label">Token budget</span>
            <input class="settings-addon-control" type="number" min="1" step="1000" value=${draftBudget} placeholder="unbounded"
              onInput=${(event: Event) => { budgetDirtyRef.current = true; setDraftBudget((event.currentTarget as HTMLInputElement).value); }} disabled=${saving} />
          </label>
          <p class="settings-addon-help">Empty means no token budget. Budget exhaustion marks the goal budget_limited and emits a wrap-up prompt.</p>
          <div class="settings-addon-actions">
            <button type="button" data-settings-button="primary" onClick=${() => save({ objective: draftObjective, token_budget: positiveOrEmpty(draftBudget) }, 'Saved/replaced goal.')} disabled=${saving || !draftObjective.trim()}>Save / Replace + Run</button>
            <button type="button" onClick=${() => save({ status: 'active', token_budget: positiveOrEmpty(draftBudget) }, 'Goal resumed.')} disabled=${saving || !goal}>Resume + Run</button>
            <button type="button" onClick=${() => save({ status: 'paused', token_budget: positiveOrEmpty(draftBudget) }, 'Goal paused.')} disabled=${saving || !goal}>Pause</button>
            <button type="button" onClick=${() => save({ status: 'blocked', token_budget: positiveOrEmpty(draftBudget) }, 'Goal marked blocked.')} disabled=${saving || !goal}>Blocked</button>
            <button type="button" onClick=${() => save({ status: 'complete', token_budget: positiveOrEmpty(draftBudget) }, 'Goal marked complete.')} disabled=${saving || !goal}>Complete</button>
            <button type="button" data-settings-button="danger" onClick=${clear} disabled=${saving || !goal}>Clear</button>
            <button type="button" onClick=${() => load()} disabled=${saving}>Refresh</button>
          </div>
          <h4 class="settings-addon-heading">Model tools</h4>
          <p class="settings-addon-help">Core exposes Codex-style <code>get_goal</code>, <code>create_goal</code>, <code>goal_complete</code>, <code>goal_stop</code>, and <code>update_goal</code>. Prefer <code>goal_complete</code> for verified completion when available, but <code>update_goal(status=&quot;complete&quot;)</code> remains the Codex-compatible completion path. These tools update goal state without early-terminating the Piclaw turn, so agents can still send a final user-visible answer. Use <code>goal_stop</code> to stop the loop without marking complete.</p>
          ${message && html`<p class=${/failed|error/i.test(message) ? 'settings-addon-error' : 'settings-addon-status'} role=${/failed|error/i.test(message) ? 'alert' : 'status'}>${message}</p>`}
        </section>
      </div>`;
  }

  registerSettingsPane({ id: 'goal', label: 'Goal', icon: html`<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg>`, component: GoalSettingsPane, order: 34 });
  notifySettingsPanesChanged();
}
