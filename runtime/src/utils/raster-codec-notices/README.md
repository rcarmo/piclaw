# Raster codec notices

These files are the unmodified LICENSE and NOTICE from the pinned [ImageMagick WASM 0.0.47 package](https://www.npmjs.com/package/@imagemagick/magick-wasm/v/0.0.47). Piclaw loads the `magick.wasm` wasm32 export through the package's JavaScript wrapper.

- JavaScript wrapper and build inputs: [magick-wasm `b59a188`](https://github.com/dlemstra/magick-wasm/tree/b59a18831e1a3120cbc6934820d2f65a3d55f532), matching npm's `gitHead`.
- Native build dependency declared by that wrapper: [Magick.Native `2026.1207.1204` / `98779fb`](https://github.com/dlemstra/Magick.Native/tree/98779fb8702a8e7d34bb9da1b9c511b9b5e97166), built using Emscripten 6.0.6. `magick.wasm` matches the `wasm-Q8-x86.zip` entry from [that release](https://github.com/dlemstra/Magick.Native/releases/tag/2026.1207.1204) byte for byte (SHA-256 `c4a8388424d5cd4989918ac953bb977d6c7ddccc1a76ad2a95fe3eeda86c0157`). The release's `metadata.zip` contains the exact library source revisions.
- Build inputs: [ImageMagick `7f2697b`](https://github.com/ImageMagick/ImageMagick/tree/7f2697b5372ddd9ee47a8ee9ddedfa996090b07f) and [ImageMagick/Dependencies `2026.12.05.2320` / `5f59e23`](https://github.com/ImageMagick/Dependencies/tree/5f59e23e0040366394e38a568be219c561e8bacf), whose `wasm-x86-static.zip` supplies the static libraries.
- The NOTICE lists the embedded components, including LGPL libraries. Piclaw's `image-recombination` qualification rebuilds a modified libheif from its listed source, relinks the WASM and rebuilds and installs an AOT archive from the same Piclaw checkout. The installed verifier round-trips AVIF with the modified codec offline.

Before distributing binaries, verify access to corresponding source and rebuild instructions from each distribution channel, including npm, container and portable or compiled archives. Keep the notices with each copy. A successful libheif rebuild is evidence for one replacement path; it does not replace the per-distribution review.
