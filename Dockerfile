# syntax=docker/dockerfile:1.7
# Two production images from one build:
#   docker build --target api -t hle-api .   Node.js API (also serves TVs and Socket.IO)
#   docker build --target web -t hle-web .   Caddy: the web admin, HTTPS with automatic certificates, proxy to the API

ARG NODE_IMAGE=node:22-bookworm-slim
ARG CADDY_IMAGE=caddy:2.10-alpine

# ---- Build everything once: shared types, API and web admin ----
# Runs on the build machine for every target platform: its output (JavaScript, the web admin) is the same everywhere.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY e2e/package.json e2e/
# Behind a proxy that re-signs TLS, pass its CA: docker build --secret id=npm_ca,src=ca.pem
RUN --mount=type=cache,target=/root/.npm,sharing=locked --mount=type=secret,id=npm_ca,required=false \
    if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    npm ci --no-audit --no-fund --ignore-scripts
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY apps/backend apps/backend
COPY apps/frontend apps/frontend
RUN npm run build

# ---- Production dependencies of the API only ----
# Install scripts are skipped: better-sqlite3, argon2 and sharp ship prebuilt binaries for Linux x64 and arm64.
FROM ${NODE_IMAGE} AS api-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/backend/package.json apps/backend/
COPY apps/frontend/package.json apps/frontend/
COPY e2e/package.json e2e/
RUN --mount=type=cache,target=/root/.npm,sharing=locked --mount=type=secret,id=npm_ca,required=false \
    if [ -f /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    npm ci --omit=dev --no-audit --no-fund --ignore-scripts --workspace @hle/backend --workspace @hle/shared --include-workspace-root=false

# ---- API ----
FROM ${NODE_IMAGE} AS api
ARG APP_VERSION=
ARG APP_REVISION=
LABEL org.opencontainers.image.title="Hotel Launcher Enterprise API" \
      org.opencontainers.image.source="https://github.com/Nardinjo/hotel-launcher-enterprise" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${APP_REVISION}"
ENV NODE_ENV=production \
    PORT=4000 \
    APP_VERSION=${APP_VERSION} \
    APP_REVISION=${APP_REVISION} \
    MEDIA_DIR=/data/media \
    APP_STORAGE_DIR=/data/apps \
    BACKUP_DIR=/data/backups \
    SQLITE_FILENAME=/data/hle.sqlite \
    BUNDLED_LAUNCHER_DIR=/app/launcher
WORKDIR /app
COPY --from=api-deps /app/node_modules node_modules
COPY --from=build /src/packages/shared/package.json packages/shared/
COPY --from=build /src/packages/shared/dist packages/shared/dist
COPY --from=build /src/apps/backend/package.json apps/backend/
COPY --from=build /src/apps/backend/dist apps/backend/dist
COPY deploy/api-entrypoint.sh /usr/local/bin/hle-entrypoint
# The release's signed launcher APK, put here by the release workflow; listed under Launcher updates at start.
COPY deploy/launcher/ launcher/
RUN mkdir -p /data && chown node:node /data && chmod 0755 /usr/local/bin/hle-entrypoint
USER node
VOLUME /data
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/v1/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
ENTRYPOINT ["hle-entrypoint"]
CMD ["serve"]

# ---- Web admin and HTTPS front door ----
FROM ${CADDY_IMAGE} AS web
ARG APP_VERSION=
ARG APP_REVISION=
LABEL org.opencontainers.image.title="Hotel Launcher Enterprise web" \
      org.opencontainers.image.source="https://github.com/Nardinjo/hotel-launcher-enterprise" \
      org.opencontainers.image.version="${APP_VERSION}" \
      org.opencontainers.image.revision="${APP_REVISION}"
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /src/apps/frontend/dist /srv
# Source maps stay in the build, not on the public site.
RUN find /srv -name "*.map" -delete \
 && SITE_ADDRESS=localhost ACME_EMAIL=ops@example.com caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
EXPOSE 80 443 443/udp
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:2019/config/"]
