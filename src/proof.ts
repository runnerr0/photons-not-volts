// SPDX-License-Identifier: MIT
// Proof sheet generator — the artifact Mike actually reviews. A self-contained,
// dark-themed HTML page he opens in his own browser on his calibrated display
// (PRD §6.5: "his eyes prove the baseline"). It shows, per image, the gamma bug
// being fixed (A/B), the delivered ladder, and the container facts the gate checks.
import { statSync } from "node:fs";
import { join } from "node:path";
import type { MasterInfo, AvifFacts, Fidelity } from "./pipeline.ts";
import type { GateResult } from "./gate.ts";

export interface ProofVariant {
  width: number;
  avifRel: string;
  webpRel: string;
  fidelity: Fidelity | null; // encode fidelity vs seam (higher = better); null if unmeasured
}
export interface ProofImage {
  name: string;
  master: MasterInfo;
  abNaiveRel: string;
  abCorrectRel: string;
  naiveLevel: number;
  correctLevel: number;
  variants: ProofVariant[];
  facts: AvifFacts;
  note: string;
  purpose?: string; // what this validation pattern tests (demo mode)
}
export interface ProofData {
  demo: boolean;
  outDir: string;
  settings: { widths: number[]; quality: number; speed: number; webpQuality: number; depth: number };
  gate: GateResult;
  images: ProofImage[];
  srgbIcc: string | null;
}

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function kb(path: string): string {
  try {
    return `${Math.round(statSync(path).size / 1024)} KB`;
  } catch {
    return "—";
  }
}

function factsOk(f: AvifFacts): boolean {
  return f.depth === "10" && f.range.toLowerCase() === "full" && f.cicp === "1/13/6";
}

