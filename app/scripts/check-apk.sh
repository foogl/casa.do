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
# Update aus der App: die Weboberfläche ruft diese Methoden per Reflection auf
out=$(for f in "$tmp"/classes*.dex; do python3 -I "$(dirname "$0")/dexcls.py" "$f" "android/AppUpdatePlugin;"; done)
echo "$out"
for m in getState start; do
  grep -q "AppUpdatePlugin;->$m\$" <<<"$out" || { echo "FEHLER: AppUpdatePlugin.$m fehlt im APK"; fail=1; }
done
out=$(for f in "$tmp"/classes*.dex; do python3 -I "$(dirname "$0")/dexcls.py" "$f" "push/PushPlugin;"; done)
echo "$out"
for m in getState enable disable afterPermission; do
  grep -q "PushPlugin;->$m\$" <<<"$out" || { echo "FEHLER: PushPlugin.$m fehlt im APK"; fail=1; }
done
exit $fail
