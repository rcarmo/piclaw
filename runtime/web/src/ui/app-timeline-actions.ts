type StateSetter<T> = (next: T | ((prev: T) => T)) => void;

export interface DeleteTimelinePostOptions {
  post: any;
  posts: any[] | null | undefined;
  currentChatJid: string;
  deletePost: (postId: string | number, deleteReplies: boolean, chatJid: string) => Promise<{ ids?: Array<string | number> }>;
  preserveTimelineScrollTop: (mutate: () => void) => void;
  setPosts: StateSetter<any[] | null>;
  setRemovingPostIds: StateSetter<Set<string | number>>;
  hasMoreRef: { current: boolean };
  loadMoreRef: { current: ((options?: Record<string, unknown>) => void) | null };
  confirm?: (message: string) => boolean;
  showAlert?: (message: string) => void;
  scheduleTimeout?: (callback: () => void, delayMs: number) => void;
}

/** Delete a timeline post (optionally with replies), preserving scroll while animating row removal. */
export async function deleteTimelinePost(options: DeleteTimelinePostOptions): Promise<void> {
  const {
    post,
    posts,
    currentChatJid,
    deletePost,
    preserveTimelineScrollTop,
    setPosts,
    setRemovingPostIds,
    hasMoreRef,
    loadMoreRef,
    confirm = (message) => window.confirm(message),
    showAlert = (message) => alert(message),
    scheduleTimeout = (callback, delayMs) => {
      setTimeout(callback, delayMs);
    },
  } = options;

  if (!post) return;

  const postId = post.id;
  const targetChatJid = typeof post?.chat_jid === 'string' && post.chat_jid.trim()
    ? post.chat_jid.trim()
    : currentChatJid;

  const replyCount = posts?.filter((item) => item?.data?.thread_id === postId && item?.id !== postId).length || 0;
  if (replyCount > 0) {
    const confirmed = confirm(`Delete this message and its ${replyCount} replies?`);
    if (!confirmed) return;
  }

  const scheduleRemoval = (ids: Array<string | number>) => {
    if (!ids.length) return;

    setRemovingPostIds((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });

    scheduleTimeout(() => {
      preserveTimelineScrollTop(() => {
        setPosts((prev) => (prev ? prev.filter((item) => !ids.includes(item.id)) : prev));
      });
      setRemovingPostIds((prev) => {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      });
      if (hasMoreRef.current) {
        loadMoreRef.current?.({ preserveScroll: true, preserveMode: 'top' });
      }
    }, 180);
  };

  try {
    const result = await deletePost(postId, replyCount > 0, targetChatJid);
    if (result?.ids?.length) {
      scheduleRemoval(result.ids);
    }
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : String(error || '');
    if (replyCount === 0 && errorMessage.includes('Replies exist')) {
      const confirmed = confirm('Delete this message and its replies?');
      if (!confirmed) return;
      const result = await deletePost(postId, true, targetChatJid);
      if (result?.ids?.length) {
        scheduleRemoval(result.ids);
      }
      return;
    }
    console.error('Failed to delete post:', error);
    showAlert(`Failed to delete message: ${errorMessage}`);
  }
}

export interface ScrollToTimelineMessageOptions {
  id: string | number;
  targetChatJid?: string | null;
  currentChatJid: string;
  getThread: (id: string | number, chatJid: string) => Promise<{ thread?: any[] }>;
  setPosts: StateSetter<any[] | null>;
  getElementById?: (id: string) => HTMLElement | null;
  scheduleRaf?: (callback: () => void) => void;
  scheduleTimeout?: (callback: () => void, delayMs: number) => void;
  requestReveal?: (id: string | number) => void;
}

/** Scroll/highlight a message row, fetching it first when missing from the DOM/timeline. */
export async function scrollToTimelineMessage(options: ScrollToTimelineMessageOptions): Promise<void> {
  const {
    id,
    targetChatJid,
    currentChatJid,
    getThread,
    setPosts,
    getElementById = (value) => document.getElementById(value),
    scheduleRaf = (callback) => requestAnimationFrame(callback),
    scheduleTimeout = (callback, delayMs) => {
      setTimeout(callback, delayMs);
    },
    requestReveal = (value) => {
      if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
        window.dispatchEvent(new CustomEvent('piclaw:reveal-timeline-post', { detail: { id: value } }));
      }
    },
  } = options;

  const highlight = (el: HTMLElement) => {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('post-highlight');
    scheduleTimeout(() => el.classList.remove('post-highlight'), 2000);
  };

  requestReveal(id);
  const existing = getElementById(`post-${id}`);
  if (existing) {
    highlight(existing);
    return;
  }

  try {
    const resolvedChatJid = typeof targetChatJid === 'string' && targetChatJid.trim()
      ? targetChatJid.trim()
      : currentChatJid;
    const result = await getThread(id, resolvedChatJid);
    const message = result?.thread?.[0];
    if (!message) return;

    setPosts((prev) => {
      if (!prev) return [message];
      if (prev.some((item) => item.id === message.id)) return prev;
      return [...prev, message];
    });

    scheduleRaf(() => {
      scheduleTimeout(() => {
        const element = getElementById(`post-${id}`);
        if (element) {
          highlight(element);
        }
      }, 50);
    });
  } catch (error) {
    console.error('[scrollToMessage] Failed to fetch message', id, error);
  }
}
