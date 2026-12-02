import { useEffect, useRef } from '../vendor/preact-htm.js';
import { SSEClient } from '../api.js';

type SseWakeRuntime = {
  window?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  document?: Pick<Document, 'addEventListener' | 'removeEventListener' | 'visibilityState'>;
  now?: () => number;
  useFocusReconnect?: boolean;
};

export function bindSseWakeLifecycle({ sse, onWake }, runtime: SseWakeRuntime = {}) {
  const win = runtime.window ?? (typeof window !== 'undefined' ? window : null);
  const doc = runtime.document ?? (typeof document !== 'undefined' ? document : null);
  if (!win || !doc || !sse) {
    return () => {};
  }

  const now = runtime.now ?? Date.now;
  let lastWakeAt = -Infinity;
  const recover = (force: boolean) => {
    // Some browsers emit pageshow, visibilitychange and online together.
    if (now() - lastWakeAt < 500) return;
    lastWakeAt = now();
    const reconnecting = force && typeof sse.forceReconnect === 'function'
      ? (sse.forceReconnect({ immediate: true }), true)
      : Boolean(sse.reconnectIfNeeded({ immediate: true }));
    onWake?.({ reconnecting });
  };

  // A healthy connection is left alone, including on mobile keyboard focus.
  const shouldUseFocusReconnect = runtime.useFocusReconnect !== false;
  let pendingWake = doc.visibilityState && doc.visibilityState !== 'visible';
  let forceOnReturn = false;

  const handleHiddenState = () => {
    if (doc.visibilityState && doc.visibilityState !== 'visible') {
      if (!pendingWake) lastWakeAt = -Infinity;
      pendingWake = true;
      return true;
    }
    return false;
  };

  const handleVisibleReturn = () => {
    if (handleHiddenState()) return;
    if (pendingWake) {
      pendingWake = false;
      const force = forceOnReturn;
      forceOnReturn = false;
      recover(force);
    }
  };

  const handleWindowFocus = () => {
    if (handleHiddenState()) return;
    if (pendingWake) {
      handleVisibleReturn();
      return;
    }
    if (shouldUseFocusReconnect) {
      if (sse.reconnectIfNeeded({ immediate: true })) {
        lastWakeAt = now();
        onWake?.({ reconnecting: true });
      }
    }
  };

  const handlePageShow = (event) => {
    if (event?.persisted) { pendingWake = true; forceOnReturn = true; }
    handleVisibleReturn();
  };

  const handleOnline = () => {
    pendingWake = true;
    forceOnReturn = true;
    handleVisibleReturn();
  };

  const handleVisibilityChange = () => {
    handleVisibleReturn();
  };

  win.addEventListener('focus', handleWindowFocus);
  win.addEventListener('pageshow', handlePageShow);
  win.addEventListener('online', handleOnline);
  doc.addEventListener('visibilitychange', handleVisibilityChange);

  return () => {
    win.removeEventListener('focus', handleWindowFocus);
    win.removeEventListener('pageshow', handlePageShow);
    win.removeEventListener('online', handleOnline);
    doc.removeEventListener('visibilitychange', handleVisibilityChange);
  };
}

/**
 * Manages the SSE connection lifecycle.
 *
 * All callbacks are accessed via refs so the EventSource is created exactly
 * once and never torn down due to callback identity changes in the parent
 * component.  This breaks the re-render cascade that previously caused an
 * infinite SSE reconnect loop when queue/filter state changed.
 */
