#!/usr/bin/env bun
// SPDX-License-Identifier: MIT
// photons-export — the hand-off tool. Mike runs this against his own masters
// (or with --demo, against synthetic patterns and nothing else), and it emits
// a delivery ladder + a proof sheet he reviews in his browser. He keeps the
// masters; the tool goes to him.
//
//   photons-export <input-dir> [--out ./out] [options]
//   photons-export --demo                       # zero inputs, just prove it
//
import { readdirSync, statSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { log, warn, ensureDir, which } from "./util.ts";
import {
  identify, correctResize, naiveResize, meanGray255,
  encodeAvif, encodeWebp, avifFacts, srgbIccPath, encodeFidelity,
} from "./pipeline.ts";
import { generatePatterns } from "./patterns.ts";
import { runGate } from "./gate.ts";
import { renderProof, type ProofImage } from "./proof.ts";

const MASTER_EXT = new Set([".tif", ".tiff", ".png"]);
const AB_WIDTH = 480; // the A/B comparison is rendered at the smallest grid tier

interface Opts {
  inputDir: string | null;
  out: string;
  widths: number[];
  quality: number;
  speed: number;
  webpQuality: number;
  depth: number;
  demo: boolean;
  sample: number;
  sharpen: boolean;
}

function parseArgs(argv: string[]): Opts {
  const o: Opts = {
    inputDir: null, out: "./out", widths: [480, 960, 1600, 2560],
    quality: 60, speed: 6, webpQuality: 82, depth: 10,
    demo: false, sample: 0, sharpen: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--demo") o.demo = true;
    else if (a === "--sharpen") o.sharpen = true;
    else if (a === "--out") o.out = next();
    else if (a === "--widths") o.widths = next().split(",").map((x) => parseInt(x, 10));
    else if (a === "--quality" || a === "-q") o.quality = parseInt(next(), 10);
    else if (a === "--speed" || a === "-s") o.speed = parseInt(next(), 10);
    else if (a === "--webp-quality") o.webpQuality = parseInt(next(), 10);
    else if (a === "--depth") o.depth = parseInt(next(), 10);
    else if (a === "--sample") o.sample = parseInt(next(), 10);
    else if (a === "-h" || a === "--help") { printHelp(); process.exit(0); }
    else if (!a.startsWith("-")) o.inputDir = a;
    else { warn(`unknown flag ${a}`); }
  }
  return o;
}

function printHelp() {
  log(`photons-export — color-managed, gamma-correct export + proof sheet

USAGE
  photons-export <input-dir> [--out ./out] [options]
  photons-export --demo                 run on built-in synthetic patterns (no inputs)

OPTIONS
  --out <dir>          output dir (default ./out)
  --widths a,b,c,d     ladder widths (default 480,960,1600,2560)
  -q, --quality <n>    AVIF quality 0-100 (default 60)
  -s, --speed <n>      avifenc speed 0-10 (default 6)
  --webp-quality <n>   WebP quality (default 82)
  --depth <n>          AVIF bit depth (default 10)
  --sample <n>         process only the first n images (0 = all)
  --sharpen            add gentle output sharpening (off by default — honest resize)

Input masters: 16-bit Adobe RGB TIFF/PNG (also accepts existing PNGs). No JPEG.
Output: <out>/<image>/<width>.avif + .webp, and <out>/proof/index.html`);
}

function listMasters(dir: string): string[] {
  return readdirSync(dir)
    .filter((f) => MASTER_EXT.has(extname(f).toLowerCase()))
    .map((f) => join(dir, f))
    .filter((f) => statSync(f).isFile())
    .sort();
}

function checkTools() {
  const need = ["magick", "avifenc", "avifdec", "cwebp"];
  const missing = need.filter((t) => !which(t));
  if (missing.length) {
    warn(`missing tools: ${missing.join(", ")}. Use the Docker image (see docs/USAGE-MIKE.md).`);
    process.exit(2);
  }
  // Q16-HDRI gives the float deep-shadow precision the thesis relies on (PRD §6.2).
  // Q16 still fixes the gamma-space darkening; warn rather than fail.
  const ver = Bun.spawnSync(["magick", "-version"], { stdout: "pipe" });
  const banner = ver.stdout ? new TextDecoder().decode(ver.stdout) : "";
  if (!/HDRI/i.test(banner)) {
    warn("ImageMagick is Q16 (not HDRI) — gamma fix works, but deep-shadow float precision is reduced.");
    warn("For reference fidelity install HDRI natively (brew install imagemagick). See docs/USAGE-MIKE.md.");
  }
}

async function main() {
  const opts = parseArgs(Bun.argv.slice(2));
  checkTools();
  ensureDir(opts.out);
  const proofAssets = join(opts.out, "proof", "assets");
  ensureDir(proofAssets);
  const work = join(opts.out, ".work");
  ensureDir(work);

  // Resolve inputs. Demo (or no input dir) → synthetic patterns so it always runs.
  let masters: string[];
  let demo = opts.demo;
  const purposeByName = new Map<string, string>();
  if (opts.demo || !opts.inputDir) {
    if (!opts.inputDir) log("no input dir given → demo mode (synthetic patterns)");
    const patterns = generatePatterns(join(work, "patterns"));
    for (const p of patterns) purposeByName.set(basename(p.path, extname(p.path)), p.blurb);
    masters = patterns.map((p) => p.path);
    demo = true;
  } else {
    masters = listMasters(opts.inputDir);
    if (masters.length === 0) {
      warn(`no TIFF/PNG masters in ${opts.inputDir}`);
      process.exit(1);
    }
  }
  if (opts.sample > 0) masters = masters.slice(0, opts.sample);

  // Always run the gate on a dither pattern (generated fresh — independent of inputs).
  log("running correctness gate…");
  const gatePattern = generatePatterns(join(work, "gate")).find((p) => p.kind === "dither")!.path;
  const gate = runGate(gatePattern, work);
  log(`  gate: naive ${gate.naiveLevel}/255 vs correct ${gate.refLevel}/255 → ${gate.pass ? "PASS" : "FAIL"}`);

  const proofImages: ProofImage[] = [];
  for (const master of masters) {
    const name = basename(master, extname(master));
    log(`processing ${name}…`);
    const info = identify(master);
    let note = "";

    // A/B (the headline): naive vs correct at the smallest tier, as PNG for
    // universal viewability (don't let AVIF decode confound the comparison).
    const abW = Math.min(AB_WIDTH, info.width);
    const abNaive = join(proofAssets, `${name}-naive.png`);
    const abCorrect = join(proofAssets, `${name}-correct.png`);
    naiveResize(master, abW, abNaive);
    const r = correctResize(master, info, abW, abCorrect, { sharpen: opts.sharpen });
    note = r.note;

    // Delivery ladder — correct path → seam → AVIF + WebP, per width.
    const variants = [];
    for (const w of opts.widths) {
      if (w > info.width) continue; // never upscale a master
      const seam = join(work, `${name}-${w}.png`);
      correctResize(master, info, w, seam, { sharpen: opts.sharpen });
      const avif = join(opts.out, name, `${w}.avif`);
      const webp = join(opts.out, name, `${w}.webp`);
      encodeAvif(seam, avif, { quality: opts.quality, speed: opts.speed, depth: opts.depth });
      encodeWebp(seam, webp, opts.webpQuality);
      const fidelity = encodeFidelity(seam, avif, work); // pure encode fidelity vs the seam
      variants.push({ width: w, avifRel: `../${name}/${w}.avif`, webpRel: `../${name}/${w}.webp`, fidelity });
    }
    if (variants.length === 0) {
      warn(`${name}: master (${info.width}px wide) smaller than all ladder widths — skipped ladder`);
      continue;
    }

    const largest = variants[variants.length - 1];
    const facts = avifFacts(join(opts.out, name, `${basename(largest.avifRel)}`));

    proofImages.push({
      name, master: info,
      abNaiveRel: `assets/${name}-naive.png`,
      abCorrectRel: `assets/${name}-correct.png`,
      naiveLevel: meanGray255(abNaive),
      correctLevel: meanGray255(abCorrect),
      variants, facts, note,
      purpose: purposeByName.get(name),
    });
  }

  const html = renderProof({
    demo, outDir: opts.out,
    settings: {
      widths: opts.widths, quality: opts.quality, speed: opts.speed,
      webpQuality: opts.webpQuality, depth: opts.depth,
    },
    gate, images: proofImages, srgbIcc: srgbIccPath(),
  });
  const proofPath = join(opts.out, "proof", "index.html");
  await Bun.write(proofPath, html);

  log("");
  log(`✓ ${proofImages.length} image(s) → ${opts.out}`);
  log(`✓ proof sheet → ${proofPath}`);
  log(`  gate: ${gate.pass ? "PASS" : "FAIL"}`);
  process.exit(gate.pass ? 0 : 1);
}

main().catch((e) => {
  console.error(`\n✗ ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});
