# Phone stream: looking up covers on the internet

A phone does not send the cover along by Bluetooth. The extension [Phone stream](handy-stream.md) therefore asks the internet for it: once
for each album (or each title), it remembers the result, and the page “Handy” shows the picture. This page describes

1. what you can set in the web app,
2. how a source is built (address, **path to the picture in the JSON answer**, **allowed picture address**, name comparison),
3. how to **try out** changes without a box and a phone (`tools/phone-cover-try.js`),
4. how to **enter your own source in the web app** (four fields: name, address, path to the picture and server of the pictures, with the rules that apply there),
5. how to add a new source **in the code** (with a worked example).

The code for this is in `extensions/phone/covers.js` (the sources and the search) and in `extensions/phone/api.js` (`lookupCover`).

## 1. What you set in the web app

Web app → Settings → System → Handy-Stream (the extension must be switched on), card “Cover sources”.

| Setting | Meaning |
|---|---|
| **Search for covers on the internet** | Main switch. Off: nothing is asked, the page shows a phone symbol. |
| **Order of the sources** | By dragging the handle. The top source is asked first; **the first one with a hit wins**, the others are then not asked any more. |
| **Own source** | one source of your own made of four fields (name, address, path to the picture, server of the pictures), see section 4 |
| **Apple (iTunes)**, **Sveriges Radio**, **ARD Audiothek** | Each source can be switched off on its own. A switched-off source is skipped, its place in the order stays. |

This is stored in the settings `coverOrder` (text, e.g. `itunes,sr,ard`), `coverItunes`, `coverSr` and `coverArd`
(on/off). A name in `coverOrder` that is not a source is ignored; a source that is missing there comes last.

**What happens when you change something?** The box remembers for each album what was found (also “nothing found”). If you change
the sources or their order, it forgets all of that and asks anew on the next round (every 2 seconds). If no source could be
reached (no internet), it does **not** remember “no cover” but asks again later.

**Which source for what?**

| Source | Knows | Is asked with |
|---|---|---|
| Apple (iTunes) | Music: albums and singles | artist + album (else title) |
| Sveriges Radio | Programmes, episodes and channels of SR (Swedish). The SR Play app sends the title of the **episode**; artist and album are only a date line there | title of the episode, then name of the programme / the channel |
| ARD Audiothek | Programmes and podcasts of the ARD, also of BR, NDR, WDR, SWR, HR, MDR, rbb, Deutschlandfunk (audiobooks, radio plays) | artist, else album, else title (podcast apps mostly call the programme “artist”) |

If you move **ARD Audiothek** to the top, audiobooks and podcasts are looked up first and Apple only finds music after that.
That is faster if you listen almost only to podcasts; for music it costs one extra question.

## 2. How a source is built

A source is **data**, not code (with one exception, `rewrite`, below). It stands in the list `SOURCES` in `covers.js`:

```js
{
  id: 'itunes',                 // the name in coverOrder
  label: 'Apple (iTunes)',      // what it is called in the web app
  setting: 'coverItunes',       // the on/off switch in the manifest
  steps: [ { ... }, { ... } ],  // one or more questions, one after the other
}
```

A source has one or more **steps**. The first step whose answer gives a picture wins (Sveriges Radio has
three: the episode, the programme, the channel). A step has these fields:

| Field | Required | Meaning |
|---|---|---|
| `url` | yes | The address of the question. It holds placeholders for the phone, see below. |
| `method` | no | `GET` (default) or `POST`. |
| `headers` | no | Additional header lines, e.g. `{ 'content-type': 'application/json' }` (the `user-agent` is always `MuPiBox`). |
| `body` | no | The body of a POST as a JSON object; texts in it may hold placeholders. |
| `cacheHours` | no | For lists that hardly change (all programmes of a broadcaster): the answer is kept for that many hours instead of being fetched again for every title. |
| `items` | no | **Path to the list** of entries in the answer. Empty: the answer itself is the list (or, if it is an object, a single entry). |
| `image` | yes | **Path to the picture** inside an entry. |
| `allow` | yes | Regular expression: **the allowed picture address**. If the address does not match, the entry is skipped. |
| `rewrite` | no | A function that turns the address found into the one used (a larger version, another picture server). |
| `name`, `names`, `match` | no | The entry must fit the title of the phone, see “Name comparison”. |