export function useSseConnection({ handleSseEvent, handleConnectionStatusChange, onWake, chatJid }) {
  const sseEventRef = useRef(handleSseEvent);
  sseEventRef.current = handleSseEvent;

  const statusChangeRef = useRef(handleConnectionStatusChange);
  statusChangeRef.current = handleConnectionStatusChange;

  const onWakeRef = useRef(onWake);
  onWakeRef.current = onWake;

  useEffect(() => {
    let effectDisposed = false;
    if (typeof window !== 'undefined') {
      (window as any).__PICLAW_INITIAL_SSE_DISABLED__ = true;
    }

    const sse = new SSEClient(
      (type, data) => sseEventRef.current(type, data),
      (status) => statusChangeRef.current(status),
      { chatJid, enableA2uiRpc:true },
    );

    let early = null;
    let adopted = false;
    let capturedListeners: Map<string, EventListenerOrEventListenerObject[]> | null = null;
    if (typeof window !== 'undefined' && (window as any).__PICLAW_INITIAL_SSE__) {
      early = (window as any).__PICLAW_INITIAL_SSE__;
      delete (window as any).__PICLAW_INITIAL_SSE__;
      try {
        const currentChatJid = typeof chatJid === 'string' ? chatJid.trim() : chatJid;
        if (early && !early.failed && early.source && early.source.readyState !== 2
          && early.chatJid === (currentChatJid || 'web:default')) {
          const desc = Object.getOwnPropertyDescriptor(window, 'EventSource');
          if (!desc || desc.writable || desc.configurable) {
            const OriginalEventSource = (window as any).EventSource;
            let restoreEarlyAdd: (() => void) | null = null;
            const InitialEventSource = function (requestedUrl, eventSourceInit) {
              const url = String(requestedUrl);
              if (url === early.url || url.endsWith(early.url)) {
                adopted = true;
                early.detach?.();
                const origAdd = early.source.addEventListener.bind(early.source);
                const captured = new Map<string, EventListenerOrEventListenerObject[]>();
                const ownAdd = Object.getOwnPropertyDescriptor(early.source, 'addEventListener');
                capturedListeners = captured;
                Object.defineProperty(early.source, 'addEventListener', {
                  configurable: true,
                  enumerable: ownAdd?.enumerable ?? false,
                  writable: true,
                  value: (type, listener, options) => {
                    if (listener) {
                      const listeners = captured.get(type) || [];
                      listeners.push(listener);
                      captured.set(type, listeners);
                    }
                    origAdd(type, listener, options);
                  },
                });
                restoreEarlyAdd = () => {
                  if (ownAdd) Object.defineProperty(early.source, 'addEventListener', ownAdd);
                  else delete (early.source as any).addEventListener;
                };
                return early.source;
              }
              return new OriginalEventSource(requestedUrl, eventSourceInit);
            };
            try {
              if (desc && 'value' in desc) {
                Object.defineProperty(window, 'EventSource', { ...desc, value: InitialEventSource });
              } else {
                Object.defineProperty(window, 'EventSource', {
                  configurable: true,
                  enumerable: desc?.enumerable ?? true,
                  writable: true,
                  value: InitialEventSource,
                });
              }
              sse.connect();
            } finally {
              restoreEarlyAdd?.();
              if (desc) Object.defineProperty(window, 'EventSource', desc);
              else delete (window as any).EventSource;
            }
          } else {
            sse.connect();
          }
        } else {
          sse.connect();
        }
      } catch (err) {
        early.cleanup?.();
        early.source?.close?.();
        throw err;
      }

      if (adopted) {
        queueMicrotask(() => {
          if (effectDisposed || early.source.readyState === 2) return;
          if (early.opened || early.source.readyState === 1) early.source.onopen?.(new Event('open'));
          for (const ev of early.events) {
            const msg = new MessageEvent(ev.type, { data: ev.data });
            for (const fn of capturedListeners?.get(ev.type) || []) {
              if (typeof fn === 'function') fn.call(early.source, msg); else fn.handleEvent?.(msg);
            }
          }
        });
      } else {
        early.cleanup?.();
      }
    } else {
      sse.connect();
    }

    const disposeWakeLifecycle = bindSseWakeLifecycle({
      sse,
      onWake: (wake) => onWakeRef.current?.(wake),
    });

    return () => {
      effectDisposed = true;
      disposeWakeLifecycle();
      sse.disconnect();
    };
  }, [chatJid]);
}
