#!/bin/bash
# Probe-Build der Weboberfläche (und Syntaxprüfung des Servers) in CT 103 – rollt nichts aus.
set -euo pipefail
CT=103; SRC=/root/homeapp; TMP=$(mktemp -d)
tar -C "$SRC" --exclude=node_modules --exclude=dist -czf "$TMP/src.tgz" server web Dockerfile
pct push $CT "$TMP/src.tgz" /tmp/buildcheck.tgz; rm -rf "$TMP"
pct exec $CT -- bash -s <<'IN'
set -uo pipefail
rm -rf /tmp/buildcheck && mkdir -p /tmp/buildcheck && cd /tmp/buildcheck && tar -xzf /tmp/buildcheck.tgz && rm /tmp/buildcheck.tgz
docker build --network host --target web -t casadu-buildcheck:tmp . 2>&1 | grep -vE '^#[0-9]+ (sha256|extracting|transferring|resolve|DONE|CACHED)' | tail -40
rc=${PIPESTATUS[0]}
docker run --rm -v /tmp/buildcheck/server:/s -w /s node:22-bookworm-slim sh -c 'for f in $(find src migrations -name "*.js"); do node --check "$f" || echo "SYNTAX: $f"; done' 2>&1 | tail -20
docker rmi -f casadu-buildcheck:tmp >/dev/null 2>&1; docker image prune -f >/dev/null; docker builder prune -af >/dev/null 2>&1
exit $rc
IN
