# CLAUDE.md – Übergabe für Claude Code

**Sonnenfenster**: private Wetter- und Solar-App, Web-App fürs iPhone (Home-Bildschirm). Entstanden am 08.12.2026.
Abgestimmter Plan: **`docs/plan-sonnenfenster.md`**. **Persönliches** (Angaben zum Nutzer und seinen Geräten, Standort, Anlagendaten, Pfade) steht nur in **`CLAUDE.local.md`** – git-ignoriert.

## Harte Regeln

1. **Keine privaten Daten im Repository** (Repo wird öffentlich für GitHub Pages): kein echter Standort, keine Anlagendaten, keine Namen, Mail-Adressen, lokalen Pfade. Solches gehört in `CLAUDE.local.md`. Vor jedem Commit den Diff prüfen. Tests mit neutralem Ort (z. B. Kassel).
2. **Kein Build-Schritt, keine CDN-Abhängigkeiten.** Reines HTML/CSS/JS mit ES-Modulen. Bibliotheken liegen in `vendor/` (bisher nur Leaflet 1.9.4).
3. **Nur freie Datenquellen ohne Konto/Schlüssel** (Open-Meteo, Bright Sky, OpenStreetMap). Quellen in der App nennen (Open-Meteo: CC BY 4.0).
4. **Bei jeder neuen Version:** `APP_VERSION` in `js/app.js`, `CACHE` in `sw.js` hochzählen, neue Dateien in `FILES` von `sw.js` eintragen, `CHANGELOG.md` (deutsch, für Nutzer verständlich), Version in `README.md`, Git-Tag `vX.Y.Z`. Commit, Tag und Push nur auf Ansage des Nutzers.
5. **Alte Sicherungen müssen einspielbar bleiben.** Neue Felder so lesen, dass sie fehlen dürfen. Bei grundlegenden Änderungen `SCHEMA` in `js/store.js` hochzählen und in `normalize()` umwandeln.
6. Nichts unwiderruflich löschen, ohne zu fragen; Löschen in der App immer mit `confirm()`.

## Architektur

| Datei | Inhalt |
|---|---|
| `index.html` | Einstieg, Tableiste unten, lädt Leaflet und `js/app.js` |
| `css/app.css` | Aussehen; Farben als CSS-Variablen, dunkel per `prefers-color-scheme`; Safe-Area fürs iPhone |
| `js/app.js` | Hash-Router (`#/`, `#/tag/JJJJ-MM-TT`, `#/solar`, `#/radar`, `#/orte`, `#/einstellungen`), alle Ansichten, Laden + Zwischenspeichern, Ortssuche, Sicherung |
| `js/store.js` | Einstellungen und Prognose-Cache in `localStorage` (`sonnenfenster.settings`, `sonnenfenster.cache.<ort>`), Sicherung als JSON |
| `js/api.js` | Alle Abfragen (Open-Meteo Forecast/Ensemble/Geocoding, Bright Sky), Umrechnung der Himmelsrichtung |
| `js/wx.js` | Wettercodes → Text/Symbol, deutsche Zahlen und Datumsangaben, Ensemble-Auswertung (Zuverlässigkeit) |
| `js/solar.js` | PV-Rechnung je Dachseite, Summen, Spanne aus Ensemble, beste Stunden |
| `js/charts.js` | SVG-Diagramme ohne Bibliothek (Linie, Fläche mit Band, Balken), Antippen zeigt Werte |
| `js/brief.js` | Wetterbericht in Worten und Tipps (`brief`), reine Rechnung ohne Seite und Netz; vor 18 Uhr für heute, danach für Nacht und morgen |
| `js/scales.js` | Stufen und Bedeutung: UV (BfS), Luftindex, Pollen (MeteoSchweiz), Taupunkt, Sicht, Windstärke, Mondphase |
| `js/details.js` | Kacheln „Jetzt im Detail“ und die Fenster dahinter |
| `js/models.js` | Wetterdienste im Vergleich, Trefferquote; `kept()` merkt selten geladene Zusatzdaten je Ort |
| `js/sheet.js` | Fenster von unten (`openSheet`, `closeSheet`) |
| `js/radar.js` | Leaflet-Karte, darüber Regen (Radarwerte des DWD) sowie Wolken und Sonne (Wettermodell) in eigenen Farben |
| `js/snapshot.js` | Eingabefenster für die Momentaufnahme (Watt je Dachseite aus der Wechselrichter-App) |
| `js/yield.js` | Tagesvergleich: Prognose je Tag merken, Ertrag eintragen, Abweichung |
| `js/compass.js` | Richtung einer Dachseite mit dem Handykompass messen (iPhone: `webkitCompassHeading`, Erlaubnis per `DeviceOrientationEvent.requestPermission()` direkt im Fingertipp; Android: `deviceorientationabsolute`) |
| `sw.js` | Service Worker: App-Dateien offline (nur unter https registriert, also nicht beim lokalen Test) |
| `tools/server.js` | Testserver ohne Zusatzpakete (auch alte Node-Versionen), Port 8010 |
| `tools/make-icons.py` | Erzeugt die PNGs in `icons/` aus der Vorlage `icons/icon.svg` (Edge ohne Fenster + Pillow) |