### Placeholders in `url` and `body`

| Notation | Becomes |
|---|---|
| `{title}`, `{artist}`, `{album}` | the title, artist or album that the phone reports |
| `{artist\|album\|title}` | the **first** of them that is not empty |
| `{artist+album\|title}` | all those named that are there, **joined with spaces** (here: artist, then album or, if there is none, the title) |

In an address the value is rewritten so that it may stand there (`Heast as net & so` → `Heast%20as%20net%20%26%20so`); in the
`body` it stays as it is. Every value is cut to 120 characters. **If a placeholder is empty** (the phone reports no album
and no title), this step is **skipped**: a question into the void is not asked.

Placeholders consist only of lower-case letters, `|` and `+`. GraphQL text such as `{ search(query: $q) { x } }` in the `body` is therefore
left alone.

### The path to the picture in the JSON answer

A path is a series of names separated by dots. A **number** means “entry number … of a list” (counting
starts at 0). If the way ends in nothing (name missing, value is not an object), the result is “nothing” and the entry does not count.

There are two notations that achieve the same:

1. **List + path in the entry** (the normal case, finds the first fitting entry): `items` points to the list, `image` to the
   picture **inside an entry**.
2. **A single way** without `items`: `image` is the whole path from the answer, e.g. `results.0.artworkUrl100`.

Real answers and the paths the extension uses for them (this is what the three built-in sources look like):

**Apple (iTunes)** — `GET https://itunes.apple.com/search?entity=album&limit=1&term=Hubert%20von%20Goisern%20Eswaramoi`

```json
{ "resultCount": 1,
  "results": [ { "collectionName": "Eswaramoi 1992-1998",
                 "artworkUrl60":  "https://is1-ssl.mzstatic.com/image/thumb/.../60x60bb.jpg",
                 "artworkUrl100": "https://is1-ssl.mzstatic.com/image/thumb/.../100x100bb.jpg" } ] }
```

`items: 'results'`, `image: 'artworkUrl100'` (equivalent: without `items`, `image: 'results.0.artworkUrl100'`). Apple names only a
small version (100 px); `rewrite` replaces `100x100bb` with `600x600bb`, the larger one is on the same server.

**Sveriges Radio, episode** — `GET https://web-api.sr.se/v1/search/episode?query=Molly%20Sand%C3%A9n%20%E2%80%93%20L%C3%A4ngtar%20efter%20n%C3%A4sta%20steg`

```json
{ "totalCount": 9,
  "hits": [ { "document": { "title": "Molly Sandén – Längtar efter nästa steg\n",
                            "programName": "P3 Musikdokumentär",
                            "imageUrl": "https://static-cdn.sr.se/images/5177/4d3f55f4-d62a-48d4-b4b0-ccbff060957f.jpg" } } ] }
```

`items: 'hits'`, `image: 'document.imageUrl'`, `name: 'document.title'`. The hits are loose (keyword search), so the title must be
**exactly** that of the phone (`match: 'equal'`; upper/lower case, punctuation and a line break at the end do not count). The picture is
2048 × 1152; `rewrite` asks SR’s picture service for 600 × 600 (`https://image-api.sr.se/v1/static/AA/<number>/<file>?w=600&h=600&q=75`).

**Sveriges Radio, programme and channel** — `GET https://api.sr.se/api/v2/programs/index?format=json&pagination=false` (and `.../channels?...`)

```json
{ "programs": [ { "name": "Lundströms Bokradio", "programimage": "https://static-cdn.sr.se/images/4381/21c5755d-....jpg?preset=api-default-square" } ] }
{ "channels": [ { "name": "P3",                   "image":        "https://static-cdn.sr.se/images/164/1adb95c9-....jpg?preset=api-default-square" } ] }
```

`items: 'programs'`, `image: 'programimage'`, `name: 'name'` — and for the channels `items: 'channels'`, `image: 'image'`. Both lists
are very short (about 500 and 50 entries) and hardly change, hence `cacheHours: 24`.

**ARD Audiothek** — `POST https://api.ardaudiothek.de/graphql` with the body `{ "query": "query($q: String, $limit: Int) { search(query: $q, limit: $limit) { programSets { nodes { title image { url } } } } }", "variables": { "q": "<programme>", "limit": 5 } }`

