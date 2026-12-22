<img src="web/public/logo.svg" alt="" width="72" />

# casa.do

[![Buy me a coffee](https://img.shields.io/badge/Buy%20me%20a%20coffee-foogl-FFDD00?logo=buymeacoffee&logoColor=black)](https://buymeacoffee.com/foogl)

Die selbst gehostete Haushalts-App für Familien, WGs und Homelabs – als installierbare PWA.

- **Ein Login für alles:** Passwort + TOTP (Authenticator-App), Mitglieder per E-Mail oder Link einladen
- **Portal für dein Heimnetz:** Proxmox, NAS, Home Assistant & Co. als Kacheln – geschützt durch denselben Login (Forward-Auth für Caddy), neue Systeme per Klick aus einem Katalog
- **Aufgaben:** Putzplan mit Wiederholung, fairer Rotation und Punkten
- **Einkauf:** gemeinsame Listen, automatisch nach Supermarkt-Gängen sortiert, live auf allen Geräten
- **Kalender & Termine:** iCloud-, Google-, Outlook- und CalDAV-Kalender anzeigen; eigener Abo-Link für den Handy-Kalender
- **Rezepte:** Import per Link (schema.org), Foto oder Text; Zutaten mit einem Klick auf die Einkaufsliste
- **Essensplan:** eine Woche im Voraus planen, eine Kachel je Tag; Rezepte verknüpfen und die Zutaten der ganzen Woche auf die Einkaufsliste setzen
- **Budget:** Ausgaben/Einnahmen, Kategorien mit Monatslimit, wer hat bezahlt
- **KI-Assistent überall:** Claude, ChatGPT, Gemini, Mistral oder lokal (Ollama / OpenAI-kompatibel). Die KI macht Vorschläge, du bestätigst.
- **Alexa:** eigener, privater Skill mit direkter Anbindung (ohne AWS): Einkauf, Aufgaben, Termine und Essensplan per Sprache; Einrichtung unter Einstellungen → KI & Verbindungen

## Technik

React + Vite + Tailwind (PWA) · Node.js (Fastify) · PostgreSQL

## Installation mit Docker (empfohlen)

Wie bei Home Assistant gibt es einen **Supervisor**: `docker compose` startet nur Datenbank und Supervisor,
der Supervisor legt den App-Container selbst an und kümmert sich um

- **Sicherungen:** täglich automatisch (Uhrzeit und Anzahl einstellbar), vor jedem Update und auf Knopfdruck.
  Herunterladen, Hochladen und Wiederherstellen direkt in der App. Vor jeder Wiederherstellung wird der aktuelle Stand gesichert.
- **Updates im laufenden Betrieb:** die neue Version wird gestartet und geprüft. Startet sie nicht,
  wird automatisch zur alten Version und zum alten Datenstand zurückgekehrt. Optional vollautomatisch nachts.

```bash
cp .env.example .env            # Passwörter/APP_KEY setzen
docker compose --profile build build   # App- und Supervisor-Image bauen
docker compose up -d
```

Danach `http://<server>:3000` öffnen. Admins finden alles unter **Einstellungen → System, Updates & Sicherungen**.

**Update-Quelle:** Mit `UPDATE_REPO=nutzer/casadu` und `APP_IMAGE=ghcr.io/nutzer/casadu` prüft der Supervisor
GitHub-Releases und lädt neue Images selbst. Ohne `UPDATE_REPO` gilt das höchste lokal gebaute Image `casadu:<version>`
als neueste Version (eigene Builds: `VERSION=1.2.0 docker compose --profile build build`).

**In einem LXC-Container / ohne Docker-Netzwerke:** `COMPOSE_FILE=docker-compose.yml:docker-compose.host.yml` in `.env`
setzen. Dann laufen alle Container im Host-Netz, die Datenbank lauscht nur auf 127.0.0.1, der Supervisor nur lokal.

> ⚠️ Alle Inhalte sind mit `APP_KEY` verschlüsselt, auch in den Sicherungen. Den Schlüssel zusätzlich im Passwort-Manager aufbewahren.

## Ohne Docker

Native Installation mit systemd + PostgreSQL: siehe `deploy/homeapp.service` und `deploy/deploy-native.sh`. Updates und Sicherungen über die
Oberfläche gibt es dann nicht, dafür `pg_dump` per Cron.

## Sicherheit

- Passwörter mit Argon2id, TOTP-Geheimnisse und Zugangsdaten AES-256-GCM-verschlüsselt (`APP_KEY`)
- Backup-Codes für die 2FA: einmal nutzbar, gespeichert wird nur eine Prüfsumme (HMAC)
- Schutz gegen Durchprobieren (pro IP und Konto), Wiederverwendung von TOTP-Codes wird abgelehnt
- Sitzungs-Cookies `HttpOnly`, `Secure`, `SameSite=Lax`; zusätzlicher CSRF-Header für alle Änderungen
- Die App sollte nur über HTTPS hinter einem Reverse-Proxy erreichbar sein

## Unterstützen

casa.do ist kostenlos und quelloffen. Wenn dir die App gefällt, kannst du das Projekt mit einem Kaffee unterstützen: [buymeacoffee.com/foogl](https://buymeacoffee.com/foogl)

## Lizenz

casa.do ist freie Software unter der [GNU Affero General Public License v3.0 oder später](LICENSE) (AGPL-3.0-or-later).
Du darfst die App nutzen, verändern und weitergeben. Wer eine veränderte Version anderen anbietet – auch nur übers Netz –,
muss deren Quellcode unter derselben Lizenz zugänglich machen (in `web/src/lib/about.js` den eigenen `SOURCE_URL` eintragen).

Copyright © 2026 die casa.do-Mitwirkenden
