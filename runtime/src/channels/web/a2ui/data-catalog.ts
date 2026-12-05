import { absoluteA2uiPointer, readA2uiPath } from './data-path.js';

/** Opaque identifier; Classic never fetches a catalogue from this ID. */
export const CLASSIC_DATA_VIEW_CATALOG = 'urn:piclaw:a2ui:dataviews:1';
export const CLASSIC_DATA_VIEW_PROPERTIES = { Chart: ['data', 'label'], Table: ['data', 'label'] } as const;

export type A2uiTableCell = string | number | boolean | null;
type Column = { id: string; label: string; type: 'text' | 'number' | 'boolean' };
export interface A2uiTableData {
  columns: Column[];
  order: string[];
  rows: Record<string, Record<string, A2uiTableCell>>;
}
export interface A2uiChartData {
  kind: 'line' | 'area' | 'bar';
  labels: string[];
  series: { name: string; values: (number | null)[] }[];
  stacked?: boolean;
  legend?: boolean;
  xLabel?: string;
  yLabel?: string;
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
}
const only = (o: Record<string, unknown>, fields: string[]) => Object.keys(o).every(key => fields.includes(key));
const text = (value: unknown, max = 96): value is string => typeof value === 'string' && value.length <= max;
const id = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/.test(value)
  && value !== 'constructor' && value !== 'prototype';
const numeric = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 1e15;

export function isA2uiDataComponent(name: unknown): name is keyof typeof CLASSIC_DATA_VIEW_PROPERTIES {
  return name === 'Chart' || name === 'Table';
}

export function readA2uiChartData(value: unknown): A2uiChartData | undefined {
  if (!object(value) || !only(value, ['kind', 'labels', 'series', 'stacked', 'legend', 'xLabel', 'yLabel'])
      || !['line', 'area', 'bar'].includes(value.kind as string)
      || !Array.isArray(value.labels) || value.labels.length < 1 || value.labels.length > 96 || !value.labels.every(label => text(label))
      || !Array.isArray(value.series) || value.series.length < 1 || value.series.length > 6
      || (value.stacked !== undefined && (typeof value.stacked !== 'boolean' || (value.stacked && value.kind === 'line')))
      || (value.legend !== undefined && typeof value.legend !== 'boolean')
      || (value.xLabel !== undefined && !text(value.xLabel)) || (value.yLabel !== undefined && !text(value.yLabel))) return;
  const names = new Set<string>();
  for (const series of value.series) {
    if (!object(series) || !only(series, ['name', 'values']) || !text(series.name) || !series.name.trim() || names.has(series.name)
        || !Array.isArray(series.values) || series.values.length !== value.labels.length
        || !Array.from(series.values).every(point => point === null || numeric(point))) return;
    names.add(series.name);
  }
  return value as unknown as A2uiChartData;
}

export function readA2uiTableData(value: unknown): A2uiTableData | undefined {
  if (!object(value) || !only(value, ['columns', 'order', 'rows']) || !Array.isArray(value.columns) || value.columns.length < 1 || value.columns.length > 12
      || !Array.isArray(value.order) || value.order.length > 64 || !object(value.rows)) return;
  const columns = new Map<string, Column['type']>();
  for (const column of value.columns) {
    if (!object(column) || !only(column, ['id', 'label', 'type']) || !id(column.id) || columns.has(column.id)
        || !text(column.label) || !column.label.trim() || !['text', 'number', 'boolean'].includes(column.type as string)) return;
    columns.set(column.id, column.type as Column['type']);
  }
  if (Object.keys(value.rows).length !== value.order.length || new Set(value.order).size !== value.order.length) return;
  for (const rowId of value.order) {
    if (!id(rowId) || !Object.hasOwn(value.rows, rowId)) return;
    const row = value.rows[rowId];
    if (!object(row) || Object.keys(row).length !== columns.size) return;
    for (const [key, type] of columns) {
      if (!Object.hasOwn(row, key)) return;
      const cell = row[key];
      if (cell !== null && !(type === 'text' ? text(cell, 512) : type === 'number' ? numeric(cell) : typeof cell === 'boolean')) return;
    }
  }
  return value as unknown as A2uiTableData;
}

/** Binding only: no expressions or RPC may be evaluated for a dataset. */
export function a2uiDatasetPath(descriptor: unknown): string | undefined {
  if (!object(descriptor) || Object.keys(descriptor).length !== 1) return;
  const path = descriptor['@path'];
  if (typeof path === 'string' && path.length <= 256 && absoluteA2uiPointer(path)) return path;
}

export function readA2uiDataset(model: unknown, descriptor: unknown): unknown {
  const path = a2uiDatasetPath(descriptor);
  return path === undefined ? undefined : readA2uiPath(model, path);
}
