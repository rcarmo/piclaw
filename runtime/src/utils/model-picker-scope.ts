import { extensionKvGet } from '../db/extension-kv.js';

export interface ModelPickerPreferences { revision: number; enabled: boolean; model_ids: string[] }

/** Instance selection preference; never grants provider access or changes an existing model. */
export function readModelPickerPreferences(): ModelPickerPreferences {
  const defaults = { revision: 0, enabled: false, model_ids: [] };
  try { return extensionKvGet<ModelPickerPreferences>('piclaw-ui', 'model-picker', 'global') ?? defaults; }
  catch (error) {
    if (error instanceof Error && error.message === 'Database not initialized') return defaults;
    throw error;
  }
}

/** Intersect an already authenticated/Pi-scoped catalogue with the exact enabled IDs. */
export function filterModelPickerModels<T extends { provider: string; id: string }>(
  models: readonly T[], preferences = readModelPickerPreferences(),
): readonly T[] {
  if (!preferences.enabled) return models;
  const enabled = new Set(preferences.model_ids);
  return models.filter(model => enabled.has(`${model.provider}/${model.id}`));
}
