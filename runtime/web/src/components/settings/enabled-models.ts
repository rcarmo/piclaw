import { html, useEffect, useRef, useState } from '../../vendor/preact-htm.js';
import type { ModelCatalogueEntry } from '../../ui/model-catalogue.js';
import { matchesSettingsModel, renderSettingsModelRow, settingsModelProvider, type SettingsModelRow } from './model-selection-rows.js';

import type { EnabledModelSelection } from '../../ui/model-picker-scope.js';
export function EnabledModelsSettings({ entries, current, selection, onSave, onReload, legacyScope }: {
  entries: ModelCatalogueEntry[];
  current: string | null;
  selection: EnabledModelSelection;
  onSave(value: EnabledModelSelection): Promise<EnabledModelSelection>;
  onReload(): Promise<unknown>;
  legacyScope: boolean;
}) {
  const [base, setBase] = useState(selection);
  const [ids, setIds] = useState(selection.model_ids);
  const [enabled, setEnabled] = useState(selection.enabled);
  const [query, setQuery] = useState('');
  const [provider, setProvider] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const search = useRef<HTMLInputElement | null>(null);
  const scope = useRef<HTMLInputElement | null>(null);
  const selected = new Set(ids);
  const additions = ids.filter(id => !base.model_ids.includes(id)).length;
  const removals = base.model_ids.filter(id => !selected.has(id)).length;
  const dirty = additions > 0 || removals > 0 || enabled !== base.enabled;
  const reset = (value: EnabledModelSelection) => { setBase(value); setIds(value.model_ids); setEnabled(value.enabled); };
  useEffect(() => {
    if (!dirty && !busy && selection.revision > base.revision) reset(selection);
  }, [selection, dirty, busy, base.revision]);

  const models: SettingsModelRow[] = entries.map(entry => ({ id: entry.key, name: entry.displayName, provider: entry.provider,
    contextWindow: entry.contextWindow, reasoning: entry.reasoning, supportsImages: entry.supportsImages,
    note: entry.current ? 'Current session' : '' }));
  const byId = new Map(models.map(model => [model.id, model]));
  const providers = [...new Set(models.map(settingsModelProvider))].sort();
  const matches = models.filter(model => matchesSettingsModel(model, query, provider));
  const ready = ids.filter(id => byId.has(id)).length;
  const unavailable = ids.length - ready;
  const blocked = enabled && ready === 0;
  const stale = selection.revision > base.revision;
  const notice = blocked ? 'Enable at least one available model or turn off the picker filter.' :
    enabled && current && !selected.has(current) ? 'The current session keeps its model. It will not be a choice in the filtered picker.' : '';

  const apply = async () => {
    if (!dirty || busy || blocked || stale) return;
    setBusy(true); setError(''); setStatus('');
    try {
      reset(await onSave({ revision: base.revision, enabled, model_ids: ids }));
      setStatus('Enabled models saved.');
      scope.current?.focus();
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not save enabled models.');
    } finally { setBusy(false); }
  };
  const discard = () => { reset(selection.revision >= base.revision ? selection : base); setError(''); setStatus('Changes discarded.'); scope.current?.focus(); };
  return html`<section class="settings-model-selection" aria-labelledby="enabled-models-title" aria-busy=${busy}>
    <h3 id="enabled-models-title">Enabled models</h3>
    <p class="settings-hint">Choose which models appear in Classic’s model picker in every session on this instance. Model tools, /model and model cycling use the same enabled list. This does not switch any session’s model, change provider connections, or change Delegate approvals.</p>
    <label class="settings-model-selection__scope"><input ref=${scope} type="checkbox" checked=${enabled} disabled=${busy}
      onChange=${(event: Event) => setEnabled((event.currentTarget as HTMLInputElement).checked)} /> Show only enabled models in the picker</label>
    <p class="settings-hint">Turn this off to show all available models without losing your selection.${legacyScope ? ' Your Pi enabledModels patterns still determine which models are available.' : ''}</p>
    <div class="settings-model-selection__columns">
      <section>
        <h4 id="enabled-available-title">Available models <small>${matches.length} shown</small></h4>
        <div class="settings-model-selection__controls">
          <label>Search models<input ref=${search} type="search" value=${query} placeholder="Name or model ID" aria-controls="enabled-available"
            onInput=${(event: Event) => setQuery((event.currentTarget as HTMLInputElement).value)} /></label>
          <label>Provider<select aria-label="Provider" value=${provider} aria-controls="enabled-available" onChange=${(event: Event) => setProvider((event.currentTarget as HTMLSelectElement).value)}>
            <option value="">All providers</option>${providers.map(item => html`<option value=${item}>${item}</option>`)}</select></label>
        </div>
        <div id="enabled-available" class="settings-model-selection__scroll" role="region" aria-labelledby="enabled-available-title" tabIndex=${0}>
          ${matches.length ? html`<ul>${providers.map(item => {
            const group = matches.filter(model => settingsModelProvider(model) === item);
            return group.length ? html`<li class="settings-model-selection__group" aria-hidden="true">${item}</li>${group.map(model => {
              const added = selected.has(model.id);
              return renderSettingsModelRow(html, model, { label: added ? `${model.id} is enabled` : `Add ${model.id}`, glyph: added ? '✓' : '+', disabled: busy || added,
                action: () => { setIds(previous => previous.includes(model.id) ? previous : [...previous, model.id]); setStatus(`Added ${model.id}.`); } });
            })}` : null;
          })}</ul>` : html`<p class="settings-model-selection__empty">${models.length ? 'No models match your search.' : 'No models are currently available.'}</p>`}
        </div>
      </section>
      <section>
        <h4 id="enabled-selection-title">Enabled models <small>${ids.length} selected</small></h4>
        <p class="settings-model-selection__summary settings-hint">${ready} ready${unavailable ? ` · ${unavailable} unavailable (kept in selection)` : ''}</p>
        <div class="settings-model-selection__scroll" role="region" aria-labelledby="enabled-selection-title" tabIndex=${0}>
          ${ids.length ? html`<ul>${[...ids].sort().map(id => renderSettingsModelRow(html, byId.get(id) ?? { id, note: 'Not currently available' }, {
            label: `Remove ${id}`, glyph: '−', disabled: busy,
            action: (event) => { if (document.activeElement === event.currentTarget) search.current?.focus({ preventScroll: true }); setIds(previous => previous.filter(key => key !== id)); setStatus(`Removed ${id}.`); },
          }))}</ul>` : html`<p class="settings-model-selection__empty">No models selected. Use + to add one.</p>`}
        </div>
      </section>
    </div>
    ${notice && html`<p class="settings-model-selection__notice">${notice}</p>`}
    ${stale && html`<p class="settings-model-selection__notice">Settings changed in another window. Discard these edits to use the latest selection.</p>`}
    <div class="settings-model-selection__actions">
      <p class="settings-hint">${dirty ? `Unsaved · ${additions} added, ${removals} removed${enabled !== base.enabled ? ' · picker filter changed' : ''}` : enabled ? `Picker shows ${ready} enabled ${ready === 1 ? 'model' : 'models'}.` : `Picker shows all ${models.length} available models.`}</p>
      <button type="button" disabled=${!dirty || busy} onClick=${discard}>Discard changes</button>
      <button type="button" class="settings-btn primary" disabled=${!dirty || busy || blocked || stale} onClick=${apply}>${busy ? 'Saving…' : 'Apply'}</button>
    </div>
    ${error && html`<p class="settings-model-selection__notice" role="alert">${error} <button type="button" onClick=${onReload}>Reload selection</button></p>`}
    <p class="settings-hint" role="status">${status}</p>
  </section>`;
}
