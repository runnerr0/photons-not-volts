# photons-export — zero-setup hand-off image. Mike runs the pipeline against his
# own masters without installing a toolchain. See docs/USAGE-MIKE.md.
#
#   docker build -t photons-export .
#   docker run --rm -v "$PWD/masters:/in" -v "$PWD/out:/out" photons-export /in --out /out
#   docker run --rm -v "$PWD/out:/out" photons-export --demo --out /out
#
# NOTE ON FIDELITY: Debian's ImageMagick is Q16 (not HDRI). It fixes the gamma-space
# darkening bug correctly; the float-precision deep-shadow path (Q16-HDRI, PRD §6.2)
# is the NATIVE install (brew/apt+HDRI). The tool warns at runtime if HDRI is absent.
FROM oven/bun:1-debian

RUN apt-get update && apt-get install -y --no-install-recommends \
      imagemagick \
      libavif-bin \
      webp \
      icc-profiles-free \
    && ln -sf "$(find /usr/share/color/icc -iname 'sRGB*.icc' | head -1)" /usr/local/share/sRGB.icc \
    && rm -rf /var/lib/apt/lists/*

# Point the pipeline at the destination sRGB profile (see pipeline.ts SRGB_ICC list).
ENV PNV_SRGB_ICC=/usr/local/share/sRGB.icc

WORKDIR /app
COPY package.json bun.lock* ./
RUN bun install --frozen-lockfile 2>/dev/null || bun install
COPY tsconfig.json ./
COPY src ./src

ENTRYPOINT ["bun", "src/cli.ts"]
CMD ["--demo", "--out", "/out"]
