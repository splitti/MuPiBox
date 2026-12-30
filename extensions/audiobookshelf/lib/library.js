// The libraries of the server as the display shows them: one tab per book library (FA-025), in it the series as folders
// and the books without a series (FA-014), what the account began or finished (FA-006), only books with at least one of the
// tags chosen when there are any (FA-015, FA-041). Nothing here talks to the network: load() gets the client's calls; shape()
// builds the tabs again from what was loaded (a tag ticked in the app asks the server nothing).
const crypto = require('node:crypto')

const PAGE = 200
// (a safety limit: more books than this in one library are not shown)
const MAX_ITEMS = 5000
const MAX_SERIES = 2000

const collator = new Intl.Collator('de', { numeric: true, sensitivity: 'base' })

/** The tag filter as the box compares it: trimmed, without regard to upper and lower case; '' = no filter. */
function normalizeTag(tag) {
  return String(tag ?? '')
    .trim()
    .toLocaleLowerCase('de')
}

/** Does an item carry at least one of the tags chosen (a Set of normalizeTag; case does not matter)? With none chosen every item does. */
function hasTag(tags, chosen) {
  if (!chosen || chosen.size === 0) return true
  return Array.isArray(tags) && tags.some((t) => chosen.has(normalizeTag(t)))
}

/** The tags chosen as the box compares them: a Set, empty ones left out. */
const chosenSet = (tags) => new Set((Array.isArray(tags) ? tags : []).map(normalizeTag).filter(Boolean))

/** The letter on the tab of a library: the first letter or digit of its name, upper case. */
function letterOf(name) {
  const m = /[\p{L}\p{N}]/u.exec(String(name ?? ''))
  return m ? m[0].toLocaleUpperCase('de') : '?'
}

/** An item the box shows at all: a book, not missing or broken at the server. */
const isBook = (item) => !!item?.id && item.mediaType !== 'podcast' && !item.isMissing && !item.isInvalid

/** What the box keeps of an item between two loads (only what build() reads): small, the box has little memory. */
function slimItem(item) {
  const media = item?.media ?? {}
  const meta = media.metadata ?? {}
  return {
    id: item?.id,
    mediaType: item?.mediaType,
    isMissing: item?.isMissing,
    isInvalid: item?.isInvalid,
    updatedAt: item?.updatedAt,
    media: {
      tags: Array.isArray(media.tags) ? media.tags.map(String) : [],
      duration: media.duration,
      size: media.size,
      coverPath: media.coverPath ? 1 : 0,
      metadata: { title: meta.title, authorName: meta.authorName },
    },
  }
}
const slimSeries = (s) => ({
  id: s?.id,
  name: s?.name,
  books: (Array.isArray(s?.books) ? s.books : []).map((b) => ({ id: b?.id })),
})

/** A book of the server as the display needs it. */
function bookOf(item, progress) {
  const meta = item?.media?.metadata ?? {}
  const p = progress.get(String(item.id))
  const finished = p?.finished === true
  const share = finished ? 1 : Math.max(0, Math.min(1, p?.progress ?? 0))
  return {
    type: 'book',
    id: String(item.id),
    title: String(meta.title ?? '').trim() || '?',
    author: String(meta.authorName ?? '').trim(),
    duration: Number(item?.media?.duration) || 0,
    // (the size of its audio files: the room a download needs - D-01)
    size: Number(item?.media?.size) || 0,
    cover: item?.media?.coverPath ? String(item.updatedAt ?? 0) : '',
    // (percent; 0 = not begun - a tiny share is shown as 1 so that begun stays visible)
    progress: finished ? 100 : share > 0 ? Math.max(1, Math.round(share * 100)) : 0,
    done: finished,
  }
}

/**
 * One library for the display: [{ type: 'series', id, name, cover, books: [...] } | { type: 'book', ... }], series and books
 * mixed in alphabetical order, the books of a series in the order of the series.
 */
