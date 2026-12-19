import { StorageRequestError } from '@earendil-works/pi-durable';
import { realpathSync } from 'node:fs';

export const readCommittedEntryPage = Symbol.for('piclaw.durable.read-entry-page.v1');

export type EntryPageRow = { entry: unknown; raw_bytes?: number };
export type EntryPageRequest =
  | { type: 'read'; file: string; identity: string; sql: string; params: number[] }
  | { type: 'close' };
export type EntryPageResponse =
  | { type: 'page'; rows: EntryPageRow[] }
  | { type: 'read-error'; code?: string }
  | { type: 'closed' }
  | { type: 'close-error' };

/** One worker and one in-flight page per owned application SQLite adapter.
 * The adapter's existing line serialises committed reads and joins them at close. */
export class SqliteEntryReader {
  private readonly worker: Worker;
  private readonly file: string;
  private pending?: ReturnType<typeof Promise.withResolvers<EntryPageRow[]>> & { expired: boolean };
  private readonly closed = Promise.withResolvers<void>();
  private closing = false;
  private acknowledged = false;
  private failure?: Error;
  private readFailure?: Error;

  constructor(path: string, private readonly identity: string) {
    this.file = realpathSync(path);
    this.worker = new Worker(new URL('./sqlite-entry-reader-worker.ts', import.meta.url).href, { smol: true });
    // Cleanup failure also matters when the worker dies while idle.
    void this.closed.promise.catch(() => {});
    this.worker.addEventListener('message', (event: MessageEvent<EntryPageResponse>) => {
      const message = event.data;
      if (message.type === 'closed' && this.closing && !this.pending) {
        this.acknowledged = true;
        this.closed.resolve();
        this.worker.terminate(); // The worker has confirmed SQLite teardown.
      } else if (message.type === 'close-error' && this.closing) {
        this.fail(new Error('Committed entry reader SQLite cleanup failed'));
      } else if (message.type === 'page' || message.type === 'read-error') {
        const pending = this.pending;
        this.pending = undefined;
        if (pending) {
          if (message.type === 'page') {
            if (!pending.expired) pending.resolve(message.rows);
          } else {
            const error = Object.assign(new Error('Committed entry page read failed'), { code: message.code });
            if (pending.expired) {
              // The request has already failed, but a real storage error is
              // still fatal on the next read. Leave close able to join SQLite.
              this.readFailure = error;
            } else pending.reject(error);
          }
        } else if (!this.closing) this.fail(new Error('Unexpected committed entry reader response'));
      } else this.fail(new Error('Unexpected committed entry reader response'));
    });
    this.worker.addEventListener('error', event => {
      event.preventDefault();
      this.fail(new Error('Committed entry reader worker failed'));
    });
    this.worker.addEventListener('close', () => {
      if (!this.acknowledged) this.fail(new Error('Committed entry reader exited without confirmed SQLite cleanup'));
    });
  }

  private fail(error: Error): void {
    this.failure ??= error;
    this.pending?.reject(this.failure);
    this.pending = undefined;
    this.closed.reject(this.failure);
  }

  read(sql: string, params: number[]): Promise<EntryPageRow[]> {
    if (this.failure ?? this.readFailure) return Promise.reject(this.failure ?? this.readFailure);
    if (this.closing) return Promise.reject(new Error('Committed entry reader is not available'));
    if (this.pending) return Promise.reject(new StorageRequestError('Previous committed entry page is still finishing'));
    const pending: NonNullable<SqliteEntryReader['pending']> = { ...Promise.withResolvers<EntryPageRow[]>(), expired: false };
    this.pending = pending;
    const timer = setTimeout(() => {
      // Only this read exceeded its deadline. SQLite is still owned by the
      // worker; drain its result without admitting a second read or retrying.
      pending.expired = true;
      pending.reject(new StorageRequestError('Committed entry page exceeded its read deadline'));
    }, 30_000);
    void pending.promise.then(() => clearTimeout(timer), () => clearTimeout(timer));
    try { this.worker.postMessage({ type: 'read', file: this.file, identity: this.identity, sql, params } satisfies EntryPageRequest); }
    catch (error) { this.pending = undefined; pending.reject(error); }
    return pending.promise;
  }

  close(): Promise<void> {
    if (!this.closing && !this.failure) {
      this.closing = true;
      const timer = setTimeout(() => this.fail(new Error('Committed entry reader did not confirm SQLite cleanup')), 5000);
      void this.closed.promise.then(() => clearTimeout(timer), () => clearTimeout(timer));
      try { this.worker.postMessage({ type: 'close' } satisfies EntryPageRequest); }
      catch { this.fail(new Error('Committed entry reader could not request SQLite cleanup')); }
    }
    return this.closed.promise;
  }
}