### Datenmodell (Einstellungen)

```js
{ schema: 1,
  home: { id: 'home', name, info, lat, lon } | null,
  places: [{ id: 'g<geonames-id>', name, info, lat, lon }],
  current: 'home' | '<place-id>',
  pv: { loss: 14,
        sides: [{ id, name, kwp, tilt, azimuth, corr }],   // azimuth als Kompass: 90 Ost, 180 Süd, 270 West; corr = Korrektur in % (Vorgabe 100)
        snaps: [{ at, t, m: { sideId: W }, f: { sideId: W },   // Momentaufnahmen: gemessen / erwartet ohne Korrektur
                 c: { sideId: [kwp, tilt, azimuth] }, loss }],     // Anlagendaten bei der Aufnahme
        days: [{ d, f, lo, hi, t, m }] },                  // Tagesvergleich: Prognose (kWh), Spanne, Ortszeit der Prognose, gemessen oder null
  backup: { at, key, snooze },   // letzte Sicherung, Prüfsumme des Inhalts, nicht erinnern bis
  view: { order, hidden } }   // Abschnitte der Startseite ('hours','solar','days','details'), seit 0.6.0
```

## Fachliches – wichtig beim Weiterbauen

- **Zeiten:** Abfragen mit `timezone=auto`; Open-Meteo liefert Ortszeit als Text. „Jetzt am Ort“ über `localNow(utc_offset_seconds)`, Vergleiche als Text.
- **Einstrahlung und Niederschlag gelten für die Stunde davor** (Wert um 13:00 = 12–13 Uhr). Deshalb `dayOf()` in `solar.js` (00:00 gehört zum Vortag) und Diagrammpunkte bei Stunde − 0,5.
- **Himmelsrichtung:** Open-Meteo zählt ab Süden (0 = Süd, −90 = Ost, 90 = West); umgerechnet in `toOpenMeteoAzimuth()`.
- **Mehrere Dachseiten:** Open-Meteo nimmt nur eine Neigung/Richtung pro Anfrage → eine Anfrage pro Seite (normal + Ensemble).
- **PV-Formel:** `kWp × GTI/1000 × (1 − Verluste) × Temperaturfaktor × Schwachlichtfaktor × Korrektur` (−0,37 %/°C über 25 °C Modultemperatur, Modultemperatur ≈ Luft + GTI × 0,031; Kältegewinn nur anteilig bis 400 W/m²; Schwachlicht `1 + 0,03 · ln(GTI/1000)`; unter 0,5 % der kWp = 0).
- **Streulicht (seit 0.3.0):** Open-Meteos GTI rechnet Streulicht gleichmäßig über den Himmel (isotrop) – Nordseiten bekommen dann fast so viel wie Südseiten. `anisoGti()` in `solar.js` verteilt es nach Hay-Davies um, nur aus Open-Meteos Werten (GHI, DHI, direkt waagerecht, DNI; Rb = direkter Anteil auf der Fläche / direkt waagerecht). Ensemble-Läufe werden mit dem Verhältnis aus der normalen Prognose umgerechnet.
- **Momentaufnahmen:** Der Nutzer trägt die Watt je Dachseite aus der Wechselrichter-App ein; gespeichert wird dazu die erwartete Leistung ohne Korrektur (`sideKwAt`, zwischen den Stundenmitten gemittelt). `suggestCorrections`: Median des Verhältnisses jeder Seite zu den anderen derselben Aufnahme × Median des Gesamtverhältnisses; Vorschlag ab 3 Aufnahmen, gerundet auf 5 %, 10–150 %. Seit 0.4.0 merkt sich jede Aufnahme die Anlagendaten (`c`, `loss`); `snapForecast` rechnet geänderte kWp/Verluste um und lässt Seiten mit geänderter Neigung (> 3°) oder Richtung (> 5°) weg. Aufnahmen nur mit passender Prognose (`solarKey`).
- **Tagesvergleich:** `noteForecast` merkt bei jedem Laden die Prognose für heute und 3 Tage; ab 8 Uhr des Tages bleibt sie stehen. Erst nach 10 Uhr entstandene Prognosen (`isLate`) zählen nicht in der Gesamtwertung.
- **Regen 2 Stunden:** `rainSoon` in `wx.js`, zuerst aus dem DWD-Radar über Bright Sky `/radar` (`fetchRain`: 5-Minuten-Werte in 0,01 mm, 1-km-Raster, 2 h Vorhersage nur mit `last_date`, nur Deutschland und Umgebung, sonst HTTP 404), ersatzweise aus Open-Meteos `minutely_15`. Alle Werte gelten für die Zeit davor. Reichen sie nicht mehr 80 Minuten weit, entfällt die Zeile.
- **Ortssuche:** Fünf Ziffern = deutsche Postleitzahl (`searchPostcode`): Open-Meteo mit `countryCode=DE` plus OpenStreetMap/Nominatim, weil Open-Meteo viele Postleitzahlen nicht kennt. Nominatim nur mit vollständiger Postleitzahl aufrufen (keine Suche je Tastendruck erlaubt). Namen gehen weltweit an Open-Meteo.
- **Offline-Speicher:** Alle Apps unter derselben GitHub-Pages-Adresse teilen sich `caches`. `sw.js` löscht deshalb nur Stände, die mit `sonnenfenster-` beginnen.
- **Neuzeichnen:** `render()` ohne `true` überschreibt nie Einstellungen oder begonnene Eingaben und behält Scrollstelle und aufgeklappte `<details>` (Schlüssel `data-keep`). Nach eigenen Änderungen `render(true)`.
- **Speichern:** `persist()` liefert `false`, wenn das Gerät nicht speichert, und zeigt dann `#savewarn`.
- **Ensemble:** `ecmwf_ifs025`, 51 Läufe, 15 Tage (letzter Tag teils leer). Zuverlässigkeit: Spanne (10.–90. Perzentil) der Höchsttemperatur und Anteil der Läufe mit ≥ 1 mm Regen (`summarizeEnsemble`).
- **Radar (seit 0.5.0):** Zahlen statt Bilder: Bright Sky `/radar` mit `bbox` (Felder des DWD-Rasters, 1 km) nur für den Kartenausschnitt, alle Zeitpunkte in einer Abfrage (rund 0,5 s, 1 MB). `date`/`last_date` immer angeben, sonst kommt nur 1 Stunde Vorhersage. `radar.js` rechnet das polarstereografische Raster selbst in die Karte um (`toGrid`, `makePlate`) und zeichnet auf Canvas. Der Kartendienst des DWD (`maps.dwd.de`) war zu langsam (1 bis über 40 s je Bild).
- **Radarseite ohne Scrollen:** `.radar-page` ist fest zwischen oberem Rand und Menüleiste verankert, die Karte nimmt den Rest. Karte, Legende und Schieber müssen immer zusammen sichtbar sein. Keine Höhen mit `100vh` (zählt in Safari die Fläche hinter der Adressleiste mit).
- **24 Stunden im Radar (seit 0.7.0):** `arrange()` in `radar.js` hängt an die Radar-Zeitpunkte stündliche Modell-Zeitpunkte (`model: true`) an. Deren Regen kommt aus denselben Punktrastern wie Wolken und Sonne (`drawModel` mit `wet`), deshalb werden die Raster auch bei ausgeblendeten Wolken geladen. Immer als grob kennzeichnen. Schieberwert = `f.pos`, nicht der Index.
- **Wolken und Sonne auf der Radarkarte:** `fetchSky`, Punktraster aus dem Wettermodell (fein um den Ort, mittel für Deutschland, grob für Europa; die gröberen erst beim Herauszoomen, zusammen 520 Punkte; 1 Stunde auf dem Gerät gemerkt als `sonnenfenster.cache.himmel-nah`/`-weit`/`-fern`; ein-/ausgeblendet über `sonnenfenster.radarsky`). Jeder Punkt zählt bei Open-Meteo als Abfrage (600 je Minute, 10.000 am Tag frei) – Raster klein halten.
- **Sonnenstunden:** `sunOf` in `app.js` aus Open-Meteos `sunshine_duration` (Tageswert); Balken in der Tagesliste = Anteil an der Zeit zwischen Sonnenaufgang und -untergang.
- **Nächste 24 Stunden:** `dayCurve` in `charts.js`; Temperatur und Niederschlag in zwei Feldern übereinander, keine zweite y-Achse.
- **Gestern ist dabei (seit 0.6.0):** `fetchForecast` holt `past_days: 1` (Vergleich, Luftdruck). `daily.time[0]` ist also gestern – nie Index 0 für heute nehmen, immer über das Datum suchen.
- **Zusatzdaten:** `refresh` lädt auch Luft/Pollen (`fetchAir`), Station (`fetchStation`, nur Deutschland und Umgebung) und übliche Werte (`fetchNormals`, ERA5 30 Jahre, 250 KB, ein halbes Jahr gemerkt). Jede Quelle darf ausfallen. Bright Sky nimmt höchstens 4 Nachkommastellen bei Koordinaten (sonst HTTP 422 möglich). Cache-Schlüssel: `normal-<ort>`, `modelle-<ort>` (2 h), `treffer-<ort>` (20 h).
- **Erster Start eines Ortes:** Zuerst wird nur die Prognose gespeichert (`partial: true`) und gezeigt, der Rest ersetzt sie. `partial` gilt immer als veraltet.
- **Eigener Standort:** Ort mit `id: 'gps'`, auf 2 Nachkommastellen gerundet, zählt nicht für die Sicherungs-Erinnerung. Von selbst nachgeführt nur mit vorhandener Erlaubnis und ab 2 km.
- **Trefferquote:** `fetchSkill` vergleicht die Vorhersage vom Vortag (Previous-Runs-API) mit der Station, gemeinsamer Versatz aller Modelle herausgerechnet.
- **Oberste Karte:** Farben `.sky-…` in `app.css`, Schrift immer weiß; neue Farben mit Kontrast ≥ 4,5 zu Weiß wählen.
- **Gesten:** Ziehen zum Neuladen und Wischen zwischen Tagen am Ende von `app.js`; nie über Diagrammen, Karte oder am Bildschirmrand.
- **Cache:** Prognose gilt 15 min als frisch; ab 3 h wird „Stand“ hervorgehoben. Ändert sich die Solaranlage oder der Heimatort, wird neu geladen (`solarKey`).

