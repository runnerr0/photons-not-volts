# photons-not-volts — agent & contributor guide

Standalone color-managed image pipeline (see `README.md`). Shared subsystem for
radiantatmospheres.com + its future archive. Extracted from the RA PRD §13.

## Workflow (non-negotiable)

1. **All changes go through pull requests.** Never commit/push to `main` directly. Branch → PR →
   review → merge.
2. **Work is driven by GitHub issues.** Every PR traces to an issue; discussion lives on the issue.
3. **Scope before code.** Implementation code only when an issue's scope is backed by a **settled**
   (`[LOCKED]`) section of `docs/PRD.md`. The pipeline sections are `[SPIKE]` today — the next step
   is proving them (a spike issue), not coding a production pipeline.
4. **Mike Bissell is the acceptance authority.** The PRD is not "done" until Mike accepts it, and
   output quality is not "correct" until it passes his test-pattern gate. Don't lock §6.2/§6.3/§6.5
   ahead of that.

## The one rule that defines this project

**Never resize in gamma-encoded space, and never `.gamma()` your way around it.** Resize in
linear-light float (scRGB) at ≥16-bit, color-manage with a defined ICC intent, and prove it against
test patterns. If a change can't demonstrate it doesn't drift the curves, it doesn't merge.

## Docs
- `docs/PRD.md` — the spec + acceptance gate. Draft; **pending Mike's acceptance.**
- `docs/USAGE-MIKE.md` — the hand-off one-pager (ships with the Docker package): run it, the open
  questions, where to give feedback.
- `CONTRIBUTING.md` — feedback channels + the PR workflow for taking changes.
- `docs/adr/` — decision records (see `docs/adr/README.md`). ADR-0001 records the engine
  choice (ImageMagick v1, cross-validated ΔE-equivalent to libvips); more added as `[SPIKE]`
  items lock.

## The gate / cost posture
Build-time only. The correctness gate runs **locally** — a `bun test` invariant suite enforced by a
pre-push git hook (`.githooks/pre-push`), reproducible via the Docker image. No hosted CI, no
recurring meters (per PRD §8; GitHub Actions minutes were the one meter, now removed). Masters stay
with Mike — the pipeline is the export tool he runs; for CI-style runs, masters pull from private R2
(zero egress). No Terraform (per RA §14.3).

## Releases (don't strand people)
Release notes render at `…/releases/tag/…`, where GitHub does **not** rebase relative links the way
it does in README rendering. A relative `../blob/main/docs/FILE.md` collapses to the broken
`/blob/blob/…` path and 404s. So:
- **Absolute URLs only** in release bodies — `https://github.com/runnerr0/photons-not-volts/blob/main/…`,
  never `../blob/main/…` or `./…`.
- **Verify before publishing:** every link returns 200; the published asset `docker load`s to the exact
  tag the notes tell users to run (`photons-export:<arch>`); and the documented run command produces
  `out/proof/index.html` from a clean download (not just a locally-built image).
