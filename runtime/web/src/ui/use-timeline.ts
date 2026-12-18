import { useCallback, useEffect, useRef, useState } from '../vendor/preact-htm.js';
import { getTimeline, getPostsByHashtag } from '../api.js';
import { cacheTimelineSnapshot, getCachedTimelineSnapshot } from './app-timeline-cache.js';
import { fetchContiguousTimeline } from './timeline-catch-up.js';
export { fetchContiguousTimeline } from './timeline-catch-up.js';
import { dedupePosts } from './timeline-utils.js';

export function isTimelineRequestCurrent({
  requestId,
  currentRequestId,
  mutationVersion,
  currentMutationVersion,
  chatToken,
  currentChatToken,
}) {
  return requestId === currentRequestId
    && mutationVersion === currentMutationVersion
    && chatToken === currentChatToken;
}

export function mergeFreshTimelinePosts(currentPosts, freshPosts) {
  const currentArray = Array.isArray(currentPosts) ? currentPosts : [];
  const freshArray = Array.isArray(freshPosts) ? freshPosts : null;
  if (!freshArray) return currentArray;
  if (freshArray.length === 0) return freshArray;
  if (currentArray.length === 0) return freshArray;
  // Window-replace merge: fresh is authoritative for its own id range.
  // Drop cached rows whose id falls within the fresh window (>= minFreshId)
  // so a row that disappeared server-side (deleted elsewhere, branch reset)
  // does not survive as a phantom; keep older cached rows (id < minFreshId)
  // that were loaded via loadMore.
  let minFreshId = Infinity;
  for (const post of freshArray) {
    const id = post?.id;
    if (typeof id === 'number' && Number.isFinite(id) && id < minFreshId) {
      minFreshId = id;
    }
  }
  if (!Number.isFinite(minFreshId)) {
    return dedupePosts([...freshArray, ...currentArray]);
  }
  const olderCached = currentArray.filter((post) => {
    const id = post?.id;
    return typeof id === 'number' && Number.isFinite(id) && id < minFreshId;
  });
  return dedupePosts([...freshArray, ...olderCached]);
}

/** Unchanged HTTP rows keep their identity so TimelinePost can skip rendering
 * their markdown, charts and tool outputs. Compare the entire JSON payload,
 * not just IDs: an existing post can gain blocks, media or annotations. */
export function reuseUnchangedTimelineRows<T extends { id: number }>(previous: T[] | null, fresh: T[]): T[] {
  if (!previous?.length) return previous && fresh.length === 0 ? previous : fresh;
  const previousById = new Map(previous.map(post => [post.id, post]));
  const rows = fresh.map(post => {
    const prior = previousById.get(post.id);
    return prior && (prior === post || JSON.stringify(prior) === JSON.stringify(post)) ? prior : post;
  });
  return rows.length === previous.length && rows.every((post, index) => post === previous[index]) ? previous : rows;
}