```json
{ "data": { "search": { "programSets": { "nodes": [
    { "title": "Radiowissen", "image": { "url": "https://api.ardmediathek.de/image-service/images/urn:ard:image:...?w={width}" } } ] } } } }
```

`items: 'data.search.programSets.nodes'`, `image: 'image.url'`, `name: 'title'`. The address holds the placeholder `{width}` (the
width in pixels, which the service does not fill in itself); `rewrite` puts in 600.

### The allowed picture address (`allow`)

The answer of a service is **foreign text**. The page “Handy” later loads the picture into the display’s browser, so this applies:
**what does not match `allow` is neither fetched nor shown.** A source that points to another address (a
tracking picture, a page of a third party, `http://` instead of `https://`) cannot smuggle in a picture this way.

`allow` is a regular expression (JavaScript) that is checked against the address **as it stands in the answer** (before `rewrite`).
Rules that have proved their worth:

- Begin with `^https:\/\/` (no `http`, no part in the middle). The `^` at the start is important: without it
  `https://evil.example/?u=https://static-cdn.sr.se/…` matches too.
- **Fix the server name**, not just “any picture”: `^https:\/\/[a-z0-9-]+\.mzstatic\.com\/` (Apple’s picture server),
  `^https:\/\/static-cdn\.sr\.se\/`, `^https:\/\/api\.ardmediathek\.de\/`. Write dots in the name as `\.`, otherwise the dot stands for
  “any character”.
- More exact is better: for the episode search of SR it is `^https:\/\/static-cdn\.sr\.se\/images\/\d+\/[\w-]+\.(?:jpe?g|png|webp)$`, so that
  `rewrite` can take the path apart safely.
- `rewrite` may redirect the address **to another server** (SR: `static-cdn.sr.se` → `image-api.sr.se`). The new
  address is **not** checked against `allow` again: it comes from the code, not from the answer. That is why `rewrite` is in the
  code and not in the settings.

The display’s browser shows only addresses that the extension gives in the status answer (`GET /api/ext/phone/now`, field `cover`);
if the field is empty, the page shows the phone symbol.

### Name comparison (`name`, `names`, `match`)

Some sources give **several hits** for a loose search (the ARD finds ten programmes for “Sofie”). So that no
foreign picture appears, a step can demand that the name of the entry fits the phone:

- `name`: the path to the name **in the entry** (e.g. `title`, `document.title`, `name`);
- `names`: which details of the phone are compared (`['artist', 'album', 'title']`);
- `match`: how to compare. Only the **wording** is compared: lower case, without punctuation
  (`Lundströms Bokradio` = `lundströms bokradio`).

| `match` | Hit if … | When? |
|---|---|---|
| `equal` | the name is exactly the text of the phone | loose search, but the title is unambiguous (SR episodes) |
| `either` | one **contains** the other (phone text in the name or vice versa) | The app appends something (“Programme – Episode 3”) or shortens (ARD) |
| `part` | equal, or the name (from six letters) is part of the phone’s text; if there are several, the longest wins | long list of short names (SR: “P3” must not hit every title with “P3”) |

Without `name`, the **first** entry whose picture address is allowed counts (Apple: `limit=1`, the search is exact enough already).

## 3. Trying it out: `tools/phone-cover-try.js`

You need neither box nor phone: the script runs with Node (18 or later) on your own computer and uses the same files
as the extension (`extensions/phone/covers.js`).

### 3.1 `find`: the built-in sources as on the box

```powershell
node tools/phone-cover-try.js find --artist "Hubert von Goisern" --album "Eswaramoi 1992-1998" --title "Koa Hiatamadl"
node tools/phone-cover-try.js find --title "Molly Sandén – Längtar efter nästa steg" --sources sr,ard
```

Output (excerpt): every question that is asked and what became of it:

```
  GET https://itunes.apple.com/search?entity=album&limit=1&term=Hubert%20von%20Goisern%20Eswaramoi%201992-1998
  itunes: picture https://is1-ssl.mzstatic.com/image/thumb/.../600x600bb.jpg
Cover: https://is1-ssl.mzstatic.com/image/thumb/.../600x600bb.jpg
```

