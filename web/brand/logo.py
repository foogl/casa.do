#!/usr/bin/env python3
"""Einzige Quelle für das casa-Logo. Schreibt alle Fassungen, nichts davon von Hand ändern.

  python3 web/brand/logo.py            SVG-Dateien und Android-Symbole (überall lauffähig)
  python3 web/brand/logo.py --bilder   zusätzlich PNG und ICO (braucht rsvg-convert)

Aufbau, Maße und Regeln: DESIGN.md im Hauptordner.
Wird das Logo geändert: V erhöhen (neue Adressen, damit kein Browser das alte behält) und in web/src/lib/brand.js nachziehen.
"""
import os, struct, subprocess, sys

V = 'v2'
HIER = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.join(HIER, '..', 'public')
ZIEL = os.path.join(WEB, 'brand', V)
RES = os.path.join(HIER, '..', '..', 'app', 'android', 'app', 'src', 'main', 'res', 'drawable')

BLAU, WEISS, TIEF = '#48abff', '#ffffff', '#16305c'
OBEN, UNTEN = '#1d3c6e', '#0e2143'
RING = 'M50 -98.1L0 -140L-83.6 -69.6A130 130 0 1 0 129.8 38'
KAMIN = 'M-87 -70V-142H-65V-80Z'

# Symbol je App: X, Y, Y im Favicon, Formen (Pfad, Füllung, Kontur, Stärke)
APPS = {
    'do': (524, 548.6, 547.712, [('M-135 10L-40 105L135 -85', None, WEISS, 72)]),
    'doc': (526, 544, 544, [('M-120 -65H120M-120 65H30', None, WEISS, 72)]),
    'alarm': (512, 529.64, 528.397, [
        ('M-95 60V-20A95 95 0 0 1 95 -20V60Z', WEISS, WEISS, 40),
        ('M-130 70H130', None, WEISS, 44),
        ('M-22 140H22', None, WEISS, 48)]),
    'sicherung': (512, 540.96, 541.315, [
        ('RECT', WEISS, WEISS, 40),
        ('M-66 -30V-70A66 66 0 0 1 66 -70V-30', None, WEISS, 44),
        ('M0 40V72', None, TIEF, 44)]),
}


def svg(app, rx, s=1, favicon=False):
    x, y, yf, formen = APPS[app]
    y, z = (yf, 0.8288) if favicon else (y, 0.74)
    vid = f'casa-{app}' + ('-f' if favicon else '')          # je Fassung eindeutig, auch wenn mehrere auf einer Seite stehen
    teile = []
    for d, f, k, w in formen:
        art = f'fill="{f or "none"}" stroke="{k}" stroke-width="{w}"'
        teile.append(f'<rect x="-105" y="-20" width="210" height="150" rx="14" {art}/>' if d == 'RECT' else f'<path d="{d}" {art}/>')
    ecke = f' rx="{rx}"' if rx else ''
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">'
            f'<defs><linearGradient id="{vid}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{OBEN}"/><stop offset="1" stop-color="{UNTEN}"/></linearGradient></defs>'
            f'<rect width="1024" height="1024"{ecke} fill="url(#{vid})"/>'
            f'<g transform="translate(512 512) scale({s}) translate(-512 -512)" stroke-linecap="round" stroke-linejoin="round">'
            f'<g transform="translate(512 491) scale(2.1)" stroke="{BLAU}"><path d="{RING}" fill="none" stroke-width="44"/><path d="{KAMIN}" fill="{BLAU}" stroke-width="8"/></g>'
            f'<g transform="translate({x} {y}) scale({z})">{"".join(teile)}</g></g></svg>\n')


