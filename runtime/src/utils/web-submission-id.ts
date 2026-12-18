const CLIENT_SUBMISSION_ID = /^[0-9a-f]{32}$/;

/** A browser correlation hint, not an idempotency key or a source ID. */
export function readClientSubmissionId(value: unknown): string | undefined {
  return typeof value === 'string' && CLIENT_SUBMISSION_ID.test(value) ? value : undefined;
}
