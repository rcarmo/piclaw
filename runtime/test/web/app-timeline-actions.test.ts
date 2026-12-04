import { expect, test } from 'bun:test';

import {
  deleteTimelinePost,
  scrollToTimelineMessage,
} from '../../web/src/ui/app-timeline-actions.js';

test('deleteTimelinePost handles direct post deletions and updates removal set', async () => {
  const setPostsCalls: any[] = [];
  const removingSets: Set<string | number>[] = [];
  const loadMoreCalls: any[] = [];

  let removingState = new Set<string | number>();

  await deleteTimelinePost({
    post: { id: 11, data: { thread_id: 11 } },
    posts: [{ id: 11, data: { thread_id: 11 } }],
    currentChatJid: 'web:main',
    deletePost: async () => ({ ids: [11] }),
    preserveTimelineScrollTop: (mutate) => mutate(),
    setPosts: (next) => {
      setPostsCalls.push(next);
    },
    setRemovingPostIds: (next) => {
      removingState = typeof next === 'function' ? next(removingState) : next;
      removingSets.push(new Set(removingState));
    },
    hasMoreRef: { current: true },
    loadMoreRef: { current: (options) => loadMoreCalls.push(options) },
    confirm: () => true,
    scheduleTimeout: (callback) => callback(),
  });

  expect(removingSets[0]).toEqual(new Set([11]));
  expect(removingSets[1]).toEqual(new Set());
  expect(typeof setPostsCalls[0]).toBe('function');
  expect(loadMoreCalls).toEqual([{ preserveScroll: true, preserveMode: 'top' }]);
});

test('deleteTimelinePost retries with reply deletion when backend reports Replies exist', async () => {
  const attempts: Array<[string | number, boolean, string]> = [];

  await deleteTimelinePost({
    post: { id: 99, data: { thread_id: 99 } },
    posts: [{ id: 99, data: { thread_id: 99 } }],
    currentChatJid: 'web:main',
    deletePost: async (postId, deleteReplies, chatJid) => {
      attempts.push([postId, deleteReplies, chatJid]);
      if (!deleteReplies) {
        throw new Error('Replies exist');
      }
      return { ids: [99] };
    },
    preserveTimelineScrollTop: (mutate) => mutate(),
    setPosts: () => undefined,
    setRemovingPostIds: () => undefined,
    hasMoreRef: { current: false },
    loadMoreRef: { current: null },
    confirm: () => true,
    scheduleTimeout: (callback) => callback(),
  });

  expect(attempts).toEqual([
    [99, false, 'web:main'],
    [99, true, 'web:main'],
  ]);
});

test('scrollToTimelineMessage fetches missing rows, appends once, then highlights', async () => {
  const setPostsCalls: any[] = [];
  const highlighted: string[] = [];
  const element = {
    classList: {
      add: () => highlighted.push('add'),
      remove: () => highlighted.push('remove'),
    },
    scrollIntoView: () => highlighted.push('scroll'),
  } as any;

  let lookupCount = 0;

  await scrollToTimelineMessage({
    id: 123,
    currentChatJid: 'web:main',
    targetChatJid: null,
    getThread: async () => ({ thread: [{ id: 123, data: { content: 'hello' } }] }),
    setPosts: (next) => setPostsCalls.push(next),
    getElementById: () => {
      lookupCount += 1;
      return lookupCount > 1 ? element : null;
    },
    scheduleRaf: (callback) => callback(),
    scheduleTimeout: (callback) => callback(),
  });

  expect(typeof setPostsCalls[0]).toBe('function');
  const appended = setPostsCalls[0]([{ id: 1 }]);
  expect(appended).toEqual([{ id: 1 }, { id: 123, data: { content: 'hello' } }]);
  expect(highlighted).toEqual(['scroll', 'add', 'remove']);
});
