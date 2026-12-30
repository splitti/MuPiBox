# Changes of the Audiobookshelf extension

[Deutsch](README.changelog.md) · [Guide](README.en.md)

The numbers in brackets (FA = functional, NFA = non-functional requirement) refer to the project's requirements. They trace every point back to its requirement, its tests and the hand test.

## Features

This is what the extension does with 1.5.0. Points marked **new in 1.5.0** or **changed in 1.5.0** come with 1.5.0. Without them, the list is the feature set of 1.4.0.

### Connection and sign-in (parents' app)

- **An extension with its own page** in the app, under Settings › Extensions › Audiobookshelf (FA-001, FA-013, FA-019).
- **Everything on one page, no pop-up.** Every field shows an example (FA-032).
- **Server address** with its own "Save" button. The box checks it right away and shows the result: connected with the version, not reachable, or certificate invalid (FA-033). `http://` is allowed, self-signed certificates only with a switch (FA-031).
- **Home network (Wi-Fi name), optional:** With a home network the box connects only there, without one wherever it is online (FA-002, FA-003). Outside the home network there is no error, only a note in the log (FA-018).
- **Three ways to sign in:** user name and password, API key, or OIDC (FA-004, FA-021). One account per box, even if every family member has one (FA-020). The password is never stored.
- **Signing in with a user name in two steps:** the name first, then the password, with "Other user name" to go back. **New in 1.5.0** (FA-032). Before, both fields stood side by side in one form, out of line.
- **OIDC:** The sign-in address is on the page and is copied (FA-034). Way 1: the browser comes back to the box by itself. Way 2: the address from the browser is pasted. **Changed in 1.5.0:** pasting is a step of its own, and OIDC is marked "experimental" because it has not been tested on a real server yet.
- **An account without the "Download" permission works:** signing in succeeds, and the app warns "The right to download is missing". **New in 1.5.0** (FA-042).
- **"Sign in again"** when the sign-in has expired or been revoked (FA-027).
- **Status on the page:** connection, sign-in, number of audiobooks, libraries, downloads and progress waiting for the server (FA-030).
- **"Delete all data":** signs out and clears the sign-in, covers, progress and settings. Downloaded audiobooks stay. Meant for before removing the extension or handing the box on (NFA-008).

### Library on the display

- **One tab per audiobook library** of the server, in the server's order (FA-007, FA-025). Titles, covers and progress come from the server (FA-005, FA-006).
- **Looks like the box:** the box's header with all tabs and the player status stays (FA-037). The covers run in the box's carousel, in every view set in the app: Cover Flow, stage, or several side by side (FA-036).
- **Series as folders**, with the books in series order (FA-014).
- **Started books** have a progress bar, **finished ones** a check mark (FA-006).
- **All titles without restrictions** (FA-008), except with the tag filter (FA-015).
- **Tags as a checklist:** the app shows the tags that exist on the server. With tags ticked, the display shows only books with at least one of them. Nobody has to type a tag anymore. A tag from 1.4.0 is already ticked. **New in 1.5.0** (FA-041, replaces the text field of FA-015). The hint "tags, not genres" is right next to it (NFA-006).
- **Books on the box come first** and are always shown and played locally (FA-017).
- **Server gone:** the tabs disappear and come back by themselves. On Wi-Fi the box then checks every 15 seconds for ten minutes, after that once a minute (FA-022). Downloaded books stay in the audiobook area.

### Listening

- **Streaming:** a tap on a book plays it through the box's player, chapters are the tracks (FA-009).
- **Progress on the server:** the box reports it every 30 seconds, on pause, on stop and at the end. Without a connection it keeps it and sends it later (FA-016). Whoever listened last wins (FA-024).
- **Kept progress survives a new sign-in** with the same account on the same server. With another account or server the box drops it (FA-035).
- **Play time and quiet times** of the box apply as for any album (FA-023).
- **Home Assistant, MQTT and other controls** work as for any title of the box: play, pause, stop, next, previous, seek, volume, and showing book, chapter and position (FA-038, NFA-007).
- **Downloaded books started another way** (for example from Home Assistant) jump to the place last listened to. The beginning of the book does not overwrite the progress on the server (FA-039).

### Downloading and deleting

- **Downloading on the display** with the arrow at the top right of the cover, and in the app with a tick in the list (FA-010). A ring shows the progress.
- **No arrow without the permission:** if the account lacks the "Download" permission, the display shows no arrows. **New in 1.5.0** (FA-043).
- **Stored by series:** `audiobook/<series>/<number> - <title>`, without a series `<title>/<title>`, with the cover (FA-011). Older downloads stay where they are.
- **Safe:** free space is checked first, progress is shown, nothing half-done is left after an abort (FA-029). Only formats the box plays, so no m4b. A book that is already on the box is not loaded again (FA-026).
- **Automatic download by tag:** books with the tags ticked here are loaded by the box by itself, also books that get the tag on the server later. A book deleted in the app is not loaded again. A manual download goes first. **New in 1.5.0** (FA-044).
- **The box stays on while downloading:** the automatic shutdown after idle time waits until no download is loading or waiting. **New in 1.5.0** (FA-040). For now through the signal of the photos, from 1.6.0 through a function of the box itself (NFA-009).
- **Deleting only in the app**, not on the display, and only the copy on the box, never the book on the server (FA-012).

### Guide

- Guide in German and English, split into the parents' app and the box's display (NFA-001), with the limits of use (NFA-003), all error cases and what to do (FA-030, NFA-004) and the advice to give the box an account of its own (NFA-005).

## Versions

### 1.5.0 (in preparation)

- **New: automatic download by tag** (FA-044).
- **New: the box stays on while downloading**, the shutdown after idle time waits (FA-040).
- **New: tags as a checklist**, several possible, from the server's tags. The previous tag is taken over (FA-041).
- **New: signing in without the "Download" permission** with a warning in the app (FA-042), and then no download arrows on the display (FA-043).
- **Changed: signing in in steps with one field each**, for user name and for OIDC. Before, the fields stood side by side, out of line.
- **Changed: OIDC is marked "experimental"** because it has not been tested on a real server yet.
- The sign-in and the previous tag are kept on the update from 1.4.0.

### 1.4.0

- **New: stored by series** instead of by author, with a two-digit series number (FA-011).
- **New: "Delete all data"** (NFA-008).
- **Changed: the tabs come back faster** when the server was gone for a short time (FA-022).

### 1.3.0

- **New: the box's header stays** in the Audiobookshelf tab, with all tabs and the player status (FA-037).
- **New: the box's carousel** in every view set, instead of a grid of its own (FA-036).
- **Changed: download arrow** at the top right of the cover. A tap on it only loads, a tap on the cover plays (FA-010).
- After listening, the display goes back to the same book.

### 1.2.0

- **New: Home Assistant and other controls** through the box's player (FA-038, NFA-007).
- **New: start at the place last listened to** when a downloaded book is started another way (FA-039).

### 1.1.0

- **New: setup on one page** without a pop-up, with an example at every field (FA-032).
- **New: Save next to the address** and the result of the check right below (FA-033).
- **New: OIDC sign-in address** on the page to copy (FA-034).
- **New: kept progress survives a new sign-in** with the same account (FA-035).
- Hint "tags, not genres" at the filter (NFA-006).

### 1.0.0

First version: connection and sign-in in three ways, home network, one tab per library with series, progress and tag filter, streaming with progress on the server, downloading and deleting, error messages, and the guide in German and English (FA-001 to FA-031, NFA-001 to NFA-005).
