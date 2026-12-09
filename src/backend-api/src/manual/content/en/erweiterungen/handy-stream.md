# Phone stream

The extension **Phone stream** lets a **phone, tablet or laptop** play its music through the speaker of the box: over Bluetooth, without a cable. As long as the device is connected, the display shows the tab **Handy** (Phone) at the top.

## What you need

- the extension, [installed](installieren.md) under **Settings › System › Extensions**
- Bluetooth on the box (the Raspberry Pi 4 and 5 have it built in)

The box keeps its behaviour for Bluetooth headphones ([Bluetooth](../hardware/bluetooth.md)): the phone is a **sender**, the headphones a **receiver**; both can be connected at the same time.

## Pairing the phone

Pairing is needed only once; after that the phone connects by itself as soon as it is near.

1. Open **Settings › Handy-Stream** and tap **Handy koppeln** (pair phone). Or use a button of the box that you gave the action **(Handy-Stream) Handy koppeln** ([Buttons & GPIO Input](buttons.md)); the box then says "Bluetooth is ready".
2. The box is now visible for one, two or five minutes (**Pairing: visible for**, in the settings of the extension).
3. On the phone, choose the box in the Bluetooth settings (it is named like the **network name** of the box).

As soon as the phone is paired, the box closes again; the card **Verbindung** (connection) shows the state.

## Listening to the phone

Start any music or video on the phone: the sound comes from the speaker of the box. The display shows the tab **Handy**. A tap on it opens a page that looks like the player page of any album (in the themes with the new look, that is all km themes and Coverflow; album or show and title at the top, as with the other albums, and with the round control of the extension **Media control** when it is on): the **cover**, title, artist and album, the **progress**, the keys **Previous**, **Play/Pause** and **Next** (they control the phone) and the **volume** of the box with **+** and **−**. A phone sends no cover over Bluetooth: the box therefore looks it up at Apple (iTunes), for audiobooks, radio plays and podcasts if need be at Sveriges Radio and the ARD Audiothek, sending artist and album (can be switched off with **Search cover on the internet**, and the sources can be reordered or switched off one by one). Winding and choosing a place in the track do not work over Bluetooth: the apps on the phone ignore the wind keys. Use the phone itself for that. The volume is that of the box, as for everything it plays; both are shown, e.g. “Box 83 % · Phone 48 %” (one number when they are equal); **+** and **−** change the phone's volume (the slider on the phone moves along). While the page **Handy** is open, the volume of the box and the slider on the phone are kept equal: on opening, the phone takes the value of the box, then each one makes the other follow (30 % on the box → 30 % on the phone; 80 % on the phone → 80 % on the box). The box cancels the dampening with which the phone turns its sound down by its slider: it is as loud as everything else the box plays at that volume. When you close the page, both stay as they are.

**Shuffle** and **Repeat** (all, one track, off) are keys below the track keys, on the media control too; they show what is set on the phone and change it there. They appear only when the phone reports these settings.

A button on the bottom edge of the cover shows the number of tracks (for example "3 / 12"): it opens the phone's **queue** in a window of its own, built like the track list of an album; a tap on a track plays it on the phone, **Close** goes back. The button appears only when the box can read the list: that works with an Android phone and a **patched Bluetooth service** (`tools/bluez-browse` in the source: `sudo bash install.sh`; undo with `--remove`). Without it the page is as above, just without the list.

If the box itself was playing, it pauses its playback as soon as the phone starts (the place is kept). The option **Pause the box when the phone plays** turns that off; you then hear both mixed. Set the volume on the phone and on the box.

The same the other way round: if the phone plays and you start an album on the box, the **phone is paused** (it stays connected). The option **Pause the phone when the box plays** turns that off.

When the phone moves away or Bluetooth is switched off, the tab disappears.

## Settings

| Setting | Effect |
| --- | --- |
| **Pause the box when the phone plays** | the box's own playback is paused as soon as the phone starts |
| **Pause the phone when the box plays** | when an album starts on the box while the phone plays, the phone is paused |
| **Search cover on the internet** | main switch: the box asks the internet for the cover of what is playing (artist, album and title go to the sources below). Off: a phone symbol instead of the cover |
| **Order of the sources** | drag by the handle; the top source is asked first, the first one with a hit wins |
| **Apple (iTunes)**, **Sveriges Radio**, **ARD Audiothek** | each source can be switched off on its own. Apple knows music, Sveriges Radio the shows and episodes of Swedish radio, the ARD Audiothek podcasts, audiobooks and radio plays of the ARD (also from BR, NDR, WDR, SWR, HR, MDR, rbb and Deutschlandfunk) |
| **Own source** | one source of your own made of four fields: name, address of the search (with `{artist}`, `{album}` or `{title}`), path to the picture in the JSON answer (e.g. `results.0.image`) and server of the pictures. It appears as “Own source” in the order; if the fields are empty, it does not count. Strict rules apply (`https://` only, no name of the home network, pictures only from the given server) |
| **Pairing: visible for** | how long the box is visible to new devices after the button (or the pairing button) |

How the cover searches are built, how to try out the path to the picture and the allowed picture address of a source, and how to add a new source is described on the page [Phone stream: cover search](handy-stream-cover.md).
