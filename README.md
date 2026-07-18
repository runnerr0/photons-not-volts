# Photons, Not Volts

A standalone, color-managed, **gamma-correct** image pipeline: it turns high-bit-depth
photographic masters into web-delivery variants **without mangling exposure curves**.

The name is the thesis — most resamplers (browsers, CMSes, a naive `sharp().resize()`)
downsample in *encoded* space, i.e. "CRT voltage, not photons," which darkens midtones and
shadows and introduces banding. This pipeline resizes in **linear light** (photons) at high
bit depth, color-manages Adobe RGB → sRGB with a defined rendering intent, and encodes to
**10-bit AVIF** with correct color signaling — proven every build against defensive test
patterns.

**Shared subsystem.** Serves radiantatmospheres.com (curated public site) now, and the RA
archive back-catalog later. Extracted from the RA PRD §13 so both products point at one home.

> Status: **draft / pre-implementation.** The spec (`docs/PRD.md`) gates everything and needs
> **Mike Bissell's acceptance** before any code. Bootstrapped MVP, same workflow as the RA repo.
