# Notizbücher

Notizbuch-App zum Schreiben mit Stift oder Finger, mit PDF-Import und -Export und Tonaufnahme. Alle Hefte bleiben auf dem Gerät.

## Auf dem iPad installieren

1. https://roju67.github.io/notizbuecher/ in Safari öffnen.
2. Auf „Teilen“ tippen, dann auf „Zum Home-Bildschirm“.
3. Hefte erst in der installierten App anlegen.

## Aufbau

- `docs/`: fertige Web-App, wird über GitHub Pages ausgeliefert
- `quelle/index.html`, `quelle/app.js`: gemeinsamer Programmcode
- `quelle/ipad/build.py`: baut die Web-App nach `quelle/ipad/app`, Inhalt danach nach `docs/` kopieren
- `quelle/android/build.sh`: baut die Android-APK

Enthält pdf.js (Apache 2.0), jsPDF (MIT) und die Schriften Figtree, Gabarito und Kalam (SIL OFL).
