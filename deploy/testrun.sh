#!/bin/bash
# Testlauf einer neuen Version in CT 103 an einer KOPIE der letzten Sicherung – die echte App bleibt unberührt.
# start: baut casadu:<version>, startet casadu-testdb (Port 5433) + casadu-test (Port 3001)
# stop:  entfernt beide Test-Container wieder
set -euo pipefail
CT=103; SRC=/root/homeapp
VERSION=$(python3 -c "import json;print(json.load(open('$SRC/server/package.json'))['version'])")
if [ "${1:-start}" = stop ]; then
  pct exec $CT -- bash -c 'docker rm -f casadu-test casadu-testdb >/dev/null 2>&1; rm -rf /tmp/casadu-test; docker images -q 'casadu-test' | xargs -r docker rmi -f >/dev/null 2>&1; docker rmi mcr.microsoft.com/playwright:v1.57.0-noble >/dev/null 2>&1; docker builder prune -af >/dev/null 2>&1; echo "Test-Container, Browser-Image und Build-Zwischenspeicher entfernt; frei: $(df -h / | awk '"'"'NR==2{print $4}'"'"')"'; exit 0
fi
TMP=$(mktemp -d)
tar -C "$SRC" --exclude=node_modules --exclude=dist -czf "$TMP/src.tgz" server web Dockerfile
pct push $CT "$TMP/src.tgz" /tmp/casadu-test.tgz; rm -rf "$TMP"
pct exec $CT -- env VERSION="$VERSION" bash -s <<'IN'
set -euo pipefail
docker rm -f casadu-test casadu-testdb >/dev/null 2>&1 || true
rm -rf /tmp/casadu-test && mkdir -p /tmp/casadu-test/src /tmp/casadu-test/data && chown 1000:1000 /tmp/casadu-test/data
tar -C /tmp/casadu-test/src -xzf /tmp/casadu-test.tgz && rm /tmp/casadu-test.tgz
echo "== Baue casadu-test:$VERSION (eigener Name, damit der Supervisor ihn nicht als Update anbietet)"
docker build -q --network host --build-arg VERSION="$VERSION" -t "casadu-test:$VERSION" /tmp/casadu-test/src >/dev/null
BK=$(ls -t /var/backups/casadu/*.sql.gz | head -1); echo "== Sicherung: $BK"
docker run -d --name casadu-testdb --network host -e POSTGRES_USER=zuhause -e POSTGRES_DB=zuhause -e POSTGRES_PASSWORD=test postgres:16-alpine -c port=5433 >/dev/null
for i in $(seq 1 30); do docker exec casadu-testdb pg_isready -p 5433 -U zuhause >/dev/null 2>&1 && break; sleep 1; done; sleep 2
gunzip -c "$BK" | docker exec -i casadu-testdb psql -q -p 5433 -U zuhause -d zuhause -v ON_ERROR_STOP=1 >/dev/null
docker exec casadu-testdb psql -q -p 5433 -U zuhause -d zuhause -c "DELETE FROM push_subscriptions;"
APP_KEY=$(grep ^APP_KEY= /opt/casadu/.env | cut -d= -f2-)
docker run -d --name casadu-test --network host -v /tmp/casadu-test/data:/data \
  -e DATABASE_URL=postgres://zuhause:test@127.0.0.1:5433/zuhause -e PORT=3001 -e HOST=127.0.0.1 -e NO_BACKGROUND_JOBS=1 \
  -e APP_KEY="$APP_KEY" -e TRUSTED_PROXIES=127.0.0.1 -e TZ=Europe/Berlin "casadu-test:$VERSION" >/dev/null
for i in $(seq 1 40); do curl -sf http://127.0.0.1:3001/api/health >/dev/null && break; sleep 1; done
curl -sf http://127.0.0.1:3001/api/health && echo
# Testzugang: Sitzung "testsession" und Schlüssel "cdu_testtoken" für das erste Admin-Konto
docker exec casadu-testdb psql -q -p 5433 -U zuhause -d zuhause -c "
  INSERT INTO sessions (id, user_id, remember, expires_at) SELECT '$(printf %s testsession | sha256sum | cut -d' ' -f1)', id, true, now() + interval '1 day' FROM users WHERE role='admin' ORDER BY created_at LIMIT 1;
  INSERT INTO api_tokens (user_id, name, token_hash, hint) SELECT id, 'test', '$(printf %s cdu_testtoken | sha256sum | cut -d' ' -f1)', 'oken' FROM users WHERE role='admin' ORDER BY created_at LIMIT 1;"
docker logs casadu-test 2>&1 | grep -iE '"level":(40|50|60)|migration|Icons|error' | cut -c1-300 | head -20
IN
