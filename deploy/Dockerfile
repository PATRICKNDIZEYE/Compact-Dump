# syntax=docker/dockerfile:1.7
# Compact gateway + web app. Build from the repo root:
#   docker build -f deploy/Dockerfile -t fllare-gateway .

# ---- web: Vite + React -> /web/dist -------------------------------------
FROM node:24-bookworm-slim AS web
RUN npm install -g pnpm@11.17.0
WORKDIR /web
COPY apps/web/package.json apps/web/pnpm-lock.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile
COPY apps/web/ ./
# Mount path on the single-domain edge (mail.runcompact.com/app). Override with / for dedicated-host deploys.
ARG VITE_APP_PATH=/app
ENV VITE_APP_PATH=${VITE_APP_PATH}
RUN pnpm build \
 && node -e 'const fs=require("fs"),p="/web/dist/manifest.webmanifest",m=JSON.parse(fs.readFileSync(p,"utf8"));m.start_url=process.env.VITE_APP_PATH||"/";fs.writeFileSync(p,JSON.stringify(m,null,2)+"\n");'

# ---- rust: cargo-chef caches dependencies separately from our code ------
FROM lukemathwalker/cargo-chef:latest-rust-1-bookworm AS chef
WORKDIR /build

FROM chef AS planner
COPY Cargo.toml Cargo.lock ./
COPY services ./services
RUN cargo chef prepare --recipe-path recipe.json

FROM chef AS gateway
# Short build id shown in System health and in error reports (no .git in the build context).
ARG FLLARE_BUILD=docker
ENV FLLARE_BUILD=${FLLARE_BUILD}
COPY --from=planner /build/recipe.json recipe.json
RUN cargo chef cook --release --locked -p fllare-gateway --recipe-path recipe.json
COPY Cargo.toml Cargo.lock ./
COPY services ./services
RUN cargo build --release --locked -p fllare-gateway --bin fllare-gateway

# ---- runtime -------------------------------------------------------------
FROM debian:bookworm-slim AS runtime
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --home-dir /app --shell /usr/sbin/nologin fllare \
 && mkdir -p /app/data \
 && chown fllare:fllare /app/data
COPY --from=gateway /build/target/release/fllare-gateway /usr/local/bin/fllare-gateway
COPY --from=web /web/dist /app/web

# FLLARE_ENV=production makes the gateway refuse to start without FLLARE_SECRET_KEY, FLLARE_GATEWAY_EGRESS,
# FLLARE_ORG_ADMINS, STALWART_ADMIN_PASSWORD and FLLARE_COOKIE_SECURE=1 (see deploy/PRODUCTION.md).
# Everything it writes lives in /app/data, so the rest of the filesystem can be read-only.
ENV FLLARE_ENV=production \
    FLLARE_WEB_DIST=/app/web \
    FLLARE_GATEWAY_BIND=0.0.0.0:4000 \
    FLLARE_DB=/app/data/fllare.db \
    FLLARE_AUDIT_LOG=/app/data/audit.log \
    RUST_LOG=info
WORKDIR /app
USER fllare
VOLUME ["/app/data"]
EXPOSE 4000
# Healthy means the gateway answers. Stalwart being down shows in /health ("stalwart":false) and in
# Admin > System health, but does not restart or kill the gateway.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD curl -fsS http://127.0.0.1:4000/health | grep -q '"status":"ok"' || exit 1
STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/local/bin/fllare-gateway"]
