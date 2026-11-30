import { applyInstanceBranding, refreshInstanceBranding } from './instance-branding.js';
import { useCallback, useEffect } from '../vendor/preact-htm.js';
import { useSseConnection } from './use-sse-connection.js';
import { handleAppSseEvent, invalidateAppPreviewTrailingFlushes } from './app-sse-events.js';
import { runBackstopRefreshTick } from './app-connection-lifecycle.js';
import { isMainTimelineView } from './app-realtime-timeline.js';
import { invalidateAgentUiSnapshot, needsAgentContextRefresh } from './agent-ui-snapshot.js';
import { createVisibleInterval } from './visible-interval.js';

interface RefBox<T> {
  current: T;
}

export function shouldInvalidateAgentStatusSnapshot(eventType: string, data?: any, currentTurnId?: string | null): boolean {
  if (eventType === 'model_changed' || eventType === 'connected') return true;
  if (eventType !== 'agent_status') return false;
  const turnId = data?.turn_id || data?.turnId;
  // Keep ownership/terminal fences, but same-turn progress already arrives over
  // SSE. Invalidating on every tool update can starve a pending return snapshot.
  return !turnId || turnId !== currentTurnId || data?.type === 'intent'
    || ['done', 'error', 'idle'].includes(data?.type) || data?.status === 'idle';
}

export function resolveBackstopIntervalMs(isAgentActive: boolean): number {
  return isAgentActive ? 15_000 : 60_000;
}

type VisibleIntervalRuntime = Pick<NonNullable<Parameters<typeof createVisibleInterval>[2]>, 'document' | 'window'>;
type ConnectedBackstopOptions = Omit<Parameters<typeof runBackstopRefreshTick>[0], 'shouldRefreshContext'> & {
  intervalMs: number;
  currentChatJid: string;
  activeChatJidRef: RefBox<string>;
};

export function startConnectedBackstop(options: ConnectedBackstopOptions, runtime: VisibleIntervalRuntime = {}): () => void {
  const doc = runtime.document ?? document;
  let disposed = false;
  let scopeRevision = 0;
  const visibilityChanged = () => {
    if (doc.visibilityState === 'hidden') scopeRevision++;
  };
  doc.addEventListener('visibilitychange', visibilityChanged);

  const stopInterval = createVisibleInterval(() => {
    if (disposed || doc.visibilityState === 'hidden' || options.activeChatJidRef.current !== options.currentChatJid) return;
    const tickRevision = scopeRevision;
    runBackstopRefreshTick({
      viewStateRef: options.viewStateRef,
      isAgentActive: options.isAgentActive,
      refreshTimeline: options.refreshTimeline,
      refreshQueueState: options.refreshQueueState,
      refreshAgentStatus: options.refreshAgentStatus,
      shouldRefreshContext: status => !disposed &&
        tickRevision === scopeRevision &&
        doc.visibilityState !== 'hidden' &&
        options.activeChatJidRef.current === options.currentChatJid &&
        needsAgentContextRefresh(options.currentChatJid, status.context_revision),
      refreshContextUsage: options.refreshContextUsage,
      refreshAutoresearchStatus: options.refreshAutoresearchStatus,
    });
  }, options.intervalMs, { ...runtime, document: doc, refreshOnVisible: false });

  return () => {
    disposed = true;
    scopeRevision++;
    stopInterval();
    doc.removeEventListener('visibilitychange', visibilityChanged);
  };
}

interface UseRealtimeLifecycleOrchestrationOptions {
  currentChatJid: string;
  posts: any[] | null;
  scrollToMessage: (id: string | number, targetChatJid?: string | null) => Promise<void>;

  handleConnectionStatusChange: (status: string) => void;

