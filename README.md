# Photons, Not Volts

A standalone, color-managed, **gamma-correct** image pipeline: it turns high-bit-depth
photographic masters into web-delivery variants **without mangling exposure curves**.

The name is the thesis — most resamplers (browsers, CMSes, a naive `sharp().resize()`)
downsample in *encoded* space, i.e. "CRT voltage, not photons," which darkens midtones and
shadows and introduces banding. This pipeline resizes in **linear light** (photons) at high
bit depth, color-manages Adobe RGB → sRGB with a defined rendering intent, and encodes to
**10-bit AVIF** (4:4:4, full-range, CICP 1/13/6) with correct color signaling — proven every
run against defensive test patterns.

**Shared subsystem.** Serves radiantatmospheres.com (curated public site) now, and the RA
archive back-catalog later. Extracted from the RA PRD §13 so both products point at one home.

## Quickstart

```bash
# Docker (zero setup) — build once, then run on a folder of masters:
docker build -t photons-export .
docker run --rm -v "$PWD/out:/out" photons-export --demo --out /out   # built-in patterns
docker run --rm -v "$PWD/masters:/in" -v "$PWD/out:/out" photons-export /in --out /out

# Native (best fidelity — Q16-HDRI float path):
brew install imagemagick libavif webp bun     # macOS
bun install
bun run demo                                   # generate + validate the pattern series
bun src/cli.ts ./masters --out ./out           # run on your own images
```

Open `out/proof/index.html` — the **proof sheet** shows, per image: the gamma bug fixed
(naive vs correct A/B), the delivered ladder with file sizes + encode fidelity, and the
container facts checked every run. Input masters are 16-bit Adobe RGB TIFF/PNG. Never JPEG.

## Validation

`bun run demo` emits a 7-pattern series, each targeting one failure mode this pipeline exists
to catch (dither → known linear answer, deep-shadow ramp, saturated beams, gray wedge,
wide-gamut Adobe RGB, night composite). Several have a mathematically-known correct answer.
Mike's own defensive patterns (issue #3) drop into the same harness and set the real tolerances.

## Testing / the gate

The trust mechanism is local — no hosted CI, no recurring meter (PRD §8):

```bash
bun test        # 7 invariant tests on the real toolchain (gamma fix, ΔE gate,
                # 10-bit/full/CICP facts, encode fidelity, ICC transform)
```

A **pre-push git hook** (`.githooks/pre-push`, auto-installed by `bun install`) runs the gate
before every push. The reproducible env is the Docker image:
`docker run --rm -v "$PWD:/app" -w /app --entrypoint bun photons-export test`.

## Layout

| Path | What |
|------|------|
| `src/` | the pipeline: `cli.ts`, `pipeline.ts` (color/resize/encode), `patterns.ts` (validation series), `gate.ts` (ΔE2000), `proof.ts` (proof sheet) |
| `test/` | invariant tests + vendored ICC profiles |
| `docs/PRD.md` | the spec (gates spec-locking — needs Mike's acceptance) |
| `docs/IMPLEMENTATION.md` | op-by-op design |
| `docs/USAGE-MIKE.md` | Mike's one-pager |
| `AGENTS.md` | rules of engagement (PR-only, issue-driven) |

## License

The **tool** — pipeline code, scripts, tests, and synthetic patterns — is [MIT](LICENSE):
anyone can use, modify, and redistribute it.

The **output** is not. Images processed by or supplied to this tool, and any variants it
produces, remain © their respective copyright holders and are **not** licensed for
republication by this tool. The pipeline embeds each rights holder's copyright/creator into
every variant (XMP/IPTC, PRD §6.4) precisely to keep that clear.

## Status

Working **spike + hand-off tool** (this repo runs today). The **spec** (`docs/PRD.md`) still
gates *locking* the `[SPIKE]` design decisions and needs **Mike Bissell's acceptance** — his
test patterns, tolerances, gamut policy, and encoder settings close the open questions. The
tool exists precisely so he can run it on his own images and decide with his eye.
