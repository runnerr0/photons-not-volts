# ADR-0001 — Resize engine: ImageMagick Q16-HDRI (v1)

**Status:** Accepted (2026-07-19)

## Context

The PRD (§6.2/§6.3/§7) was written around **libvips/sharp** — the idiomatic image
library for a TS/bun stack, with native linear-light float resize. But the Phase-0
spike proved the thesis using **ImageMagick Q16-HDRI** (its `-colorspace RGB` float
resize is a self-contained way to demonstrate linear-light resampling on the CLI), and
the tool was built on the spike's proven commands. So the shipped code used ImageMagick
while the spec still named libvips/sharp — a contradiction that needed resolving with
evidence, not preference.

## Decision

**Use ImageMagick Q16-HDRI as the v1 resize/color engine.** Keep libvips/sharp as a
documented, evaluated alternative (a possible future cross-validation backend), not a
second production engine.

### Evidence (cross-engine PoC, 2026-07-19)

Ran the validation patterns through both engines' linear-light resize and compared
per-pixel ΔE2000:

| Pattern | mean ΔE (IM vs sharp/libvips) |
|---|---|
| dither, gradient, shadow, beams, wedge, composite | **0.005 – 0.13** (below JND) |
| known-answer dither → 1px | **IM = 188, sharp = 188** (both linear-light; neither the 128 bug) |
| wide-gamut (Adobe RGB tagged) | 55.78 → **0.135 with the profile stripped** |

Two findings:
1. **The linear-light resize is engine-independent** — two independent implementations
   agree to mean ΔE < 0.15 (max ≈ 1), imperceptible. This is strong cross-validation that
   the gamma-correctness is real, not an ImageMagick artifact.
2. **Color management is the engine-specific risk.** The only large divergence was the
   ICC transform; it vanished (ΔE 55.78 → 0.135) once the embedded profile was stripped —
   i.e. IM did the Adobe RGB → sRGB conversion and the naive sharp path skipped it. IM's
   explicit `-profile` transform is already correct; a sharp/libvips swap would require
   re-implementing and re-verifying ICC handling (`icc_transform`), which the PoC showed
   is easy to get wrong.

## Consequences

- **No swap.** IM produces identical resize output with no quality upside to switching, and
  its ICC handling is proven. The Docker image ships ImageMagick (Debian Q16; native path is
  Q16-HDRI for full float precision — see the runtime HDRI warning).
- **Cross-validation is available but deferred.** sharp/libvips could later serve as an
  oracle in the gate (assert IM ≈ sharp on the resize path), but only after its ICC handling
  is implemented correctly, else tagged inputs produce false positives (the 55 ΔE above).
  Tracked as a possible future issue, not v1 scope.
- The PRD's engine references (§6.2/§6.3/§7) are reconciled to name ImageMagick as v1 with
  libvips as the evaluated alternative.
