# Bluetooth remote control

![The Bluetooth remote control and its keys: louder, quieter, next, previous, play/pause and the light ring](fernbedienung-tasten.jpg)

The extension **Bluetooth remote control** lets a small **Bluetooth remote control** steer the box: play/pause, next and previous track, louder and quieter. It sets up an access rule for input devices on the box and needs no accessories other than the remote.

## What you need

- the extension, [installed](installieren.md) under **Settings › System › Extensions**
- Bluetooth on the box ([Bluetooth](../hardware/bluetooth.md))
- a Bluetooth remote with **media keys**: play/pause, next, previous, louder, quieter. A small media remote that reports itself as “C10” is tested. A selfie trigger with a single key can only do one action.

## Pairing the remote

Pairing is needed only once. It works as with headphones:

1. Put the remote into **pairing mode** (usually hold a key for a while; often a light blinks).
2. In the app, tap **Search** at **Pair new device**. The cards for it are on the extension's own page, and the same ones under **Settings › Audio › Bluetooth**.
3. Tap **Pair** next to the remote. It then appears under **Paired devices**.

The search also finds **Bluetooth Low Energy** devices, which most remotes are. If it does not find your remote although it is in pairing mode, the box does not have the new search yet (it then finds only classic Bluetooth devices): update the box.

After that the remote connects **by itself** as soon as you press a key, also after the box has been restarted. Many models switch themselves off after a while; the first key press usually works even then. If it does not react right after the extension was installed, switch the remote off and on once (or restart the box).

## What the keys do

| Key | Action |
| --- | --- |
| **Play/Pause** | start or stop playback |
| **Next track** | to the next track |
| **Previous track** | to the previous track |
| **Louder** | raise the volume of the box by one step |
| **Quieter** | lower the volume of the box by one step |

- One volume step is **5 %** (adjustable from 1 to 10 %). If you hold the key, the step repeats, provided the remote sends that.
- If a **phone** is streaming over [Phone stream](handy-stream.md) and is playing, play/pause, next and previous go **to the phone**. A paused phone starts again with play/pause as long as the box itself plays nothing. Otherwise the keys steer the box's player. Louder and quieter always change the volume of the box.
- Other keys of the remote (for example a photo trigger) do nothing.
- The extension takes the remote for itself: its keys do not reach the browser on the display.

## Settings

The settings are in the details of the card under **Settings › System › Extensions**:

| Setting | Effect |
| --- | --- |
| **Key Play/Pause**, **Next track**, **Previous track**, **Louder**, **Quieter** | what the key does: **No action**, **Play/Pause**, **Next track**, **Previous track**, **Start over**, **Louder**, **Quieter**, **30 seconds forward**, **30 seconds back** or **Stop** |
| **Volume per key press** | 1, 2, 3, 5 or 10 % |
| **Name of the remote** | leave empty: the extension recognises a Bluetooth remote by itself. That is a Bluetooth device with media keys but without letter keys. A **Bluetooth keyboard** is not taken that way. If your remote has letter keys or is not recognised, enter a part of its name (for example `C10`) |

A change takes effect at once.

The card also shows the **status**: which remote is connected and which key was pressed last. That shows you whether the keys arrive.

## If something does not work

- **The status line says “None connected”:** press a key so that it connects. If it is not under **Paired devices**, pair it again.
- **Louder and quieter work, but not next and previous:** check where something is playing. If a phone plays over Phone stream, it must be connected and playing. If the box itself plays, the album needs more than one track.
- **The remote is not found:** it is probably not in pairing mode, or the box does not have the new search yet (see above).
