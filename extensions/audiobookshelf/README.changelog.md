# Änderungen der Erweiterung Audiobookshelf

[English](README.changelog.en.md) · [Anleitung](README.md)

Die Nummern in Klammern (FA = funktionale, NFA = nicht-funktionale Anforderung) verweisen auf die Anforderungen des Projekts. So lässt sich jeder Punkt bis zu seiner Anforderung, seinen Tests und dem Handtest zurückverfolgen.

## Funktionsumfang

Das kann die Erweiterung mit 1.5.0. Punkte mit **neu in 1.5.0** oder **geändert in 1.5.0** kommen erst mit 1.5.0 dazu. Ohne sie ist die Liste der Funktionsumfang von 1.4.0.

### Verbindung und Anmeldung (App der Eltern)

- **Eigene Erweiterung mit eigener Seite** in der App, unter Einstellungen › Erweiterungen › Audiobookshelf (FA-001, FA-013, FA-019).
- **Alles auf einer Seite, ohne Pop-up.** Jedes Feld zeigt ein Beispiel (FA-032).
- **Adresse des Servers** mit eigenem Knopf „Speichern“. Die Box prüft sie sofort und zeigt das Ergebnis: verbunden mit Version, nicht erreichbar oder Zertifikat ungültig (FA-033). `http://` ist erlaubt, selbst signierte Zertifikate nur mit Schalter (FA-031).
- **Heimnetz (WLAN-Name), optional:** Mit Heimnetz verbindet sich die Box nur dort, ohne Heimnetz überall, wo sie online ist (FA-002, FA-003). Außerhalb des Heimnetzes gibt es keinen Fehler, nur einen Hinweis im Log (FA-018).
- **Drei Anmeldewege zur Wahl:** Benutzername und Passwort, API-Key oder OIDC (FA-004, FA-021). Ein Konto pro Box, auch wenn jedes Familienmitglied eines hat (FA-020). Das Passwort wird nie gespeichert.
- **Anmeldung mit Benutzername in zwei Schritten:** erst der Name, dann das Passwort, mit „Anderer Benutzername“ zurück. **Neu in 1.5.0** (FA-032). Vorher standen beide Felder in einem Formular nebeneinander und versetzt.
- **OIDC:** Die Anmeldeadresse steht auf der Seite und wird kopiert (FA-034). Weg 1: Der Browser kehrt selbst zur Box zurück. Weg 2: Die Adresse aus dem Browser wird eingefügt. **Geändert in 1.5.0:** Das Einfügen ist ein eigener Schritt, und OIDC ist als „experimentell“ gekennzeichnet, weil es noch an keinem echten Server getestet ist.
- **Konto ohne Recht „Herunterladen“ geht:** Die Anmeldung klappt, die App warnt „Das Recht zum Herunterladen fehlt“. **Neu in 1.5.0** (FA-042).
- **„Neu anmelden“**, wenn die Anmeldung abgelaufen oder widerrufen ist (FA-027).
- **Status auf der Seite:** Verbindung, Anmeldung, Zahl der Hörbücher, Bibliotheken, Downloads und wartende Hörstände (FA-030).
- **„Alle Daten löschen“:** meldet ab und leert Anmeldung, Cover, Hörstände und Einstellungen. Heruntergeladene Hörbücher bleiben. Vor dem Entfernen oder Weitergeben der Box gedacht (NFA-008).

### Bibliothek am Display

- **Ein Reiter je Hörbuch-Bibliothek** des Servers, in der Reihenfolge des Servers (FA-007, FA-025). Titel, Cover und Fortschritt kommen vom Server (FA-005, FA-006).
- **Sieht aus wie die Box:** Die Kopfzeile der Box mit allen Reitern und dem Player-Status bleibt stehen (FA-037). Die Cover laufen im Karussell der Box, in jeder Ansicht, die in der App eingestellt ist: Cover Flow, Bühne oder mehrere nebeneinander (FA-036).
- **Serien als Ordner**, darin die Bücher in der Reihenfolge der Serie (FA-014).
- **Begonnene Bücher** haben einen Fortschrittsbalken, **fertig gehörte** einen Haken (FA-006).
- **Alle Titel ohne Beschränkung** (FA-008), außer mit Schlagwort-Filter (FA-015).
- **Schlagwörter als Ankreuzliste:** Die App zeigt die Schlagwörter, die es am Server gibt. Angekreuzt zeigt das Display nur Bücher mit mindestens einem davon. Niemand muss ein Schlagwort mehr abtippen. Ein bisheriges Schlagwort aus 1.4.0 ist schon angekreuzt. **Neu in 1.5.0** (FA-041, ersetzt das Textfeld aus FA-015). Der Hinweis „Schlagwörter, nicht Kategorien“ steht direkt daneben (NFA-006).
- **Bücher auf der Box haben Vorrang** und werden immer gezeigt und lokal gespielt (FA-017).
- **Server weg:** Die Reiter verschwinden und kommen von selbst wieder. Im WLAN prüft die Box dann zehn Minuten lang alle 15 Sekunden, danach einmal pro Minute (FA-022). Heruntergeladene Bücher bleiben im Hörbuch-Bereich.

### Hören