The line after the question says what happened to the answer:

| Line | Meaning |
|---|---|
| `<source>: picture <address>` | Hit, this is the picture (after `rewrite`) |
| `<source>: no entry that fits` | The answer came, but no entry had an allowed picture or the fitting name |
| `<source>: answer 404` (or 410, 500) | The service refused the question; the source is lost for this question |
| `<source>: nothing to ask (a field the question needs is empty)` | A placeholder was empty (e.g. no title given) |
| `(list from the day before)` | The list came from the cache |

`--sources` takes the names from `coverOrder`; without it all three are asked in the default order.

### 3.2 `probe`: try out a new source or another path

`probe` asks **one** question, shows the shape of the answer, lists all the places where **a picture could be**, and says
what the extension would take from the details. Nothing is saved, you only change the options until the result is right.

```powershell
node tools/phone-cover-try.js probe "https://itunes.apple.com/search?entity=album&limit=3&term={artist+album|title}" `
  --artist "Hubert von Goisern" --album Eswaramoi `
  --items results --image artworkUrl100 --allow "^https://[a-z0-9-]+\.mzstatic\.com/"
```

| Option | Corresponds to the field |
|---|---|
| (first argument) | `url`, with the same placeholders |
| `--artist --album --title` | the details that the phone would report |
| `--method POST --body '{...}'` | `method`, `body` (JSON, placeholders allowed) |
| `--items <path>` | `items` |
| `--image <path>` | `image` |
| `--allow <regex>` | `allow` (without the slashes around it, upper/lower case does not matter) |
| `--name <path> --names artist,album,title --match equal\|either\|part` | `name`, `names`, `match` |

The output has three parts:

1. **The shape of the answer** (`results: list of 1`, `results.0.artworkUrl100 = "https://…"`, …): this is where you read how the paths are called.
2. **Places that look like a picture** (`places that look like a picture`): everything that begins with `http` and looks like a picture.
   You take the path from there. Example: if it says `results.0.artworkUrl100`, then `--items results --image artworkUrl100` is right
   (the part up to the number is `items`, the rest `image`).
3. **What the extension would take** (`with --items … --image … the extension takes:`): the picture address or `(nothing: …)`. After it
   come the most common reasons: wrong path, no entry that fits the title, or an address that is not allowed.

`probe` applies **no `rewrite`** (that is code): you see the address as the answer gives it, in the example the
`100x100bb` version. `find` shows the address after `rewrite`.

### 3.3 What you can change and try out

| Change | Effect / what to check |
|---|---|
| `--image artworkUrl60` instead of `artworkUrl100` | smaller picture; if the path is right, only the size in the address changes |
| change `--items results` (e.g. `result`) | `(nothing …)` and `--items points at something that is not a list`: the path to the list is wrong |
| change a number in the path (`results.1.…`) | the second instead of the first entry; this shows whether the answer has several at all |
| `limit=1` → `limit=5` in the address | Apple gives more entries; without `name` the first one with an allowed picture is still taken |
| `entity=album` → `entity=song` (iTunes) | other entries: `artworkUrl100` exists there too, the path stays the same, the hits change |
| `country=DE` on the iTunes address | stores differ; some albums exist in one only |
| `--allow` too narrow (`…\.example\.com`, the service gives `cdn.example.net`) | `(nothing …)`: the address is there but not allowed; first try `^https://`, then enter the server name |
| leave out `--allow` | `^https?://`: everything allowed; **only for trying**, never like this in `SOURCES` |
| `--match equal` → `either` → `part` | from strict to loose; too loose shows wrong pictures, too strict none at all |
| `--names title` → `artist,album,title` | what the entry is compared with |
| SR: `--image programimagewide` instead of `programimage` | the wide version (16:9) instead of the square one; the display shows a square, so the extension takes `programimage` |
| SR: `--image programimagetemplate` | the same file **without** `?preset=…`, i.e. in full size (too large for a Pi) |

If `probe` shows nothing although the service’s web page has pictures, the service often answers with **HTML** instead of JSON (`the answer is
not JSON`): then there is no interface there that the extension can read. The extension reads only JSON.

## 4. Entering your own source in the web app

