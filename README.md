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

## How it works

One master in, a color-correct AVIF ladder out. The order is the whole point: color-manage and
resize in **linear light**, sharpen *after* the resize in perceptual space, and prove every run
against test patterns.

```mermaid
flowchart TD
    M["16-bit Adobe RGB master<br/>TIFF / PNG · never JPEG"]
    M --> C["<b>1 · COLOR</b><br/>Adobe RGB → sRGB · ICC · 16-bit"]
    C --> L["<b>2 · LINEARIZE</b><br/>sRGB → linear-light float (scRGB)"]
    L --> R["<b>3 · RESIZE</b><br/>Lanczos · in linear light<br/><i>the gamma-bug fix — photons, not volts</i>"]
    R --> S["<b>4 · SHARPEN</b><br/>unsharp mask · after resize · luminance-only (L*)"]
    S --> SM["<b>5 · SEAM</b><br/>16-bit sRGB PNG · inspectable · exactly what the encoder reads"]
    SM --> E["<b>6 · ENCODE</b><br/>10-bit AVIF · 4:4:4 · full-range · CICP 1/13/6"]
    SM -.-> G["ΔE2000 gate + proof sheet<br/>checked every run vs test patterns"]

    classDef stage fill:#eef6ff,stroke:#3b82f6,color:#0b2540;
    classDef hot fill:#fff4e6,stroke:#f59e0b,stroke-width:2px,color:#7c2d12;
    classDef gate fill:#f6eefe,stroke:#a855f7,color:#3b0764;
    class M,C,L,S,SM,E stage;
    class R hot;
    class G gate;
```

Stages `[1]`–`[6]` map to PRD §7 and IMPLEMENTATION §3–§5. Resizing in linear light (stage 3) is
the thesis; sharpening is a separate post-resize stage (§4, luminance-only) whose default is a
[decision for Mike](https://github.com/runnerr0/photons-not-volts/issues/10).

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
