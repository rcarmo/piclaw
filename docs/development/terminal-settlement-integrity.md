# Terminal settlement integrity checks

Runtime startup validates the settlement schema, required indexes and triggers, and foreign-key enforcement. It prepares column probes without reading table rows. SQLite still enforces constraints on new writes, and the settlement transaction still validates the exact operation, sources, media and outbox references it uses.

Startup does not scan historical messages, media or full-text index pages for integrity. Run those checks separately against a consistent backup or a closed store:

```sh
bun runtime/scripts/audit-terminal-settlement.ts /absolute/path/to/store-copy.sqlite
```

The audit opens the database read-only and checks the settlement tables, including the FTS shadow tables. It does not repair the store. An audit can take substantial time on a large database or busy disk; schedule it outside the startup window.
