# Run it yourself, Mike — you keep the masters

This is the new export pipeline as a tool **you** run against **your own** images. Nothing
leaves your machine. It's the modern replacement for the old export script — the point is for
you to run it, look at the result on your calibrated display, and tell us where your eye
disagrees. No rush; whenever you're back.

## The 30-second version

```bash
git clone <repo> && cd photons-not-volts
docker build -t photons-export .          # one-time, ~1 min (no registry to pull from yet)

# see it work on built-in test patterns first (no inputs needed):
docker run --rm -v "$PWD/out:/out" photons-export --demo --out /out
open out/proof/index.html                 # ← the whole point: look at this in your browser

# then run it on a folder of your own masters:
docker run --rm -v "$PWD/masters:/in" -v "$PWD/out:/out" photons-export /in --out /out
open out/proof/index.html
```

Masters = 16-bit TIFF or PNG, Adobe RGB. It also happily takes your existing PNGs. Never JPEG.
Output: for each image a `480/960/1600/2560` AVIF+WebP ladder, plus **`out/proof/index.html`** —
the proof sheet, which is the only thing we actually need you to look at.

## Two ways to run it — your call

**A. Native (best fidelity — recommended if you're on a Mac).** Gives the full float
deep-shadow precision the whole thesis is about (Q16-HDRI):
```bash
brew install imagemagick libavif webp bun     # macOS
git clone <repo> && cd photons-not-volts && bun install
bun src/cli.ts --demo --out ./out              # or:  bun src/cli.ts ./masters --out ./out
```

**B. Docker (zero setup).** One command, no toolchain install. Note: the Debian image is Q16
(not HDRI) — it fixes the gamma-space darkening correctly, but for pixel-peeping the deepest
shadows the native path above is the reference. The tool tells you which one you're on.

## What to look at (and what to tell us)

The proof sheet shows, per image:

1. **The gamma bug, fixed.** Left = the old wrong way (gamma-space resize, sinks midtones/
   shadows). Right = correct (linear light). **Does the right side look right to your eye?**
2. **The delivered ladder** — the four AVIF sizes, each with its file size and a fidelity
   score (PSNR in dB; higher = better). This is where you judge the **encoder quality** —
   too soft? too heavy? These settings shape your images more than the sizes do.
3. **Container facts** — 10-bit / 4:4:4 / full-range / CICP 1/13/6, checked every run.

At the bottom is a short list of the defaults we assumed (10-bit, the size ladder, sRGB vs
Display-P3, encoder quality). **Reply to the thread with anything your eye flags** — that's the
whole ask. Your defensive test patterns would replace our synthetic ones and set the real
tolerance when you have a moment (that's the one thing only you can supply).

## Options

```
photons-export <input-dir> [--out ./out]
  --widths 480,960,1600,2560   ladder widths
  -q, --quality 60             AVIF quality 0-100
  -s, --speed 6                avifenc speed 0-10
  --sample 3                   only the first N images (quick look)
  --demo                       run on built-in patterns, no inputs
```

## Where this stands (the workstream)

This is a **working first cut** — a spike proving the approach, not a finished product. It already
runs the corrected pipeline end-to-end (linear-light resize, Adobe RGB → sRGB, 10-bit AVIF) and
checks itself against test patterns every run. What's *not* settled yet is the set of decisions only
you can make — those are below. Nothing in the pipeline spec (`docs/PRD.md`) gets **locked** until
you've accepted it; the whole point of handing you this tool is so you decide with your eye, on your
own images, on your own display.

## What we need from you (the open questions)

Whenever you have a moment — no rush:

1. **Your defensive test patterns + a few real masters** — the one thing only you can supply. They
   replace our synthetic patterns and set the *real* tolerances.
2. **10-bit AVIF** — confirmed on your shadow-gradient references, or do you want 8-bit + dither?
3. **Gamut policy** — sRGB clip (current default) vs gamut compression vs Display-P3 delivery, judged
   on your most saturated shots.
4. **Encoder quality** — the `avifenc` settings shape your images more than the sizes do. Too soft?
   Too heavy? (the per-tile fidelity number is a hint; your eye decides).
5. **Width ladder** — is 480 / 960 / 1600 / 2560 right for the portfolio + lightbox?

## Where to give feedback

- **Easiest:** reply to the **"RA website developers" email thread** — plain prose, whatever your eye
  flags. "The shadows on image 3 look muddy" is perfect.
- **Structured / code:** open a GitHub issue, or send a PR — see `CONTRIBUTING.md` for the workflow
  (branch → PR → review → merge, and the gate runs before anything lands).
