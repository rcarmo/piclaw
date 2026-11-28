import Database, { constants } from "bun:sqlite";
import { statSync } from "node:fs";
import { isAsyncFunction, isPromise } from "node:util/types";
import { captureHostDatabaseBinding, getDatabaseBinding, getDb } from "./connection.js";
import { isSqliteContention } from "./sqlite-async-admission.js";
import { openSqliteRole } from "./sqlite-role-policy.js";

export const MAX_ONLINE_INCREMENTAL_VACUUM_PAGES = 128;
const DEFAULT_ONLINE_INCREMENTAL_VACUUM_PAGES = 32;

export interface SqlitePageSnapshot {
  databasePages: number;
  freelistPages: number;
  /** File-size observations only; WAL mode does not make a main-file delta causal. */
  mainBytes: number;
  walBytes: number;
}

export interface SqliteIncrementalVacuumReceipt {
  status: "completed" | "writer-blocked";
  maxPages: number;
  pageSize: number;
  before: SqlitePageSnapshot;
  after: SqlitePageSnapshot;
  reclaimedPages: number;
  logicalBytesReclaimed: number;
  /** The operation committed, but releasing its maintenance handle failed. */
  cleanupWarning?: string;
}

export class SqliteVacuumOutcomeUnknown extends Error {
  constructor(cause: unknown) {
    super("Online vacuum commit outcome is unknown; do not retry automatically.", { cause });
  }
}

export interface BoundOnlineIncrementalVacuumOptions {
  databasePath: string;
  expectedIdentity: string;
  maxPages?: number;
  /** Must be synchronous; it is rechecked while the writer transaction is held. */
  authorize: () => void;
  /** Revalidates the captured host/database binding without waiting for a writer. */
  assertBinding?: () => void;
}

function identity(path: string): string {
  const file = statSync(path);
  return `${file.dev}:${file.ino}`;
}

function bytes(path: string): number {
  try { return statSync(path).size; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw error;
  }
}

function checkedPageLimit(value = DEFAULT_ONLINE_INCREMENTAL_VACUUM_PAGES): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > MAX_ONLINE_INCREMENTAL_VACUUM_PAGES)
    throw new RangeError(`Online incremental vacuum pages must be between 1 and ${MAX_ONLINE_INCREMENTAL_VACUUM_PAGES}.`);
  return value;
}

function callSynchronous(callback: () => void, description: string): void {
  const result: unknown = callback();
  if (isPromise(result)) void Promise.prototype.catch.call(result, () => {});
  if (result !== null && (typeof result === "object" || typeof result === "function") &&
    typeof (result as { then?: unknown }).then === "function")
    throw new TypeError(`${description} callback must be synchronous`);
}

function snapshot(database: Database, path: string): SqlitePageSnapshot {
  return {
    databasePages: Number((database.query("PRAGMA page_count").get() as { page_count: number }).page_count),
    freelistPages: Number((database.query("PRAGMA freelist_count").get() as { freelist_count: number }).freelist_count),
    mainBytes: bytes(path),
    walBytes: bytes(`${path}-wal`),
  };
}

function assertDescriptor(database: Database, path: string, expectedIdentity: string): void {
  const moved = new Int32Array(2);
  if (database.fileControl("main", constants.SQLITE_FCNTL_HAS_MOVED, moved) !== 0 || moved[0] !== 0 || identity(path) !== expectedIdentity)
    throw Error("SQLite database identity changed during online vacuum.");
}

/**
 * Run one small, synchronous incremental-vacuum transaction on an exactly
 * identified WAL database. Writer acquisition is attempted exactly once with
 * busy_timeout=0. The logical before/after bounds are measured inside the same
 * IMMEDIATE transaction, and authority plus identity are checked before COMMIT.
 * No checkpoint is performed: normal checkpointing later exposes physical
 * shrinkage. Any main/WAL sizes in the receipt are observations only.
 */