export function renderProof(data: ProofData): string {
  const s = data.settings;
  const g = data.gate;
  const when = new Date().toISOString().replace("T", " ").slice(0, 16) + " UTC";

  const imageBlocks = data.images
    .map((img) => {
      const ladder = img.variants
        .map(
          (v) => `
        <figure class="tile">
          <img src="${esc(v.avifRel)}" alt="${esc(img.name)} @ ${v.width}px" loading="lazy">
          <figcaption>${v.width}px · AVIF ${kb(join(data.outDir, v.avifRel))} · WebP ${kb(join(data.outDir, v.webpRel))}${v.fidelity ? ` · ${v.fidelity.value} ${esc(v.fidelity.metric)}` : ""}</figcaption>
        </figure>`,
        )
        .join("");
      const ok = factsOk(img.facts);
      return `
    <section class="card">
      <h3>${esc(img.name)} <span class="dim">— ${img.master.width}×${img.master.height}${img.master.hasICC ? ", ICC-tagged" : ", untagged"}</span></h3>
      ${img.purpose ? `<p class="purpose">validates: ${esc(img.purpose)}</p>` : ""}
      ${img.note ? `<p class="note">${esc(img.note)}</p>` : ""}

      <div class="ab">
        <figure>
          <img src="${esc(img.abNaiveRel)}" alt="naive">
          <figcaption><b class="bad">THE BUG</b> · gamma-space resize · avg ${img.naiveLevel}/255</figcaption>
        </figure>
        <figure>
          <img src="${esc(img.abCorrectRel)}" alt="correct">
          <figcaption><b class="good">CORRECT</b> · linear-light resize · avg ${img.correctLevel}/255</figcaption>
        </figure>
      </div>
      <p class="dim center">↑ Same image, same size. Left sinks midtones/shadows by ~${Math.abs(img.correctLevel - img.naiveLevel)} levels. Does the right side look right on your display?</p>

      <h4>Delivered ladder (10-bit AVIF, 4:4:4, full-range) <span class="dim">— fidelity = encoded vs pre-encode reference, higher = better (PSNR &gt;40 dB or SSIMULACRA2 &gt;85 ≈ visually clean)</span></h4>
      <div class="ladder">${ladder}</div>
      <p class="facts ${ok ? "good" : "bad"}">container: depth ${esc(img.facts.depth)}-bit · range ${esc(img.facts.range)} · CICP ${esc(img.facts.cicp)} ${ok ? "✓" : "✗ (expected 10 / full / 1-13-6)"}</p>
    </section>`;
    })
    .join("");

  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Photons, Not Volts — proof sheet${data.demo ? " (demo)" : ""}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: #0b0b0d; color: #e6e6ea; font: 15px/1.55 system-ui, sans-serif; }
  .wrap { max-width: 1100px; margin: 0 auto; padding: 32px 20px 80px; }
  h1 { font-size: 26px; margin: 0 0 4px; }
  h3 { margin: 0 0 6px; font-size: 18px; }
  h4 { margin: 20px 0 8px; font-size: 13px; text-transform: uppercase; letter-spacing: .06em; color: #9a9aa6; }
  .dim { color: #8a8a95; font-weight: 400; }
  .center { text-align: center; }
  .lede { color: #b8b8c2; max-width: 70ch; }
  .banner { border-radius: 10px; padding: 14px 18px; margin: 20px 0; font-weight: 600; }
  .banner.good { background: #10331d; border: 1px solid #1f7a41; }
  .banner.bad  { background: #3a1414; border: 1px solid #a12b2b; }
  .good { color: #58d982; } .bad { color: #ff6b6b; }
  .card { background: #131317; border: 1px solid #26262e; border-radius: 12px; padding: 20px; margin: 22px 0; }
  .purpose { color: #8fb8e0; font-size: 13px; margin: 0 0 6px; }
  .note { color: #cdbd7a; font-size: 13px; margin: 0 0 10px; }
  .ab { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
  .ab img { width: 100%; border-radius: 8px; background: #000; image-rendering: auto; }
  figure { margin: 0; } figcaption { font-size: 12px; color: #9a9aa6; margin-top: 6px; }
  .ladder { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; align-items: end; }
  .tile img { width: 100%; border-radius: 6px; background: #000; }
  .facts { font-size: 12px; margin-top: 10px; font-variant-numeric: tabular-nums; }
  .kv { display: grid; grid-template-columns: max-content 1fr; gap: 2px 16px; font-size: 13px; color: #b8b8c2; }
  ol { color: #cdcdd6; } ol b { color: #fff; }
  code { background: #1e1e25; padding: 1px 5px; border-radius: 4px; font-size: 12px; }
  @media (max-width: 720px) { .ladder { grid-template-columns: repeat(2,1fr); } }
</style></head>
<body><div class="wrap">
  <h1>Photons, Not Volts — proof sheet${data.demo ? " <span class='dim'>(demo patterns)</span>" : ""}</h1>
  <p class="lede">This page is the whole ask, Mike. It ran your kind of images through the new
  export pipeline and shows the result. <b>Open it on your calibrated display and trust your eye.</b>
  Everything below is our proposed default — tell us where your eye disagrees and we change it.</p>

  <div class="banner ${g.pass ? "good" : "bad"}">
    ${g.pass ? "✓" : "✗"} Correctness gate ${g.pass ? "PASSED" : "FAILED"} —
    the gamma-space defect resolves to ${g.naiveLevel}/255, correct linear-light to ${g.refLevel}/255
    (${g.darkeningDelta} levels of shadow/midtone that the old script was throwing away).
    ΔE2000 naive-vs-correct = ${g.dE_naive} (tol ${g.tolerance}, set by you — issue #3).
  </div>

  <div class="kv">
    <span>Generated</span><span>${when}</span>
    <span>Width ladder</span><span>${s.widths.join(" / ")} px</span>
    <span>AVIF</span><span>${s.depth}-bit · 4:4:4 · CICP 1/13/6 · full range · q${s.quality} · speed ${s.speed}</span>
    <span>WebP floor</span><span>8-bit · q${s.webpQuality} (honest fallback only)</span>
    <span>Dest sRGB ICC</span><span>${data.srgbIcc ? esc(data.srgbIcc) : "not found on host — see per-image notes"}</span>
  </div>

  ${imageBlocks}

  <h4>What we assumed — where does your eye disagree?</h4>
  <ol>
    <li><b>10-bit AVIF</b> as the target (vs 8-bit + dither). Look at the shadow ramps — clean?</li>
    <li><b>Width ladder ${s.widths.join("/")}</b> — right sizes for the portfolio / lightbox?</li>
    <li><b>Gamut = sRGB clip</b> for v1. Want the wider Display-P3 path on your most saturated shots? (say the word)</li>
    <li><b>Encoder quality q${s.quality}</b> — these settings shape your images more than the widths. The per-tile <b>fidelity score</b> (PSNR, or SSIMULACRA2 in the Docker build) quantifies codec damage vs bytes; your eye is still the judge. Too soft? Too heavy?</li>
    <li>Your own <b>defensive test patterns</b> would replace our synthetic ones and set the real tolerance (issue #3).</li>
  </ol>
  <p class="dim">No rush — whenever you're back. <b>Feedback:</b> reply to the "RA website
    developers" thread with anything your eye flags, or open a GitHub issue. Contributing changes?
    see <code>CONTRIBUTING.md</code>.</p>
  <p class="dim" style="margin-top:24px;border-top:1px solid #26262e;padding-top:12px;font-size:12px;">
    The tool is MIT-licensed (anyone may use it). These images are <b>not</b> — they remain
    © their copyright holders and are not licensed for republication by this tool.</p>
</div></body></html>`;
}
