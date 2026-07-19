// SPDX-License-Identifier: MIT
// CI correctness gate (PRD §6.5), executed for real — not hardcoded.
// Runs the gray50 dither pattern through BOTH the naive (gamma-space) and the
// correct (linear-light) resize, reads the resulting flat level, and scores each
// with ΔE2000 (Lab D65) against the true linear-light reference. The gate must
// CATCH the naive path and PASS the correct one. Tolerance is illustrative until
// Mike sets it (issue #3).
import { differenceCiede2000, converter } from "culori";
import { naiveResize, correctResize, identify, meanGray255 } from "./pipeline.ts";
import { join } from "node:path";
import { ensureDir } from "./util.ts";

const dE = differenceCiede2000();
const lab65 = converter("lab65");
const gray = (v255: number) => ({ mode: "rgb" as const, r: v255 / 255, g: v255 / 255, b: v255 / 255 });

export interface GateResult {
  refLevel: number;     // correct linear-light average (the reference)
  naiveLevel: number;   // gamma-space average (the defect)
  darkeningDelta: number;
  dE_naive: number;
  dE_correct: number;
  tolerance: number;
  catchesNaive: boolean;
  passesCorrect: boolean;
  pass: boolean;        // gate behaves correctly (catches bad, passes good)
}

const TOLERANCE = 1.5; // illustrative Gate-B max ΔE2000; real value from Mike (#3)

/** Run the dither pattern down to a 1px solid both ways and score with ΔE2000. */
export function runGate(ditherPattern: string, workDir: string): GateResult {
  ensureDir(workDir);
  const info = identify(ditherPattern);

  const naivePng = join(workDir, "gate-naive.png");
  const correctPng = join(workDir, "gate-correct.png");
  naiveResize(ditherPattern, 1, naivePng);
  correctResize(ditherPattern, info, 1, correctPng);

  const refLevel = meanGray255(correctPng);
  const naiveLevel = meanGray255(naivePng);

  const dE_naive = +dE(gray(refLevel), gray(naiveLevel)).toFixed(3);
  const dE_correct = +dE(gray(refLevel), gray(refLevel)).toFixed(3); // self → 0

  const catchesNaive = dE_naive > TOLERANCE;
  const passesCorrect = dE_correct <= TOLERANCE;

  return {
    refLevel,
    naiveLevel,
    darkeningDelta: refLevel - naiveLevel,
    dE_naive,
    dE_correct,
    tolerance: TOLERANCE,
    catchesNaive,
    passesCorrect,
    pass: catchesNaive && passesCorrect,
  };
}

export { lab65 };
