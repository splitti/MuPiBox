# Änderungen der Erweiterung Audiobookshelf

[English](README.changelog.en.md) · [Anleitung](README.md)

## Funktionsumfang

Das kann die Erweiterung mit 1.5.0. Punkte mit **neu in 1.5.0** oder **geändert in 1.5.0** kommen erst mit 1.5.0 dazu. Ohne sie ist die Liste der Funktionsumfang von 1.4.0.

### Verbindung und Anmeldung (App der Eltern)

- **Eigene Erweiterung mit eigener Seite** in der App, unter Einstellungen › Erweiterungen › Audiobookshelf.
- **Alles auf einer Seite, ohne Pop-up.** Jedes Feld zeigt ein Beispiel.
- **Adresse des Servers** mit eigenem Knopf „Speichern“. Die Box prüft sie sofort und zeigt das Ergebnis: verbunden mit Version, nicht erreichbar oder Zertifikat ungültig. `http://` ist erlaubt, selbst signierte Zertifikate nur mit Schalter.
- **Heimnetz (WLAN-Name), optional:** Mit Heimnetz verbindet sich die Box nur dort, ohne Heimnetz überall, wo sie online ist. Außerhalb des Heimnetzes gibt es keinen Fehler, nur einen Hinweis im Log.
- **Drei Anmeldewege zur Wahl:** Benutzername und Passwort, API-Key oder OIDC. Ein Konto pro Box, auch wenn jedes Familienmitglied eines hat. Das Passwort wird nie gespeichert.
- **Anmeldung mit Benutzername in zwei Schritten:** erst der Name, dann das Passwort, mit „Anderer Benutzername“ zurück. **Neu in 1.5.0**. Vorher standen beide Felder in einem Formular nebeneinander und versetzt.
- **OIDC:** Die Anmeldeadresse steht auf der Seite und wird kopiert. Weg 1: Der Browser kehrt selbst zur Box zurück. Weg 2: Die Adresse aus dem Browser wird eingefügt. **Geändert in 1.5.0:** Das Einfügen ist ein eigener Schritt, und OIDC ist als „experimentell“ gekennzeichnet, weil es noch an keinem echten Server getestet ist.
- **Konto ohne Recht „Herunterladen“ geht:** Die Anmeldung klappt, die App warnt „Das Recht zum Herunterladen fehlt“. **Neu in 1.5.0**.
- **„Neu anmelden“**, wenn die Anmeldung abgelaufen oder widerrufen ist.
- **Status auf der Seite:** Verbindung, Anmeldung, Zahl der Hörbücher, Bibliotheken, Downloads und wartende Hörstände.
- **„Alle Daten löschen“:** meldet ab und leert Anmeldung, Cover, Hörstände und Einstellungen. Heruntergeladene Hörbücher bleiben. Vor dem Entfernen oder Weitergeben der Box gedacht.

### Bibliothek am Display

- **Ein Reiter je Hörbuch-Bibliothek** des Servers, in der Reihenfolge des Servers. Titel, Cover und Fortschritt kommen vom Server.
- **Sieht aus wie die Box:** Die Kopfzeile der Box mit allen Reitern und dem Player-Status bleibt stehen. Die Cover laufen im Karussell der Box, in jeder Ansicht, die in der App eingestellt ist: Cover Flow, Bühne oder mehrere nebeneinander.
- **Serien als Ordner**, darin die Bücher in der Reihenfolge der Serie.
- **Begonnene Bücher** haben einen Fortschrittsbalken, **fertig gehörte** einen Haken.
- **Alle Titel ohne Beschränkung**, außer mit Schlagwort-Filter.
- **Schlagwörter als Ankreuzliste:** Die App zeigt die Schlagwörter, die es am Server gibt. Angekreuzt zeigt das Display nur Bücher mit mindestens einem davon. Niemand muss ein Schlagwort mehr abtippen. Ein bisheriges Schlagwort aus 1.4.0 ist schon angekreuzt. **Neu in 1.5.0** (ersetzt das bisherige Textfeld). Der Hinweis „Schlagwörter, nicht Kategorien“ steht direkt daneben.
- **Bücher auf der Box haben Vorrang** und werden immer gezeigt und lokal gespielt.
- **Server weg:** Die Reiter verschwinden und kommen von selbst wieder. Im WLAN prüft die Box dann zehn Minuten lang alle 15 Sekunden, danach einmal pro Minute. Heruntergeladene Bücher bleiben im Hörbuch-Bereich.

### Hören

- **Streamen:** Ein Tipp auf ein Buch spielt es über den Player der Box, Kapitel sind die Titel.
- **Hörstand am Server:** Die Box meldet ihn alle 30 Sekunden, beim Pausieren, Stoppen und am Ende. Ohne Verbindung merkt sie ihn und reicht ihn nach. Wer zuletzt gehört hat, gewinnt.
- **Gemerkte Hörstände überstehen eine neue Anmeldung** mit demselben Konto am selben Server. Bei einem anderen Konto oder Server verwirft die Box sie.
- **Spielzeit und Ruhezeiten** der Box gelten wie bei jedem Album.
- **Home Assistant, MQTT und andere Steuerungen** wirken wie bei jedem Titel der Box: Wiedergabe, Pause, Stopp, Weiter, Zurück, Springen, Lautstärke, Anzeige von Buch, Kapitel und Position.
- **Heruntergeladene Bücher, anders gestartet** (z. B. aus Home Assistant), springen an die zuletzt gehörte Stelle. Der Stand am Server wird nicht vom Anfang des Buchs überschrieben.

