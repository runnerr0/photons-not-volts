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
- `docs/adr/` — decision records (to be added as `[SPIKE]` items get proven and locked).

## Deploy / cost posture
Build-time only, in GitHub Actions. Free-tier, no recurring meters; masters pulled from private R2
(zero egress). No Terraform (wrangler + bootstrap script + vault-scoped tokens, per RA §14.3).
