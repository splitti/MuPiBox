# Audiobookshelf for MuPiBox Classic

[Deutsch](README.md)

This extension connects the box to your own [Audiobookshelf](https://www.audiobookshelf.org) server. The box only talks to the server whose address you enter. With OIDC, your browser also talks to the server's sign-in service.

> Status: version 0.2.0 (connection, sign-in and the view on the display). Playback comes with the next version. This guide grows with it.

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

Every minute the box checks whether the server can be reached, and every 10 minutes whether the account is still valid. "Sign in again" can therefore show up to 10 minutes late. When you save the settings, the box checks right away.

## Signing out and removing

- **Sign out** (button in the "Sign-in" line) ends the session on the server and deletes the sign-in on the box.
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
