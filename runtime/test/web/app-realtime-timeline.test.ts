import { expect, test } from 'bun:test';
import { dedupePosts } from '../../web/src/ui/timeline-utils.js';

import {
  appendUniqueTimelinePost,
  appendAcknowledgedTimelinePost,
  isMainTimelineView,
  removeTimelinePostsByIds,
  replaceTimelinePostById,
  shouldAppendRealtimeTimelinePost,
  shouldMutateInteractionTimeline,
} from '../../web/src/ui/app-realtime-timeline.js';

test('isMainTimelineView only returns true when hashtag/search filters are inactive', () => {
  expect(isMainTimelineView({ currentHashtag: null, searchQuery: '', searchOpen: false })).toBe(true);
  expect(isMainTimelineView({ currentHashtag: '#foo', searchQuery: '', searchOpen: false })).toBe(false);
  expect(isMainTimelineView({ currentHashtag: null, searchQuery: 'hello', searchOpen: false })).toBe(false);
  expect(isMainTimelineView({ currentHashtag: null, searchQuery: '', searchOpen: true })).toBe(false);
});

test('shouldAppendRealtimeTimelinePost gates append events by event type, chat, and view mode', () => {
  expect(shouldAppendRealtimeTimelinePost('new_post', true, true)).toBe(true);
  expect(shouldAppendRealtimeTimelinePost('new_reply', true, true)).toBe(true);
  expect(shouldAppendRealtimeTimelinePost('agent_response', true, true)).toBe(true);
  expect(shouldAppendRealtimeTimelinePost('interaction_updated', true, true)).toBe(false);
  expect(shouldAppendRealtimeTimelinePost('new_post', false, true)).toBe(false);
  expect(shouldAppendRealtimeTimelinePost('new_post', true, false)).toBe(false);
});

test('shouldMutateInteractionTimeline only allows mutations on the current chat main timeline', () => {
  expect(shouldMutateInteractionTimeline(true, true)).toBe(true);
  expect(shouldMutateInteractionTimeline(false, true)).toBe(false);
  expect(shouldMutateInteractionTimeline(true, false)).toBe(false);
});

test('appendUniqueTimelinePost appends once and preserves identity on duplicate ids', () => {
  const source = [{ id: 1, text: 'a' }];
  const appended = appendUniqueTimelinePost(source, { id: 2, text: 'b' });
  expect(appended).toEqual([{ id: 1, text: 'a' }, { id: 2, text: 'b' }]);

  const duplicate = appendUniqueTimelinePost(source, { id: 1, text: 'duplicate' });
  expect(duplicate).toBe(source);

  expect(appendUniqueTimelinePost(null, { id: 3, text: 'c' })).toEqual([{ id: 3, text: 'c' }]);
});

test('replaceTimelinePostById and removeTimelinePostsByIds preserve no-op identity', () => {
  const source = [{ id: 1, text: 'a' }, { id: 2, text: 'b' }];

  const replaced = replaceTimelinePostById(source, { id: 2, text: 'updated' });
  expect(replaced).toEqual([{ id: 1, text: 'a' }, { id: 2, text: 'updated' }]);

  const missing = replaceTimelinePostById(source, { id: 9, text: 'missing' });
  expect(missing).toBe(source);

  const removed = removeTimelinePostsByIds(source, [1]);
  expect(removed).toEqual([{ id: 2, text: 'b' }]);

  const noIds = removeTimelinePostsByIds(source, []);
  expect(noIds).toBe(source);
  const noMatch = removeTimelinePostsByIds(source, [9]);
  expect(noMatch).toBe(source);
});

test('HTTP acknowledged rows appear immediately and dedupe against earlier/later SSE', () => {
  const post={id:41,chat_jid:'web:a',data:{content:'accepted'}};
  const response={user_message:post};
  const first=appendAcknowledgedTimelinePost([],response,'web:a',{});
  expect(first).toEqual([post]);
  expect(appendUniqueTimelinePost(first,post)).toBe(first);
  const sseFirst=[post];
  expect(appendAcknowledgedTimelinePost(sseFirst,response,'web:a',{})).toBe(sseFirst);
});