- **Streamen:** Ein Tipp auf ein Buch spielt es über den Player der Box, Kapitel sind die Titel (FA-009).
- **Hörstand am Server:** Die Box meldet ihn alle 30 Sekunden, beim Pausieren, Stoppen und am Ende. Ohne Verbindung merkt sie ihn und reicht ihn nach (FA-016). Wer zuletzt gehört hat, gewinnt (FA-024).
- **Gemerkte Hörstände überstehen eine neue Anmeldung** mit demselben Konto am selben Server. Bei einem anderen Konto oder Server verwirft die Box sie (FA-035).
- **Spielzeit und Ruhezeiten** der Box gelten wie bei jedem Album (FA-023).
- **Home Assistant, MQTT und andere Steuerungen** wirken wie bei jedem Titel der Box: Wiedergabe, Pause, Stopp, Weiter, Zurück, Springen, Lautstärke, Anzeige von Buch, Kapitel und Position (FA-038, NFA-007).
- **Heruntergeladene Bücher, anders gestartet** (z. B. aus Home Assistant), springen an die zuletzt gehörte Stelle. Der Stand am Server wird nicht vom Anfang des Buchs überschrieben (FA-039).

### Herunterladen und Löschen

- **Herunterladen am Display** mit dem Pfeil oben rechts am Cover und in der App mit einem Haken in der Liste (FA-010). Ein Ring zeigt den Fortschritt.
- **Kein Pfeil ohne Recht:** Fehlt dem Konto das Recht „Herunterladen“, zeigt das Display keine Pfeile. **Neu in 1.5.0** (FA-043).
- **Ablage nach Serie:** `audiobook/<Serie>/<Nummer> - <Titel>`, ohne Serie `<Titel>/<Titel>`, samt Cover (FA-011). Ältere Downloads bleiben, wo sie sind.
- **Sicher:** freien Speicher vorher prüfen, Fortschritt zeigen, nichts Halbes nach einem Abbruch (FA-029). Nur Formate, die die Box spielt, also kein m4b. Ein Buch, das schon auf der Box liegt, lädt sie nicht noch einmal (FA-026).
- **Automatisch herunterladen nach Schlagwort:** Bücher mit den hier angekreuzten Schlagwörtern lädt die Box von selbst, auch solche, die das Schlagwort am Server erst später bekommen. Ein in der App gelöschtes Buch lädt sie nicht wieder. Ein Download von Hand geht vor. **Neu in 1.5.0** (FA-044).
- **Die Box bleibt beim Herunterladen an:** Die automatische Abschaltung nach Leerlauf wartet, bis kein Download mehr lädt oder wartet. **Neu in 1.5.0** (FA-040). Übergangsweise über das Signal der Fotos, ab 1.6.0 über eine eigene Funktion der Box (NFA-009).
- **Löschen nur in der App**, nicht am Display, und nur die Kopie auf der Box, nie das Buch am Server (FA-012).

### Anleitung

- Anleitung auf Deutsch und Englisch, getrennt nach App der Eltern und Display der Box (NFA-001), mit den Grenzen der Nutzung (NFA-003), allen Fehlerfällen und was man tun kann (FA-030, NFA-004) und der Empfehlung für ein eigenes Konto der Box (NFA-005).

## Versionen

### 1.5.0 (in Vorbereitung)

- **Neu: Automatisch herunterladen nach Schlagwort** (FA-044).
- **Neu: Die Box bleibt beim Herunterladen an**, die Abschaltung nach Leerlauf wartet (FA-040).
- **Neu: Schlagwörter als Ankreuzliste**, mehrere möglich, aus den Schlagwörtern des Servers. Das bisherige Schlagwort wird übernommen (FA-041).
- **Neu: Anmeldung ohne Recht „Herunterladen“** mit einer Warnung in der App (FA-042), am Display dann keine Download-Pfeile (FA-043).
- **Geändert: Anmeldung in Schritten mit je einem Feld**, bei Benutzername und bei OIDC. Die Felder standen vorher versetzt nebeneinander.
- **Geändert: OIDC ist als „experimentell“ gekennzeichnet**, weil es noch an keinem echten Server getestet ist.
- Anmeldung und bisheriges Schlagwort bleiben beim Update von 1.4.0 erhalten.

### 1.4.0

- **Neu: Ablage nach Serie** statt nach Autor, mit zweistelliger Nummer der Serie (FA-011).
- **Neu: „Alle Daten löschen“** (NFA-008).
- **Geändert: Die Reiter kommen schneller wieder**, wenn der Server kurz weg war (FA-022).

### 1.3.0

- **Neu: Kopfzeile der Box bleibt** im Audiobookshelf-Reiter stehen, mit allen Reitern und dem Player-Status (FA-037).
- **Neu: Karussell der Box** in jeder eingestellten Ansicht statt eines eigenen Rasters (FA-036).
- **Geändert: Download-Pfeil** oben rechts am Cover. Ein Tipp darauf lädt nur, ein Tipp auf das Cover spielt ab (FA-010).
- Nach dem Hören geht es zurück zum selben Buch.

### 1.2.0

- **Neu: Home Assistant und andere Steuerungen** über den Player der Box (FA-038, NFA-007).
- **Neu: Start an der zuletzt gehörten Stelle**, wenn ein heruntergeladenes Buch anders gestartet wird (FA-039).

### 1.1.0

- **Neu: Einrichtung auf einer Seite** ohne Pop-up, mit Beispielen an jedem Feld (FA-032).
- **Neu: Speichern neben der Adresse** und das Ergebnis der Prüfung direkt darunter (FA-033).
- **Neu: OIDC-Anmeldeadresse** auf der Seite zum Kopieren (FA-034).
- **Neu: Gemerkte Hörstände überstehen eine neue Anmeldung** mit demselben Konto (FA-035).
- Hinweis „Schlagwörter, nicht Kategorien“ am Filter (NFA-006).

### 1.0.0

Erste Version: Verbindung und Anmeldung auf drei Wegen, Heimnetz, ein Reiter je Bibliothek mit Serien, Fortschritt und Schlagwort-Filter, Streamen mit Hörstand am Server, Herunterladen und Löschen, Fehlermeldungen und die Anleitung auf Deutsch und Englisch (FA-001 bis FA-031, NFA-001 bis NFA-005).
