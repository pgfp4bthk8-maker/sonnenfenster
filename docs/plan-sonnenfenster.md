# Plan: Sonnenfenster – private Wetter- und Solar-App

Abgestimmt am 08.12.2026 im Interview mit dem Nutzer.

**Ziel:** Eine Web-App fürs iPhone, die auf einen Blick das Wetter der nächsten Tage samt Zuverlässigkeit und den erwarteten Ertrag der eigenen Solaranlage zeigt – nur mit frei zugänglichen Daten.

## Entscheidungen

- **Startbildschirm:** Überblick für heute, morgen und die nächsten 7 bis 14 Tage, jeweils mit Angabe, wie sicher die Prognose ist (aus Ensemble-Daten).
- **Solarprognose** gleich mit auf dem Startbildschirm (kWh pro Tag und Tageskurve). Mehrere Dachseiten, jede mit eigener Größe (kWp), Neigung und Richtung; die App rechnet sie einzeln und zählt sie zusammen.
- **Orte:** zu Hause ist fest eingestellt (nur dort gibt es die Solarprognose), weitere Orte über eine Ortssuche.
- **Extras:** Unwetterwarnungen des Deutschen Wetterdienstes, Regenradar auf einer OpenStreetMap-Karte.
- **Ohne Internet:** letzte Prognose mit Zeitstempel („Stand: …“).
- **Gerät:** iPhone im Hochformat, Web-App vom Home-Bildschirm; auf iPad und PC einfach gut bedienbar.
- **Aussehen:** automatisch hell oder dunkel nach Systemeinstellung.
- **Technik:** reines HTML/CSS/JavaScript ohne Build-Schritt, GitHub Pages.
- **Datenquellen:** Open-Meteo (Wetter, Ensembles, Einstrahlung, Ortssuche), Bright Sky (DWD-Warnungen), DWD-Kartendienst (Radar), OpenStreetMap (Karte).
- **Datenschutz:** Standort und Anlagendaten nur auf dem Gerät, nie im Repo.
- **Backup:** Einstellungen als Datei sichern und wieder einlesen.

## Bewusst später oder gar nicht

- Ertrag automatisch aus dem Wechselrichter holen (von Hand seit 0.4.0)
- Rückblick auf vergangene Tage (Pollen, UV-Index und eigener Standort seit 0.6.0)
- Widgets auf dem Home-Bildschirm (kann eine Web-App nicht)
- Blitzkarte (keine freie Quelle gefunden)
- Eigene iPad-Ansicht
- Push-Benachrichtigungen bei Unwetter (bräuchte einen eigenen Server)

## Annahmen

- Systemverluste der Anlage vorläufig 14 % (in den Einstellungen änderbar).
- Name auf dem Home-Bildschirm: „Sonnenfenster“ (13 Zeichen) – auf dem iPhone prüfen, ob er abgeschnitten wird.