  // SSE event routing context
  updateAgentProfile: (payload: any) => void;
  updateUserProfile: (payload: any) => void;
  currentTurnIdRef: RefBox<string | null>;
  agentStatusRef: RefBox<any>;
  activeChatJidRef: RefBox<string>;
  draftBufferRef: RefBox<string>;
  thoughtBufferRef: RefBox<string>;
  previewResyncGenerationRef: RefBox<number>;
  steerQueuedTurnIdRef: RefBox<string | null>;
  thoughtExpandedRef: RefBox<boolean>;
  draftExpandedRef: RefBox<boolean>;
  draftThrottleRef: RefBox<ReturnType<typeof setTimeout> | null>;
  thoughtThrottleRef: RefBox<ReturnType<typeof setTimeout> | null>;
  viewStateRef: RefBox<Record<string, unknown> | null | undefined>;
  followupQueueItemsRef: RefBox<any[]>;
  dismissedQueueRowIdsRef: RefBox<Set<string | number>>;
  scrollToBottomRef: RefBox<(() => void) | null>;
  hasMoreRef: RefBox<boolean>;
  loadMoreRef: RefBox<((options?: Record<string, unknown>) => void) | null>;
  lastAgentResponseRef: RefBox<any>;
  wasAgentActiveRef: RefBox<boolean>;
  setActiveTurn: (turnId: string | null | undefined) => void;
  applyLiveGeneratedWidgetUpdate: (data: any, fallbackStatus?: string) => void;
  setFloatingWidget: (next: any) => void;
  clearLastActivityFlag: () => void;
  handleUiVersionDrift: (serverVersion: string | null | undefined) => void;
  setAgentStatus: (next: any) => void;
  setAgentDraft: (next: any) => void;
  setAgentPlan: (next: any) => void;
  setAgentThought: (next: any) => void;
  setPendingRequest: (next: any) => void;
  clearAgentRunState: () => void;
  noteAgentActivity: (options?: Record<string, unknown>) => void;
  refreshTimeline: () => Promise<void>;
  refreshModelAndQueueState: () => void;
  refreshActiveChatAgents: () => void;
  refreshCurrentChatBranches: () => void;
  notifyForFinalResponse: (turnId: string | null | undefined) => void;
  setContextUsage: (next: any) => void;
  refreshContextUsage: () => Promise<void>;
  refreshQueueState: () => Promise<void>;
  setFollowupQueueItems: (next: any) => void;
  clearQueuedSteerStateIfStale: (remainingQueueCount: number) => void;
  setSteerQueuedTurnId: (turnId: string | null) => void;
  applyModelState: (payload: any) => void;
  getAgentContext: ((chatJid: string) => Promise<any>) | null;
  setExtensionStatusPanels: (next: any) => void;
  setPendingExtensionPanelActions: (next: any) => void;
  setExtensionWorkingState: (next: any) => void;
  refreshActiveEditorFromWorkspace: (updates: any) => Promise<void>;
  showIntentToast: (title: string, detail?: string | null, kind?: string, durationMs?: number) => void;
  removeStalledPost: () => void;
  setPosts: (next: any) => void;
  preserveTimelineScrollTop: (mutate: () => void) => void;
  openEditor?: (path: string, options?: { label?: string }) => void;

  // test-api + reset
  finalizeStalledResponse: () => void;

  // backstop / return-to-app
  connectionStatus: string;
  agentStatus: any;
  refreshAgentStatus: () => Promise<any>;
  refreshAutoresearchStatus: () => Promise<void>;
}

