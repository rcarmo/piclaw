import { Database } from "bun:sqlite";
import { expect, spyOn, test } from "bun:test";
import { renameSync, statSync } from "node:fs";
import { join } from "node:path";
import { createTempWorkspace } from "../helpers.js";
import { openSqliteRole } from "../../src/db/sqlite-role-policy.js";
import { MAX_ONLINE_INCREMENTAL_VACUUM_PAGES, runBoundOnlineIncrementalVacuum, SqliteVacuumOutcomeUnknown } from "../../src/db/sqlite-incremental-vacuum.js";

const identity = (path: string) => { const value = statSync(path); return `${value.dev}:${value.ino}`; };
const pageCount = (database: Database) => Number((database.query("PRAGMA page_count").get() as { page_count: number }).page_count);
const freelist = (database: Database) => Number((database.query("PRAGMA freelist_count").get() as { freelist_count: number }).freelist_count);

function fixture(name: string): { path: string; database: Database; cleanup: () => void } {
  const workspace = createTempWorkspace(name);
  const path = join(workspace.base, "sessions.db");
  const database = openSqliteRole(path, { role: "root", zfs: false });
  try {
    database.exec(`
      CREATE TABLE retained(rowid INTEGER PRIMARY KEY, payload BLOB NOT NULL);
      BEGIN IMMEDIATE;
    `);
    const insert = database.prepare("INSERT INTO retained(payload) VALUES(randomblob(2400))");
    for (let index = 0; index < 240; index++) insert.run();
    database.exec("COMMIT; PRAGMA wal_checkpoint(TRUNCATE)");
    database.exec("DELETE FROM retained WHERE rowid % 60 != 0; PRAGMA wal_checkpoint(PASSIVE)");
    // This fixture must represent real multi-page reclamation, not a no-op or
    // an implementation-dependent one-page free tail.
    expect(freelist(database)).toBeGreaterThan(2);
    return { path, database, cleanup: () => { database.close(); workspace.cleanup(); } };
  } catch (error) { database.close(); workspace.cleanup(); throw error; }
}

function opts(path: string, authorize: () => void = () => {}, maxPages?: number) {
  return { databasePath: path, expectedIdentity: identity(path), authorize, maxPages };
}

test("online vacuum drains incremental PRAGMA, bounds a multi-page commit, preserves rowids, and checkpoints later physical shrink", () => {
  const value = fixture("sqlite-online-vacuum-");
  try {
    const rowsBefore = value.database.query("SELECT rowid FROM retained ORDER BY rowid").all();
    const mainBefore = statSync(value.path).size;
    const receipt = runBoundOnlineIncrementalVacuum(opts(value.path, () => {}, 32));
    expect(receipt.status).toBe("completed");
    expect(receipt.reclaimedPages).toBeGreaterThan(1);
    expect(receipt.reclaimedPages).toBeLessThanOrEqual(32);
    expect(receipt.logicalBytesReclaimed).toBe(receipt.reclaimedPages * receipt.pageSize);
    expect(receipt.before.databasePages - receipt.after.databasePages).toBe(receipt.reclaimedPages);
    expect(receipt.before.mainBytes).toBeGreaterThan(0);
    expect(receipt.after.walBytes).toBeGreaterThan(0);
    expect(value.database.query("SELECT rowid FROM retained ORDER BY rowid").all()).toEqual(rowsBefore);
    // Incremental vacuum changes logical allocation first; the operation must
    // not force a checkpoint merely to manufacture a physical-size receipt.
    expect(statSync(value.path).size).toBe(mainBefore);
    value.database.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    expect(statSync(value.path).size).toBeLessThan(mainBefore);
    expect(statSync(value.path).size).toBe(receipt.after.databasePages * receipt.pageSize);
  } finally { value.cleanup(); }
});

test("held writer is reported once without waiting or retrying", () => {
  const value = fixture("sqlite-online-vacuum-blocked-");
  value.database.exec("BEGIN IMMEDIATE");
  try {
    const started = performance.now();
    const receipt = runBoundOnlineIncrementalVacuum(opts(value.path));
    expect(receipt.status).toBe("writer-blocked");
    expect(receipt.reclaimedPages).toBe(0);
    expect(receipt.logicalBytesReclaimed).toBe(0);
    expect(performance.now() - started).toBeLessThan(500);
    expect(receipt.before).toEqual(receipt.after);
  } finally {
    value.database.exec("ROLLBACK");
    value.cleanup();
  }
});

