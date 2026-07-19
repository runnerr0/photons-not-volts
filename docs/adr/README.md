# Architecture Decision Records

Short records of decisions that shaped this repo — the *why* behind choices that
aren't obvious from the code. Format is MADR-lite: Status · Context · Decision ·
Consequences. Referenced from `AGENTS.md`.

| ADR | Decision | Status |
|-----|----------|--------|
| [0001](0001-resize-engine-imagemagick.md) | Resize engine: ImageMagick Q16-HDRI (v1) | Accepted |
| [0002](0002-two-tool-avifenc-encode-path.md) | Encode path: two-tool (seam PNG → avifenc) | Accepted |
| [0003](0003-local-gate-not-hosted-ci.md) | Correctness gate runs locally, not hosted CI | Accepted |
| [0004](0004-mit-code-rights-reserved-output.md) | MIT for the code; images stay © their holders | Accepted |
| [0005](0005-encode-fidelity-metric.md) | Encode-fidelity metric: PSNR, SSIMULACRA2 when present | Accepted |

Decisions still `[NEEDS MIKE]` (gamut policy, encoder quality, 10-bit confirm, tolerances)
live in the PRD and as GitHub issues until he weighs in — they become ADRs once locked.