Web app → Settings → System → Handy-Stream → card “Cover sources”, below the list of the order. There is **one own source** made of four
fields; if all four are empty, it does not count. In the list “Order of the sources” it is called **Own source** and can be
moved there like the others. To switch it off, empty the four fields.

| Field | Required | What goes in | Corresponds to the field |
|---|---|---|---|
| **Name** | yes | a name for you, up to 40 characters | (display only) |
| **Address** | yes | the address of the search, with at least one placeholder from section 2 (`{artist}`, `{album}`, `{title}`, `{artist\|album\|title}` etc.) | `url` |
| **Path to the picture** | yes | the **whole way** to the picture address in the JSON answer, e.g. `results.0.image` or `data.0.cover.url`; a number is a place in a list | `items: ''` and `image` |
| **Server of the pictures** | yes | only the **name** of the server the pictures come from, e.g. `img.example.de`; `*.example.de` allows all its sub-servers | `allow` (built from it) |

A **path to the picture** such as `results.0.image` means: in the answer take the name `results`, in it the first entry (counting from 0),
in it `image`. It is notation 2 from section 2, a way from the answer. **Exactly the given place** is always read (the
first hit if you write `0`); choosing an entry by its name is something only the built-in sources can do. So the search should
be asked so that the first hit is the right one (for example `limit=1`).

Example, the search of Apple (only Apple’s small 100-pixel version, there is no `rewrite` here):

| Name | Address | Path to the picture | Server of the pictures |
|---|---|---|---|
| Apple small | `https://itunes.apple.com/search?entity=album&limit=1&term={artist+album\|title}` | `results.0.artworkUrl100` | `*.mzstatic.com` |

**The rules that apply to own sources.** The box fetches the address that someone typed in and allows pictures from there.
So the extension checks more strictly than for the built-in sources (`buildCustom` in `covers.js`):

- **`https://` and a name on the internet.** No IP address, no port (`:8080`), no login in the address (`user:pw@`),
  no name from the home network (`.local`, `.lan`, `.home`, `.internal`, `localhost` and the like). The server name must not
  contain a placeholder.
- **The address is checked at every question.** The extension asks the name service where the name points to and does **not** ask if
  even one of the addresses belongs to this box, a device in the home network or a special range (10.x, 127.x, 169.254.x, 172.16–31.x,
  192.168.x, 100.64–127.x, fe80::, fc00::/7). If a name only points into the home network between this check and the connection, https stops it: a router or NAS has no certificate for that name, so no question reaches it.
- **No redirect.** If the server answers with a pointer to another address, the question is aborted: the other address would not have been
  checked.
- **Only pictures from the given server**, with `https://` (`allow`, see section 2). `img.example.de` does **not** allow `img.example.de.evil.example` and
  `evil.example/https://img.example.de/`.
- **The path** consists only of letters, digits, `_`, `-` and dots (at most 80 characters). There is no choice with brackets
  (`a[0]`) and no expressions.
- **Only `GET`**, no header lines, no body: a source that needs a key or a POST belongs in the code (section 5).
- **At most 2 MB of answer** (by the server’s statement), 8 seconds of time.
- It is stored in a file of the extension (`cover-sources.json` in the data folder), not in the settings; changes apply at once,
  the box asks for all covers anew.

If a detail is wrong, the card saves **nothing** and says what is wrong (name, address, placeholder, path to the picture or
server of the pictures). What a source then does can be seen with the script:

```powershell
node tools/phone-cover-try.js find --artist "radioWissen" --custom quelle.json --sources custom1
```

`quelle.json` is a list with the card’s source (one entry), the names of the fields are the keys: `[{ "name": "BR", "url": "https://…{title}",
"image": "items.0.cover.url", "host": "img.example.de" }]`. The script checks it with the same rules (`row 2: the field "url" is wrong`) and
then asks like the box. So you first find path and server with `probe` (which shows the whole path as `results.0.artworkUrl100`),
try the source with `find --custom` and only then enter it in the web app.

## 5. Adding a new source in the code (example)

