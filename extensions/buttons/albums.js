// Buttons & GPIO Input: the albums that were given a name in the library ("Button zuordnen"). A button whose action is "Album abspielen"
// names one of them; the name is what ties the two together, so an album can be swapped for another without touching the button.
// Plain functions and data, no files and no timers: the API part (api.js) does the reading, writing and playing.
'use strict'

// What of a medium of the library is kept: what it takes to start it again (the display starts it as it starts any tile), not where it
// was left. The same keys the NFC extension keeps for a tag, without the collections (an artist cover or a folder is no album).
const MEDIA_KEYS = [
  'type', 'category', 'artist', 'title', 'id', 'artistid', 'showid', 'playlistid', 'audiobookid', 'release_date', 'cover', 'artistcover',
  'shuffle', 'aPartOfAll', 'aPartOfAllMin', 'aPartOfAllMax', 'episodePick', 'spotify_url', 'tidalKind', 'range_from', 'range_to',
  'range_by', 'exclude_album_ids', 'jellyfinKind', 'audibleKind', 'nasPath', 'libraryPath', 'ownFiles', 'noResume', 'sorting', 'query',
]
const TYPES = ['library', 'nas', 'spotify', 'radio', 'rss', 'tidal', 'jellyfin', 'audible']
const MAX_ITEMS = 100
const MAX_NAME = 40

/** The part of a medium that is kept; null if it is none or cannot be started (a folder that only opens the next level, an artist). */
function sanitizeMedia(raw) {
  if (!raw || typeof raw !== 'object' || !TYPES.includes(raw.type)) return null
  if (raw.libraryIsContainer || raw.nasIsContainer || raw.browse) return null
  const media = {}
  for (const key of MEDIA_KEYS) {
    const value = raw[key]
    if (typeof value === 'string') media[key] = value.slice(0, 600)
    else if (typeof value === 'number' || typeof value === 'boolean') media[key] = value
    else if (Array.isArray(value) && value.every((v) => typeof v === 'string')) media[key] = value.slice(0, 200).map((v) => v.slice(0, 80))
  }
  if (!media.category) media.category = 'audiobook'
  const has = (k) => typeof media[k] === 'string' && media[k] !== ''
  const startable =
    (media.type === 'library' && (has('libraryPath') || (has('artist') && has('title')))) ||
    (media.type === 'nas' && has('nasPath')) ||
    (media.type === 'spotify' && (has('id') || has('playlistid') || has('showid') || has('audiobookid')) && !(has('artistid') && !has('id') && !has('playlistid'))) ||
    ((media.type === 'radio' || media.type === 'rss') && has('id')) ||
    (media.type === 'tidal' && has('id') && media.tidalKind !== 'artist') ||
    (media.type === 'jellyfin' && has('id') && ['album', 'playlist', 'book'].includes(media.jellyfinKind)) ||
    (media.type === 'audible' && has('id') && media.audibleKind === 'book')
  return startable ? media : null
}

/** The name of a medium as the user reads it ("Title – Artist"), short enough for a field of the app. */
function mediaLabel(media) {
  const title = String(media?.title ?? '').trim()
  const artist = String(media?.artist ?? '').trim()
  const text = title && artist && title !== artist ? `${title} – ${artist}` : title || artist || String(media?.libraryPath ?? media?.id ?? '').split('/').pop() || 'Medium'
  return text.slice(0, 90)
}

