# ADR-0003 — Correctness gate runs locally, not in hosted CI

**Status:** Accepted (2026-07-19)

## Context

PRD §6.5 makes a correctness gate the trust mechanism. The original plan ran it in GitHub
Actions. But PRD §8 requires "free-tier only, no recurring meters" and explicitly names
**GitHub Actions minutes as the real meter**. The repo also sits on a borrowed account whose
ownership is unsettled (§14.2), and Actions was billing-blocked in practice.

## Decision

**Run the gate locally, not in hosted CI.** Three layers, no cloud:
1. `bun test` — the invariant suite (`test/pipeline.test.ts`) on the real toolchain.
2. A **pre-push git hook** (`.githooks/pre-push`, auto-installed by `bun install` via the
   `prepare` script) that runs the gate before every push.
3. The tool's **built-in per-run ΔE gate** — every export is itself a regression check.

The Docker image is the reproducible environment: `docker run … --entrypoint bun photons-export test`.

## Consequences

- No recurring meter, no account/billing dependency — on-spec with §8.
- Enforcement is local: a contributor can `--no-verify`, so the gate is a strong default,
  not a hard server-side block. Acceptable for a small trusted team; revisit if that changes.
- `.github/workflows/ci.yml` was removed.
