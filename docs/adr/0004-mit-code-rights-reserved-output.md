# ADR-0004 — MIT for the code; images stay © their holders

**Status:** Accepted (2026-07-19)

## Context

The tool should be freely usable and community-maintainable. But the whole reason it exists
is to process copyrighted photographs whose rights holders (Mike and other RA shooters) are
explicit that the images are **not** free to republish — a thread-stated hard requirement.
Code license and content rights must not be conflated.

## Decision

- **The code is MIT** — pipeline, scripts, tests, synthetic patterns. Anyone may use it.
- **The output is not licensed by this tool.** Images processed/produced/supplied remain
  © their respective copyright holders; no republication right is granted.

Recorded in `LICENSE` (MIT text + a SCOPE note), the README License section, SPDX headers on
source, and a footer on every generated proof sheet. The pipeline also embeds each holder's
copyright/creator into every variant (XMP/IPTC, PRD §6.4).

## Consequences

- Contributions are accepted under MIT.
- The copyright-holder line is currently "the photons-not-volts contributors" — to be set to
  a name/entity once repo ownership (§14.2) is settled.
