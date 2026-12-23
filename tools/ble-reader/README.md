# PN5180 als Bluetooth-NFC-Leser für die MuPiBox (LOLIN32 Lite, Akku)

## Das Konzept in 6 Sätzen

1. Der ESP32 schläft (Light Sleep) und schaut alle 0,8 s kurz nach einem Tag. Dafür schaltet er den 5-V-Aufwärtswandler ein, resettet den PN5180, fragt, und schaltet alles wieder aus.
2. Wird ein Tag gefunden, sendet er **eine signierte BLE-Ankündigung** (Advertising, 1,5 s) mit UID und Akkustand. **Es gibt keine Verbindung und kein Pairing.**
3. Auf der Box läuft eine kleine Brücke (`pi/mupi-ble-nfc-bridge.py`). Sie hört die Ankündigung, prüft die Signatur und „tippt“ die UID auf einer virtuellen USB-Tastatur.
4. Die NFC-Extension liest diese Tastatur wie jeden USB-Leser (Lesertyp **HID**). Die Extension bleibt unverändert.
5. Ein Tag, der auf dem Leser liegen bleibt, wird nur einmal gemeldet. Er muss erst weggenommen werden. Ob das Wegnehmen selbst gemeldet wird, wählst du (siehe nächster Abschnitt).
6. Der Taster zeigt den Akkustand auf der LED. Hält man ihn länger, sendet der Leser einen Testtag, damit man die Funkstrecke prüfen kann.

### Warum nicht „Bluetooth-Tastatur mit Pairing“?

Das wäre mein erster Gedanke gewesen, und deshalb hast du den Taster vermutlich so eingeplant. Es passt aber schlecht zur Extension:

- Der Treiber (`usbreader.py`) öffnet das Eingabegerät beim Start. Gibt es das Gerät nicht, beendet er sich, und der Runner startet ihn mit wachsendem Abstand bis **60 s** neu (`runner.js`).
- Ein sparsamer BLE-Leser verbindet erst, wenn ein Tag da ist. Das Gerät erscheint also erst dann. Der erste Tag dauert mehrere Sekunden und die Ziffern landen im Display-Browser, solange niemand das Gerät belegt hat.
- Eine dauerhaft gehaltene BLE-Verbindung kostet mit dem Arduino-Core deutlich mehr Strom, weil sich der Controller dabei nicht schlafen legt.

Mit Advertising entfällt das alles: kein Pairing, keine Wartezeit auf die Verbindung, kein Verbindungsstrom. Die virtuelle Tastatur existiert auf der Box dauerhaft.

Ein Taster zum „Verbinden“ ist deshalb nicht nötig. Der Schutz gegen fremde Sender ist der gemeinsame Schlüssel (`SHARED_KEY`).

---

## Zwei Betriebsarten: Album nur bei aufliegendem Tag, oder einmal starten

| | **Einmalig** (wie bisher) | **Nur solange der Tag aufliegt** |
|---|---|---|
| Firmware (`config.h`) | `PRESENCE_MODE 0` | `PRESENCE_MODE 1` |
| Brücke (`mupi-ble-nfc-bridge.service`) | `--output keyboard` | `--output socket` |
| Extension | Leser „USB Reader 1“, Gerätename „MuPi BLE NFC“. Funktioniert **heute schon unverändert** | Lesertyp „BLE-Leser“ plus Einstellung „Beim Wegnehmen“ = Pause oder Stopp. **Braucht eine kleine Erweiterung der Extension** (siehe unten) |
| Tag weg | nichts passiert, das Album spielt weiter | Pause oder Stopp, wie beim direkt angeschlossenen PN5180 |
| Akku | wie oben geschätzt | zusätzlich: solange ein Tag aufliegt, schaut der Leser alle 0,5 s nach und sendet alle 10 s ein Lebenszeichen, grob 15–25 mA mehr |

