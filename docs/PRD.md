# PRD — Photons, Not Volts — color-managed, gamma-correct image pipeline

> **Status: DRAFT — pending Mike Bissell's acceptance. Not implementation-ready.**
> This spec gates all code (see `AGENTS.md`). Sections marked **[LOCKED]** are settled;
> **[SPIKE]** are proposed-but-unproven and must be validated before locking; **[NEEDS MIKE]**
> require his input to close.

## 1. Purpose

A standalone, build-time image pipeline that converts high-bit-depth photographic **masters**
into web-delivery **variants** (a responsive AVIF ladder + fallback) with provably correct
color and tonality — no darkened midtones, no shadow banding, no gamut clipping. It is a
**shared subsystem**: radiantatmospheres.com (curated public site) consumes it now; the RA
archive back-catalog consumes it later. Extracted from RA PRD §13 so there is one home, one
truth. This repo owns *image processing only* — **not** the rights/clearance ledger (RA #6),
the gallery UI (RA #8), or site infra.

## 2. Problem

Photographic quality is destroyed by naive resampling and color handling — and the failure is
invisible until you look at a gradient:

- **Resizing in encoded ("voltage") space darkens the image.** Downsampling gamma-encoded pixels
  averages non-linear values, pulling midtones/shadows down. Correct resampling happens in
  **linear light** ("photons"). Browsers and most tools do the wrong thing by default.
- **Naive 8-bit linear pipelines band.** Linearizing in 8-bit and rounding each step reintroduces
  banding in smooth gradients (libvips [#2238](https://github.com/libvips/libvips/issues/2238)).
- **Color management is silently defeated.** Wrong ICC handling or wrong AVIF CICP/nclx tags shift
  brightness and hue (cf. ImageMagick [#7715](https://github.com/ImageMagick/ImageMagick/issues/7715),
  [#8212](https://github.com/imagemagick/ImageMagick/issues/8212)).
- **8-bit output can't hold shadow gradients.** 256 levels/channel is below the visible threshold
  in low-light ramps; 8-bit banding can only be hidden with error-diffusion dither, which
  photographic tools don't do out of the box.

The masters are high-bit **Adobe RGB**; what the old site published were gamut-limited, gamma-
mangled web exports. This pipeline exists to never do that again — and to **prove** it.

## 3. Goals

1. **Gamma-correct, color-managed resize** — linear-light, high bit depth, defined ICC intent.
2. **10-bit AVIF output** with correct color signaling — no perceptible shadow banding.
3. **Correctness as a build invariant** — a CI gate that fails on tonal/color drift.
4. **Cheapest-long-term + community-maintainable** — free-tier, reproducible, no recurring meters.
5. **Reusable** across the public site and the future archive; ingest-oriented, not one-shot.

## 4. Non-goals

- No CMS, no gallery UI, no lightbox (that's the RA repo).
- No rights/clearance ledger or license logic — this pipeline **consumes** already-cleared masters
  and refuses anything not marked cleared; the ledger itself lives with RA #6.
- No runtime/browser image scaling — **build-time only**.
- No PSD parsing in CI (masters arrive as flattened 16-bit TIFF/PNG).
- Not JPEG. Ever.

## 5. Stakeholders

- **Mike Bissell (Coil Visuals)** — color authority, primary rights holder, masters source.
  **He is the acceptance gate for this PRD and the sign-off on output quality.**
- **Alex + Terrac** — downstream consumers (the RA site build pulls the variants + manifest).
- **Future archive system** — second consumer; same pipeline.

## 6. Requirements

### 6.1 Intake **[LOCKED]**
- Input: **cleared 16-bit masters** (TIFF/PNG), Adobe RGB, from a **private Cloudflare R2** bucket
  (zero egress; CI pulls on cold builds). Masters are Mike's; do not parse PSD in CI.
- **Default-deny:** process an image only if it is marked cleared upstream. No clearance → not built.
- Idempotent, content-hash keyed — re-encode only what changed.

### 6.2 Color-managed, gamma-correct resize **[SPIKE → the core requirement]**
- **Resize in linear-light float.** Convert to a **float linear-light working space (scRGB)**,
  resize there (Lanczos3), then convert back. Float means no 8-bit rounding → the #2238 banding
  does not occur. In sharp: `pipelineColourspace('scrgb')` → `resize()` →
  `toColourspace('rgb16')` ([sharp colour API](https://github.com/lovell/sharp/blob/main/docs/src/content/docs/api-colour.md)).
- **Never** resize in gamma-encoded space; **never** use `.gamma()` as a workaround (it bands).
- **ICC transform Adobe RGB → sRGB** with a **defined rendering intent** via lcms/libvips
  `icc_transform` (`intent=relative` + black-point-compensation, or `perceptual` — **[NEEDS MIKE]**),
  not a naive channel copy.
- Preserve **≥16-bit precision end-to-end** until the final encode.

### 6.3 Encode **[SPIKE]**
- **Primary: 10-bit AVIF, 4:4:4** (no chroma subsampling — RA's saturated beams/lasers lose edges
  under 4:2:0), with explicit **CICP `1/13/6` (sRGB)** signaling.
  - Reality: **prebuilt `sharp` is 8-bit AVIF only** — `.avif({bitdepth:10})` errors on the stock
    binary (sharp changelog v0.28.0; [#4031](https://github.com/lovell/sharp/issues/4031)). Two paths:
    - **(A) two-tool:** libvips resize → 16-bit sRGB intermediate → **`avifenc --depth 10 --yuv 444
      --cicp 1/13/6`** (libavif reference encoder). Inspectable seam; reference-grade encoder.
    - **(B) single-tool:** custom libvips built with 10-bit aom/libheif, `sharp.avif({bitdepth:10})`
      end-to-end. Cleaner code, adds a custom-libvips CI build. **[NEEDS MIKE / decision]**
- **Fallback: WebP** (8-bit — an honest limitation for older browsers; primary is 10-bit AVIF).
- Responsive width ladder — exact widths depend on the curated scope + master sizes **[NEEDS MIKE]**.

### 6.4 Output **[SPIKE]**
- Emit the variant ladder + a **manifest** (per-image: variant URLs, intrinsic w/h, extracted
  credit/copyright) consumed by the RA build's `gallery.json`.
- **Attribution:** credit is currently burned into pixels; extract into structured fields.
  Any change to how attribution is *presented* needs Mike's sign-off.

### 6.5 CI correctness gate **[SPIKE → the trust mechanism]**
This is what earns Mike's signature: correctness is not asserted, it's **enforced every build**.
- Mike delivers **defensive test patterns** (gray ramp, deep-shadow ramp, saturated gradients,
  known reference patches).
- CI runs them through the *real* pipeline, decodes the output back to high bit depth, and
  computes per-patch **luminance delta + ΔE2000** against reference.
- **Fail the build** if drift exceeds tolerance (e.g. ΔE < 1.5, ramps stay monotonic — **[NEEDS
  MIKE]** to set the numbers) or if AVIF depth/CICP is wrong.
- Posture: assume every stage (encoder, decoder, display) mangles curves until proven otherwise.

## 7. Architecture (proposed) **[SPIKE]**

```
Mike's masters (16-bit Adobe RGB TIFF/PNG, cleared)
        │  private R2 (zero-egress pull in CI)
        ▼
[1] libvips/sharp  ── scRGB float ── Lanczos3 resize ── ICC AdobeRGB→sRGB (intent) ── 16-bit sRGB TIFF
        │                                                              (inspectable intermediate)
        ▼
[2] avifenc --depth 10 --yuv 444 --cicp 1/13/6   →  10-bit AVIF ladder     (+ WebP 8-bit fallback)
        │
        ▼
   variants + manifest  →  consumed by RA site build (gallery.json)
        ▲
[CI gate] test patterns → pipeline → decode → ΔE/luminance check → PASS/FAIL
```
- Runs in **GitHub Actions**. Node + sharp/libvips, libavif (`avifenc`/`avifdec`), ImageMagick
  (`compare`) for the gate. **No Terraform** (matches RA §14.3 — wrangler/bootstrap + vault tokens).

## 8. Non-functional requirements **[LOCKED]**
- **Cost:** free-tier only; R2 zero-egress; no recurring meters.
- **Reproducible from repo** — pipeline + CI fully in-repo; bus-factor mitigations documented.
- **Verifiable** — 16-bit intermediates are inspectable; the CI gate is objective, not visual vibes.

## 9. Acceptance criteria (Mike's sign-off) **[NEEDS MIKE]**
- [ ] Test patterns pass the gamma/ΔE gate through the full pipeline.
- [ ] 10-bit AVIF confirmed defect-free on his shadow-gradient references.
- [ ] Rendering intent chosen (relative+BPC vs perceptual).
- [ ] Masters source + access path (R2 prefix) confirmed.
- [ ] Encoder path chosen: two-tool (avifenc) vs custom-libvips.

## 10. Open questions **[NEEDS MIKE]**
- Deliver the **test patterns** + the tolerance he'll accept.
- **Rendering intent** for Adobe RGB → sRGB.
- Confirm **10-bit AVIF** is the target (vs 8-bit + validated dither).
- **Gamut:** sRGB for v1; Display-P3 (CICP CP=12, still 10-bit) later?
- **Width ladder / max dimension** (depends on curated scope + how large the true masters are).

## 11. Decisions to record as ADRs (once proven)
- Resize in linear-light **float scRGB** (not gamma space, not `.gamma()`).
- **10-bit AVIF** primary, 4:4:4, CICP 1/13/6; encoder path A vs B.
- **CI test-pattern build gate** as the correctness contract.

## 12. References
- libvips linear-light / shrinking: <https://github.com/libvips/libvips/wiki/HOWTO----Image-shrinking>,
  banding [#2238](https://github.com/libvips/libvips/issues/2238)
- sharp colour pipeline: <https://github.com/lovell/sharp/blob/main/docs/src/content/docs/api-colour.md>;
  8-bit AVIF limit [#4031](https://github.com/lovell/sharp/issues/4031)
- libavif CICP / avifenc: <https://github.com/AOMediaCodec/libavif/wiki/CICP>,
  <https://github.com/AOMediaCodec/libavif/blob/main/doc/avifenc.1.md>
