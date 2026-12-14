#!/usr/bin/env bash
# Prüft das gebaute APK: Widget-Aktionen müssen ihren leeren Konstruktor behalten (sonst reagieren die Knöpfe nicht).
set -euo pipefail
apk="$1"; tmp=$(mktemp -d)
unzip -q -o "$apk" 'classes*.dex' -d "$tmp"
fail=0
for cls in CompleteAction RefreshAction; do
  out=$(for f in "$tmp"/classes*.dex; do python3 -I "$(dirname "$0")/dexcls.py" "$f" "widget/$cls;"; done)
  echo "$out"
  grep -q "widget/$cls;-><init>" <<<"$out" || { echo "FEHLER: $cls ohne Konstruktor im APK"; fail=1; }
done
exit $fail
