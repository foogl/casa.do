#!/usr/bin/env bash
# Läuft im Emulator (GitHub Actions): Widget anzeigen, abhaken, aktualisieren; Bilder und Aufrufe festhalten.
set -euo pipefail
out="$RUNNER_TEMP/out"; mkdir -p "$out"
# Push: eigener VAPID-Schlüssel nur für diesen Test, verschickt wird mit derselben Bibliothek wie in casadu
wp="$RUNNER_TEMP/wp"; mkdir -p "$wp"; (cd "$wp" && npm init -y >/dev/null && npm install --no-audit --no-fund web-push@4 >/dev/null)
cp scripts/push-send.mjs "$wp/"; (cd "$wp" && node push-send.mjs keys > keys.json)
export VAPID_PUBLIC=$(python3 -c "import json;print(json.load(open('$wp/keys.json'))['publicKey'])") PUSH_SUB="$wp/sub.json"
python3 scripts/widget-mock.py 8099 > "$out/widget-requests.log" 2>&1 & mock=$!
trap 'kill $mock; adb logcat -d > "$out/widget-logcat.txt"' EXIT
adb shell settings put global hide_error_dialogs 1 # „Launcher reagiert nicht“ des langsamen Emulators verdeckt sonst das Widget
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

# ---- Push: anmelden, App beenden, echte Nachricht über Google schicken, Hinweis antippen ----
adb shell pm grant app.casadu android.permission.POST_NOTIFICATIONS
adb shell am force-stop app.casadu
for i in 1 2 3 4; do
  adb shell am start -W -n app.casadu/app.casadu.android.ProbeActivity --es base http://10.0.2.2:8099 --es push 1 >/dev/null
  for s in $(seq 1 40); do [ -s "$PUSH_SUB" ] && break 2; sleep 1; done
  adb logcat -d -s AndroidRuntime:E casadu-probe:* UP-FCMD:* C2mRequests:* MessengerIpcClient:* | tail -8; adb shell am force-stop app.casadu
done
[ -s "$PUSH_SUB" ] || { echo 'FEHLER: Push-Anmeldung kam nicht an'; exit 1; }
adb shell input keyevent HOME; sleep 3; adb shell am kill app.casadu; sleep 2
echo "App-Prozess vor dem Senden: $(adb shell pidof app.casadu || echo beendet)"
(cd "$wp" && node push-send.mjs send "$PUSH_SUB")
for s in $(seq 1 60); do adb shell dumpsys notification --noredact > "$out/notification.txt"; grep -q 'Müll rausbringen' "$out/notification.txt" && break; sleep 1; done
grep -q 'Müll rausbringen' "$out/notification.txt" || { echo 'FEHLER: Push-Nachricht wurde nicht angezeigt'; exit 1; }
echo "Push angezeigt nach ${s}s"
adb shell cmd statusbar expand-notifications; sleep 3; shot push
read -r x y < <(python3 - "$out/push.xml" <<'PY'
import re, sys
m = [n for n in re.findall(r'<node [^>]*>', open(sys.argv[1]).read()) if 'Müll rausbringen' in n]
a, b, c, d = map(int, re.search(r'bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"', m[0]).groups())
print((a + c) // 2, (b + d) // 2)
PY
); adb shell input tap "$x" "$y"; sleep 15
grep -q 'GET /aufgaben?aufgabe=c1' "$out/widget-requests.log" || { echo 'FEHLER: Antippen öffnet nicht den Eintrag'; tail "$out/widget-requests.log"; exit 1; }
echo 'Push: anmelden, empfangen bei beendeter App und antippen in Ordnung'
