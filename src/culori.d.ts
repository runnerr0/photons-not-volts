// SPDX-License-Identifier: MIT
// culori ships no bundled types; we use only a couple of functions. Minimal ambient
// declaration keeps `tsc` honest without pulling a heavy @types dependency.
declare module "culori" {
  export function differenceCiede2000(): (a: unknown, b: unknown) => number;
  export function converter(mode: string): (color: unknown) => unknown;
}
