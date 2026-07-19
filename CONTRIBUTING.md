# Contributing to photons-not-volts

Two ways to help, and you don't need to be a coder for the first one.

## 1. Give feedback (no GitHub needed)

This tool exists to be *judged by eye* on a calibrated display — that judgment is the most
valuable input there is. When you run it (see `docs/USAGE-MIKE.md`), open the proof sheet and tell
us what your eye flags: a shadow that's crushed, a color that's off, a size that's wrong, an
encoder setting that's too soft or too heavy.

- **Easiest:** reply to the **"RA website developers" email thread.** Plain prose is fine — "the
  deep shadows on image 3 look muddy" is exactly the kind of feedback we want.
- **Structured:** open a **GitHub issue** on the repo if you'd rather track a specific point.

The open questions we specifically need answered are listed in `docs/USAGE-MIKE.md` → *What we need
from you*, and tracked as `[needs-mike]` / `[decision]` issues.

## 2. Contribute changes (PRs)

The workflow (from `AGENTS.md`, the repo's authority) is deliberately simple and non-negotiable:

1. **Everything goes through a pull request.** Never push to `main`. Branch → PR → review → merge.
2. **Work is issue-driven.** Every PR traces to an issue; the discussion lives on the issue. Open
   an issue first (or comment on an existing one) so scope is agreed before code.
3. **Scope before code.** Production pipeline code only lands once the relevant `docs/PRD.md`
   section is `[LOCKED]`. The color/encode sections are `[SPIKE]` today — pending Mike's acceptance —
   so changes there are about *proving* the approach, not hardening it prematurely.
4. **The one rule:** never resize in gamma-encoded space, never `.gamma()` around it. If a change
   can't demonstrate it doesn't drift the curves, it doesn't merge.

### Running the gate before you push

The correctness gate is local — no cloud, no account, no cost:

```bash
bun install        # once — also installs the pre-push git hook
bun test           # the invariant gate (gamma fix, ΔE, 10-bit/CICP facts, fidelity, ICC)
```

The **pre-push hook** runs the gate automatically before every push (native toolchain preferred,
Docker fallback). A push whose gate fails should not be opened as a PR until it's green.

### Branches & commits

- Branch names: `feat/…`, `fix/…`, `spike/…`, `docs/…`.
- Reference the issue in the PR (`Refs #N`).
- Keep PRs scoped to one issue where you can.

## License

The **code** is [MIT](LICENSE) — contributions are accepted under MIT. The **images** processed by
or produced with this tool are **not** covered: they remain © their respective copyright holders
and are never licensed for republication by this tool.
