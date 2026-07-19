# PRD — Photons, Not Volts — color-managed, gamma-correct image pipeline

> **Status: DRAFT — pending Mike Bissell's acceptance. Not implementation-ready.**
> This spec gates all code (see `AGENTS.md`). Sections marked **[LOCKED]** are settled;
> **[SPIKE]** are proposed-but-unproven and must be validated before locking; **[NEEDS MIKE]**
> require his input to close. Detailed op-by-op design lives in `docs/IMPLEMENTATION.md`;
> the review that shaped this draft is `docs/REVIEW-fable.md`.

## 1. Purpose

A standalone, build-time image pipeline that converts high-bit-depth photographic **masters**
into web-delivery **variants** (a responsive AVIF ladder + fallback) with provably correct
color and tonality — no darkened midtones, no shadow banding, **no unmanaged color loss**
(Adobe RGB → sRGB necessarily discards out-of-sRGB colors; *how* is an explicit, Mike-chosen
policy — §7.4). It is a **shared subsystem**: radiantatmospheres.com (curated public site)
consumes it now; the RA archive back-catalog consumes it later. Extracted from RA PRD §13 so
there is one home, one truth. This repo owns *image processing only* — **not** the
rights/clearance ledger (RA #6), the gallery UI (RA #8), or site infra.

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

### 6.1 Intake **[NEEDS MIKE — ownership + handoff]**
**Ownership model:** Mike owns and retains the source masters. This pipeline is the
**export/ingest tool Mike runs himself** — the modern replacement for his legacy export
script — **not** a service that takes custody of his masters. It must run in two contexts from
the same code: **(a) Mike runs it locally** against his master library (PSD-derived 16-bit
TIFF/PNG), and **(b) CI runs it** against cleared masters staged in a **private Cloudflare R2**
bucket (zero egress; pulled on cold builds). The R2 staging path and who populates it is the
open handoff (§7.6, §10).
- Input: **cleared 16-bit masters** (TIFF/PNG), Adobe RGB. Masters are Mike's; do not parse PSD
  in CI (masters arrive flattened).
- **Default-deny:** process an image only if it is marked cleared upstream via a **hash-keyed**
  clearance signal (not filename — a rename can't smuggle an uncleared file through). See
  `IMPLEMENTATION.md` §2.2. No clearance → not built.
- Idempotent, content-hash keyed — re-encode only what changed.

### 6.2 Color-managed, gamma-correct resize **[SPIKE → the core requirement]**
Order is load-bearing (see §7.2):
- **ICC transform Adobe RGB → sRGB *first*, at 16-bit**, via lcms `icc_transform`
  (**ImageMagick Q16-HDRI is the v1 engine — ADR-0001**; libvips is ΔE-equivalent, cross-validated).
  Intent is **pinned to relative colorimetric** — with matrix profiles like Adobe RGB and sRGB,
  lcms executes "perceptual" as relative anyway and black-point compensation is a no-op
  (identical black points), so intent is *not* the open question; **gamut policy is** (§7.4).
- **Then linearize** (sRGB → float scRGB), **resize** in linear light (Lanczos3), then convert
  back to 16-bit sRGB. Float means no 8-bit rounding → the #2238 banding does not occur.
  Linearizing *before* the ICC transform would mis-linearize Adobe RGB (scRGB assumes the sRGB
  transfer curve), worst in the shadows — hence ICC first.
- **Never** resize in gamma-encoded space; **never** use `.gamma()` as a workaround (it bands).
- Preserve **≥16-bit precision end-to-end** until the final encode.

### 6.3 Encode **[SPIKE]**
- **Primary: 10-bit AVIF, 4:4:4** (no chroma subsampling — RA's saturated beams/lasers lose edges
  under 4:2:0), signaled **CICP `1/13/6` (sRGB) with FULL range explicit** — a limited-range
  encode crushes blacks/clips whites. Depth, 4:4:4, CICP, and range are **gate-verified** on the
  decoded file every build.
  - Reality: **prebuilt `sharp` is 8-bit AVIF only** — `.avif({bitdepth:10})` errors on the stock
    binary ([#4031](https://github.com/lovell/sharp/issues/4031)). Two paths:
    - **(A) two-tool** *(favored — v1, ADR-0001/0002):* **ImageMagick Q16-HDRI** (or libvips) resize → **16-bit sRGB PNG** intermediate (avifenc does
      not read TIFF) → **`avifenc --depth 10 --yuv 444 --cicp 1/13/6 --range full`** (libavif
      reference encoder). Inspectable seam; reference-grade encoder.
    - **(B) single-tool:** custom libvips built with 10-bit aom/libheif, `sharp.avif({bitdepth:10})`
      end-to-end. Cleaner code, adds a custom-libvips CI build. **[NEEDS MIKE / decision]**
  - **Signaling policy: nclx (CICP) only, no embedded ICC** in AVIF variants — decoders prefer ICC
    when both are present; dual signaling invites disagreement. Gate-enforced.
  - **Spike comparison:** matrix coefficient **0 (identity/RGB)** vs **6 (BT.601)** — at 4:4:4,
    MC=0 skips YCbCr rounding entirely at some compression cost. Decided by measurement.
  - **Encoder quality/speed settings are named, pinned, and Mike-approved** — they shape his images
    more than the width ladder, and the gate tolerances are tied to them. **[NEEDS MIKE]**
- **Fallback: WebP** — honestly limited: lossy WebP is **8-bit *and* 4:2:0 by format**, so it
  cannot meet the AVIF bar and exists only as a floor for non-AVIF browsers. Error-diffusion dither
  at the 16→8-bit step is evaluated in the spike; kept or dropped by ADR on Mike's ramps.
- Responsive width ladder — **proposed default: 480 / 960 / 1600 / 2560** (grid uses the small
  tiers, lightbox the 2560 "retina" tier). Final widths pending confirmation against true master
  sizes **[NEEDS MIKE]**.

### 6.4 Output **[SPIKE]**
- Emit the variant ladder + a **manifest** (per-image: variant URLs, intrinsic w/h, format,
  bitdepth, credit/copyright) consumed by the RA build's `gallery.json`.
- **Metadata:** embed **XMP/IPTC copyright + creator into *every* variant** (AVIF and WebP), not
  just the manifest — stripped-metadata web derivatives of a rights holder's masters are a demand,
  not a nicety.
- **Attribution / burned-in credit pixels:** credit is currently burned into pixels. Structured
  credit lives in XMP + the manifest; whether the burned-in credit stays visible in the delivered
  crop is a per-image presentation decision that is **Mike's sign-off**. **[NEEDS MIKE]**

### 6.5 CI correctness gate **[SPIKE → the trust mechanism]**
Two instruments, because they prove different things (detail in `IMPLEMENTATION.md` §8–§9):
- **CI gate (regression proof):** Mike's defensive test patterns run through the *real* pipeline
  every build; output is decoded back to 16-bit and checked — per-patch **ΔE2000 (mean AND max)**
  in **Lab D65/2°**, monotonicity of gray/shadow ramps, and container facts (depth, 4:4:4, CICP,
  **full range**). ΔE2000 is computed in **TypeScript (culori)** — ImageMagick `compare` cannot
  compute CIEDE2000. Tolerances are **pinned together with the named encoder quality settings**
  (codec loss is part of the budget); drift of either fails the build. A **real-image golden
  regression set** runs alongside the synthetic patterns.
- **Proof sheet (baseline proof):** every run emits a static HTML A/B page (master-derived
  reference vs delivered variant, plus the ramps) for Mike to review **in real browsers on his
  calibrated display**. CI proves nothing regressed; his eyes prove the baseline is right — this
  closes the "assume the display mangles curves" loop that CI alone cannot.
- Posture: assume every stage (encoder, decoder, **display**) mangles curves until proven otherwise.

## 7. Pipeline design (proposed) **[SPIKE]**

### 7.1 Stage flow

```
Mike's masters — 16-bit Adobe RGB TIFF/PNG, cleared, private R2 (zero-egress pull)
        │
        ▼
[1] COLOR      ICC transform Adobe RGB → sRGB, 16-bit, relative colorimetric
        │      (gamut policy applied here — see §7.4, the real decision)
        ▼
[2] LINEARIZE  sRGB → scRGB float (true linear light, no quantization)
        │
        ▼
[3] RESIZE     Lanczos3, in linear float
        │
        ▼
[4] RETURN     scRGB → 16-bit sRGB, then mild luminance-only output sharpening
        │
        ▼
[5] SEAM       16-bit sRGB PNG intermediate — inspectable, and what avifenc reads
        │      (PNG, not TIFF: avifenc does not accept TIFF)
        ▼
[6] ENCODE     avifenc → 10-bit AVIF, 4:4:4, CICP 1/13/6, FULL range   (primary)
               WebP fallback — honestly limited: lossy WebP is 8-bit 4:2:0 by format
        │
        ▼
   variant ladder + manifest (+ XMP/IPTC copyright in every file) → RA site build
        ▲
[TRUST] CI gate: ΔE2000 + monotonic-ramp checks on decoded output, every build
        + a per-run PROOF SHEET Mike reviews in a real browser on a real display
```

### 7.2 Why the order matters (the one-sentence version)

The linearize step (`scRGB`) assumes its input uses the **sRGB transfer curve**; Adobe RGB
uses a pure ~2.2 gamma, so linearizing *before* the ICC transform mis-linearizes every
pixel — worst in the shadows, exactly the region this pipeline exists to protect. ICC
first, then linearize, then resize. This ordering is the spike's first proof: we will
demonstrate the wrong-order result side-by-side so the failure is visible, not theoretical.

### 7.3 Encode and color signaling

- **Primary: 10-bit AVIF, 4:4:4** (no chroma subsampling — saturated beams/lasers lose
  edges under 4:2:0), signaled **CICP 1/13/6 with full range explicit**. A limited-range
  encode crushes blacks and clips whites — the gate verifies range, depth, and CICP on
  every build. Every AVIF-capable browser decodes 10-bit (AV1 Main Profile mandates it).
- Spike comparison: matrix coefficient **0 (identity/RGB)** vs **6 (BT.601)** — identity
  skips YCbCr rounding entirely at some compression cost; decided by measurement, not taste.
- Signaling policy: **nclx (CICP) only, no embedded ICC** in AVIF variants — dual
  signaling invites decoder disagreement. Gate-enforced.
- **Fallback: WebP, stated honestly.** Lossy WebP is hard-limited by the format to
  **8-bit, 4:2:0** — it cannot meet the bar set for AVIF and exists only as a floor for
  non-AVIF browsers. Error-diffusion dither at the 16→8-bit step is evaluated in the spike
  to suppress shadow banding; kept or dropped by ADR based on Mike's ramps.
- Encoder path: **(A) two-tool** (ImageMagick Q16-HDRI v1 — or libvips/sharp → 16-bit PNG seam → `avifenc`, the libavif
  reference encoder) vs **(B) custom-libvips single-tool**. A is favored: an auditable
  seam plus the reference encoder, no custom CI toolchain build. **[NEEDS MIKE / decision]**

### 7.4 Gamut policy — the real decision **[NEEDS MIKE]**

Honesty first: **Adobe RGB → sRGB necessarily discards colors outside sRGB.** No sRGB
pipeline can promise "no gamut clipping"; what this pipeline promises is **no *unmanaged*
color loss** — every out-of-gamut color is handled by an explicit policy Mike chooses:

1. **Hard clip** (relative colorimetric) — accurate in-gamut, saturated colors flatten
   at the sRGB boundary and lose gradation.
2. **Gamut compression** — compress high-chroma regions toward the boundary, preserving
   gradation at the cost of slight desaturation of the most extreme colors.
3. **Display-P3 delivery, now not later** (10-bit AVIF, CICP 12/13/6) — most of the
   Adobe RGB saturation survives on modern displays; sRGB-capped browsers still clip.

The spike renders one of Mike's most saturated masters all three ways for the proof sheet.

Note on rendering intent (why it is *not* the question): the standard Adobe RGB and sRGB
profiles are matrix profiles — lcms silently executes "perceptual" as relative
colorimetric, and black-point compensation is a no-op between them (identical black
points). Intent is therefore pinned to **relative colorimetric**; the meaningful choice
is the gamut policy above.

### 7.5 Trust mechanism

Two instruments, because they prove different things:

- **CI gate (regression proof):** Mike's defensive test patterns run through the *real*
  pipeline every build; output is decoded back to 16-bit and checked — per-patch ΔE2000
  (mean and max) in Lab D65/2°, monotonicity of gray/shadow ramps, and container facts
  (depth, 4:4:4, CICP, full range). Tolerances are pinned *together with* the named
  encoder quality settings, since codec loss is part of the budget; the build fails on
  drift of either. Real-image golden set alongside synthetic patterns.
- **Proof sheet (baseline proof):** every run emits a static HTML A/B page — master-derived
  reference vs delivered variant, plus the ramps — for Mike to review in real browsers on
  his calibrated display. CI proves nothing regressed; Mike's eyes prove the baseline was
  right. This closes the §6.5 posture: the display is a stage too, and it gets verified.

Runs via a local gate (ADR-0003, not GitHub Actions); bun + TypeScript + **ImageMagick Q16-HDRI**
(v1; libvips cross-validated) + libavif; ΔE2000 computed in
TypeScript (no ImageMagick `compare` — it cannot compute CIEDE2000). Variants cached in an
R2 output bucket, content-hash keyed, so cold builds don't re-pull or re-encode the world.
No Terraform (per RA §14.3).

### 7.6 What Mike is being asked to accept

Accepting this PRD means accepting **the approach**: linear-light float resize in the
order of §7.1; 10-bit 4:4:4 full-range AVIF as primary with an honestly-limited WebP
floor; correctness enforced by the CI gate *and* his own proof-sheet review; nothing
locked until the spike proves it on his patterns.

Open questions that need his input to close:

1. **Test patterns + tolerances** — deliver the patterns; set mean/max ΔE2000 and ramp rules.
2. **Gamut policy** — clip vs compression vs P3-now (§7.4), after seeing the three renders.
3. **10-bit confirm** — 10-bit AVIF as target, judged on his shadow-gradient references
   via the proof sheet (vs 8-bit + validated dither).
4. **Encoder quality settings** — the named `avifenc` quality/speed values (these shape his
   images more visibly than the width ladder, and the gate tolerances are tied to them).
5. **Ingest handoff** — Mike keeps the masters and runs the pipeline himself (it replaces his
   legacy export script); confirm the local-run ergonomics + the R2 staging path/prefix and
   clearance-manifest handshake with RA #6 for CI runs.
6. **Encoder path** — two-tool (A, favored) vs custom-libvips (B).

## 8. Non-functional requirements **[LOCKED]**
- **Cost:** free-tier only; R2 zero-egress; no recurring meters. The real meter is **GitHub
  Actions minutes** — mitigated by the content-hash-keyed R2 variant store (`IMPLEMENTATION.md` §7).
- **Reproducible from repo** — pipeline + CI fully in-repo; bus-factor mitigations documented.
- **Verifiable** — 16-bit intermediates are inspectable; the CI gate is objective, not visual vibes.

## 9. Acceptance criteria (Mike's sign-off) **[NEEDS MIKE]**
- [ ] Test patterns pass the gamma/ΔE gate through the full pipeline.
- [ ] 10-bit AVIF confirmed defect-free on his shadow-gradient references.
- [ ] **Gamut policy chosen** (clip vs compression vs P3-now, from the three spike renders).
- [ ] **Proof sheet reviewed and approved on Mike's calibrated display.**
- [ ] **Encoder quality settings approved.**
- [ ] Masters source + access path (R2 prefix) confirmed.
- [ ] Encoder path chosen: two-tool (avifenc) vs custom-libvips.

## 10. Open questions **[NEEDS MIKE]**
- Deliver the **test patterns** + the tolerance he'll accept.
- **Gamut policy** — clip vs compression vs **Display-P3 now** (§7.4), after the three spike renders.
- Confirm **10-bit AVIF** is the target (vs 8-bit + validated dither).
- **Encoder quality/speed settings** (tied to the gate tolerances).
- **Width ladder / max dimension** — proposed **480 / 960 / 1600 / 2560**; confirm against true
  master sizes.

## 11. Decisions to record as ADRs (once proven)
- Resize in linear-light **float scRGB**, **ICC-transform-first** ordering (not gamma space, not `.gamma()`).
- **10-bit AVIF** primary, 4:4:4, full-range; CICP 1/13/6 vs MC=0; encoder path A vs B; nclx-only.
- **Gamut policy** (clip / compression / P3).
- **CI test-pattern build gate + proof sheet** as the correctness contract.

## 12. References
- libvips linear-light / shrinking: <https://github.com/libvips/libvips/wiki/HOWTO----Image-shrinking>,
  banding [#2238](https://github.com/libvips/libvips/issues/2238)
- sharp colour pipeline: <https://github.com/lovell/sharp/blob/main/docs/src/content/docs/api-colour.md>;
  8-bit AVIF limit [#4031](https://github.com/lovell/sharp/issues/4031)
- libavif CICP / avifenc: <https://github.com/AOMediaCodec/libavif/wiki/CICP>,
  <https://github.com/AOMediaCodec/libavif/blob/main/doc/avifenc.1.md>
- AV1 Main Profile mandates 10-bit decode (universal 10-bit AVIF decode support): AV1 spec §A.2
