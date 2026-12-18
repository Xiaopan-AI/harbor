# syntax=docker/dockerfile:1
FROM rclone/rclone:1.76.1@sha256:62dae32d3bf7a5d665b6bdb184ae8a154f94a4ef3481de0172d9f25768166134 AS rclone
FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

LABEL org.opencontainers.image.title="Harbor gateway" \
      org.opencontainers.image.description="Multi-user S3 gateway: rclone serve s3 behind a deny-only edge proxy" \
      org.opencontainers.image.source="https://github.com/Xiaopan-AI/harbor" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="0.3.0"

ENV NODE_ENV=production
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /data && chown node:node /data
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
COPY third_party/rclone-COPYING /usr/local/share/licenses/rclone/COPYING
WORKDIR /app
COPY package.json /app/
COPY src /app/src
RUN rclone version && node --check src/main.mjs
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s --start-period=15s --retries=3 \
    CMD ["node", "/app/src/main.mjs", "healthcheck"]
CMD ["node", "/app/src/main.mjs", "serve"]
