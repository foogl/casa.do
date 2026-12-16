#!/usr/bin/env bash
# Läuft im Emulator (GitHub Actions): Widget anzeigen, abhaken, aktualisieren; Bilder und Aufrufe festhalten.
set -euo pipefail
out="$RUNNER_TEMP/out"; mkdir -p "$out"
python3 scripts/widget-mock.py 8099 > "$out/widget-requests.log" 2>&1 & mock=$!
trap 'kill $mock; adb logcat -d > "$out/widget-logcat.txt"' EXIT
adb install -r android/app/build/outputs/apk/probe/app-probe.apk
adb shell appwidget grantbind --package app.casadu --user 0
start() { adb shell am start -W -n app.casadu/app.casadu.android.ProbeActivity --es base http://10.0.2.2:8099; }
shot() { adb exec-out screencap -p > "$out/$1.png"; adb shell uiautomator dump /sdcard/ui.xml >/dev/null; adb pull -q /sdcard/ui.xml "$out/$1.xml" >/dev/null; }
tap() { # Element mit dieser Beschreibung antippen (erstes)
  read -r x y < <(python3 - "$1" "$2" <<'PY'
import re, sys
s = open(sys.argv[1]).read()
m = [n for n in re.findall(r'<node [^>]*>', s) if 'content-desc="%s"' % sys.argv[2] in n]
a, b, c, d = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', m[0]).groups())
print((a + c) // 2, (b + d) // 2)
PY
  ); adb shell input tap "$x" "$y"; }
start; sleep 25; shot widget
tap "$out/widget.xml" Erledigt; sleep 8; shot widget-abgehakt
tap "$out/widget-abgehakt.xml" Aktualisieren; sleep 8
adb shell settings put system font_scale 1.3; adb shell am force-stop app.casadu; start; sleep 15; shot widget-grosse-schrift
# App-Icon in der App-Übersicht
adb shell settings put system font_scale 1.0; adb shell input keyevent HOME; sleep 3; adb shell input swipe 540 1900 540 500 250; sleep 4; adb exec-out screencap -p > "$out/icon.png"
cat "$out/widget-requests.log"
grep -q 'POST /api/chores/c1/complete' "$out/widget-requests.log" || { echo 'FEHLER: Abhaken kam nicht an'; exit 1; }
grep -q 'POST /api/sync/now' "$out/widget-requests.log" || { echo 'FEHLER: Aktualisieren kam nicht an'; exit 1; }
