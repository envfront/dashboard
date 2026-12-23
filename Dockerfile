# syntax=docker/dockerfile:1
# Build context = the platform/ directory (needs ../deploy/Caddyfile):
#   docker build -f dashboard/Dockerfile -t envfront-dashboard .
# Build args pin the public API/CDN origins into the bundle; runtime env vars feed the Caddyfile (CSP, proxy).
FROM --platform=$BUILDPLATFORM oven/bun:1.4.4 AS build
WORKDIR /app
COPY dashboard/package.json dashboard/bun.lock ./
RUN bun install --frozen-lockfile
COPY dashboard/ .
ARG VITE_API_URL=/v1
ARG VITE_CDN_URL=https://cdn.envfront.app
ENV VITE_API_URL=$VITE_API_URL VITE_CDN_URL=$VITE_CDN_URL
# build + dist/BUILD-HASH.txt (publish this manifest; anyone can rebuild and diff it)
RUN bun scripts/build-hash.ts

FROM caddy:2-alpine
COPY --from=build /app/dist /srv
COPY deploy/Caddyfile /etc/caddy/Caddyfile
ENV ENVFRONT_API_UPSTREAM=api:8080 \
    ENVFRONT_API_URL=https://api.envfront.app \
    ENVFRONT_CDN_URL=https://cdn.envfront.app
EXPOSE 80
