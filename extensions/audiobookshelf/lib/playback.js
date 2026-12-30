// What a book of the server is for the player of the box: its tracks (FA-009), where a place of the book is in them, and the
// progress that could not be sent yet (W-03), kept on the card until the server takes it.
const crypto = require('node:crypto')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

// a chapter may end this much after the end of its audio file and still count as inside it (rounding of the server)
const SLACK_S = 1
// the clock of the box may be this far from the server's and still count as right (W-05)
const CLOCK_SKEW_MS = 2 * 60 * 1000

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)

/**
 * The audio files of a playback session of the server, in the order of the book: { start (in the book), duration, url, mime, title }.
 */
function filesOf(session) {
  return (Array.isArray(session?.audioTracks) ? session.audioTracks : [])
    .map((t) => ({
      start: num(t?.startOffset),
      duration: num(t?.duration),
      url: String(t?.contentUrl ?? ''),
      mime: String(t?.mimeType ?? ''),
      title: String(t?.title ?? ''),
      index: num(t?.index),
    }))
    .filter((f) => f.url.startsWith('/') && f.duration > 0)
    .sort((a, b) => a.start - b.start || a.index - b.index)
}

const fileName = (title, n) =>
  String(title)
    .replace(/\.[A-Za-z0-9]{1,5}$/, '')
    .trim() || `Track ${n}`

/**
 * The tracks of the player: the chapters of the book when each lies in one audio file (an m4b with its chapters, one file per
 * chapter), else the audio files. Each { file (index into files), from, to (seconds in that file), title, at (start in the book) }.
 */
function tracksOf(files, chapters) {
  const list = (Array.isArray(chapters) ? chapters : [])
    .map((c) => ({ start: num(c?.start), end: num(c?.end), title: String(c?.title ?? '').trim() }))
    .filter((c) => c.end > c.start)
    .sort((a, b) => a.start - b.start)
  if (list.length && files.length) {
    const mapped = list.map((c, i) => {
      const f = files.findLastIndex((file) => c.start >= file.start - 0.01)
      if (f < 0) return null
      const file = files[f]
      if (c.end > file.start + file.duration + SLACK_S) return null // (the chapter goes on in the next file)
      return {
        file: f,
        from: Math.max(0, c.start - file.start),
        to: Math.min(file.duration, c.end - file.start),
        title: c.title || `Kapitel ${i + 1}`,
        at: c.start,
      }
    })
    if (mapped.every((t) => t && t.to > t.from)) return mapped
  }
  return files.map((f, i) => ({ file: i, from: 0, to: f.duration, title: fileName(f.title, i + 1), at: f.start }))
}

/** The track and the second in its audio file where the book's second `time` is (the end of the book: its last track's end). */
function locate(tracks, time) {
  if (!tracks.length) return { index: 0, at: 0 }
  const t = Math.max(0, num(time))
  let index = 0
  for (let i = 0; i < tracks.length; i++) if (tracks[i].at <= t + 0.01) index = i
  const track = tracks[index]
  return { index, at: Math.min(track.to, track.from + (t - track.at)) }
}

/** The second of the book the player is at: second `seconds` of the audio file of track `index`. */
function bookTime(files, tracks, index, seconds) {
  const track = tracks[index]
  if (!track) return null
  return files[track.file].start + Math.max(track.from, Math.min(track.to, num(seconds)))
}

/** Is the clock of the box right? The Date of a server's answer against the box's clock (W-05). */
function clockRight(dateHeader, now) {
  const server = Date.parse(String(dateHeader ?? ''))
  return Number.isFinite(server) && Math.abs(server - now) <= CLOCK_SKEW_MS
}

/** This start of the system (another one after a restart) and how long it runs (not changed by setting the clock). */
function bootMark() {
  let id = ''
  try {
    id = fs.readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()
  } catch {
    // (no Linux: the start of this process instead)
    id = `p${process.pid}-${Math.round(Date.now() / 1000 - process.uptime())}`
  }
  return { boot: id, uptime: os.uptime() }
}

/**
 * The progress the server did not take yet (it was not reachable, W-03): one entry per playback session, written at once to
 * `file`. When it is sent, the time it was heard is worked out anew if the box has not restarted since (its clock may have been
 * wrong while it was offline, W-05: the time since then is counted by the system, not by the clock).
 */
function createQueue(file, { now = () => Date.now(), mark = bootMark } = {}) {
  let entries = []
  try {
    const kept = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (Array.isArray(kept)) entries = kept.filter((e) => e && typeof e.id === 'string')
  } catch {
    // (none yet)
  }
  const save = () => {
    try {
      if (!entries.length) return fs.rmSync(file, { force: true })
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
      const tmp = `${file}.${crypto.randomBytes(4).toString('hex')}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(entries), { mode: 0o600 })
      fs.renameSync(tmp, file)
    } catch {
      // (the card is read-only: kept in memory until the box restarts)
    }
  }
  return {
    /** Keeps (or updates) what session `session` heard: `currentTime` in the book, `timeListening` in all. */
    put(session, currentTime, timeListening) {
      const at = mark()
      const entry = {
        ...session,
        currentTime: num(currentTime),
        timeListening: num(timeListening),
        updatedAt: now(),
        boot: at.boot,
        uptime: at.uptime,
      }
      entries = [...entries.filter((e) => e.id !== session.id), entry]
      save()
    },
    /** The entries to send, each with the time it was heard as the server should take it. */
    due() {
      const at = mark()
      return entries.map((e) => {
        const { boot, uptime, ...session } = e
        const updatedAt = boot === at.boot ? Math.round(now() - (at.uptime - uptime) * 1000) : e.updatedAt
        return { ...session, updatedAt }
      })
    },
    has: (id) => entries.some((e) => e.id === id),
    forUser: (userId) => entries.filter((e) => e.userId === userId).length,
    remove(id) {
      entries = entries.filter((e) => e.id !== id)
      save()
    },
    clear() {
      entries = []
      save()
    },
    get size() {
      return entries.length
    },
  }
}

module.exports = { filesOf, tracksOf, locate, bookTime, clockRight, bootMark, createQueue, CLOCK_SKEW_MS }
