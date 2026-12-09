# Handy-Stream

Die Erweiterung **Handy-Stream** lässt ein **Handy, Tablet oder Notebook** seine Musik über den Lautsprecher der Box spielen: per Bluetooth, ohne Kabel. Solange das Gerät verbunden ist, zeigt das Display oben den Reiter **Handy**.

## Was du brauchst

- die Erweiterung, [installiert](installieren.md) unter **Einstellungen › System › Erweiterungen**
- Bluetooth an der Box (der Raspberry Pi 4 und 5 haben es eingebaut)

Die Box behält ihr Verhalten für Bluetooth-Kopfhörer ([Bluetooth](../hardware/bluetooth.md)): Das Handy ist ein **Sender**, der Kopfhörer ein **Empfänger**; beide können gleichzeitig verbunden sein.

## Das Handy koppeln

Das Koppeln ist nur einmal nötig, danach verbindet sich das Handy von selbst, sobald es in der Nähe ist.

1. Öffne **Einstellungen › Handy-Stream** und tippe auf **Handy koppeln**. Alternativ: ein Taster der Box, dem du die Aktion **(Handy-Stream) Handy koppeln** gegeben hast ([Buttons & GPIO Input](buttons.md)); die Box sagt dann „Bluetooth ist bereit“.
2. Die Box ist jetzt für ein, zwei oder fünf Minuten sichtbar (**Koppeln: so lange sichtbar**, in den Einstellungen der Erweiterung).
3. Wähle am Handy in den Bluetooth-Einstellungen die Box (sie heißt wie der **Name im Netzwerk** der Box).

Sobald das Handy gekoppelt ist, schließt die Box sich wieder; die Karte **Verbindung** zeigt den Zustand.

## Musik vom Handy hören

Starte am Handy irgendeine Musik oder ein Video: Der Ton kommt aus dem Lautsprecher der Box. Das Display zeigt den Reiter **Handy**. Ein Tipp darauf öffnet eine Seite, die wie die Player-Seite jedes Albums aussieht (in den Themes mit dem neuen Aussehen, also allen km-Themes und Coverflow; Album oder Sendung und Titel oben, wie bei den anderen Alben, und mit dem runden Knopf der Erweiterung **Media-Control**, wenn sie an ist): das **Cover**, Titel, Interpret und Album, der **Fortschritt**, die Tasten **Zurück**, **Play/Pause** und **Weiter** (sie steuern das Handy) und die **Lautstärke** der Box mit **+** und **−**. Ein Handy schickt per Bluetooth kein Cover mit: Die Box sucht es deshalb bei Apple (iTunes), für Hörbücher, Hörspiele und Podcasts wenn nötig bei Sveriges Radio und der ARD Audiothek, und schickt dafür Interpret und Album (abschaltbar mit **Cover im Internet suchen**; die Quellen lassen sich einzeln ausschalten und umsortieren). Spulen und das Antippen einer Stelle im Titel gehen über Bluetooth nicht: Die Apps am Handy ignorieren die Spultasten. Dafür bleibt das Handy selbst. Die Lautstärke ist die der Box, wie bei allem, was sie spielt; angezeigt wird beides, z. B. „Box 83 % · Handy 48 %“ (bei gleichen Werten nur eine Zahl); mit **+** und **−** verstellst du die Lautstärke des Handys (der Regler am Handy bewegt sich mit). Solange die Seite **Handy** offen ist, laufen die Lautstärke der Box und der Regler am Handy gleich: Beim Öffnen übernimmt das Handy den Wert der Box, danach zieht jeder Regler den anderen nach (30 % an der Box → 30 % am Handy; 80 % am Handy → 80 % an der Box). Die Dämpfung, mit der das Handy seinen Ton nach seinem Regler leiser macht, gleicht die Box wieder aus: Es ist so laut wie alles andere, was die Box bei dieser Lautstärke spielt. Schließt du die Seite, bleiben beide, wie sie sind.

**Zufall** und **Wiederholen** (alle, ein Titel, aus) stehen als Tasten unter den Titel-Tasten, auch am Media-Control-Knopf; sie zeigen, was am Handy eingestellt ist, und ändern es dort. Sie erscheinen nur, wenn das Handy diese Einstellungen meldet.

Am unteren Rand des Covers sitzt ein Knopf mit der Zahl der Titel (zum Beispiel „3 / 12“): Er öffnet die **Warteschlange** des Handys in einem eigenen Fenster, aufgebaut wie die Titelliste eines Albums; ein Tipp auf einen Titel spielt ihn am Handy, **Zu** führt zurück. Der Knopf erscheint nur, wenn die Box die Liste lesen kann: Das geht mit einem Android-Handy und einem **gepatchten Bluetooth-Dienst** (`tools/bluez-browse` im Quellcode: `sudo bash install.sh`; zurück mit `--remove`). Ohne ihn bleibt die Seite wie oben, nur ohne Liste.

Spielte die Box selbst gerade etwas, hält sie ihre Wiedergabe an, sobald das Handy beginnt (die Stelle bleibt erhalten). Mit der Option **Box pausieren, wenn das Handy spielt** lässt sich das ausschalten; dann hörst du beides gemischt. Die Lautstärke stellst du am Handy und an der Box ein.

Andersherum gilt dasselbe: Spielt das Handy und du startest auf der Box ein Album, wird das **Handy pausiert** (es bleibt verbunden). Mit **Handy pausieren, wenn die Box spielt** lässt sich das ausschalten.

Entfernt sich das Handy oder wird Bluetooth ausgeschaltet, verschwindet der Reiter.

## Einstellungen

| Einstellung | Wirkung |
| --- | --- |
| **Box pausieren, wenn das Handy spielt** | die eigene Wiedergabe der Box wird angehalten, sobald das Handy beginnt |
| **Handy pausieren, wenn die Box spielt** | startet auf der Box ein Album, während das Handy spielt, wird das Handy pausiert |
| **Cover im Internet suchen** | Hauptschalter: Die Box fragt im Internet nach dem Cover, das gerade spielt (Interpret, Album und Titel gehen an die Quellen darunter). Aus: ein Handy-Symbol statt des Covers |
| **Reihenfolge der Quellen** | per Ziehen am Griff; die oberste Quelle wird zuerst gefragt, die erste mit Treffer gewinnt |
| **Apple (iTunes)**, **Sveriges Radio**, **ARD Audiothek** | jede Quelle lässt sich einzeln ausschalten. Apple kennt Musik, Sveriges Radio die Sendungen und Folgen des schwedischen Rundfunks, die ARD Audiothek Podcasts, Hörbücher und Hörspiele der ARD (auch von BR, NDR, WDR, SWR, HR, MDR, rbb und Deutschlandfunk) |
| **Eigene Quelle** | eine eigene Quelle aus vier Feldern: Name, Adresse der Suche (mit `{artist}`, `{album}` oder `{title}`), Pfad zum Bild in der JSON-Antwort (z. B. `results.0.image`) und Server der Bilder. Sie erscheint als „Eigene Quelle“ in der Reihenfolge; sind die Felder leer, zählt sie nicht. Es gelten strenge Regeln (nur `https://`, kein Name aus dem Heimnetz, Bilder nur vom angegebenen Server) |
| **Koppeln: so lange sichtbar** | wie lange die Box nach dem Knopf (oder Taster) für neue Geräte sichtbar ist |

Wie die Coversuche aufgebaut sind, wie man Pfad zum Bild und erlaubte Bildadresse einer Quelle ausprobiert und eine neue Quelle einbaut, steht auf der Seite [Handy-Stream: Coversuche](handy-stream-cover.md).