Wie die Anwesenheit erkannt wird: Nimmt man den Tag weg, sieht der ESP32 ihn 2 Abfragen lang nicht mehr (ein einzelner Fehlgriff ist kein Wegnehmen) und sendet „Tag weg“. Geht diese Meldung verloren oder fällt der Leser aus, nimmt die Brücke nach 25 s ohne Lebenszeichen an, dass der Tag weg ist. Ab Wegnehmen bis Pause vergehen etwa 1–1,5 s.

**Die beiden Betriebsarten dürfen nicht gemischt werden:** Mit `--output socket` und Einmal-Firmware gibt es nie ein „Tag weg“, die Einstellung „Beim Wegnehmen“ bleibt wirkungslos. Mit Presence-Firmware und `--output keyboard` wird das Wegnehmen ignoriert.

Zum Umschalten: in `config.h` ändern und neu flashen, und in der Datei `mupi-ble-nfc-bridge.service` bei `ExecStart` `--output socket` anhängen (dann `systemctl daemon-reload && systemctl restart mupi-ble-nfc-bridge`).

### Was die Extension dafür braucht (noch nicht eingebaut)

Die Extension reicht „Tag weg“ nur von Lesern weiter, die nicht als USB-Leser gelten. Dafür ist ein neuer Lesertyp „BLE-Leser“ nötig: Eintrag in `logic.js` (Liste der Leser, Treiberdatei), Auswahl in der `manifest.json` und in der Einstellungsseite, Tests. Der Treiber dafür liegt schon fertig in `pi/blereader.py`: Er spricht dasselbe JSON-Zeilenformat wie `pn5180.py` (`tag`, `gone`).

---

## Bauteile

| Teil | Hinweis |
|---|---|
| LOLIN32 Lite V1.0 | ESP32, JST-PH2-Akkubuchse, Lader ca. 500 mA |
| PN5180-Modul | das aus deinem Fritzing-Ordner |
| LiPo 3,7 V, 1000–2000 mAh, **mit Schutzschaltung** | der Lite hat keinen Tiefentladeschutz, die Firmware schaltet bei 3,30 V ab, aber eine geschützte Zelle ist Pflicht |
| **5-V-Aufwärtswandler mit EN/SHDN-Pin**, ≥ 300 mA | z. B. Pololu U1V11F5 oder S7V8F5, oder ein TPS61023-Modul. **Keine** billigen MT3608-Module: kein Enable-Pin und mehrere mA Ruhestrom |
| 2 × 220 kΩ, 1 × 100 nF | Spannungsteiler für die Akkumessung |
| 2 × 100 kΩ | Pull-down an EN und RST (halten beides im Schlaf auf „aus“) |
| 100 µF Elko | direkt an den 5-V-Eingang des PN5180 (der HF-Strom kommt in Stößen) |
| Taster | schließt gegen GND |
| 1 rote + 1 grüne LED, 2 × 1 kΩ | Akku-Anzeige |

---

## Verdrahtung

### PN5180 ↔ LOLIN32 Lite

| PN5180-Pin | Ziel | Anmerkung |
|---|---|---|
| +5V | Ausgang des Aufwärtswandlers (5 V) | 100 µF gegen GND direkt am Pin |
| +3.3V | **3V3** des LOLIN32 | |
| GND | GND | alle Massen gemeinsam (Wandler, ESP32, PN5180, Akku −) |
| NSS | **GPIO 5** | |
| MOSI | **GPIO 23** | |
| MISO | **GPIO 19** | |
| SCK | **GPIO 18** | |
| BUSY | **GPIO 4** | |
| RST | **GPIO 26** | zusätzlich 100 kΩ gegen GND |
| GPIO, IRQ, AUX, REQ | frei lassen | IRQ ist später für LPCD vorgesehen (siehe unten) |

### Strom

