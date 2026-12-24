# Design der casa-Apps

Gilt für casa.do, casa.doc, casa.alarm, die Sicherung und jede neue casa-App. Stand: 2026-12-24, casa.do 1.18.0.
Die Werte stammen aus dem Code von casa.do. Führend sind `web/src/index.css` (Farben, Komponenten) und `web/brand/logo.py` (Logo). Weicht dieses Dokument ab, gilt der Code, und das Dokument wird nachgezogen.

## 1. Logo

Ein Ring mit Hausdach und Kamin in Blau, darin ein kleines weißes Symbol. Der Ring ist in allen Apps gleich, nur das Symbol wechselt.

Alle Dateien erzeugt `python3 web/brand/logo.py --bilder` nach `web/public/brand/v2/`. Nichts von Hand oder nach Augenmaß ändern.

**Zeichenfläche** 1024 × 1024, Hintergrund senkrechter Verlauf `#1d3c6e` (oben) nach `#0e2143` (unten).

**Ring mit Haus:** `translate(512 491) scale(2.1)`, Kontur `#48abff`, Stärke 44, runde Enden und Ecken
- Ring und Dach: `M50 -98.1L0 -140L-83.6 -69.6A130 130 0 1 0 129.8 38`
- Kamin: `M-87 -70V-142H-65V-80Z`, gefüllt `#48abff`, Konturstärke 8

**Weißes Symbol:** `translate(X Y) scale(0.74)`, runde Enden und Ecken

| App | X | Y | Form |
|---|---|---|---|
| casa.do, Haken | 524 | 548.6 | `M-135 10L-40 105L135 -85`, Stärke 72 |
| casa.doc, Textzeilen | 526 | 544 | `M-120 -65H120M-120 65H30`, Stärke 72 |
| casa.alarm, Glocke | 512 | 529.64 | `M-95 60V-20A95 95 0 0 1 95 -20V60Z` gefüllt, Stärke 40; `M-130 70H130`, Stärke 44; `M-22 140H22`, Stärke 48 |
| Sicherung, Schloss | 512 | 540.96 | Rechteck -105/-20, 210 × 150, Radius 14, gefüllt, Stärke 40; Bügel `M-66 -30V-70A66 66 0 0 1 66 -70V-30`, Stärke 44; Schlüsselloch `M0 40V72` in `#16305c`, Stärke 44 |

**Fassungen** (Skalierung immer um die Mitte 512/512)

| Fassung | Eckenradius | Skalierung | Dateien |
|---|---|---|---|
| App-Icon, Kopfleiste, Kacheln | 232 | 1 | `<app>.svg`, `-192.png`, `-512.png` |
| Apple-Startbildschirm | 0, deckend | 1 | `-apple-180.png` |
| Maskierbar (installierte Web-App) | 0, deckend | 0,88 | `-maskable-512.png` |
| Favicon | 200 | 1,18, Symbol 0,8288 | `-favicon.svg`, `.ico` (16/32/48) |
| Android, adaptiv | Maske vom Handy | 0,6667 (sichtbar sind 72 von 108 dp) | `ic_launcher_foreground.xml`, `ic_launcher_monochrome.xml` |

Symbolhöhe im Favicon: casa.do 547.712, casa.doc 544, casa.alarm 528.397, Sicherung 541.315.

**Android-Startbild:** dunkler Kreis `#16305C` hinter dem Zeichen, sonst ist das weiße Symbol auf hellem Grund unsichtbar.

**Regeln**
- Das Logo hat immer seinen dunklen Hintergrund. Ausnahme: einfarbige Android-Symbole.
- Verlaufs-IDs müssen auf einer Seite eindeutig sein (`casa-do`, `casa-doc`, …).
- Neue Fassung heißt neuer Ordner (`v3`) in `logo.py`, `brand.js`, `index.html`, `vite.config.js` und `push-sw.js`. So behält kein Browser das alte Bild. Die alten Adressen (`/icon-192.png`, `/favicon.svg` …) liefern weiter das aktuelle Logo.

