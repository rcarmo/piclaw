import "./src/test-guard.js";
import { expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createHostImageTools } from "../../runtime/durable-engine/src/host-image-tools.js";
import { createHostListToolsTool } from "../../runtime/durable-engine/src/host-list-tools-tool.js";
import { isolatedApplicationTest } from "./src/isolated-application-test.js";
import { nativeGoalFixture } from "./src/native-goal-default-fixture.js";
import { decodeFixturePng, fixtureStrip } from "../../runtime/test/fixtures/raster.js";

const input = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");
const api = { conversationId: 7, taskId: 9, callId: "image-call" } as any;
const context = {} as any;
const result = (value: any) => JSON.parse(value.output[0].text);
const applicationTest = isolatedApplicationTest(import.meta.url);

function fixture(cwd: string) {
  const captured = { native: { assertCurrent() {} }, inputs: [], delegateModel: false } as any;
  let revoke = false, checks = 0;
  const options = { cwd, assertOwner() {}, runtime: () => ({ async captureToolSource() { return captured; }, assertCapturedSourceCurrent() {
    if (++checks > 4 && revoke) throw Error("Stale source");
  } }) };
  const registrations = createHostImageTools(options);
  return { registrations, help: registrations[0]! as any, image: registrations[1]! as any, list: createHostListToolsTool(options),
    revokeAtCommit() { checks = 0; revoke = true; } };
}

test("native discovery exposes compact image help and executable image recipes", async () => {
  const cwd = mkdtempSync(join(process.env.PICLAW_WORKSPACE!, "native-images-"));
  try {
    const { registrations, help, image, list } = fixture(cwd);
    const offered = { ...api, agent: async () => ({ tools: registrations }) };
    const catalogue = await list.execute({ query: "image" }, offered, context);
    expect(catalogue.details).toMatchObject({ count: 2, tools: [{ name: "image_help", kind: "read-only" }, { name: "image_process" }] });
    expect(result(await help.execute({}, { ...api, agent: async () => ({ tools: [help] }) }, context))).toMatchObject({ available: false });
    expect(result(await help.execute({}, offered, context))).toMatchObject({ workflows: expect.arrayContaining(["thumbnail", "convert_to_png", "optimize_photo", "watermark", "transparent_icon", "spritesheet_gif"]) });
    const operation = result(await help.execute({ operation: "resize" }, offered, context));
    expect(operation.parameters).toHaveProperty("fit");
    expect(operation.parameters).not.toHaveProperty("angle");
    expect((await help.execute({ operation: "tile" }, offered, context)).isError).toBe(true);
    expect((await help.execute({ workflow: "spritesheet_gif" }, offered, context)).isError).toBe(false);
    const thumb = result(await help.execute({ workflow: "thumbnail" }, offered, context));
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

applicationTest("SDK model can discover image tools, get a recipe and execute its primitive", async () => {
  const cwd = process.env.PICLAW_WORKSPACE!;
  writeFileSync(join(cwd, "source.png"), input);
  const call = (name: string, args: object) => [{ type: "toolCall", id: name, name, arguments: args }];
  const seen = new Map<string, { content: { text: string }[]; details?: unknown; isError: boolean }>();
  const f = await nativeGoalFixture(false, false, (attempt, transcript) => {
    for (const entry of transcript.messages) if (entry.role === "toolResult") seen.set(entry.toolCallId, entry);
    if (attempt === 1) return call("list_tools", { query: "image" });
    if (attempt === 2) return call("image_help", { workflow: "thumbnail" });
    if (attempt === 3) {
      const recipe = seen.get("image_help")?.content[0]?.text;
      if (recipe) return call("image_process", { ...JSON.parse(recipe).calls[0], input: "source.png" });
    }
    return [{ type: "text", text: "Image workflow finished" }];
  });
  try {
    await f.send("Create a thumbnail of source.png");
    f.held.release();
    await f.until(() => f.root.query("SELECT 1 FROM messages WHERE content=?").get("Image workflow finished") !== null);
    expect(seen.get("list_tools")?.details).toMatchObject({ tools: expect.arrayContaining([expect.objectContaining({ name: "image_help" }), expect.objectContaining({ name: "image_process" })]) });
    expect(seen.get("image_help")?.isError).toBe(false);
    expect(seen.get("image_process")?.isError).toBe(false);
    expect(await Bun.file(join(cwd, "thumbnail.webp")).image().metadata()).toMatchObject({ width: 1, height: 1, format: "webp" });
  } finally { await f.close(); }
}, 35_000);

applicationTest("SDK recipes produce a looped GIF and distinct extracted frames", async () => {
  const cwd = process.env.PICLAW_WORKSPACE!;
  writeFileSync(join(cwd, "strip.png"), fixtureStrip(false, ["red", "blue", "black", "#00ff00"]));
  const seen = new Map<string, { content: { text: string }[]; isError: boolean }>();
  const call = (id: string, name: string, args: object) => [{ type: "toolCall", id, name, arguments: args }];
  const recipe = (id: string) => JSON.parse(seen.get(id)?.content[0]?.text ?? "{}").calls ?? [];
  const f = await nativeGoalFixture(false, false, (attempt, transcript) => {
    for (const entry of transcript.messages) if (entry.role === "toolResult") seen.set(entry.toolCallId, entry);
    if (attempt === 1) return call("gif-recipe", "image_help", { workflow: "spritesheet_gif" });
    if (attempt === 2) return call("write-gif", "image_process", recipe("gif-recipe")[0] ?? {});
    if (attempt === 3) return call("frames-recipe", "image_help", { workflow: "inspect_animation" });
    if (attempt === 4) return call("inspect-gif", "image_process", recipe("frames-recipe")[0] ?? {});
    if (attempt === 5) return call("extract-frames", "image_process", recipe("frames-recipe")[1] ?? {});
    return [{ type: "text", text: "Animation workflow finished" }];
  });
  try {
    await f.send("Create a looping animation from strip.png, inspect it and extract the frames");
    f.held.release();
    await f.until(() => f.root.query("SELECT 1 FROM messages WHERE content=?").get("Animation workflow finished") !== null);
    for (const id of ["gif-recipe", "write-gif", "frames-recipe", "inspect-gif", "extract-frames"]) expect(seen.get(id)?.isError).toBe(false);
    const details = (id: string) => JSON.parse(seen.get(id)!.content[0]!.text);
    expect(details("write-gif")).toMatchObject({ output: "animation.gif", frameCount: 4, loop: 0 });
    expect(details("inspect-gif")).toMatchObject({ format: "gif", width: 50, height: 50, pages: 4 });
    expect(details("extract-frames")).toMatchObject({ outputDir: "animation-frames", frameCount: 4 });
    const colors = [[255, 0, 0, 255], [0, 0, 255, 255], [0, 0, 0, 255], [0, 255, 0, 255]];
    for (const [i, color] of colors.entries()) {
      const image = decodeFixturePng(await Bun.file(join(cwd, "animation-frames", `frame-000${i}.png`)).bytes());
      expect([image.width, image.height]).toEqual([50, 50]);
      expect([...image.data.subarray(0, 4)]).toEqual(color);
    }
  } finally { await f.close(); }
}, 35_000);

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
    await expect(image.execute({ action: "convert", input: "source.png", output: "blocked.webp", strip_metadata: true }, api, context)).rejects.toThrow("Stale source");
    expect(existsSync(join(cwd, "blocked.webp"))).toBe(false);
  } finally { rmSync(cwd, { force: true, recursive: true }); }
});