export function useTimeline({ preserveTimelineScroll, preserveTimelineScrollTop, chatJid = null, currentHashtag = null, searchQuery = null, searchOpen = false }) {
  const [posts, setPostsState] = useState(null);
  const [hasMore, setHasMoreState] = useState(false);
  const hasMoreRef = useRef(false);
  const loadMoreRef = useRef(null);
  const postsRef = useRef(null);
  const contiguousThroughIdRef = useRef(0);
  const loadingMoreRef = useRef(false);
  const lastBeforeIdRef = useRef(null);
  const chatTokenRef = useRef(0);
  const prevChatJidRef = useRef(chatJid);
  const mutationVersionRef = useRef(0);
  const refreshRequestRef = useRef(0);
  const refreshFlightRef = useRef<{ token: number; requestId: number; run: Promise<void> } | null>(null);

  useEffect(() => {
    hasMoreRef.current = hasMore;
  }, [hasMore]);

  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);

  const shouldCacheCurrentView = !currentHashtag && !searchQuery && !searchOpen;
  // Mirror the current view-mode in a ref so async callbacks (cache-hit
  // background refresh) can bail out if the user has switched into hashtag
  // or search mode, which does not bump chatTokenRef.
  const viewModeCacheableRef = useRef(shouldCacheCurrentView);
  useEffect(() => {
    viewModeCacheableRef.current = shouldCacheCurrentView;
  }, [shouldCacheCurrentView]);

  useEffect(() => {
    if (prevChatJidRef.current === chatJid) return;
    prevChatJidRef.current = chatJid;
    chatTokenRef.current += 1;
    // Clear stale posts immediately when switching sessions so
    // refreshTimeline (merge-based) never mixes posts from two
    // different chat_jid timelines.
    setPostsState(null);
    postsRef.current = null;
    contiguousThroughIdRef.current = 0;
    lastBeforeIdRef.current = null;
    loadingMoreRef.current = false;
    hasMoreRef.current = false;
    setHasMoreState(false);
    mutationVersionRef.current = 0;
    refreshRequestRef.current += 1;
  }, [chatJid]);

  const cacheCurrentSnapshot = useCallback((nextPosts, nextHasMore) => {
    if (!shouldCacheCurrentView) return;
    cacheTimelineSnapshot(chatJid, {
      posts: Array.isArray(nextPosts) ? nextPosts : [],
      has_more: Boolean(nextHasMore),
      contiguousThroughId: contiguousThroughIdRef.current,
    });
  }, [chatJid, shouldCacheCurrentView]);

  const setTimelineState = useCallback((nextPosts, nextHasMore) => {
    mutationVersionRef.current += 1;
    postsRef.current = Array.isArray(nextPosts) ? nextPosts : [];
    hasMoreRef.current = Boolean(nextHasMore);
    setPostsState(postsRef.current);
    setHasMoreState(hasMoreRef.current);
    cacheCurrentSnapshot(postsRef.current, hasMoreRef.current);
  }, [cacheCurrentSnapshot]);

  const loadPosts = useCallback(async (hashtag = null, isCurrent = () => true) => {
    const token = chatTokenRef.current;
    const mutationVersion = mutationVersionRef.current;
    const requestId = ++refreshRequestRef.current;
    const ownsView = () => isCurrent() && token === chatTokenRef.current && requestId === refreshRequestRef.current;
    try {
      if (hashtag) {
        const result = await getPostsByHashtag(hashtag, 50, 0, chatJid);
        if (!ownsView() || mutationVersion !== mutationVersionRef.current) return;
        mutationVersionRef.current += 1;
        postsRef.current = Array.isArray(result?.posts) ? result.posts : [];
        hasMoreRef.current = false;
        setPostsState(postsRef.current);
        setHasMoreState(false);
        return;
      }

      const applyFreshPayload = (result) => {
        const nextPosts = Array.isArray(result?.posts) ? result.posts : [];
        const nextHasMore = Boolean(result?.has_more);
        contiguousThroughIdRef.current = Math.max(0, ...nextPosts.map(post => Number(post.id) || 0));
        // Keep only saving placeholders without a committed counterpart on this page.
        const saving = (postsRef.current || []).filter(post => post?.data?.local_submission_state === 'saving');
        setTimelineState(dedupePosts([...nextPosts, ...saving]), nextHasMore);
      };

      let prefetchRaced = false;
      if (typeof window !== 'undefined' && (window as any).__PICLAW_INITIAL_TIMELINE__) {
        const early = (window as any).__PICLAW_INITIAL_TIMELINE__;
        delete (window as any).__PICLAW_INITIAL_TIMELINE__;
        const targetJid = String(chatJid || 'web:default').trim() || 'web:default';
        if (early.chatJid === targetJid) {
          const prefetched = early.settled ? early.data : await early.promise;
          if (!ownsView()) return;
          prefetchRaced = mutationVersion !== mutationVersionRef.current;
          if (!prefetchRaced && prefetched && Array.isArray(prefetched.posts)) {
            applyFreshPayload(prefetched);
            return;
          }
        }
      }

      // An SSE row received during the prefetch may have filled the cache
      // without history. Read a fresh page instead of treating it as complete.
      const cached = prefetchRaced ? null : getCachedTimelineSnapshot(chatJid);
      if (cached) {
        contiguousThroughIdRef.current = cached.contiguousThroughId;
        setTimelineState(cached.posts, cached.has_more);
        const backgroundMutationVersion = mutationVersionRef.current;
        void fetchContiguousTimeline(cached.posts, (limit, before) => getTimeline(limit, before, chatJid),
          () => ownsView() && mutationVersionRef.current === backgroundMutationVersion && viewModeCacheableRef.current, cached.contiguousThroughId)
          .then((result) => {
            if (!ownsView() || mutationVersionRef.current !== backgroundMutationVersion) return;
            // Drop the refresh if the user has switched into hashtag/search
            // mode since the request was kicked off — chatTokenRef does not
            // change across in-chat view-mode transitions, so it would not
            // otherwise invalidate this callback.
            if (!viewModeCacheableRef.current) return;
            if (!result) return;
            const freshPosts = Array.isArray(result?.posts) ? result.posts : [];
            const freshHasMore = Boolean(result?.has_more);
            contiguousThroughIdRef.current = Math.max(0, ...freshPosts.map(post => Number(post.id) || 0));
            setTimelineState(freshPosts, freshHasMore);
          })
          .catch((error) => {
            if (!ownsView()) return;
            console.error('Failed to refresh cached timeline:', error);
          });
        return;
      }

      // A late first page must not overwrite SSE edits/deletes, but just
      // discarding it can leave an uncached chat showing only the arrival.
      // Retry the read once; view switches still cancel both attempts.
      for (let attempt = 0; attempt < (prefetchRaced ? 1 : 2) && ownsView(); attempt++) {
        const version = mutationVersionRef.current;
        const result = await getTimeline(50, null, chatJid);
        if (!ownsView()) return;
        if (version !== mutationVersionRef.current) continue;
        applyFreshPayload(result);
        return;
      }
    } catch (error) {
      if (!ownsView()) return;
      console.error('Failed to load posts:', error);
      throw error;
    }
  }, [chatJid, setTimelineState]);

  const refreshTimeline = useCallback(() => {
    const token = chatTokenRef.current;
    const active = refreshFlightRef.current;
    if (active?.token === token && active.requestId === refreshRequestRef.current) return active.run;
    const requestId = ++refreshRequestRef.current;
    const ownsView = () => token === chatTokenRef.current && requestId === refreshRequestRef.current && viewModeCacheableRef.current;
    const run = (async () => {
      try {
        // If a committed SSE change races the request, retry from the new
        // timeline once. Other refresh callers share the whole catch-up.
        for (let attempt = 0; attempt < 2 && ownsView(); attempt++) {
          const mutationVersion = mutationVersionRef.current;
          const isCurrent = () => ownsView() && mutationVersion === mutationVersionRef.current;
          const result = await fetchContiguousTimeline(postsRef.current, (limit, before) => getTimeline(limit, before, chatJid),
            isCurrent, contiguousThroughIdRef.current);
          if (!result || !isCurrent()) continue;
          contiguousThroughIdRef.current = Math.max(0, ...result.posts.map(post => Number(post.id) || 0));
          const rows = reuseUnchangedTimelineRows(postsRef.current, result.posts);
          const nextHasMore = Boolean(result.has_more);
          if (rows !== postsRef.current || nextHasMore !== hasMoreRef.current) setTimelineState(rows, nextHasMore);
          else cacheCurrentSnapshot(rows, nextHasMore);
          return;
        }
      } catch (error) {
        if (ownsView()) console.error('Failed to refresh timeline:', error);
      }
    })().finally(() => {
      if (refreshFlightRef.current?.run === run) refreshFlightRef.current = null;
    });
    refreshFlightRef.current = { token, requestId, run };
    return run;
  }, [cacheCurrentSnapshot, chatJid, setTimelineState]);

  // loadMore reads posts from ref to avoid re-creating on every posts change.
  const loadMore = useCallback(async (options = {}) => {
    const token = chatTokenRef.current;
    const currentPosts = postsRef.current;
    const mutationVersion = mutationVersionRef.current;
    if (!currentPosts || currentPosts.length === 0) return;
    if (loadingMoreRef.current) return;
    const { preserveScroll = true, preserveMode = 'top', allowRepeat = false } = options;
    const applyUpdate = (fn) => {
      if (!preserveScroll) {
        fn();
        return;
      }
      if (preserveMode === 'top') preserveTimelineScrollTop(fn);
      else preserveTimelineScroll(fn);
    };
    let oldestId = Infinity;
    for (let index = 0; index < currentPosts.length; index += 1) {
      const postId = Number(currentPosts[index]?.id);
      if (Number.isFinite(postId) && postId < oldestId) oldestId = postId;
    }
    if (!Number.isFinite(oldestId)) return;
    if (!allowRepeat && lastBeforeIdRef.current === oldestId) return;

    loadingMoreRef.current = true;
    lastBeforeIdRef.current = oldestId;
    try {
      const result = await getTimeline(10, oldestId, chatJid);
      if (token !== chatTokenRef.current) return;
      if (mutationVersion !== mutationVersionRef.current) { lastBeforeIdRef.current = null; return; }
      if (result.posts.length > 0) {
        applyUpdate(() => {
          const nextPosts = dedupePosts([...result.posts, ...(postsRef.current || [])]);
          setTimelineState(nextPosts, result.has_more);
        });
      } else {
        setTimelineState(postsRef.current || [], false);
      }
    } catch (error) {
      if (token !== chatTokenRef.current) return;
      lastBeforeIdRef.current = null;
      console.error('Failed to load more posts:', error);
      throw error;
    } finally {
      if (token === chatTokenRef.current) {
        loadingMoreRef.current = false;
      }
    }
  }, [chatJid, preserveTimelineScroll, preserveTimelineScrollTop, setTimelineState]);

  useEffect(() => {
    loadMoreRef.current = loadMore;
  }, [loadMore]);

  const setPosts = useCallback((updater) => {
    // Invalidate in-flight refreshes synchronously. State updater callbacks may
    // run on a later render, which is too late for view switches and realtime
    // final responses racing an already-resolved timeline request.
    mutationVersionRef.current += 1;
    // Search/context replacement discards the page that proved the prior
    // endpoint. Individual functional SSE edits retain, never advance, it.
    if (typeof updater !== 'function') contiguousThroughIdRef.current = 0;
    setPostsState((prev) => {
      const nextPosts = typeof updater === 'function' ? updater(prev) : updater;
      postsRef.current = nextPosts;
      if (Array.isArray(nextPosts)) {
        // Persist even the empty snapshot: deleting the last visible row must
        // invalidate the prior cached state, otherwise a quick switch-away
        // and back within the TTL would resurrect rows we just removed.
        if (shouldCacheCurrentView) {
          cacheTimelineSnapshot(chatJid, {
            posts: nextPosts,
            has_more: hasMoreRef.current,
            contiguousThroughId: contiguousThroughIdRef.current,
          });
        }
      }
      return nextPosts;
    });
  }, [chatJid, shouldCacheCurrentView]);

  return {
    posts,
    setPosts,
    hasMore,
    setHasMore: setHasMoreState,
    hasMoreRef,
    loadPosts,
    refreshTimeline,
    loadMore,
    loadMoreRef,
    loadingMoreRef,
    lastBeforeIdRef,
  };
}
