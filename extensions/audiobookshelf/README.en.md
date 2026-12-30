# Audiobookshelf for MuPiBox Classic

[Deutsch](README.md)

This extension connects the box to your own [Audiobookshelf](https://www.audiobookshelf.org) server. The box only talks to the server whose address you enter. With OIDC, your browser also talks to the server's sign-in service.

> Version 1.5.0 (in preparation). What is new: [Changes](README.changelog.en.md). Requires MuPiBox Classic 5.1 or later (the box at home must be updated to it) and an Audiobookshelf server (tested with version 3.0.1).

This guide has two parts: [In the parents' app](#in-the-parents-app) (setup, downloading, deleting, status) and [On the box's display](#on-the-boxs-display) (library, listening, downloading). There is also [Home Assistant and other controls](#home-assistant-and-other-controls).

## Before you start

- **A separate account for the box:** Create a separate account for the box on the Audiobookshelf server. Otherwise the box's listening progress and your own overwrite each other.
- **"Download" permission:** The box's account needs the "Download" permission on the server only for downloads. Streaming and progress work without it. Without it the sign-in still works; the app then warns "The right to download is missing" and the display shows no download arrows. The box only sees the libraries that account is allowed to see.
- **New sign-in after 30 days:** With user name and password or with OIDC, you have to sign in again if the box had no connection to the server for 30 days. This is the Audiobookshelf default.
- **API key only from the admin:** Only an admin of the Audiobookshelf server can create an API key. It stays valid until it expires or is deleted on the server.
- **OIDC redirect address without a port:** OIDC needs a redirect address registered on the server. Audiobookshelf doesn't allow a port in it, see [OIDC](#oidc).
- **Formats:** downloading only works for formats the box plays itself (mp3, flac, wav, wma, ogg, opus, m4a). m4b books can be streamed but not downloaded.
- **Backup:** the sign-in is not part of the box's backup. After restoring a backup you have to sign in again.

## Installing

1. In the box app, open **Settings › Extensions**.
2. Tap **Install** at **Audiobookshelf**. The catalog needs the internet for this.
3. The box restarts its services. Then the page **Audiobookshelf** is under Extensions.

Turning it off and removing it work on the same page. The rest of the box keeps running as before.

## In the parents' app

All settings, signing in, deleting and the status are only in the parents' app (Settings › Extensions › Audiobookshelf), not on the box's display.

### Setup

Everything is on one page, without a pop-up. Every field shows an example.

1. Enter the **address of the server**, for example `https://audiobooks.example.org` or `http://192.168.178.20:13378`, and tap **Save** right beside it (Enter works too). `http://` is allowed. The box checks the address at once. A few seconds later the **result of the check** shows below: "Connected" with the server's version (for example "Audiobookshelf 3.0.1"), "Server not reachable" or "Certificate invalid".
2. **Allow self-signed certificates:** only switch this on if your server runs over `https` with its own certificate. The box then doesn't check the certificate.
3. Enter the **home network (WiFi name)** and save it beside the field, for example `MyWiFi`:
   - Leave it empty if the server can be reached from the internet. The box then connects as soon as it's online.
   - With a WiFi name, the box only connects to the server in that WiFi, even without internet (the server is at home after all).
   - On a LAN cable, the box has no WiFi name. With a home network set, it then counts as "Not in the home network".
4. Choose the **sign-in method**: **User name**, **API key** or **OIDC**. Only the fields of that method show below, at once.
5. Fill them in and tap **Sign in** (for OIDC: **Finish sign-in**). Then **Status** says "Signed in as …". **Reset** empties the fields.

There is one account per box. A new sign-in replaces the previous one and ends its session on the server.

#### User name and password

Signing in takes two steps: first enter the user name of the box's account (for example `mupibox`) and tap **Next**, then the password and **Sign in**. **Other user name** goes back to the first step. The box keeps the user name for this for at most 10 minutes. The password is only used for signing in and is not saved. Note: the password is visible while you type it.

#### API key

An admin creates the key for the box's account on the server under Settings › API Keys. Paste the key into the field **API key**; it starts with `eyJ`.

This is the easiest way if you don't want to register a redirect address for OIDC on the server.

#### OIDC

**Experimental:** signing in with OIDC has not been tested on a real server yet. That is why the tab in the app is called "OIDC (experimental)" and the form says so.

1. The page shows an address under **Sign-in page**. It cannot be tapped, so you have to **copy** it and open it in the browser.
2. Sign in at the sign-in service in the browser.
3. After that there are two ways:
   - **Way 1:** The browser comes back to the box by itself and shows "Signed in as …".
   - **Way 2:** The browser ends on another address, for example `audiobookshelf://oauth?code=…&state=…`, or shows an error. Copy the whole address from the address bar, tap **Paste the address from the browser** in the app and paste it under **Address after the sign-in**. **Back to the sign-in page** goes to the first step.
4. Tap **Finish sign-in**.

The address under "Sign-in page" is good for 10 minutes. After that, tap **Reset** and a new one appears. The same after changing the redirect address.

**Redirect address on the server.** After the sign-in, Audiobookshelf only redirects to addresses that an admin has entered under Settings › Authentication › Allowed Mobile Redirect URIs:

- **For way 1, the box's address must be registered**, exactly the way you open the app. If you open the app at `http://mupibox`, the address is `http://mupibox/api/ext/audiobookshelf/oidc`. So the MuPiBox's host name must be registered on the Audiobookshelf server. If you sometimes open the app by IP address and sometimes by name, those are two different addresses.
- If the address isn't registered, the page shows the address the admin has to enter instead of the sign-in page.
- Audiobookshelf doesn't allow a **port** in the address. Way 1 therefore only works if the app can be reached without a port (as on the box, port 80).
- **Redirect address for OIDC** (the field shows when OIDC is chosen) sets a fixed address, for example `audiobookshelf://oauth`. If it's empty, the box uses the address you opened the app with.
- **If you don't want to register the box's address on the server:**
  - the easiest way is the **API key** sign-in method, or
  - enter `audiobookshelf://oauth` as the redirect address (usually already allowed on the server, it belongs to the Audiobookshelf app) and use way 2.

#### Display and tags

- **Tags:** the list shows all tags of the audiobooks the account may see. A tap on the box or the name ticks a tag or takes it out again. The display then only shows audiobooks with **at least one** of the tags ticked, for example `Kids`. With nothing ticked the box shows every audiobook the account may see. You set the tag in Audiobookshelf: edit the book, field **"Tags"** (German "Schlagwörter"), **not "Genres"** (German "Kategorien"). The box does not look at the genres. Upper and lower case don't matter: `Kids` and `kids` are one entry. A tag ticked that no audiobook on the server has any more stays in the list with "No longer used on the server" until you take it out. The box always shows downloaded audiobooks in its audiobook area.
- The selection is kept in the extension's data folder, not in the settings. It survives updates but is not part of the box's backup (like the sign-in). Coming from 1.4.0, the tag from the old text field is already ticked.
- The account's permissions on the server (libraries, tags, "Explicit") also decide which libraries and titles the box sees.
- The order of the tabs is the order of the libraries on the server. You change it there.

### Downloading and deleting in the app

The card "Download" has five parts:

- **Downloads** shows the free storage, what is loading (with percent and "Cancel"), what is waiting and how the last download ended, with the cause of an error.
- **Download automatically:** the same tags as for the display, but a choice of its own. The box downloads audiobooks with at least one of the tags ticked here by itself, one after the other, also those that get the tag on the server later (the box sees that at the next load of the library, after about 5 minutes at the latest). This also works for audiobooks the display hides right now. Nothing ticked: off, waiting automatic downloads leave the row. A download by hand comes before the automatic ones.
  - An audiobook you delete under "On the box" is not downloaded again by itself, not even after a restart or an update. If you download it by hand, it is a normal book again.
  - If a book is on the box already or has a format the box doesn't play (m4b), the box skips it without a message. A cancelled or failed automatic download only comes again after a restart or a changed choice. If the storage is full, "Last" says so and the auto-download pauses just as long.
  - If the account lacks the "Download" permission, nothing is downloaded automatically.
  - If switching off interrupts an automatic download, it starts from the beginning after the next start.
- **Search:** enter a title or author and tap "Search". The list below shows at most 300 books. With more books, the list says for example "300 / 1200"; then the search helps.
- **Audiobooks on the server:** a tick downloads the book. Books on the box are ticked already. Taking the tick off deletes nothing.
- **On the box:** the downloaded books. The bin deletes the copy on the box, after a question. The book stays on the server. The list loads when the page opens; a download that just finished shows after reloading the page. Copies you put there yourself are not in the list; delete them in the box's library as usual.

How the box handles downloads is described under [Downloading: how the box handles it](#downloading-how-the-box-handles-it).

### Status on the page

The page has two blocks: **Result of the check** under the address (server, connection, version, home network) and **Status** under the sign-in (sign-in, audiobooks, progress).

| Line | Meaning |
|---|---|
| Connection: Checking | The address or the home network was just saved; the check is running. |
| Connection: Connected | The server answers. Below it stands its version, for example "Audiobookshelf 3.0.1". |
| Connection: Not in the home network | A home network is set, and the box is in another WiFi or on a LAN cable. The box doesn't contact the server. |
| Connection: Box is offline | No home network is set, and the box isn't online. |
| Connection: Server not reachable | The box may connect, but the server doesn't answer. |
| Connection: Certificate invalid | The server's `https` certificate isn't valid (see the switch for self-signed certificates). |
| Sign-in: Sign in again | The server no longer accepts the sign-in. Sign in again. |
| Download: The right to download is missing | The account may not download on the server. Streaming works; the display shows no download arrows. Give it the "Download" permission on the server; the arrows come back with the next check of the account (up to 10 minutes). |
| Audiobooks: a number, Libraries: names | The display shows this many audiobooks in these libraries. |
| Audiobooks: No audiobooks found | The account sees no audiobook library, or no title has one of the tags ticked. |
| Downloads: Free storage, Loading, Waiting, Last | See [Downloading and deleting in the app](#downloading-and-deleting-in-the-app). |
| Progress: Waiting for the server: n | The box has not yet sent this many progress entries to the server. The line only shows when something is waiting, also while nobody is signed in. |

Every minute the box checks whether the server can be reached, and every 10 minutes whether the account is still valid. "Sign in again" can therefore show up to 10 minutes late. When you save the settings, the box checks right away.

### Signing out and removing

- **Sign out** (button in the "Sign-in" line) ends the session on the server and deletes the sign-in on the box. Progress still waiting for the server stays on the box: if you then sign in again with **the same account on the same server**, the box sends it, whatever the sign-in method. If you sign in with another account or on another server, it drops it (the log says so). Running downloads are cancelled; downloaded audiobooks stay on the box.
- **Downloaded audiobooks stay on the box after the extension is removed.** They are then ordinary audiobooks of the box; their progress no longer goes to the server.
- **Tap "Delete all data" before you remove the extension** (at the very bottom of the page, under "Data of the extension"). Otherwise the box keeps the extension's settings and data for a later reinstall, including the encrypted sign-in. The button signs the box out (the session on the server ends), deletes the sign-in, covers, kept progress (also progress still waiting for the server) and all settings of the extension, and cancels running downloads. Downloaded audiobooks stay on the box. Then remove the extension. Tap it as well before you pass the box on.
- The sign-in is not part of the box's backup. After restoring a backup you have to sign in again.

## On the box's display

There are no settings on the display. Children see the books, listen to them and can download them, but delete nothing.

### Library

- Every audiobook library of the server has its own tab after the box's tabs. It shows headphones with the first letter of the library, for example "H" for "Hörbücher (Deutsch)". Podcast libraries get no tab.
- Tapping the tab opens the library below the box's header. The header with its tabs stays, and the library's tab is marked. Tapping another tab closes the library.
- **The covers look like the box's own lists**, in the view set in the app under "Appearance" and "View": Cover Flow (as an endless loop or as a row, with or without names), the "stage" with one big cover in the middle, or several covers side by side with the title below. Tapping the title reads it aloud if the box's speech output is on.
- **Series** appear as folders (a stacked cover with a folder sign). Inside, the books are in series order. The header then shows a back arrow and the series name, as in the box.
- **After listening**, the back arrow of the player page leads back into the library, to the same book.
- If the extension cannot find the box's header (for example after a big update of the box), it shows the library as a simple grid with a header of its own: "‹ library name" goes back from a series, and the round arrow closes the library.
- **Started** books have a blue progress bar, **finished** ones a green tick. The progress comes from the server, also if you listened on your phone. The box fetches it every 5 minutes, and when you open a tab if the last fetch was more than a minute ago.
- If the server can't be reached, the box isn't in the home network or the sign-in has expired, the tabs are hidden. They come back by themselves. If the server goes away while the box is on WiFi, the box asks it every 15 seconds for ten minutes, so the tabs are usually back within 15 to 30 seconds. After that, and without WiFi, it checks only once a minute (to save the battery). Audiobooks stored on the box stay in the box's audiobook area as always.
- The box keeps the covers on the SD card (at most 1000), so it doesn't have to fetch them every time. It deletes them when you sign out.

### Listening

- **Tapping a book plays it.** The box opens the player page as for any album: title, cover, chapters, back and next.
- **Chapters are the tracks.** Every chapter of the book on the server is a track in the track list. "Back", "next" and a tap in the list start at the beginning of a chapter. If a book has no chapters, its audio files are the tracks.
- **It goes on where the account left off**, also when someone last listened on the phone. A finished book starts from the beginning.
- **The box's playing time and quiet hours apply as for any album.** When the playing time is used up or it is quiet time, a tap starts nothing. The time listened counts towards the playing time.
- Books from the server are not listed under the box's "Resume". The progress lives only on the server.
- The box fetches the audio files through a small service of its own that can only be reached on the box itself. The sign-in stays on the box; the player never sees it.

#### Progress

- Every 30 seconds, on pause, on stop and at the end, the box tells the server where the book is. On the server, the listening shows up as a session of the device "MuPiBox".
- **Without a connection** the box keeps the progress and sends it as soon as the server can be reached again. The status line "Progress: Waiting for the server: n" shows how many are still waiting.
- **Whoever listened last wins.** If someone with the same account listened on the phone later, the progress the box sends afterwards does not overwrite it.
- If the box's clock is off by more than 2 minutes (for example after a restart without internet), the box waits with sending until the clock is right.
- **A new sign-in:** progress still waiting stays when you sign out and when the sign-in expires. When the same account signs in again on the same server (also by another method, for example an API key instead of the password), it goes to the server. With another account or server the box drops it; nothing of it is sent.

#### Audiobooks that are on the box

If a book is also on the box, the box plays its own copy, not the stream from the server. A copy is a folder below `media/audiobook` (subfolders too) named exactly like the title, also with the series number before it (`02 - Title`, which is how the box stores its downloads). Upper and lower case don't matter. File types as on the box: mp3, flac, wav, wma, ogg, opus, m4a. mp3 or flac work best; they are the box's standard. **The box does not play m4b**: a folder with only m4b files does not count as a copy, and the book then comes from the server.

The copy plays like any audiobook of the box, also without a connection. Also:

- **Its progress goes to the server** as when streaming: every 30 seconds, on pause, on stop and at the end. Without a connection the box keeps it and sends it later. This holds for downloaded books and for copies you put on the box yourself.
- A copy you put there yourself must have **as many audio files** as the book on the server. Otherwise a place in the copy cannot be matched to a place in the book, and the box does not send its progress (the log says so).
- **A tap in the Audiobookshelf tab** starts the copy where the account left off, also when someone last listened on the phone.
- **Started another way** (Home Assistant, buttons, the box's audiobook area): if the copy begins at its start, the box jumps to the place heard last. If the server can't be reached, it takes the place it knew last. A book finished on the server starts from the beginning. If the box resumes by itself ("Resume"), its own place stays. Until the jump the box reports nothing to the server, so the start of the book never overwrites the progress there.
- The box counts a copy's progress for the account it is signed in with. After a change of account or server it no longer sends it.

### Downloading on the display

Every book that is not on the box has an arrow at the top right of its cover: with Cover Flow and on the stage only the cover in the middle, with several covers side by side each of them. Tapping it downloads the book and never plays it. While it loads, a ring shows the progress in percent; three dots mean "waiting". When it is done, the arrow goes away. Nothing can be deleted on the display. How the box handles downloads is described under [Downloading: how the box handles it](#downloading-how-the-box-handles-it).

### Notes on the display

| Note | Meaning |
|---|---|
| "Connection lost" | The stream broke off and did not come back after three new tries (about 17 seconds). The box stops and keeps the place. It bridges short dropouts without anything to hear. |
| "The file cannot be played" | The copy on the box is empty or broken. |
| "Server not reachable" | The server does not answer when a book is tapped. |
| "Loads next" | Another book is loading; this one waits. |
| A note about a download | See the error table below (D-01 to D-15). A download started in the app reports only in the app. |

## Home Assistant and other controls

An Audiobookshelf book plays through the box's player. So everything that controls or reads the player works as with a title of the box: the Home Assistant integration, MQTT, and the extensions "Buttons", "Media Control" and "OLED display". There is nothing to set up. The extension doesn't ask any of these controls by itself.

- **Shown while streaming:** the book, the chapter as the title, the chapter's number and the number of chapters, the position and length of the chapter.
- **Commands:** play, pause, stop, next, previous, seeking within the chapter and volume work as on the display. MQTT only has play, pause and volume. On pause and stop the progress goes to the server.
- **Downloaded books** show in Home Assistant as local titles of the box, under the name of their series (without a series, under their title), because the box names the folder above the book there. Started from Home Assistant, they go on at the place heard last, see [Audiobooks that are on the box](#audiobooks-that-are-on-the-box).

Limits, without a change to MuPiBox itself:

- Streamed books show **no cover** and no author in Home Assistant.
- Streamed books **can't be started from Home Assistant**, only on the display. Downloaded ones can.
- "Play" in Home Assistant, with nothing loaded, resumes the last entry of the box's "Continue listening" (in the app: "Resume"). Streamed books aren't in it, so another title starts.

## Downloading: how the box handles it

A downloaded audiobook then lies like any other audiobook of the box under `media/audiobook/<series>/<number> - <title>`, for example `Peter Rabbit/02 - The Tale of Benjamin Bunny`, with its cover as `cover.jpg`. The two-digit number makes the box show the volumes in the right order. A book without a series lies under `media/audiobook/<title>/<title>`, a book without a number in its series under `<series>/<title>`. If a book is in several series, the first one counts. Books that an older version of the extension stored under `<author>/<title>` stay there and keep playing as before. It plays without a connection and stays in the box's library even without the extension. Characters a folder name cannot have (such as `/` or `:`) become spaces.

- **Only one book loads at a time.** Others wait in a row ("Loads next"), the same book only once.
- **Only formats the box plays:** mp3, flac, wav, wma, ogg, opus, m4a. The box does not download a book as m4b ("Format not supported"); streaming still works.
- **If a book is on the box already** (same title, upper and lower case don't matter, also when put there yourself), the box does not load it again ("The audiobook is on the box already"). It stays visible in the tab.
- **Free storage:** before the start, the box checks whether the book fits, keeping 256 MB free.
- **Nothing half:** the box loads into a hidden folder and moves the book to its place only when all files are complete. On a break, also by a power loss, it deletes the half files. An interrupted download does not start again by itself.
- **Breaks:** if the connection breaks off or the server does not answer for 30 seconds, the box tries three more times from where it got to. Then it gives up.
- Signing out or another server cancels running and waiting downloads. The downloaded books stay on the box.
- **The box stays on while downloading.** If an idle shutdown is set in the app, the box does not switch off while a download loads or waits. After that the idle time counts from the start, at the earliest about two and a half minutes after the last download. A failed or cancelled download does not keep the box awake. Switching off by hand, the sleep timer and an empty battery work as always (then "Nothing half" applies). Until the box's core has a function of its own for this, the extension uses the signal with which the photos on the display keep the box awake as well.

## Errors and what you can do

| Case | What you see | What to do |
|---|---|---|
| Not in the home network (V-01) | "Not in the home network" | Nothing, this is intended. At home the box connects by itself. |
| Server not reachable (V-02) | "Server not reachable" | Check the server and the address. The box reconnects by itself. |
| Sign-in expired or revoked (V-03) | "Sign in again" | Sign in again. With password and OIDC this happens after 30 days without a connection. |
| Wrong password (V-04) | "Sign-in failed" | Check the user name and password. Nothing is saved. |
| Invalid API key (V-05) | "API key invalid" | Check the key or have a new one created. |
| OIDC redirect address not allowed (V-06) | A note with the address that must be registered | Have the address registered on the server, or use the API key or way 2. |
| OIDC cancelled or too late (V-07) | "Please sign in again" | Tap "Reset" and use the new address within 10 minutes. |
| Certificate invalid (V-08) | "Certificate invalid" | Set up a valid certificate, or switch on self-signed certificates. |
| No audiobooks (V-09) | No tab; in the app "No audiobooks found · Check the account's permissions on the server and the tags chosen" | Check the account's libraries and tags on the server. The tag must be in the field "Tags", not under "Genres". Or take the tags out. |
| Connection gone while listening (W-01) | "Connection lost", the box stops | Check the connection and tap the book again. The place is kept. |
| Playing time used up or quiet time (W-02) | As for any album of the box | As on the box (playing time in the app). |
| Progress cannot be sent to the server (W-03) | "Progress: Waiting for the server: n" | Nothing. The box sends it once the server can be reached. |
| Progress of box and server differ (W-04) | Nothing | Nothing. The progress heard last counts. |
| Clock of the box wrong (W-05) | Progress waits longer | Check the box's internet or time server. The box sends once the clock is right. |
| Copy on the box broken (W-06) | "The file cannot be played" | Replace or delete the copy on the box. The box does not fall back to the server; its own copy comes first. |
| Progress waits, the sign-in is gone or expired (W-07) | "Progress: Waiting for the server: n" | Sign in again with the same account; then it goes to the server. Another account or server drops it. |
| Too little storage (D-01) | "Not enough storage space", in the app with "Needed" and "Free" | Make room on the SD card, for example by deleting an audiobook. |
| Storage gets full while loading (D-02) | "Storage full, download cancelled" | Make room and load again. Half files are deleted. |
| Connection breaks off, also when leaving the home network (D-03) | "Connection lost, please load again later" | Load again later. |
| Server does not answer (D-04) | "The server does not answer" | Check the server, load again later. |
| Box goes off while loading (D-05) | In the app "The download was interrupted" | Load again. Half files are deleted. |
| Book is on the box already (D-06) | "The audiobook is on the box already" | Nothing. To load it anew, delete the copy first. |
| Account may not download (D-07) | In the app "The right to download is missing", no download arrows on the display. If the permission is taken away during a download: "No permission to download" | Give the box's account the "Download" permission on the server. |
| Sign-in expired (D-08) | "Please sign in again in the admin app" | Sign in again. |
| Book deleted on the server (D-09) | "The audiobook is no longer available" | Nothing. The box reloads the list. |
| File incomplete (D-10) | "Download faulty" (only after three new tries) | Load again later, else check the file on the server. |
| Cover missing (D-11) | Nothing; the book has the box's placeholder card | Nothing, or choose a cover in the app. |
| SD card cannot be written (D-12) | "Cannot save" | Check the SD card. |
| A book is loading already (D-13) | "Loads next" | Nothing; it comes after. |
| Cancelled (D-14) | "Download cancelled" | Nothing. Half files are deleted. |
| Format the box does not play, e.g. m4b (D-15) | "Format not supported" | Stream it, or put the book on the server as mp3 or flac. |
