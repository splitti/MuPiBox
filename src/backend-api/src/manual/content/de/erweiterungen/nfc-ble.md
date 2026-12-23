# NFC: BLE-Leser anschließen (ESP32 mit PN5180)

Der **BLE-Leser** ist ein PN5180 an einem ESP32 (LOLIN32 Lite) mit **Akku**, der seine Tags per **Bluetooth** an die Box meldet. Er braucht **kein Kabel zur Box** und kein Pairing: Der Leser sendet bei jedem Tag eine kurze, signierte Bluetooth-Meldung, und ein kleiner Dienst auf der Box (die **Brücke**) hört sie.

Bauanleitung, Verdrahtung, Firmware und Brücke stehen im Ordner `tools/ble-reader/` des Projekts (`README.md`).

## Einrichten

1. Den Leser nach der Anleitung bauen und die Firmware mit einem eigenen Schlüssel (`SHARED_KEY`) aufspielen.
2. Die Brücke auf der Box installieren (`sh install.sh`) und denselben Schlüssel in `/etc/mupi-ble-nfc.key` eintragen. Für **„Album nur solange der Tag aufliegt“** den Dienst mit `--output socket` starten (siehe unten).
3. Bei **Typ** **BLE-Leser (ESP32)** wählen. Die Karte **Zustand** zeigt bei **Gerät** „BLE-Leser“, sobald die Brücke läuft.

## Zwei Betriebsarten

| | **Einmalig** | **Nur solange der Tag aufliegt** |
|---|---|---|
| Firmware | `PRESENCE_MODE 0` | `PRESENCE_MODE 1` |
| Brücke | ohne Argument: eine virtuelle USB-Tastatur „MuPi BLE NFC“ | `--output socket` |
| **Typ** in der Extension | **USB Reader 1**, Gerätename „MuPi BLE NFC“ | **BLE-Leser (ESP32)** |
| Tag weg | wird nicht gemeldet, die Wiedergabe läuft weiter | **Beim Abnehmen** (Pausieren, Stoppen) wirkt wie bei einem PN5180 |
| Akku | schont ihn am meisten | solange ein Tag aufliegt, schaut der Leser öfter nach und meldet sich regelmäßig |

Beide Seiten müssen zusammenpassen: Mit dem Typ **BLE-Leser** und der Einmal-Firmware kommt nie ein „Tag weg“. Mit der Presence-Firmware und der Tastatur-Brücke wird das Abnehmen ignoriert.

## Was ein BLE-Leser anders macht

- Die **Nummer** des Tags ist seine UID, **genauso wie bei einem PN5180** (große Hexadezimalzahl). Ein Tag, den du schon am PN5180 zugeordnet hast, funktioniert also auch am BLE-Leser mit dem Typ **BLE-Leser**. An der Tastatur-Brücke (Typ **USB Reader 1**) hat er dieselbe Nummer, aber die Art `HID`.
- Meldet die Brücke 25 Sekunden lang nichts von einem aufliegenden Tag (Leser ausgeschaltet, außer Reichweite), gilt er als abgenommen.
- Läuft die Brücke nicht, steht in der Karte **Zustand** ein Hinweis; die Extension versucht es von selbst wieder.
- Ein Tag, der liegen bleibt, startet das Medium nur einmal; er muss erst abgenommen werden, bevor er wieder zählt.
- Den **Akkustand** zeigt der Leser selbst an einer LED (Taster kurz drücken). Er steht außerdem in `/run/mupi-ble-nfc.json` auf der Box.
