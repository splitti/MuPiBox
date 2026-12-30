// Listening, API part: a tap on a book of a tab plays it - from the card when it lies on the box (FA-017), else from the server
// (FA-009) at the place the account got to (FA-006). The progress goes back to the server (FA-016) through a playback session
// of the server; what the server did not take is kept and sent later (W-03), the place heard last wins (FA-024), and the clock
// of the box is checked first (W-05). A copy on the box (downloaded or put there by hand, FA-026) tells the server where it is
// too: as a session of the box's own (/api/session/local), like progress heard offline; tapped on a tab, it starts where the
// account got to. Started another way - from Home Assistant, a button, the player's own list - it goes on at the place heard last
// as well (FA-039): the player part jumps there when the player began it at its start (not when the box went on itself), and
// reports nothing before. Not reachable, the place the box knows last counts (copies.json).
//
// The player part (player.js) plays the "folder" FOLDER: it asks /now for the tracks, mpv plays the audio files from a stream
// server of this part on 127.0.0.1 (the token of the account stays here), and the player part tells /sync where it is. /now,
// /sync and /broken are for the box itself only.
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const crypto = require('node:crypto')
const playback = require('./playback.js')
const { findLocal, playable, audioFiles, nameKey, CATEGORY } = require('./local.js')
const { placeIn, timeIn } = require('./copies.js')
const { audioFilesOf } = require('./download.js')

const FOLDER = '_audiobookshelf_'
const BROKEN_MS = 2 * 60 * 1000
const NOTICE_MS = 15 * 1000
// a stream that breaks off: asked again after these waits (W-01: up to three new tries at the same place)
const RETRY_MS = [2000, 5000, 10000]
// a tap on a tab that starts a copy: the player part has this long to ask where it starts
const WISH_MS = 60 * 1000
// a place of a copy older than this when it reaches the server waited for it (the log says so)
const KEPT_MS = 60 * 1000

// what the display shows (i18n of the display: display.js)
const NOTE = {
  lost: 'lost', // "Verbindung verloren" (W-01)
  broken: 'broken', // "Datei kann nicht abgespielt werden" (W-06)
  unreachable: 'unreachable', // "Server nicht erreichbar"
}

/** Is the request from the box itself (the player part, mpv)? Not through the proxy of port 80 (8201, see request-guard.ts). */
/** Does a place kept belong to this server and account? (one kept by version 1.0.0 has no server: only its account counts) */
function owned(session, server, userId) {
  if (session.server && session.server !== server) return false
  return !session.userId || !userId || session.userId === userId
}

function fromBox(req) {
  if (req.socket?.localPort === 8201) return false
  const addr = String(req.socket?.remoteAddress ?? '')
  return addr === '::1' || /^(::ffff:)?127\./.test(addr)
}

function deviceId(dataDir) {
  const file = path.join(dataDir, 'device-id')
  try {
    const id = fs.readFileSync(file, 'utf8').trim()
    if (/^[a-f0-9-]{36}$/.test(id)) return id
  } catch {
    // (a new one)
  }
  const id = crypto.randomUUID()
  try {
    fs.writeFileSync(file, id, { mode: 0o600 })
  } catch {
    // (read-only: another one after a restart - the server sees a new device)
  }
  return id
}

/**
 * deps: host, log, now, account, clientFor(), shown() (the libraries on the tabs), connected() (server reachable, signed in),
 * changed(itemId, progress, done) (the tabs show the new progress), copies (copies.js).
 */
