#!/bin/bash
# Holt die von GitHub Actions gebaute (unsignierte) Android-App, signiert sie mit dem eigenen Schlüssel
# und legt sie in casadus Datenordner. casadu bietet sie dann unter Einstellungen → Profil → Android-App an.
# Leichtgewichtig: nur Signieren (ein Kern, 512 MB), kein Bauen auf dem Server.
#   bash deploy/android-sign.sh            neueste App-Version
#   bash deploy/android-sign.sh 1.0.1      bestimmte Version
# Schlüssel: /root/.casadu-android/{release.jks,keystore.properties,apksigner.jar} – sichern!
set -euo pipefail
CT=103; REPO=foogl/casadu; KEYDIR=/root/.casadu-android
VOL=/var/lib/docker/volumes/casadu_app-data/_data/android

if [ -n "${1:-}" ]; then TAG="app-v$1"; else
  TAG=$(curl -fsS "https://api.github.com/repos/$REPO/releases?per_page=30" | python3 -c "
import json,sys
rs=[r['tag_name'] for r in json.load(sys.stdin) if r['tag_name'].startswith('app-v')]
key=lambda t: tuple(int(x) for x in t[5:].split('.'))
print(max(rs,key=key) if rs else '')")
fi
[ -n "$TAG" ] || { echo "Kein App-Release gefunden"; exit 1; }
VERSION=${TAG#app-v}; IFS=. read -r MA MI PA <<< "$VERSION"; CODE=$((MA * 10000 + MI * 100 + PA))
URL="https://github.com/$REPO/releases/download/$TAG/casadu-$VERSION-unsigned.apk"
echo "== $TAG"

TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
curl -fsSLo "$TMP/unsigned.apk" "$URL"
PW=$(grep '^storePassword=' "$KEYDIR/keystore.properties" | cut -d= -f2-)
printf '%s' "$PW" > "$TMP/pw"; chmod 600 "$TMP/pw"
cp "$KEYDIR/release.jks" "$KEYDIR/apksigner.jar" "$TMP/"
tar -C "$TMP" -czf "$TMP/sign.tgz" unsigned.apk pw release.jks apksigner.jar
pct push $CT "$TMP/sign.tgz" /root/casadu-sign.tgz --perms 600

pct exec $CT -- env VERSION="$VERSION" CODE="$CODE" VOL="$VOL" bash -s <<'IN'
set -euo pipefail
W=$(mktemp -d); trap 'rm -rf "$W" /root/casadu-sign.tgz' EXIT
tar -C "$W" -xzf /root/casadu-sign.tgz
nice -n 19 docker run --rm --cpus 1 --memory 512m --network none -v "$W:/w" eclipse-temurin:21-jre \
  sh -c 'java -Xmx256m -jar /w/apksigner.jar sign --ks /w/release.jks --ks-key-alias casadu --ks-pass file:/w/pw --out /w/casadu.apk /w/unsigned.apk \
         && java -Xmx256m -jar /w/apksigner.jar verify /w/casadu.apk && echo signiert'
mkdir -p "$VOL"
install -m 644 -o 1000 -g 1000 "$W/casadu.apk" "$VOL/casadu.apk.new" && mv "$VOL/casadu.apk.new" "$VOL/casadu.apk"
printf '{"version":"%s","versionCode":%s,"signedAt":"%s"}\n' "$VERSION" "$CODE" "$(date -Is)" > "$VOL/casadu.json"
chown 1000:1000 "$VOL" "$VOL/casadu.json"
ls -la "$VOL"
IN
echo "== Fertig: casadu-App $VERSION bereitgestellt"
