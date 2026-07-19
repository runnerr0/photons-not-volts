// SPDX-License-Identifier: MIT
// Validation image series. Each pattern is synthetic (reproducible, no external
// assets) and targets ONE failure mode this pipeline exists to catch. Several
// have a mathematically-known correct answer the gate asserts. Stands in for
// Mike's own defensive patterns (issue #3); his slot into the same harness.
import { shOrThrow, ensureDir } from "./util.ts";
import { ADOBE_RGB_ICC } from "./pipeline.ts";
import { join } from "node:path";

export interface Pattern {
  name: string;
  path: string;
  kind: "dither" | "gradient" | "shadow" | "beams" | "wedge" | "wide-gamut" | "composite";
  blurb: string;
}

export function generatePatterns(dir: string): Pattern[] {
  ensureDir(dir);
  const p = (n: string) => join(dir, n);
  const out: Pattern[] = [];

  // 1. 50% black/white dither — KNOWN ANSWER: correct linear downsample → 188, naive → 128.
  const dither = p("01-dither-gray50.png");
  shOrThrow("magick", ["-size", "512x512", "pattern:gray50", "-depth", "16", dither]);
  out.push({ name: "gray50 dither", path: dither, kind: "dither",
    blurb: "50% dither → solid. Correct averaging is in linear light (→188, not 128)." });

  // 2. Full black→white gradient — tonal shifts across the whole range; must stay monotonic.
  const grad = p("02-gradient-full.png");
  shOrThrow("magick", ["-size", "1024x256", "gradient:black-white", "-depth", "16", grad]);
  out.push({ name: "full gradient", path: grad, kind: "gradient",
    blurb: "black→white ramp; watch midtone/shadow sink and banding." });

  // 3. Deep-shadow ramp (0..~8/255) — where the gamma bug and 8-bit banding hide.
  const shadow = p("03-shadow-ramp.png");
  shOrThrow("magick", ["-size", "1024x256", "gradient:black-white",
    "-evaluate", "multiply", "0.03137", "-depth", "16", shadow]);
  out.push({ name: "deep-shadow ramp", path: shadow, kind: "shadow",
    blurb: "0..8/255; beams and lowlights vanish here if mishandled." });

  // 4. Saturated colour beams on black — 4:4:4 edge retention + saturated-hue survival
  //    under compression (RA's lasers/beams lose edges under 4:2:0).
  const beams = p("04-colour-beams.png");
  const bars: string[] = [];
  const hues = ["red", "srgb(0,255,0)", "blue", "cyan", "magenta", "yellow"];
  for (const h of hues) {
    bars.push("(", "-size", "150x400", "xc:" + h, ")", "(", "-size", "30x400", "xc:black", ")");
  }
  shOrThrow("magick", ["-size", "30x400", "xc:black", ...bars, "+append", "-depth", "16", beams]);
  out.push({ name: "colour beams", path: beams, kind: "beams",
    blurb: "saturated hue bars on black; tests 4:4:4 edges + saturated survival." });

  // 5. Neutral gray step wedge (16 steps) — per-patch tonal accuracy; must stay monotonic
  //    and evenly spaced (a classic defensive pattern).
  const wedge = p("05-gray-wedge.png");
  const steps: string[] = [];
  for (let i = 0; i < 16; i++) {
    const lvl = Math.round((i * 255) / 15);
    steps.push("(", "-size", "80x300", `xc:gray(${lvl})`, ")");
  }
  shOrThrow("magick", [...steps, "+append", "-depth", "16", wedge]);
  out.push({ name: "gray step wedge", path: wedge, kind: "wedge",
    blurb: "16 neutral steps; per-patch ΔE + monotonic spacing." });

  // 6. Wide-gamut Adobe RGB target — saturated green→red gradient TAGGED Adobe RGB, so it
  //    holds colours outside sRGB. Exercises the ICC transform + gamut policy (§7.4).
  if (ADOBE_RGB_ICC) {
    const wide = p("06-wide-gamut-adobergb.png");
    shOrThrow("magick", ["-size", "800x400",
      "gradient:srgb(0,255,0)-srgb(255,0,60)", "-depth", "16",
      "-profile", ADOBE_RGB_ICC, wide]);
    out.push({ name: "wide-gamut (Adobe RGB)", path: wide, kind: "wide-gamut",
      blurb: "saturated colours tagged Adobe RGB; tests ICC transform + gamut clip." });
  }

  // 7. Night composite — dark field + bright saturated beams + a shadow gradient strip.
  //    The closest synthetic analogue to Mike's real low-light / high-sat / HDR content.
  const night = p("07-night-composite.png");
  shOrThrow("magick", ["-size", "1600x900", "xc:black",
    "-fill", "none",
    "-stroke", "cyan", "-strokewidth", "3", "-draw", "line 100,850 700,80",
    "-stroke", "magenta", "-strokewidth", "3", "-draw", "line 900,80 1500,850",
    "-stroke", "srgb(0,255,120)", "-strokewidth", "2", "-draw", "line 300,880 1300,120",
    "-blur", "0x2",
    "(", "-size", "1600x120", "gradient:black-gray(40)", ")",
    "-gravity", "South", "-composite",
    "-depth", "16", night]);
  out.push({ name: "night composite", path: night, kind: "composite",
    blurb: "dark field + saturated beams + shadow strip; closest to real RA content." });

  return out;
}