## Testen

- Im Projektordner `node tools/server.js` (läuft auch mit sehr alten Node-Versionen), dann `http://localhost:8010`. Für Claude Code: `.claude/launch.json` (Name `sonnenfenster`).
- Zielgerät iPhone 16 Pro: 402 × 874 Punkte, dreifache Auflösung, unten 34 Punkte Rand (`--safe-b`). Vom Home-Bildschirm ohne Statusleiste rund 402 × 812, in Safari rund 402 × 680. Tippflächen mindestens 44 Punkte. Startbilder `icons/start-*.png` aus `tools/make-icons.py`.
- Handygröße 402 × 874 (aktuelle iPhones) und Hochformat. Hell und dunkel prüfen.
- Nach Code-Änderungen die Seite wirklich neu laden (nur den Hash zu wechseln lädt keine neuen Module).
- Module einzeln testen: im Browser `await import('/js/store.js?' + Date.now())`.

## Veröffentlichen (Ablauf für den Nutzer)

- GitHub-Repo: `sonnenfenster` (**öffentlich**, nötig für kostenloses GitHub Pages). Der lokale Ordner heißt `wetter-app`, das ist egal.
- Live-App: `https://pgfp4bthk8-maker.github.io/sonnenfenster/` (GitHub Pages, Branch `main`, Ordner `/`).
- Anmeldung läuft über den Git Credential Manager; die GitHub CLI (`gh`) ist installiert und angemeldet.

