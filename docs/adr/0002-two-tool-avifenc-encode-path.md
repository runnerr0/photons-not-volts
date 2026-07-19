# ADR-0002 — Encode path: two-tool (seam PNG → avifenc)

**Status:** Accepted (2026-07-19). Corresponds to PRD §6.3 "path A (favored)".

## Context

10-bit AVIF is required (PRD §6.3), but **prebuilt `sharp` is 8-bit AVIF only**
([sharp#4031](https://github.com/lovell/sharp/issues/4031)). Two options: (A) resize with
the image engine → write a 16-bit sRGB PNG "seam" → encode with the libavif reference
encoder `avifenc`; or (B) build a custom libvips with 10-bit aom/libheif for a single-tool
path.

## Decision

**Path A — two-tool.** Resize/color-manage (ImageMagick, ADR-0001) → **16-bit sRGB PNG
seam** → `avifenc --depth 10 --yuv 444 --cicp 1/13/6 --range full`.

## Consequences

- The seam is **inspectable** — a real, openable intermediate at the exact point encoding
  begins; it's also the reference for isolating encode loss (ADR-0005).
- Uses the **reference encoder**, no custom toolchain build in the image.
- `avifenc` reads PNG, not TIFF — the seam is PNG deliberately.
- Container facts (depth/range/CICP) are gate-verified on the decoded output every run.
