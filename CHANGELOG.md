# Änderungen

## 0.5.0 – 31.12.2026
**Neu**
- **Nächste 24 Stunden als Kurve:** Die Temperatur siehst du jetzt als Linie, mit Wettersymbolen darüber und dem Niederschlag als Balken darunter. Darüber steht, wann es am wärmsten und am kältesten wird. Antippen zeigt die Werte jeder Stunde.
- **Sonnenstunden je Tag:** In der Übersicht der nächsten Tage zeigt ein gelber Balken, wie viele Stunden Sonne zu erwarten sind. Ein voller Balken heißt Sonne von Aufgang bis Untergang. In der Tagesansicht steht dazu, wie viele Stunden möglich wären.
- **Regenradar in neuen Farben:** Die Karte ist grau und ruhig. Regen ist blau, je dunkler desto stärker, Starkregen lila bis rot. Dazu kommen Wolken in Grau und Sonne in Gelb, je kräftiger desto mehr Sonne. Beides lässt sich ausblenden.
- **Radar lädt viel schneller:** Die App holt nur noch den sichtbaren Kartenausschnitt, und alle Zeitpunkte auf einmal. Die Animation läuft jetzt in 5-Minuten-Schritten.

**Behoben**
- **Regen in den nächsten 2 Stunden:** Die Zeile auf der Startseite nutzt jetzt wirklich das Radar des Deutschen Wetterdienstes. Seit 0.4.0 kamen die Werte wegen eines Fehlers immer aus dem Wettermodell.

## 0.4.2 – 31.12.2026
**Behoben**
- **Postleitzahl suchen:** Eine fünfstellige Postleitzahl findet jetzt immer den Ort in Deutschland, nicht mehr Orte in den USA oder in Frankreich. Auch bisher unbekannte Postleitzahlen wie 10115 (Berlin) funktionieren. Orte im Ausland findest du weiterhin über den Namen.

## 0.4.1 – 31.12.2026
**Behoben**
- Ein Update löscht nicht mehr den Offline-Speicher deiner anderen Apps, die im selben Browser laufen. Sie starten danach weiterhin ohne Internet.

## 0.4.0 – 31.12.2026
**Neu**
- **Regen in den nächsten 2 Stunden:** Oben auf der Startseite steht jetzt z. B. „Regen ab ca. 15:30 Uhr, etwa 1 mm“ oder „Die nächsten 2 Stunden voraussichtlich trocken“. In Deutschland kommt die Angabe aus dem Radar des Deutschen Wetterdienstes, sonst aus dem Wettermodell. Ein Tipp darauf öffnet das Radar.
- **Prognose und Ertrag vergleichen:** Auf der Seite *Solar* kannst du abends den Tagesertrag aus deiner Wechselrichter-App eintragen. Die App zeigt für jeden Tag Prognose, Ertrag und Abweichung. Verglichen wird mit der letzten Prognose vor 8 Uhr, denn abends wäre die Vorhersage geschönt.
- **Erinnerung an die Sicherung:** Unter *Mehr* steht, wann du zuletzt gesichert hast. Hast du seitdem etwas geändert und ist die Sicherung über 30 Tage alt, erinnert dich die Seite *Solar* daran.

**Einfacher zu bedienen**
- Kürzere Seiten: Die Listen zeigen zuerst 7 Tage, der Rest kommt auf Tipp. Erklärungen und Dachseiten sind eingeklappt.
- *Solar:* Ein Tipp auf „Heute“ oder „Morgen“ wechselt das Diagramm darunter. Nach Sonnenuntergang steht es von selbst auf morgen.
- *Tagesseite:* Mit den Knöpfen oben blätterst du zum vorigen oder nächsten Tag. Zurück in der Übersicht landest du wieder an derselben Stelle.
- Ein Tipp auf den Reiter der offenen Seite springt nach oben.

