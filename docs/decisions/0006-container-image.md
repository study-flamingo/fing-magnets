# ADR-0006 — Container image: two-stage build, unprivileged nginx serving the static bundle

Date: 2026-12-23 · Status: accepted · Owner: Joel ("Let's dockerize this").

## Context

The deployment target is local (PLAN §1, §6): until now the deliverable was `npm run build` + `npm run preview`,
where `preview` is Vite's dev-oriented static server. Joel's other repositories ship a Dockerfile (plus a
`docker-compose.yml`) per component, and Docker 28.1.1 (linux/x86_64) is installed on this machine. The app is a
pure static site — no backend, no runtime network calls, no persistence beyond `localStorage` — so a container
needs nothing but a web server and `dist/`.

Constraints from AGENTS.md still apply: no CDN / fonts / network at runtime, dependencies MIT / BSD / Apache
(base images included) listed in `docs/THIRD-PARTY.md`, docs move with code.

## Decision

**Two-stage `Dockerfile`:**

1. **`build`** — `node:24-alpine`. `npm ci` runs from `package-lock.json` first so the dependency layer survives
   source edits; then `npm run build` (`tsc --noEmit && vite build`) over `src/`, `tests/`, `tsconfig.json`,
   `vite.config.ts`, `index.html`. Tests are **not** run in the image build — `npm run check` stays the gate.
2. **runtime** — `nginxinc/nginx-unprivileged:stable-alpine` (nginx 1.30; listens on **8080** as a non-root user),
   `dist/` → `/usr/share/nginx/html`, `nginx.conf` → `/etc/nginx/conf.d/default.conf`, `EXPOSE 8080`, OCI labels
   (title, description, source, license), and a `HEALTHCHECK` (`wget -q --spider http://127.0.0.1:8080/`).

**`nginx.conf`** (single file; `map` + one `server` block):

- **Cache split** via `map $uri $fm_cache_control` → `add_header Cache-Control $fm_cache_control`:
  `~^/assets/` → `public, max-age=31536000, immutable` (Vite hashes JS, CSS and the worker there);
  `/index.html` (and so `/` and the SPA fallback) → `no-cache`; empty values send no header.
- **Missing assets 404**: `location /assets/ { try_files $uri =404; }` — a stale chunk or worker URL must never be
  answered with `index.html`.
- **Single-page fallback**: `location / { try_files $uri $uri/ /index.html; }`.
- **gzip** on for text/js/css/json/svg ≥ 1 kB (the JS bundle drops from 934 kB to 251 kB).
- **Security headers** on every response: `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`,
  `Referrer-Policy: strict-origin-when-cross-origin`, and
  `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; worker-src 'self'; connect-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; form-action 'none'; frame-ancestors 'self'`.
  `'unsafe-inline'` is needed for React style attributes only; `data:` is the inline SVG favicon; the compute worker
  is a same-origin file in `/assets/`; nothing else is loaded.
- `server_tokens off`.

**`docker-compose.yml`** — one service `fing-magnets`: builds `.`, image `fing-magnets:latest`, host port
`${FING_MAGNETS_PORT:-5180}:8080` (5180 because host port 8080 already belongs to the `Meshtastic-Web`
container on this machine), `read_only: true` with tmpfs `/tmp` and `/var/cache/nginx`, `cap_drop: [ALL]`,
`no-new-privileges:true`, `restart: unless-stopped`, and a healthcheck. **No volumes**: saved presets live in the
browser's `localStorage`, not in the container.

**`.dockerignore`** keeps the build context to what the Dockerfile copies (no `.git`, `node_modules`, `dist`,
`docs/`, `scratch/`).

## Consequences

- `docker compose up -d --build` → <http://localhost:5180>; runtime image 91.4 MB. `docker run -p 5180:8080
  fing-magnets:latest` works without compose (compose only adds the read-only rootfs and dropped capabilities).
- No dev-in-container mode: `npm run dev` on the host stays the development loop; the image always contains a
  production build.
- A new top-level directory or root config file that the build needs must be added to the Dockerfile `COPY` list
  (and removed from `.dockerignore` if listed). Anything Vite emits under `dist/` is copied automatically.
- The CSP forbids `eval`, remote fonts and cross-origin fetches at runtime. New code must not need them; a blob
  worker would require `worker-src blob:`. Any CSP change must be re-checked in a browser for
  `securitypolicyviolation` events.
- `map` has **no** `=` exact-match prefix (that is `location` syntax): exact keys are plain strings. The first
  version used `=/index.html` and silently sent no `Cache-Control` on the shell; caught by the curl check below.
- A failing unit test does not block an image rebuild (tests are not in the build stage); `npm run check` does.
- Base images are floating minor tags (`node:24-alpine`, `nginxinc/nginx-unprivileged:stable-alpine`); pin by
  digest here if rebuilds ever need to be bit-reproducible.

## Verification (2026-12-23)

- `docker build -t fing-magnets:local .` — `tsc --noEmit` clean; `vite build` 934.15 kB (251.33 kB gzip) JS,
  19.23 kB (4.76 kB gzip) CSS, 21.15 kB worker; runtime image 91.4 MB.
- `docker compose up -d --build` → container `healthy` (both Dockerfile HEALTHCHECK and compose healthcheck),
  `nginx -t` succeeds, `read_only` + tmpfs + `cap_drop: ALL` boots fine; logs clean.
- curl on <http://localhost:5180>: `/` 200 `Cache-Control: no-cache` with CSP and nosniff headers; `/index.html`
  no-cache; unknown path `/foo` → 200 index, no-cache; `/assets/index-*.js` and the worker → `immutable`, gzip
  (`Content-Encoding: gzip`); `/assets/nope.js` → 404 (not HTML).
- Plain `docker run -p 5181:8080 fing-magnets:latest` → serves `/` (200) and reports `healthy`.
- Browser (Hermes browser tool, Chromium) at <http://localhost:5180>: title, preset add (N42 bar), slice window
  with the worker-computed 144 × 144 heat map + streamlines (all pixels painted, legend 13.8 µT – 84.1 mT),
  Export click; **no console errors and no `securitypolicyviolation` events**; `window.__viewport` is undefined
  (production bundle, as designed).

## Alternatives considered

- **`nginx:alpine` as root on port 80** (what the other frontends in `Repos/` do) — rejected: root master process
  and privileged port; the unprivileged image is a drop-in replacement.
- **Node static server (`vite preview`, `serve`, `http-server`)** — rejected: a Node runtime process just to serve
  files, larger image and attack surface; `vite preview` is not meant for production.
- **Single-stage image keeping `node_modules` and sources** — rejected: hundreds of MB larger and exposes build
  tooling.
- **Mounting `dist/` into a generic nginx via a bind mount** — rejected: not self-contained, couples the container
  to a host path.
