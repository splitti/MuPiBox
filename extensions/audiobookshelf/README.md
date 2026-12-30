# Audiobookshelf für die MuPiBox Classic

[English](README.en.md)

Die Erweiterung verbindet die Box mit deinem eigenen [Audiobookshelf](https://www.audiobookshelf.org)-Server. Die Box spricht nur mit dem Server, dessen Adresse du einträgst. Bei OIDC spricht außerdem dein Browser mit dem Anmeldedienst des Servers.

> Version 1.5.0 (in Vorbereitung). Was neu ist: [Änderungen](README.changelog.md). Voraussetzung: MuPiBox Classic ab Version 5.1 (die Box zu Hause muss dafür aktualisiert sein) und ein Audiobookshelf-Server (geprüft mit Version 3.0.1).

Die Anleitung hat zwei Teile: [In der App der Eltern](#in-der-app-der-eltern) (Einrichten, Herunterladen, Löschen, Status) und [Am Display der Box](#am-display-der-box) (Bibliothek, Hören, Herunterladen). Dazu kommt [Home Assistant und andere Steuerungen](#home-assistant-und-andere-steuerungen).

## Bevor du anfängst

- **Eigenes Konto für die Box:** Lege am Audiobookshelf-Server ein eigenes Konto für die Box an. Sonst überschreiben sich die Hörstände der Box und deine eigenen gegenseitig.
- **Recht „Herunterladen“:** Nur zum Herunterladen braucht das Konto der Box am Server das Recht „Herunterladen“. Streamen und Hörstände gehen auch ohne. Fehlt das Recht, klappt die Anmeldung trotzdem, die App warnt dann „Das Recht zum Herunterladen fehlt“ und das Display zeigt keine Download-Pfeile. Die Box sieht nur die Bibliotheken, die das Konto sehen darf.
- **Neue Anmeldung nach 30 Tagen:** Mit Benutzername und Passwort oder mit OIDC ist eine neue Anmeldung nötig, wenn die Box 30 Tage lang keine Verbindung zum Server hatte. Das ist die Voreinstellung von Audiobookshelf.
- **API-Key nur vom Admin:** Einen API-Key kann nur ein Admin des Audiobookshelf-Servers anlegen. Er gilt, bis er am Server abläuft oder gelöscht wird.
- **OIDC-Rücksprungadresse ohne Port:** Für OIDC muss am Server eine Rücksprungadresse eingetragen werden. Audiobookshelf erlaubt darin keinen Port, siehe [OIDC](#oidc).
- **Formate:** Herunterladen geht nur für Formate, die die Box selbst abspielt (mp3, flac, wav, wma, ogg, opus, m4a). m4b-Bücher lassen sich streamen, aber nicht herunterladen.
- **Backup:** Die Anmeldung kommt nicht in das Backup der Box. Nach dem Einspielen eines Backups ist eine neue Anmeldung nötig.

## Installieren

1. In der App der Box **Einstellungen › Erweiterungen** öffnen.
2. Bei **Audiobookshelf** auf **Installieren** tippen. Der Katalog braucht dafür das Internet.
3. Die Box startet ihre Dienste neu. Danach steht unter Erweiterungen die Seite **Audiobookshelf**.

Abschalten und Entfernen gehen auf derselben Seite. Die übrige Box läuft dabei unverändert weiter.

## In der App der Eltern

Alle Einstellungen, das Anmelden, das Löschen und der Status gibt es nur in der App der Eltern (Einstellungen › Erweiterungen › Audiobookshelf), nicht am Display der Box.

### Einrichten

Alles steht auf einer Seite, ohne Pop-up. Jedes Feld zeigt ein Beispiel.

1. **Adresse des Servers** eintragen, zum Beispiel `https://hoerbuch.example.org` oder `http://192.168.178.20:13378`, und daneben auf **Speichern** tippen (Enter genügt auch). `http://` ist erlaubt. Die Box prüft die Adresse sofort. Darunter steht nach wenigen Sekunden das **Ergebnis der Prüfung**: „Verbunden“ mit der Version des Servers (zum Beispiel „Audiobookshelf 3.0.1“), „Server nicht erreichbar“ oder „Zertifikat ungültig“.
2. **Selbst signierte Zertifikate erlauben:** nur einschalten, wenn dein Server über `https` mit einem eigenen Zertifikat läuft. Die Box prüft das Zertifikat dann nicht.
3. **Heimnetz (WLAN-Name)** eintragen und daneben speichern, zum Beispiel `MeinWLAN`:
   - Leer lassen, wenn der Server aus dem Internet erreichbar ist. Die Box verbindet sich dann, sobald sie online ist.
   - Mit einem WLAN-Namen verbindet sich die Box nur in diesem WLAN mit dem Server, auch ohne Internet (der Server steht ja zu Hause).
   - Hängt die Box am LAN-Kabel, hat sie keinen WLAN-Namen. Mit eingetragenem Heimnetz gilt sie dann als „Nicht im Heimnetz“.
4. **Anmeldeweg** wählen: **Benutzername**, **API-Key** oder **OIDC**. Darunter stehen sofort nur die Felder dieses Wegs.
5. Die Felder ausfüllen und auf **Anmelden** tippen (bei OIDC: **Anmeldung abschließen**). Unter **Status** steht danach „Angemeldet als …“. **Zurücksetzen** leert die Felder.

Pro Box gibt es ein Konto. Eine neue Anmeldung ersetzt die bisherige und beendet deren Sitzung am Server.

#### Benutzername und Passwort

Die Anmeldung geht in zwei Schritten: erst den Benutzernamen des Box-Kontos eintragen (zum Beispiel `mupibox`) und **Weiter** tippen, dann das Passwort und **Anmelden**. Mit **Anderer Benutzername** geht es zurück zum ersten Schritt. Die Box merkt sich den Benutzernamen dafür höchstens 10 Minuten. Das Passwort wird nur für die Anmeldung verwendet und nicht gespeichert. Hinweis: Das Passwort ist beim Tippen sichtbar.

#### API-Key

Ein Admin legt den Key am Server unter Einstellungen › API-Keys für das Box-Konto an. Den Key in das Feld **API-Key** einfügen; er beginnt mit `eyJ`.

Das ist der einfachste Weg, wenn du für OIDC keine Rücksprungadresse am Server eintragen willst.

#### OIDC

**Experimentell:** Die Anmeldung mit OIDC ist noch nicht an einem echten Server getestet. In der App heißt der Reiter deshalb „OIDC (experimentell)“, und das Formular weist darauf hin.

1. Auf der Seite steht unter **Anmeldeseite** eine Adresse. Sie lässt sich nicht antippen, deshalb musst du sie **kopieren** und im Browser öffnen.
2. Im Browser beim Anmeldedienst anmelden.
3. Danach gibt es zwei Wege:
   - **Weg 1:** Der Browser kehrt von selbst zur Box zurück und zeigt „Angemeldet als …“.
   - **Weg 2:** Der Browser endet auf einer anderen Adresse, zum Beispiel `audiobookshelf://oauth?code=…&state=…`, oder zeigt einen Fehler. Dann die ganze Adresse aus der Adresszeile kopieren, in der App auf **Adresse aus dem Browser einfügen** tippen und sie unter **Adresse nach der Anmeldung** einfügen. **Zurück zur Anmeldeseite** führt zum ersten Schritt.
4. Auf **Anmeldung abschließen** tippen.

Die Adresse unter „Anmeldeseite“ gilt 10 Minuten. Danach auf **Zurücksetzen** tippen, dann steht dort eine neue. Das gilt auch nach einer Änderung der Rücksprungadresse.

**Rücksprungadresse am Server.** Audiobookshelf leitet nach der Anmeldung nur zu Adressen weiter, die ein Admin unter Einstellungen › Authentifizierung › Erlaubte Mobile-Redirect-URIs eingetragen hat:

- **Für Weg 1 muss die Adresse der Box eingetragen sein**, und zwar genau so, wie du die App öffnest. Öffnest du die App unter `http://mupibox`, lautet die Adresse `http://mupibox/api/ext/audiobookshelf/oidc`. Der Hostname der MuPiBox muss dann also am Audiobookshelf-Server hinterlegt sein. Öffnest du die App mal über die IP-Adresse und mal über den Namen, sind das zwei verschiedene Adressen.
- Ist die Adresse nicht eingetragen, zeigt die Seite statt der Anmeldeseite die Adresse an, die der Admin eintragen muss.
- Audiobookshelf erlaubt **keinen Port** in der Adresse. Weg 1 geht deshalb nur, wenn die App ohne Port erreichbar ist (wie auf der Box, Port 80).
- Mit **Rücksprungadresse für OIDC** (das Feld erscheint, wenn OIDC gewählt ist) gibst du eine feste Adresse vor, zum Beispiel `audiobookshelf://oauth`. Leer nimmt die Box die Adresse, unter der du die App gerade geöffnet hast.
- **Wenn du die Adresse der Box nicht am Server eintragen willst:**
  - am einfachsten den Anmeldeweg **API-Key** nehmen, oder
  - als Rücksprungadresse `audiobookshelf://oauth` eintragen (am Server meist schon erlaubt, sie gehört zur Audiobookshelf-App) und Weg 2 nutzen.

#### Anzeige und Schlagwörter

- **Schlagwörter:** Die Liste zeigt alle Schlagwörter der Hörbücher, die das Konto sehen darf. Ein Tipp auf das Kästchen oder den Namen kreuzt ein Schlagwort an oder nimmt es wieder heraus. Das Display zeigt dann nur Hörbücher mit **mindestens einem** der angekreuzten Schlagwörter, zum Beispiel `Kinder`. Ist nichts angekreuzt, zeigt die Box alle Hörbücher, die das Konto sehen darf. Das Schlagwort vergibst du in Audiobookshelf: Hörbuch bearbeiten, Feld **„Schlagwörter“** (englisch „Tags“), **nicht „Kategorien“**. Die Kategorien (Genres) wertet die Box nicht aus. Groß- und Kleinschreibung ist egal, `Kinder` und `kinder` sind ein Eintrag. Ein angekreuztes Schlagwort, das am Server kein Hörbuch mehr hat, bleibt mit „Am Server nicht mehr vergeben“ in der Liste, bis du es herausnimmst. Heruntergeladene Hörbücher zeigt die Box immer im Hörbuch-Bereich.
- Die Auswahl liegt im Datenordner der Erweiterung, nicht in den Einstellungen. Sie übersteht Updates, kommt aber nicht ins Backup der Box (wie die Anmeldung). Wer von 1.4.0 kommt, findet sein bisheriges Schlagwort aus dem Textfeld schon angekreuzt.
- Welche Bibliotheken und Titel die Box sieht, bestimmen außerdem die Rechte des Kontos am Server (Bibliotheken, Tags, „Explicit“).
- Die Reihenfolge der Reiter ist die Reihenfolge der Bibliotheken am Server. Ändern lässt sie sich dort.

### Herunterladen und Löschen in der App

Die Karte „Herunterladen“ hat fünf Teile:

- **Downloads** zeigt den freien Speicher, was gerade lädt (mit Prozent und „Abbrechen“), was wartet und wie der letzte Download ausging, bei einem Fehler mit der Ursache.
- **Automatisch herunterladen:** dieselben Schlagwörter wie bei der Anzeige, aber eine eigene Auswahl. Hörbücher mit mindestens einem der hier angekreuzten Schlagwörter lädt die Box von selbst, eines nach dem anderen, auch solche, die am Server erst später das Schlagwort bekommen (die Box sieht das beim nächsten Laden der Bibliothek, spätestens nach etwa 5 Minuten). Das geht auch für Hörbücher, die die Anzeige gerade ausblendet. Nichts angekreuzt: aus, wartende automatische Downloads fallen aus der Reihe. Ein Download von Hand kommt vor den automatischen dran.
  - Ein Hörbuch, das du unter „Auf der Box“ löschst, lädt die Box nicht wieder von selbst, auch nicht nach einem Neustart oder Update. Lädst du es von Hand, gilt es wieder als normales Buch.
  - Liegt ein Buch schon auf der Box oder hat es ein Format, das die Box nicht spielt (m4b), überspringt die Box es ohne Meldung. Ein abgebrochener oder fehlgeschlagener automatischer Download kommt erst nach einem Neustart oder einer geänderten Auswahl wieder dran. Ist der Speicher voll, steht das unter „Zuletzt“ und der Auto-Download pausiert ebenso lange.
  - Fehlt dem Konto das Recht „Herunterladen“, lädt nichts automatisch.
  - Unterbricht das Ausschalten einen automatischen Download, beginnt er nach dem nächsten Start von vorn.
- **Suche:** Titel oder Autor eingeben und „Suchen“ tippen. Die Liste darunter zeigt höchstens 300 Bücher. Bei mehr Büchern steht über der Liste zum Beispiel „300 / 1200“, dann hilft die Suche.
- **Hörbücher am Server:** Ein Haken lädt das Buch herunter. Bücher auf der Box haben schon einen Haken. Den Haken wegnehmen löscht nichts.
- **Auf der Box:** die heruntergeladenen Bücher. Der Papierkorb löscht die Kopie auf der Box, nach einer Rückfrage. Am Server bleibt das Buch. Die Liste lädt beim Öffnen der Seite; ein eben fertig gewordener Download erscheint nach dem Neuladen der Seite. Selbst abgelegte Kopien stehen nicht in der Liste, die löschst du wie gewohnt in der Bibliothek der Box.

Was die Box beim Herunterladen beachtet, steht unter [Herunterladen: was die Box beachtet](#herunterladen-was-die-box-beachtet).

### Status auf der Seite

Die Seite hat zwei Blöcke: **Ergebnis der Prüfung** unter der Adresse (Server, Verbindung, Version, Heimnetz) und **Status** unter der Anmeldung (Anmeldung, Hörbücher, Fortschritt).

| Zeile | Bedeutung |
|---|---|
| Verbindung: Wird geprüft | Die Adresse oder das Heimnetz wurde eben gespeichert, die Prüfung läuft. |
| Verbindung: Verbunden | Der Server antwortet. Darunter steht seine Version, zum Beispiel „Audiobookshelf 3.0.1“. |
| Verbindung: Nicht im Heimnetz | Heimnetz eingetragen, die Box ist in einem anderen WLAN oder am LAN-Kabel. Die Box fragt den Server nicht. |
| Verbindung: Box ist offline | Kein Heimnetz eingetragen und die Box ist nicht online. |
| Verbindung: Server nicht erreichbar | Die Box dürfte sich verbinden, aber der Server antwortet nicht. |
| Verbindung: Zertifikat ungültig | Das `https`-Zertifikat des Servers ist nicht gültig (siehe Schalter für selbst signierte Zertifikate). |
| Anmeldung: Neu anmelden | Der Server nimmt die Anmeldung nicht mehr an. Neu anmelden. |
| Herunterladen: Das Recht zum Herunterladen fehlt | Das Konto darf am Server nicht herunterladen. Streamen geht, das Display zeigt keine Download-Pfeile. Am Server das Recht „Herunterladen“ geben, dann kommen die Pfeile mit der nächsten Prüfung des Kontos (bis zu 10 Minuten) wieder. |
| Hörbücher: Zahl, Bibliotheken: Namen | So viele Hörbücher in diesen Bibliotheken zeigt das Display. |
| Hörbücher: Keine Hörbücher gefunden | Das Konto sieht keine Hörbuch-Bibliothek, oder kein Titel hat eines der angekreuzten Schlagwörter. |
| Downloads: Speicher frei, Lädt, Wartet, Zuletzt | Siehe [Herunterladen und Löschen in der App](#herunterladen-und-löschen-in-der-app). |
| Fortschritt: Wartet auf den Server: n | So viele Hörstände hat die Box noch nicht an den Server geschickt. Die Zeile erscheint nur, wenn etwas wartet, auch wenn gerade niemand angemeldet ist. |

Die Box prüft jede Minute, ob der Server erreichbar ist, und alle 10 Minuten, ob das Konto noch gilt. „Neu anmelden“ kann deshalb bis zu 10 Minuten später erscheinen. Beim Speichern der Einstellungen prüft die Box sofort.

### Abmelden und Entfernen

- **Abmelden** (Knopf in der Zeile „Anmeldung“) beendet die Sitzung am Server und löscht die Anmeldung auf der Box. Hörstände, die noch auf den Server warten, bleiben auf der Box: Meldest du dich danach mit **demselben Konto am selben Server** wieder an, schickt die Box sie hin, egal über welchen Anmeldeweg. Meldest du dich mit einem anderen Konto oder an einem anderen Server an, verwirft sie sie (ein Hinweis steht im Log). Laufende Downloads brechen ab, heruntergeladene Hörbücher bleiben auf der Box.
- **Heruntergeladene Hörbücher bleiben auch nach dem Entfernen der Erweiterung** auf der Box. Sie sind dann gewöhnliche Hörbücher der Box; ihr Hörstand geht nicht mehr an den Server.
- **Vor dem Entfernen der Erweiterung „Alle Daten löschen“ tippen** (ganz unten auf der Seite, unter „Daten der Erweiterung“). Die Box behält beim Entfernen sonst Einstellungen und Daten der Erweiterung für eine spätere Neuinstallation, also auch die verschlüsselte Anmeldung. Der Knopf meldet die Box ab (die Sitzung am Server endet), löscht Anmeldung, Cover, gemerkte Hörstände (auch solche, die noch auf den Server warten) und alle Einstellungen der Erweiterung und bricht laufende Downloads ab. Heruntergeladene Hörbücher bleiben auf der Box. Danach die Erweiterung entfernen. Auch wer die Box weitergibt, tippt vorher darauf.
- Die Anmeldung kommt nicht in das Backup der Box. Nach dem Einspielen eines Backups ist eine neue Anmeldung nötig.

## Am Display der Box

Am Display gibt es keine Einstellungen. Kinder sehen die Bücher, hören sie und können sie herunterladen, aber nichts löschen.

### Bibliothek

- Jede Hörbuch-Bibliothek des Servers hat einen eigenen Reiter hinter den Reitern der Box. Er zeigt Kopfhörer mit dem Anfangsbuchstaben der Bibliothek, zum Beispiel „H“ für „Hörbücher (Deutsch)“. Podcast-Bibliotheken bekommen keinen Reiter.
- Ein Tipp auf den Reiter öffnet die Bibliothek unter der Kopfzeile der Box. Die Kopfzeile mit ihren Reitern bleibt stehen, der Reiter der Bibliothek ist markiert. Ein Tipp auf einen anderen Reiter schließt die Bibliothek.
- **Die Cover sehen aus wie in den Listen der Box**, in der Ansicht, die in der App unter „Aussehen“ und „Ansicht“ eingestellt ist: Cover Flow (als Endlosschleife oder als Reihe, mit oder ohne Namen), die „Bühne“ mit einem großen Cover in der Mitte oder mehrere Cover nebeneinander mit dem Titel darunter. Ein Tipp auf den Titel lässt ihn vorlesen, wenn die Sprachausgabe der Box an ist.
- **Serien** stehen als Ordner (gestapeltes Cover mit Ordner-Zeichen). Darin sind die Bücher in der Reihenfolge der Serie. Die Kopfzeile zeigt dann wie in der Box einen Zurück-Pfeil und den Namen der Serie.
- **Nach dem Hören** führt der Zurück-Pfeil der Player-Seite wieder in die Bibliothek, zum selben Buch.
- Findet die Erweiterung die Kopfzeile der Box nicht (etwa nach einem großen Update der Box), zeigt sie die Bibliothek als einfaches Raster mit einer eigenen Kopfzeile: „‹ Name der Bibliothek“ führt aus einer Serie zurück, der runde Pfeil schließt die Bibliothek.
- **Begonnene** Bücher haben einen blauen Balken mit dem Fortschritt, **fertig gehörte** einen grünen Haken. Der Stand kommt vom Server, auch wenn am Handy gehört wurde. Die Box holt ihn alle 5 Minuten und beim Öffnen eines Reiters, wenn der letzte Abruf länger als eine Minute her ist.
- Ist der Server nicht erreichbar, die Box nicht im Heimnetz oder die Anmeldung abgelaufen, sind die Reiter ausgeblendet. Sie kommen von selbst wieder. Ist der Server weg, während die Box im WLAN ist, fragt sie ihn zehn Minuten lang alle 15 Sekunden, die Reiter sind dann meist nach 15 bis 30 Sekunden wieder da. Danach, und ohne WLAN, prüft sie nur einmal pro Minute (das schont den Akku). Hörbücher, die auf der Box liegen, bleiben wie immer im Hörbuch-Bereich der Box.
- Die Cover legt die Box auf der SD-Karte ab (höchstens 1000), damit sie nicht jedes Mal neu geladen werden. Beim Abmelden löscht sie sie.

### Hören

- **Ein Tipp auf ein Buch spielt es ab.** Die Box öffnet die Player-Seite wie bei jedem Album: Titel, Cover, Kapitel, Zurück und Weiter.
- **Kapitel sind die Titel.** Jedes Kapitel des Buchs am Server ist ein Titel in der Titelliste. „Zurück“, „Weiter“ und ein Tipp in der Liste beginnen am Anfang eines Kapitels. Hat ein Buch keine Kapitel, sind die Audiodateien die Titel.
- **Es geht dort weiter, wo das Konto aufgehört hat**, auch wenn zuletzt am Handy gehört wurde. Ein fertig gehörtes Buch beginnt von vorn.
- **Spielzeit und Ruhezeiten der Box gelten wie bei jedem Album.** Ist die Spielzeit aufgebraucht oder Ruhezeit, startet ein Tipp nichts. Die gehörte Zeit zählt zur Spielzeit.
- Bücher vom Server stehen nicht unter „Fortsetzen“ der Box. Der Hörstand liegt nur am Server.
- Die Box holt die Audiodateien über einen eigenen kleinen Dienst, der nur auf der Box selbst erreichbar ist. Die Anmeldung bleibt auf der Box, der Player sieht sie nicht.

#### Fortschritt

- Die Box meldet dem Server alle 30 Sekunden, beim Pausieren, beim Stoppen und am Ende, wo das Buch steht. Am Server erscheint das Hören als Sitzung des Geräts „MuPiBox“.
- **Ohne Verbindung** merkt sich die Box den Stand und schickt ihn nach, sobald der Server wieder erreichbar ist. Die Statuszeile „Fortschritt: Wartet auf den Server: n“ zeigt, wie viele Stände noch warten.
- **Wer zuletzt gehört hat, gewinnt.** Hat jemand mit demselben Konto später am Handy weitergehört, überschreibt der nachgereichte Stand der Box das nicht.
- Geht die Uhr der Box um mehr als 2 Minuten falsch (zum Beispiel nach einem Neustart ohne Internet), wartet die Box mit dem Nachreichen, bis die Uhr stimmt.
- **Neue Anmeldung:** Stände, die noch warten, bleiben auch beim Abmelden und bei abgelaufener Anmeldung erhalten. Meldet sich dasselbe Konto am selben Server wieder an (auch über einen anderen Anmeldeweg, zum Beispiel API-Key statt Passwort), gehen sie an den Server. Bei einem anderen Konto oder Server verwirft die Box sie, nichts davon wird übertragen.

#### Hörbücher, die auf der Box liegen

Liegt ein Buch auch auf der Box, spielt die Box die eigene Kopie und nicht den Stream vom Server. Als Kopie gilt ein Ordner unter `media/audiobook` (auch in Unterordnern), der genau wie der Titel heißt, auch mit der Nummer der Serie davor (`02 - Titel`, so legt die Box ihre Downloads ab). Groß- und Kleinschreibung ist egal. Dateitypen wie bei der Box: mp3, flac, wav, wma, ogg, opus, m4a. Am besten mp3 oder flac, das ist der Standard der Box. **m4b spielt die Box nicht ab**, ein Ordner mit nur m4b-Dateien gilt nicht als Kopie, dann kommt das Buch vom Server.

Die Kopie spielt wie ein Hörbuch der Box, auch ohne Verbindung. Dazu gilt:

- **Ihr Hörstand geht an den Server** wie beim Streamen: alle 30 Sekunden, beim Pausieren, Stoppen und am Ende. Ohne Verbindung merkt ihn die Box und reicht ihn nach. Das gilt für heruntergeladene Bücher und für Kopien, die du selbst auf die Box gelegt hast.
- Bei einer selbst abgelegten Kopie muss sie **gleich viele Audiodateien** haben wie das Buch am Server. Sonst lässt sich eine Stelle in der Kopie keiner Stelle im Buch zuordnen, und die Box meldet ihren Stand nicht (ein Hinweis steht im Log).
- **Ein Tipp im Audiobookshelf-Reiter** startet die Kopie dort, wo das Konto aufgehört hat, auch wenn zuletzt am Handy gehört wurde.
- **Anders gestartet** (Home Assistant, Knöpfe, Hörbuch-Bereich der Box): Beginnt die Kopie am Anfang, springt die Box an die zuletzt gehörte Stelle. Ist der Server nicht erreichbar, nimmt sie die Stelle, die sie zuletzt kannte. Ein am Server fertig gehörtes Buch beginnt von vorn. Setzt die Box selbst fort („Fortsetzen“), bleibt es bei ihrer Stelle. Bis zum Sprung meldet die Box nichts an den Server, der Anfang des Buchs überschreibt dort also keinen Stand.
- Den Stand einer Kopie zählt die Box zum Konto, mit dem sie angemeldet ist. Nach einem Wechsel des Kontos oder Servers meldet sie ihn nicht mehr.

### Herunterladen am Display

Jedes Buch, das nicht auf der Box liegt, hat oben rechts am Cover einen Pfeil: bei Cover Flow und auf der Bühne nur das Cover in der Mitte, bei mehreren Covern nebeneinander jedes. Ein Tipp darauf lädt das Buch herunter und spielt es nie ab. Während es lädt, zeigt ein Ring den Fortschritt in Prozent, drei Punkte heißen „wartet“. Ist es fertig, verschwindet der Pfeil. Löschen geht am Display nicht. Was die Box beim Herunterladen beachtet, steht unter [Herunterladen: was die Box beachtet](#herunterladen-was-die-box-beachtet).

### Hinweise am Display

| Hinweis | Bedeutung |
|---|---|
| „Verbindung verloren“ | Der Stream ist abgebrochen und kam auch nach drei neuen Versuchen (etwa 17 Sekunden) nicht wieder. Die Box hält an und merkt sich den Stand. Kurze Aussetzer überbrückt sie, ohne dass man etwas hört. |
| „Datei kann nicht abgespielt werden“ | Die Kopie auf der Box ist leer oder kaputt. |
| „Server nicht erreichbar“ | Beim Tipp auf ein Buch antwortet der Server nicht. |
| „Wird als Nächstes geladen“ | Es lädt schon ein anderes Buch, dieses wartet. |
| Ein Hinweis zu einem Download | Siehe die Fehlertabelle unten (D-01 bis D-15). Ein Download, der in der App gestartet wurde, meldet sich nur in der App. |

## Home Assistant und andere Steuerungen

Ein Audiobookshelf-Buch spielt über den Player der Box. Alles, was den Player steuert oder ausliest, wirkt deshalb wie bei einem Titel der Box: die Home-Assistant-Integration, MQTT, die Erweiterungen „Buttons“, „Media Control“ und „OLED-Display“. Einstellen musst du dafür nichts. Die Erweiterung fragt keine dieser Steuerungen eigens ab.

- **Anzeige beim Streamen:** Buch, Kapitel als Titel, Nummer des Kapitels und Zahl der Kapitel, Position und Länge des Kapitels.
- **Befehle:** Wiedergabe, Pause, Stopp, Weiter, Zurück, Springen im Kapitel und Lautstärke wirken wie am Display. Über MQTT gibt es nur Wiedergabe, Pause und Lautstärke. Bei Pause und Stopp geht der Hörstand an den Server.
- **Heruntergeladene Bücher** erscheinen in Home Assistant als lokale Titel der Box, unter dem Namen ihrer Serie (ohne Serie unter ihrem Titel), denn die Box nennt dort den Ordner über dem Buch. Aus Home Assistant gestartet, spielen sie an der zuletzt gehörten Stelle weiter, siehe [Hörbücher, die auf der Box liegen](#hörbücher-die-auf-der-box-liegen).

Grenzen, ohne Änderung an der MuPiBox selbst:

- Gestreamte Bücher zeigen in Home Assistant **kein Cover** und keinen Autor.
- Gestreamte Bücher lassen sich **nicht aus Home Assistant starten**, nur am Display. Heruntergeladene schon.
- „Wiedergabe“ in Home Assistant setzt, wenn nichts geladen ist, den letzten Eintrag aus „Weiterhören“ der Box fort (in der App „Fortsetzen“). Gestreamte Bücher stehen dort nicht, es startet also ein anderer Titel.

## Herunterladen: was die Box beachtet

Ein heruntergeladenes Hörbuch liegt danach wie jedes andere Hörbuch der Box unter `media/audiobook/<Serie>/<Nummer> - <Titel>`, zum Beispiel `Peter Rabbit/02 - The Tale of Benjamin Bunny`, mit seinem Cover als `cover.jpg`. Die Nummer (zweistellig) sorgt dafür, dass die Box die Bände in der richtigen Reihenfolge zeigt. Ein Buch ohne Serie liegt unter `media/audiobook/<Titel>/<Titel>`, ein Buch ohne Nummer in der Serie unter `<Serie>/<Titel>`. Steht ein Buch in mehreren Serien, zählt die erste. Bücher, die eine ältere Version der Erweiterung unter `<Autor>/<Titel>` abgelegt hat, bleiben dort und spielen weiter wie bisher. Es spielt ohne Verbindung und bleibt auch ohne die Erweiterung in der Bibliothek der Box. Zeichen, die ein Ordnername nicht haben darf (zum Beispiel `/` oder `:`), werden durch Leerzeichen ersetzt.

- **Es lädt immer nur ein Buch.** Weitere warten in einer Reihe („Wird als Nächstes geladen“), dasselbe Buch nur einmal.
- **Nur Formate, die die Box abspielt:** mp3, flac, wav, wma, ogg, opus, m4a. Ein Buch als m4b lädt die Box nicht herunter („Format wird nicht unterstützt“), streamen geht weiter.
- **Liegt ein Buch schon auf der Box** (gleicher Titel, Groß- und Kleinschreibung egal, auch selbst abgelegt), lädt die Box es nicht noch einmal („Hörbuch ist schon auf der Box“). Es bleibt im Reiter sichtbar.
- **Freier Speicher:** Die Box prüft vor dem Start, ob das Buch passt, und lässt dabei 256 MB frei.
- **Nichts Halbes:** Die Box lädt in einen versteckten Ordner und schiebt das Buch erst an seinen Platz, wenn alle Dateien vollständig sind. Bei einem Abbruch, auch durch Stromausfall, löscht sie die halben Dateien. Ein unterbrochener Download startet nicht von selbst neu.
- **Abbrüche:** Bricht die Verbindung ab oder antwortet der Server 30 Sekunden lang nicht, versucht die Box es dreimal neu, an der Stelle, an der sie war. Danach gibt sie auf.
- Abmelden oder ein anderer Server bricht laufende und wartende Downloads ab. Die heruntergeladenen Bücher bleiben auf der Box.
- **Die Box bleibt beim Herunterladen an.** Ist in der App eine automatische Abschaltung nach Leerlauf eingestellt, schaltet die Box nicht ab, solange ein Download lädt oder einer wartet. Danach zählt die Leerlaufzeit von vorn, frühestens etwa zweieinhalb Minuten nach dem letzten Download. Ein fehlgeschlagener oder abgebrochener Download hält die Box nicht weiter wach. Ausschalten von Hand, Schlaftimer und leerer Akku wirken wie immer (dann gilt „Nichts Halbes“). Bis zu einer eigenen Funktion im Kern der Box nutzt die Erweiterung dafür das Signal, mit dem auch die Fotos am Display die Box wach halten.

## Fehler und was du tun kannst

| Fall | Was du siehst | Was tun |
|---|---|---|
| Nicht im Heimnetz (V-01) | „Nicht im Heimnetz“ | Nichts, das ist gewollt. Zu Hause verbindet die Box von selbst. |
| Server nicht erreichbar (V-02) | „Server nicht erreichbar“ | Server und Adresse prüfen. Die Box verbindet sich von selbst wieder. |
| Anmeldung abgelaufen oder widerrufen (V-03) | „Neu anmelden“ | Neu anmelden. Bei Passwort und OIDC passiert das nach 30 Tagen ohne Verbindung. |
| Falsches Passwort (V-04) | „Anmeldung fehlgeschlagen“ | Benutzername und Passwort prüfen. Es wird nichts gespeichert. |
| Ungültiger API-Key (V-05) | „API-Key ungültig“ | Key prüfen oder neu anlegen lassen. |
| OIDC-Rücksprungadresse nicht erlaubt (V-06) | Hinweis mit der Adresse, die eingetragen werden muss | Adresse am Server eintragen lassen, oder API-Key bzw. Weg 2 nutzen. |
| OIDC abgebrochen oder zu spät (V-07) | „Bitte erneut anmelden“ | „Zurücksetzen“ tippen und die neue Adresse innerhalb von 10 Minuten nutzen. |
| Zertifikat ungültig (V-08) | „Zertifikat ungültig“ | Gültiges Zertifikat einrichten oder den Schalter für selbst signierte Zertifikate einschalten. |
| Keine Hörbücher (V-09) | Kein Reiter, in der App „Keine Hörbücher gefunden · Kontorechte am Server und gewählte Schlagwörter prüfen“ | Am Server die Bibliotheken und Tags des Kontos prüfen. Das Schlagwort muss im Feld „Schlagwörter“ stehen, nicht unter „Kategorien“. Oder die Schlagwörter herausnehmen. |
| Verbindung beim Hören weg (W-01) | „Verbindung verloren“, die Box hält an | Verbindung prüfen und das Buch neu antippen. Der Stand ist gemerkt. |
| Spielzeit aufgebraucht oder Ruhezeit (W-02) | Wie bei jedem Album der Box | Wie bei der Box (Spielzeit in der App). |
| Stand lässt sich nicht an den Server schicken (W-03) | „Fortschritt: Wartet auf den Server: n“ | Nichts. Die Box schickt nach, sobald der Server erreichbar ist. |
| Stand von Box und Server weichen ab (W-04) | Nichts | Nichts. Der zuletzt gehörte Stand gilt. |
| Uhr der Box falsch (W-05) | Stände warten länger | Internet oder Zeitserver der Box prüfen. Die Box schickt nach, sobald die Uhr stimmt. |
| Kopie auf der Box kaputt (W-06) | „Datei kann nicht abgespielt werden“ | Die Kopie auf der Box ersetzen oder löschen. Die Box weicht nicht auf den Server aus, die eigene Kopie hat Vorrang. |
| Stände warten, die Anmeldung ist weg oder abgelaufen (W-07) | „Fortschritt: Wartet auf den Server: n“ | Mit demselben Konto neu anmelden, dann gehen sie an den Server. Ein anderes Konto oder ein anderer Server verwirft sie. |
| Zu wenig Speicher (D-01) | „Nicht genug Speicherplatz“, in der App mit „Benötigt“ und „Frei“ | Platz auf der SD-Karte schaffen, zum Beispiel ein Hörbuch löschen. |
| Speicher wird beim Laden voll (D-02) | „Speicher voll, Download abgebrochen“ | Platz schaffen und neu laden. Halbe Dateien sind gelöscht. |
| Verbindung bricht ab, auch beim Verlassen des Heimnetzes (D-03) | „Verbindung verloren, bitte später erneut laden“ | Später neu laden. |
| Server antwortet nicht (D-04) | „Server antwortet nicht“ | Server prüfen, später neu laden. |
| Box geht während des Ladens aus (D-05) | In der App „Download wurde unterbrochen“ | Neu laden. Halbe Dateien sind gelöscht. |
| Buch liegt schon auf der Box (D-06) | „Hörbuch ist schon auf der Box“ | Nichts. Zum neu Laden erst die Kopie löschen. |
| Konto darf nicht herunterladen (D-07) | In der App „Das Recht zum Herunterladen fehlt“, am Display keine Download-Pfeile. Wird das Recht erst während eines Downloads entzogen: „Keine Berechtigung zum Herunterladen“ | Am Server dem Konto der Box das Recht „Herunterladen“ geben. |
| Anmeldung abgelaufen (D-08) | „Bitte in der Admin-Oberfläche neu anmelden“ | Neu anmelden. |
| Buch am Server gelöscht (D-09) | „Hörbuch nicht mehr verfügbar“ | Nichts. Die Box lädt die Liste neu. |
| Datei unvollständig (D-10) | „Download fehlerhaft“ (erst nach drei neuen Versuchen) | Später neu laden, sonst die Datei am Server prüfen. |
| Cover fehlt (D-11) | Nichts, das Buch hat die Ersatzkarte der Box | Nichts, oder in der App ein Cover wählen. |
| SD-Karte nicht beschreibbar (D-12) | „Speichern nicht möglich“ | SD-Karte prüfen. |
| Es lädt schon ein Buch (D-13) | „Wird als Nächstes geladen“ | Nichts, es kommt danach. |
| Abgebrochen (D-14) | „Download abgebrochen“ | Nichts. Halbe Dateien sind gelöscht. |
| Format, das die Box nicht abspielt, z. B. m4b (D-15) | „Format wird nicht unterstützt“ | Streamen, oder das Buch am Server als mp3 oder flac ablegen. |
