# syntax=docker/dockerfile:1
FROM node:22-bookworm-slim AS build

WORKDIR /app
ENV SHARP_IGNORE_GLOBAL_LIBVIPS=1 \
    CLOUDFLARE_CF_FETCH_ENABLED=false \
    WRANGLER_SEND_METRICS=false \
    WRANGLER_WRITE_LOGS=false

COPY package.json package-lock.json .npmrc ./
RUN npm ci --include=dev --include=optional --no-audit --no-fund

COPY . .
RUN npm run build

FROM node:22-bookworm-slim AS runtime

WORKDIR /app
ENV NODE_ENV=production \
    PORT=8788 \
    DATA_DIR=/data \
    AUTH_FILE=/run/secrets/lacquer_auth \
    CLOUDFLARE_CF_FETCH_ENABLED=false \
    WRANGLER_SEND_METRICS=false \
    WRANGLER_WRITE_LOGS=false \
    WRANGLER_LOG_PATH=/tmp/wrangler/logs \
    WRANGLER_REGISTRY_PATH=/tmp/wrangler/registry \
    MINIFLARE_REGISTRY_PATH=/tmp/miniflare/registry

# The compiled app runs in workerd through Miniflare. Keep the locked runtime
# dependencies, including their Linux native packages, from the build stage.
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/dist ./dist
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/scripts/home ./scripts/home

RUN mkdir -p /data && chown node:node /data
USER node

EXPOSE 8788
CMD ["node", "scripts/home/server.mjs"]
