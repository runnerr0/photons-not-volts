# Review of the draft PRD (Fable) — and how it was resolved

> Fable-model critical review of the *first* PRD draft, from two lenses: (1) imaging/color-science
> correctness, (2) "would Mike sign this?". **Every point below has been folded into the current
> `PRD.md` §7 + `IMPLEMENTATION.md`.** Kept here as the rationale trail for the dedicated session.

## Verdict
Strong skeleton, not acceptance-ready as first drafted — it contained one self-contradiction, one
technically-wrong pipeline diagram, a fallback that silently violated the quality bar, and a
[NEEDS MIKE] question that asked him to choose between two identical options. All fixed.

## Must-fix findings (all now applied)
1. **Pipeline op-order was wrong.** First draft: `scRGB → resize → ICC`. Converting to scRGB assumes
   sRGB transfer; feeding Adobe RGB in mis-linearizes (worst in shadows). **Fix:** ICC transform
   first, then linearize/resize (PRD §7.2, IMPL §3.1). A wrong-order demo is a spike deliverable.
2. **§1 "no gamut clipping" was unachievable** under sRGB-only v1 (AdobeRGB→sRGB clips). **Fix:**
   reworded to "no *unmanaged* color loss"; gamut handling is now an explicit Mike decision (§7.4).
3. **Rendering-intent question was moot.** For matrix profiles, lcms "perceptual" → relative, and
   BPC is a no-op. **Fix:** intent pinned to relative colorimetric; the real question is gamut policy.
4. **WebP fallback contradicted our own rules** (lossy WebP is forced 8-bit *and* 4:2:0). **Fix:**
   stated honestly; dither decision made a spike item.

## Tooling corrections (all now applied)
- `avifenc` can't read TIFF → **16-bit PNG** seam.
- ImageMagick `compare` can't compute ΔE2000 → **TypeScript (culori)**, Lab D65/2°, mean+max.
- CICP needs explicit **full range** (`-r full`); gate verifies it. MC=0 vs 1/13/6 is a spike.
- nclx-only (no ICC in AVIF) precedence policy.
- Gate must test the **display** too (browser proof sheet), not just encode+decode.

## Gaps Mike would demand (all now in the docs)
Soft-proof/approval workflow → the **proof sheet** (§9). **Output sharpening** (IMPL §4).
**XMP/IPTC copyright embedded in every variant** (§6.4 / IMPL §6). A concrete **clearance signal**
(IMPL §2.2). A **variant store/caching** layer — GH Actions minutes are the real meter (IMPL §7).
Encoder **quality settings** as a Mike decision. Codec-loss budget tied to those settings.

## Kept (Fable endorsed)
SPIKE/LOCKED/NEEDS-MIKE taxonomy; the "photons not volts" thesis; adversarial CI posture; two-tool
architecture with an inspectable seam; 4:4:4 justified by the actual content; hard scope boundaries.
