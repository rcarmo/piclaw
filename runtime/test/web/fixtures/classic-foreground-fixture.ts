import { html, render, useCallback, useEffect, useRef, useState } from '../../../web/src/vendor/preact-htm.js';
import { useTimeline } from '../../../web/src/ui/use-timeline.js';
import { useRealtimeLifecycleOrchestration } from '../../../web/src/ui/app-realtime-lifecycle-orchestration.js';
import { handleConnectionStatusChangeEvent } from '../../../web/src/ui/app-connection-lifecycle.js';
import { Timeline } from '../../../web/src/components/timeline.js';

const chat = 'web:foreground-fixture';
const noop = () => {};
const asyncNoop = async () => {};
const metrics = { connections: 0, closed: 0, timeline: 0, timelineSettled: 0, context: 0, passive: 0, rows: 0 };
Object.assign(window, { foregroundMetrics: metrics });
let visibility = 'visible';
Object.defineProperty(document, 'visibilityState', { get: () => visibility });
const realNow = Date.now;
let clockOffset = 0;
Date.now = () => realNow() + clockOffset;
Object.assign(window, { ageFixtureConnection() { clockOffset += 75_000; }, changeFixtureVisibility(state: string) {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
  if (state === 'visible') window.dispatchEvent(new Event('focus'));
} });

// Exercise the real Classic SSE client with a controlled handshake. The second
// connection cannot open until the test releases it.
class FixtureSource extends EventTarget {
  onopen?: () => void;
  onerror?: () => void;
  constructor() {
    super();
    if (++metrics.connections === 1) queueMicrotask(() => this.onopen?.());
    else Object.assign(window, { openFixtureConnection: () => this.onopen?.() });
  }
  close() { metrics.closed++; }
}
Object.assign(window, { EventSource: FixtureSource });

function Fixture() {
  const [status, setStatus] = useState(null);
  const [connectionStatus, setConnectionStatus] = useState('connecting');
  const viewStateRef = useRef<{ searchOpen?: boolean }>({});
  useEffect(() => {
    Object.assign(window, { setFixtureSearch(open: boolean) { viewStateRef.current = { searchOpen: open }; } });
  }, []);
  const activeChatJidRef = useRef(chat);
  const pendingRequestRef = useRef(null);
  const hasConnectedOnceRef = useRef(true);
  const timeline = useTimeline({ chatJid: chat, preserveTimelineScroll: noop, preserveTimelineScrollTop: noop });
  const refreshTimeline = useCallback(async () => {
    metrics.timeline++;
    await timeline.refreshTimeline();
    metrics.timelineSettled++;
  }, [timeline.refreshTimeline]);
  const refreshAgentStatus = useCallback(async () => {
    metrics.passive++;
    setStatus('Working');
    return { status: 'active', context_revision: 'fixture' };
  }, []);
  const refreshContextUsage = useCallback(async () => { metrics.context++; }, []);
  const changeConnection = useCallback((status: string) => handleConnectionStatusChangeEvent({
    currentChatJid: chat, status, setConnectionStatus, setAgentStatus: setStatus, setAgentDraft: noop, setAgentPlan: noop,
    setAgentThought: noop, setPendingRequest: noop, clearAgentRunState: noop, pendingRequestRef, hasConnectedOnceRef,
    viewStateRef, refreshTimeline, refreshAgentStatus, refreshQueueState: asyncNoop, refreshContextUsage,
  }), [refreshTimeline, refreshAgentStatus, refreshContextUsage]);
  const options = {
    currentChatJid: chat, posts: timeline.posts, scrollToMessage: asyncNoop,
    handleConnectionStatusChange: changeConnection,
    previewResyncGenerationRef: useRef(0), viewStateRef, activeChatJidRef,
    refreshTimeline, refreshAgentStatus, refreshContextUsage, refreshQueueState: asyncNoop, refreshAutoresearchStatus: asyncNoop,
    connectionStatus, agentStatus: status,
  } as unknown as Parameters<typeof useRealtimeLifecycleOrchestration>[0];
  useRealtimeLifecycleOrchestration(options);
  const previous = useRef(null);
  if (previous.current !== timeline.posts) { previous.current = timeline.posts; metrics.rows++; }
  return html`<div><div id="status">${status}</div><${Timeline} posts=${timeline.posts} reverse=${false}/></div>`;
}
render(html`<${Fixture} />`, document.getElementById('app')!);
