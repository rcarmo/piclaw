import "./src/test-guard.js";
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHostImageTools } from "../../runtime/durable-engine/src/host-image-tools.js";
import { createHostListToolsTool } from "../../runtime/durable-engine/src/host-list-tools-tool.js";

const input = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");
const api = { conversationId: 7, taskId: 9, callId: "image-call" } as any;
const context = {} as any;
const result = (value: any) => JSON.parse(value.output[0].text);

function fixture(cwd: string) {
  const captured = { native: { assertCurrent() {} }, inputs: [], delegateModel: false } as any;
  let revoke = false, checks = 0;
  const options = { cwd, assertOwner() {}, runtime: () => ({ async captureToolSource() { return captured; }, assertCapturedSourceCurrent() {
    if (++checks > 2 && revoke) throw Error("Stale source");
  } }) };
  const registrations = createHostImageTools(options);
  return { registrations, help: registrations[0]! as any, image: registrations[1]! as any, list: createHostListToolsTool(options),
    revokeAtCommit() { checks = 0; revoke = true; } };
}

test("native discovery exposes compact image help and executable still-image recipes only", async () => {
  const cwd = mkdtempSync(join(process.env.PICLAW_WORKSPACE!, "native-images-"));
  try {
    const { registrations, help, image, list } = fixture(cwd);
    const catalogue = await list.execute({ query: "image" }, { ...api, agent: async () => ({ tools: registrations }) }, context);
    expect(catalogue.details).toMatchObject({ count: 2, tools: [{ name: "image_help", kind: "read-only" }, { name: "image_process" }] });
    expect(result(await help.execute({}, api, context))).toMatchObject({ workflows: ["thumbnail", "convert_to_png", "optimize_photo"] });
    const operation = result(await help.execute({ operation: "resize" }, api, context));
    expect(operation.parameters).toHaveProperty("fit");
    expect(operation.parameters).not.toHaveProperty("angle");
    expect((await help.execute({ workflow: "spritesheet_gif" }, api, context)).isError).toBe(true);
    const thumb = result(await help.execute({ workflow: "thumbnail" }, api, context));
    writeFileSync(join(cwd, "source.png"), input);
    const call = { ...thumb.calls[0], input: "source.png" };
    const execution = await image.execute(call, api, context);
    expect(execution.isError).toBe(false);
    expect(result(execution)).toMatchObject({ output: "thumbnail.webp", width: 1, height: 1, format: "webp" });
    expect((await Bun.file(join(cwd, "thumbnail.webp")).image().metadata()).format).toBe("webp");
    expect((await image.execute(call, api, context)).isError).toBe(true);
    expect((await image.execute({ ...call, overwrite: true }, api, context)).isError).toBe(false);
    expect(await Bun.file(join(cwd, "source.png")).bytes()).toEqual(new Uint8Array(input));
  } finally { rmSync(cwd, { force: true, recursive: true }); }
});

test("native image writes are fenced after encode and reject workspace symlinks", async () => {
  const cwd = mkdtempSync(join(process.env.PICLAW_WORKSPACE!, "native-image-owner-"));
  try {
    const { image, revokeAtCommit } = fixture(cwd);
    writeFileSync(join(cwd, "source.png"), input);
    symlinkSync("source.png", join(cwd, "link.png"));
    for (const filename of ["link.png", "../outside.png"]) {
      expect((await image.execute({ action: "info", input: filename }, api, context)).isError).toBe(true);
    }
    revokeAtCommit();
    await expect(image.execute({ action: "convert", input: "source.png", output: "blocked.webp" }, api, context)).rejects.toThrow("Stale source");
    expect(existsSync(join(cwd, "blocked.webp"))).toBe(false);
  } finally { rmSync(cwd, { force: true, recursive: true }); }
});