export function runBoundOnlineIncrementalVacuum(options: BoundOnlineIncrementalVacuumOptions): SqliteIncrementalVacuumReceipt {
  const { databasePath, expectedIdentity, authorize, assertBinding } = options;
  if (isAsyncFunction(authorize)) throw new TypeError("Online vacuum authorize callback must be synchronous");
  if (assertBinding !== undefined && isAsyncFunction(assertBinding))
    throw new TypeError("Online vacuum assertBinding callback must be synchronous");
  const maxPages = checkedPageLimit(options.maxPages);
  if (!/^\d+:\d+$/.test(expectedIdentity)) throw new TypeError("A captured SQLite file identity is required.");
  const assertAuthority = () => {
    callSynchronous(authorize, "Online vacuum authorize");
    if (assertBinding !== undefined) callSynchronous(assertBinding, "Online vacuum assertBinding");
    if (identity(databasePath) !== expectedIdentity) throw Error("SQLite database identity changed before online vacuum.");
  };
  assertAuthority();

  const database = openSqliteRole(databasePath, {
    role: "maintenance-writer",
    expectedIdentity,
    expectedPath: databasePath,
    zfs: false,
    assertOwner: assertAuthority,
  });
  let closeAttempted = false;
  const close = () => {
    closeAttempted = true;
    database.close();
  };
  const rollback = (failure: unknown): never => {
    if (!database.inTransaction) throw failure;
    try { database.exec("ROLLBACK"); }
    catch (rollbackFailure) {
      throw new AggregateError([failure, rollbackFailure], "Online incremental vacuum rollback failed.");
    }
    throw failure;
  };
  try {
    const pageSize = Number((database.query("PRAGMA page_size").get() as { page_size: number }).page_size);
    try {
      database.exec("BEGIN IMMEDIATE");
    } catch (error) {
      if (!isSqliteContention(error)) throw error;
      const observation = snapshot(database, databasePath);
      close();
      return {
        status: "writer-blocked", maxPages, pageSize,
        before: observation, after: observation,
        reclaimedPages: 0, logicalBytesReclaimed: 0,
      };
    }

    const precommit = (() => {
      try {
        assertAuthority();
        assertDescriptor(database, databasePath, expectedIdentity);
        if ((database.query("PRAGMA auto_vacuum").get() as { auto_vacuum: number }).auto_vacuum !== 2)
          throw Error("Online incremental vacuum requires an existing auto_vacuum=INCREMENTAL database; no mode migration is performed");
        const before = snapshot(database, databasePath);
        // Bun/SQLite may expose PRAGMA rows lazily. Drain the statement before
        // inspecting the resulting page counts.
        database.query(`PRAGMA incremental_vacuum(${maxPages})`).all();
        const after = snapshot(database, databasePath);
        const reclaimedPages = before.databasePages - after.databasePages;
        if (reclaimedPages < 0 || reclaimedPages > maxPages)
          throw Error("Online incremental vacuum exceeded its page bound.");
        assertAuthority();
        assertDescriptor(database, databasePath, expectedIdentity);
        return { before, after, reclaimedPages };
      } catch (error) {
        return rollback(error);
      }
    })();
    const { before, after, reclaimedPages } = precommit;

    // COMMIT is a separate attempt boundary: a close failure after this point
    // cannot turn a known commit into a failed or rolled-back vacuum.
    try {
      database.exec("COMMIT");
    } catch (error) {
      if (!database.inTransaction) throw new SqliteVacuumOutcomeUnknown(error);
      rollback(error);
    }

    const receipt: SqliteIncrementalVacuumReceipt = {
      status: "completed", maxPages, pageSize, before, after,
      reclaimedPages, logicalBytesReclaimed: reclaimedPages * pageSize,
    };
    try {
      close();
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      receipt.cleanupWarning = `Online incremental vacuum committed, but its database handle could not be closed: ${detail}`;
    }
    return receipt;
  } finally {
    if (!closeAttempted) database.close();
  }
}

/** Bound the live host singleton and run one online reclamation slice. */
export function reclaimOnlineDatabasePages(maxPages: number | undefined, authorize: () => void): SqliteIncrementalVacuumReceipt {
  const database = getDb();
  const binding = getDatabaseBinding();
  if (!binding) throw Error("Online vacuum requires an initialized file-backed host database.");
  const assertBinding = captureHostDatabaseBinding(database);
  return runBoundOnlineIncrementalVacuum({ databasePath: binding.path, expectedIdentity: binding.identity, maxPages, authorize, assertBinding });
}
