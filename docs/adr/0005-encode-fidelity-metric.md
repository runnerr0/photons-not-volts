# ADR-0005 — Encode-fidelity metric: PSNR now, SSIMULACRA2 when present

**Status:** Accepted (2026-07-19)

## Context

The ΔE2000 gate measures **color/resize** correctness. It does not measure how much the
lossy AVIF/WebP **encode** damaged real photographic structure — the axis that answers the
open "encoder quality" question (#4). A structural/perceptual metric is needed, computed
against the pre-encode seam (ADR-0002) so it isolates codec loss from the resize.

A first attempt used ImageMagick `-metric SSIM`, but this build's SSIM is degenerate
(identical images → 0, and it maxes near ~0.5) — not a defensible [0,1] similarity.

## Decision

Report **PSNR (dB)** by default — zero-dependency via ImageMagick, universally understood
(>40 dB ≈ visually clean). **Prefer SSIMULACRA2** (libjxl) — the modern perceptual
structural-similarity metric — automatically when its binary is present (a Docker add-on).
Both report higher = better; shown per-variant in the proof sheet.

## Consequences

- The encoder-quality question gets a defensible number today, with a path to the perceptual
  gold standard by adding one binary to the image.
- The metric is an aid, not the judge: Mike's eye on the proof sheet remains the acceptance
  test (PRD §6.5).
