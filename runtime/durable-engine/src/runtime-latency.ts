import { AsyncLocalStorage } from "node:async_hooks";
import { subscribe, unsubscribe } from "node:diagnostics_channel";
import { performance } from "node:perf_hooks";

const lanes = ["provider_http.ok", "provider_http.http_error", "provider_http.network_error", "sqlite.ok", "sqlite.error"] as const;
type Lane = typeof lanes[number];
type Observer = (lane: Lane, elapsedMs: number) => void;
type MetricSink = (name: string, value: number) => void;
const providerScope = new AsyncLocalStorage<boolean>();
let observer: Observer | undefined;
let sequence = 0;

/** Scope only the physical provider stream, not unrelated HTTP (OAuth, Graphite, link previews). */
export function observeProviderTransport<T>(operation: () => T): T {
  return observer ? providerScope.run(true, operation) : operation();
}

/** bun:sqlite does not emit node:sqlite's expanded-SQL diagnostic. Sample the existing executor instead. */
export function observeSqliteQuery<T>(operation: () => T): T {
  const sample = observer;
  if (!sample || ++sequence % 64 !== 0) return operation();
  const started = performance.now();
  let lane: Lane = "sqlite.error";
  try {
    const result = operation();
    lane = "sqlite.ok";
    return result;
  } finally {
    sample(lane, performance.now() - started);
  }
}

type RequestEvent = { request?: unknown; response?: { statusCode?: number } };

/** Fixed-size, in-memory aggregates for the existing Graphite sink. No diagnostic payload is retained. */
export function startRuntimeLatencyMetrics(record: MetricSink, options: { flushMs?: number; sampleProvider?: () => boolean } = {}): () => void {
  if (observer) throw Error("Runtime latency observer is already active");
  const counts = new Map<Lane, { count: number; sum: number }>();
  const starts = new WeakMap<object, number>();
  let running = true;
  let providerSequence = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const sampleProvider = options.sampleProvider ?? (() => ++providerSequence % 8 === 1);
  const flush = () => {
    timer = undefined;
    const points = [...counts];
    counts.clear();
    for (const [lane, values] of points) {
      if (!running) return;
      try {
        record(`runtime_latency.${lane}.sample_count`, values.count);
        record(`runtime_latency.${lane}.mean_ms`, values.sum / values.count);
      } catch {
        // A failed metrics sink must not throw into a request or replay a metric.
        return;
      }
    }
  };
  const add: Observer = (lane, elapsedMs) => {
    if (!running || !Number.isFinite(elapsedMs) || elapsedMs < 0) return;
    const values = counts.get(lane) ?? { count: 0, sum: 0 };
    values.count++;
    values.sum += elapsedMs;
    counts.set(lane, values);
    if (!timer) {
      timer = setTimeout(flush, options.flushMs ?? 15_000);
      timer.unref?.();
    }
  };
  const request = (message: unknown): object | undefined => {
    if (message === null || typeof message !== "object") return undefined;
    const value = (message as RequestEvent).request;
    return value !== null && typeof value === "object" ? value : undefined;
  };
  const start = (message: unknown) => {
    if (!running || !providerScope.getStore() || !sampleProvider()) return;
    const key = request(message);
    if (key) starts.set(key, performance.now());
  };
  const finish = (message: unknown, lane: Lane) => {
    const key = request(message);
    if (!key) return;
    const began = starts.get(key);
    if (began === undefined) return;
    starts.delete(key);
    add(lane, performance.now() - began);
  };
  const headers = (message: unknown) => {
    const status = (message as RequestEvent | null)?.response?.statusCode;
    if (typeof status === "number") finish(message, status >= 400 ? "provider_http.http_error" : "provider_http.ok");
  };
  const failure = (message: unknown) => finish(message, "provider_http.network_error");
  subscribe("undici:request:create", start);
  subscribe("undici:request:headers", headers);
  subscribe("undici:request:error", failure);
  observer = add;
  return () => {
    running = false;
    unsubscribe("undici:request:create", start);
    unsubscribe("undici:request:headers", headers);
    unsubscribe("undici:request:error", failure);
    if (observer === add) observer = undefined;
    clearTimeout(timer);
    counts.clear();
  };
}
