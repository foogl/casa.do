# casadu-App (Android, später iOS)

Capacitor-Hülle um die casadu-Weboberfläche plus natives **Timeline-Widget** für den Homescreen
(Termine, Haushaltsaufgaben und persönliche To-dos/Google Tasks untereinander; Überfälliges steht immer bei „Heute“).

- Beim ersten Start die Adresse des eigenen casadu eingeben, dann wie gewohnt anmelden.
  Die App holt sich mit der Sitzung einen eigenen Geräteschlüssel fürs Widget
  (sichtbar und löschbar unter Einstellungen → KI & Verbindungen).
- Widget-Einstellungen: lange auf das Widget tippen → Einstellungen, oder lange auf das App-Symbol.
- Daten kommen von `GET /api/app/timeline`, Abhaken über `/api/chores/:id/complete` bzw. `/api/todos/:id/done`.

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
