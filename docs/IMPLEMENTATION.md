# Implementation & design guide — photons-not-volts

> **Status: DESIGN PLAN.** Op-by-op spec for the pipeline in `docs/PRD.md` §7. Snippets are
> illustrative, not final code. Nothing here is implementation-ready until the PRD's [SPIKE]
> sections are proven and locked (see §12, phased plan). House rules: **TypeScript on bun**
> (no Python), GitHub Actions, free-tier only, no Terraform.

## 1. Toolchain (pinned)

| Tool | Role | Notes |
|---|---|---|
| bun (≥1.1) | runtime, S3 client, subprocess driver | `Bun.S3Client` speaks R2 natively; `Bun.spawn` for CLIs |
| sharp / libvips | linearize, resize, sharpen, PNG16 I/O | prebuilt binaries; **not** used for the ICC step (see §3.1) or AVIF encode |
| `vips` CLI | ICC transform with explicit intent | lcms2 under the hood; the only place intent/BPC are controllable |
| libavif: `avifenc`, `avifdec` | AVIF encode / gate decode + container inspection | reference encoder — the trust-critical seam |
| `cwebp` + `webpmux` | WebP fallback encode + XMP injection | |
| culori (TS) | ΔE2000, Lab D65 conversion in the CI gate | replaces ImageMagick `compare`, which cannot do CIEDE2000 |

All tool versions pinned in CI (apt/brew pins or vendored static builds) and recorded in the
gate config (§8.6) — a toolchain bump is a gate event, not a silent upgrade.

## 2. Intake

### 2.1 Source
Private R2 bucket, e.g. `r2://<masters-bucket>/masters/<id>/master.tif` — 16-bit Adobe RGB
TIFF or PNG, flattened. **No PSD in CI.** Read via `Bun.S3Client` with a read-only, prefix-
scoped R2 API token stored as a GitHub Actions secret. R2 egress is $0; the real meter is
**GH Actions minutes** — which is why §7 (variant store) exists.

### 2.2 Clearance signal — concrete definition
Default-deny needs a checkable signal. It is:

- `r2://<masters-bucket>/clearance.json` — exported by the RA #6 rights ledger (that repo
  owns the ledger; we only *consume* the export). Schema per entry:

```json
{
  "sha256": "<content hash of the master file>",
  "cleared": true,
  "title": "…",
  "credit": "Mike Bissell / Coil Visuals",
  "copyright": "© 2026 Mike Bissell",
  "creator": "Mike Bissell"
}
```

- The pipeline computes SHA-256 of every pulled master and requires a matching entry with
  `cleared: true`. **Hash-keyed, not filename-keyed** — a rename cannot smuggle an
  uncleared file through.
- No entry / `cleared: false` → the image is **skipped** (listed prominently in the build
  summary), not an error. It *is* a build failure if an image explicitly named in the
  build request is uncleared.

### 2.3 Input validation (fail-fast, per image)
- Bit depth is 16; refuse 8-bit masters.
- An embedded ICC profile is present, or the file is tagged Adobe RGB. **If the profile is
  missing or unknown: fail that image — never guess a source space.** (Default-deny applies
  to color, too.)
- No alpha (masters are flattened); refuse if present.
- Apply EXIF orientation normalization (`vips autorot` semantics) before anything else —
  masters *should* be pre-normalized, but the pipeline must not depend on it.

## 3. Color path — op by op

Order is load-bearing (PRD §7.2): ICC **before** linearization, because scRGB conversion
assumes the sRGB transfer curve and Adobe RGB is pure ~γ2.2 — mis-linearization is worst in
shadows.

### 3.1 Stage 1 — ICC transform, Adobe RGB → sRGB, 16-bit
**sharp's high-level API does not expose rendering intent or the transform pipeline order —
this step must go through libvips directly.** Use the `vips` CLI (subprocess; keeps the
step inspectable and its flags pinnable):