```
                 ┌──────────────────────────────────────────────┐
LiPo 3,7 V  (+) ─┼─► JST des LOLIN32 Lite  (Lader + 3V3-Regler)  │
             (+) ─┼─► Y-Kabel / zweiter Draht am JST-Plus ─► VIN des Aufwärtswandlers
             (+) ─┼─► 220 kΩ ──┬── GPIO 34
                  │            ├── 220 kΩ ── GND      100 nF GPIO34 ── GND
LiPo         (−) ─┴─► GND (alles)

Aufwärtswandler:  VIN ◄ Akku+        GND ◄ GND
                  EN  ◄ GPIO 27  (+ 100 kΩ gegen GND)
                  5V OUT ─► PN5180 +5V   (+ 100 µF)
```

Der Akku wird am JST-Stecker abgezweigt (Y-Kabel oder zweiter Draht an Plus und Minus). Auf den Pins des Boards liegt der Akku nicht heraus.

### Taster, LEDs, Akkumessung

| Teil | Pin |
|---|---|
| Taster | **GPIO 32** ↔ GND (interner Pull-up) |
| LED grün | **GPIO 21** → 1 kΩ → LED → GND |
| LED rot | **GPIO 13** → 1 kΩ → LED → GND |
| Akku-Teiler | Akku+ → 220 kΩ → **GPIO 34** → 220 kΩ → GND, 100 nF von GPIO 34 nach GND |
| blaue LED auf dem Board | GPIO 22 (schon verbaut): leuchtet, während ein Tag gesendet wird |

Die Pin-Nummern sind für das LOLIN32 Lite so gewählt, dass keine Strapping-Pins (0, 2, 12, 15) und keine Pins nur für Eingang (außer GPIO 34 für den ADC) belegt sind. Prüfe sie trotzdem gegen den Aufdruck deiner Platine.

### Was die LED zeigt (Taster kurz drücken)

| Anzeige | Akku |
|---|---|
| grün | über 3,90 V (ca. 60 % und mehr) |
| grün + rot (orange) | 3,70–3,90 V |
| rot | 3,50–3,70 V |
| rot blinkt 5× | unter 3,50 V: bald laden. Unter 3,30 V geht der Leser schlafen und wacht erst per Taster wieder auf |
| grün/rot im Wechsel | kein Akku erkannt (nur USB) |

Der Akkustand geht außerdem bei jedem Tag mit zur Box (Prozent im Log und in `/run/mupi-ble-nfc.json`). Ist der Akku unter 3,50 V, blinkt die rote LED zweimal bei jedem Tag.

---

## Stromverbrauch (Schätzung, nicht gemessen)

- Schlaf zwischen den Abfragen: das Board selbst braucht im Light Sleep grob 1–2 mA (Regler und Lader).
- Eine Abfrage dauert etwa 40–60 ms bei ca. 100–150 mA (PN5180 mit HF-Feld).
- Bei 800 ms Abstand ergibt das im Mittel **grob 5–10 mA**, also bei 1000 mAh etwa **4–8 Tage**.

Das ist eine Größenordnung, kein Versprechen. Miss mit einem Multimeter in Reihe zum Akku. Stellschrauben in `config.h`:

- `POLL_ISO15693 0`, wenn du nur NTAG/MIFARE benutzt: halbiert den Aufwand pro Abfrage.
- `POLL_MS` 1500: halbiert den Mittelwert, dafür fast 1,5 s Wartezeit, bis ein Tag erkannt wird.
- Für Monate statt Tage braucht es **LPCD** (Low Power Card Detection): der PN5180 erkennt dann selbst ein Tag und weckt den ESP32 über seinen IRQ-Pin (dafür IRQ an einen RTC-Pin wie GPIO 33 legen). Die verwendete Bibliothek bringt das nicht mit, es müsste eigener Code und eine Kalibrierung auf deine Antenne dazu.

Sinnvoll vor der ersten Messung: mit dem Multimeter prüfen, ob der PN5180 bei abgeschaltetem 5-V-Wandler und RST = LOW wirklich nur Mikroampere zieht (seine 3,3-V-Seite hängt immer am ESP32). Wenn nicht, schaltest du die 3,3-V-Leitung mit einem P-MOSFET (z. B. AO3401) über einen weiteren Pin.

