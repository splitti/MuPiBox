// A book of the server that lies on the box already (downloaded, or put there by hand): it plays from the card, not from the
// server (FA-017), and it is not downloaded again (FA-026). It is found by the name of its folder below the audiobooks of the
// box: the same as the title, without regard to upper and lower case; characters a folder cannot have (/ : * ? ...) do not count,
// and neither does the number in a series before it ("01 - Title", the folders of the downloads - FA-011).
const fs = require('node:fs')
const path = require('node:path')

// what the player of the box plays from a folder (spotify-control.js, localAudioPattern)
const AUDIO = /\.(mp3|flac|wav|wma|ogg|opus|m4a)$/i
const CATEGORY = 'audiobook'
const MAX_DEPTH = 5
const MAX_FOLDERS = 5000
// a folder name of a download: at most this many bytes (ext4 allows 255; the box adds nothing to it)
const MAX_NAME_BYTES = 200
// (control characters and what Windows and the box's other tools do not take in a name)
// biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what is replaced
const FORBIDDEN = /[/\\:*?"<>|\u0000-\u001f\u007f]/g

/** A title as it is compared: Unicode-normalized, spaces collapsed, lower case. */
const sameName = (s) =>
  String(s ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase()

/** A title as the name of a folder: the forbidden characters as spaces, no dot at the start or the end, not too long. */
function safeName(s) {
  let name = String(s ?? '')
    .normalize('NFC')
    .replace(FORBIDDEN, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[.\s]+/, '')
    .replace(/[.\s]+$/, '')
  while (Buffer.byteLength(name) > MAX_NAME_BYTES) name = Array.from(name).slice(0, -1).join('').trimEnd()
  return name
}

/** What a title and a folder are compared by: a title "Teil 1: Anfang" is the folder "Teil 1 Anfang". */
const nameKey = (s) => sameName(safeName(s))

// the number of a book in its series as the downloads put it before the title: "01 - ", "2.5 - ", "3a - "
const SEQUENCE = /^\d+(?:[.,]\d+)?[a-z]?$/i
const NUMBERED = /^\d+(?:[.,]\d+)?[a-z]?\s+-\s+/i

/** The keys a folder answers to: its name, and its name without a number in a series before it. */
function folderKeys(name) {
  const whole = nameKey(name)
  const bare = nameKey(String(name ?? '').replace(NUMBERED, ''))
  return bare && bare !== whole ? [whole, bare] : [whole]
}

/** A number in a series as it goes before the title: "3" -> "03" (so the box shows the books in order); none -> "". */
function seriesNumber(sequence) {
  const s = String(sequence ?? '').trim()
  if (!SEQUENCE.test(s)) return ''
  const m = /^(\d+)(.*)$/.exec(s)
  return `${m[1].padStart(2, '0')}${m[2]}`
}

/**
 * Where a download goes below the box's audiobooks (FA-011): the series and in it the book with its number,
 * "<series>/<nn> - <title>"; a book in no series is a series of its own, "<title>/<title>". Of several series the first.
 * `meta`: the metadata of the item (series [{ name, sequence }], else seriesName "Name #3"). -> { folder, album } or null.
 */
function placeOf(meta, title) {
  const titleDir = safeName(title)
  if (!titleDir) return null
  let series = Array.isArray(meta?.series) ? meta.series.find((s) => String(s?.name ?? '').trim()) : null
  if (!series && String(meta?.seriesName ?? '').trim()) {
    const m = /^(.*?)(?:\s+#(\S+))?$/.exec(String(meta.seriesName).split(', ')[0].trim())
    series = { name: m[1], sequence: m[2] ?? '' }
  }
  const folder = safeName(series?.name) || titleDir
  const number = series ? seriesNumber(series.sequence) : ''
  return { folder, album: (number && safeName(`${number} - ${title}`)) || titleDir }
}

/** The audio files of a folder, in the order the player plays them. */
async function audioFiles(dir) {
  try {
    return (await fs.promises.readdir(dir, { withFileTypes: true }))
      .filter((e) => e.isFile() && AUDIO.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
  } catch {
    return []
  }
}

/** Every folder below the box's audiobooks (breadth first, links not followed): visit({ dir, rel, name }) - true ends the walk. */
async function walk(mediaRoot, visit) {
  if (!mediaRoot) return
  let queue = [{ dir: path.join(mediaRoot, CATEGORY), rel: CATEGORY, depth: 0 }]
  let seen = 0
  while (queue.length && seen < MAX_FOLDERS) {
    const next = []
    for (const { dir, rel, depth } of queue) {
      seen++
      let entries
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const e of entries) {
        if (!e.isDirectory() || e.name.startsWith('.')) continue
        const sub = { dir: path.join(dir, e.name), rel: `${rel}/${e.name}`, depth: depth + 1, name: e.name }
        if (await visit(sub)) return
        if (sub.depth < MAX_DEPTH) next.push(sub)
      }
    }
    queue = next
  }
}

/**
 * The folder of the box's audiobooks whose name is `title` and that holds audio files: { rel, dir, files } (`rel` as the box
 * names it, "audiobook/Artist/Title"), or null.
 */
async function findLocal(mediaRoot, title) {
  const want = nameKey(title)
  if (!want) return null
  let found = null
  await walk(mediaRoot, async (sub) => {
    if (!folderKeys(sub.name).includes(want)) return false
    const files = await audioFiles(sub.dir)
    if (!files.length) return false
    found = { rel: sub.rel, dir: sub.dir, files }
    return true
  })
  return found
}

/** The keys (nameKey) of every folder of the box's audiobooks that holds audio files: which titles lie on the box. */
async function localNames(mediaRoot) {
  const names = new Set()
  await walk(mediaRoot, async (sub) => {
    if ((await audioFiles(sub.dir)).length) for (const key of folderKeys(sub.name)) names.add(key)
    return false
  })
  return names
}

/** Can the box play the files of the folder? Each must be there, readable and not empty (W-06: else no stream instead). */
async function playable(found) {
  for (const name of found.files) {
    try {
      const handle = await fs.promises.open(path.join(found.dir, name), 'r')
      try {
        const { bytesRead } = await handle.read(Buffer.alloc(16), 0, 16, 0)
        if (bytesRead < 16) return false
      } finally {
        await handle.close()
      }
    } catch {
      return false
    }
  }
  return true
}

module.exports = {
  findLocal,
  localNames,
  audioFiles,
  playable,
  sameName,
  safeName,
  nameKey,
  folderKeys,
  seriesNumber,
  placeOf,
  AUDIO,
  CATEGORY,
}
