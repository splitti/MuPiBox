// Audiobookshelf, player part: a book of the server plays like a local album of the folder `_audiobookshelf_` (the display's
// player page, the track list, next / previous, a tap on a track work as for any album: host.albums). Its tracks are the chapters
// of the book (FA-009); it starts where the account got to (FA-006). The API part (lib/listen.js) opens the session at the server
// and passes the audio files on (the token stays there); this part tells it where the book is: every 30 s while it plays, at a
// pause, a stop and the end (FA-016). A stream that breaks off is asked for again by the API part (W-01); when that does not
// work, this part stops, the place is kept and the display says "Verbindung verloren".
// The playing time and quiet hours of the box apply as to every album: the player starts it like one (FA-023).
// A copy of a book on the box (a folder of the box's audiobooks, FA-026) plays as any folder of the box; this part only watches
// it and tells the API part where it is, which sends it to the server (FA-016). Tapped on a tab, it starts where the account
// got to: the API part says so once. Started another way (Home Assistant, a button, the player's own list: the player of the box
// tells which, not who asked - NFA-007), it goes on at the place heard last if the player began it at its start; if the box went
// on itself (its "Fortsetzen"), it stays there. Until then nothing is reported: the start of the book never overwrites the place
// at the server (FA-039).

const { takeToken } = require('./lib/wipe.js')
const { settings: SETTINGS } = require('./manifest.json')

const FOLDER = '_audiobookshelf_'
const API = 'http://127.0.0.1:8200/api/ext/audiobookshelf'
const PLAYER = 'http://127.0.0.1:5005'
const SYNC_EVERY_S = 30
const TICK_MS = 1000
// a place that did not move for this long: paused
const STILL_MS = 2500
// a track left this far before its end, with a broken stream: a break, not a jump of the child
const EARLY_S = 5
// a copy in its first file no further than the time since it began plus this: begun at the start (else the box went on itself)
const FRESH_S = 3

