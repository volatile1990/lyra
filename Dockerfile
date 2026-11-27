FROM node:24-alpine AS frontend
WORKDIR /build
COPY frontend/package*.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

FROM node:24-alpine
ARG LYRA_REVISION=working-tree
LABEL org.opencontainers.image.title="Lyra" \
      org.opencontainers.image.description="Raumakustik planen, gestalten und berechnen" \
      org.opencontainers.image.version="0.1.0" \
      org.opencontainers.image.revision=$LYRA_REVISION
ENV NODE_ENV=production LYRA_DATA_DIR=/data LYRA_STATIC_DIR=/app/frontend/dist LYRA_PORT=8000 LYRA_VERSION=0.1.0
WORKDIR /app/server
COPY server/ ./
COPY --from=frontend /build/dist /app/frontend/dist
RUN addgroup -g 10001 lyra && adduser -u 10001 -G lyra -H -D lyra && mkdir -p /data && chown lyra:lyra /data
USER 10001:10001
EXPOSE 8000
HEALTHCHECK --interval=60s --timeout=5s --start-period=10s --retries=3 CMD wget -q -O /dev/null http://127.0.0.1:8000/api/health || exit 1
CMD ["node", "server.mjs"]
