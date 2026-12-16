import type { SettingsPaneDefinition } from './pane-registry.js';
import { matchesSettingsModel, renderSettingsModelRow, settingsModelProvider, type SettingsModelRow } from './model-selection-rows.js';
type DelegateUiRuntime = Pick<typeof import('../../vendor/preact-htm.js'), 'html' | 'useState' | 'useEffect' | 'useCallback'> & {
  registerSettingsPane(pane: SettingsPaneDefinition): void; notifySettingsPanesChanged(): void;
};

// A separate Core asset reuses the host's Preact/hooks and existing pane registry.
// The app's initial bundle retains its unchanged size bound.
export function registerDelegateSettings(runtime: DelegateUiRuntime) {
const { html, useState, useEffect, useCallback, registerSettingsPane, notifySettingsPanesChanged } = runtime;
const API = '/agent/addons/api/delegate';
type Models = {
  config: { approved_models: string[] };
  models: (SettingsModelRow & { reason?: string })[];
  available: { id: string; tier: number }[];
  candidates: { id: string; tier: number }[];
};

function compareSlugs(a: string, b: string): number {
  return a < b ? -1 : a === b ? 0 : 1;
}

async function apiJson(path: string, options: RequestInit = {}): Promise<Models> {
  const response = await fetch(`${API}/${path}`, options);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.ok === false) throw new Error(payload?.error || `HTTP ${response.status}`);
  return payload;
}

