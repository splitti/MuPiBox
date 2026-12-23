# NFC: Ansluta BLE-läsaren (ESP32 med PN5180)

**BLE-läsaren** är en PN5180 på en ESP32 (LOLIN32 Lite) med **batteri**, som meddelar sina taggar till boxen via **Bluetooth**. Den behöver **ingen kabel till boxen** och ingen parkoppling: vid varje tagg skickar läsaren ett kort, signerat Bluetooth-meddelande, och en liten tjänst på boxen (**bryggan**) lyssnar efter det.

Bygganvisning, kopplingsschema, firmware och brygga finns i projektets mapp `tools/ble-reader/` (`README.md`).

## Ställa in

1. Bygg läsaren enligt anvisningen och lägg in firmware med en egen nyckel (`SHARED_KEY`).
2. Installera bryggan på boxen (`sh install.sh`) och skriv samma nyckel i `/etc/mupi-ble-nfc.key`. För **"album bara så länge taggen ligger på"** startas tjänsten med `--output socket` (se nedan).
3. Välj **BLE-Leser (ESP32)** som **Typ**. Kortet **Zustand** visar "BLE-Leser" vid **Gerät** så snart bryggan körs.

## Två lägen

| | **Engångs** | **Bara så länge taggen ligger på** |
|---|---|---|
| Firmware | `PRESENCE_MODE 0` | `PRESENCE_MODE 1` |
| Brygga | utan argument: ett virtuellt USB-tangentbord "MuPi BLE NFC" | `--output socket` |
| **Typ** i tillägget | **USB Reader 1**, enhetsnamn "MuPi BLE NFC" | **BLE-Leser (ESP32)** |
| Tagg borttagen | rapporteras inte, uppspelningen fortsätter | **Vid borttagning** (pausa, stoppa) fungerar som med en PN5180 |
| Batteri | snålast | så länge en tagg ligger på tittar läsaren oftare och hör av sig regelbundet |

Båda sidorna måste passa ihop: med typen **BLE-Leser** och engångsfirmware kommer aldrig något "tagg borta". Med närvarofirmware och tangentbordsbryggan ignoreras borttagningen.

## Vad en BLE-läsare gör annorlunda

- Taggens **nummer** är dess UID, **precis som med en PN5180** (ett långt hexadecimalt tal). En tagg som du redan kopplat på PN5180 fungerar alltså även på BLE-läsaren med typen **BLE-Leser**. Vid tangentbordsbryggan (typ **USB Reader 1**) har den samma nummer men slaget `HID`.
- Hör bryggan inget om en tagg som ligger på läsaren på 25 sekunder (läsaren avstängd, utom räckhåll) räknas taggen som borttagen.
- Körs inte bryggan visar kortet **Zustand** en ledtråd; tillägget försöker igen av sig självt.
- En tagg som ligger kvar startar sitt medium bara en gång; den måste tas bort innan den räknas igen.
- Läsaren visar **batterinivån** själv på en lysdiod (tryck kort på knappen). Den finns också i `/run/mupi-ble-nfc.json` på boxen.
