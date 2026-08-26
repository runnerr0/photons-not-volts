// SPDX-License-Identifier: MIT
// The image pipeline — the proven Phase-0 color path (spike/REPORT.md, PR #5),
// generalized from synthetic patterns to arbitrary masters + a full width ladder.
//
// Engine: ImageMagick Q16-HDRI (float linear light) for color+resize, libavif
// (avifenc/avifdec) for 10-bit AVIF, cwebp for the honest 8-bit floor.
// The load-bearing invariant (PRD §6.2): ICC transform to sRGB FIRST at 16-bit,
// THEN linearize → Lanczos resize in linear light → back to sRGB. Never resize in
// gamma-encoded space (that is the darkening bug this whole repo exists to kill).
import { sh, shOrThrow, ensureParent, firstExisting, which } from "./util.ts";

export interface MasterInfo {
  width: number;
  height: number;
  hasICC: boolean;
  iccDesc: string;
}

export interface AvifFacts {
  depth: string;
  range: string;
  cicp: string;
}

// Candidate locations for a destination sRGB ICC profile. Present in the Docker
// image via icc-profiles-free; may be absent on a bare dev box (then we note it).
const SRGB_ICC = firstExisting([
  process.env.PNV_SRGB_ICC ?? "",
  "/usr/share/color/icc/sRGB.icc",
  "/usr/share/color/icc/colord/sRGB.icc",
  "/usr/share/color/icc/ghostscript/srgb.icc",
  "/opt/homebrew/share/color/icc/sRGB.icc",
  `${import.meta.dir}/../test/profiles/sRGB.icc`, // vendored fallback (works on macOS too)
]);

/** Vendored Adobe RGB source profile — lets validation tag wide-gamut masters anywhere. */
export const ADOBE_RGB_ICC = firstExisting([
  `${import.meta.dir}/../test/profiles/compatibleWithAdobeRGB1998.icc`,
  "/usr/share/color/icc/compatibleWithAdobeRGB1998.icc",
]);

export function srgbIccPath(): string | null {
  return SRGB_ICC;
}

export function identify(input: string): MasterInfo {
  // -auto-orient first, so w/h are the DISPLAY dimensions. Phone and camera
  // originals record rotation as a tag rather than rotating pixels; without this
  // a portrait master reports landscape and the ladder truncates on the wrong axis.
  const r = shOrThrow("magick", [
    input + "[0]",
    "-auto-orient",
    "-format",
    "%w %h|%[profile:icc]",
    "info:",
  ]);
  const [dims, icc = ""] = r.stdout.trim().split("|");
  const [w, h] = dims.trim().split(/\s+/).map(Number);
  return {
    width: w,
    height: h,
    hasICC: icc.trim().length > 0,
    iccDesc: icc.trim(),
  };
}

/**
 * Color-correct, gamma-correct downscale to `width`, written as a 16-bit sRGB PNG
 * "seam" (inspectable, and what avifenc reads). This is the correct path.
 */
export function correctResize(
  input: string,
  info: MasterInfo,
  width: number,
  seamOut: string,
  opts: { sharpen?: boolean } = {},
): { note: string } {
  ensureParent(seamOut);
  // [0] ORIENT — EXIF/TIFF orientation normalized before anything else (IMPLEMENTATION §2.3).
  const args = [input, "-auto-orient"];
  let note = "";

  // [1] COLOR — ICC transform to sRGB first, at full precision.
  if (info.hasICC && SRGB_ICC) {
    args.push("-profile", SRGB_ICC); // embedded (Adobe RGB) → sRGB
  } else if (info.hasICC && !SRGB_ICC) {
    note = "embedded ICC but no dest sRGB.icc found → used IM sRGB colorspace";
  } else {
    note = "no embedded ICC → assumed sRGB (untagged input)";
  }

  // [2] LINEARIZE → [3] RESIZE in linear light → [4] back to 16-bit sRGB.
  args.push(
    "-depth", "16",
    "-colorspace", "RGB",          // linear light (IM Q16-HDRI float)
    "-filter", "Lanczos",
    "-resize", `${width}x`,
    "-colorspace", "sRGB",
  );
  if (opts.sharpen) args.push("-unsharp", "0x0.6+0.6+0.01"); // gentle, luminance-ish
  args.push("-depth", "16", seamOut);

  shOrThrow("magick", args);
  return { note };
}

/**
 * The WRONG way, on purpose: downscale in gamma-encoded space. Used only to render
 * the A/B proof so Mike can see the darkening the correct path avoids.
 */
