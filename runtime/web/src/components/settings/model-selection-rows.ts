import type { html as Html } from '../../vendor/preact-htm.js';

export interface SettingsModelRow {
  id: string;
  name?: string | null;
  provider?: string;
  contextWindow?: number | null;
  reasoning?: boolean | null;
  supportsImages?: boolean | null;
  note?: string;
}

export function settingsModelProvider(model: SettingsModelRow): string {
  return model.provider || model.id.split('/', 1)[0] || 'Unknown provider';
}

export function matchesSettingsModel(model: SettingsModelRow, query: string, provider: string): boolean {
  const source = settingsModelProvider(model);
  return (!provider || provider === source) && query.trim().toLowerCase().split(/\s+/).every(term =>
    `${source} ${model.id} ${model.name ?? ''}`.toLowerCase().includes(term));
}

export function renderSettingsModelRow(html: typeof Html, model: SettingsModelRow, options: {
  label: string;
  glyph: string;
  disabled?: boolean;
  action?: (event: Event) => void;
}) {
  const context = model.contextWindow;
  const windowLabel = context && Number.isFinite(context) && context > 0
    ? `${new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 }).format(context)} context` : '';
  const details = [model.note, windowLabel, model.reasoning === true ? 'Reasoning' : '', model.supportsImages === true ? 'Image input' : ''].filter(Boolean).join(' · ');
  return html`<li key=${model.id} class="settings-model-selection__row">
    <div class="settings-model-selection__identity">
      ${model.name && model.name !== model.id ? html`<strong>${model.name}</strong>` : null}
      <code>${model.id}</code>
      ${details && html`<small>${details}</small>`}
    </div>
    ${options.action && html`<button type="button" class="settings-model-selection__icon" aria-disabled=${Boolean(options.disabled)}
      aria-label=${options.label} title=${options.label} onClick=${(event: Event) => { if (!options.disabled) options.action?.(event); }}>${options.glyph}</button>`}
  </li>`;
}