For a source that needs **more** than the one source from section 4 (choosing an entry by its name, converting the picture address as for Apple and SR, a POST as for the ARD, several steps), you write it in the code; it takes only a few lines. As an example an
**invented** source `br` for a service that answers on `https://api.example-br.de/search?q=<text>` with
`{ "items": [ { "name": "…", "cover": { "url": "https://img.example-br.de/….jpg" } } ] }`. (The **Bayerischer Rundfunk**
itself is already covered through the ARD Audiothek: there “radioWissen”, for example, gives the programme “Radiowissen” of Bayern 2 with a picture.
So the example is only a template, not a finished BR source.)

1. **Check the interface.** `node tools/phone-cover-try.js probe "https://api.example-br.de/search?q={artist|album|title}" --artist "radioWissen"`
   Is the answer JSON? Which places look like a picture? Here: `items.0.cover.url`, the list is `items`, in the entry
   `cover.url`, the name `name`.
2. **Change options until `probe` names the right picture:**
   `--items items --image cover.url --allow "^https://img\.example-br\.de/" --name name --names artist,album,title --match either`
3. **Enter it in `SOURCES`** (`extensions/phone/covers.js`):

   ```js
   {
     id: 'br',
     label: 'BR',
     setting: 'coverBr',
     steps: [
       {
         url: 'https://api.example-br.de/search?q={artist|album|title}',
         items: 'items',
         name: 'name',
         names: ['artist', 'album', 'title'],
         match: 'either',
         image: 'cover.url',
         allow: /^https:\/\/img\.example-br\.de\//i,
       },
     ],
   },
   ```

4. **In the manifest** (`extensions/phone/manifest.json`):
   - under `settings`: `"coverBr": { "type": "boolean", "default": true }`;
   - under `ui.items` at the entry `coverOrder` in `choices`: `{ "value": "br", "label": "BR" }`, and
     extend the `default` of `coverOrder` (in `settings`) by `br`: `"itunes,sr,ard,br"`;
   - a switch `{ "key": "coverBr", "label": "BR", "help": "…" }` among the other sources.
5. **Translate the texts.** The help text of the new switch goes (in German) into all language files
   `src/backend-api/src/mupi-app/i18n/<language>.json` (the key is the German text) and into `_source.json`. Brand names like “BR”
   need no translation.
6. **Test.** In `extensions/phone/test/phone.test.js` write a test after the pattern “the picture in an answer”
   (`covers.pickCover(step, answer, track)` with a real answer, one with a foreign picture server and one without a hit).
   `node --test extensions/phone/test/phone.test.js`.
7. **Raise the version** (`manifest.json`), pack (`node tools/mpx/pack.mjs phone`), extend this page (`src/backend-api/src/manual/content/de/erweiterungen/handy-stream-cover.md`, and the translations next to it).

## 6. Limits and notes

- **JSON only**, `GET` or `POST` only, no login, no keys in the address: services that need a key do not
  belong in a program that runs on many boxes.
- **One question per title and source**, never more (the cache holds the last 100 albums). The services are public
  interfaces: observe the terms of use; the extension identifies itself with `user-agent: MuPiBox`.
- **Unofficial interfaces can change.** The episode search of Sveriges Radio (`web-api.sr.se`) is the search of the
  web site; the open SR interface has no search any more (answer 410). If SR changes the answer, this step drops out quietly
  (`no entry that fits` or `answer 4xx`), and the next steps are asked. `phone-cover-try.js find` shows it at once.
- **The title has to say something.** If an app reports neither artist nor album nor title, nothing is asked.

## 7. Where things are

| File | Content |
|---|---|
| `extensions/phone/covers.js` | `SOURCES`, `sourceOrder`, `fill`, `getPath`, `pickCover`, `createCoverFinder`, for the own source `buildCustom`, `isPublicAddress` |
| `extensions/phone/api.js` | `lookupCover` (when to ask, cache, `coverKey`), `readSettings` |
| `extensions/phone/manifest.json` | the settings `coverLookup`, `coverOrder`, `coverItunes`, `coverSr`, `coverArd` and the card “Cover sources” |
| `extensions/phone/api.js` | also the routes `coverform` and `coversave` of the own source (only when signed in), the file `cover-sources.json` |
| `tools/phone-cover-try.js` | the script for trying out (`find`, `probe`, `find --custom`) |
| `extensions/phone/test/phone.test.js` | the tests (`covers.*`, “the finder …”, “the box asks the sources …”) |
