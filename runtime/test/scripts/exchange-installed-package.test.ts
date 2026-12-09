import { expect, test } from "bun:test";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../../../scripts/exchange-installed-package.sh", import.meta.url));
const supportsExchange = Bun.spawnSync(["mv", "--help"]).stdout.toString().includes("--exchange");
const hasJq = Bun.which("jq") !== null;

function withPackages(run: (stage: string, live: string, root: string) => void): void {
  const root = mkdtempSync(join(tmpdir(), "package-exchange-"));
  try {
    const stage = join(root, "staged package");
    const live = join(root, "live package");
    for (const [path, version] of [[stage, "4.0.4"], [live, "4.0.3"]]) {
      mkdirSync(path);
      writeFileSync(join(path, "package.json"), JSON.stringify({ version }));
    }
    run(stage, live, root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

function version(path: string): string {
  return JSON.parse(readFileSync(join(path, "package.json"), "utf8")).version;
}

test.skipIf(!supportsExchange || !hasJq)("activation exchanges the two exact existing package directories", () => {
  withPackages((stage, live) => {
    const result = Bun.spawnSync(["bash", script, stage, live, "4.0.4"]);
    expect(result.stderr.toString()).toBe("");
    expect(result.exitCode).toBe(0);
    expect(version(stage)).toBe("4.0.3");
    expect(version(live)).toBe("4.0.4");
  });
});

test.skipIf(!hasJq)("activation leaves both packages in place if the stage has the wrong version", () => {
  withPackages((stage, live) => {
    const result = Bun.spawnSync(["bash", script, stage, live, "4.0.5"]);
    expect(result.exitCode).toBe(2);
    expect(version(stage)).toBe("4.0.4");
    expect(version(live)).toBe("4.0.3");
  });
});

test.skipIf(!supportsExchange || !hasJq)("activation puts the old package back if live verification fails", () => {
  withPackages((stage, live, root) => {
    const jq = Bun.which("jq")!;
    const bin = join(root, "bin");
    mkdirSync(bin);
    writeFileSync(join(bin, "jq"), '#!/bin/bash\nif [[ "$3" == "$FIXTURE_LIVE/package.json" ]]; then exit 1; fi\nexec "$FIXTURE_JQ" "$@"\n', { mode: 0o755 });
    const result = Bun.spawnSync(["bash", script, stage, live, "4.0.4"], {
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, FIXTURE_JQ: jq, FIXTURE_LIVE: live },
    });
    expect(result.exitCode).toBe(1);
    expect(result.stderr.toString()).toContain("restored the original package");
    expect(version(stage)).toBe("4.0.4");
    expect(version(live)).toBe("4.0.3");
  });
});
