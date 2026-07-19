// SPDX-License-Identifier: MIT
// Phase-0 gate mechanism proof (issue #2): ΔE2000 in TS/culori (Lab D65).
// Shows the CI gate CATCHES the gamma-space darkening and PASSES the linear-light path.
import { differenceCiede2000, converter } from "culori";

const dE = differenceCiede2000();
const lab65 = converter("lab65"); // D65 Lab, per IMPLEMENTATION.md §8.2
const gray = (v8: number) => ({ mode: "rgb" as const, r: v8 / 255, g: v8 / 255, b: v8 / 255 });

const REF = gray(188);   // correct linear-light resize result (the reference)
const NAIVE = gray(128); // gamma-encoded-space resize (the defect)
const OK = gray(188);    // linear-light pipeline output

const TOL = 1.5; // illustrative Gate B max ΔE2000 (real value comes from Mike, issue #3)

const dNaive = dE(REF, NAIVE);
const dOk = dE(REF, OK);

console.log(JSON.stringify({
  labREF: lab65(REF), labNAIVE: lab65(NAIVE),
  dE_naive_vs_ref: +dNaive.toFixed(3),
  dE_linear_vs_ref: +dOk.toFixed(3),
  tolerance: TOL,
  gate_catches_naive: dNaive > TOL,
  gate_passes_linear: dOk <= TOL,
}, null, 2));

// exit non-zero if the gate would (wrongly) pass the naive path — a self-test of the gate itself
process.exit(dNaive > TOL && dOk <= TOL ? 0 : 1);
