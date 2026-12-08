# DevProof, all in one container: the API process, the dashboard static build and
# nginx in front of both. One image, one public origin, one volume.
#
# Why one container: the dashboard calls /api/v1 on its own origin
# (apps/dashboard/src/lib/api.ts) and the API registers no CORS plugin, so the
# dashboard and the API have to be served from the same host. nginx serves the
# built dashboard and proxies /api/, /health and /docs to the API on loopback.
#
# Not built or started in the workspace this file was written in (no Docker
# daemon there). What was verified locally: pnpm install --frozen-lockfile,
# pnpm -r build, the API in NODE_ENV=production against a PGlite data directory,
# /health, /health/ready, /docs, the seed CLI and a login through /api/v1/auth/login.

FROM node:22-slim AS build
RUN corepack enable && corepack prepare pnpm@10.34.9 --activate
WORKDIR /app
COPY pnpm-lock.yaml package.json pnpm-workspace.yaml tsconfig.base.json .npmrc ./
COPY packages ./packages
COPY apps ./apps
RUN pnpm install --frozen-lockfile
RUN pnpm -r --if-present build
# The portal is served under /p/, so its asset URLs have to carry that base.
RUN cd apps/client-portal && pnpm exec vite build --base=/p/

FROM node:22-slim AS runtime
RUN apt-get update \
  && apt-get install -y --no-install-recommends nginx ca-certificates \
  && rm -rf /var/lib/apt/lists/* /etc/nginx/sites-enabled/default

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4000 \
    PUBLIC_PORT=8080 \
    ARTIFACT_ROOT=/app/data/artifacts \
    DATABASE_URL=pglite:///app/data/pg

WORKDIR /app
COPY --from=build /app /app
COPY deploy/nginx-app.conf /etc/nginx/conf.d/default.conf
COPY deploy/entrypoint.sh /usr/local/bin/devproof-entrypoint.sh
COPY deploy/seed-data /app/seed-data
RUN chmod +x /usr/local/bin/devproof-entrypoint.sh && mkdir -p /app/data/artifacts

# The data directory is a volume mount at /app/data (PGlite files under pg/,
# artifacts under artifacts/). The container runs as root so that a freshly
# mounted volume is writable without a chown step on the host side.
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=90s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PUBLIC_PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["/usr/local/bin/devproof-entrypoint.sh"]