**Behoben**
- Beim Zurückkommen aus einer anderen App springt die Seite nicht mehr nach oben, und angefangene Eingaben bleiben stehen.
- Lässt das Gerät kein Speichern zu (Speicher voll oder gesperrt), sagt die App das jetzt deutlich.
- Der Korrekturvorschlag stimmt auch dann, wenn du die Anlage nach einer Momentaufnahme änderst: Neue Leistung oder Verluste werden umgerechnet. Aufnahmen mit anderer Neigung oder Richtung zählen nicht mehr mit. **Hast du die Anlage schon vor diesem Update geändert, lösche die älteren Aufnahmen bitte von Hand** – das kann die App nachträglich nicht erkennen.
- Ein versehentlich geleertes Zahlenfeld setzt den Wert nicht mehr auf 0.
- Ohne Internet am nächsten Tag heißt der gestrige Tag nicht mehr „Heute“.
- Tagesseite: Der Regen kurz vor Mitternacht steht jetzt am richtigen Tag.

## 0.3.1 – 08.12.2026
- **Warnungen eingeklappt:** Gibt es mehrere Warnungen des Wetterdienstes, zeigt die Startseite nur noch eine Zeile, z. B. „⚠️ 5 Warnungen: Glätte, Sturmböen, Frost“, mit der höchsten Warnstufe. Ein Tipp klappt die einzelnen Warnungen auf. Die schwerste Warnung steht oben.

## 0.3.0 – 08.12.2026
- **Genauere Solarprognose, vor allem für Nordseiten:** Bei bedecktem Himmel hat die App eine Nordseite fast so hoch gerechnet wie eine Südseite. Jetzt berücksichtigt sie, dass der Himmel rund um die Sonne heller ist, dass Module und Wechselrichter bei schwachem Licht schlechter arbeiten und dass kalte Module nur bei kräftiger Sonne mehr liefern. Im Winter fällt die Prognose dadurch insgesamt etwas niedriger aus.
- **Abgleich mit deiner Anlage:** Auf der Seite *Solar* gibt es den Knopf „Momentaufnahme machen“. Du trägst ein, was jede Dachseite laut Wechselrichter-App gerade liefert. Nach 3 Aufnahmen schlägt die App für jede Dachseite eine Korrektur vor (z. B. „Nordseite 55 %“), die du mit einem Tipp übernimmst. Wetterfehler rechnen sich dabei weitgehend heraus, weil die Seiten untereinander verglichen werden.
- **Korrektur je Dachseite** auch von Hand einstellbar unter *Mehr*.
- Momentaufnahmen und Korrekturen sind in der Sicherung enthalten. Ältere Sicherungen lassen sich weiter einlesen.

## 0.2.0 – 08.12.2026
- **Richtung der Dachseite mit dem Kompass messen:** Unter *Mehr* hat jede Dachseite den Knopf „Richtung mit Kompass messen“. Mit dem Rücken zum Haus das iPhone flach halten, die Oberkante zeigt dorthin, wohin das Dach abfällt – die App zeigt die Richtung live an und übernimmt sie auf Tipp. Beim ersten Mal fragt das iPhone, ob die App Bewegung und Ausrichtung nutzen darf.
- Gemessene Richtungen werden genau gespeichert (z. B. 187°) und in der Auswahl als „gemessen“ angezeigt.

## 0.1.0 – 08.12.2026
Erste Version von Sonnenfenster.
- **Wetter auf einen Blick:** aktuelles Wetter, die nächsten 24 Stunden und eine Vorschau auf 16 Tage. Ein Tipp auf einen Tag zeigt den Verlauf Stunde für Stunde.
- **Wie sicher ist die Prognose?** Jeder Tag zeigt mit ein bis drei Punkten, wie einig sich die Wettermodelle sind, dazu die Spanne der Temperatur.
- **Solarprognose:** erwarteter Ertrag deiner Anlage in kWh für heute, morgen und die nächsten Tage, mit Spanne und Tageskurve. Mehrere Dachseiten mit eigener Größe, Neigung und Richtung. Die App zeigt auch die besten Stunden, um große Verbraucher laufen zu lassen.
- **Orte:** Heimatort fest eingestellt, weitere Orte über die Ortssuche.
- **Unwetterwarnungen** des Deutschen Wetterdienstes.
- **Regenradar** mit Karte: die letzte Stunde und die Vorhersage für die nächsten etwa zwei Stunden, zum Abspielen.
- **Ohne Internet** zeigt die App die zuletzt geladene Prognose mit Zeitstempel.
- **Sicherung:** Orte und Anlagendaten als Datei sichern und wieder einlesen.
- Hell oder dunkel, je nach Einstellung des iPhones.
