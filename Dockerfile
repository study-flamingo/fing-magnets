# syntax=docker/dockerfile:1
#
# F-ing Magnets! (How Do They Work?) — static container image.
#
# Stage 1 type-checks and bundles the Vite app; stage 2 serves dist/ with an
# unprivileged nginx on port 8080. There is no backend and no volume: user data
# (saved presets, the scene) lives in the browser's localStorage.

# ---- build ------------------------------------------------------------------
FROM node:24-alpine AS build
WORKDIR /app

# Install exactly what the lockfile pins; this layer is reused until the
# manifest changes.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# npm run build = tsc --noEmit && vite build  →  /app/dist
COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src
COPY tests ./tests
RUN npm run build

# ---- serve ------------------------------------------------------------------
FROM nginxinc/nginx-unprivileged:stable-alpine

LABEL org.opencontainers.image.title="F-ing Magnets! (How Do They Work?)" \
      org.opencontainers.image.description="Browser-based 3D magnetic field studio: sandbox, real magnet bodies, slice view and inverse design" \
      org.opencontainers.image.source="https://github.com/study-flamingo/fing-magnets" \
      org.opencontainers.image.licenses="CC0-1.0"

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:8080/ || exit 1