function createListening({
  host,
  log,
  now,
  account,
  clientFor,
  shown,
  connected,
  changed,
  copies,
  retryMs = RETRY_MS,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}) {
  const queue = playback.createQueue(path.join(host.dataDir, 'progress.json'), { now })
  const device = {
    deviceId: deviceId(host.dataDir),
    clientName: 'MuPiBox',
    clientVersion: String(host.version ?? ''),
    manufacturer: 'MuPiBox',
    model: 'MuPiBox',
  }
  let selected = null // the book tapped last (stream): { id, title, author }
  let current = null // the open session: { session, files, tracks, listening, at }
  const broken = new Map() // session id -> when a stream of it broke
  let notice = { n: 0, text: '', at: 0 }
  let chain = Promise.resolve()
  let clockWarned = false
  let wish = null // a copy tapped on a tab: { rel, index, at, until } - where the player part starts it
  const copyPlays = new Map() // a copy that plays: sid -> { rel, entry, listening, startedAt }
  const unmatched = new Set() // copies whose files are not the server's (said once in the log)

  const note = (text) => {
    notice = { n: notice.n + 1, text, at: now() }
  }
  /** One thing after the other with the server (a sync, a close, a new session): never two at once. */
  const serial = (fn) => {
    const run = chain.then(fn, fn)
    chain = run.catch(() => undefined)
    return run
  }

  /** The book `id` if it is on a tab now. */
  const bookOn = (id) => {
    for (const lib of shown()) {
      for (const e of lib.entries) {
        if (e.type === 'book' && e.id === id) return e
        if (e.type === 'series') {
          const b = e.books.find((x) => x.id === id)
          if (b) return b
        }
      }
    }
    return null
  }

  /** The album of the card as the display opens it (the box's own entry for the folder: its cover, its name). */
  const localMedia = async (found, book) => {
    const parent = found.rel.split('/').slice(0, -1).join('/')
    const base = host.apiUrl ?? 'http://127.0.0.1:8200'
    try {
      const res = await fetch(`${base}/api/library/children?path=${encodeURIComponent(parent)}`, {
        signal: AbortSignal.timeout(5000),
      })
      const list = res.ok ? await res.json() : []
      const entry = Array.isArray(list) ? list.find((m) => m?.libraryPath === found.rel) : null
      if (entry) return entry
    } catch {
      // (the entry of the box is not to be had: the folder as it is)
    }
    return {
      type: 'library',
      category: 'audiobook',
      libraryPath: found.rel,
      id: found.rel,
      title: found.rel.split('/').pop(),
      artist: book.author || parent.split('/').pop() || '',
    }
  }

  /** A tap on a book: what the display opens. */
  async function choose(id) {
    const book = bookOn(id)
    if (!book) return { ok: false }
    const found = await findLocal(host.paths?.media, book.title)
    if (found) {
      // (FA-017: the copy on the card plays, also when it cannot - W-06: then a message, not the stream)
      if (!(await playable(found))) {
        ;(log.error ?? log.warn)(`[audiobookshelf] the copy on the box cannot be played: ${found.rel}`)
        return { ok: false, notice: NOTE.broken }
      }
      log.info(`[audiobookshelf] "${book.title}" lies on the box: played from there`)
      await wishFor(found, book).catch(() => undefined)
      return { ok: true, local: true, media: await localMedia(found, book) }
    }
    // (the display says these itself; the notes of /notice are for what happens later)
    if (!connected()) return { ok: false, notice: NOTE.unreachable }
    selected = { id: book.id, title: book.title, author: book.author }
    return {
      ok: true,
      media: {
        type: 'library',
        category: 'audiobook',
        id: FOLDER,
        libraryPath: FOLDER,
        title: book.title,
        artist: book.author,
        noResume: true,
      },
    }
  }

  /**
   * The copy in `found` ({ rel, files }) as a book of the server: known already (copies.json), or found now - the item's audio
   * files must be as many as the copy's, else a place in the copy is no place in the book. Null if it is none.
   */
  async function copyOf(found, book) {
    const client = clientFor()
    const userId = account.current(client.base)?.user.id ?? ''
    const known = copies.get(found.rel)
    const fits = (e) =>
      e && e.server === client.base && e.userId === userId && e.durations?.length === found.files.length
    if (fits(known) && (!book || known.itemId === book.id)) return known
    if (!book || !connected()) return null
    const item = await account.authorized(client, (t) => client.item(t, book.id))
    const files = audioFilesOf(item)
    if (files.length !== found.files.length) {
      if (!unmatched.has(found.rel)) {
        unmatched.add(found.rel)
        log.info(
          `[audiobookshelf] the copy "${found.rel}" has ${found.files.length} audio files, the server ${files.length}: its progress is not sent`,
        )
      }
      return null
    }
    const entry = {
      itemId: book.id,
      title: String(item.media?.metadata?.title ?? book.title),
      author: String(item.media?.metadata?.authorName ?? book.author ?? ''),
      server: client.base,
      userId,
      libraryId: String(item.libraryId ?? ''),
      duration: Number(item.media?.duration) || files.reduce((n, f) => n + f.duration, 0),
      durations: files.map((f) => f.duration),
      size: files.reduce((n, f) => n + f.size, 0),
      downloaded: known?.downloaded === true,
      ...(known?.place && known.itemId === book.id ? { place: known.place } : {}),
    }
    copies.put(found.rel, entry)
    return entry
  }

  /** A copy tapped on a tab starts where the account got to (FA-024: what was heard last, also on another device). */
  async function wishFor(found, book) {
    wish = null
    if (!connected()) return
    const entry = await copyOf(found, book)
    if (!entry) return
    const client = clientFor()
    // (what the box heard and did not send yet goes first)
    try {
      await flush((await client.status()).date)
    } catch {
      // (the place of the server below, as it is)
    }
    const time = await serverPlace(entry)
    wish = { rel: found.rel, ...placeIn(entry.durations, time), until: now() + WISH_MS }
  }

  /** Remembers where a copy is, as the place known last on the box (FA-039: it counts when the server cannot be asked). */
  function keepPlace(rel, entry, time, finished) {
    entry.place = { time: Math.max(0, Number(time) || 0), finished: finished === true, at: now() }
    copies.put(rel, entry)
  }

  /** The place of the account in the copy's book at the server (the box's unsent places go first), in seconds; a finished book: 0. */
  async function serverPlace(entry) {
    const client = clientFor()
    try {
      await flush((await client.status()).date)
    } catch {
      // (the place of the server below, as it is)
    }
    const p = await account.authorized(client, (t) => client.mediaProgress(t, entry.itemId))
    return !p || p.finished ? 0 : Number(p.currentTime) || 0
  }

  /** Where a copy started another way goes on (FA-039): the server's place, else the one known last on the box; null: none. */
  async function lastPlace(rel, entry) {
    if (connected()) {
      try {
        return placeIn(entry.durations, await serverPlace(entry))
      } catch {
        // (the server did not answer: what the box knows)
      }
    }
    const kept = copies.get(rel)?.place ?? entry.place
    if (!kept) return null
    return placeIn(entry.durations, kept.finished ? 0 : kept.time)
  }

  /** A folder the player plays, if it is one of the box's audiobooks: { rel, dir, files }. */
  async function folderOf(rel) {
    const root = host.paths?.media
    if (!root || typeof rel !== 'string' || !rel.startsWith(`${CATEGORY}/`) || rel.length > 1000) return null
    if (rel.split('/').some((p) => !p || p === '.' || p === '..')) return null
    const dir = path.join(root, rel)
    const files = await audioFiles(dir)
    return files.length ? { rel, dir, files } : null
  }

  /**
   * The player part plays the folder `rel` (player.js): is it a copy of a book of the server? Then { ok, sid, start }: `sid` for
   * the reports, `start` where to begin when it was tapped on a tab ({ index, at }, else null).
   */
  async function copyStart(rel) {
    const found = await folderOf(rel)
    if (!found) return { ok: false }
    const want = nameKey(rel.split('/').pop())
    const book = shown()
      .flatMap((l) => l.entries.flatMap((e) => (e.type === 'series' ? e.books : [e])))
      .find((b) => nameKey(b.title) === want)
    let entry = null
    try {
      entry = await copyOf(found, book ?? null)
    } catch {
      // (the server cannot say: only a copy known already)
    }
    if (!entry) return { ok: false }
    const sid = crypto.randomUUID()
    copyPlays.set(sid, { rel, entry, listening: 0, startedAt: now() })
    const w = wish && wish.rel === rel && now() < wish.until ? { index: wish.index, at: wish.at } : null
    wish = null
    log.info(`[audiobookshelf] the copy "${rel}" plays: its progress goes to the server`)
    if (w) return { ok: true, sid, files: entry.durations.length, start: w, tapped: true }
    // (started another way - Home Assistant, say: the player part jumps here if the player began at the start, FA-039)
    let last = null
    try {
      last = await lastPlace(rel, entry)
    } catch {
      // (nothing known: it plays as the player began it)
    }
    return { ok: true, sid, files: entry.durations.length, start: last, tapped: false }
  }

  /** Where a copy is: { sid, index, seconds, listened, close, finished }. Kept and sent as a session of the box (FA-016, FA-026). */
  function copyReport(body) {
    const sid = String(body?.sid ?? '')
    const play = copyPlays.get(sid)
    if (!play) return { ok: false }
    // (stopped before the player part jumped to the place heard last: nothing of it counts, FA-039)
    if (body.discard === true) {
      copyPlays.delete(sid)
      return { ok: true }
    }
    const { entry } = play
    const finished = body.finished === true
    const time = finished
      ? entry.duration
      : Math.min(entry.duration, timeIn(entry.durations, Number(body.index) || 0, body.seconds))
    const listened = Math.max(0, Math.min(3600, Number(body.listened) || 0))
    play.listening += listened
    const close = body.close === true || finished
    if (close) copyPlays.delete(sid)
    keepPlace(play.rel, entry, time, finished)
    const client = clientFor()
    // (a copy of another server or account: its book is not there)
    if (entry.server !== client.base || entry.userId !== (account.current(client.base)?.user.id ?? ''))
      return { ok: false }
    if (listened > 0 || close) {
      queue.put(
        {
          id: sid,
          server: entry.server,
          userId: entry.userId,
          libraryId: entry.libraryId,
          libraryItemId: entry.itemId,
          bookId: '',
          episodeId: null,
          mediaType: 'book',
          displayTitle: entry.title,
          displayAuthor: entry.author,
          duration: entry.duration,
          playMethod: 3,
          mediaPlayer: 'mpv',
          startTime: 0,
          startedAt: play.startedAt,
        },
        time,
        play.listening,
      )
      void serial(async () => {
        if (!connected()) return
        try {
          await flush((await client.status()).date)
        } catch {
          // (the next check sends it)
        }
      })
    }
    changed(entry.itemId, entry.duration > 0 ? time / entry.duration : 0, finished)
    return { ok: true }
  }

  /** What the server did not take yet goes now (after a check found it; `date` is the server's clock). */
  async function flush(date) {
    if (!queue.size || !connected()) return
    if (!playback.clockRight(date, now())) {
      if (!clockWarned) {
        clockWarned = true
        log.warn('[audiobookshelf] the clock of the box is not right: progress heard offline is sent once it is')
      }
      return
    }
    clockWarned = false
    const client = clientFor()
    const userId = account.current(client.base)?.user.id
    for (const session of queue.due()) {
      // (of another server or account: a sign-in decides about it - adopt() - it is not sent here)
      if (!owned(session, client.base, userId)) continue
      try {
        await account.authorized(client, (t) => client.syncLocal(t, session, device))
        queue.remove(session.id)
        // (a copy's place goes this way every 30 s: said only when it waited for the server)
        if (session.playMethod !== 3 || now() - session.updatedAt > KEPT_MS)
          log.info(`[audiobookshelf] progress heard offline sent ("${session.displayTitle}")`)
      } catch (error) {
        if (error.kind === 'gone') {
          queue.remove(session.id)
          continue
        }
        return
      }
    }
  }

  /** Sends where the session is; what does not reach the server is kept (W-03). */
  async function send(entry, data) {
    const { session } = entry
    const client = clientFor()
    const payload = {
      currentTime: data.currentTime,
      timeListened: data.listened,
      duration: session.duration,
    }
    try {
      if (queue.has(session.id)) throw Object.assign(new Error('kept'), { kind: 'gone' })
      await account.authorized(client, (t) => client.sync(t, session.id, payload, data.close))
      return true
    } catch (error) {
      // (not reachable, the server no longer knows the session - restarted -, or the sign-in is not accepted now: kept, sent as
      // a session of the box - after a new sign-in of the same account too, FA-035)
      queue.put({ ...session, server: client.base }, data.currentTime, entry.listening)
      log.info(
        error.kind === 'auth'
          ? '[audiobookshelf] progress kept on the box, sent when the same account signs in again'
          : `[audiobookshelf] progress kept on the box, sent when the server is reachable (${error.kind ?? 'error'})`,
      )
      return false
    }
  }

  /** The player part reports: { sessionId, currentTime, listened, close, finished, lost }. */
  function report(body) {
    return serial(async () => {
      const entry = current
      const sid = String(body?.sessionId ?? '')
      const lost = () => {
        ;(log.error ?? log.warn)('[audiobookshelf] the stream broke off and could not be resumed')
        note(NOTE.lost)
      }
      if (!entry || entry.session.id !== sid) {
        // (the tries to go on ended without a session: the message still goes to the display)
        if (body?.lost === true) lost()
        return { ok: false }
      }
      const duration = entry.session.duration
      const finished = body.finished === true
      const time = finished ? duration : Math.max(0, Math.min(duration, Number(body.currentTime) || 0))
      const listened = Math.max(0, Math.min(3600, Number(body.listened) || 0))
      entry.listening += listened
      entry.at = time
      const close = body.close === true || finished || body.lost === true
      if (listened > 0 || close) await send(entry, { currentTime: time, listened, close })
      if (body.lost === true) lost()
      if (close) current = null
      changed(entry.session.libraryItemId, duration > 0 ? time / duration : 0, finished)
      return { ok: true }
    })
  }

  /** The player starts the book tapped last: a new session at the place of the account. */
  function start() {
    return serial(async () => {
      const book = selected
      if (!book || !connected()) return { ok: false }
      const client = clientFor()
      // (what is kept goes first: the server then knows where the box got to - FA-024)
      try {
        const s = await client.status()
        await flush(s.date)
      } catch {
        // (the start below finds out)
      }
      const before = current
      current = null
      if (before) await send(before, { currentTime: before.at, listened: 0, close: true })
      let opened
      try {
        opened = await account.authorized(client, (t) => client.play(t, book.id, device))
      } catch (error) {
        log.warn(
          `[audiobookshelf] "${book.title}" could not be started: ${error.kind ?? 'error'} ${error.status ?? ''}`.trim(),
        )
        note(NOTE.unreachable)
        return { ok: false }
      }
      const files = playback.filesOf({ audioTracks: opened.audioTracks })
      const tracks = playback.tracksOf(files, opened.chapters)
      if (!tracks.length) {
        log.warn(`[audiobookshelf] "${book.title}" has no audio file the box can play`)
        return { ok: false }
      }
      let port
      try {
        port = await streamPort()
      } catch (error) {
        log.warn(`[audiobookshelf] no port for the stream: ${error.code ?? error.message}`)
        return { ok: false }
      }
      const startAt = opened.session.startTime
      const key = crypto.randomBytes(16).toString('hex')
      current = { session: opened.session, key, files, tracks, listening: 0, at: startAt }
      const place = playback.locate(tracks, startAt)
      log.info(`[audiobookshelf] "${book.title}" plays from the server (track ${place.index + 1} of ${tracks.length})`)
      return {
        ok: true,
        sessionId: opened.session.id,
        album: opened.session.displayTitle || book.title,
        duration: opened.session.duration,
        start: place,
        tracks: tracks.map((t) => ({
          url: `http://127.0.0.1:${port}/${key}/${t.file}`,
          from: t.from,
          to: t.to,
          at: t.at,
          title: t.title,
        })),
      }
    })
  }

  /**
   * The audio files go to mpv through a server of their own on 127.0.0.1 (a port of the system's choice): the core lets mpv
   * reach only its own stream addresses at the box's servers (request-guard.ts), so a stream of a foreign feed cannot be turned
   * against them. Each session has an address with a key nobody can guess; only the files of the open session are served.
   */
  let streamServer = null
  const streamPort = () => {
    if (!streamServer)
      streamServer = new Promise((resolve, reject) => {
        const server = http.createServer((req, res) => {
          stream(req, res).catch(() => {
            if (!res.headersSent) res.statusCode = 500
            res.end()
          })
        })
        server.on('error', (error) => {
          streamServer = null
          reject(error)
        })
        server.listen(0, '127.0.0.1', () => {
          server.unref?.()
          resolve(server)
        })
      })
    return streamServer.then((server) => server.address().port)
  }

  const fail = (res, code) => {
    res.statusCode = code
    res.end()
  }

  /**
   * An audio file at the server (`range` as mpv asked), with up to three new tries when it is not to be had (W-01): the answer
   * as it streams (200, 206 or 416), null when nobody waits for it any more (`gone`), else an error.
   */
  async function openFile(file, range, gone, waits = retryMs) {
    const client = clientFor()
    let last
    for (let i = 0; i <= waits.length; i++) {
      if (i > 0) {
        await sleep(waits[i - 1])
        if (gone()) return null
      }
      try {
        const up = await account.authorized(client, async (t) => {
          const answer = await client.file(t, file.url, range)
          if (answer.statusCode === 401 || answer.statusCode === 403) {
            answer.abort()
            throw Object.assign(new Error('file: not allowed'), { kind: 'auth', status: answer.statusCode })
          }
          return answer
        })
        const status = up.statusCode ?? 0
        if (status === 200 || status === 206 || status === 416) return up
        up.abort()
        last = Object.assign(new Error(`file: HTTP ${status}`), { kind: 'server', status })
        // (the file is gone, the request is wrong: another try does not help)
        if (status >= 400 && status < 500) break
      } catch (error) {
        last = error
        if (error.kind === 'auth' || error.kind === 'bad-url') break
      }
    }
    throw last
  }

  /** Passes `source` on to `res` until it ends; true if it came complete, false if it broke off (or the player let go). */
  const pump = (source, res) =>
    new Promise((resolve) => {
      source.on('data', (chunk) => {
        if (!res.write(chunk)) {
          source.pause()
          res.once('drain', () => source.resume())
        }
      })
      source.on('error', () => undefined)
      source.on('close', () => resolve(source.complete === true))
    })

  /**
   * An audio file of the open session (/<key>/<n>), passed on from the server with the Range of the player. When the server
   * breaks off, the rest is asked for again from the same byte (up to three tries) and goes on in the same answer: mpv does not
   * notice. Only when that does not work, the answer breaks off - the player part stops and says so.
   */
  async function stream(req, res) {
    const [, key = '', part = ''] = String(req.url ?? '')
      .split('?')[0]
      .split('/')
    const n = Number(part)
    const entry = current
    const file = entry && entry.key === key && /^\d{1,4}$/.test(part) ? entry.files[n] : null
    if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) return fail(res, 404)
    const sid = entry.session.id
    let left = false
    res.on('close', () => {
      if (!res.writableEnded) left = true
    })
    const gone = () => left || current !== entry
    const failed = (error) => {
      broken.set(sid, now())
      log.warn(
        `[audiobookshelf] audio file not to be had: ${error?.kind ?? 'error'} ${error?.code ?? error?.status ?? ''}`.trim(),
      )
    }
    const range = /^bytes=\d*-\d*$/.test(String(req.headers?.range ?? '')) ? req.headers.range : undefined
    // (a file of this session was not to be had a moment ago, after the tries: the next tracks do not wait again)
    const lately = broken.has(sid) && now() - broken.get(sid) < BROKEN_MS
    let source
    try {
      source = await openFile(file, range, gone, lately ? [] : retryMs)
    } catch (error) {
      failed(error)
      return fail(res, 502)
    }
    if (!source) return res.end()
    // (416: a place behind the end of the file - mpv asks that at its end)
    if (source.statusCode === 416) {
      source.abort()
      return fail(res, 416)
    }
    res.statusCode = source.statusCode
    for (const name of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
      if (source.headers[name] !== undefined) res.setHeader(name, source.headers[name])
    }
    if (req.method === 'HEAD') {
      source.abort()
      return res.end()
    }
    // where the answer lies in the file
    const span = /^bytes (\d+)-(\d+)\//.exec(String(source.headers['content-range'] ?? ''))
    const from = span ? Number(span[1]) : 0
    const to = span ? Number(span[2]) : Number(source.headers['content-length']) - 1
    let sent = 0
    const counting = (s) => {
      s.on('data', (chunk) => {
        sent += chunk.length
      })
      return s
    }
    res.on('close', () => source?.abort())
    for (;;) {
      if (await pump(counting(source), res)) return res.end()
      if (gone()) return
      if (!Number.isFinite(to) || from + sent > to) return res.end()
      // (broken off: the rest from the same byte)
      log.info('[audiobookshelf] the stream broke off: asked again from the same place')
      let next
      try {
        next = await openFile(file, `bytes=${from + sent}-${to}`, gone)
      } catch (error) {
        failed(error)
        return res.destroy()
      }
      if (!next) return
      if (next.statusCode !== 206) {
        next.abort()
        failed({ kind: 'server', status: next.statusCode })
        return res.destroy()
      }
      source = next
    }
  }

  return {
    FOLDER,
    choose,
    start,
    report,
    flush,
    copyStart,
    copyReport,
    /** A note for the display (a download that failed, say). */
    note,
    /** The stream server goes (the API part stops). */
    close() {
      void streamServer?.then((server) => server.close()).catch(() => undefined)
      streamServer = null
    },
    /** Did a stream of session `sid` break off lately? (asked once: the answer is forgotten) */
    broke(sid) {
      const at = broken.get(sid)
      broken.delete(sid)
      return at !== undefined && now() - at < BROKEN_MS
    },
    notice: () => (now() - notice.at < NOTICE_MS ? { n: notice.n, text: notice.text } : { n: notice.n, text: '' }),
    /** Signed out, another server: what plays now is not reported any more. The places kept stay (FA-035, see adopt). */
    stop() {
      selected = null
      current = null
      wish = null
      copyPlays.clear()
    },
    /** Everything forgotten ("Alle Daten löschen"): what plays, the places kept, the id of the box at the server (a new one). */
    forget() {
      selected = null
      current = null
      wish = null
      copyPlays.clear()
      queue.clear()
      device.deviceId = crypto.randomUUID()
    },
    /** A sign-in at `server` as `userId`: the places kept for this account stay (and go to the server), those of another
     *  account or server are dropped. Compared are the server and the account, not the way of the sign-in. Gives how many went. */
    adopt(server, userId) {
      let dropped = 0
      for (const session of queue.due()) {
        if (owned(session, server, userId)) continue
        queue.remove(session.id)
        dropped++
      }
      return dropped
    },
    get pending() {
      return queue.size
    },
    fromBox,
  }
}

module.exports = { createListening, fromBox, owned, FOLDER, NOTE }