export function naiveResize(input: string, width: number, out: string): void {
  ensureParent(out);
  // No -colorspace RGB: IM averages gamma-encoded values → midtones/shadows sink.
  // -auto-orient here too: the A/B must differ by gamma handling alone, not geometry.
  shOrThrow("magick", [input, "-auto-orient", "-filter", "Lanczos", "-resize", `${width}x`, out]);
}

/** Mean gray level (0..255) of an image — used by the ΔE gate on flat swatches. */
export function meanGray255(input: string): number {
  const r = shOrThrow("magick", [input, "-format", "%[fx:round(255*mean)]", "info:"]);
  return Number(r.stdout.trim());
}

export function encodeAvif(
  seam: string,
  out: string,
  opts: { quality: number; speed: number; depth: number },
): void {
  ensureParent(out);
  shOrThrow("avifenc", [
    "--depth", String(opts.depth),
    "--yuv", "444",                 // no chroma subsampling — saturated beams keep edges
    "--cicp", "1/13/6",             // sRGB primaries/transfer, full pipeline
    "--range", "full",              // full range explicit — no crushed blacks/clipped whites
    "-q", String(opts.quality),
    "-s", String(opts.speed),
    seam,
    out,
  ]);
}

export function encodeWebp(seam: string, out: string, quality: number): void {
  ensureParent(out);
  // Honest floor: lossy WebP is 8-bit + 4:2:0 by format; cannot meet the AVIF bar.
  shOrThrow("cwebp", ["-q", String(quality), "-quiet", seam, "-o", out]);
}

export function decodeAvif(avif: string, outPng: string): void {
  ensureParent(outPng);
  shOrThrow("avifdec", [avif, outPng]);
}

export interface Fidelity {
  metric: string; // "SSIMULACRA2" | "PSNR (dB)"
  value: number;  // higher = better for both
}

const HAS_SSIMULACRA2 = which("ssimulacra2");

/**
 * Encode fidelity of a variant vs its OWN pre-encode seam — pure codec damage,
 * isolated from the resize (the seam is the reference at the same resolution).
 * This is the encoder-quality instrument (open question #4), distinct from the
 * ΔE2000 colour gate.
 *
 * Prefers SSIMULACRA2 (libjxl) — the modern perceptual structural-similarity
 * metric, present in the Docker image — and falls back to PSNR in dB via IM
 * (zero-dependency). Both report higher = better. Returns null if unmeasurable.
 *
 * The decoded temp is keyed on the (unique) seam path, NOT the avif basename —
 * every image's `<width>.avif` shares a basename, so keying on it collides.
 */
export function encodeFidelity(seamPng: string, avif: string, workDir: string): Fidelity | null {
  const dec = `${seamPng}.dec.png`; // seamPng is unique per image+width
  try {
    decodeAvif(avif, dec);
  } catch {
    return null;
  }

  if (HAS_SSIMULACRA2) {
    const r = sh("ssimulacra2", [seamPng, dec]);
    const v = Number((r.stdout || r.stderr).match(/[-+]?\d*\.?\d+/)?.[0]);
    if (Number.isFinite(v)) return { metric: "SSIMULACRA2", value: +v.toFixed(2) };
  }

  // PSNR: IM prints "<dB> (<normalized>)"; the leading token is the dB value.
  const r = sh("magick", ["compare", "-metric", "PSNR", seamPng, dec, "null:"]);
  if (r.code === 2) return null;
  const tok = (r.stderr || r.stdout).trim().split(/\s+/)[0];
  const v = /inf/i.test(tok) ? 120 : Number(tok);
  return Number.isFinite(v) ? { metric: "PSNR (dB)", value: +v.toFixed(2) } : null;
}

/** Decode-side container facts for the gate: depth, range, CICP present. */
export function avifFacts(avif: string): AvifFacts {
  const info = sh("avifdec", ["--info", avif]);
  const blob = `${info.stdout}\n${info.stderr}`;
  const depth = blob.match(/depth[.: ]+(\d+)/i)?.[1] ?? "?";
  const range = blob.match(/range[.: ]+(full|limited)/i)?.[1] ?? "?";
  // avifdec prints CICP as three fields; reconstruct primaries/transfer/matrix.
  const cp = blob.match(/Color Primaries[.: ]+(\d+)/i)?.[1];
  const tc = blob.match(/Transfer Char[.: ]+(\d+)/i)?.[1];
  const mc = blob.match(/Matrix Coeffs?[.: ]+(\d+)/i)?.[1];
  const cicp = cp && tc && mc ? `${cp}/${tc}/${mc}` : "?";
  return { depth, range, cicp };
}
