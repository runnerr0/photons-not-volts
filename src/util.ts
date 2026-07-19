// SPDX-License-Identifier: MIT
// Small shell + fs helpers. The pipeline orchestrates proven CLI tools
// (ImageMagick Q16-HDRI + libavif), so everything funnels through sh().
import { mkdirSync, existsSync } from "node:fs";
import { dirname } from "node:path";

export interface ShResult {
  ok: boolean;
  code: number;
  stdout: string;
  stderr: string;
}

/** Run a command, capturing output. Never throws — inspect .ok. */
export function sh(cmd: string, args: string[]): ShResult {
  const p = Bun.spawnSync([cmd, ...args], { stdout: "pipe", stderr: "pipe" });
  return {
    ok: p.exitCode === 0,
    code: p.exitCode ?? -1,
    stdout: p.stdout ? new TextDecoder().decode(p.stdout) : "",
    stderr: p.stderr ? new TextDecoder().decode(p.stderr) : "",
  };
}

/** Run a command; throw with context if it fails. Use for must-succeed steps. */
export function shOrThrow(cmd: string, args: string[]): ShResult {
  const r = sh(cmd, args);
  if (!r.ok) {
    throw new Error(
      `\`${cmd} ${args.join(" ")}\` failed (exit ${r.code})\n${r.stderr || r.stdout}`,
    );
  }
  return r;
}

export function ensureDir(path: string): void {
  if (!existsSync(path)) mkdirSync(path, { recursive: true });
}

export function ensureParent(filePath: string): void {
  ensureDir(dirname(filePath));
}

export function which(bin: string): boolean {
  return sh("sh", ["-c", `command -v ${bin}`]).ok;
}

/** First existing path from candidates, or null. */
export function firstExisting(paths: string[]): string | null {
  for (const p of paths) if (p && existsSync(p)) return p;
  return null;
}

export const log = (msg: string) => console.log(msg);
export const warn = (msg: string) => console.log(`  ! ${msg}`);
