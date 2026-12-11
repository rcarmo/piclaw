#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** The upstream bundled CLI embeds stock providers. Its modular entrypoint uses the installed SDK. */
export function resolvePiCli(appDir = resolve(import.meta.dir, "../..")): string {
  const require = createRequire(join(appDir, "package.json"));
  const manifest = require.resolve("@earendil-works/pi-coding-agent/package.json");
  const cli = join(dirname(manifest), "dist/cli.js");
  if (!existsSync(cli)) throw new Error("The installed Pi package is missing its modular Pi CLI entrypoint");
  return cli;
}

if (import.meta.main) {
  const cli = resolvePiCli();
  process.argv[1] = cli;
  // Stay in this Bun process: preserve terminal streams, signals and exit status.
  await import(pathToFileURL(cli).href);
}
