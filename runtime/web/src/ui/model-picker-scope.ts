export interface EnabledModelSelection { revision: number; enabled: boolean; model_ids: string[] }
export const MODEL_PICKER_SCOPE_EVENT = 'piclaw:model-picker-scope-changed';

export function publishModelPickerScope(selection: EnabledModelSelection): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(MODEL_PICKER_SCOPE_EVENT, { detail: selection }));
}

export function latestModelPickerScope(current: EnabledModelSelection | null, incoming?: EnabledModelSelection | null): EnabledModelSelection | null {
  return incoming && (!current || incoming.revision > current.revision) ? incoming : current;
}

/** A presentation filter only. The supplied catalogue already honours any Pi scope. */
export function filterModelPickerEntries<T extends { key: string }>(entries: T[], scope: EnabledModelSelection | null): T[] {
  if (!scope?.enabled) return entries;
  const enabled = new Set(scope.model_ids);
  return entries.filter(entry => enabled.has(entry.key));
}
