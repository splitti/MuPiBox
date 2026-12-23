// Who is this CD? The names of the tracks and the cover for an audio CD in the drive, from the internet.
//
// Order: CD-TEXT first (the names the disc carries itself: no internet, read by cd-drive.js), then Discogs and MusicBrainz
// (each can be switched off). A disc with CD-TEXT is done with that - the internet is asked only when the disc has none.
//  - Discogs cannot be asked by the disc's table of contents (its API searches by text and by barcode only, and only with
//    an access token of the user's own). So it is asked with the barcode the disc carries (the media catalog number,
//    when the disc has one) - and its answer is taken only when its track list fits the disc (same number of tracks,
//    about the same lengths). No token, no barcode, nothing found, or no fit: the next one.
//  - MusicBrainz knows the disc by its id (made from the table of contents: exact), or by a likeness of the table of
//    contents. The cover comes from the Cover Art Archive.
// Pure logic over `fetch` (passed in), so it runs in a test without the internet.

const { createHash } = require('node:crypto')

const USER_AGENT = 'MuPiBox/5 ( https://github.com/splitti/MuPiBox )'
const TIMEOUT_MS = 10000

/**
 * MusicBrainz's disc id: SHA-1 over the first and last track and the 99 track offsets (frames, with the 2 seconds of lead-in
 * added; 0 for a track the disc does not have), the end of the disc at place 0 - in a base64 of its own.
 * `lbas`: the start of tracks first..last and then the end of the disc, as the drive tells them (without the lead-in).
 */
