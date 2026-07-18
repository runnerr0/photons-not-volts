# Phase-0 spike report (issue #2)

**Verdict: the three core `[SPIKE]` claims hold.** Proven on self-contained synthetic patterns
with the real toolchain (ImageMagick Q16-HDRI, libavif `avifenc`/`avifdec` aom 3.13.3, bun +
culori). No Mike inputs were needed for these — his patterns/masters/tolerances refine, not
gate, what's shown here. Reproduce: `bash scripts/spike.sh && bun scripts/dE.ts`.

## Proof 1 — linear-light resize is correct; gamma-space darkens (the thesis)
A 50% black/white pattern averaged down to one pixel:

| Path | Result (8-bit) | |
|---|---|---|
| **Naive** — resize in gamma-encoded space | **128** | too dark |
| **Correct** — resize in linear light | **188** | matches the true 50% luminance |

**Darkening = 60 levels (~24%).** This is the canonical "photons not volts" result (0.5 linear →
sRGB-encode ≈ 0.735 ≈ 188; the naive gamma-space average lands at 128). See
`proof/compare_resize.png`. This is exactly the defect PRD §7.2 warns about, and why the ICC
transform must precede linearization.

## Proof 2 — 10-bit AVIF encode + container facts (gate check)
`avifenc --depth 10 --yuv 444 --cicp 1/13/6 --range full`, read back with `avifdec --info`:

```
Bit Depth : 10   Format : YUV444   Range : Full
Color Primaries : 1   Transfer : 13   Matrix : 6      → CICP 1/13/6
```

Every container fact the CI gate (IMPLEMENTATION.md §8.4) asserts — **depth 10, 4:4:4, full
range, CICP 1/13/6** — is present and correct. The two-tool encode path (A) works with the
stock Homebrew libavif; no custom libvips build required.

## Proof 3 — 10-bit holds shadow gradients that 8-bit loses
A smooth 0 → ~8/255 dark ramp, encoded at each depth and decoded:

| Encode | Distinct levels surviving in the shadow ramp |
|---|---|
| 8-bit AVIF | **9** |
| 10-bit AVIF | **33** |

~3.7× more gradation in exactly the low-light region Mike cares about — the concrete case for
10-bit over 8-bit-plus-dither.

## Proof 4 — the ΔE2000 gate catches the defect
`scripts/dE.ts` (TypeScript, culori, Lab D65/2° — not ImageMagick `compare`, which can't do
CIEDE2000):

| Comparison | ΔE2000 | vs illustrative tol 1.5 |
|---|---|---|
| naive (gamma) vs correct reference | **18.66** | **FAIL** (gate catches it) ✅ |
| linear-light output vs reference | **0** | PASS |

The gate mechanism works: it would reject the darkening defect and pass the correct pipeline.
(The real tolerance comes from Mike — issue #3.)

## What this does NOT yet prove (needs Mike / later phases)
- Real behavior on **Mike's masters** and **his defensive test patterns** (issue #3) — these are
  synthetic stand-ins.
- The **gamut policy** decision (issue #4) — the clip/compress/P3 triptych render.
- ICC **Adobe RGB → sRGB** on real embedded profiles (synthetic patterns are already sRGB here).
- Encoder **quality settings** + the codec-loss budget calibrated against Mike's tolerances.
- The **wrong-order (scRGB-before-ICC) demo** on a real Adobe RGB master (needs a master with a
  wide-gamut profile to make the shadow error visible).

## Next
Phase 1 (lock) once Mike's inputs land: turn PRD §6.2/§6.3/§6.5 `[SPIKE]` → `[LOCKED]`, write the
ADRs (linear-float order, encoder path A, CICP/MC, gamut policy, gate contract), harden the gate
(two-stage split, flag pinning, golden set from Mike's picks).
