import { useCallback, useMemo } from '../vendor/preact-htm.js';
import { deleteTimelinePost } from './app-timeline-actions.js';
import type { TimelineSearchRequest, TimelineSearchFilters } from './app-boot-load-orchestration.js';

type StateSetter<T> = (next: T | ((prev: T) => T)) => void;

export function isMainTimelineViewState(options: {
  currentHashtag: string | null;
  searchQuery: string | null;
  searchOpen: boolean;
}): boolean {
  const { currentHashtag, searchQuery, searchOpen } = options;
  return !currentHashtag && !searchQuery && !searchOpen;
}

interface UseTimelineViewActionsOptions {
  currentHashtag: string | null;
  searchQuery: string | null;
  searchRequest: TimelineSearchRequest | null;
  searchOpen: boolean;
  searchScope: string;
  currentChatJid: string;
  posts: any[] | null;
  setCurrentHashtag: (value: string | null) => void;
  setSearchRequest: (value: TimelineSearchRequest | null) => void;
  setSearchOpen: (open: boolean) => void;
  setSearchScope: (scope: string) => void;
  setPosts: StateSetter<any[] | null>;
  setHasMore: (next: boolean) => void;
  preserveTimelineScrollTop: (mutate: () => void) => void;
  setRemovingPostIds: StateSetter<Set<string | number>>;
  deletePost: (postId: string | number, deleteReplies: boolean, chatJid: string) => Promise<{ ids?: Array<string | number> }>;
  hasMoreRef: { current: boolean };
  loadMoreRef: { current: ((options?: Record<string, unknown>) => void) | null };
}

export function useTimelineViewActions(options: UseTimelineViewActionsOptions) {
  const {
    currentHashtag,
    searchQuery,
    searchRequest,
    searchOpen,
    searchScope,
    currentChatJid,
    posts,
    setCurrentHashtag,
    setSearchRequest,
    setSearchOpen,
    setSearchScope,
    setPosts,
    setHasMore,
    preserveTimelineScrollTop,
    setRemovingPostIds,
    deletePost,
    hasMoreRef,
    loadMoreRef,
  } = options;

  const handleHashtagClick = useCallback((hashtag: string) => {
    if (hashtag === currentHashtag && !searchOpen && !searchQuery) return;
    setPosts(null);
    setSearchOpen(false);
    setSearchRequest(null);
    setCurrentHashtag(hashtag);
  }, [currentHashtag, searchOpen, searchQuery, setCurrentHashtag, setPosts, setSearchOpen, setSearchRequest]);

  const handleBackToTimeline = useCallback(() => {
    if (!currentHashtag && !searchOpen && !searchQuery) return;
    setPosts(null);
    setCurrentHashtag(null);
    setSearchRequest(null);
    setSearchOpen(false);
  }, [currentHashtag, searchOpen, searchQuery, setCurrentHashtag, setPosts, setSearchOpen, setSearchRequest]);

  // Commit inputs once. The view lifecycle owns requests and result writes.
  const handleSearch = useCallback((query: unknown, scope = searchScope, filters?: TimelineSearchFilters) => {
    const trimmed = typeof query === 'string' ? query.trim() : '';
    if (!trimmed) return;
    const normalizedScope = scope === 'root' || scope === 'all' ? scope : 'current';
    if (posts === null && searchRequest?.query === trimmed && searchScope === normalizedScope
        && !!searchRequest.filters?.images === !!filters?.images
        && !!searchRequest.filters?.attachments === !!filters?.attachments) return;
    setPosts(null);
    setHasMore(false);
    setCurrentHashtag(null);
    setSearchScope(normalizedScope);
    setSearchRequest({ query: trimmed, filters });
  }, [posts, searchRequest, searchScope, setCurrentHashtag, setHasMore, setPosts, setSearchRequest, setSearchScope]);

  const handleSearchScopeChange = useCallback((newScope: string) => {
    if (newScope === searchScope) return;
    if (searchQuery) setPosts(null);
    setSearchScope(newScope);
  }, [searchQuery, searchScope, setPosts, setSearchScope]);

  const enterSearchMode = useCallback(() => {
    if (searchOpen) return;
    setPosts(null);
    setSearchOpen(true);
    setSearchRequest(null);
    setCurrentHashtag(null);
    setSearchScope('current');
  }, [searchOpen, setCurrentHashtag, setPosts, setSearchOpen, setSearchRequest, setSearchScope]);

  const isMainTimelineView = useMemo(() => isMainTimelineViewState({
    currentHashtag,
    searchQuery,
    searchOpen,
  }), [currentHashtag, searchOpen, searchQuery]);

  const handleDeletePost = useCallback(async (post: any) => {
    await deleteTimelinePost({
      post,
      posts,
      currentChatJid,
      deletePost,
      preserveTimelineScrollTop,
      setPosts,
      setRemovingPostIds,
      hasMoreRef,
      loadMoreRef,
    });
  }, [currentChatJid, deletePost, hasMoreRef, loadMoreRef, posts, preserveTimelineScrollTop, setPosts, setRemovingPostIds]);

  return {
    handleHashtagClick,
    handleBackToTimeline,
    handleSearch,
    handleSearchScopeChange,
    enterSearchMode,
    exitSearchMode: handleBackToTimeline,
    isMainTimelineView,
    handleDeletePost,
  };
}
