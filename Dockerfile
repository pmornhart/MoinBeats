# MoinBeats als Docker-Container.
#   docker compose up -d --build
# Daten (Datenbank, eigene Musik) liegen im Volume /data.

# ── Bauen ─────────────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim AS build
WORKDIR /app
RUN npm install -g --silent pnpm@10.34.6
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

# ── Laufen ────────────────────────────────────────────────────────────────────
FROM node:24-bookworm-slim
WORKDIR /app
RUN npm install -g --silent pnpm@10.34.6 && mkdir /data && chown node:node /data
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml VERSION ./
COPY packages/core/package.json packages/core/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --prod && pnpm store prune
COPY packages/core/src packages/core/src
COPY apps/server/src apps/server/src
COPY --from=build /app/apps/web/dist apps/web/dist
ENV NODE_ENV=production PORT=3100 DATA_DIR=/data MB_INSTALL=docker
VOLUME /data
EXPOSE 3100
USER node
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3100)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "apps/server/src/main.ts"]
