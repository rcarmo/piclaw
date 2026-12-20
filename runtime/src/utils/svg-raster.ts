const MAX_INPUT_BYTES = 5 * 1024 * 1024;
const MAX_ACTIVE = 2;
const TIMEOUT_MS = 5_000;

export type SvgRasterRequest =
  | { kind: "avatar"; bytes: Uint8Array; size: number | null; maskable: boolean }
  | { kind: "image"; bytes: Uint8Array; width?: number; height?: number; density?: number; enlarge?: boolean; flatten?: boolean }
  | { kind: "text"; text: string; size: number; color: string };

type SvgRasterReply = { png: Uint8Array } | { error: string };
let active = 0;

/** Rasterize off the request loop. Workers never load external SVG resources or system fonts. */
export async function renderSvgPng(request: SvgRasterRequest): Promise<Uint8Array> {
  if ((request.kind === "text" ? request.text.length : request.bytes.byteLength) > MAX_INPUT_BYTES) {
    throw Error("SVG raster input exceeds the byte limit");
  }
  if (active >= MAX_ACTIVE) throw Error("SVG raster workers are busy");
  active++;
  try {
    const worker = new Worker(new URL("./svg-raster-worker.ts", import.meta.url).href, { smol: true });
    try {
      return await new Promise<Uint8Array>((resolve, reject) => {
        const timer = setTimeout(() => reject(Error("SVG rasterization timed out")), TIMEOUT_MS);
        worker.onmessage = ({ data }: MessageEvent<SvgRasterReply>) => {
          clearTimeout(timer);
          if ("png" in data) resolve(data.png);
          else reject(Error(data.error));
        };
        worker.onerror = (event) => {
          clearTimeout(timer);
          event.preventDefault();
          reject(Error(event.message || "SVG raster worker failed"));
        };
        try {
          worker.postMessage(request);
        } catch (error) {
          clearTimeout(timer);
          reject(error);
        }
      });
    } finally {
      worker.terminate();
    }
  } finally {
    active--;
  }
}