---

## Aufbau Schritt für Schritt

### 1. Firmware flashen

1. Arduino IDE 2.x, Boardpaket „esp32 by Espressif“ (2.0.x oder 3.x).
2. Bibliothek installieren: **„PN5180 Library“ von Andreas Trappmann** (1.8.x). Die BLE-Bibliothek ist im Boardpaket enthalten.
3. Board: **WEMOS LOLIN32 Lite**, Partition Scheme: **Huge APP**.
4. Schlüssel erzeugen und in `firmware/PN5180_BLE_Reader/config.h` bei `SHARED_KEY` eintragen:

```powershell
python -c "import secrets; print(secrets.token_hex(16))"
```

5. Sketch `PN5180_BLE_Reader.ino` hochladen.
6. Beim ersten Test `DEBUG_SERIAL 1` setzen und `VBAT_CAL` so einstellen, dass die Anzeige mit dem Multimeter übereinstimmt. Danach wieder auf 0.

> **Nicht getestet:** Ich habe weder die Firmware kompiliert noch an echter Hardware geprüft. Nur die Payload-Logik der Pi-Seite ist per Selbsttest geprüft. Plane den ersten Aufbau auf dem Steckbrett mit USB-Versorgung (Akku noch nicht angeschlossen), bevor du alles verlötest.

### 2. Brücke auf der Box installieren

Ordner `pi/` auf die Box kopieren (für die Anwesenheits-Betriebsart wird `blereader.py` später in den Ordner der Extension gelegt) (z. B. per `tar` über ssh), dann als root:

```sh
python3 -c "import secrets; print(secrets.token_hex(16))"   # oder den Schlüssel aus config.h nehmen
echo "<derselbe Schlüssel wie SHARED_KEY>" > /etc/mupi-ble-nfc.key
chmod 600 /etc/mupi-ble-nfc.key
sh install.sh
journalctl -u mupi-ble-nfc-bridge -f
```

Die Zeilenenden der Dateien sind LF. Wenn sie über Windows/Git laufen, vorher `\r` entfernen.

### 3. Extension einstellen

NFC-Extension → Leser: **USB Reader 1** (`hid`), Gerätename: **MuPi BLE NFC**.
Prüfen, ob das Gerät da ist:

```sh
grep -A4 "MuPi BLE NFC" /proc/bus/input/devices
```

### 4. Funkstrecke testen

Taster am Leser gedrückt halten, bis die LED durch ist und die blaue LED leuchtet. Der Leser sendet den Testtag `DEADBEEF`. Im Log der Brücke steht dann `tag DEADBEEF …`, und die Extension meldet ein unbekanntes Tag. Danach einen echten Tag auflegen.

---

## Grenzen und offene Punkte

- **Reichweite:** BLE-Advertising reicht normalerweise 5–10 m frei, durch Wände weniger. Der Leser sollte nicht in einem Metallgehäuse neben dem PN5180-Feld sitzen: Die Antenne des ESP32 mit Abstand zur PN5180-Spule und ohne Metall davor platzieren.
- **Sicherheit:** Die 4-Byte-Signatur schützt gegen fremde Sender, nicht gegen das Mitschneiden und Wiederholen einer echten Ankündigung. Für eine Kinder-Musikbox ist das ausreichend.
- **Latenz:** ca. 0,4 s Abfrageintervall im Mittel + 0,3 s BLE-Start + Empfang: rechne mit etwa 1 s vom Auflegen bis zum Start.
- **Funk-Konflikt:** Das Scannen läuft mit 30 % Last, damit ein Bluetooth-Lautsprecher an der Box ungestört bleibt. Bitte mit laufender Musik testen.
- **Mehrere Leser** an einer Box: Jeder braucht den gleichen Schlüssel. Sie sind auf der Box nicht unterscheidbar (es gibt nur eine virtuelle Tastatur).