### Herunterladen und Löschen

- **Herunterladen am Display** mit dem Pfeil oben rechts am Cover und in der App mit einem Haken in der Liste. Ein Ring zeigt den Fortschritt.
- **Kein Pfeil ohne Recht:** Fehlt dem Konto das Recht „Herunterladen“, zeigt das Display keine Pfeile. **Neu in 1.5.0**.
- **Ablage nach Serie:** `audiobook/<Serie>/<Nummer> - <Titel>`, ohne Serie `<Titel>/<Titel>`, samt Cover. Ältere Downloads bleiben, wo sie sind.
- **Sicher:** freien Speicher vorher prüfen, Fortschritt zeigen, nichts Halbes nach einem Abbruch. Nur Formate, die die Box spielt, also kein m4b. Ein Buch, das schon auf der Box liegt, lädt sie nicht noch einmal.
- **Automatisch herunterladen nach Schlagwort:** Bücher mit den hier angekreuzten Schlagwörtern lädt die Box von selbst, auch solche, die das Schlagwort am Server erst später bekommen. Ein in der App gelöschtes Buch lädt sie nicht wieder. Ein Download von Hand geht vor. **Neu in 1.5.0**.
- **Die Box bleibt beim Herunterladen an:** Die automatische Abschaltung nach Leerlauf wartet, bis kein Download mehr lädt oder wartet. **Neu in 1.5.0**. Übergangsweise über das Signal der Fotos, ab 1.6.0 über eine eigene Funktion der Box.
- **Löschen nur in der App**, nicht am Display, und nur die Kopie auf der Box, nie das Buch am Server.

### Anleitung

- Anleitung auf Deutsch und Englisch, getrennt nach App der Eltern und Display der Box, mit den Grenzen der Nutzung, allen Fehlerfällen und was man tun kann und der Empfehlung für ein eigenes Konto der Box.

## Versionen

### 1.5.0 (in Vorbereitung)

- **Neu: Automatisch herunterladen nach Schlagwort**.
- **Neu: Die Box bleibt beim Herunterladen an**, die Abschaltung nach Leerlauf wartet.
- **Neu: Schlagwörter als Ankreuzliste**, mehrere möglich, aus den Schlagwörtern des Servers. Das bisherige Schlagwort wird übernommen.
- **Neu: Anmeldung ohne Recht „Herunterladen“** mit einer Warnung in der App, am Display dann keine Download-Pfeile.
- **Geändert: Anmeldung in Schritten mit je einem Feld**, bei Benutzername und bei OIDC. Die Felder standen vorher versetzt nebeneinander.
- **Geändert: OIDC ist als „experimentell“ gekennzeichnet**, weil es noch an keinem echten Server getestet ist.
- Anmeldung und bisheriges Schlagwort bleiben beim Update von 1.4.0 erhalten.

### 1.4.0

Erste veröffentlichte Version (Pull Request an die MuPiBox). Die Vorversionen 1.0.0 bis 1.3.0 waren Zwischenstände der Entwicklung, ihr Inhalt steckt hier mit drin.

- **Verbindung:** Adresse des Servers mit „Speichern“ und sofortiger Prüfung, `http://` und auf Wunsch selbst signierte Zertifikate, optional ein Heimnetz als WLAN-Name.
- **Anmeldung auf drei Wegen:** Benutzername und Passwort, API-Key oder OIDC, ein Konto pro Box. Alles auf einer Seite ohne Pop-up, mit Beispielen an jedem Feld, die OIDC-Anmeldeadresse zum Kopieren, „Neu anmelden“ bei abgelaufener Anmeldung.
- **Bibliothek am Display:** ein Reiter je Hörbuch-Bibliothek mit der Kopfzeile der Box und ihrem Karussell in jeder eingestellten Ansicht. Serien als Ordner, Fortschritt und Haken vom Server, optionaler Schlagwort-Filter.
- **Hören:** Streamen über den Player der Box, Hörstand am Server, auch nachgereicht nach einer Zeit ohne Verbindung, auch nach einer neuen Anmeldung mit demselben Konto. Spielzeit und Ruhezeiten gelten. Nach dem Hören geht es zurück zum selben Buch.
- **Home Assistant und andere Steuerungen** wirken wie bei jedem Titel der Box. Heruntergeladene Bücher starten dort an der zuletzt gehörten Stelle.
- **Herunterladen** am Display mit dem Pfeil am Cover und in der App, abgelegt nach Serie, sicher und ohne Doppelte. **Löschen** nur in der App und nur die Kopie auf der Box. Bücher auf der Box haben Vorrang.
- **Server weg:** Die Reiter verschwinden und kommen bald von selbst wieder.
- **„Alle Daten löschen“** vor dem Entfernen oder Weitergeben der Box.
- **Fehlermeldungen und Anleitung** auf Deutsch und Englisch.