/** A picture of the list in the app: an address of the box (/api/...) or of the web (https://...); '' if it is none. */
function sanitizeImage(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (text.length > 600) return ''
  const own = /^http:\/\/[^\s/"'<>\\]+(\/cover\/[\w\-.%]+)$/.exec(text)
  if (own) return own[1]
  return /^(\/api\/[\w\-./%?=&~+!()*,:;@]*|\/cover\/[\w\-.%]+|https:\/\/[^\s"'<>\\]+)$/.test(text) ? text : ''
}

// what makes a medium the same medium (not where it was left, not its picture)
const IDENTITY_KEYS = ['type', 'id', 'playlistid', 'showid', 'audiobookid', 'artistid', 'nasPath', 'libraryPath', 'tidalKind', 'jellyfinKind', 'audibleKind']

/** A string that is the same for the same album - the library entries without a path are told apart by artist and title. */
function albumKey(media) {
  if (!media || typeof media !== 'object') return ''
  const parts = IDENTITY_KEYS.map((key) => String(media[key] ?? ''))
  if (media.type === 'library' && !media.libraryPath) parts.push(String(media.artist ?? ''), String(media.title ?? ''))
  return JSON.stringify(parts)
}

/** The name as it is kept: no control characters, blanks squeezed, at most MAX_NAME characters; '' if nothing is left. */
function cleanName(value) {
  // eslint-disable-next-line no-control-regex
  return String(value ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim()
}

// (the names are the same without regard to upper and lower case: "Rot" and "rot" are one button)
const slot = (name) => cleanName(name).toLowerCase()

const emptyData = () => ({ version: 1, items: {} })

/** What was read from albums.json as data the code can rely on (a damaged or foreign file gives an empty store, never an error). */
function readData(raw) {
  const data = emptyData()
  if (!raw || typeof raw !== 'object' || typeof raw.items !== 'object' || raw.items === null) return data
  for (const item of Object.values(raw.items)) {
    const name = cleanName(item?.name)
    const media = sanitizeMedia(item?.media)
    if (!name || !media || Object.keys(data.items).length >= MAX_ITEMS) continue
    data.items[slot(name)] = { name, media, title: mediaLabel(media), cover: sanitizeImage(item.cover), assignedAt: Number(item.assignedAt) || 0, ...(item.gone === true ? { gone: true } : {}) }
  }
  return data
}

/**
 * Gives a medium to a name. Changes `data` and says what happened: { ok: true, previous } (previous: the title of the album the name had
 * before, '' if it was new) or { ok: false, error } with error 'bad_name', 'not_startable', 'full' or - when the name belongs to another
 * album and `replace` is not set - 'exists' (with `previous`).
 */
function assign(data, { name, media, cover, replace = false, now = Date.now() }) {
  const clean = cleanName(name)
  if (!clean) return { ok: false, error: 'bad_name' }
  const kept = sanitizeMedia(media)
  if (!kept) return { ok: false, error: 'not_startable' }
  const key = slot(clean)
  const old = data.items[key]
  const different = old && albumKey(old.media) !== albumKey(kept)
  if (different && !replace) return { ok: false, error: 'exists', previous: old.title }
  if (!old && Object.keys(data.items).length >= MAX_ITEMS) return { ok: false, error: 'full' }
  // (a name that is given again starts clean: the album may have come back)
  data.items[key] = { name: clean, media: kept, title: mediaLabel(kept), cover: sanitizeImage(cover) || sanitizeImage(kept.cover), assignedAt: now }
  return { ok: true, previous: different ? old.title : '' }
}

/** Takes a name away; true when it was there. */
function remove(data, name) {
  const key = slot(name)
  if (!Object.hasOwn(data.items, key)) return false
  delete data.items[key]
  return true
}

/** The entry of a name, or null. */
const find = (data, name) => data.items[slot(name)] ?? null

/** The entries that hold this medium (the names it has), by name. */
function forMedium(data, media) {
  const key = albumKey(media)
  return Object.values(data.items)
    .filter((item) => albumKey(item.media) === key)
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** The choices of the field "Album" of a button: [{ value: name, label, gone? }], by name (gone: a press found the album missing). */
function choices(data) {
  return Object.values(data.items)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((item) => ({ value: item.name, label: `${item.name} – ${item.title}`.slice(0, 120), ...(item.gone ? { gone: true } : {}) }))
}

// is `value` the path `base` or a path below it
const below = (value, base) => {
  const root = String(base ?? '').replace(/\/+$/, '')
  return root !== '' && (value === root || String(value ?? '').startsWith(`${root}/`))
}

/**
 * Takes away the names of albums that are gone from the library: those of the media in `media` (the same album, whatever its title),
 * and every album at or below `libraryPath` (a folder of the SD card) or `nasPath`. Returns the names that were taken away.
 */
function forget(data, { media = [], libraryPath = '', nasPath = '' } = {}) {
  const keys = new Set(
    (Array.isArray(media) ? media : [])
      .slice(0, 300)
      .map((m) => sanitizeMedia(m))
      .filter(Boolean)
      .map(albumKey),
  )
  const removed = []
  for (const [key, item] of Object.entries(data.items)) {
    if (keys.has(albumKey(item.media)) || below(item.media.libraryPath, libraryPath) || below(item.media.nasPath, nasPath)) {
      delete data.items[key]
      removed.push(item.name)
    }
  }
  return removed
}

/** Notes that a press found the album of a name missing (or there again); true when that changed something. */
function setGone(data, name, gone) {
  const item = find(data, name)
  if (!item || Boolean(item.gone) === gone) return false
  if (gone) item.gone = true
  else delete item.gone
  return true
}

/** The player's address for a medium, the same the display builds for a tap on a tile (PlayerService.playMedia); null when there is none. */
function playerPathOf(media) {
  const enc = encodeURIComponent
  const cover = (media.cover || media.artistcover || '').replace(/^https?:\/\/[^/]+(?=\/api\/)/, '')
  const coverQuery = cover ? `?cover=${enc(cover)}` : ''
  switch (media.type) {
    case 'library':
      return `musicsearch/library/album/${media.libraryPath ? String(media.libraryPath).split('/').filter(Boolean).map(enc).join(':') : `${enc(media.category ?? '')}:${enc(media.artist ?? '')}:${enc(media.title ?? media.id ?? '')}`}`
    case 'nas':
      return media.nasPath ? `musicsearch/nas/${enc(media.nasPath)}` : null
    case 'tidal':
      return media.id ? `musicsearch/tidal/${media.tidalKind === 'playlist' ? 'playlist' : 'album'}:${enc(media.id)}${coverQuery}` : null
    case 'jellyfin':
      return media.id ? `musicsearch/jellyfin/${media.jellyfinKind === 'playlist' || media.jellyfinKind === 'book' ? media.jellyfinKind : 'album'}:${enc(media.id)}${coverQuery}` : null
    case 'audible':
      return media.id ? `musicsearch/audible/book:${enc(media.id)}${coverQuery}` : null
    case 'spotify':
      if (media.playlistid) return `spotify/now/spotify:playlist:${enc(media.playlistid)}:0:0`
      if (media.id) return `spotify/now/spotify:album:${enc(media.id)}:0:0`
      if (media.showid) return `spotify/now/spotify:episode:${enc(media.showid)}:0:0`
      if (media.audiobookid) return `spotify/now/spotify:show:${enc(media.audiobookid)}:0:0`
      return null
    case 'radio':
    case 'rss':
      return media.id ? `${media.type}/${enc(media.id)}/${enc(media.title ?? '')}:title:artist:${enc(media.artist ?? '')}${coverQuery}` : null
    default:
      return null
  }
}

module.exports = { MAX_NAME, sanitizeMedia, mediaLabel, sanitizeImage, albumKey, cleanName, readData, emptyData, assign, remove, find, forMedium, choices, forget, setGone, playerPathOf }
