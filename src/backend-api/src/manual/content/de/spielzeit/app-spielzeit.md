# App-Spielzeit

Erweiterungen mit einer eigenen Seite am Display, etwa Fußball oder Wetter, können eine eigene Zeit am Tag bekommen. Diese App-Spielzeit ist getrennt von der Hörzeit ([Tageslimits](tageslimits.md)), der Bildzeit und den [Kacheln mit Tageslimit](kachel-limit.md): Eine App zu nutzen kostet keine Hörzeit, und Hören kostet keine App-Spielzeit.

Die App-Spielzeit gilt für die ganze Box. Bei [mehreren Benutzern](../bedienung/mehrere-benutzer.md) teilen sich alle dasselbe Konto, ein Wechsel des Benutzers füllt es nicht wieder auf.

## Einstellen

In der App unter **Spielzeit** auf der Karte **App-Spielzeit**:

1. **Eigenes App-Tageslimit** einschalten.
2. Die Apps ankreuzen, die zählen sollen. Die Liste zeigt die installierten Erweiterungen mit einer Seite am Display. Kreuze nur an, was begrenzt werden soll, keine Uhr, kein NFC und keine Musiksteuerung.
3. Für jeden Wochentag die Minuten eintragen (0 bis 1440). **0** heißt: an diesem Tag unbegrenzt.
4. **Speichern**.

Im Standard ist die App-Spielzeit aus. Apps, die nicht angekreuzt sind, laufen wie bisher ohne Grenze.

Oben auf der Karte steht, wie viel heute verbraucht ist, was noch bleibt und wie viel Bonuszeit heute dazukam.

## Mehr Zeit oder neu anfangen

- **+15 min** und **+30 min** geben nur heute Bonuszeit dazu. Mehrmals tippen addiert.
- **Zurücksetzen** löscht die verbrauchte Zeit und die Bonuszeit von heute. Die Minuten der Wochentage bleiben.

Um Mitternacht beginnt ein neuer Tag mit der Zeit dieses Wochentags. Die Bonuszeit von gestern verfällt.

**Sperren aufheben** bei den [Sofort-Aktionen](schlaftimer.md) gibt die angekreuzten Apps während einer Ruhezeit frei, aber nicht über die App-Spielzeit hinaus. Dafür ist die Bonuszeit da.

## Was das Kind sieht

- Die Zeit läuft nur, solange eine angekreuzte App auf dem Display offen ist. Die Box misst sie selbst.
- Ist die Zeit für heute aufgebraucht, schließt die App, und das Display zeigt „Die App-Spielzeit ist für heute aufgebraucht.“ Mit dem Pfeil oben links geht es zurück.
- Während einer [Ruhezeit](ruhezeiten.md) oder nach **Ruhe sofort** ([Sofort-Aktionen](schlaftimer.md)) öffnen die angekreuzten Apps nicht. Läuft eine gerade, schließt sie. Das Display zeigt dann „Diese App ist gerade nicht verfügbar.“
- Geht das Display aus (nach seiner eingestellten Zeit), endet die Zählung. Wird es wieder hell, steht dort „Diese App ist gerade nicht verfügbar.“ Mit dem Pfeil oben links zurück und die App neu öffnen.
- Angekreuzte Apps öffnen nur am Display der Box selbst, nicht über einen Fernzugriff auf das Display.

## Gut zu wissen

- Die Box speichert den Stand, während eine App läuft, etwa alle 30 Sekunden auf der SD-Karte, dazu beim Schließen. Ohne laufende App schreibt sie nichts. Fällt der Strom aus, fehlen höchstens die letzten 30 Sekunden.
- Nach einem Neustart zählt die Box mit dem gespeicherten Stand weiter.
- Mit [Home Assistant](../netzwerk/home-assistant.md) siehst du die App-Spielzeit von heute und gibst Bonuszeit oder setzt zurück, wenn Home Assistant das Recht dazu hat.
- Das ist keine Sperre für beliebige Programme: Gezählt werden Erweiterungen, die ihre Seite über das Display der Box öffnen.