```
vips icc_transform master.tif stage1.v srgb \
  --embedded --input-profile AdobeRGB1998.icc \
  --intent relative --depth 16
```

- `--embedded` prefers the master's embedded profile; `--input-profile` is the fallback
  for tagged-but-profile-less files (vendored copy of Adobe RGB (1998) in-repo).
- Intent is **pinned to relative colorimetric** — with matrix profiles, lcms executes
  "perceptual" as relative anyway, and BPC is a no-op (identical zero black points). Do
  not surface intent as a knob; the knob is gamut policy (§3.2).
- Output stays 16-bit (`--depth 16`), full resolution.

### 3.2 Gamut policy hook (Mike's §7.4 decision)
- **Option 1, hard clip:** stage 1 as-is (relative colorimetric clips at the boundary).
- **Option 2, gamut compression:** inserted **before** stage 1's destination transform, as
  a TS pass on the float buffer: convert to OKLCh, compress chroma above a knee toward the
  sRGB boundary (CSS Color 4-style gamut mapping is the reference algorithm), then
  transform. Spike-only until chosen.
- **Option 3, P3 target:** stage 1 targets Display P3 instead of sRGB; encode signals
  CICP **12/13/6**. Same pipeline otherwise.
- The spike renders one saturated master all three ways for the proof sheet (§10).

### 3.3 Stages 2–4 — linearize, resize, sharpen, return (one sharp invocation)
Input is now honest sRGB 16-bit, so sharp's fixed colourspace ops are correct:

```ts
await sharp("stage1.png")
  .pipelineColourspace("scrgb")            // linearize: sRGB EOTF⁻¹ → float linear
  .resize({ width, kernel: "lanczos3" })   // resize in linear light
  .sharpen({ sigma })                      // see §4 — runs post-resize in sharp's op order
  .toColourspace("rgb16")                  // return: linear → 16-bit encoded sRGB
  .withMetadata()                          // attach sRGB ICC to the inspectable seam
  .png({ compressionLevel: 6 })            // 16-bit PNG (libvips writes ushort → PNG16)
  .toFile(`seam/${hash}/${width}.png`);
```

- **≥16-bit end-to-end:** the only sub-16-bit representations in the whole pipeline are
  the final encodes (10-bit AVIF, 8-bit WebP).
- **Overshoot/clamp:** Lanczos in linear float produces negative and >1.0 overshoot near
  hard edges (ringing); values are clamped at the `rgb16` conversion. Ringing visibility
  near clipped highlights is a named proof-sheet checkpoint, not an invisible default.
- **The seam is the contract:** `seam/<hash>/<width>.png` (16-bit sRGB PNG — PNG, not
  TIFF, because **avifenc does not read TIFF**) is inspectable, is the gate's pre-codec
  reference (§8.2), and is exactly what the encoder consumes.

## 4. Output sharpening

- **Where:** post-resize, **not in linear light**. libvips' `sharpen` converts internally
  to LABS and sharpens **L\* only** — perceptual-space, luminance-only, so no chroma
  fringing and no linear-space dark-halo exaggeration. sharp's fixed operation order runs
  it after resize; the internal LABS round-trip makes it perceptual regardless of
  `pipelineColourspace`.
- **Default:** mild — `sharpen({ sigma: 0.7 })`, uniform across the ladder to start.
- **[NEEDS MIKE]:** the proof sheet includes sharpened-vs-unsharpened A/B at two ladder
  widths; his pick (including "none") becomes the pinned default via ADR.

## 5. Encode

### 5.1 AVIF (primary)

```
avifenc --depth 10 --yuv 444 --cicp 1/13/6 --range full \
        -q <Q> -s <S> --ignore-icc \
        --xmp meta/<hash>.xmp \
        seam/<hash>/<width>.png out/<hash>/<width>.avif
```

- `--depth 10 --yuv 444 --cicp 1/13/6 --range full` — every one of these is **verified by
  the gate on the decoded file** (§8.4); limited range would crush blacks/whites, the
  exact failure class this project exists to prevent.
