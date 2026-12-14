#!/bin/bash
# Baut neue Images im Container 103 und lässt den Supervisor das Update einspielen
# (inkl. Sicherung vorher und automatischem Zurückrollen bei Problemen).
# Aufruf auf dem Proxmox-Host: bash /root/homeapp/deploy/deploy.sh
set -euo pipefail
CT=103
SRC=/root/homeapp
VERSION=$(python3 -c "import json;print(json.load(open('$SRC/server/package.json'))['version'])")
SV_VERSION=$(python3 -c "import json;print(json.load(open('$SRC/supervisor/package.json'))['version'])")
TMP=$(mktemp -d)
tar -C "$SRC" --exclude=node_modules --exclude=dist --exclude=.env --exclude=backups -czf "$TMP/app.tgz" server web supervisor deploy Dockerfile docker-compose.yml docker-compose.host.yml .env.example README.md LICENSE
pct push $CT "$TMP/app.tgz" /tmp/app.tgz
rm -rf "$TMP"

pct exec $CT -- env VERSION="$VERSION" SV_VERSION="$SV_VERSION" FORCE="${FORCE:-0}" REBUILD_SUPERVISOR="${REBUILD_SUPERVISOR:-0}" bash -s <<'IN'
set -euo pipefail
mkdir -p /opt/casadu && cd /opt/casadu
tar -xzf /tmp/app.tgz && rm /tmp/app.tgz
for s in 192 512; do rsvg-convert -w $s -h $s web/public/icon.svg -o web/public/icon-$s.png; done
rsvg-convert -w 180 -h 180 web/public/icon.svg -o web/public/apple-touch-icon.png
if ! docker image inspect "casadu:$VERSION" >/dev/null 2>&1 || [ "${FORCE:-0}" = 1 ]; then
  echo "== Baue casadu:$VERSION"
  docker build -q --network host --build-arg VERSION="$VERSION" -t "casadu:$VERSION" . >/dev/null
else
  echo "== casadu:$VERSION ist schon gebaut (für Änderungen die Version in server/package.json erhöhen)"
fi
if ! docker image inspect "casadu-supervisor:$SV_VERSION" >/dev/null 2>&1 || [ "${REBUILD_SUPERVISOR:-0}" = 1 ]; then
  echo "== Baue casadu-supervisor:$SV_VERSION"
  docker build -q --network host -t "casadu-supervisor:$SV_VERSION" supervisor >/dev/null
fi
sed -i "s/^SUPERVISOR_VERSION=.*/SUPERVISOR_VERSION=$SV_VERSION/" .env
SUPERVISOR_VERSION=$SV_VERSION docker compose up -d --no-build db supervisor 2>&1 | grep -v "^ *$" || true
sleep 3
TOKEN=$(docker exec casadu-supervisor cat /state/token)
sv() { curl -sf -H "Authorization: Bearer $TOKEN" -H 'content-type: application/json' "$@"; }
CUR=$(sv http://127.0.0.1:8099/status | python3 -c "import json,sys;print(json.load(sys.stdin)['app'].get('version') or '')")
if [ "$CUR" = "$VERSION" ]; then echo "== Version $VERSION läuft bereits"; exit 0; fi
echo "== Update $CUR -> $VERSION über den Supervisor"
sv -X POST -d "{\"version\":\"$VERSION\"}" http://127.0.0.1:8099/update >/dev/null
for i in $(seq 1 90); do
  sleep 3
  J=$(sv http://127.0.0.1:8099/status | python3 -c "import json,sys;j=json.load(sys.stdin)['job'];print(j['state']+'|'+j.get('step','')+'|'+(j.get('error') or ''))")
  case "$J" in läuft*) echo "   ${J#*|}" | cut -d'|' -f1 ;; fertig*) echo "== Fertig: $VERSION läuft"; break ;; *) echo "== FEHLER: $J"; exit 1 ;; esac
done | uniq
docker image prune -f >/dev/null
# Platz sparen: Build-Zwischenspeicher leeren und nur die 3 neuesten App-Images behalten (Rückfall auf die vorige Version bleibt möglich)
docker builder prune -af >/dev/null 2>&1 || true
docker images casadu --format '{{.Tag}}' | sort -V -r | tail -n +4 | while read -r t; do [ "$t" = "$VERSION" ] || docker rmi "casadu:$t" >/dev/null 2>&1 || true; done
echo "== Freier Speicher: $(df -h / | awk 'NR==2{print $4}')"
IN
