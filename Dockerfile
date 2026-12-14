# Casadu – Haushalts-PWA mit eingebautem Login-Portal
FROM node:22-bookworm-slim AS web
WORKDIR /src/web
RUN apt-get update && apt-get install -y --no-install-recommends librsvg2-bin && rm -rf /var/lib/apt/lists/*
COPY web/package*.json ./
RUN npm install --no-audit --no-fund
COPY web/ ./
RUN for s in 192 512; do rsvg-convert -w $s -h $s public/icon.svg -o public/icon-$s.png; done \
 && rsvg-convert -w 180 -h 180 public/icon.svg -o public/apple-touch-icon.png \
 && npm run build

FROM node:22-bookworm-slim
ARG VERSION=dev
LABEL org.opencontainers.image.title="Casadu" org.opencontainers.image.version="${VERSION}"
ENV NODE_ENV=production PORT=3000 WEB_DIST=/app/web/dist SETUP_TOKEN_FILE=/data/setup-token
WORKDIR /app/server
COPY server/package*.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY server/ ./
COPY --from=web /src/web/dist /app/web/dist
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/index.js"]
