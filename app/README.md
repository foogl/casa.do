# casa.do-App (Android, später iOS)

Capacitor-Hülle um die casa.do-Weboberfläche plus natives **Timeline-Widget** für den Homescreen
(Termine, Haushaltsaufgaben und persönliche To-dos/Google Tasks untereinander; Überfälliges steht immer bei „Heute“).

- Beim ersten Start die Adresse des eigenen casa.do eingeben, dann wie gewohnt anmelden.
  Die App holt sich mit der Sitzung einen eigenen Geräteschlüssel fürs Widget
  (sichtbar und löschbar unter Einstellungen → KI & Verbindungen).
- Widget-Einstellungen: lange auf das Widget tippen → Einstellungen, oder lange auf das App-Symbol.
- Daten kommen von `GET /api/app/timeline`, Abhaken über `/api/chores/:id/complete` bzw. `/api/todos/:id/done`.
- Updates: casa.do zeigt in der App einen Hinweis, sobald der Server eine neuere Version bereitstellt
  (`GET /api/app/android`). Aus dem Play Store installierte Apps öffnen den Play Store, alle anderen laden die APK
  vom eigenen casa.do und starten die Installation (`AppUpdater.kt`, `web/src/lib/appUpdate.js`).

## Bauen

Gebaut wird mit GitHub Actions (`.github/workflows/android.yml`). Lokal:

```sh
cd app && npm install && npx cap sync android && cd android && ./gradlew assembleRelease
```

Benötigt JDK 21 und das Android SDK. Version steht in `app/VERSION`.
Signieren: `android/keystore.properties` (storeFile, storePassword, keyAlias, keyPassword) oder die
Umgebungsvariablen `CASADU_KEYSTORE`, `CASADU_KEYSTORE_PASSWORD`. Ohne Schlüssel entsteht eine unsignierte APK.

Widgets lassen sich mit keinem plattformübergreifenden Werkzeug bauen: Android nutzt Kotlin/Jetpack Glance
(`android/app/src/main/java/app/casadu/android/widget`), für iOS kommt später ein SwiftUI-Widget (WidgetKit) dazu.