test('optimistic rows are replaced by the durable response and removed on failure or queueing', () => {
  const local={id:-1,chat_jid:'web:a',data:{content:'draft',client_submission_id:'local-1',local_submission_state:'saving'}};
  const stored={id:41,chat_jid:'web:a',data:{content:'draft'}};
  expect(appendAcknowledgedTimelinePost([local],{optimistic:true,client_submission_id:'local-1',user_message:local},'web:a',{})).toEqual([local]);
  expect(appendAcknowledgedTimelinePost([local],{client_submission_id:'local-1',user_message:stored},'web:a',{})).toEqual([stored]);
  expect(appendAcknowledgedTimelinePost([local],{optimistic_failed:true,client_submission_id:'local-1'},'web:a',{})).toEqual([]);
  expect(appendAcknowledgedTimelinePost([local],{queued:'followup',client_submission_id:'local-1'},'web:a',{})).toEqual([]);
  expect(appendAcknowledgedTimelinePost([local],{admission:'pending',client_submission_id:'local-1',user_message:stored},'web:a',{},id=>id===41)).toEqual([]);
});

test('only the correlated saving row settles on SSE or page read, not another message with the same text', () => {
  const local = { id: -1, chat_jid: 'web:a', data: { content: 'same', client_submission_id: 'a', local_submission_state: 'saving' } };
  const stored = { id: 41, chat_jid: 'web:a', data: { content: 'changed by server preparation', client_submission_id: 'a' } };
  const unrelated = { ...local, id: -2, data: { ...local.data, client_submission_id: 'b' } };
  const otherChat = { ...local, id: -3, chat_jid: 'web:b' };
  const sameText = { ...stored, id: 42, data: { content: 'same', client_submission_id: 'c' } };
  const secondCommitted = { ...stored, id: 43 };
  expect(appendUniqueTimelinePost([sameText, local, unrelated, otherChat], stored)).toEqual([sameText, unrelated, otherChat, stored]);
  expect(appendUniqueTimelinePost([stored], local)).toEqual([stored]);
  expect(dedupePosts([stored, local, sameText, otherChat, unrelated, secondCommitted])).toEqual([stored, sameText, otherChat, unrelated, secondCommitted]);
  expect(appendAcknowledgedTimelinePost([stored, local, otherChat], { client_submission_id: 'a', optimistic_failed: true }, 'web:a', {})).toEqual([stored, otherChat]);
});

test('acknowledgements do not contaminate another chat, filtered view or queued intent', () => {
  const existing=[{id:1}];
  const response={user_message:{id:41,chat_jid:'web:a'}};
  expect(appendAcknowledgedTimelinePost(existing,response,'web:b',{})).toBe(existing);
  for(const view of [{searchQuery:'needle'},{searchOpen:true},{currentHashtag:'topic'}])expect(appendAcknowledgedTimelinePost(existing,response,'web:a',view)).toBe(existing);
  for(const extra of [{queued:'followup'},{queued:'steer'},{ui_only:true}])expect(appendAcknowledgedTimelinePost(existing,{...response,...extra},'web:a',{})).toBe(existing);
  for(const id of [null,0,-1,'41',NaN])expect(appendAcknowledgedTimelinePost(existing,{user_message:{id,chat_jid:'web:a'}},'web:a',{})).toBe(existing);
});

test('late A2UI snapshots cannot roll back a newer revision or restore a deleted surface', () => {
  const make = (revision: number, type = 'a2ui_surface') => ({ id: 7, data: { content_blocks: [{ type, revision }] } });
  const active = [make(2)];
  expect(replaceTimelinePostById(active, make(1))).toBe(active);
  const deleted = make(3, 'a2ui_surface_removed');
  const latest = replaceTimelinePostById(active, deleted)!;
  expect(latest).toEqual([deleted]);
  expect(replaceTimelinePostById(latest, make(2))).toBe(latest);
  expect(replaceTimelinePostById(latest, { id: 7, data: {content_blocks:[]} })).toBe(latest);
});