function DelegateSettings() {
  const [data, setData] = useState<Models | null>(null);
  const [query, setQuery] = useState('');
  const [provider, setProvider] = useState('');
  const [sort, setSort] = useState<'name' | 'rank'>('name');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);

  const load = useCallback(async (refresh = false, signal?: AbortSignal) => {
    setBusy(true); setMessage(''); setFailed(false);
    try {
      const payload = await apiJson('models', refresh ? {
        method: 'POST', headers: { 'Content-Type':'application/json' }, body: JSON.stringify({ refresh: true }), signal,
      } : { signal });
      if (signal?.aborted) return;
      setData(payload);
      if (refresh) setMessage('Model list refreshed.');
    } catch (error) {
      if (!signal?.aborted) { setFailed(true); setMessage(error instanceof Error ? error.message : 'Could not load Delegate models.'); }
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }, []);
  useEffect(() => {
    const request = new AbortController();
    void load(false, request.signal);
    return () => request.abort();
  }, [load]);

  async function change(id: string, add: boolean, button: HTMLButtonElement) {
    if (busy) return;
    setBusy(true); setMessage(''); setFailed(false);
    try {
      setData(await apiJson('config', {
        method:'POST', headers:{ 'Content-Type':'application/json' }, body:JSON.stringify({ [add ? 'add_model' : 'remove_model']:id }),
      }));
      if (!add && button.ownerDocument.activeElement === button) {
        button.closest('.delegate-settings')?.querySelector<HTMLInputElement>('#delegate-model-search')?.focus({ preventScroll: true });
      }
      setMessage(`${add ? 'Added' : 'Removed'} ${id}.`);
    } catch (error) {
      setFailed(true); setMessage(error instanceof Error ? error.message : 'Could not change the Delegate whitelist.');
    } finally { setBusy(false); }
  }

  if (!data) return html`<div class="delegate-settings settings-model-selection">
    <p role=${failed ? 'alert' : 'status'}>${message || 'Loading Delegate models…'}</p>
    ${failed && html`<button type="button" disabled=${busy} onClick=${() => load()}>Retry</button>`}
  </div>`;

  const approved = new Set<string>(data.config.approved_models);
  const available = new Map<string, number>(data.available.map(model => [model.id, model.tier]));
  const candidates = new Map<string, number>(data.candidates.map(model => [model.id, model.tier]));
  const models = new Map<string, Models['models'][number]>(data.models.map(model => [model.id, model]));
  const filtered = Boolean(query.trim() || provider);
  const providers = [...new Set(data.models.map(settingsModelProvider))].sort(compareSlugs);
  const matches = [...models.values()].filter(model => matchesSettingsModel(model, query, provider)).sort((a, b) => compareSlugs(a.id, b.id));
  const approvedIds = [...approved].sort((a, b) => {
    if (sort === 'rank') {
      const aRank = candidates.get(a) ?? Number.MAX_SAFE_INTEGER;
      const bRank = candidates.get(b) ?? Number.MAX_SAFE_INTEGER;
      if (aRank !== bRank) return aRank - bRank;
    }
    return compareSlugs(a, b);
  });
  const rankLabel = (rank: number | undefined) => rank === undefined ? 'Not currently available' : `Rank ${rank}`;
  const row = (id: string, detail: string, remove = false) => {
    const added = approved.has(id), blocked = busy || (!remove && (added || !available.has(id)));
    return renderSettingsModelRow(html, { id, ...models.get(id), note: detail }, {
      label: remove ? `Remove ${id} from whitelist` : added ? `${id} is on the whitelist` : `Add ${id} to whitelist`,
      glyph: remove ? '−' : added ? '✓' : '+', disabled: blocked,
      action: remove || available.has(id) ? event => void change(id, !remove, event.currentTarget as HTMLButtonElement) : undefined,
    });
  };

  return html`<div class="delegate-settings settings-model-selection" aria-busy=${busy}>
    <p class="settings-hint">Use + to approve a model for Delegate. Changes save immediately and do not change Classic’s model picker.</p>
    <button type="button" disabled=${busy} onClick=${() => load(true)}>Refresh models</button>
    <div class="settings-model-selection__columns">
      <section>
        <h4 id="delegate-available-label">Available models</h4>
        <div class="settings-model-selection__controls">
          <label>Search models<input id="delegate-model-search" type="search" aria-controls="delegate-available"
            placeholder="Name or model ID" value=${query} onInput=${(event: Event) => setQuery((event.currentTarget as HTMLInputElement).value)} /></label>
          <label>Provider<select aria-label="Provider" value=${provider} aria-controls="delegate-available" onChange=${(event: Event) => setProvider((event.currentTarget as HTMLSelectElement).value)}>
            <option value="">All providers</option>${providers.map(item => html`<option value=${item}>${item}</option>`)}</select></label>
        </div>
        <p class="settings-hint">${matches.length} shown</p>
        <div class="settings-model-selection__scroll" id="delegate-available" role="region" aria-labelledby="delegate-available-label" tabIndex=${0}>
          ${matches.length ? html`<ul>${matches.map(model => row(model.id, model.reason ?? rankLabel(available.get(model.id))))}</ul>` : html`<p class="settings-model-selection__empty">${filtered ? 'No models match your search.' : 'No models are currently available.'}</p>`}
        </div>
      </section>
      <section>
        <h4 id="delegate-whitelist-label">Delegate whitelist</h4>
        <div class="settings-model-selection__controls"><label>Sort whitelist<select aria-label="Sort whitelist" value=${sort}
          onChange=${(event: Event) => setSort((event.currentTarget as HTMLSelectElement).value === 'rank' ? 'rank' : 'name')}>
          <option value="name">Model ID (A–Z)</option><option value="rank">Rank (low to high)</option>
        </select></label></div>
        <p class="settings-hint">${approved.size} approved · ${candidates.size} ready. Only available models can run.</p>
        <div class="settings-model-selection__scroll" role="region" aria-labelledby="delegate-whitelist-label" tabIndex=${0}>
          ${approvedIds.length ? html`<ul>${approvedIds.map(id => row(id, rankLabel(candidates.get(id)), true))}</ul>` : html`<p class="settings-model-selection__empty">No models are approved.</p>`}
        </div>
      </section>
    </div>
    <p class=${failed ? 'settings-model-selection__notice' : 'settings-hint'} role=${failed ? 'alert' : 'status'}>${message}</p>
  </div>`;
}

registerSettingsPane({ id: 'delegate', label: 'Delegate', icon: html`<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 7h10v10H7z"/><path d="M4 4h4m8 0h4M4 20h4m8 0h4"/></svg>`, component: DelegateSettings, order: 30.25 });
notifySettingsPanesChanged();
}
