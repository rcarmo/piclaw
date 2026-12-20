import type { ImageProcessParams } from "./image-operation-schema.js";

export type RasterFormat = "jpeg" | "png" | "webp" | "gif" | "tiff" | "avif";
export type RasterCodecRequest = {
  bytes: Uint8Array;
  input: RasterFormat;
  maxPixels: number;
} & ({ action: "validate" } | {
  action: "resize";
  format: RasterFormat;
  width: number;
  height: number;
  quality?: number;
  lossless?: boolean;
  fit?: "inside" | "cover" | "maskable";
} | {
  action: "edit";
  operation: Omit<ImageProcessParams, "input" | "output" | "overlay" | "text">;
  format: RasterFormat;
  autoOrient?: boolean;
  layer?: { bytes: Uint8Array; input: RasterFormat };
});
export type RasterCodecResult = {
  width: number; height: number; frames: number; bytes?: Uint8Array; images?: Uint8Array[];
  info?: Record<string, number | boolean | string | null | number[]>;
};
type Reply = { ok: true; result: RasterCodecResult } | { ok: false; phase: string };

export const MAX_WORKSPACE_JPEG_PIXELS = 32_000_000;
const MAX_PIXELS = 16_000_000;
const MAX_WORKERS = 2;
let active = 0;

/** Bytes only; never give the image engine a host path or user-defined policy. */
export async function runRasterCodec(request: RasterCodecRequest, signal?: AbortSignal): Promise<RasterCodecResult> {
  signal?.throwIfAborted();
  const inputBytes = request.bytes.length + (request.action === "edit" ? request.layer?.bytes.length ?? 0 : 0);
  if (!request.bytes.length || inputBytes > 32 * 1024 * 1024) throw Error("Raster input exceeds the byte limit");
  const maxAllowed = request.action === "edit" && request.input === "jpeg" ? MAX_WORKSPACE_JPEG_PIXELS : MAX_PIXELS;
  if (!Number.isSafeInteger(request.maxPixels) || request.maxPixels < 1 || request.maxPixels > maxAllowed) throw Error("Invalid raster pixel budget");
  // One camera-size decode reserves the budget of both normal workers.
  const slots = request.maxPixels > MAX_PIXELS ? MAX_WORKERS : 1;
  if (active + slots > MAX_WORKERS) throw Error("Raster workers are busy");
  active += slots;
  try {
    const worker = new Worker(new URL("./raster-codec-worker.ts", import.meta.url).href, { smol: true });
    const abort = new AbortController();
    try {
      return await new Promise<RasterCodecResult>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("Raster decode timed out")), 5_000);
        abort.signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
        signal?.addEventListener("abort", () => reject(signal.reason), { once: true, signal: abort.signal });
        if (signal?.aborted) { reject(signal.reason); return; }
        worker.onmessage = ({ data }: MessageEvent<Reply>) => {
          if (data.ok) resolve(data.result);
          else reject(Error(`Image could not be decoded within the raster limits (${data.phase})`));
        };
        worker.onerror = event => {
          event.preventDefault();
          reject(Error("Raster worker failed"));
        };
        worker.postMessage(request);
      });
    } finally { abort.abort(); worker.terminate(); }
  } finally { active -= slots; }
}
