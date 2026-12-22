// Use the pinned scalar build on every target so baseline Bun does not need AVX.
import codecPath from "./raster-codec-scalar.wasm" with { type: "file" };
export { codecPath };
