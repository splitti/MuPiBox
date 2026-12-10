'use strict'
// Where the box looks for the cover of what the phone plays. A phone sends no picture over Bluetooth, so the box asks the internet,
// once for each album (or title). Each source is a few lines of data in SOURCES below; this file reads them. How to change a source
// or add one (the path to the picture in the JSON answer, the allowed picture address): the manual page handy-stream-cover.md.
//
// The two rules every source follows:
//   - the picture must come from the address the source allows (`allow`): whatever else an answer holds is never fetched or shown;
//   - a source that does not know the track answers nothing: the next one is asked.
// Besides these built-in sources the user can write one of his own (the fields "Eigene Quelle" in the web app, buildCustom()
// below): the same fields, but only plain texts - an address, two paths, the picture server - and the stricter rules of customChecks().

const { plain } = require('./logic.js')

/**
 * The sources, in the order a box has them by default. A source is a list of steps; the first step with a picture wins.
 *
 *   id, label, setting   the name in `coverOrder`, the name in the webapp, the on/off setting of the manifest
 *   steps[]:
 *     url, method, headers, body   the question; `{artist}`, `{album}`, `{title}` are filled in (see fill() below)
 *     cacheHours                   a list that hardly changes (all programmes of a broadcaster) is asked again after this long
 *     items                        where the list of entries is in the JSON answer ('' : the answer itself is the list, or one entry)
 *     image                        where the picture is in one entry ("document.imageUrl", "results.0.artworkUrl100" style)
 *     allow                        the picture's address must match this; else the entry is skipped
 *     rewrite(url)                 optional: the address that is really used (a bigger size, another picture server)
 *     name, names, match           optional: the entry must be about this track: its `name` (path in the entry) is compared with
 *                                  the text of `names` (fields of the track) as `match` says: 'equal', 'either' or 'part'
 */
const SOURCES = [
  {
    id: 'itunes',
    label: 'Apple (iTunes)',
    setting: 'coverItunes',
    steps: [
      {
        url: 'https://itunes.apple.com/search?entity=album&limit=1&term={artist+album|title}',
        items: 'results',
        image: 'artworkUrl100',
        allow: /^https:\/\/[a-z0-9-]+\.mzstatic\.com\//i,
        rewrite: (url) => url.replace(/\/\d+x\d+bb\./, '/600x600bb.'),
      },
    ],
  },
  {
    id: 'sr',
    label: 'Sveriges Radio',
    setting: 'coverSr',
    steps: [
      // the episode by its title (the Play app of SR sends the episode's title, and a date line for artist and album)
      {
        url: 'https://web-api.sr.se/v1/search/episode?query={title}',
        items: 'hits',
        name: 'document.title',
        names: ['title'],
        match: 'equal',
        image: 'document.imageUrl',
        allow: /^https:\/\/static-cdn\.sr\.se\/images\/\d+\/[\w-]+\.(?:jpe?g|png|webp)$/i,
        rewrite: (url) => url.replace(/^https:\/\/static-cdn\.sr\.se\/images\/(\d+)\/(.+)$/i, 'https://image-api.sr.se/v1/static/AA/$1/$2?w=600&h=600&q=75'),
      },
      // the programme, then the channel, by name
      {
        url: 'https://api.sr.se/api/v2/programs/index?format=json&pagination=false',
        cacheHours: 24,
        items: 'programs',
        name: 'name',
        names: ['artist', 'album', 'title'],
        match: 'part',
        image: 'programimage',
        allow: /^https:\/\/static-cdn\.sr\.se\//i,
      },
      {
        url: 'https://api.sr.se/api/v2/channels?format=json&pagination=false',
        cacheHours: 24,
        items: 'channels',
        name: 'name',
        names: ['artist', 'album', 'title'],
        match: 'part',
        image: 'image',
        allow: /^https:\/\/static-cdn\.sr\.se\//i,
      },
    ],
  },
  {
    id: 'ard',
    label: 'ARD Audiothek',
    setting: 'coverArd',
    steps: [
      {
        url: 'https://api.ardaudiothek.de/graphql',
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: {
          query: 'query($q: String, $limit: Int) { search(query: $q, limit: $limit) { programSets { nodes { title image { url } } } } }',
          variables: { q: '{artist|album|title}', limit: 5 },
        },
        items: 'data.search.programSets.nodes',
        name: 'title',
        names: ['artist', 'album', 'title'],
        match: 'either',
        image: 'image.url',
        allow: /^https:\/\/api\.ardmediathek\.de\//i,
        rewrite: (url) => url.replace('{width}', '600'),
      },
    ],
  },
]

