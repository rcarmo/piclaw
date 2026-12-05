import { html, useEffect, useRef, useState } from '../vendor/preact-htm.js';
import type { A2uiChartData, A2uiTableData } from '../../../src/channels/web/a2ui/data-catalog.js';

interface ChartInstance {
  setOption(option: ReturnType<typeof buildA2uiChartOptions>, replace: boolean): void;
  resize(): void;
  dispose(): void;
}
interface ECharts { init(element: HTMLElement, theme?: undefined, options?: { renderer: 'canvas' }): ChartInstance }
const bundledECharts = '/static/common/js/vendor/echarts/echarts.min.js';
let library: Promise<ECharts> | undefined;
function loadECharts(): Promise<ECharts> {
  if (library) return library;
  const script = document.createElement('script');
  script.src = bundledECharts;
  library = new Promise<ECharts>((resolve, reject) => {
    const failed = () => { clearTimeout(timer); reject(new Error('The chart library could not load.')); };
    const timer = setTimeout(failed, 10000);
    script.onload = () => {
      const candidate = (window as Window & { echarts?: ECharts }).echarts;
      if (typeof candidate?.init !== 'function') return failed();
      clearTimeout(timer);
      resolve(candidate);
    };
    script.onerror = failed;
    document.head.append(script);
  }).catch(error => { script.remove(); library = undefined; throw error; });
  return library;
}

/** Only host-owned ECharts options. Tooltip text uses the canvas, never HTML. */
function buildA2uiChartOptions(data: A2uiChartData, text: string, border: string, palette: string[]) {
  const legend = data.legend ?? data.series.length > 1;
  return {
    animation: false,
    color: palette,
    textStyle: { color: text, fontFamily: 'system-ui, sans-serif' },
    grid: { top: legend ? 36 : 12, left: data.yLabel ? 30 : 10, right: 16, bottom: data.xLabel ? 32 : 12, outerBoundsMode: 'same' },
    legend: { show: legend, type: 'scroll', textStyle: { color: text } },
    tooltip: { trigger: 'axis', renderMode: 'richText', confine: true },
    xAxis: { type: 'category', data: data.labels, name: data.xLabel, nameLocation: 'middle', nameGap: 24,
      axisLabel: { color: text, hideOverlap: true }, axisLine: { lineStyle: { color: border } },
      boundaryGap: data.kind === 'bar' },
    yAxis: { type: 'value', name: data.yLabel, nameLocation: 'middle', nameGap: 34,
      axisLabel: { color: text }, splitLine: { lineStyle: { color: border } } },
    series: data.series.map(({ name, values }) => ({
      name, data: values, type: data.kind === 'bar' ? 'bar' : 'line',
      ...(data.kind === 'area' ? { areaStyle: { opacity: data.stacked ? 0.52 : 0.24 } } : {}),
      ...(data.stacked ? { stack: 'total' } : {}),
      // Keep the series paint stable on hover. The axis pointer and tooltip
      // identify the category without applying per-series emphasis styles.
      emphasis: { disabled: true },
      connectNulls: false, showSymbol: values.length <= 16,
    })),
  };
}

const cell = (value: string | number | boolean | null) => value === null ? '—' : typeof value === 'boolean' ? (value ? 'Yes' : 'No') : String(value);

export function A2uiTable({ label, data }: { label: string; data: A2uiTableData }) {
  return html`<div class="a2ui-data-scroll" tabindex="0" role="region" aria-label=${label}>
    <table class="a2ui-data-table">
        <caption>${label}</caption>
        <thead><tr>${data.columns.map(column => html`<th key=${column.id} scope="col" class=${column.type === 'number' ? 'a2ui-data-number' : ''}>${column.label}</th>`)}</tr></thead>
        <tbody>${data.order.length ? data.order.map(rowId => html`<tr key=${rowId}>${data.columns.map(column => html`
            <td key=${column.id} class=${column.type === 'number' ? 'a2ui-data-number' : ''}>${cell(data.rows[rowId]![column.id]!)}</td>`)}</tr>`)
            : html`<tr><td colspan=${data.columns.length}>No rows</td></tr>`}</tbody>
    </table>
  </div>`;
}

export function A2uiChart({ label, data }: { label: string; data: A2uiChartData }) {
  const target = useRef<HTMLDivElement | null>(null);
  const [failed, setFailed] = useState(false);
  const [instance, setInstance] = useState<ChartInstance | null>(null);
  useEffect(() => {
    const node = target.current;
    if (!node) return;
    let live = true;
    let chart: ChartInstance | undefined;
    let loading = false;
    const measure = () => {
      // Tabs, modals and hidden documents can mount with no dimensions.
      if (!live || !node.clientWidth || !node.clientHeight) return;
      if (chart) { chart.resize(); return; }
      if (loading) return;
      loading = true;
      void loadECharts().then(echarts => {
        if (!live) return;
        if (!node.clientWidth || !node.clientHeight) { loading = false; return; }
        chart = echarts.init(node, undefined, { renderer: 'canvas' });
        setInstance(chart);
      }).catch(() => { if (live) setFailed(true); });
    };
    const resize = new ResizeObserver(measure);
    resize.observe(node);
    measure();
    return () => { live = false; resize.disconnect(); chart?.dispose(); };
  }, []);
  // A stable key avoids redrawing on unrelated tool/draft updates. The server
  // bounds the dataset, including its total bytes, before publication.
  const dataKey = JSON.stringify(data);
  useEffect(() => {
    const node = target.current;
    if (!instance || !node || failed) return;
    const update = () => {
      const style = getComputedStyle(node);
      const read = (key: string, fallback: string) => style.getPropertyValue(key).trim() || fallback;
      try {
        instance.setOption(buildA2uiChartOptions(JSON.parse(dataKey), read('--text-primary', '#273b3d'), read('--border-color', '#bacbcb'),
          ['#087f8c', '#3b76c3', '#b36a23', '#795880', '#4b8550', '#b84e54'].map((fallback, i) => read(`--chart-${i + 1}`, fallback))), true);
      } catch { setFailed(true); }
    };
    update();
    window.addEventListener('piclaw-theme-change', update);
    return () => window.removeEventListener('piclaw-theme-change', update);
  }, [instance, failed, dataKey]);
  return html`<figure class="a2ui-data-chart">
    <figcaption>${label}</figcaption>
    <div ref=${target} class="a2ui-data-plot" aria-hidden="true" hidden=${failed}></div>
    ${failed && html`<p role="status">Chart unavailable. View its data below.</p>`}
    <details open=${failed || undefined}>
      <summary>Chart data</summary>
      <div class="a2ui-data-scroll" tabindex="0" role="region" aria-label=${`${label} data`}>
        <table class="a2ui-data-table" aria-label=${`${label} data`}>
          <thead><tr><th scope="col">${data.xLabel || 'Category'}</th>${data.series.map(series => html`<th scope="col" key=${series.name} class="a2ui-data-number">${series.name}</th>`)}</tr></thead>
          <tbody>${data.labels.map((category, index) => html`<tr key=${index}><th scope="row">${category}</th>${data.series.map(series => html`
            <td key=${series.name} class="a2ui-data-number">${cell(series.values[index]!)}</td>`)}</tr>`)}</tbody>
        </table>
      </div>
    </details>
  </figure>`;
}
