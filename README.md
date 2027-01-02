# Sonnenfenster

Private Wetter- und Solar-App fürs iPhone (läuft auch auf iPad und PC). Sie zeigt das Wetter der nächsten 16 Tage, wie sicher die Prognose ist, und den erwarteten Ertrag der eigenen Solaranlage – nur mit frei zugänglichen Daten, ohne Konto und ohne eigenen Server.

**Version:** 0.7.0 – was sich in jeder Version geändert hat, steht in [`CHANGELOG.md`](CHANGELOG.md).

## Was die App kann

- **Wetter auf einen Blick:** aktuell, nächste 24 Stunden, 16 Tage. Tippen auf einen Tag zeigt Temperatur, Regen und Solarertrag Stunde für Stunde.
- **Wetterbericht in Worten** mit Tipps, z. B. zu Glätte, Gewitter, Sonnenschutz oder der besten Zeit für draußen.
- **Details als Kacheln:** gefühlte Temperatur, UV, Wind, Luftqualität, Pollen, Feuchte, Druck, Sicht, Sonne, Mond und die Messung der nächsten Wetterstation.
- **Wetterdienste im Vergleich:** vier Vorhersagen nebeneinander und wer zuletzt richtig lag.
- **Sonnenstunden** für jeden Tag als Balken in der Übersicht.
- **Zuverlässigkeit:** ●●● sicher, ●●○ mittel, ●○○ unsicher – berechnet aus 51 Rechenläufen des europäischen Wettermodells (ECMWF-Ensemble). Dazu die Spanne der Temperatur.
- **Solarprognose** für den Heimatort: kWh pro Stunde und Tag, mit Spanne. Mehrere Dachseiten mit eigener Leistung (kWp), Neigung und Richtung – die Richtung lässt sich mit dem Kompass des iPhones messen. Zeigt die besten Stunden für große Verbraucher.
- **Abgleich mit der eigenen Anlage:** Momentaufnahmen aus der Wechselrichter-App eintragen – die App schlägt daraus eine Korrektur je Dachseite vor.
- **Tagesvergleich:** abends den Tagesertrag eintragen und sehen, wie gut die Prognose vom Morgen war.
- **Regen in den nächsten 2 Stunden** als Zeile auf der Startseite.
- **Weitere Orte** über die Ortssuche oder den eigenen Standort.
- **Startseite anpassen:** Abschnitte ausblenden und umsortieren.
- **Unwetterwarnungen** des Deutschen Wetterdienstes.
- **Regenradar** mit Vorhersage für 24 Stunden: zwei Stunden vom Radar, danach gröber aus dem Wettermodell.
- **Ohne Internet:** zeigt die zuletzt geladene Prognose mit Zeitstempel.
- **Sicherung** der Einstellungen als Datei (z. B. in iCloud Drive).
- Hell oder dunkel nach Systemeinstellung.

Alle Einstellungen (Heimatort, Orte, Solaranlage) bleiben im Browser des Geräts. Nichts davon steht im Code.

## Auf dem iPhone installieren

1. In Safari öffnen: **https://pgfp4bthk8-maker.github.io/sonnenfenster/**
2. Teilen-Knopf (Quadrat mit Pfeil) → **Zum Home-Bildschirm**.
3. Beim ersten Start den Heimatort suchen, dann unter **Mehr** die Solaranlage eintragen.

## Datenquellen

| Was | Quelle |
|---|---|
| Prognose, Ensembles, Einstrahlung, Ortssuche | [Open-Meteo](https://open-meteo.com) (CC BY 4.0), u. a. mit Modellen des DWD (ICON) und des ECMWF |
| Vergleich der Wetterdienste | DWD, ECMWF, Météo-France und NOAA über [Open-Meteo](https://open-meteo.com) |
| Luftqualität, Pollen | [Copernicus/CAMS](https://atmosphere.copernicus.eu) über [Open-Meteo](https://open-meteo.com) |
| Übliche Temperaturen (30 Jahre) | Copernicus-Klimareihe ERA5 über [Open-Meteo](https://open-meteo.com) |
| Warnungen, Messwerte, Regen der nächsten 2 Stunden | [Deutscher Wetterdienst](https://www.dwd.de) über [Bright Sky](https://brightsky.dev) |
| Regenradar | [Deutscher Wetterdienst](https://www.dwd.de) über [Bright Sky](https://brightsky.dev); Wolken und Sonne: [Open-Meteo](https://open-meteo.com) |
| Karte, Postleitzahlen, Name des Standorts | © [OpenStreetMap](https://www.openstreetmap.org/copyright)-Mitwirkende, angezeigt mit [Leaflet](https://leafletjs.com) (BSD-2, liegt in `vendor/leaflet/`) |

Open-Meteo ist für nicht-kommerzielle Nutzung kostenlos.

## Lokal testen

Im Projektordner:

```
node tools/server.js
```

Dann im Browser `http://localhost:8010` öffnen. Ein Doppelklick auf `index.html` geht nicht (die App nutzt JavaScript-Module).

## Aufbau

Reines HTML, CSS und JavaScript ohne Build-Schritt – GitHub Pages liefert die Dateien direkt aus. Details für die Weiterentwicklung stehen in [`CLAUDE.md`](CLAUDE.md), der abgestimmte Plan in [`docs/plan-sonnenfenster.md`](docs/plan-sonnenfenster.md).
