# Audiobookshelf for MuPiBox Classic

[Deutsch](README.md)

This extension connects the box to your own [Audiobookshelf](https://www.audiobookshelf.org) server. The box only talks to the server whose address you enter. With OIDC, your browser also talks to the server's sign-in service.

> Status: version 0.4.0 (connection, sign-in, the view on the display, listening and progress, downloading and deleting). This guide grows with it.

## Before you start

- **A separate account for the box:** Create a separate account for the box on the Audiobookshelf server. Otherwise the box's listening progress and your own overwrite each other.
- **"Download" permission:** The box's account needs the "Download" permission on the server. The box only sees the libraries that account is allowed to see.
- **New sign-in after 30 days:** With user name and password or with OIDC, you have to sign in again if the box had no connection to the server for 30 days. This is the Audiobookshelf default.
- **API key only from the admin:** Only an admin of the Audiobookshelf server can create an API key. It stays valid until it expires or is deleted on the server.
- **OIDC redirect address without a port:** OIDC needs a redirect address registered on the server. Audiobookshelf doesn't allow a port in it, see [OIDC](#oidc).

## Setup (box app › Extensions › Audiobookshelf)

All settings are only in the parents' app, not on the box's display.

1. Enter the **address of the server**, for example `http://192.168.1.10:13378` or `https://audiobooks.example.org`. `http://` is allowed.
2. **Allow self-signed certificates:** only switch this on if your server runs over `https` with its own certificate. The box then doesn't check the certificate.
3. **Home network (WiFi name):**
   - Leave it empty if the server can be reached from the internet. The box then connects as soon as it's online.
   - With a WiFi name, the box only connects to the server in that WiFi, even without internet (the server is at home after all).
   - On a LAN cable, the box has no WiFi name. With a home network set, it then counts as "Not in the home network".
4. Choose the **sign-in method** and **save**.
5. Tap **Sign in** and fill in the dialog.

There is one account per box. A new sign-in replaces the previous one and ends its session on the server.

### User name and password

Enter the user name and password of the box's account. The password is only used for signing in and is not saved. Note: the password is visible while you type it.

### API key

An admin creates the key for the box's account on the server under Settings › API Keys. Paste the key into the dialog.

This is the easiest way if you don't want to register a redirect address for OIDC on the server.

### OIDC

1. The dialog shows an address under **Sign-in page**. The dialog can't show clickable links, so you have to **copy** it and open it in the browser.
2. Sign in at the sign-in service in the browser.
3. After that there are two ways:
   - **Way 1:** The browser comes back to the box by itself and shows "Signed in as …".
   - **Way 2:** The browser ends on another address, for example `audiobookshelf://oauth?…`, or shows an error. Copy the whole address from the address bar and paste it into the dialog under **Address after the sign-in**.
4. Tap **Finish sign-in** in the dialog. You have to do this within 10 minutes of opening the dialog.

**Redirect address on the server.** After the sign-in, Audiobookshelf only redirects to addresses that an admin has entered under Settings › Authentication › Allowed Mobile Redirect URIs:

- **For way 1, the box's address must be registered**, exactly the way you open the app. If you open the app at `http://mupibox`, the address is `http://mupibox/api/ext/audiobookshelf/oidc`. So the MuPiBox's host name must be registered on the Audiobookshelf server. If you sometimes open the app by IP address and sometimes by name, those are two different addresses.
- If the address isn't registered, the dialog shows the address the admin has to enter.
- Audiobookshelf doesn't allow a **port** in the address. Way 1 therefore only works if the app can be reached without a port (as on the box, port 80).
- **Redirect address for OIDC** in the settings sets a fixed address. If it's empty, the box uses the address you opened the app with.
- **If you don't want to register the box's address on the server:**
  - the easiest way is the **API key** sign-in method, or
  - enter `audiobookshelf://oauth` as the redirect address (usually already allowed on the server, it belongs to the Audiobookshelf app) and use way 2.

### Display and tag filter

- **Only titles with this tag (empty = all):** If it's empty, the box shows every audiobook the account may see, with no selection needed first. With a tag (for example `Kinder`) it only shows titles that have this tag on the server. Upper and lower case don't matter: `Kinder` and `kinder` are the same tag.
- The account's permissions on the server (libraries, tags, "Explicit") also decide which libraries and titles the box sees.
- The order of the tabs is the order of the libraries on the server. You change it there.

## On the box's display

- Every audiobook library of the server has its own tab after the box's tabs. It shows headphones with the first letter of the library, for example "H" for "Hörbücher (Deutsch)". Podcast libraries get no tab.
- Tapping the tab opens the library: the covers from the server, with the title below.
- **Series** appear as folders (a stacked tile with a folder sign). Inside, the books are in series order. At the top left, "‹ library name" goes back, and the round arrow closes the library.
- **Started** books have a blue progress bar, **finished** ones a green tick. The progress comes from the server, also if you listened on your phone. The box fetches it every 5 minutes, and when you open a tab if the last fetch was more than a minute ago.
- If the server can't be reached, the box isn't in the home network or the sign-in has expired, the tabs are hidden. They come back by themselves, usually within one or two minutes. Audiobooks stored on the box stay in the box's audiobook area as always.
- The box keeps the covers on the SD card (at most 1000), so it doesn't have to fetch them every time. It deletes them when you sign out.

## Listening

- **Tapping a book plays it.** The box opens the player page as for any album: title, cover, chapters, back and next.
- **Chapters are the tracks.** Every chapter of the book on the server is a track in the track list. "Back", "next" and a tap in the list start at the beginning of a chapter. If a book has no chapters, its audio files are the tracks.
- **It goes on where the account left off**, also when someone last listened on the phone. A finished book starts from the beginning.
- **The box's playing time and quiet hours apply as for any album.** When the playing time is used up or it is quiet time, a tap starts nothing. The time listened counts towards the playing time.
- Books from the server are not listed under the box's "Resume". The progress lives only on the server.
- The box fetches the audio files through a small service of its own that can only be reached on the box itself. The sign-in stays on the box; the player never sees it.

### Progress

- Every 30 seconds, on pause, on stop and at the end, the box tells the server where the book is. On the server, the listening shows up as a session of the device "MuPiBox".
- **Without a connection** the box keeps the progress and sends it as soon as the server can be reached again. The status line "Progress: Waiting for the server: n" shows how many are still waiting.
- **Whoever listened last wins.** If someone with the same account listened on the phone later, the progress the box sends afterwards does not overwrite it.
- If the box's clock is off by more than 2 minutes (for example after a restart without internet), the box waits with sending until the clock is right.
- **When you sign out or switch to another server, the box drops progress that is still waiting.**

### Audiobooks that are on the box

If a book is also on the box, the box plays its own copy, not the stream from the server. A copy is a folder below `media/audiobook` (subfolders too) named exactly like the title. Upper and lower case don't matter. File types as on the box: mp3, flac, wav, wma, ogg, opus, m4a. mp3 or flac work best; they are the box's standard. **The box does not play m4b**: a folder with only m4b files does not count as a copy, and the book then comes from the server.

The copy plays like any audiobook of the box, also without a connection. Also:

- **Its progress goes to the server** as when streaming: every 30 seconds, on pause, on stop and at the end. Without a connection the box keeps it and sends it later. This holds for downloaded books and for copies you put on the box yourself.
- A copy you put there yourself must have **as many audio files** as the book on the server. Otherwise a place in the copy cannot be matched to a place in the book, and the box does not send its progress (the log says so).
- **A tap in the Audiobookshelf tab** starts the copy where the account left off, also when someone last listened on the phone. Started from the box's audiobook area, the box's "Resume" applies.
- The box counts a copy's progress for the account it is signed in with. After a change of account or server it no longer sends it.

## Downloading and deleting

A downloaded audiobook then lies like any other audiobook of the box under `media/audiobook/<author>/<title>`, with its cover as `cover.jpg`. It plays without a connection and stays in the box's library even without the extension. Characters a folder name cannot have (such as `/` or `:`) become spaces.

**On the display:** every book that is not on the box has an arrow at the top right of its cover. Tapping it downloads the book. While it loads, a ring shows the progress in percent; three dots mean "waiting". When it is done, the arrow goes away. Nothing can be deleted on the display.

**In the app** (card "Download"):

- **Downloads** shows the free storage, what is loading (with percent and "Cancel"), what is waiting and how the last download ended, with the cause of an error.
- **Search:** enter a title or author and tap "Search". The list below shows at most 300 books. With more books, the list says for example "300 / 1200"; then the search helps.
- **Audiobooks on the server:** a tick downloads the book. Books on the box are ticked already. Taking the tick off deletes nothing.
- **On the box:** the downloaded books. The bin deletes the copy on the box, after a question. The book stays on the server. The list loads when the page opens; a download that just finished shows after reloading the page. Copies you put there yourself are not in the list; delete them in the box's library as usual.

Good to know:

- **Only one book loads at a time.** Others wait in a row ("Loads next"), the same book only once.
- **Only formats the box plays:** mp3, flac, wav, wma, ogg, opus, m4a. The box does not download a book as m4b ("Format not supported"); streaming still works.
- **If a book is on the box already** (same title, upper and lower case don't matter, also when put there yourself), the box does not load it again ("The audiobook is on the box already"). It stays visible in the tab.
- **Free storage:** before the start, the box checks whether the book fits, keeping 256 MB free.
- **Nothing half:** the box loads into a hidden folder and moves the book to its place only when all files are complete. On a break, also by a power loss, it deletes the half files. An interrupted download does not start again by itself.
- **Breaks:** if the connection breaks off or the server does not answer for 30 seconds, the box tries three more times from where it got to. Then it gives up.
- Signing out or another server cancels running and waiting downloads. The downloaded books stay on the box.

### Notes on the display

| Note | Meaning |
|---|---|
| "Connection lost" | The stream broke off and did not come back after three new tries (about 17 seconds). The box stops and keeps the place. It bridges short dropouts without anything to hear. |
| "The file cannot be played" | The copy on the box is empty or broken. |
| "Server not reachable" | The server does not answer when a book is tapped. |
| "Loads next" | Another book is loading; this one waits. |
| A note about a download | See the error table below (D-01 to D-15). A download started in the app reports only in the app. |

## Status on the page

| Line | Meaning |
|---|---|
| Connection: Connected | The server answers. |
| Connection: Not in the home network | A home network is set, and the box is in another WiFi or on a LAN cable. The box doesn't contact the server. |
| Connection: Box is offline | No home network is set, and the box isn't online. |
| Connection: Server not reachable | The box may connect, but the server doesn't answer. |
| Connection: Certificate invalid | The server's `https` certificate isn't valid (see the switch for self-signed certificates). |
| Sign-in: Sign in again | The server no longer accepts the sign-in. Sign in again. |
| Audiobooks: a number, Libraries: names | The display shows this many audiobooks in these libraries. |
| Audiobooks: No audiobooks found | The account sees no audiobook library, or no title has the filter's tag. |
| Downloads: Free storage, Loading, Waiting, Last | See [Downloading and deleting](#downloading-and-deleting). |
| Progress: Waiting for the server: n | The box has not yet sent this many progress entries to the server. The line only shows when something is waiting. |

Every minute the box checks whether the server can be reached, and every 10 minutes whether the account is still valid. "Sign in again" can therefore show up to 10 minutes late. When you save the settings, the box checks right away.

## Signing out and removing

- **Sign out** (button in the "Sign-in" line) ends the session on the server and deletes the sign-in on the box. Progress still waiting for the server is lost. Running downloads are cancelled; downloaded audiobooks stay on the box.
- **Downloaded audiobooks stay on the box after the extension is removed.** They are then ordinary audiobooks of the box; their progress no longer goes to the server.
- **Please sign out before you remove the extension.** When you remove it, the box keeps the extension's settings and data for a later reinstall, including the encrypted sign-in. Sign out before you pass the box on.
- The sign-in is not part of the box's backup. After restoring a backup you have to sign in again.

## Errors and what you can do

| Case | What you see | What to do |
|---|---|---|
| Not in the home network (V-01) | "Not in the home network" | Nothing, this is intended. At home the box connects by itself. |
| Server not reachable (V-02) | "Server not reachable" | Check the server and the address. The box reconnects by itself. |
| Sign-in expired or revoked (V-03) | "Sign in again" | Sign in again. With password and OIDC this happens after 30 days without a connection. |
| Wrong password (V-04) | "Sign-in failed" | Check the user name and password. Nothing is saved. |
| Invalid API key (V-05) | "API key invalid" | Check the key or have a new one created. |
| OIDC redirect address not allowed (V-06) | A note with the address that must be registered | Have the address registered on the server, or use the API key or way 2. |
| OIDC cancelled or too late (V-07) | "Please sign in again" | Open the dialog again and finish within 10 minutes. |
| Certificate invalid (V-08) | "Certificate invalid" | Set up a valid certificate, or switch on self-signed certificates. |
| No audiobooks (V-09) | No tab; in the app "No audiobooks found · Check the account's permissions on the server and the tag filter" | Check the account's libraries and tags on the server, and check or clear the tag filter. |
| Connection gone while listening (W-01) | "Connection lost", the box stops | Check the connection and tap the book again. The place is kept. |
| Playing time used up or quiet time (W-02) | As for any album of the box | As on the box (playing time in the app). |
| Progress cannot be sent to the server (W-03) | "Progress: Waiting for the server: n" | Nothing. The box sends it once the server can be reached. |
| Progress of box and server differ (W-04) | Nothing | Nothing. The progress heard last counts. |
| Clock of the box wrong (W-05) | Progress waits longer | Check the box's internet or time server. The box sends once the clock is right. |
| Copy on the box broken (W-06) | "The file cannot be played" | Replace or delete the copy on the box. The box does not fall back to the server; its own copy comes first. |
| Too little storage (D-01) | "Not enough storage space", in the app with "Needed" and "Free" | Make room on the SD card, for example by deleting an audiobook. |
| Storage gets full while loading (D-02) | "Storage full, download cancelled" | Make room and load again. Half files are deleted. |
| Connection breaks off, also when leaving the home network (D-03) | "Connection lost, please load again later" | Load again later. |
| Server does not answer (D-04) | "The server does not answer" | Check the server, load again later. |
| Box goes off while loading (D-05) | In the app "The download was interrupted" | Load again. Half files are deleted. |
| Book is on the box already (D-06) | "The audiobook is on the box already" | Nothing. To load it anew, delete the copy first. |
| Account may not download (D-07) | "No permission to download", in the app with a hint about the permission | Give the box's account the "Download" permission on the server. |
| Sign-in expired (D-08) | "Please sign in again in the admin app" | Sign in again. |
| Book deleted on the server (D-09) | "The audiobook is no longer available" | Nothing. The box reloads the list. |
| File incomplete (D-10) | "Download faulty" (only after three new tries) | Load again later, else check the file on the server. |
| Cover missing (D-11) | Nothing; the book has the box's placeholder card | Nothing, or choose a cover in the app. |
| SD card cannot be written (D-12) | "Cannot save" | Check the SD card. |
| A book is loading already (D-13) | "Loads next" | Nothing; it comes after. |
| Cancelled (D-14) | "Download cancelled" | Nothing. Half files are deleted. |
| Format the box does not play, e.g. m4b (D-15) | "Format not supported" | Stream it, or put the book on the server as mp3 or flac. |
