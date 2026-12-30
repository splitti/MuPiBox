// The copies of books of the server on the box the extension knows: the ones it downloaded (FA-011) and the ones put there by
// hand that were found to be a book of the server (FA-026). For each: which item of which server and account, and the lengths
// of its audio files - a place in the copy (file, second) is a place in the book (FA-016). Kept in copies.json of the data
// folder, so a copy that plays while the server cannot be reached still knows its book.
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const MAX_COPIES = 5000

function createCopies(file) {
  let copies = {}
  try {
    const kept = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (kept && typeof kept.copies === 'object' && kept.copies) copies = kept.copies
  } catch {
    // (none yet)
  }
  const save = () => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
      const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`
      fs.writeFileSync(tmp, JSON.stringify({ copies }), { mode: 0o600 })
      fs.renameSync(tmp, file)
    } catch {
      // (the card is read-only: kept until the box restarts)
    }
  }
  return {
    /** The copy in folder `rel` ("audiobook/Author/Title"), or null. */
    get: (rel) => (Object.hasOwn(copies, rel) ? copies[rel] : null),
    /** Keeps (or updates) the copy in `rel`: { itemId, title, author, server, userId, libraryId, duration, durations, size, downloaded }. */
    put(rel, entry) {
      const before = Object.hasOwn(copies, rel) ? copies[rel] : null
      copies[rel] = { ...entry, downloaded: entry.downloaded === true || before?.downloaded === true, at: Date.now() }
      const keys = Object.keys(copies)
      if (keys.length > MAX_COPIES) delete copies[keys[0]]
      save()
    },
    remove(rel) {
      if (!Object.hasOwn(copies, rel)) return
      delete copies[rel]
      save()
    },
    /** Every copy forgotten ("Alle Daten löschen"; the folders on the box stay). */
    clear() {
      copies = {}
      save()
    },
    /** Every copy: [{ rel, ...entry }]. */
    list: () => Object.entries(copies).map(([rel, e]) => ({ rel, ...e })),
  }
}

/** The track and the second in its file where the book's second `time` is (`durations`: the lengths of the files). */
function placeIn(durations, time) {
  let start = 0
  const t = Math.max(0, Number(time) || 0)
  for (let i = 0; i < durations.length; i++) {
    const d = Number(durations[i]) || 0
    if (t < start + d || i === durations.length - 1) return { index: i, at: Math.max(0, Math.min(d, t - start)) }
    start += d
  }
  return { index: 0, at: 0 }
}

/** The book's second at second `seconds` of file `index`. */
function timeIn(durations, index, seconds) {
  let start = 0
  for (let i = 0; i < index && i < durations.length; i++) start += Number(durations[i]) || 0
  const d = Number(durations[index]) || 0
  return start + Math.max(0, Math.min(d, Number(seconds) || 0))
}

module.exports = { createCopies, placeIn, timeIn }
