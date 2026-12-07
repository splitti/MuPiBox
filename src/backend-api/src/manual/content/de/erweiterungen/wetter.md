# Wetter

Die Erweiterung **Wetter** zeigt das Wetter eines Ortes als **Messuhren** auf dem Display: Temperatur, Luftfeuchte, Windstärke, Windrichtung, Luftdruck und Regenmenge. Sie richtet auf der Box nichts ein; die Werte holt die Box aus dem Internet.

## Einrichten

1. Installiere die Erweiterung unter **Einstellungen › System › Erweiterungen** ([Installieren und verwalten](installieren.md)).
2. Öffne unter **Einstellungen** die Seite **Wetter** und suche unter **Ort** nach dem Namen deines Ortes. Tippe einen Treffer an.

Ist ein Ort gewählt, zeigt das Display oben den Reiter **Wetter**. Ein Tipp darauf öffnet die Messuhren: immer zwei nebeneinander, mit Wischen kommst du zu den nächsten. Der Zurück-Knopf in der Titelleiste schließt sie wieder.

## Einstellungen

Die Einstellungen stehen auf einer eigenen Seite **Wetter** unter **Einstellungen**, in vier Karten: **Wetterserver und Ort**, **Aktualisierung** (nur zur Anzeige), **Einheiten** und **Aussehen der Uhren**.