async function ask(path, options = {}) {
  try {
    const res = await fetch(`${API}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
      signal: AbortSignal.timeout(options.timeoutMs ?? 40000),
    })
    return res.ok ? await res.json() : null
  } catch {
    return null
  }
}

/**
 * The logic without the player and the network (the tests drive it): `io` = { ask, playEntries(entries, index, at), stop, meta,
 * index, now, every }.
 */
function createPlayback(io) {
  let book = null // { sessionId, tracks, duration, album }
  let pos = null // { index, seconds, book, at } - the last place the player told
  let listened = 0
  let syncedAt = 0
  let playing = false
  let lastIndex = -1
  let timer = null

  const bookAt = (index, seconds) => {
    const t = book?.tracks[index]
    if (!t) return null
    return t.at + Math.max(0, Math.min(t.to, seconds) - t.from)
  }

  const report = (extra = {}) => {
    if (!book) return Promise.resolve(null)
    const body = {
      sessionId: book.sessionId,
      currentTime: pos?.book ?? 0,
      listened: Math.round(listened * 10) / 10,
      ...extra,
    }
    listened = 0
    syncedAt = io.now()
    return io.ask('/sync', { method: 'POST', body: JSON.stringify(body) })
  }

  /** Done with the book (stopped, the end, another album): the session closes. */
  const finish = (extra = {}) => {
    if (!book) return
    void report({ close: true, ...extra })
    book = null
    pos = null
    playing = false
    lastIndex = -1
  }

  /** Did the stream break off for good (the API part tried again already)? Then: stopped, the place kept, a note (W-01). */
  async function lostIfBroken() {
    if (!book) return false
    const sessionId = book.sessionId
    const broke = await io.ask(`/broken?sid=${encodeURIComponent(sessionId)}`)
    if (!broke?.broken || book?.sessionId !== sessionId) return false
    finish({ lost: true })
    io.stop()
    return true
  }

  /** Every second: is it playing, the listening time, the sync, the end of a track before its time. */
  function tick() {
    if (!book) return
    if (io.meta()?.path !== FOLDER) {
      // (another album started, or the player stopped without telling: the session ends)
      finish()
      return
    }
    const now = io.now()
    const nowPlaying = pos !== null && now - pos.at < STILL_MS
    if (nowPlaying && playing) listened += TICK_MS / 1000
    if (playing && !nowPlaying)
      void report() // (paused)
    else if (nowPlaying && now - syncedAt >= SYNC_EVERY_S * 1000) void report()
    playing = nowPlaying
    const index = io.index()
    if (index !== lastIndex) {
      const before = lastIndex >= 0 ? book.tracks[lastIndex] : null
      const left = before && pos && pos.index === lastIndex ? before.to - pos.seconds : 0
      lastIndex = index
      if (before && left > EARLY_S) void lostIfBroken()
    }
  }

  return {
    /** The player starts the folder: a session at the server, the tracks for mpv. */
    async play() {
      if (book) finish()
      const answer = await io.ask('/now')
      if (!answer?.ok || !Array.isArray(answer.tracks) || !answer.tracks.length) return null
      book = { sessionId: answer.sessionId, tracks: answer.tracks, duration: answer.duration, album: answer.album }
      const { index, at: start } = answer.start ?? { index: 0, at: 0 }
      // (every track from its own start - "back" and a tap in the list begin there; the place of the account is a jump once)
      const entries = answer.tracks.map((t) => ({
        file: t.url,
        options: [`start=${t.from.toFixed(3)}`, `end=${t.to.toFixed(3)}`].join(','),
      }))
      io.playEntries(entries, index, start > answer.tracks[index].from + 1 ? start : null)
      pos = { index, seconds: Number(start) || 0, book: bookAt(index, start), at: 0 }
      listened = 0
      syncedAt = io.now()
      lastIndex = index
      playing = false
      if (!timer) timer = io.every(TICK_MS, tick)
      return { album: answer.album, totalTracks: answer.tracks.length }
    },
    tracklist: () => (book?.tracks ?? []).map((t, i) => ({ position: i + 1, name: t.title })),
    trackName: (nr) => book?.tracks[nr - 1]?.title,
    /** mpv's time in the audio file of track `index`: the place in the track, and in the book. */
    progress(seconds, index) {
      const t = book?.tracks[index]
      if (!t) return { position: seconds }
      const at = Math.max(0, Math.min(t.to, seconds) - t.from)
      const length = t.to - t.from
      pos = { index, seconds, book: bookAt(index, seconds), at: io.now() }
      return { position: at, duration: length, progress: length > 0 ? Math.round((at / length) * 100) : 0 }
    },
    /** A place in track `index` (percent of it) as the time in its audio file. */
    seek(percent, index) {
      const t = book?.tracks[index]
      return t ? t.from + ((t.to - t.from) * percent) / 100 : null
    },
    onStop() {
      finish()
    },
    async onFinished() {
      if (!book) return
      // (the end of the book - or a stream that broke off in the last track, or the tracks after it did not open)
      const atEnd = pos && book.duration - (pos.book ?? 0) <= EARLY_S + 1
      if (atEnd) return finish({ finished: true })
      if (!(await lostIfBroken())) finish()
    },
    _state: () => ({ book, pos, listened, playing }),
  }
}

/**
 * A copy on the box that plays (the player's own folder playback): `io` = { ask, meta, now, jump(rel, index, at), where(rel) }.
 * Every second: a new folder of the audiobooks is asked for (is it a copy?), its place kept, sent every 30 s, at a pause, a stop
 * and the end. `where(rel)`: { index, time } where the player began it, once it plays (null if it does not).
 */
function createCopyWatch(io) {
  let cur = null // { rel, sid, index, seconds, listened, syncedAt, playing, held }
  let asked = null // the folder asked for last (not asked again while it plays)
  let asking = false

  const report = (extra = {}) => {
    if (!cur) return Promise.resolve(null)
    const body = {
      sid: cur.sid,
      index: cur.index,
      seconds: cur.seconds,
      listened: Math.round(cur.listened * 10) / 10,
      ...extra,
    }
    cur.listened = 0
    cur.syncedAt = io.now()
    return io.ask('/copysync', { method: 'POST', body: JSON.stringify(body) })
  }
  const end = (extra = {}) => {
    // (before the jump to the place heard last: the place of the start is no place heard, FA-039)
    if (cur?.held) void io.ask('/copysync', { method: 'POST', body: JSON.stringify({ sid: cur.sid, discard: true }) })
    else void report({ close: true, ...extra })
    cur = null
  }

  /** Where a copy that plays goes on: tapped on a tab, there; else only if the player began at the start (FA-039). */
  async function goOn(rel, start, tapped, seenAt) {
    if (!tapped) {
      const began = await io.where(rel)
      if (!began || began.index !== 0 || began.time > (io.now() - seenAt) / 1000 + FRESH_S) return
      if (start.index === 0 && start.at <= 1) return
    }
    await io.jump(rel, start.index, start.at)
  }

  async function begin(rel) {
    const seenAt = io.now()
    asking = true
    try {
      const answer = await io.ask(`/copy?path=${encodeURIComponent(rel)}`)
      if (!answer?.ok || io.meta()?.path !== rel) return
      const m = io.meta()
      const mine = {
        rel,
        sid: answer.sid,
        index: Math.max(0, (Number(m.currentTracknr) || 1) - 1),
        seconds: Number(m.positionSeconds) || 0,
        listened: 0,
        syncedAt: io.now(),
        playing: m.playing === true && m.pause !== true,
        held: Boolean(answer.start),
      }
      cur = mine
      if (!answer.start) return
      try {
        await goOn(rel, answer.start, answer.tapped !== false, seenAt)
      } finally {
        // (from here on it counts - from where it is now)
        if (cur === mine) {
          const now = io.meta() ?? {}
          mine.held = false
          mine.listened = 0
          mine.syncedAt = io.now()
          mine.index = Math.max(0, (Number(now.currentTracknr) || 1) - 1)
          mine.seconds = Number(now.positionSeconds) || 0
        }
      }
    } finally {
      asking = false
    }
  }

  function tick() {
    const m = io.meta() ?? {}
    const rel = typeof m.path === 'string' && m.path.startsWith('audiobook/') ? m.path : null
    if (cur && rel !== cur.rel) end()
    if (!cur) {
      if (!rel) asked = null
      else if (rel !== asked && !asking) {
        asked = rel
        void begin(rel)
      }
      return
    }
    if (m.finished === true) {
      end({ finished: true })
      return
    }
    if (cur.held) return
    const playing = m.playing === true && m.pause !== true
    if (playing && cur.playing) cur.listened += TICK_MS / 1000
    cur.index = Math.max(0, (Number(m.currentTracknr) || 1) - 1)
    cur.seconds = Number(m.positionSeconds) || 0
    if (cur.playing && !playing)
      void report() // (paused)
    else if (playing && io.now() - cur.syncedAt >= SYNC_EVERY_S * 1000) void report()
    cur.playing = playing
  }

  return { tick, _state: () => cur }
}

/** "Alle Daten löschen" (NFA-008): the settings back to nothing - asked by the API part, with the key it left (lib/wipe.js). */
function wipeHandler(host) {
  return (req, res) => {
    if (!takeToken(host.dataDir, req.headers?.['x-abs-wipe'])) return res.status(403).json({ ok: false })
    // (a value set to nothing leaves the file: the default of the manifest counts again)
    for (const key of Object.keys(SETTINGS)) host.settings.set(key, undefined)
    res.json({ ok: true })
  }
}

exports.activate = (host) => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  host.route('post', '/wipe', wipeHandler(host))

  const logic = createPlayback({
    ask,
    stop: () => host.playback.stop(),
    meta: () => host.meta(),
    index: () => host.engine.trackIndex(),
    now: () => Date.now(),
    every: (ms, fn) => {
      const t = setInterval(fn, ms)
      t.unref?.()
      return t
    },
    /** The tracks to mpv, track `index` first; `at`: a second of its file to jump to once it plays (muted until then). */
    playEntries(entries, index, at) {
      const generation = host.playback.generation()
      host.engine.playEntries(entries)
      // (after the entries: mpv's loadfile takes the mute off)
      if (at !== null) void host.engine.command(['set_property', 'mute', true])
      if (index > 0) void host.engine.command(['playlist-play-index', index])
      if (at === null) return
      void (async () => {
        try {
          for (let i = 0; i < 60 && host.playback.generation() === generation; i++) {
            await sleep(250)
            const where = await host.engine.command(['get_property', 'playlist-pos'])
            const time = await host.engine.command(['get_property', 'time-pos'])
            if (where?.data === index && typeof time?.data === 'number') {
              await host.engine.command(['seek', at, 'absolute'])
              return
            }
          }
        } finally {
          void host.engine.command(['set_property', 'mute', false])
        }
      })()
    },
  })
  host.albums.register({ folder: FOLDER, ...logic })

  const copies = createCopyWatch({
    ask,
    meta: () => host.meta(),
    now: () => Date.now(),
    /** The copy `rel` from track `index` (0 = the first), second `at` of it: as a tap in the track list, then a jump (muted). */
    async jump(rel, index, at) {
      await host.engine.command(['set_property', 'mute', true])
      try {
        if (Number(host.meta()?.currentTracknr) !== index + 1)
          await fetch(`${PLAYER}/current/localtrack:${index + 1}`, { signal: AbortSignal.timeout(10000) }).catch(
            () => undefined,
          )
        for (let i = 0; i < 60 && host.meta()?.path === rel; i++) {
          await sleep(250)
          const time = await host.engine.command(['get_property', 'time-pos'])
          if (Number(host.meta()?.currentTracknr) === index + 1 && typeof time?.data === 'number') {
            if (at > 1) await host.engine.command(['seek', at, 'absolute'])
            return
          }
        }
      } finally {
        void host.engine.command(['set_property', 'mute', false])
      }
    },
    /** Where the player began the copy `rel`: { index, time } once mpv plays it (null if it does not within 15 s). */
    async where(rel) {
      for (let i = 0; i < 60 && host.meta()?.path === rel; i++) {
        const where = await host.engine.command(['get_property', 'playlist-pos'])
        const time = await host.engine.command(['get_property', 'time-pos'])
        if (typeof where?.data === 'number' && where.data >= 0 && typeof time?.data === 'number')
          return { index: where.data, time: time.data }
        await sleep(250)
      }
      return null
    },
  })
  const watch = setInterval(() => copies.tick(), TICK_MS)
  watch.unref?.()
}

exports._forTests = { createPlayback, createCopyWatch, wipeHandler, FOLDER }
