# NFC: Connecting the BLE reader (ESP32 with PN5180)

The **BLE reader** is a PN5180 on an ESP32 (LOLIN32 Lite) running on a **battery**, which tells the box about its tags by **Bluetooth**. It needs **no cable to the box** and no pairing: for each tag the reader sends one short, signed Bluetooth message, and a small service on the box (the **bridge**) listens for it.

The build instructions, wiring, firmware and bridge are in the folder `tools/ble-reader/` of the project (`README.md`).

## Setting up

1. Build the reader as described and flash the firmware with a key of your own (`SHARED_KEY`).
2. Install the bridge on the box (`sh install.sh`) and put the same key into `/etc/mupi-ble-nfc.key`. For **"album only while the tag lies on the reader"** start the service with `--output socket` (see below).
3. Choose **BLE-Leser (ESP32)** as the **Type**. The **Zustand** card shows "BLE-Leser" next to **Gerät** as soon as the bridge runs.

## Two modes

| | **One-shot** | **Only while the tag lies there** |
|---|---|---|
| Firmware | `PRESENCE_MODE 0` | `PRESENCE_MODE 1` |
| Bridge | no argument: a virtual USB keyboard "MuPi BLE NFC" | `--output socket` |
| **Type** in the extension | **USB Reader 1**, device name "MuPi BLE NFC" | **BLE-Leser (ESP32)** |
| Tag taken away | not reported, playback goes on | **On removal** (pause, stop) works as with a PN5180 |
| Battery | the most gentle | while a tag lies there, the reader looks more often and reports regularly |

Both sides have to match: with the type **BLE-Leser** and the one-shot firmware there is never a "tag gone". With the presence firmware and the keyboard bridge, taking the tag away is ignored.

## What a BLE reader does differently

- The **number** of the tag is its UID, **just as with a PN5180** (a long hexadecimal number). A tag you have already assigned at the PN5180 works at the BLE reader with the type **BLE-Leser** too. At the keyboard bridge (type **USB Reader 1**) it has the same number, but the kind `HID`.
- If the bridge hears nothing of a tag that lies on the reader for 25 seconds (reader switched off, out of range), the tag counts as taken away.
- If the bridge is not running, the **Zustand** card shows a hint; the extension tries again by itself.
- A tag that stays there starts its medium only once; it has to be taken away before it counts again.
- The reader shows the **battery level** itself on an LED (press the button briefly). It is also in `/run/mupi-ble-nfc.json` on the box.