## 2. Schriftzug

- Icon links, Schriftzug rechts daneben, Abstand ein Viertel der Icon-Höhe.
- Stärke 700, Laufweite -0,035em, Textfarbe des Themas. **Nur der Punkt ist blau** (`#48abff`).
- Schriftgröße rund 0,6 der Icon-Höhe: Kopfleiste Icon 32 px und Schrift 20 px, Login Icon 64 px und Schrift 38 px.
- Immer klein geschrieben. Vorgelesen wird ein Wort (`role="img"` mit `aria-label="casa.do"`).
- casa.do: `components/Brand.jsx` (`Wordmark`, `BrandLockup`). Am Handy steht auf Unterseiten statt des Schriftzugs der Name des Bereichs.
- Die Sicherung heißt „USB-Sicherung“, gleiche Schrift, kein blauer Punkt.

## 3. Farben

| Zweck | Variable | Hell | Dunkel |
|---|---|---|---|
| Hintergrund | `--canvas` | `#f4f5f8` | `#13141b` |
| Fläche, Karte | `--surface` | `#ffffff` | `#1c1d26` |
| Zweite Fläche | `--surface-2` | `#f7f8fb` | `#20212b` |
| Vertieft | `--sunken` | `#eef0f4` | `#17181f` |
| Linie | `--line` | `#e4e7ee` | Weiß 7 % |
| Text | `--ink` | `#171a26` | `#eceef4` |
| Nebentext | `--muted` | `#697086` | `#8b90a3` |
| Akzent | `--accent` | `#1f8ef1` | `#3aa0f6` |
| Akzent zart | `--accent-soft` | Akzent 10 % | Akzent 14 % |
| Logo-Blau | `--brand` | `#48abff` | `#48abff` |
| KI | `--ai` | `#9a78d6` | `#9a78d6` |
| KI zart | `--ai-soft` | KI 14 % | KI 14 % |
| Erfolg | `--success` | `#16a34a` | `#2fbf71` |
| Gefahr | `--danger` | `#e5484d` | `#f2555a` |
| Warnung | `--warning` | `#d97706` | `#f0a33a` |

- Neutrale Flächen und ein blauer Akzent. Grün, Rot und Orange nur für Status, Lila nur für KI.
- `--brand` ist nur für Logo und Punkt, nie für Knöpfe oder Text.
- Bereichsfarben der Kacheln stehen in `web/src/lib/modules.js`.
- Hell und dunkel werden immer beide gebaut und geprüft.

## 4. Schrift

`"Inter", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`. Nichts von fremden Servern laden.

| Zweck | Größe | Stärke |
|---|---|---|
| Seitentitel | 20 px, ab 640 px Breite 24 px | 600 |
| Dialogtitel | 18 px | 600 |
| Eingabefelder | 15 px | 400 |
| Normaler Text, Knöpfe | 14 px | 400, Knöpfe 600, Navigation 500 |
| Nebentext, Pillen | 12 px | 400, Pillen 500 |
| Abschnittstitel (`section-title`) | 12 px, Großbuchstaben | 600 |
| Untere Navigation | 11 px | 500 |

## 5. Form und Komponenten

| Teil | Werte |
|---|---|
| Karte (`card`, `panel`) | Radius 16 px, 1 px Linie, Fläche; `panel` mit 20 px Innenabstand |
| Eingabefeld (`input`) | Radius 22 px, **kein Rand**, Füllung Text 5 % (Fokus 8 %), Abstand 16/10 px |
| Mehrzeiliges Feld | Radius 16 px, wächst mit dem Text, kein Ziehgriff |
| Eingabeleiste (`PromptShell`) | Radius 26 px, runde Knöpfe 40 px, Pfeil immer Akzent |
| Knopf (`btn`) | Radius 20 px, Abstand 16/10 px |
| Hauptknopf (`btn-primary`) | Akzent, weiße Schrift |
| Nebenknopf (`btn-ghost`) | Text 7 %, ohne Rand |
| Hinzufügen, Entfernen | Grün oder Rot 15 % mit farbiger Schrift |
| Symbolknopf (`icon-btn`) | Kreis 40 px, Text 7 %, ohne Rand, Symbol 18 px |
| Pille (`pill`) | ganz rund, 1 px Linie; aktiv: Akzent zart |
| Abstand nebeneinander | Knöpfe 8 px (`btn-row`), Kacheln 12 px |