- `-q <Q> -s <S>`: quality/speed are **named, pinned constants** in the gate config
  (starting point for the spike: `-q 60 -s 4`), approved by Mike, and inseparable from the
  gate tolerances (§8.5). Changing either without re-baselining fails the build.
- `--ignore-icc`: policy is **nclx-only** — no ICC payload in AVIF variants. Decoders
  prefer ICC when both are present; dual signaling invites disagreement. Gate asserts no
  ICC present.
- **Spike comparison — MC=0 identity vs MC=6:** at 4:4:4, `--cicp 1/13/0` encodes RGB
  directly (no YCbCr conversion or its rounding) at some compression cost. Measured on
  file size + gate ΔE across the pattern set; winner locked by ADR.
- Why two-tool at all: prebuilt sharp is 8-bit-AVIF-only (`.avif({bitdepth:10})` errors on
  the stock binary — sharp #4031); and independently of that, the reference libavif
  encoder plus an inspectable seam is the right shape for a trust-critical path.

### 5.2 WebP (fallback — honestly limited)
- Lossy WebP is **8-bit and 4:2:0 by format** — it cannot meet the AVIF bar. It is a floor
  for non-AVIF browsers, nothing more, and the manifest marks it as such.
- **Dither:** yes by default, pending spike validation — a TS Floyd–Steinberg pass at the
  16→8-bit quantization (raw ushort buffer from sharp → per-channel error diffusion →
  `sharp(raw).webp({ quality })` — then `webpmux -set xmp` for metadata). If Mike's shadow
  ramps show no visible benefit vs straight quantization, drop it via ADR. PRD §2's own
  argument (8-bit ramps band without error diffusion) is why the default is on.

## 6. Metadata & attribution

- **Every variant** (AVIF and WebP) embeds an XMP packet generated in TS from the
  clearance entry (§2.2): `dc:creator`, `dc:rights`, `xmpRights:Marked=True`,
  `photoshop:Credit`. AVIF: `avifenc --xmp`; WebP: `webpmux -set xmp`. The gate spot-checks
  presence on one variant per image.
- **Burned-in credit pixels:** the pipeline never crops or inpaints pixels — masters pass
  through geometrically intact except for resize. Structured credit lives in XMP + the
  manifest; whether the burned-in credit *stays visible* in the delivered crop is a
  presentation decision that is **Mike's sign-off (PRD §6.4), recorded per-image in the
  manifest** — not a pipeline default.
- Manifest (`manifest.json`, consumed by RA's `gallery.json` build): per image —
  master hash, variant URLs + intrinsic w/h + format + bitdepth, credit/copyright fields,
  pipeline version, gate result reference.

## 7. Variant store & caching (the GH-minutes meter)

- **Output bucket:** `r2://<variants-bucket>/v/<master-sha256>/<width>.<ext>` +
  `v/<master-sha256>/meta.json`. Content-hash keyed → idempotent by construction.
- **Build algorithm:** list masters + clearance manifest → compute wanted variant keys →
  batch existence-check against the variants bucket → **pull and process only misses**.
  A no-change build touches zero master bytes and encodes nothing.
- **Cache key includes the pipeline fingerprint** (§8.6 config hash): a change to encoder
  flags, toolchain versions, sharpening, or ladder widths invalidates exactly the affected
  variants, deliberately.
- Why this matters: masters are 100–200 MB 16-bit TIFFs. R2 egress is $0, but GH Actions
  minutes are the real meter (PRD §8's free-tier NFR) — cold-rebuilding the catalog every
  push is how a "free" pipeline stops being free.
- **Public exposure is the consumer's job, not pnv's.** pnv writes *keys* to the variants
  bucket; it does not decide how that bucket is served to browsers. The RA site owns that. RA's
  DNS stays with its ISP (not on Cloudflare), so an R2 custom domain is not available — instead
  the RA site serves variants through a **Cloudflare Pages Function bound to the variants
  bucket**, under its own site domain (e.g. `/img/<sha256>/<width>.<ext>`); access is an R2
  binding, not public R2. See **RA `docs/adr/0005`**. Consequence for §6: the manifest's
  **variant URLs are paths under the consumer's site domain** (base supplied by the consumer's
  build config), not hard-coded here. The masters bucket stays private and is never web-exposed.

## 8. CI correctness gate

Two stages, because they isolate different failures: **Gate A** proves the color path
(pre-codec, tight), **Gate B** proves the delivered artifact (post-codec, budgeted).
ImageMagick `compare` is not used anywhere — it cannot compute CIEDE2000.

### 8.1 Inputs
- **Synthetic patterns (from Mike):** gray ramp, deep-shadow ramp, saturated gradients,
  known reference patches — stored in-repo as 16-bit Adobe RGB masters with a JSON
  sidecar of patch coordinates + reference values.
- **Real-image golden set:** 3–5 Mike-selected masters covering worst cases (deep-shadow
  photograph, saturated laser/beam frame). Golden per-image gate stats stored as JSON.

### 8.2 Gate A — color path, pre-codec
Compare `seam/<hash>/<width>.png` (16-bit) against reference patch values.
- Convert: PNG16 → normalize → sRGB EOTF⁻¹ → linear → XYZ(D65) → **Lab D65/2°**
  (culori `lab65` — the whitepoint convention is pinned in config; no D50 ambiguity).
- Per patch: `differenceCiede2000()` on lab65 values → **mean and max** ΔE2000.
- Default thresholds (pending Mike): patch **max ≤ 0.5** — the color path alone has no
  codec excuse; it should be near-exact.
- Ramps: monotonic in relative luminance Y along the ramp axis (row-averaged), tolerance
  ε = 0 pre-codec.

### 8.3 Gate B — delivered artifact, post-codec

```
avifdec --depth 16 out/<hash>/<width>.avif decoded.png
```

Same Lab-D65 ΔE2000 machinery against the same references:
- Defaults (pending Mike): per-patch **mean ≤ 1.0, max ≤ 2.0** at the pinned `-q`/`-s`.
- Ramps: row-averaged Y non-decreasing within **ε = 0.0005** (codec-noise allowance) and
  no step exceeding a banding threshold (adjacent-sample ΔY cap — catches posterization
  that monotonicity alone misses).
- The **codec-loss budget is these thresholds minus Gate A's** — pinned jointly with the
  encoder settings (§8.5).

### 8.4 Container verification (every AVIF variant)
Parse `avifdec --info` output; **fail the build** unless: depth = 10, format = 4:4:4,
CICP = 1/13/6 (or the locked MC=0 triplet), **range = full**, no ICC payload. Spot-check
XMP presence (§6).

### 8.5 Fail-the-build logic

```ts
const fail = (why: string) => { failures.push(why); };

for (const p of patterns) {
  const a = gateA(p);                       // seam vs reference
  if (a.maxDE > cfg.gateA.maxDE) fail(`A ${p.id}: maxΔE ${a.maxDE}`);
  if (!a.rampsMonotonic)         fail(`A ${p.id}: ramp non-monotonic`);
  const b = gateB(p);                       // decoded AVIF vs reference
  if (b.meanDE > cfg.gateB.meanDE || b.maxDE > cfg.gateB.maxDE) fail(`B ${p.id}: ΔE`);
  if (!b.rampsMonotonic(cfg.gateB.epsilon)) fail(`B ${p.id}: ramp`);
  if (!containerOk(p))                      fail(`container ${p.id}`);
}
for (const g of goldenSet) {
  const s = gateB(g);                       // decoded vs its own 16-bit seam
  if (regressed(s, g.goldenStats, cfg.slack)) fail(`golden ${g.id} regressed`);
}
if (failures.length) { report(failures); process.exit(1); }
```

Golden-set comparison is decoded-AVIF-vs-its-own-seam (isolates codec behavior on real
content); "regressed" = any stat worse than golden beyond configured slack.

### 8.6 Flag pinning
`gate.config.json` holds, together: encoder flags (`-q`, `-s`, depth, yuv, cicp, range),
tolerances, toolchain versions, sharpen sigma, whitepoint convention. Its hash is the
**pipeline fingerprint** (§7). CI recomputes the flags actually used and fails on any
mismatch with the pinned config — tolerances can never silently outlive the settings they
were calibrated for.

## 9. Proof sheet (Mike's real-display sign-off)

The gate proves regression; the proof sheet proves the **baseline** — closing the PRD §6.5
posture ("assume every stage mangles curves, *including the display*"), which CI alone
cannot close because CI has no display.

- Every run emits static `proof/index.html` (GH Actions artifact; optionally mirrored to a
  private R2 preview prefix): per changed image, a swipe/side-by-side A/B of the 16-bit
  seam PNG (reference) vs the delivered AVIF variant, at 100% zoom; the synthetic ramps
  full-width; the §3.2 gamut-policy triptych and §4 sharpening A/B while those decisions
  are open.
- Viewing protocol printed on the page: calibrated display, 100% zoom, dark surround,
  Chrome **and** Safari (different AVIF decoders — decode-side correctness is checked
  where it actually varies).
- Sign-off is recorded on the tracking GitHub issue; the accepted run's pipeline
  fingerprint (§8.6) is quoted in the sign-off comment.

## 10. Edge cases (explicit policies)

| Case | Policy |
|---|---|
| Master missing/unknown ICC profile | Fail that image; never guess a source space (§2.3) |
| 8-bit or alpha-bearing master | Refuse (§2.3) |
| EXIF orientation | Normalize first, always (§2.3) |
| Lanczos overshoot in linear | Clamp at rgb16 return; ringing near clipped highlights is a named proof-sheet checkpoint (§3.3) |
| Uncleared master | Skip + report; fail only if explicitly requested (§2.2) |
| Master smaller than a ladder width | Never upscale; ladder truncates at intrinsic width, manifest records it |
| Encoder flag drift | Build fails via fingerprint mismatch (§8.6) |
| sharp-under-bun binding trouble | sharp ships bun-compatible prebuilds; if a version regresses, the affected stage falls back to the `vips` CLI (`vips resize` respects a linear pipeline via `vips colourspace scrgb` … `rgb16`) — same ops, same flags, still no Python |

## 11. What is deliberately NOT here

No CMS/gallery/lightbox (RA repo), no rights ledger (RA #6 — we consume its export), no
runtime scaling, no PSD parsing, no JPEG, no Terraform, no recurring meters.

## 12. Phased build plan — spike first, then lock

**Phase 0 — the spike (proves PRD §6.2/§6.3/§6.5; nothing locks before it):**
1. Two synthetic patterns (gray ramp + saturated gradient) + one real saturated master.
2. Build the minimal path: §3.1 → §3.3 → §5.1 → Gate A/B on those inputs.
3. **Wrong-order demo:** run scRGB-before-ICC deliberately, publish the ΔE delta and
   shadow-ramp comparison on the proof sheet — makes §7.2's claim visible, not asserted.
4. MC=0 vs MC=6 measurement; gamut-policy triptych render; sharpening A/B.
5. Output: spike report + proof sheet → Mike's input round (patterns, tolerances, gamut
   policy, quality settings, 10-bit confirm, path A/B).

**Phase 1 — lock:** Mike's decisions land → PRD §6.2/§6.3/§6.5 → `[LOCKED]`, ADRs written
(linear-float order, encoder path, CICP/MC choice, gamut policy, gate contract). Gate
hardened: two-stage split, flag pinning, golden set seeded with Mike's picks.

**Phase 2 — production:** full width ladder, manifest, XMP embedding, WebP + dither
decision executed, credit-pixel presentation per Mike, variant store live.

**Phase 3 — archive scale:** batch/backfill mode for the RA back-catalog; same pipeline,
same gate, only the intake list grows.
