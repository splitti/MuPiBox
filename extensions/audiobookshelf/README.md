# Audiobookshelf für die MuPiBox Classic

[English](README.en.md)

Die Erweiterung verbindet die Box mit deinem eigenen [Audiobookshelf](https://www.audiobookshelf.org)-Server. Die Box spricht nur mit dem Server, dessen Adresse du einträgst. Bei OIDC spricht außerdem dein Browser mit dem Anmeldedienst des Servers.

> Stand: Version 0.2.0 (Verbindung, Anmeldung und Anzeige am Display). Abspielen kommt mit der nächsten Version. Die Anleitung wächst mit.

## Bevor du anfängst

- **Eigenes Konto für die Box:** Lege am Audiobookshelf-Server ein eigenes Konto für die Box an. Sonst überschreiben sich die Hörstände der Box und deine eigenen gegenseitig.
- **Recht „Herunterladen“:** Das Konto der Box braucht am Server das Recht „Herunterladen“. Die Box sieht nur die Bibliotheken, die das Konto sehen darf.
- **Neue Anmeldung nach 30 Tagen:** Mit Benutzername und Passwort oder mit OIDC ist eine neue Anmeldung nötig, wenn die Box 30 Tage lang keine Verbindung zum Server hatte. Das ist die Voreinstellung von Audiobookshelf.
- **API-Key nur vom Admin:** Einen API-Key kann nur ein Admin des Audiobookshelf-Servers anlegen. Er gilt, bis er am Server abläuft oder gelöscht wird.
- **OIDC-Rücksprungadresse ohne Port:** Für OIDC muss am Server eine Rücksprungadresse eingetragen werden. Audiobookshelf erlaubt darin keinen Port, siehe [OIDC](#oidc).

## Einrichten (App der Box › Erweiterungen › Audiobookshelf)

Alle Einstellungen gibt es nur in der App der Eltern, nicht am Display der Box.

1. **Adresse des Servers** eintragen, zum Beispiel `http://192.168.1.10:13378` oder `https://hoerbuecher.example.org`. `http://` ist erlaubt.
2. **Selbst signierte Zertifikate erlauben:** nur einschalten, wenn dein Server über `https` mit einem eigenen Zertifikat läuft. Die Box prüft das Zertifikat dann nicht.
3. **Heimnetz (WLAN-Name):**
   - Leer lassen, wenn der Server aus dem Internet erreichbar ist. Die Box verbindet sich dann, sobald sie online ist.
   - Mit einem WLAN-Namen verbindet sich die Box nur in diesem WLAN mit dem Server, auch ohne Internet (der Server steht ja zu Hause).
   - Hängt die Box am LAN-Kabel, hat sie keinen WLAN-Namen. Mit eingetragenem Heimnetz gilt sie dann als „Nicht im Heimnetz“.
4. **Anmeldeweg** wählen und **speichern**.
5. Auf **Anmelden** tippen und den Dialog ausfüllen.

Pro Box gibt es ein Konto. Eine neue Anmeldung ersetzt die bisherige und beendet deren Sitzung am Server.

### Benutzername und Passwort

Benutzername und Passwort des Box-Kontos eintragen. Das Passwort wird nur für die Anmeldung verwendet und nicht gespeichert. Hinweis: Das Passwort ist bei der Eingabe lesbar.

### API-Key

Ein Admin legt den Key am Server unter Einstellungen › API-Keys für das Box-Konto an. Den Key in den Dialog einfügen.

Das ist der einfachste Weg, wenn du für OIDC keine Rücksprungadresse am Server eintragen willst.

### OIDC

1. Im Dialog steht unter **Anmeldeseite** eine Adresse. Der Dialog kann keine anklickbaren Links zeigen, deshalb musst du sie **kopieren** und im Browser öffnen.
2. Im Browser beim Anmeldedienst anmelden.
3. Danach gibt es zwei Wege:
   - **Weg 1:** Der Browser kehrt von selbst zur Box zurück und zeigt „Angemeldet als …“.
   - **Weg 2:** Der Browser endet auf einer anderen Adresse, zum Beispiel `audiobookshelf://oauth?…`, oder zeigt einen Fehler. Dann die ganze Adresse aus der Adresszeile kopieren und im Dialog unter **Adresse nach der Anmeldung** einfügen.
4. Im Dialog auf **Anmeldung abschließen** tippen. Das muss innerhalb von 10 Minuten nach dem Öffnen des Dialogs passieren.

**Rücksprungadresse am Server.** Audiobookshelf leitet nach der Anmeldung nur zu Adressen weiter, die ein Admin unter Einstellungen › Authentifizierung › Erlaubte Mobile-Redirect-URIs eingetragen hat:

- **Für Weg 1 muss die Adresse der Box eingetragen sein**, und zwar genau so, wie du die App öffnest. Öffnest du die App unter `http://mupibox`, lautet die Adresse `http://mupibox/api/ext/audiobookshelf/oidc`. Der Hostname der MuPiBox muss dann also am Audiobookshelf-Server hinterlegt sein. Öffnest du die App mal über die IP-Adresse und mal über den Namen, sind das zwei verschiedene Adressen.
- Ist die Adresse nicht eingetragen, zeigt der Dialog die Adresse an, die der Admin eintragen muss.
- Audiobookshelf erlaubt **keinen Port** in der Adresse. Weg 1 geht deshalb nur, wenn die App ohne Port erreichbar ist (wie auf der Box, Port 80).
- Mit **Rücksprungadresse für OIDC** in den Einstellungen gibst du eine feste Adresse vor. Leer nimmt die Box die Adresse, unter der du die App gerade geöffnet hast.
- **Wenn du die Adresse der Box nicht am Server eintragen willst:**
  - am einfachsten den Anmeldeweg **API-Key** nehmen, oder
  - als Rücksprungadresse `audiobookshelf://oauth` eintragen (am Server meist schon erlaubt, sie gehört zur Audiobookshelf-App) und Weg 2 nutzen.

### Anzeige und Tag-Filter

- **Nur Titel mit diesem Tag (leer = alle):** Leer zeigt die Box alle Hörbücher, die das Konto sehen darf, ohne Auswahl vorher. Mit einem Tag (zum Beispiel `Kinder`) zeigt sie nur Titel, die am Server diesen Tag haben. Groß- und Kleinschreibung ist egal, `Kinder` und `kinder` sind derselbe Tag.
- Welche Bibliotheken und Titel die Box sieht, bestimmen außerdem die Rechte des Kontos am Server (Bibliotheken, Tags, „Explicit“).
- Die Reihenfolge der Reiter ist die Reihenfolge der Bibliotheken am Server. Ändern lässt sie sich dort.

## Am Display der Box

- Jede Hörbuch-Bibliothek des Servers hat einen eigenen Reiter hinter den Reitern der Box. Er zeigt Kopfhörer mit dem Anfangsbuchstaben der Bibliothek, zum Beispiel „H“ für „Hörbücher (Deutsch)“. Podcast-Bibliotheken bekommen keinen Reiter.
- Ein Tipp auf den Reiter öffnet die Bibliothek: die Cover vom Server, darunter der Titel.
- **Serien** stehen als Ordner (gestapelte Kachel mit Ordner-Zeichen). Darin sind die Bücher in der Reihenfolge der Serie. Oben links führt „‹ Name der Bibliothek“ zurück, der runde Pfeil schließt die Bibliothek.
- **Begonnene** Bücher haben einen blauen Balken mit dem Fortschritt, **fertig gehörte** einen grünen Haken. Der Stand kommt vom Server, auch wenn am Handy gehört wurde. Die Box holt ihn alle 5 Minuten und beim Öffnen eines Reiters, wenn der letzte Abruf länger als eine Minute her ist.
- Ist der Server nicht erreichbar, die Box nicht im Heimnetz oder die Anmeldung abgelaufen, sind die Reiter ausgeblendet. Sie kommen von selbst wieder, meist innerhalb von ein bis zwei Minuten. Hörbücher, die auf der Box liegen, bleiben wie immer im Hörbuch-Bereich der Box.
- Die Cover legt die Box auf der SD-Karte ab (höchstens 1000), damit sie nicht jedes Mal neu geladen werden. Beim Abmelden löscht sie sie.

## Status auf der Seite

| Zeile | Bedeutung |
|---|---|
| Verbindung: Verbunden | Der Server antwortet. |
| Verbindung: Nicht im Heimnetz | Heimnetz eingetragen, die Box ist in einem anderen WLAN oder am LAN-Kabel. Die Box fragt den Server nicht. |
| Verbindung: Box ist offline | Kein Heimnetz eingetragen und die Box ist nicht online. |
| Verbindung: Server nicht erreichbar | Die Box dürfte sich verbinden, aber der Server antwortet nicht. |
| Verbindung: Zertifikat ungültig | Das `https`-Zertifikat des Servers ist nicht gültig (siehe Schalter für selbst signierte Zertifikate). |
| Anmeldung: Neu anmelden | Der Server nimmt die Anmeldung nicht mehr an. Neu anmelden. |
| Hörbücher: Zahl, Bibliotheken: Namen | So viele Hörbücher in diesen Bibliotheken zeigt das Display. |
| Hörbücher: Keine Hörbücher gefunden | Das Konto sieht keine Hörbuch-Bibliothek, oder kein Titel hat den Tag des Filters. |

Die Box prüft jede Minute, ob der Server erreichbar ist, und alle 10 Minuten, ob das Konto noch gilt. „Neu anmelden“ kann deshalb bis zu 10 Minuten später erscheinen. Beim Speichern der Einstellungen prüft die Box sofort.

## Abmelden und Entfernen

- **Abmelden** (Knopf in der Zeile „Anmeldung“) beendet die Sitzung am Server und löscht die Anmeldung auf der Box.
- **Vor dem Entfernen der Erweiterung bitte abmelden.** Die Box behält beim Entfernen Einstellungen und Daten der Erweiterung für eine spätere Neuinstallation, also auch die verschlüsselte Anmeldung. Wer die Box weitergibt, meldet vorher ab.
- Die Anmeldung kommt nicht in das Backup der Box. Nach dem Einspielen eines Backups ist eine neue Anmeldung nötig.

## Fehler und was du tun kannst

| Fall | Was du siehst | Was tun |
|---|---|---|
| Nicht im Heimnetz (V-01) | „Nicht im Heimnetz“ | Nichts, das ist gewollt. Zu Hause verbindet die Box von selbst. |
| Server nicht erreichbar (V-02) | „Server nicht erreichbar“ | Server und Adresse prüfen. Die Box verbindet sich von selbst wieder. |
| Anmeldung abgelaufen oder widerrufen (V-03) | „Neu anmelden“ | Neu anmelden. Bei Passwort und OIDC passiert das nach 30 Tagen ohne Verbindung. |
| Falsches Passwort (V-04) | „Anmeldung fehlgeschlagen“ | Benutzername und Passwort prüfen. Es wird nichts gespeichert. |
| Ungültiger API-Key (V-05) | „API-Key ungültig“ | Key prüfen oder neu anlegen lassen. |
| OIDC-Rücksprungadresse nicht erlaubt (V-06) | Hinweis mit der Adresse, die eingetragen werden muss | Adresse am Server eintragen lassen, oder API-Key bzw. Weg 2 nutzen. |
| OIDC abgebrochen oder zu spät (V-07) | „Bitte erneut anmelden“ | Dialog neu öffnen und innerhalb von 10 Minuten abschließen. |
| Zertifikat ungültig (V-08) | „Zertifikat ungültig“ | Gültiges Zertifikat einrichten oder den Schalter für selbst signierte Zertifikate einschalten. |
| Keine Hörbücher (V-09) | Kein Reiter, in der App „Keine Hörbücher gefunden · Kontorechte am Server und Tag-Filter prüfen“ | Am Server die Bibliotheken und Tags des Kontos prüfen, den Tag-Filter prüfen oder leeren. |
