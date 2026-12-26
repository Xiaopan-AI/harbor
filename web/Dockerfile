# syntax=docker/dockerfile:1
FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Build only. The type check and unit tests run in CI on every pull request, before anything is merged.
# No settings or secrets are needed here.
RUN npm run build

FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
LABEL org.opencontainers.image.title="Harbor web" \
      org.opencontainers.image.source="https://github.com/Xiaopan-AI/harbor" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="0.4.0"
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
# For the migration and invite scripts.
COPY --from=build /app/drizzle ./drizzle
COPY --from=build /app/scripts ./scripts
COPY --from=build /app/src/lib/ids.ts ./src/lib/ids.ts
COPY --from=build /app/node_modules/drizzle-orm ./node_modules/drizzle-orm
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
# Migrations are applied before the server starts, so a rolling update brings the schema with it.
CMD ["sh", "-c", "node scripts/migrate.mts && exec node server.js"]
