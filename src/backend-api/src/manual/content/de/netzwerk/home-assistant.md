# Home Assistant

Mit **Home Assistant** kannst du die Box anzeigen und steuern: was gerade läuft (mit Cover), Lautstärke, Pause, Weiter und Zurück, Springen im Titel und wo die Box spielt (Lautsprecher, Kopfhörerbuchse, Bluetooth-Kopfhörer). Dazu zeigt Home Assistant Akkustand, WLAN-Signal, Prozessorlast, Temperatur, Arbeitsspeicher und Speicherplatz. Die Verbindung läuft verschlüsselt (HTTPS) und nur im Heimnetz. In Home Assistant brauchst du dafür die Integration **MuPiBox** aus HACS.

> [!NOTE]
> Das ist die neue Anbindung über die Home-Assistant-Schnittstelle der Box. Die ältere Anbindung über einen MQTT-Broker mit MQTT-Discovery gibt es weiter ([MQTT](mqtt.md#mqtt-discovery)). Du brauchst nur eine von beiden.

## Einschalten

Unter **Einstellungen › Dienste › Home Assistant** schaltest du **Home Assistant erlauben** ein. Die Box nimmt dann auf Port 8443 Verbindungen an und meldet sich im Heimnetz (mDNS), damit Home Assistant sie von selbst findet. Ist der Schalter aus, läuft dafür nichts auf der Box.

## Koppeln

1. In Home Assistant die Integration **MuPiBox** hinzufügen. Die Box erscheint von selbst; sonst die Adresse eingeben, die die App anzeigt.
2. Home Assistant fragt nach dem **Schlüssel** der Box. In der App unter **Koppeln** auf **Schlüssel kopieren** tippen und ihn in Home Assistant einfügen. Dort lassen sich auch die zusätzlichen Rechte wählen (**Nachrichten und Ansagen**, **Neustart und Ausschalten**, **App-Spielzeit verlängern und zurücksetzen**, **App-Spielzeitlimits ändern**, **Benutzer wechseln**, **Bibliothek neu einlesen**, **Display neu starten**). Ein Recht, das die Box nicht hat (etwa Display neu starten bei einer Box ohne Display), lässt sie weg, die übrigen gelten.
3. In der App auf **Koppeln erlauben (60 s)** tippen, dann in Home Assistant auf **Weiter**.
4. Hat Home Assistant mehr als anzeigen und steuern gewählt, fragt das Display zuerst: **Alles erlauben** oder **Nur anzeigen und steuern**.
5. Das Display zeigt einen **sechsstelligen Code** und die Rechte, die Home Assistant bekommt. Den Code in Home Assistant eingeben.

Der Schlüssel beweist, dass Home Assistant wirklich mit deiner Box spricht und nicht mit einem anderen Gerät im Netz. Nimm ihn deshalb nur aus der App (oder vom Display der Box, das ihn beim Koppeln ebenfalls zeigt), nie aus einer anderen Quelle. Klappt das Kopieren im Browser nicht, markiert die App den Schlüssel, dann kopierst du ihn selbst.

Der Code steht nur auf dem Display der Box. Wer ihn eingibt, hat die Box also vor sich. Er gilt 5 Minuten und nur einmal. Nach fünf falschen Versuchen ist die Kopplung beendet, und es geht nach einer Minute neu. Auch die zusätzlichen Rechte lassen sich nur am Display erlauben. Sollen sie später dazukommen oder wegfallen, in Home Assistant bei der MuPiBox auf **Konfigurieren** gehen: Home Assistant koppelt dann neu (wieder mit **Koppeln erlauben** in der App, Freigabe und Code am Display) und entfernt die alte Kopplung danach selbst.

## Was Home Assistant noch kann

- **Bildschirmfoto**: Home Assistant kann zeigen, was gerade auf dem Display der Box steht. Während eine Kopplung offen ist, gibt es kein Bildschirmfoto: Der Code ist nur für den, der vor der Box steht. Ist das Display aus, gibt es auch keins (es wäre schwarz).
- **Update**: Home Assistant zeigt, ob es eine neuere Version der Box gibt. Installiert wird das Update weiter in der App.
- **Nachrichten** (Recht „Nachrichten und Ansagen“): Ein kurzer Text erscheint auf dem Display, bis seine Zeit um ist oder jemand darauf tippt.
- **Ansagen** (Recht „Nachrichten und Ansagen“): Die Box spricht einen Text mit der Sprachausgabe. Dafür muss unter **Einstellungen › Audio › Sprachausgabe** eine Stimme eingestellt sein.
- **Neustart und Ausschalten** (Recht „Neustart und Ausschalten“): Die Box startet neu oder fährt herunter, wie mit dem Knopf in der App.
- **Ausschalt-Timer** (Recht „Neustart und Ausschalten“): Home Assistant stellt den [Schlaftimer](../spielzeit/schlaftimer.md) der Box, ersetzt ihn oder stoppt ihn (0 Minuten), bis 720 Minuten. Es ist derselbe Timer wie in der App und bei Telegram: Wer ihn wo stellt, alle sehen dieselbe Restzeit. Die Restzeit und das Ende sieht Home Assistant auch nur mit dem Recht zum Anzeigen. Ab Version 5.0.12 der Box, mit der Integration ab der Version, die den Timer kennt.

- **Mehrere Benutzer**: Sind [mehrere Benutzer](../bedienung/mehrere-benutzer.md) an, meldet die Box, welches Kind gerade hört. Mit dem Recht „Benutzer wechseln“ kann Home Assistant wechseln, ohne PIN wie die App. Das Recht „Steuern“ allein reicht dafür ab 5.1.6 nicht mehr.
- **App-Spielzeit**: Home Assistant zeigt die [App-Spielzeit](../spielzeit/app-spielzeit.md) von heute (verbraucht, übrig, Tageslimit, Bonuszeit, ob das Limit an und ob die Zeit aufgebraucht ist). Mit dem Recht „App-Spielzeit verlängern und zurücksetzen“ gibt es die Knöpfe +15 min, +30 min und Zurücksetzen, mit „App-Spielzeitlimits ändern“ die Minuten je Wochentag. Ein- und ausschalten und die Auswahl der Apps gehen nur in der App. Die Box zählt die Zeit, Home Assistant zeigt nur ihren Stand.
- **Bibliothek neu einlesen** und **Display neu starten** (je ein eigenes Recht): Home Assistant lässt die Box die Ordner der SD-Karte neu einlesen oder die Anzeige am Display neu starten. Während einer Kopplung geht beides nicht.

Während einer Ruhezeit zeigt die Box keine Nachrichten und spricht keine Ansagen.

## Gekoppelte Home Assistants

Die App listet unter **Gekoppelt** jedes Home Assistant mit seinen Rechten. **Entfernen** beendet die Kopplung sofort. Danach muss Home Assistant neu gekoppelt werden.

## Gut zu wissen

- Die Lautstärke aus Home Assistant hält sich an das Maximum der Box, bei Kopfhörern an die Grenze für Kopfhörer.
- Die Spielzeit und die Ruhezeiten gelten auch für Home Assistant. Ist die Wiedergabe gesperrt, startet auch Home Assistant nichts.
- Ändern sich die IP-Adresse oder der Name der Box, bleibt die Kopplung bestehen: Der Schlüssel der Box ändert sich dabei nicht.
- Eine Kopplung von früher bekommt neue Rechte nicht nachträglich. Soll Home Assistant zum Beispiel den Timer stellen oder Bonuszeit geben, wähle die Rechte unter **Konfigurieren** neu.
- Die Knöpfe für Bonuszeit gehören nicht auf ein Dashboard, das das Kind bedient: Wer das Dashboard sieht, kann sie drücken.
- Für Entwickler: Die Schnittstelle ist im [gemeinsamen API-Vertrag](https://github.com/splitti/MuPiBox-homeassistant/blob/main/docs/classic-api-contract.md) beschrieben.