export function useRealtimeLifecycleOrchestration(options: UseRealtimeLifecycleOrchestrationOptions) {
  const {
    currentChatJid,
    posts,
    scrollToMessage,
    handleConnectionStatusChange,

    updateAgentProfile,
    updateUserProfile,
    currentTurnIdRef,
    activeChatJidRef,
    draftBufferRef,
    thoughtBufferRef,
    previewResyncGenerationRef,
    steerQueuedTurnIdRef,
    thoughtExpandedRef,
    draftExpandedRef,
    draftThrottleRef,
    thoughtThrottleRef,
    viewStateRef,
    followupQueueItemsRef,
    dismissedQueueRowIdsRef,
    scrollToBottomRef,
    hasMoreRef,
    loadMoreRef,
    lastAgentResponseRef,
    wasAgentActiveRef,
    setActiveTurn,
    applyLiveGeneratedWidgetUpdate,
    setFloatingWidget,
    clearLastActivityFlag,
    handleUiVersionDrift,
    setAgentStatus,
    setAgentDraft,
    setAgentPlan,
    setAgentThought,
    setPendingRequest,
    clearAgentRunState,
    noteAgentActivity,
    refreshTimeline,
    refreshModelAndQueueState,
    refreshActiveChatAgents,
    refreshCurrentChatBranches,
    notifyForFinalResponse,
    setContextUsage,
    refreshContextUsage,
    refreshQueueState,
    setFollowupQueueItems,
    clearQueuedSteerStateIfStale,
    setSteerQueuedTurnId,
    applyModelState,
    getAgentContext,
    setExtensionStatusPanels,
    setPendingExtensionPanelActions,
    setExtensionWorkingState,
    refreshActiveEditorFromWorkspace,
    showIntentToast,
    removeStalledPost,
    setPosts,
    preserveTimelineScrollTop,
    openEditor,
    finalizeStalledResponse,

    connectionStatus,
    agentStatus,
    refreshAgentStatus,
    refreshAutoresearchStatus,
  } = options;

  const handleSseEvent = useCallback((eventType: string, data: any) => {
    if (eventType === 'profile_update') applyInstanceBranding(data);
    if (eventType === 'picker_pins_changed') { window.dispatchEvent(new Event('piclaw:picker-pins-changed')); return; }
    if (eventType === 'connected') {
      void refreshInstanceBranding();
      window.dispatchEvent(new Event('piclaw:sse-connected'));
    }
    // Invalidate active transitions too: a fresh cached Idle snapshot must not
    // clear a turn whose opening status and previews arrived in one frame.
    if (shouldInvalidateAgentStatusSnapshot(eventType, data, currentTurnIdRef.current)) invalidateAgentUiSnapshot(data?.chat_jid || currentChatJid);
    handleAppSseEvent(eventType, data, {
      currentChatJid,
      updateAgentProfile,
      updateUserProfile,
      currentTurnIdRef,
      agentStatusRef: options.agentStatusRef,
      activeChatJidRef,
      draftBufferRef,
      thoughtBufferRef,
      previewResyncGenerationRef,
      steerQueuedTurnIdRef,
      thoughtExpandedRef,
      draftExpandedRef,
      draftThrottleRef,
      thoughtThrottleRef,
      viewStateRef,
      followupQueueItemsRef,
      dismissedQueueRowIdsRef,
      scrollToBottomRef,
      hasMoreRef,
      loadMoreRef,
      lastAgentResponseRef,
      wasAgentActiveRef,
      setActiveTurn,
      applyLiveGeneratedWidgetUpdate,
      setFloatingWidget,
      clearLastActivityFlag,
      handleUiVersionDrift,
      setAgentStatus,
      setAgentDraft,
      setAgentPlan,
      setAgentThought,
      setPendingRequest,
      clearAgentRunState,
      noteAgentActivity,
      refreshTimeline,
      refreshModelAndQueueState,
      refreshActiveChatAgents,
      refreshCurrentChatBranches,
      notifyForFinalResponse,
      setContextUsage,
      refreshContextUsage,
      refreshQueueState,
      setFollowupQueueItems,
      clearQueuedSteerStateIfStale,
      setSteerQueuedTurnId,
      applyModelState,
      getAgentContext,
      setExtensionStatusPanels,
      setPendingExtensionPanelActions,
      setExtensionWorkingState,
      refreshActiveEditorFromWorkspace,
      showIntentToast,
      removeStalledPost,
      setPosts,
      preserveTimelineScrollTop,
      openEditor,
    });
  }, [
    activeChatJidRef,
    applyLiveGeneratedWidgetUpdate,
    applyModelState,
    clearAgentRunState,
    clearLastActivityFlag,
    clearQueuedSteerStateIfStale,
    currentChatJid,
    currentTurnIdRef,
    dismissedQueueRowIdsRef,
    draftBufferRef,
    draftExpandedRef,
    draftThrottleRef,
    followupQueueItemsRef,
    getAgentContext,
    handleUiVersionDrift,
    hasMoreRef,
    lastAgentResponseRef,
    loadMoreRef,
    noteAgentActivity,
    notifyForFinalResponse,
    preserveTimelineScrollTop,
    previewResyncGenerationRef,
    refreshActiveChatAgents,
    refreshActiveEditorFromWorkspace,
    refreshContextUsage,
    refreshCurrentChatBranches,
    refreshModelAndQueueState,
    refreshQueueState,
    refreshTimeline,
    removeStalledPost,
    scrollToBottomRef,
    setActiveTurn,
    setAgentDraft,
    setAgentPlan,
    setAgentStatus,
    setAgentThought,
    setContextUsage,
    setExtensionStatusPanels,
    setExtensionWorkingState,
    setFloatingWidget,
    setFollowupQueueItems,
    setPendingExtensionPanelActions,
    setPendingRequest,
    setPosts,
    setSteerQueuedTurnId,
    showIntentToast,
    steerQueuedTurnIdRef,
    thoughtBufferRef,
    thoughtExpandedRef,
    thoughtThrottleRef,
    updateAgentProfile,
    updateUserProfile,
    viewStateRef,
    wasAgentActiveRef,
    openEditor,
  ]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const api = window.__PICLAW_TEST_API || {};
    api.emit = handleSseEvent;
    api.reset = () => {
      invalidateAppPreviewTrailingFlushes(previewResyncGenerationRef);
      removeStalledPost();
      clearAgentRunState();
      setAgentStatus(null);
      setAgentDraft({ text: '', totalLines: 0 });
      setAgentPlan('');
      setAgentThought({ text: '', totalLines: 0 });
      setExtensionWorkingState({ message: null, indicator: null, visible: true });
      setPendingRequest(null);
    };
    api.finalize = () => finalizeStalledResponse();
    window.__PICLAW_TEST_API = api;
    return () => {
      if (window.__PICLAW_TEST_API === api) {
        window.__PICLAW_TEST_API = undefined;
      }
    };
  }, [clearAgentRunState, finalizeStalledResponse, handleSseEvent, previewResyncGenerationRef, removeStalledPost, setAgentDraft, setAgentPlan, setAgentStatus, setAgentThought, setExtensionWorkingState, setPendingRequest]);

  useEffect(() => () => {
    invalidateAppPreviewTrailingFlushes(previewResyncGenerationRef);
  }, [currentChatJid, previewResyncGenerationRef]);

  useSseConnection({
    handleSseEvent,
    handleConnectionStatusChange,
    onWake: ({ reconnecting }: { reconnecting: boolean }) => {
      if (activeChatJidRef.current !== currentChatJid) return;
      if (isMainTimelineView(viewStateRef.current)) void refreshTimeline();
      void refreshAutoresearchStatus();
      // On reconnect, onopen owns the status/queue refresh. A healthy return
      // restores missed status without clearing a still-live turn, loading a
      // full model catalogue, or making status wait for context calculation.
      if (reconnecting) return;
      invalidateAgentUiSnapshot(currentChatJid);
      void refreshQueueState();
      void refreshAgentStatus().then(status => {
        if (status && activeChatJidRef.current === currentChatJid && document.visibilityState !== 'hidden'
          && needsAgentContextRefresh(currentChatJid, status.context_revision)) return refreshContextUsage();
      }).catch(() => {
        console.warn('Foreground status refresh unavailable; the next tick can recover.');
      });
    },
    chatJid: currentChatJid,
  });

  useEffect(() => {
    if (!posts || posts.length === 0) return;
    const hash = location.hash;
    if (!hash || !hash.startsWith('#msg-')) return;
    const msgId = hash.slice(5);
    void scrollToMessage(msgId);
    history.replaceState(null, '', location.pathname + location.search);
  }, [posts, scrollToMessage]);

  const isAgentActive = agentStatus !== null;
  useEffect(() => {
    if (connectionStatus !== 'connected') return;
    return startConnectedBackstop({
      intervalMs: resolveBackstopIntervalMs(isAgentActive),
      viewStateRef,
      isAgentActive,
      refreshTimeline,
      refreshQueueState,
      refreshAgentStatus,
      refreshContextUsage,
      refreshAutoresearchStatus,
      currentChatJid,
      activeChatJidRef,
    });
  }, [activeChatJidRef, connectionStatus, currentChatJid, isAgentActive, refreshAgentStatus, refreshAutoresearchStatus, refreshContextUsage, refreshQueueState, refreshTimeline, viewStateRef]);

}