| Einstellung | Wirkung |
| --- | --- |
| **Wetterserver** | **Open-Meteo** und der **DWD** liefern Messwerte der letzten 24 Stunden und Böen; der DWD (über Bright Sky) gilt für Orte in Deutschland und nimmt die nächste Wetterstation. Bei **MET Norway (yr.no)** und **SMHI** (Schweden, gilt für Orte in Nordeuropa) sind es Werte des Wettermodells; der Regen ist dort die Vorhersage für die nächsten 24 Stunden |
| **Ort** | nach dem Namen suchen und einen Treffer antippen |
| **Aktualisierung** | keine Einstellung, nur die Anzeige: wann die Box zuletzt neue Werte bekommen hat und wann der Wetterserver die nächsten liefert |
| **Temperatur** | °C oder °F |
| **Regen** | mm oder Zoll |
| **Luftdruck** | hPa, inHg, mb oder kPa |
| **Windstärke** | km/h, m/s, mph oder Knoten |
| **Reihenfolge der Uhren** | fasse eine Uhr am Griff an und schiebe sie an eine andere Stelle |
| **Rahmen**, **Hintergrund**, **Zeigerform**, **Zeigerfarbe**, **Knopf** und **Knopffarbe** | das [Aussehen der Uhren](#aussehen-der-uhren) |

## Die Regenuhr

Die Regenuhr zeigt zwei Werte in zwei Anzeigen, wie die Windrichtung: **last 24h** (was in den letzten 24 Stunden gefallen ist) und **next 24h** (was für die nächsten 24 Stunden vorhergesagt ist). Der Zeiger zeigt die letzten 24 Stunden, die Skala reicht für den größeren der beiden Werte. Bei **MET Norway** und **SMHI** gibt es nur die Vorhersage; die letzten 24 Stunden holt die Box dann von **Open-Meteo**. Ist das nicht erreichbar, steht dort ein Strich und der Zeiger zeigt die nächsten 24 Stunden.

## Die Vorhersage (nur SMHI)

Ist **SMHI** der Wetterserver, öffnet ein Tipp auf eine Uhr die **Vorhersage der nächsten zehn Tage**: eine Seite mit den Reitern **Tabelle**, **Temperatur**, **Niederschlag**, **Wind** und **Radar**. Welcher Reiter zuerst erscheint, hängt von der Uhr ab: die Temperaturuhr öffnet das Temperaturdiagramm, die Regenuhr das Niederschlagsdiagramm, die beiden Windanzeigen das Winddiagramm, Luftfeuchte und Luftdruck die Tabelle. Mit dem **✕** oben rechts geht es zurück zu den Uhren.

- **Tabelle:** wie bei SMHI eine Zeile für jeden Tag, in der Mitte der Seite: Wettersymbol, niedrigste und höchste Temperatur, Wind (mit Böen in Klammern, einer Himmelsrichtung und einem Pfeil, wohin er weht), Niederschlag (Spanne in Millimetern mit der Regenwahrscheinlichkeit) und die Zeiten von Sonnenauf- und -untergang. Ein Tipp auf einen Tag zeigt seine Stunden (Symbol, Temperatur, Niederschlag, Wind, Luftfeuchte, Luftdruck), **Alle öffnen** zeigt alle Tage. Die Spanne des Niederschlags ist eine Schätzung aus den Werten des Modells, sie kann von der Zahl auf der SMHI-Seite abweichen.
- **Diagramme:** die Zeit läuft nach rechts, ein Wisch zur Seite zeigt die späteren Tage. Die Temperatur ist eine Linie mit dem höchsten und tiefsten Wert jedes Tages, der Niederschlag sind Säulen, der Wind eine Linie für die Stärke und eine gestrichelte für die Böen, mit Pfeilen oben für die Richtung.
- **Radar:** eine Karte von OpenStreetMap mit dem Regenradar von SMHI darüber und einem roten Punkt für deinen Ort. Die Karte reicht bis zum oberen Rand, die Reiter schweben darüber. Der Film zeigt die letzten drei Stunden (ein Bild alle 5 Minuten) und danach, mit „Prognose“ im Titel und einer blauen Linie als „jetzt“, den erwarteten Regen der nächsten anderthalb Tage (ein Bild je Stunde). Das ist keine Radar-Vorhersage von SMHI, sondern der Regen der SMHI-Punktvorhersage auf einem Gitter von 15 × 21 Orten über ganz Skandinavien (54–69° N, 5–26° O, je etwa 85 km Abstand, für jeden Ort gleich), grob und weich gezeichnet; die Karte lässt sich nach Norden und Süden schieben; die Box holt ihn einmal pro Stunde, beim ersten Mal dauert das einige Sekunden bis eine Minute. Die Karte folgt der Wetterkarte von SMHI: Der Regen reicht von Blau (0,2 mm pro Stunde) über Grün und Gelb bis Rot und Dunkelrot (ab 10 mm); in der Prognose liegen die Wolken (hoch, mittelhoch, tief) in Grautönen darunter, Striche über dem Regen stehen für Regen, Schneeflocken für Schnee und beides für Schneeregen. Die Radarfarben von SMHI sind den Stufen dieser Legende zugeordnet. Die Taste **i** öffnet die Legende. Unten liegt, wie bei SMHI, ein Schieberegler mit Tag und Uhrzeit des Bildes: mit dem Finger ziehen zeigt die anderen Bilder (und hält den Film an), die Taste rechts startet und stoppt ihn. Mit **+** und **−** wird die Karte vergrößert und verkleinert, ein Wisch verschiebt sie, ◎ führt zum Ort zurück. Die Box holt Karte und Radarbilder aus dem Internet und merkt sich die Kacheln eine Woche; ohne Internet bleibt die Karte leer.
- Die ersten Tage gibt es stündlich, danach in Schritten von 3, 6 und 12 Stunden (der Niederschlag ist die Menge je Schritt).
- Die Einheiten sind die gewählten (°C oder °F, mm oder inch, km/h, m/s, mph oder Knoten, hPa …), die Tage stehen in der Sprache der Box.

Bei den anderen Wetterservern öffnet ein Tipp auf eine Uhr nichts. Für einen Ort außerhalb des Gebiets von SMHI steht auf der Seite, dass es dort keine Vorhersage gibt.

## Sprache

Alle Texte der Wetteranzeige am Display (Namen der Uhren, Himmelsrichtungen, „letzte 24 h“ und „nächste 24 h“, die Zeile unten) stehen in der Sprache der Box, also der Sprache, die du für die Box eingestellt hast. Ändert sich die Sprache, gilt sie beim nächsten Öffnen der Wetteranzeige.

## Wann es neue Werte gibt

Die Wetterserver liefern nur in festen Abständen neue Werte, deshalb lässt sich die Aktualisierung nicht einstellen. Die Box fragt erst wieder, wenn der Server eine neue Antwort in Aussicht stellt:

| Wetterserver | Neue Werte | Zeit auf der Anzeige |
| --- | --- | --- |
| **MET Norway (yr.no)** | etwa alle 30 Minuten. Die Werte sind stündliche Modellwerte; die Box rechnet sie auf die aktuelle Minute um, sodass sich die Zeiger auch zwischen den vollen Stunden bewegen | die Zeit des Ortes, nicht die der Box |
| **DWD (Deutschland)** | alle 10 Minuten. Gemessene Werte der nächsten Wetterstation des Deutschen Wetterdienstes, über [Bright Sky](https://brightsky.dev); sie kommen mit einigen Minuten Verspätung. Welche Station es ist und wie weit sie entfernt liegt, steht auf der Einstellungsseite und unten auf der Wetteranzeige | die Zeit des Ortes (Deutschland) |
| **SMHI** | etwa jede Stunde. Auch stündliche Modellwerte, auf die aktuelle Minute umgerechnet | die Zeit des Ortes, nicht die der Box |
| **Open-Meteo** | alle 15 Minuten, nach der vollen Viertelstunde | die Zeit des Ortes |

Unten auf der Wetteranzeige stehen **Letzte Aktualisierung** und **Nächste**, auf der Einstellungsseite in der Karte **Aktualisierung**. Die geöffnete Anzeige fragt die Box jede Minute; die Uhren werden nur neu gezeichnet, wenn sich ein Wert geändert hat.

Beide Wetterserver sind kostenlos und brauchen keine Anmeldung. Die Box fragt sie mit den Koordinaten des gewählten Ortes.

## Aussehen der Uhren

Die Uhren zeichnet die Bibliothek **SteelSeries**, und die Namen der Rahmen und Hintergründe sind die ihrer Entwickler. Ohne Auswahl sehen die Uhren aus wie bisher: Rahmen **Metal**, Hintergrund **Beige**, Zeigerform **1**, Zeigerfarbe **Rot**, Knopf **Metall** in **Silber**. Gewählt wird in der Karte **Aussehen der Uhren**. Du kannst mehrere Einstellungen nacheinander ändern, ohne dass sich das Display jedes Mal neu aufbaut: Erst mit **Änderungen übernehmen** lädt es neu und öffnet wieder die Wetteranzeige. Die Änderung gilt, sobald du die Wetteranzeige das nächste Mal öffnest.

**Rahmen:** Black Metal, Metal, Shiny Metal, Brass, Steel, Chrome, Gold, Anthracite, Tilted Gray, Tilted Black und Glossy Metal.

![Die 11 Rahmen](weather-frames.png)

**Hintergrund:** Dark Gray, Satin Gray, Light Gray, White, Black, Beige, Brown, Red, Green, Blue, Anthracite, Mud, Punched Sheet, Carbon, Stainless, Brushed Metal, Brushed Stainless und Turned.

![Die 18 Hintergründe](weather-backgrounds.png)

**Zeigerform:** 16 Formen, von **1** bis **16**. Sie gilt für die runden Uhren; die Windrichtung behält ihre zwei Zeiger, einen roten für den aktuellen Wert und einen blauen für den Mittelwert.

![Die 16 Zeigerformen](weather-pointers.png)

**Zeigerfarbe:** Rot, Grün, Blau, Orange, Gelb, Cyan, Magenta, Weiß, Grau, Schwarz, Raith, Jug Green und Green LCD.

![Die 13 Zeigerfarben](weather-colours.png)

**Knopf** und **Knopffarbe:** der Knopf in der Mitte der Uhr, **Standard** oder **Metall**, in **Schwarz**, **Messing** oder **Silber**.

![Die Knöpfe](weather-knobs.png)

## Wenn kein Wetter erscheint

- Ist ein **Ort** gewählt? Ohne Ort gibt es den Reiter **Wetter** nicht.
- Die Ortssuche und die Werte brauchen Internet.
- Ist die Erweiterung unter **Einstellungen › System › Erweiterungen** eingeschaltet?
