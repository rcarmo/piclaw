import { useCallback, useEffect, useMemo, useRef } from '../vendor/preact-htm.js';
import { runTimelineLoadFlow, type RunTimelineLoadFlowOptions, type TimelineSearchRequest } from './app-boot-load-orchestration.js';
import { applyLiveFloatingWidgetUpdate } from './app-floating-widget.js';
import {
  cancelAppPerfTrace,
  completeAppPerfTraceIfReady,
  ensureAppPerfTrace,
  failAppPerfTrace,
  markAppPerfTrace,
} from './app-perf-tracing.js';

type StateSetter<T> = (next: T | ((prev: T) => T)) => void;

interface RefBox<T> {
  current: T;
}

export function resetExtensionPanelStateForChat(options: {
  setExtensionStatusPanels: StateSetter<Map<string, unknown>>;
  setPendingExtensionPanelActions: StateSetter<Set<string>>;
  setExtensionWorkingState: StateSetter<{ message: string | null; indicator: unknown | null }>;
}): void {
  const {
    setExtensionStatusPanels,
    setPendingExtensionPanelActions,
    setExtensionWorkingState,
  } = options;

  setExtensionStatusPanels(new Map());
  setPendingExtensionPanelActions(new Set());
  setExtensionWorkingState({ message: null, indicator: null, visible: true });
}

export function hydrateThreadStateAfterTimelineLoad(options: {
  refreshAgentStatus: () => Promise<any>;
  refreshPostPaintThreadState: () => void;
}): void {
  const {
    refreshAgentStatus,
    refreshPostPaintThreadState,
  } = options;

  refreshPostPaintThreadState();
  void refreshAgentStatus();
}

interface UseViewRefreshLifecycleOptions {
  currentChatJid: string;
  currentRootChatJid: string;
  currentHashtag: string | null;
  searchRequest: TimelineSearchRequest | null;
  searchOpen: boolean;
  setSearchFailed: (value: boolean) => void;
  searchScope: string;
  loadPosts: (hashtag?: string | null, isCurrent?: () => boolean) => Promise<void>;
  searchPosts: RunTimelineLoadFlowOptions['searchPosts'];
  setPosts: StateSetter<any[] | null>;
  setHasMore: StateSetter<boolean>;
  scrollToBottom: () => void;
  setExtensionStatusPanels: StateSetter<Map<string, unknown>>;
  setPendingExtensionPanelActions: StateSetter<Set<string>>;
  setExtensionWorkingState: StateSetter<{ message: string | null; indicator: unknown | null }>;
  paneStateOwnerChatJidRef: RefBox<string | null>;
  chatPaneStateByChatRef: RefBox<Map<string, unknown>>;
  snapshotCurrentChatPaneState: () => unknown;
  restoreChatPaneState: (snapshot: unknown) => void;
  dismissedQueueRowIdsRef: RefBox<Set<string | number>>;
  refreshQueueState: () => Promise<void>;
  refreshAgentStatus: () => Promise<any>;
  refreshContextUsage: () => Promise<void>;
  refreshPostPaintThreadState: () => void;
  setFloatingWidget: StateSetter<any>;
  dismissedLiveWidgetKeysRef: RefBox<Set<string>>;
}

