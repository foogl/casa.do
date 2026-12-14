# Gleiche PostgreSQL-Version wie die Datenbank, damit Sicherung und Wiederherstellung exakt passen
ARG PG_MAJOR=16
FROM postgres:${PG_MAJOR}-alpine
RUN apk add --no-cache nodejs
WORKDIR /supervisor
COPY package.json ./
COPY src ./src
ENV NODE_ENV=production
EXPOSE 8099
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:${SUPERVISOR_PORT:-8099}/health >/dev/null || exit 1
ENTRYPOINT []
CMD ["node", "src/index.js"]
