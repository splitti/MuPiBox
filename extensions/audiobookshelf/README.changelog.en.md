# Changes of the Audiobookshelf extension

[Deutsch](README.changelog.md) · [Guide](README.en.md)

## Features

This is what the extension does with 1.5.0. Points marked **new in 1.5.0** or **changed in 1.5.0** come with 1.5.0. Without them, the list is the feature set of 1.4.0.

### Connection and sign-in (parents' app)

- **An extension with its own page** in the app, under Settings › Extensions › Audiobookshelf.
- **Everything on one page, no pop-up.** Every field shows an example.
- **Server address** with its own "Save" button. The box checks it right away and shows the result: connected with the version, not reachable, or certificate invalid. `http://` is allowed, self-signed certificates only with a switch.
- **Home network (Wi-Fi name), optional:** With a home network the box connects only there, without one wherever it is online. Outside the home network there is no error, only a note in the log.
- **Three ways to sign in:** user name and password, API key, or OIDC. One account per box, even if every family member has one. The password is never stored.
- **Signing in with a user name in two steps:** the name first, then the password, with "Other user name" to go back. **New in 1.5.0**. Before, both fields stood side by side in one form, out of line.
- **OIDC:** The sign-in address is on the page and is copied. Way 1: the browser comes back to the box by itself. Way 2: the address from the browser is pasted. **Changed in 1.5.0:** pasting is a step of its own, and OIDC is marked "experimental" because it has not been tested on a real server yet.
- **An account without the "Download" permission works:** signing in succeeds, and the app warns "The right to download is missing". **New in 1.5.0**.
- **"Sign in again"** when the sign-in has expired or been revoked.
- **Status on the page:** connection, sign-in, number of audiobooks, libraries, downloads and progress waiting for the server.
- **"Delete all data":** signs out and clears the sign-in, covers, progress and settings. Downloaded audiobooks stay. Meant for before removing the extension or handing the box on.

### Library on the display

- **One tab per audiobook library** of the server, in the server's order. Titles, covers and progress come from the server.
- **Looks like the box:** the box's header with all tabs and the player status stays. The covers run in the box's carousel, in every view set in the app: Cover Flow, stage, or several side by side.
- **Series as folders**, with the books in series order.
- **Started books** have a progress bar, **finished ones** a check mark.
- **All titles without restrictions**, except with the tag filter.
- **Tags as a checklist:** the app shows the tags that exist on the server. With tags ticked, the display shows only books with at least one of them. Nobody has to type a tag anymore. A tag from 1.4.0 is already ticked. **New in 1.5.0** (replaces the previous text field). The hint "tags, not genres" is right next to it.
- **Books on the box come first** and are always shown and played locally.
- **Server gone:** the tabs disappear and come back by themselves. On Wi-Fi the box then checks every 15 seconds for ten minutes, after that once a minute. Downloaded books stay in the audiobook area.

### Listening

- **Streaming:** a tap on a book plays it through the box's player, chapters are the tracks.
- **Progress on the server:** the box reports it every 30 seconds, on pause, on stop and at the end. Without a connection it keeps it and sends it later. Whoever listened last wins.
- **Kept progress survives a new sign-in** with the same account on the same server. With another account or server the box drops it.
- **Play time and quiet times** of the box apply as for any album.
- **Home Assistant, MQTT and other controls** work as for any title of the box: play, pause, stop, next, previous, seek, volume, and showing book, chapter and position.
- **Downloaded books started another way** (for example from Home Assistant) jump to the place last listened to. The beginning of the book does not overwrite the progress on the server.

### Downloading and deleting

- **Downloading on the display** with the arrow at the top right of the cover, and in the app with a tick in the list. A ring shows the progress.
- **No arrow without the permission:** if the account lacks the "Download" permission, the display shows no arrows. **New in 1.5.0**.
- **Stored by series:** `audiobook/<series>/<number> - <title>`, without a series `<title>/<title>`, with the cover. Older downloads stay where they are.
- **Safe:** free space is checked first, progress is shown, nothing half-done is left after an abort. Only formats the box plays, so no m4b. A book that is already on the box is not loaded again.
- **Automatic download by tag:** books with the tags ticked here are loaded by the box by itself, also books that get the tag on the server later. A book deleted in the app is not loaded again. A manual download goes first. **New in 1.5.0**.
- **The box stays on while downloading:** the automatic shutdown after idle time waits until no download is loading or waiting. **New in 1.5.0**. For now through the signal of the photos, from 1.6.0 through a function of the box itself.
- **Deleting only in the app**, not on the display, and only the copy on the box, never the book on the server.

### Guide

- Guide in German and English, split into the parents' app and the box's display, with the limits of use, all error cases and what to do and the advice to give the box an account of its own.

## Versions

### 1.5.0 (in preparation)

- **New: automatic download by tag**.
- **New: the box stays on while downloading**, the shutdown after idle time waits.
- **New: tags as a checklist**, several possible, from the server's tags. The previous tag is taken over.
- **New: signing in without the "Download" permission** with a warning in the app, and then no download arrows on the display.
- **Changed: signing in in steps with one field each**, for user name and for OIDC. Before, the fields stood side by side, out of line.
- **Changed: OIDC is marked "experimental"** because it has not been tested on a real server yet.
- The sign-in and the previous tag are kept on the update from 1.4.0.

### 1.4.0

First published version (pull request to the MuPiBox). The earlier versions 1.0.0 to 1.3.0 were development stages; their content is part of this one.

- **Connection:** server address with "Save" and an immediate check, `http://` and self-signed certificates if wanted, optionally a home network as a Wi-Fi name.
- **Signing in three ways:** user name and password, API key or OIDC, one account per box. Everything on one page without a pop-up, with examples at every field, the OIDC sign-in address to copy, "Sign in again" when the sign-in has expired.
- **Library on the display:** one tab per audiobook library with the box's header and its carousel in every view set. Series as folders, progress and check marks from the server, optional tag filter.
- **Listening:** streaming through the box's player, progress on the server, also sent later after a time without a connection, also after a new sign-in with the same account. Play time and quiet times apply. After listening, the display goes back to the same book.
- **Home Assistant and other controls** work as for any title of the box. Downloaded books started from there begin at the place last listened to.
- **Downloading** on the display with the arrow on the cover and in the app, stored by series, safe and without duplicates. **Deleting** only in the app and only the copy on the box. Books on the box come first.
- **Server gone:** the tabs disappear and soon come back by themselves.
- **"Delete all data"** before removing the extension or handing the box on.
- **Error messages and guide** in German and English.
