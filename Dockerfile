# syntax=docker/dockerfile:1.7
# ---- build the static app
FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,target=/root/.local/share/pnpm/store pnpm install --frozen-lockfile
COPY . .
# VITE_ENVIRONMENT and VITE_OPERATOR_API_URL are only defaults: the container serves /config.json from its own env at runtime.
ARG VITE_OPERATOR_API_URL=/operator-api
ARG VITE_ENVIRONMENT=production
ENV VITE_OPERATOR_API_URL=$VITE_OPERATOR_API_URL VITE_ENVIRONMENT=$VITE_ENVIRONMENT
RUN pnpm exec vite build \
 # the Caddy `templates` directive fills this in per request
 && sed -i 's|__CSP_NONCE__|{{placeholder "http.request.uuid"}}|' dist/index.html

# ---- serve it
FROM caddy:2-alpine
COPY docker/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
# Non-root, nothing writable: Caddy's own state goes to tmpfs mounts (see docker-compose.yml).
RUN addgroup -S compact && adduser -S -G compact -H -s /sbin/nologin compact \
 && chown -R root:root /srv && chmod -R a=rX /srv
USER compact
ENV XDG_DATA_HOME=/tmp/caddy-data XDG_CONFIG_HOME=/tmp/caddy-config \
    FLLARE_ENVIRONMENT=production OPERATOR_UPSTREAM=http://gateway:4100
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
CMD ["caddy", "run", "--config", "/etc/caddy/Caddyfile", "--adapter", "caddyfile"]
