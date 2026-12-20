# Embedded SVG assets

Inter Regular and Bold are the original TrueType faces from the [Inter 4.1 release](https://github.com/rsms/inter/releases/tag/v4.1), under [OFL 1.1](Inter-OFL-1.1.txt). The upstream ZIP SHA-256 is `9883fdd4a49d4fb66bd8177ba6625ef9a64aa45899767dde3d36aa425756b11e`; faces are from `extras/ttf/` without modifications.

The raster worker uses the pinned [`@resvg/resvg-wasm` 2.6.2](https://www.npmjs.com/package/@resvg/resvg-wasm/v/2.6.2) package from Bun's lockfile. Its [MPL source](https://github.com/yisibl/resvg-js/tree/v2.6.2), including dependencies identified in its Cargo lockfile, is available upstream. See [the MPL 2.0 text](resvg-MPL-2.0.txt). Keep this source location and the applicable dependency notices with binary distributions.

The fonts are only used by the SVG worker. This does not change Classic CSS or load system fonts. Inter does not cover every script; the release must qualify any additional fonts needed for text parity before replacing the old path across supported platforms.