function musicBrainzDiscId(first, last, lbas) {
  const offsets = new Array(100).fill(0)
  offsets[0] = lbas[lbas.length - 1] + 150
  for (let i = 0; i <= last - first; i++) offsets[first + i] = lbas[i] + 150
  const hex2 = (n) => n.toString(16).toUpperCase().padStart(2, '0')
  const hex8 = (n) => n.toString(16).toUpperCase().padStart(8, '0')
  const text = hex2(first) + hex2(last) + offsets.map(hex8).join('')
  return createHash('sha1').update(text).digest('base64').replace(/\+/g, '.').replace(/\//g, '_').replace(/=/g, '-')
}

/** The table of contents as MusicBrainz's `toc` parameter: first track, last track, end of the disc, the track starts. */
function musicBrainzToc(first, last, lbas) {
  return [first, last, lbas[lbas.length - 1] + 150, ...lbas.slice(0, -1).map((l) => l + 150)].join('+')
}

/** The track lengths of the disc in seconds, from where the tracks start (75 frames a second). */
function trackSeconds(lbas) {
  return lbas.slice(0, -1).map((start, i) => (lbas[i + 1] - start) / 75)
}

/** What the disc's own CD-TEXT says ({ album, artist, titles, artists } as cd-drive.js reads it): the info, or null when there is nothing. */
function fromCdText(cdtext, count) {
  const text = (value) => String(value ?? '').trim()
  const titles = Array.isArray(cdtext?.titles) ? cdtext.titles.map(text) : []
  const album = text(cdtext?.album)
  if (!album && !titles.some(Boolean)) return null
  const artist = text(cdtext?.artist)
  return {
    source: 'cdtext',
    artist,
    album,
    year: '',
    genre: '',
    tracks: Array.from({ length: count }, (_, i) => {
      const own = text(cdtext?.artists?.[i])
      return { position: i + 1, title: titles[i] ?? '', ...(own && own !== artist ? { artist: own } : {}) }
    }),
    coverUrl: null,
    coverHeaders: {},
  }
}

// ---------- covers from the book catalogues (for a disc whose names came without a picture: CD-TEXT) ----------

/** The name of the album as a book title: "Den hemliga koden CD 1" -> "Den hemliga koden" (a disc number is no part of the title). */
function bookTitle(album) {
  return String(album ?? '')
    .replace(/[\[(]?\b(?:cd|disc|disk|skiva|cd-skiva)\s*\d+\b[\])]?/gi, ' ')
    .replace(/\s+[-–:]\s*$/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/** A text for comparing: lower case, no accents, letters and digits only, one space between the words. */
const plain = (text) => String(text ?? '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/**
 * Is a hit of a catalogue this book? The title has to match (one holds the other), and when both sides know an author, one of them too.
 * The author is not asked for a title of two or more words that is the same word for word: the artist of an audio book is often
 * the reader, not the author. A title of one word ("Hamlet") is too common for that.
 */
function sameBook(hit, title, artist) {
  const a = plain(hit.title)
  const b = plain(title)
  if (a.length < 3 || b.length < 3 || !(a === b || a.includes(b) || b.includes(a))) return false
  const wanted = plain(artist)
  const authors = (hit.authors ?? []).map(plain).filter(Boolean)
  if (!wanted || authors.length === 0 || (a === b && a.includes(' '))) return true
  return authors.some((name) => name.includes(wanted) || wanted.includes(name))
}

/** Open Library: the cover of the first book that is this one. */
async function coverOpenLibrary({ title, artist }, fetchImpl) {
  const query = `title=${encodeURIComponent(title)}${artist ? `&author=${encodeURIComponent(artist)}` : ''}&limit=8&fields=title,author_name,cover_i`
  const found = await getJson(fetchImpl, `https://openlibrary.org/search.json?${query}`)
  const hit = (found?.docs ?? []).find((d) => Number.isInteger(d.cover_i) && sameBook({ title: d.title, authors: d.author_name }, title, artist))
  return hit ? `https://covers.openlibrary.org/b/id/${hit.cover_i}-L.jpg?default=false` : null
}

/** Google Books: the cover of the first book that is this one. */
async function coverGoogleBooks({ title, artist, key }, fetchImpl) {
  const q = `intitle:"${title}"${artist ? ` inauthor:"${artist}"` : ''}`
  // (without a key of one's own Google answers 429 "Quota exceeded ... limit 0": lookupCover asks only with a key)
  const found = await getJson(fetchImpl, `https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=8&printType=books&fields=items(volumeInfo(title,authors,imageLinks))${key ? `&key=${encodeURIComponent(key)}` : ''}`)
  for (const item of found?.items ?? []) {
    const info = item.volumeInfo ?? {}
    const links = info.imageLinks ?? {}
    const url = links.extraLarge ?? links.large ?? links.medium ?? links.thumbnail
    if (url && sameBook({ title: info.title, authors: info.authors }, title, artist)) return String(url).replace(/^http:/, 'https:').replace(/&edge=curl/, '')
  }
  return null
}

/** The address of a cover for the album from Open Library, then Google Books; null when neither has one that fits. Never rejects. */
async function lookupCover({ album, artist }, { sources = {}, googleKey = '', fetchImpl = fetch, log = () => {} } = {}) {
  const title = bookTitle(album)
  if (title.length < 3) return null
  for (const [name, off, ask] of [
    ['Open Library', sources.openlibrary === false, () => coverOpenLibrary({ title, artist }, fetchImpl)],
    ['Google Books', sources.googlebooks === false || !googleKey, () => coverGoogleBooks({ title, artist, key: googleKey }, fetchImpl)],
  ]) {
    if (off) continue
    try {
      const url = await ask()
      if (url) {
        log(`${name}: cover for "${title}"`)
        return url
      }
      log(`${name}: no cover for "${title}"`)
    } catch (err) {
      log(`${name}: ${err.message}`)
    }
  }
  return null
}

// A request that gives up after `ms` (the timer does not keep the process alive, and is gone when the answer is in)
async function request(fetchImpl, url, options, ms) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  timer.unref?.()
  try {
    return await fetchImpl(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function getJson(fetchImpl, url, headers = {}) {
  const res = await request(fetchImpl, url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers } }, TIMEOUT_MS)
  if (res.status === 404) return null
  // (the address without its query: that may carry a key of the user's own - it must not end up in the log)
  if (!res.ok) throw new Error(`${new URL(url).origin}${new URL(url).pathname}: HTTP ${res.status}`)
  return res.json()
}

const creditOf = (credit) =>
  Array.isArray(credit) ? credit.map((c) => `${c.name ?? c.artist?.name ?? ''}${c.joinphrase ?? ''}`).join('').trim() : ''

/** The year of "1991-09-24", 1991 or "1991": a text of four digits, or '' */
const yearOf = (value) => (/^(\d{4})/.exec(String(value ?? ''))?.[1] ?? '')
const capitalized = (text) => (typeof text === 'string' && text ? text.charAt(0).toUpperCase() + text.slice(1) : '')

/** Do the lengths of a list of tracks fit the disc's? (same count; most of them within 4 seconds - a pressing may differ) */
function fitsDisc(seconds, disc) {
  if (!disc || seconds.length !== disc.length) return false
  const known = seconds.map((s, i) => [s, disc[i]]).filter(([s]) => Number.isFinite(s) && s > 0)
  if (known.length === 0) return true // (no lengths given: the count has to do)
  const near = known.filter(([s, d]) => Math.abs(s - d) <= 4).length
  return near / known.length >= 0.8
}

/** "3:45" or "1:02:03" -> seconds; NaN when empty */
function discogsSeconds(text) {
  if (String(text ?? '').trim() === '') return Number.NaN
  const parts = String(text ?? '').split(':').map(Number)
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return Number.NaN
  return parts.reduce((total, n) => total * 60 + n, 0)
}

/** Discogs by the disc's barcode; null when there is no token, no barcode, no release or none that fits. */
async function lookupDiscogs({ barcode, token, lbas }, fetchImpl) {
  if (!token || !barcode) return null
  const auth = { Authorization: `Discogs token=${token}` }
  const found = await getJson(fetchImpl, `https://api.discogs.com/database/search?type=release&barcode=${encodeURIComponent(barcode)}&per_page=5`, auth)
  const disc = trackSeconds(lbas)
  for (const hit of (found?.results ?? []).slice(0, 5)) {
    const release = await getJson(fetchImpl, `https://api.discogs.com/releases/${hit.id}`, auth)
    const tracks = (release?.tracklist ?? []).filter((t) => (t.type_ ?? 'track') === 'track')
    if (!fitsDisc(tracks.map((t) => discogsSeconds(t.duration)), disc)) continue
    const image = (release.images ?? []).find((i) => i.type === 'primary') ?? release.images?.[0]
    return {
      source: 'discogs',
      artist: (release.artists ?? []).map((a) => `${a.name.replace(/\s\(\d+\)$/, '')}${a.join && a.join !== ',' ? ` ${a.join} ` : ', '}`).join('').replace(/[,\s]+$/, ''),
      album: release.title,
      year: yearOf(release.year),
      genre: release.genres?.[0] ?? '',
      tracks: tracks.map((t, i) => ({ position: i + 1, title: t.title, ...(Array.isArray(t.artists) && t.artists.length ? { artist: t.artists.map((a) => String(a.name ?? '').replace(/\s\(\d+\)$/, '')).filter(Boolean).join(', ') } : {}) })),
      coverUrl: image?.uri ?? hit.cover_image ?? null,
      coverHeaders: auth,
    }
  }
  return null
}

/** MusicBrainz by the disc's id, else by the likeness of its table of contents. null when it does not know the disc. */
async function lookupMusicBrainz({ first, last, lbas }, fetchImpl) {
  const id = musicBrainzDiscId(first, last, lbas)
  const toc = musicBrainzToc(first, last, lbas)
  const url = `https://musicbrainz.org/ws/2/discid/${id}?toc=${toc}&inc=recordings+artist-credits+genres&fmt=json`
  const found = await getJson(fetchImpl, url)
  const count = last - first + 1
  for (const release of found?.releases ?? []) {
    // the medium of the release that is this disc (by id), else one with as many tracks
    const media = release.media ?? []
    const medium = media.find((m) => (m.discs ?? []).some((d) => d.id === id)) ?? media.find((m) => (m.tracks ?? []).length === count)
    if (!medium || (medium.tracks ?? []).length !== count) continue
    return {
      source: 'musicbrainz',
      artist: creditOf(release['artist-credit']),
      album: release.title,
      year: yearOf(release.date),
      genre: capitalized(release.genres?.[0]?.name),
      tracks: medium.tracks.map((t, i) => ({ position: i + 1, title: t.title, ...(creditOf(t['artist-credit']) ? { artist: creditOf(t['artist-credit']) } : {}) })),
      coverUrl: release['cover-art-archive']?.front ? `https://coverartarchive.org/release/${release.id}/front-500` : null,
      coverHeaders: {},
    }
  }
  return null
}

/**
 * Discogs first, then MusicBrainz. A failure of one (no internet, a refused token) is no reason to skip the other.
 * `disc`: { first, last, lbas, barcode?, cdtext? }; `token`: the Discogs token or ''; `sources`: { cdtext, discogs, musicbrainz, openlibrary,
 * googlebooks } - false switches one off (the last two are for the covers); `googleKey`: the key for Google Books (optional).
 * Resolves to the info or null; never rejects.
 */
async function lookupDisc(disc, { token = '', sources = {}, googleKey = '', fetchImpl = fetch, log = () => {} } = {}) {
  if (!Array.isArray(disc?.lbas) || disc.lbas.length < 2) return null
  // (names without a picture - CD-TEXT, a MusicBrainz release without one - may get it from the book catalogues)
  const withCover = async (info) => {
    if (info.coverUrl || !info.album) return info
    const coverUrl = await lookupCover(info, { sources, googleKey, fetchImpl, log })
    return coverUrl ? { ...info, coverUrl, coverHeaders: {} } : info
  }
  // (CD-TEXT with an album but no title of a track: the services may know the titles, so this one waits as the last resort)
  let fallback = null
  for (const [name, ask] of [
    ...(sources.cdtext === false ? [] : [['CD-Text', async () => fromCdText(disc.cdtext, disc.last - disc.first + 1)]]),
    ...(sources.discogs === false ? [] : [['Discogs', () => lookupDiscogs({ barcode: disc.barcode, token, lbas: disc.lbas }, fetchImpl)]]),
    ...(sources.musicbrainz === false ? [] : [['MusicBrainz', () => lookupMusicBrainz(disc, fetchImpl)]]),
  ]) {
    try {
      const info = await ask()
      if (info) {
        log(`${name}: ${info.artist} - ${info.album}`)
        if (info.source === 'cdtext' && !info.tracks.some((track) => track.title)) {
          fallback = info
          continue
        }
        return await withCover(info)
      }
      log(`${name}: nothing found`)
    } catch (err) {
      log(`${name}: ${err.message}`)
    }
  }
  return fallback ? await withCover(fallback) : null
}

/** The picture of the info as a JPEG/PNG in `bytes`, or null (a cover is nice to have, never a reason to lose the names). */
async function downloadCover(info, fetchImpl = fetch) {
  if (!info?.coverUrl) return null
  try {
    const res = await request(fetchImpl, info.coverUrl, { headers: { 'User-Agent': USER_AGENT, ...(info.coverHeaders ?? {}) }, redirect: 'follow' }, TIMEOUT_MS * 2)
    if (!res.ok) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    const isImage = (bytes[0] === 0xff && bytes[1] === 0xd8) || (bytes[0] === 0x89 && bytes[1] === 0x50)
    return isImage && bytes.length < 8 * 1024 * 1024 ? bytes : null
  } catch {
    return null
  }
}

module.exports = { bookTitle, lookupCover, fromCdText, musicBrainzDiscId, musicBrainzToc, trackSeconds, fitsDisc, discogsSeconds, lookupDiscogs, lookupMusicBrainz, lookupDisc, downloadCover }
