# DevProof development container.
#
# Node 22 (the repo's engine) plus everything the monorepo needs to install,
# build and run: pnpm 10, a real Chromium for the screenshot / video / PDF
# features, and the fonts the Arabic dashboard and the PDF export need.
FROM mcr.microsoft.com/devcontainers/typescript-node:1-22-bookworm

ENV DEBIAN_FRONTEND=noninteractive

# Chromium plus the system libraries Playwright drives it with (libnss3, libgbm,
# libatk, libasound, ...). Debian installs Chromium's own dependencies, and the
# explicit list below is what `playwright install-deps chromium` would add, so a
# later `npx playwright install chromium` also works.
#
# fonts-noto-core carries the Arabic faces; without it the Arabic dashboard and
# any Arabic text in an exported PDF render as boxes.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        chromium \
        libnss3 \
        libnspr4 \
        libatk1.0-0 \
        libatk-bridge2.0-0 \
        libatspi2.0-0 \
        libcups2 \
        libdrm2 \
        libxkbcommon0 \
        libxcomposite1 \
        libxdamage1 \
        libxfixes3 \
        libxrandr2 \
        libgbm1 \
        libpango-1.0-0 \
        libcairo2 \
        libasound2 \
        fonts-liberation \
        fonts-dejavu-core \
        fonts-noto-core \
        fonts-noto-color-emoji \
        ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# pnpm 10 matches the committed pnpm-lock.yaml (lockfileVersion 9.0).
RUN npm install -g pnpm@10 \
    && pnpm --version

# packages/demo-studio, packages/qa-engine and packages/documentation look for a
# browser at $CHROME_PATH and then at /usr/bin/google-chrome, /usr/bin/chromium
# and /usr/bin/chromium-browser. /usr/bin/chromium is what apt just installed.
ENV CHROME_PATH=/usr/bin/chromium

USER node
