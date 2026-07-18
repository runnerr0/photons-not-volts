// Synthetic "defensive" test patterns so the tool runs with ZERO inputs
// (`--demo`). These stand in until Mike supplies his own patterns (issue #3);
// they slot into the same gate. Mirrors the proven spike patterns (spike.sh).
import { shOrThrow, ensureDir } from "./util.ts";
import { join } from "node:path";

export interface Pattern {
  name: string;
  path: string;
  kind: "dither" | "gradient" | "shadow";
  blurb: string;
}

export function generatePatterns(dir: string): Pattern[] {
  ensureDir(dir);
  const p = (n: string) => join(dir, n);

  // 50% black/white dither — the classic downsample-in-linear-light probe.
  const stripes = p("pattern-dither-gray50.png");
  shOrThrow("magick", ["-size", "512x512", "pattern:gray50", "-depth", "16", stripes]);

  // Full black→white gradient — reveals tonal shifts across the whole range.
  const grad = p("pattern-gradient.png");
  shOrThrow("magick", ["-size", "1024x256", "gradient:black-white", "-depth", "16", grad]);

  // Deep-shadow ramp (0..~8/255) — where the gamma bug and 8-bit banding hide.
  const shadow = p("pattern-shadow-ramp.png");
  shOrThrow("magick", [
    "-size", "1024x256", "gradient:black-white",
    "-evaluate", "multiply", "0.03137",
    "-depth", "16", shadow,
  ]);

  return [
    { name: "gray50 dither", path: stripes, kind: "dither",
      blurb: "50% dither → solid; correct averaging happens in linear light." },
    { name: "full gradient", path: grad, kind: "gradient",
      blurb: "black→white ramp; watch for midtone/shadow sink." },
    { name: "deep-shadow ramp", path: shadow, kind: "shadow",
      blurb: "0..8/255; where beams and lowlights disappear if mishandled." },
  ];
}