def android(farbe_ring, farbe_symbol, breite, s, hinweis, kante=1024):
    """Vektorbild für casa.do; s verkleinert um die Mitte (Startbildschirm-Symbole zeigen 72 von 108 dp)."""
    x, y, _, formen = APPS['do']
    rand = 'android:strokeLineCap="round" android:strokeLineJoin="round"'
    off = (1024 - kante) / 2
    ab = f' android:translateX="{-off:g}" android:translateY="{-off:g}"' if off else ''
    sym = ''.join(f'            <path android:strokeColor="{farbe_symbol}" android:strokeWidth="{w}" {rand} android:pathData="{d}" />\n' for d, _, _, w in formen)
    return (f'<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
            f'    android:width="{breite}dp" android:height="{breite}dp" android:viewportWidth="{kante}" android:viewportHeight="{kante}">\n'
            f'    <!-- {hinweis} Erzeugt von web/brand/logo.py -->\n'
            f'    <group{ab}>\n'
            f'    <group android:pivotX="512" android:pivotY="512" android:scaleX="{s:.5g}" android:scaleY="{s:.5g}">\n'
            f'        <group android:translateX="512" android:translateY="491" android:scaleX="2.1" android:scaleY="2.1">\n'
            f'            <path android:strokeColor="{farbe_ring}" android:strokeWidth="44" {rand} android:pathData="{RING}" />\n'
            f'            <path android:fillColor="{farbe_ring}" android:strokeColor="{farbe_ring}" android:strokeWidth="8" {rand} android:pathData="{KAMIN}" />\n'
            f'        </group>\n'
            f'        <group android:translateX="{x}" android:translateY="{y}" android:scaleX="0.74" android:scaleY="0.74">\n{sym}        </group>\n'
            f'    </group>\n    </group>\n</vector>\n')


def schreiben(pfad, inhalt):
    os.makedirs(os.path.dirname(pfad), exist_ok=True)
    with open(pfad, 'wb') as f:
        f.write(inhalt if isinstance(inhalt, bytes) else inhalt.encode())


def png(quelle, px):
    return subprocess.run(['rsvg-convert', '-w', str(px), '-h', str(px)], input=quelle.encode(), stdout=subprocess.PIPE, check=True).stdout


def ohne_alpha(b):
    """rsvg-convert schreibt ganz deckende Bilder ohne Alphakanal (Farbtyp 2); alles andere wäre durchsichtig."""
    assert b[24:26] == bytes((8, 2)), 'Bild ist teilweise durchsichtig'
    return b


def ico(bilder):
    kopf, daten = struct.pack('<HHH', 0, 1, len(bilder)), b''
    for px, b in bilder:
        kopf += struct.pack('<BBBBHHII', px, px, 0, 0, 1, 32, len(b), 6 + 16 * len(bilder) + len(daten))
        daten += b
    return kopf + daten


for app in APPS:
    schreiben(f'{ZIEL}/{app}.svg', svg(app, 232))
    schreiben(f'{ZIEL}/{app}-favicon.svg', svg(app, 200, 1.18, True))
    if '--bilder' in sys.argv:
        for px in (192, 512):
            schreiben(f'{ZIEL}/{app}-{px}.png', png(svg(app, 232), px))
        schreiben(f'{ZIEL}/{app}-apple-180.png', ohne_alpha(png(svg(app, 0), 180)))
        schreiben(f'{ZIEL}/{app}-maskable-512.png', ohne_alpha(png(svg(app, 0, 0.88), 512)))
        schreiben(f'{ZIEL}/{app}.ico', ico([(px, png(svg(app, 200, 1.18, True), px)) for px in (16, 32, 48)]))

# Alte Adressen weiter bedienen (installierte Apps, Lesezeichen, README): gleicher Name, neues Bild
schreiben(f'{WEB}/app-logo.svg', svg('do', 232))
schreiben(f'{WEB}/logo.svg', svg('do', 232))
schreiben(f'{WEB}/icon.svg', svg('do', 0))
schreiben(f'{WEB}/favicon.svg', svg('do', 200, 1.18, True))
if '--bilder' in sys.argv:
    for alt, neu in (('icon-192.png', 'do-192.png'), ('icon-512.png', 'do-512.png'), ('apple-touch-icon.png', 'do-apple-180.png'), ('favicon.ico', 'do.ico')):
        with open(f'{ZIEL}/{neu}', 'rb') as f:
            schreiben(f'{WEB}/{alt}', f.read())

if os.path.isdir(RES):
    a = 72 / 108
    schreiben(f'{RES}/ic_launcher_foreground.xml', android('#FF48ABFF', '#FFFFFFFF', 108, a, 'wie web/public/app-logo.svg, sichtbar sind 72 von 108dp.'))
    schreiben(f'{RES}/ic_launcher_monochrome.xml', android('#FFFFFFFF', '#FFFFFFFF', 108, a, 'einfarbige Fassung, Farbe kommt vom Handy.'))
    schreiben(f'{RES}/ic_notification.xml', android('#FFFFFFFF', '#FFFFFFFF', 24, 1, 'casa.do-Zeichen einfarbig für die Statusleiste.', 768))
print('fertig:', os.path.normpath(ZIEL))
