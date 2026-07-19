#!/usr/bin/env bash
# SPDX-License-Identifier: MIT
# Phase-0 spike (issue #2): prove the [SPIKE] claims on self-contained synthetic patterns.
# Tools: ImageMagick Q16-HDRI (float/linear-light), libavif avifenc/avifdec. No Mike inputs needed.
set -euo pipefail
cd "$(dirname "$0")/.."
P=spike/proof
mkdir -p "$P"
: > "$P/results.env"
emit() { echo "$1=$2" | tee -a "$P/results.env" >/dev/null; }

echo "== Proof 1: gamma-encoded vs linear-light resize (the thesis) =="
# 50% black/white dither → downscale to a solid. Correct averaging is in LINEAR light.
magick -size 256x256 pattern:gray50 -depth 16 "$P/stripes.png"
NAIVE=$(magick "$P/stripes.png"                 -resize 1x1\! -format '%[fx:round(255*u.r)]' info:)
LINEAR=$(magick "$P/stripes.png" -colorspace RGB -resize 1x1\! -colorspace sRGB -format '%[fx:round(255*u.r)]' info:)
emit NAIVE_8BIT "$NAIVE"      # gamma-space average → too dark
emit LINEAR_8BIT "$LINEAR"    # linear-light average → correct
emit DARKENING_DELTA "$((LINEAR - NAIVE))"
# viewable swatches (+ a correct-reference swatch at the linear value)
magick "$P/stripes.png"                 -resize 1x1\! -resize 240x240\! "$P/sw_naive.png"
magick "$P/stripes.png" -colorspace RGB -resize 1x1\! -colorspace sRGB -resize 240x240\! "$P/sw_linear.png"
magick -size 240x240 "xc:gray($LINEAR)" "$P/sw_ref.png"

echo "== Proof 2: 10-bit AVIF encode + container facts (gate check) =="
magick -size 512x96 gradient:black-white -depth 16 "$P/grad16.png"
avifenc --depth 10 --yuv 444 --cicp 1/13/6 --range full -q 60 -s 6 "$P/grad16.png" "$P/grad10.avif" >"$P/avifenc10.log" 2>&1
avifdec --info "$P/grad10.avif" >"$P/avifdec10.log" 2>&1 || avifdec "$P/grad10.avif" "$P/grad10_dec.png" >"$P/avifdec10.log" 2>&1
DEPTH=$(grep -ioE 'depth[: ]+[0-9]+' "$P/avifenc10.log" "$P/avifdec10.log" | grep -oE '[0-9]+' | head -1 || true)
RANGE=$(grep -ioE 'range[: ]+(full|limited)' "$P/avifenc10.log" "$P/avifdec10.log" | head -1 || true)
CICP=$(grep -ioE 'cicp|1/13/6|nclx' "$P/avifenc10.log" "$P/avifdec10.log" | head -1 || true)
emit AVIF_DEPTH "${DEPTH:-?}"
emit AVIF_RANGE "${RANGE:-?}"
emit AVIF_CICP_HIT "${CICP:-?}"

echo "== Proof 3: 8-bit vs 10-bit shadow banding =="
# smooth 0..~8/255 dark ramp at 16-bit; encode at both depths; count surviving levels
magick -size 512x96 gradient:black-white -evaluate multiply 0.03137 -depth 16 "$P/shadow16.png"
avifenc --depth 8  --yuv 444 --cicp 1/13/6 --range full -q 95 -s 6 "$P/shadow16.png" "$P/shadow8.avif"  >>"$P/avifenc10.log" 2>&1
avifenc --depth 10 --yuv 444 --cicp 1/13/6 --range full -q 95 -s 6 "$P/shadow16.png" "$P/shadow10.avif" >>"$P/avifenc10.log" 2>&1
avifdec "$P/shadow8.avif"  "$P/shadow8_dec.png"  >>"$P/avifdec10.log" 2>&1
avifdec "$P/shadow10.avif" "$P/shadow10_dec.png" >>"$P/avifdec10.log" 2>&1
L8=$(magick "$P/shadow8_dec.png"  -format %k info:)
L10=$(magick "$P/shadow10_dec.png" -format %k info:)
emit SHADOW_LEVELS_8BIT "$L8"
emit SHADOW_LEVELS_10BIT "$L10"

echo "== results ==" && cat "$P/results.env"