test("a close failure after COMMIT returns a completed receipt with a cleanup warning and is not retried", () => {
  const value = fixture("sqlite-online-vacuum-close-");
  const originalClose = Database.prototype.close;
  let maintenanceDatabase: Database | undefined;
  let closeAttempts = 0;
  const close = spyOn(Database.prototype, "close").mockImplementation(function(this: Database) {
    if (this !== value.database) {
      maintenanceDatabase = this;
      closeAttempts += 1;
      if (closeAttempts === 1) throw Error("injected close failure");
    }
    return originalClose.call(this);
  });
  try {
    const before = pageCount(value.database);
    const receipt = runBoundOnlineIncrementalVacuum(opts(value.path));
    expect(receipt.status).toBe("completed");
    expect(receipt.cleanupWarning).toContain("injected close failure");
    expect(closeAttempts).toBe(1);
    expect(pageCount(value.database)).toBeLessThan(before);
  } finally {
    close.mockRestore();
    if (maintenanceDatabase && closeAttempts === 1) originalClose.call(maintenanceDatabase);
    value.cleanup();
  }
});

test("an injected failure after a real maintenance COMMIT reports an unknown outcome without replay", () => {
  const value = fixture("sqlite-online-vacuum-commit-unknown-");
  const originalExec = Database.prototype.exec;
  let maintenanceCommits = 0;
  const exec = spyOn(Database.prototype, "exec").mockImplementation(function(this: Database, sql: string) {
    if (this !== value.database && sql === "COMMIT") {
      maintenanceCommits += 1;
      originalExec.call(this, sql);
      throw Error("injected post-COMMIT failure");
    }
    return originalExec.call(this, sql);
  });
  try {
    const before = pageCount(value.database);
    expect(() => runBoundOnlineIncrementalVacuum(opts(value.path)))
      .toThrow(SqliteVacuumOutcomeUnknown);
    expect(maintenanceCommits).toBe(1);
    expect(pageCount(value.database)).toBeLessThan(before);
  } finally { exec.mockRestore(); value.cleanup(); }
});

test("authorization revoked after vacuum but before COMMIT rolls back the slice", () => {
  const value = fixture("sqlite-online-vacuum-revoked-");
  const originalQuery = Database.prototype.query;
  let vacuumEntered = false;
  const query = spyOn(Database.prototype, "query").mockImplementation(function(this: Database, sql: string) {
    if (/^PRAGMA incremental_vacuum\(/i.test(sql)) vacuumEntered = true;
    return originalQuery.call(this, sql);
  });
  try {
    const before = pageCount(value.database);
    const freeBefore = freelist(value.database);
    expect(() => runBoundOnlineIncrementalVacuum(opts(value.path, () => {
      if (vacuumEntered) throw Error("authorization revoked");
    }))).toThrow("authorization revoked");
    expect(pageCount(value.database)).toBe(before);
    expect(freelist(value.database)).toBe(freeBefore);
    expect(value.database.query("SELECT count(*) AS count FROM retained").get()).toEqual({ count: 4 });
  } finally { query.mockRestore(); value.cleanup(); }
});

test("a replaced path with the wrong inode is refused before opening a writer", () => {
  const value = fixture("sqlite-online-vacuum-inode-");
  let replacement: Database | undefined;
  try {
    const expectedIdentity = identity(value.path);
    renameSync(value.path, `${value.path}.moved`);
    replacement = openSqliteRole(value.path, { role: "root", zfs: false });
    expect(() => runBoundOnlineIncrementalVacuum({
      databasePath: value.path, expectedIdentity, authorize: () => {},
    })).toThrow("identity changed");
    expect(identity(value.path)).not.toBe(expectedIdentity);
  } finally { replacement?.close(); value.cleanup(); }
});

test("page slice validation has a small synchronous default and a hard 128-page ceiling", () => {
  expect(MAX_ONLINE_INCREMENTAL_VACUUM_PAGES).toBe(128);
  const value = fixture("sqlite-online-vacuum-limit-");
  try {
    expect(runBoundOnlineIncrementalVacuum(opts(value.path)).maxPages).toBe(32);
    expect(() => runBoundOnlineIncrementalVacuum(opts(value.path, () => {}, 129))).toThrow("between 1 and 128");
  } finally { value.cleanup(); }
});
