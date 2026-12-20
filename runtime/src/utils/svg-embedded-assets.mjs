// Bun resolves these as real files in source installs and embeds them at compile time.
import wasmPath from "@resvg/resvg-wasm/index_bg.wasm" with { type: "file" };
import regularPath from "./svg-fonts/Inter-Regular.ttf" with { type: "file" };
import boldPath from "./svg-fonts/Inter-Bold.ttf" with { type: "file" };
import arabicPath from "./svg-fonts/NotoNaskhArabic-Regular.ttf" with { type: "file" };
import cjkPath from "./svg-fonts/NotoSansCJKsc-Regular.otf" with { type: "file" };
export { wasmPath, regularPath, boldPath, arabicPath, cjkPath };