function build({ items, series, progress = new Map(), tags = [] }) {
  const chosen = chosenSet(tags)
  const books = new Map()
  for (const item of items) {
    if (!isBook(item)) continue
    if (!hasTag(item?.media?.tags, chosen)) continue
    books.set(String(item.id), bookOf(item, progress))
  }
  const claimed = new Set()
  const entries = []
  for (const s of series) {
    // (a book in several series stays in the first one)
    const inIt = (Array.isArray(s?.books) ? s.books : [])
      .map((b) => books.get(String(b?.id ?? '')))
      .filter((b) => b && !claimed.has(b.id))
    if (inIt.length === 0) continue
    for (const b of inIt) claimed.add(b.id)
    const first = inIt.find((b) => b.cover) ?? inIt[0]
    entries.push({
      type: 'series',
      id: String(s.id),
      name: String(s.name ?? '').trim() || '?',
      // (the folder shows the cover of its first book that has one: that book's id and the version of its cover)
      coverOf: first.id,
      cover: first.cover,
      books: inIt,
    })
  }
  for (const b of books.values()) if (!claimed.has(b.id)) entries.push(b)
  entries.sort((a, b) =>
    collator.compare(a.type === 'series' ? a.name : a.title, b.type === 'series' ? b.name : b.title),
  )
  return { entries, count: books.size }
}

/** A short fingerprint of what a library shows (the display reloads a library only when it changed). */
function versionOf(entries) {
  return crypto.createHash('sha256').update(JSON.stringify(entries)).digest('hex').slice(0, 16)
}

/** All pages of a list (items or series), up to `max`. */
async function allPages(fetchPage, max) {
  const out = []
  for (let page = 0; out.length < max; page += 1) {
    const { total, results } = await fetchPage(page, PAGE)
    out.push(...results)
    if (results.length < PAGE || out.length >= total) break
  }
  return out.slice(0, max)
}

/**
 * Loads every book library the account sees. `run(fn)` calls fn(token) with the account's token (renewing it as needed).
 * Returns what shape() needs ({ libs: [{ id, name, items, series }], progress }) and how many libraries the account sees.
 */
async function load({ client, run }) {
  const libraries = (await run((t) => client.libraries(t))).filter((l) => l.mediaType === 'book')
  const progress = await run((t) => client.progress(t))
  const libs = []
  for (const lib of libraries) {
    const items = await allPages((page, limit) => run((t) => client.items(t, lib.id, page, limit)), MAX_ITEMS)
    const series = await allPages((page, limit) => run((t) => client.series(t, lib.id, page, limit)), MAX_SERIES)
    libs.push({ id: lib.id, name: lib.name, items: items.map(slimItem), series: series.map(slimSeries) })
  }
  return { raw: { libs, progress }, seen: libraries.length }
}

/**
 * The tabs from what was loaded, with the tags chosen: [{ id, name, letter, v, count, entries }] in the order of the server;
 * libraries without a book are left out (V-09).
 */
function shape(raw, tags = []) {
  const out = []
  for (const lib of raw?.libs ?? []) {
    const { entries, count } = build({ items: lib.items, series: lib.series, progress: raw.progress, tags })
    if (count === 0) continue
    out.push({ id: lib.id, name: lib.name || '?', letter: letterOf(lib.name), v: versionOf(entries), count, entries })
  }
  return out
}

/**
 * The tags of all books the account sees (RB-037: only admins get /api/tags), also of books the filter hides: one entry for
 * tags that differ only in case (the way most books write it), in alphabetical order.
 */
function tagsOf(raw) {
  const forms = new Map() // normalized -> Map(form -> count)
  for (const lib of raw?.libs ?? [])
    for (const item of lib.items) {
      if (!isBook(item)) continue
      for (const t of item.media?.tags ?? []) {
        const form = String(t).trim()
        const key = normalizeTag(form)
        if (!key) continue
        if (!forms.has(key)) forms.set(key, new Map())
        forms.get(key).set(form, (forms.get(key).get(form) ?? 0) + 1)
      }
    }
  return [...forms.entries()]
    .map(([key, counts]) => ({ key, name: [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => collator.compare(a.name, b.name))
}

/** The ids of the books with at least one of the tags (FA-044), from what was loaded: in all libraries, whatever the tabs show. */
function idsWithTags(raw, tags) {
  const chosen = chosenSet(tags)
  if (chosen.size === 0) return []
  const out = []
  for (const lib of raw?.libs ?? [])
    for (const item of lib.items) if (isBook(item) && hasTag(item.media?.tags, chosen)) out.push(String(item.id))
  return [...new Set(out)]
}

module.exports = { build, load, shape, tagsOf, idsWithTags, allPages, letterOf, normalizeTag, hasTag, versionOf, PAGE }
