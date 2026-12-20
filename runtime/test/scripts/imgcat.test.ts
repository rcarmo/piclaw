import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PNG } from "pngjs";
import { resizeToPngBuffer } from "../../../scripts/generate-pwa-icons.js";

import {
  buildIterm2ImageOutput,
  buildKittyImageOutput,
  buildSixelImageOutput,
  detectImageProtocol,
  parseArgs,
  parsePngDimensions,
  resolveImageProtocol,
} from "../../scripts/imgcat.js";

const PNG_1X1 = new Uint8Array(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADUlEQVQImWP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
  "base64",
));

test("imgcat parses protocol switches and keeps auto as the default", () => {
  expect(parseArgs(["image.png"]).protocol).toBe("auto");
  expect(parseArgs(["--protocol", "kitty", "image.png"]).protocol).toBe("kitty");
  expect(parseArgs(["--protocol=iterm", "image.png"]).protocol).toBe("iterm2");
  expect(parseArgs(["--sixel", "-w", "12", "image.png"])).toMatchObject({
    protocol: "sixel",
    width: 12,
  });
});

test("imgcat auto-detects terminal image protocols from environment hints", () => {
  expect(detectImageProtocol({ PICLAW_TERMINAL_IMAGE_PROTOCOL: "iterm2" })).toBe("iterm2");
  expect(detectImageProtocol({ TERM_INLINE_IMAGE_PROTOCOL: "sixel" })).toBe("sixel");
  expect(detectImageProtocol({ KITTY_WINDOW_ID: "1" })).toBe("kitty");
  expect(detectImageProtocol({ TERM_PROGRAM: "iTerm.app" })).toBe("iterm2");
  expect(detectImageProtocol({ PICLAW_TERMINAL: "1" })).toBe("iterm2");
  expect(resolveImageProtocol("auto", {})).toBe("kitty");
});

test("imgcat builds Kitty graphics output", () => {
  const dims = parsePngDimensions(PNG_1X1);
  expect(dims).toEqual({ width: 1, height: 1 });

  const output = buildKittyImageOutput(PNG_1X1, 1, 1, 2, 3, 9, 1);
  expect(output).toStartWith("\x1b_Ga=T,q=1,f=100,t=d,i=9,s=1,v=1,c=2,r=3,m=0;");
  expect(output).toContain(Buffer.from(PNG_1X1).toString("base64"));
  expect(output).toEndWith("\x1b\\\n");
});

test("imgcat builds iTerm2 inline-image output", () => {
  const output = buildIterm2ImageOutput(PNG_1X1, 4, 5);
  expect(output).toStartWith("\x1b]1337;File=inline=1;");
  expect(output).toContain(`size=${PNG_1X1.byteLength}`);
  expect(output).toContain("width=4;height=5");
  expect(output).toContain(Buffer.from(PNG_1X1).toString("base64"));
  expect(output).toEndWith("\x07\n");
});

test("imgcat builds SIXEL output", async () => {
  const output = await buildSixelImageOutput(PNG_1X1, 1, 1);
  expect(output).toStartWith("\x1bPq\"1;1;8;16");
  expect(output).toContain("#1;2;");
  expect(output).toEndWith("\x1b\\\n");
});

test("SIXEL preserves transparency and rejects oversized targets", async () => {
  const png = new PNG({ width: 1, height: 1 });
  png.data.set([255, 0, 0, 0]);
  const data = PNG.sync.write(png);
  expect(await buildSixelImageOutput(data, 1, 1)).not.toContain("#1;2;");
  await expect(buildSixelImageOutput(data, 2000, 2000)).rejects.toThrow("invalid or oversized");
});

test("PWA icon PNGs use centered transparent padding without stretching", async () => {
  const source = new PNG({ width: 8, height: 4 });
  for (let offset = 0; offset < source.data.length; offset += 4) source.data.set([0, 128, 0, 255], offset);
  const icon = PNG.sync.read(await resizeToPngBuffer(PNG.sync.write(source), 8));
  const pixel = (x: number, y: number) => [...icon.data.subarray((y * 8 + x) * 4, (y * 8 + x + 1) * 4)];
  expect([icon.width, icon.height]).toEqual([8, 8]);
  expect(pixel(0, 1)).toEqual([0, 0, 0, 0]);
  expect(pixel(0, 2)).toEqual([0, 128, 0, 255]);
  expect(pixel(7, 5)).toEqual([0, 128, 0, 255]);
  expect(pixel(7, 6)).toEqual([0, 0, 0, 0]);
});

test("Piclaw terminal sessions advertise the configured inline-image protocol supported by the xterm bundle", () => {
  const source = readFileSync(join(import.meta.dir, "../../src/channels/web/terminal/terminal-session-service.ts"), "utf8");
  expect(source).toContain('PICLAW_TERMINAL: "1"');
  expect(source).toContain("getWebRuntimeConfig().terminalImageProtocol");
  expect(source).toContain("PICLAW_TERMINAL_IMAGE_PROTOCOL: terminalImageProtocol");
  expect(source).toContain("TERM_INLINE_IMAGE_PROTOCOL: process.env.TERM_INLINE_IMAGE_PROTOCOL || terminalImageProtocol");
});