export function useViewRefreshLifecycle(options: UseViewRefreshLifecycleOptions) {
  const {
    currentChatJid,
    currentRootChatJid,
    currentHashtag,
    searchRequest,
    searchOpen,
    setSearchFailed,
    searchScope,
    loadPosts,
    searchPosts,
    setPosts,
    setHasMore,
    scrollToBottom,
    setExtensionStatusPanels,
    setPendingExtensionPanelActions,
    setExtensionWorkingState,
    paneStateOwnerChatJidRef,
    chatPaneStateByChatRef,
    snapshotCurrentChatPaneState,
    restoreChatPaneState,
    dismissedQueueRowIdsRef,
    refreshAgentStatus,
    refreshPostPaintThreadState,
    setFloatingWidget,
    dismissedLiveWidgetKeysRef,
  } = options;

  useEffect(() => {
    resetExtensionPanelStateForChat({
      setExtensionStatusPanels,
      setPendingExtensionPanelActions,
      setExtensionWorkingState,
    });
  }, [currentChatJid, setExtensionStatusPanels, setPendingExtensionPanelActions, setExtensionWorkingState]);

  const effectiveScope = searchRequest ? searchScope : 'current';
  // Only family searches depend on enrichment of the current root record.
  const effectiveRoot = effectiveScope === 'root' ? currentRootChatJid : currentChatJid;
  const view = useMemo(() => ({ currentChatJid, currentHashtag, searchRequest, searchOpen, effectiveScope, effectiveRoot }),
    [currentChatJid, currentHashtag, searchRequest, searchOpen, effectiveScope, effectiveRoot]);
  const currentView = useRef(view);
  currentView.current = view;
  const hydration = useRef({ refreshAgentStatus, refreshPostPaintThreadState });
  hydration.current = { refreshAgentStatus, refreshPostPaintThreadState };

  useEffect(() => {
    setSearchFailed(false);
    if (view.searchOpen && !view.searchRequest && !view.currentHashtag) {
      setPosts([]);
      setHasMore(false);
      return;
    }
    // Root enrichment can replace a pending family search without a UI action.
    if (view.searchRequest) {
      setPosts(null);
      setHasMore(false);
    }
    let cancelled = false;
    const isCancelled = () => cancelled || currentView.current !== view;
    let hydrateTimer: ReturnType<typeof setTimeout> | null = null;
    const traceId = ensureAppPerfTrace('thread-switch', currentChatJid, {
      currentRootChatJid: view.effectiveRoot,
      currentHashtag: view.currentHashtag,
      searchQuery: view.searchRequest?.query ?? null,
      searchScope: view.effectiveScope,
    });
    markAppPerfTrace(traceId, 'route-effect-start', {
      currentChatJid,
      currentRootChatJid: view.effectiveRoot,
    });

    void runTimelineLoadFlow({
      currentHashtag: view.currentHashtag,
      searchRequest: view.searchRequest,
      searchScope: view.effectiveScope,
      currentChatJid: view.currentChatJid,
      currentRootChatJid: view.effectiveRoot,
      loadPosts,
      searchPosts,
      setPosts,
      setHasMore,
      scrollToBottom,
      isCancelled,
      onTimelineLoadStart: (detail) => {
        markAppPerfTrace(traceId, 'timeline-load-start', detail || null);
      },
      onTimelineDataReady: (detail) => {
        markAppPerfTrace(traceId, 'timeline-data-ready', detail || null);
      },
      onTimelineFirstPaint: (detail) => {
        if (isCancelled()) return;
        if (hydrateTimer !== null) {
          clearTimeout(hydrateTimer);
          hydrateTimer = null;
        }
        markAppPerfTrace(traceId, 'timeline-first-paint', detail || null);
        completeAppPerfTraceIfReady(traceId, ['runtime-hydration-ready', 'timeline-first-paint'], 'settled', detail || null);
        if (typeof window !== 'undefined') {
          hydrateTimer = setTimeout(() => {
            hydrateTimer = null;
            if (isCancelled()) return;
            hydrateThreadStateAfterTimelineLoad(hydration.current);
          }, 80);
        } else {
          hydrateThreadStateAfterTimelineLoad(hydration.current);
        }
      },
      onTimelineError: (error, detail) => {
        if (detail?.mode === 'search') setSearchFailed(true);
        failAppPerfTrace(traceId, error, 'timeline-load-failed', detail || null);
        hydrateThreadStateAfterTimelineLoad(hydration.current);
      },
    });

    return () => {
      cancelled = true;
      if (hydrateTimer) clearTimeout(hydrateTimer);
      cancelAppPerfTrace(traceId, 'route-effect-cancelled', {
        currentChatJid,
      });
    };
  }, [
    view,
    currentChatJid,
    setSearchFailed,
    loadPosts,
    scrollToBottom,
    searchPosts,
    setHasMore,
    setPosts,
  ]);

  useEffect(() => {
    const ownerChatJid = paneStateOwnerChatJidRef.current || currentChatJid;
    chatPaneStateByChatRef.current.set(ownerChatJid, snapshotCurrentChatPaneState());
  }, [chatPaneStateByChatRef, currentChatJid, paneStateOwnerChatJidRef, snapshotCurrentChatPaneState]);

  useEffect(() => {
    const ownerChatJid = paneStateOwnerChatJidRef.current || currentChatJid;
    if (ownerChatJid === currentChatJid) return;

    chatPaneStateByChatRef.current.set(ownerChatJid, snapshotCurrentChatPaneState());
    paneStateOwnerChatJidRef.current = currentChatJid;
    dismissedQueueRowIdsRef.current.clear();
    restoreChatPaneState(chatPaneStateByChatRef.current.get(currentChatJid) || null);
  }, [
    chatPaneStateByChatRef,
    currentChatJid,
    dismissedQueueRowIdsRef,
    paneStateOwnerChatJidRef,
    restoreChatPaneState,
    snapshotCurrentChatPaneState,
  ]);

  const applyLiveGeneratedWidgetUpdate = useCallback((data: any, fallbackStatus = 'streaming') => {
    const updatedAt = new Date().toISOString();
    setFloatingWidget((current: any) => applyLiveFloatingWidgetUpdate(current, data, {
      fallbackStatus,
      currentChatJid,
      dismissedSessionKeys: dismissedLiveWidgetKeysRef.current,
      updatedAt,
    }));
  }, [currentChatJid, dismissedLiveWidgetKeysRef, setFloatingWidget]);

  return {
    applyLiveGeneratedWidgetUpdate,
  };
}
