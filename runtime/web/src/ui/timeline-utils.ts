type SubmissionPost = { chat_jid?: unknown; data?: unknown };

export function isSavingTimelinePost(post: SubmissionPost | null | undefined): boolean {
  return (post?.data as { local_submission_state?: unknown } | undefined)?.local_submission_state === 'saving';
}

export function timelineSubmissionKey(post: SubmissionPost | null | undefined): string | undefined {
  const id = (post?.data as { client_submission_id?: unknown } | undefined)?.client_submission_id;
  return typeof id === 'string' && id && typeof post?.chat_jid === 'string' && post.chat_jid
    ? `${post.chat_jid}\0${id}` : undefined;
}

export const dedupePosts = (items) => {
  const seen = new Set();
  const committed = new Set<string>();
  for (const post of items || []) {
    if (isSavingTimelinePost(post)) continue;
    const key = timelineSubmissionKey(post);
    if (key) committed.add(key);
  }
  return (items || []).filter((post) => {
    if (!post || seen.has(post.id)) return false;
    const key = timelineSubmissionKey(post);
    if (key && isSavingTimelinePost(post) && committed.has(key)) return false;
    seen.add(post.id);
    return true;
  });
};