**Erstes Mal** (Repo anlegen und Pages einschalten):

```
cd ~/Projekte/wetter-app
git add .
git commit -m "Sonnenfenster 0.1.0: erste Version"
git tag v0.1.0
gh repo create sonnenfenster --public --source . --push
git push --tags
gh api -X POST repos/pgfp4bthk8-maker/sonnenfenster/pages -f "source[branch]=main" -f "source[path]=/"
```

**Jede weitere Version:**

**Seit 13.12.2026 ist `main` geschützt** (GitHub-Ruleset „main schützen“, ohne Ausnahme): Ein direktes `git push` auf `main` wird abgewiesen. Jede Änderung läuft über einen eigenen Branch und einen Pull Request; der Tag kommt erst nach dem Übernehmen auf den Commit in `main` (beim Übernehmen mit `--rebase` ändert sich die Commit-Kennung). Ein Befehl pro Zeile, `0.x.y` durch die neue Versionsnummer ersetzen.

```
cd ~/Projekte/wetter-app
git switch -c version-0.x.y
git add .
git commit -m "Version 0.x.y: Kurze Beschreibung"
git push -u origin version-0.x.y
gh pr create --fill
gh pr merge --rebase --delete-branch
git switch main
git pull
git tag v0.x.y
git push origin v0.x.y
```

Vor `git add .` prüfen, dass `CLAUDE.local.md` in `.gitignore` steht und keine Sicherungsdatei (`sonnenfenster-sicherung-*.json`) im Ordner liegt (ist ebenfalls ausgeschlossen). GitHub Pages aktualisiert sich nach 1–2 Minuten; das iPhone lädt die neue Version still im Hintergrund, beim nächsten Start ist sie aktiv.

## Nachtschicht (seit 13.12.2026)

Eine geplante Cloud-Sitzung arbeitet nachts reihum an dieser und vier weiteren Apps. Anweisung und Plan: `docs/nachtschicht.md` und `docs/plan-nachtschicht.md` im Repo `soultape-stage`. Sie legt Vorschläge als Issues an (Etiketten `nachtschicht` + `fehler`/`bedienung`/`idee`) und baut nur Issues mit dem Etikett `bauen` – auf einem eigenen Branch `nacht/…` mit Pull Request. Übernehmen und Tag setzen nur nach Freigabe des Nutzers. Abgelehnte Vorschläge werden als „not planned“ geschlossen und nicht wieder vorgeschlagen.

**Bewusst zurückgestellt – nicht vorschlagen:**
- (noch nichts)