const SOURCE_IDS = SOURCES.map((source) => source.id)
const CUSTOM_IDS = ['custom1']
const DEFAULT_ORDER = SOURCE_IDS.join(',')
const MAX_TEXT = 120 // longest piece of the track that goes into a question
const MAX_ANSWER = 2000000 // a custom source's answer that is bigger than this (bytes) is not read
const MAX_BUILTIN_ANSWER = 10000000 // the same for the built-in sources (their biggest list, the programmes of SR, is far below it)

/**
 * The sources to ask, in order: what `coverOrder` names (a name that is not a source is ignored, a source that is not named comes last,
 * in the default order), without those the user switched off (`coverItunes: false`, ...). `defined`: the ids of the user's own sources
 * that are filled in (empty fields are no source); they follow the built-in ones unless `coverOrder` puts them elsewhere.
 */
function sourceOrder(settings, defined = []) {
  const known = [...SOURCE_IDS, ...CUSTOM_IDS]
  const named = String(settings?.coverOrder ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter((id) => known.includes(id))
  const all = [...new Set([...named, ...known])]
  return all.filter((id) => {
    const builtIn = SOURCES.find((source) => source.id === id)
    return builtIn ? settings?.[builtIn.setting] !== false : defined.includes(id)
  })
}

/** `a.b.0.c` -> the value in a JSON document (a number is a place in a list); undefined when the way ends. */
function getPath(value, path) {
  let here = value
  for (const part of String(path ?? '').split('.')) {
    if (part === '') continue
    if (here === null || typeof here !== 'object') return undefined
    // (own members only: a path such as `constructor.name` or `__proto__` reads nothing of the language itself)
    here = Object.hasOwn(here, part) ? here[part] : undefined
  }
  return here
}

/**
 * Puts the track into a text: `{title}`, `{artist}`, `{album}`; `{artist|album|title}` is the first of them that is not empty;
 * `{artist+album|title}` joins what is there with a space. `encode`: for an address (the text is made safe for it).
 * Returns null when a `{...}` has nothing to put in (a question about nothing is not asked).
 */
function fill(text, track, encode) {
  let empty = false
  const filled = String(text).replace(/\{([a-z]+(?:[|+][a-z]+)*)\}/g, (_all, spec) => {
    const value = spec
      .split('+')
      .map((alternatives) => {
        for (const field of alternatives.split('|')) {
          const found = String(track?.[field] ?? '').trim()
          if (found) return found.slice(0, MAX_TEXT)
        }
        return ''
      })
      .filter(Boolean)
      .join(' ')
    if (!value) empty = true
    return encode ? encodeURIComponent(value) : value
  })
  return empty ? null : filled
}

/** `fill` for every text inside a JSON body (not for the keys). */
function fillBody(value, track) {
  if (typeof value === 'string') return fill(value, track, false)
  if (Array.isArray(value)) {
    const out = value.map((item) => fillBody(item, track))
    return out.includes(null) ? null : out
  }
  if (value && typeof value === 'object') {
    const out = {}
    for (const [key, item] of Object.entries(value)) {
      const filled = fillBody(item, track)
      if (filled === null) return null
      out[key] = filled
    }
    return out
  }
  return value
}

/**
 * The picture in the answer of one step: the first entry that is about the track (if the step says how to tell) and whose picture
 * address is allowed; '' when there is none. `names` and `name` decide what "about the track" is:
 *   equal   the entry's name is exactly what the phone names (artist, album or title - as `names` lists them)
 *   either  one contains the other
 *   part    equal, or the entry's name (six letters or more) is part of what the phone names; the longest name wins
 */
function pickCover(step, json, track) {
  // (no `items`: the answer is the list - or, when it is an object, one entry that `image` looks into)
  const entries = step.items ? getPath(json, step.items) : Array.isArray(json) ? json : json && typeof json === 'object' ? [json] : null
  if (!Array.isArray(entries)) return ''
  const wanted = (step.names ?? []).map((field) => plain(track?.[field])).filter(Boolean)
  const needsName = Boolean(step.name)
  let best = ''
  let bestLength = -1
  for (const entry of entries) {
    const raw = String(getPath(entry, step.image) ?? '')
    if (!step.allow.test(raw)) continue
    const picture = step.rewrite ? step.rewrite(raw) : raw
    if (!needsName) return picture
    const name = plain(getPath(entry, step.name))
    if (!name) continue
    const hit =
      step.match === 'either'
        ? // (one in the other only from six letters on: a short artist would be found in the title of any programme)
          wanted.some((w) => w === name || (Math.min(w.length, name.length) >= 6 && (w.includes(name) || name.includes(w))))
        : step.match === 'part'
          ? wanted.some((w) => w === name || (name.length >= 6 && w.includes(name)))
          : wanted.includes(name)
    if (!hit) continue
    if (step.match !== 'part') return picture
    if (name.length > bestLength) {
      best = picture
      bestLength = name.length
    }
  }
  return best
}

// ---- the user's own sources -------------------------------------------------------------------------------------------------------

/** The fields of one own source in the web app (the keys of a row). */
const CUSTOM_COLUMNS = ['name', 'url', 'image', 'host']
const PATH = /^[A-Za-z0-9_.-]{1,80}$/
// a name in the internet: letters, digits and hyphens in labels, at least two labels, the last one letters only
const HOSTNAME = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/
const PRIVATE_ENDINGS = ['local', 'localhost', 'localdomain', 'lan', 'internal', 'intranet', 'home', 'corp', 'private', 'arpa', 'test', 'example', 'invalid']

/** A name that stands for a server in the internet (not an address, not a name of the home network). */
function publicHostName(name) {
  const host = String(name ?? '').toLowerCase()
  return HOSTNAME.test(host) && host.length <= 100 && !PRIVATE_ENDINGS.includes(host.slice(host.lastIndexOf('.') + 1))
}

/** An IP address (v4 or v6) that belongs to the internet, not to this box, a home network or a special range. */
function isPublicAddress(address) {
  const text = String(address ?? '').toLowerCase()
  const v4 = /^(?:::ffff:)?(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(text)
  if (v4) {
    const [a, b, c] = v4.slice(1).map(Number)
    if (v4.slice(1).some((part) => Number(part) > 255)) return false
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false
    if (a === 169 && b === 254) return false
    if (a === 172 && b >= 16 && b <= 31) return false
    if (a === 192 && (b === 168 || (b === 0 && c === 0))) return false
    if (a === 100 && b >= 64 && b <= 127) return false
    if (a === 198 && (b === 18 || b === 19)) return false
    return true
  }
  if (!text.includes(':')) return false
  const first = Number.parseInt(text.split(':')[0] || '0', 16)
  if (text === '::' || text === '::1' || text.startsWith('::ffff:')) return false
  // (::/8 - also the old IPv4-compatible ::a.b.c.d - and the range of the documentation)
  if (first === 0 || text.startsWith('2001:db8:')) return false
  // (unique local, link local, site local, multicast; 6to4 and NAT64 carry an IPv4 address inside, which is not looked at here)
  if ((first & 0xfe00) === 0xfc00 || (first & 0xffc0) === 0xfe80 || (first & 0xffc0) === 0xfec0 || (first & 0xff00) === 0xff00) return false
  if (first === 0x2002 || text.startsWith('64:ff9b:')) return false
  return true
}

/**
 * One row ({ name, url, image, host }) as a source, or the reason it is none: { empty: true } (nothing typed in the row),
 * { error: 'name' | 'url' | 'placeholder' | 'image' | 'host' } (the field that is wrong) or { source }.
 *   url    https only, the server a public name (no address, no port, no login, no placeholder in it), a placeholder in it
 *   image  the whole path to the picture's address in the JSON answer, "results.0.artworkUrl100" style (a number is a place in a list)
 *   host   the server the pictures come from ("img.example.de", or "*.example.de" for all of its subdomains): the picture's
 *          address must start with https:// and this name - the rule `allow` of a built-in source, written as a plain name
 */
function buildCustom(row, index = 0) {
  const text = (key) => String(row?.[key] ?? '').trim()
  if (CUSTOM_COLUMNS.every((key) => text(key) === '')) return { empty: true }
  const name = text('name')
  if (name.length < 1 || name.length > 40) return { error: 'name' }
  const url = text('url')
  const parts = /^https:\/\/([^/?#]+)((?:[/?][^#\s]*)?)$/.exec(url)
  if (!parts || url.length > 200 || !publicHostName(parts[1])) return { error: 'url' }
  const field = '(?:title|artist|album)'
  const stray = url.replace(new RegExp(`\\{${field}(?:[|+]${field})*\\}`, 'g'), '')
  // (a placeholder of the track in it, and nothing else in braces)
  if (stray === url || stray.includes('{') || stray.includes('}')) return { error: 'placeholder' }
  const image = text('image')
  if (!PATH.test(image)) return { error: 'image' }
  const wildcard = text('host').toLowerCase().startsWith('*.')
  const host = text('host').toLowerCase().replace(/^\*\./, '')
  if (!publicHostName(host)) return { error: 'host' }
  const server = host.replace(/\./g, '\\.')
  return {
    source: {
      id: CUSTOM_IDS[index],
      label: name,
      custom: true,
      // (no list, no name to compare: the answer is looked at as one entry, `image` is the whole way to the picture)
      steps: [{ url, custom: true, items: '', image, allow: new RegExp(`^https://${wildcard ? '(?:[a-z0-9-]+\\.)+' : ''}${server}/`, 'i') }],
    },
  }
}

/** The rows (one per own source) as sources and the field that is wrong in each: { sources, problems: [{ row, error }] }. */
function buildAllCustom(rows) {
  const sources = []
  const problems = []
  ;(Array.isArray(rows) ? rows : []).slice(0, CUSTOM_IDS.length).forEach((row, index) => {
    const built = buildCustom(row, index)
    if (built.source) sources.push(built.source)
    else if (built.error) problems.push({ row: index + 1, error: built.error })
  })
  return { sources, problems }
}

/**
 * The JSON of an answer, read piece by piece: an answer that grows beyond `limit` bytes is dropped (returns TOO_BIG) instead of being
 * held in memory - a server may send more than it says, or say nothing about it. A fetch without a body stream (a test) is read at once.
 */
const TOO_BIG = Symbol('too big')
async function readJson(response, limit) {
  if (typeof response.body?.getReader !== 'function') return response.json()
  const reader = response.body.getReader()
  const chunks = []
  let size = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.length
    if (size > limit) {
      await reader.cancel().catch(() => undefined)
      return TOO_BIG
    }
    chunks.push(value)
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'))
}

/**
 * Asks the sources for a cover. `request` is fetch; `trace(text)` (optional) gets a line for every step (the helper script of
 * the manual page handy-stream-cover.md prints them). `find(track, order)` gives the picture's address, '' when no source has one, and null
 * when not one source could be reached at all (so that the caller asks again later instead of remembering "no cover").
 * `extra()` gives the user's own sources; `resolve(hostname)` (dns lookup, the addresses of the name) lets a step of such a source
 * only go to a public address: a name that leads into the home network is not asked (see customChecks).
 */
function createCoverFinder({ request, clock = Date.now, trace = () => {}, extra = () => [], resolve = null }) {
  const lists = new Map() // address -> { at, json }

  const ask = async (step, track) => {
    const url = fill(step.url, track, true)
    if (!url) return { skipped: true }
    const body = step.body ? fillBody(step.body, track) : undefined
    if (step.body && !body) return { skipped: true }
    const key = `${url}${body ? JSON.stringify(body) : ''}`
    const kept = lists.get(key)
    if (step.cacheHours && kept && clock() - kept.at < step.cacheHours * 3600000) return { json: kept.json, cached: true, url }
    if (step.custom && resolve) {
      const found = await resolve(new URL(url).hostname)
      // (no address: the name service did not answer - perhaps no internet, asked again later; an address that is not public is a setting
      // that does not fit - "answered", not asked again every 30 s)
      if (!found.length) return { url, status: 'the name has no address' }
      if (!found.every(isPublicAddress)) return { url, status: 'a name that does not lead to a public address', answered: true }
    }
    trace(`${step.method ?? 'GET'} ${url}${body ? ` ${JSON.stringify(body.variables ?? body)}` : ''}`)
    const response = await request(url, {
      method: step.method ?? 'GET',
      headers: { 'user-agent': 'MuPiBox', ...(step.headers ?? {}) },
      body: body ? JSON.stringify(body) : undefined,
      // (a custom source is not led on to another address: that one would not have been checked - a 3xx is its answer, a "no")
      ...(step.custom ? { redirect: 'manual' } : {}),
      signal: AbortSignal.timeout(8000),
    })
    // (`answered`: the server was there and said no - not a reason to ask again at once; a 5xx may be gone in a moment)
    if (!response.ok) return { url, status: response.status, answered: response.status < 500 }
    const limit = step.custom ? MAX_ANSWER : MAX_BUILTIN_ANSWER
    if (Number(response.headers?.get?.('content-length') ?? 0) > limit) return { url, status: 'too big' }
    let json
    try {
      json = await readJson(response, limit)
    } catch (err) {
      if (err instanceof SyntaxError) return { url, status: 'the answer is not JSON', answered: true }
      throw err
    }
    if (json === TOO_BIG) return { url, status: 'too big' }
    if (step.cacheHours) lists.set(key, { at: clock(), json })
    return { json, url }
  }

  return {
    async find(track, order) {
      let reached = 0
      let tried = 0
      for (const id of order) {
        const source = [...SOURCES, ...extra()].find((candidate) => candidate.id === id)
        if (!source) continue
        for (const step of source.steps) {
          let answer
          try {
            answer = await ask(step, track)
          } catch (err) {
            tried++
            trace(`${source.id}: ${String(err?.message ?? err)}`)
            continue
          }
          if (answer.skipped) {
            trace(`${source.id}: nothing to ask (a field the question needs is empty)`)
            continue
          }
          tried++
          if (!answer.json) {
            if (answer.answered) reached++
            trace(`${source.id}: answer ${answer.status}`)
            continue
          }
          reached++
          const picture = pickCover(step, answer.json, track)
          trace(`${source.id}: ${picture ? `picture ${picture}` : 'no entry that fits'}${answer.cached ? ' (list from the day before)' : ''}`)
          if (picture) return picture
        }
      }
      return tried > 0 && reached === 0 ? null : ''
    },
  }
}

module.exports = { SOURCES, SOURCE_IDS, CUSTOM_IDS, CUSTOM_COLUMNS, DEFAULT_ORDER, publicHostName, isPublicAddress, buildCustom, buildAllCustom, sourceOrder, getPath, fill, fillBody, pickCover, createCoverFinder }