- Schatten nur für Schwebendes (Dialoge, Menüs). Karten haben keinen.
- Symbole: lucide, Strichstärke 1,8. KI immer `AiIcon` (Sparkles).
- **Kopfleiste:** 56 px, ab 1024 px Breite 64 px, unten eine Linie. Am Handy bleibt sie beim Scrollen stehen.
- **Navigation:** ab 1024 px Seitenleiste mit 260 px, darunter unten vier Einträge und „Mehr“. Aktiv ist Akzent auf Akzent zart.
- **Breite:** höchstens 1440 px. Seitenrand 16 px, ab 640 px 24 px, ab 1024 px 32 px.
- **Umbruchpunkte:** 640, 768, 1024, 1280 px (Standard von Tailwind).

## 6. Bedienung

- Einträge öffnen sich als ganze Seite, zuerst zum Lesen. Oben links Zurück, rechts Bearbeiten und Löschen als Kreise (`EntryPage`).
- Dialoge nur für Kleines, nie die Meldungen des Browsers (`askConfirm`, `askDelete`, `askText`, `showAlert`).
- Knöpfe stehen einzeln nebeneinander und werden nie zu einer Gruppe zusammengeschoben.
- Seitentitel ohne Beschreibungstext, Kacheln der Startseite ohne Untertitel.
- Vorschläge und Optionen brauchen höchstens eine Zeile und scrollen seitlich. Nichts springt beim Tippen.
- Lange Listen kurz halten: zuerst fünf Einträge, dann „weitere“. Filter stecken hinter einem Knopf.
- Symbolknöpfe haben immer ein `aria-label`. Einspaltige Raster immer mit `grid-cols-1`, sonst wird die Seite am Handy zu breit.
- Sprache: Deutsch, Du, kurze Sätze.

## 7. Neue casa-App

1. In `web/brand/logo.py` unter `APPS` ein Symbol ergänzen: weiß, runde Enden, Maßstab 0,74, gleiche Strichstärken (40 bis 72). **Waagerecht unter der Dachspitze ausrichten (optische Mitte bei x = 512), senkrecht optisch mittig im Ring, mit Luft zum Ring.** Ring, Farben und Verlauf bleiben.
2. `python3 web/brand/logo.py --bilder` ausführen und den Namen in `web/src/lib/brand.js` eintragen. Dann zeigt casa.do das Logo auf der Kachel.
3. Schriftzug `casa.name` nach Abschnitt 2, Farben und Komponenten nach 3 bis 5.
4. Hell, dunkel und Handybreite (360 px) prüfen.

## 8. Offen und bekannte Abweichungen

- **Inter wird nicht mitgeliefert.** Auf Geräten ohne Inter erscheint die Systemschrift.
- Weiße Schrift auf `btn-primary` hat einen Kontrast von etwa 3,4 : 1 (hell) und 2,8 : 1 (dunkel). Empfohlen sind 4,5 : 1. casa.doc nutzt dafür dunkleres Blau (`#1470c4`, dunkel `#1c74c4`) und auch für Nebentext, Status und Felder leicht andere Werte.
- casa.doc: Felder mit 1 px Rand, „Testordner/Nextcloud“ als zusammenhängende Auswahl. Beides weicht von Abschnitt 5 und 6 ab.
- Ein einheitlicher Tastaturfokus fehlt in casa.do. Nur Eingabeleisten haben ihn, casa.doc und die Sicherung überall (2 px Akzent).
- casa.alarm wird in einem eigenen Projekt gepflegt. Dessen Farben und Bedienung sind hier nicht geprüft.
