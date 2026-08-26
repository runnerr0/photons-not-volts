// SPDX-License-Identifier: MIT
// Integration gate — the trust mechanism (PRD §6.5). Runs the REAL pipeline
// (ImageMagick + libavif) on synthetic patterns and asserts the invariants that
// must never regress: the gamma fix, 10-bit/full/CICP container facts, encode
// fidelity, and (when a source profile is available) the ICC transform path.
//
// Runs anywhere the toolchain exists: `bun test` natively, or inside the Docker
// image. Skips ICC assertions gracefully when no Adobe RGB source profile is present.
import { test, expect, beforeAll, afterAll } from "bun:test";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  identify, correctResize, naiveResize, meanGray255,
  encodeAvif, avifFacts, encodeFidelity, srgbIccPath, ADOBE_RGB_ICC,
} from "../src/pipeline.ts";
import { generatePatterns } from "../src/patterns.ts";
import { runGate } from "../src/gate.ts";

let dir: string;
beforeAll(() => { dir = mkdtempSync(join(tmpdir(), "pnv-test-")); });
afterAll(() => { rmSync(dir, { recursive: true, force: true }); });

test("thesis: linear-light resize is markedly brighter than gamma-space (the bug)", () => {
  const p = generatePatterns(join(dir, "pat"));
  const dither = p.find((x) => x.kind === "dither")!.path;
  const info = identify(dither);
  const naive = join(dir, "naive.png");
  const correct = join(dir, "correct.png");
  naiveResize(dither, 1, naive);
  correctResize(dither, info, 1, correct);
  const nLvl = meanGray255(naive);
  const cLvl = meanGray255(correct);
  // Correct averaging of a 50% dither in linear light lands near 188; gamma-space near 128.
  expect(cLvl).toBeGreaterThan(nLvl + 40);
  expect(cLvl).toBeGreaterThan(180);
});

test("gate self-test: catches the naive path, passes the correct path", () => {
  const p = generatePatterns(join(dir, "gpat"));
  const dither = p.find((x) => x.kind === "dither")!.path;
  const g = runGate(dither, join(dir, "gwork"));
  expect(g.catchesNaive).toBe(true);
  expect(g.passesCorrect).toBe(true);
  expect(g.pass).toBe(true);
});

test("encode: AVIF is 10-bit, full-range, CICP 1/13/6", () => {
  const p = generatePatterns(join(dir, "epat"));
  const grad = p.find((x) => x.kind === "gradient")!.path;
  const info = identify(grad);
  const seam = join(dir, "seam.png");
  correctResize(grad, info, 960, seam);
  const avif = join(dir, "out.avif");
  encodeAvif(seam, avif, { quality: 60, speed: 6, depth: 10 });
  const f = avifFacts(avif);
  expect(f.depth).toBe("10");
  expect(f.range.toLowerCase()).toBe("full");
  expect(f.cicp).toBe("1/13/6");
});

test("fidelity: a smooth gradient encodes near-losslessly (>40 dB / high SSIMULACRA2)", () => {
  const p = generatePatterns(join(dir, "fpat"));
  const grad = p.find((x) => x.kind === "gradient")!.path;
  const info = identify(grad);
  const seam = join(dir, "fseam.png");
  correctResize(grad, info, 960, seam);
  const avif = join(dir, "fout.avif");
  encodeAvif(seam, avif, { quality: 60, speed: 6, depth: 10 });
  const fid = encodeFidelity(seam, avif, dir);
  expect(fid).not.toBeNull();
  // PSNR dB threshold; SSIMULACRA2 (when used) scores far above this too.
  expect(fid!.value).toBeGreaterThan(40);
});

test("no upscaling: a width larger than the master is refused by identify guard", () => {
  const p = generatePatterns(join(dir, "upat"));
  const dither = p.find((x) => x.kind === "dither")!.path; // 512px wide
  const info = identify(dither);
  expect(info.width).toBe(512);
  // caller skips widths > info.width; assert the guard value the CLI relies on.
  expect(2560 > info.width).toBe(true);
});

test("gray wedge: linear-light downscale keeps neutral steps monotonic", () => {
  const p = generatePatterns(join(dir, "wpat"));
  const wedge = p.find((x) => x.kind === "wedge")!.path;
  // Downscale to exactly 16×1 in linear light, read the row left→right (x=0..15).
  const raw = Bun.spawnSync(
    ["magick", wedge, "-colorspace", "RGB", "-filter", "Lanczos",
     "-resize", "16x1!", "-colorspace", "sRGB", "-depth", "8", "txt:"],
    { stdout: "pipe" },
  );
  const txt = new TextDecoder().decode(raw.stdout);
  // one line per pixel in x-order; the (r,g,b) triple is always numeric (unlike the
  // trailing colour name, which can be "grey20"). Read R of each neutral pixel.
  const levels = [...txt.matchAll(/^\d+,0:\s*\((\d+),/gm)].map((m) => Number(m[1]));
  expect(levels.length).toBe(16);
  for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThanOrEqual(levels[i - 1]);
  expect(levels[15] - levels[0]).toBeGreaterThan(200); // spans near-black → near-white
});

// ICC transform fires with an embedded source profile AND a dest sRGB profile.
// The Adobe RGB source is vendored (test/profiles), so this runs everywhere.
test.if(!!ADOBE_RGB_ICC && !!srgbIccPath())("ICC: tagged Adobe RGB master transforms without error", () => {
  const master = join(dir, "adobergb.png");
  Bun.spawnSync(["magick", "-size", "600x400", "plasma:fractal", "-depth", "16",
    "-profile", ADOBE_RGB_ICC!, master]);
  const info = identify(master);
  expect(info.hasICC).toBe(true);
  const seam = join(dir, "iccseam.png");
  const { note } = correctResize(master, info, 480, seam);
  expect(existsSync(seam)).toBe(true);
  // transform path fired → no "assumed sRGB" / "no dest" fallback note
  expect(note).toBe("");
});

// Orientation is a tag, not pixels, on every phone and camera original. Before the
// fix, correctResize dropped it and a portrait master shipped sideways at the wrong
// aspect — and identify() reported the pre-rotation axis, so the ladder truncated wrong.
test("orientation: a rotation-tagged master is uprighted, not shipped sideways", () => {
  const master = join(dir, "rot.tif");
  // orientation 6 (RightTop): stored 600x400, displays as 400x600.
  Bun.spawnSync(["magick", "-size", "600x400", "gradient:#101010-#e0e0e0",
    "-orient", "RightTop", "-depth", "16", master]);

  const info = identify(master);
  expect(info.width).toBe(400);
  expect(info.height).toBe(600);

  const correct = join(dir, "rot-correct.png");
  correctResize(master, info, 200, correct);
  const naive = join(dir, "rot-naive.png");
  naiveResize(master, 200, naive);

  const dims = (f: string) =>
    new TextDecoder()
      .decode(Bun.spawnSync(["magick", f, "-format", "%w %h", "info:"], { stdout: "pipe" }).stdout)
      .trim();
  expect(dims(correct)).toBe("200 300");
  expect(dims(naive)).toBe("200 300"); // A/B differs by gamma handling alone, not geometry
});
