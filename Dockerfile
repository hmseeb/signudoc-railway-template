# SignuDoc for Railway. Upstream ships no container image (it is built for
# Vercel), so this builds the tagged release from source and adds
# railway/boot.mjs, which does what Vercel does around the app: migrations,
# the daily cron routes, and an IPv6 + IPv4 listener. App code is untouched.
ARG SIGNUDOC_VERSION=0.9.7

FROM node:24-bookworm-slim AS build
ARG SIGNUDOC_VERSION
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN git clone --depth 1 --branch "v${SIGNUDOC_VERSION}" https://github.com/NYLLON-SOFTWARE/SignuDoc.git . \
 && rm -rf .git
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm ci --no-audit --no-fund
RUN npm run build
RUN npm prune --omit=dev --no-audit --no-fund \
 && rm -rf .next/cache e2e docs

FROM node:24-bookworm-slim
ARG SIGNUDOC_VERSION
LABEL org.opencontainers.image.source="https://github.com/hmseeb/signudoc-railway-template" \
      org.opencontainers.image.description="SignuDoc ${SIGNUDOC_VERSION} packaged for Railway" \
      org.opencontainers.image.licenses="MIT"
WORKDIR /app
COPY --from=build /app /app
COPY railway/boot.mjs /app/railway-boot.mjs
# Runs as root: Railway volumes mount root-owned.
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    STORAGE_DRIVER=local \
    STORAGE_LOCAL_DIR=/data/storage
EXPOSE 3000
CMD ["node", "/app/railway-boot.mjs"]
