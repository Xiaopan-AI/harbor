# syntax=docker/dockerfile:1
FROM rclone/rclone:1.76.1@sha256:62dae32d3bf7a5d665b6bdb184ae8a154f94a4ef3481de0172d9f25768166134 AS rclone
FROM python:3.13-slim-bookworm@sha256:f0fa218d5b06f9b9235024fa061cde2cb141f726de52134471053d2d9b5324a3

LABEL org.opencontainers.image.title="Harbor" \
      org.opencontainers.image.description="An authenticated S3-compatible gateway to pCloud and other rclone backends" \
      org.opencontainers.image.source="https://github.com/Xiaopan-AI/harbor" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="0.1.0"

ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl wget \
    && rm -rf /var/lib/apt/lists/*
COPY --from=rclone /usr/local/bin/rclone /usr/local/bin/rclone
WORKDIR /app
COPY harbor.py /app/harbor.py
COPY LICENSE THIRD_PARTY_NOTICES.md /app/
COPY third_party/rclone-COPYING /usr/local/share/licenses/rclone/COPYING
RUN python -m py_compile /app/harbor.py && rclone version
EXPOSE 8080
HEALTHCHECK --interval=60s --timeout=5s --start-period=15s --retries=3 \
    CMD ["python", "/app/harbor.py", "healthcheck"]
CMD ["python", "/app/harbor.py", "serve"]
