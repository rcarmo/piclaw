# Embedded SVG assets

Inter Regular and Bold are the original TrueType faces from the [Inter 4.1 release](https://github.com/rsms/inter/releases/tag/v4.1), under [OFL 1.1](Inter-OFL-1.1.txt). The upstream ZIP SHA-256 is `9883fdd4a49d4fb66bd8177ba6625ef9a64aa45899767dde3d36aa425756b11e`; faces are from `extras/ttf/` without modifications.

The raster worker uses the pinned [`@resvg/resvg-wasm` 2.6.2](https://www.npmjs.com/package/@resvg/resvg-wasm/v/2.6.2) package from Bun's lockfile. Its [MPL source](https://github.com/yisibl/resvg-js/tree/v2.6.2), including dependencies identified in its Cargo lockfile, is available upstream. See [the MPL 2.0 text](resvg-MPL-2.0.txt). Keep this source location and the applicable dependency notices with binary distributions.

The SVG worker uses Inter first and includes four unmodified OFL 1.1 fallback faces:

- [Noto Naskh Arabic v2.021](https://github.com/notofonts/arabic/releases/tag/NotoNaskhArabic-v2.021), `hinted/ttf/NotoNaskhArabic-Regular.ttf`, SHA-256 `6f0a92031367b2f5a2078fe9d24f3433122b61a0bad57c423aad8f3c39aa2e6e`; [licence and copyright](NotoNaskhArabic-OFL-1.1.txt).
- [Noto Sans CJK SC v2.004](https://github.com/notofonts/noto-cjk/tree/523d033d6cb47f4a80c58a35753646f5c3608a78), `Sans/OTF/SimplifiedChinese/NotoSansCJKsc-Regular.otf`, SHA-256 `2c76254f6fc379fddfce0a7e84fb5385bb135d3e399294f6eeb6680d0365b74b`; [licence](NotoSansCJK-OFL-1.1.txt). The upstream face contains its copyright notice.

- [Noto Sans Devanagari v2.007](https://github.com/notofonts/devanagari/releases/tag/NotoSansDevanagari-v2.007), `hinted/ttf/NotoSansDevanagari-Regular.ttf`, SHA-256 `4e3c66638958c3e2ab5d37f47a8deb89fffeb7be9985c665a519bbc7ba762313`; [licence and copyright](NotoSansDevanagari-OFL-1.1.txt).
- [Noto Sans Thai Looped v2.000](https://github.com/notofonts/thai/releases/tag/NotoSansThaiLooped-v2.000), `hinted/ttf/NotoSansThaiLooped-Regular.ttf`, SHA-256 `9726ca7f61a25fbbb6ed0e37a8aa2f20f59a4b06303f9de2cceb6a523c8d0a7d`; [licence and copyright](NotoSansThaiLooped-OFL-1.1.txt).

Shape-only SVGs do not load fonts. These assets do not change Classic CSS or grant access to operating-system or workspace fonts. The embedded set does not include every script, regional face, emoji, or arbitrary named font; coverage of the documented SVG and text workflows must be qualified against the supported release.
