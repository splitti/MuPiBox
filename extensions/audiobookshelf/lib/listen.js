// Listening, API part: a tap on a book of a tab plays it - from the card when it lies on the box (FA-017), else from the server
// (FA-009) at the place the account got to (FA-006). The progress goes back to the server (FA-016) through a playback session
// of the server; what the server did not take is kept and sent later (W-03), the place heard last wins (FA-024), and the clock
// of the box is checked first (W-05).
//
// The player part (player.js) plays the "folder" FOLDER: it asks /now for the tracks, mpv plays the audio files from a stream
// server of this part on 127.0.0.1 (the token of the account stays here), and the player part tells /sync where it is. /now,
// /sync and /broken are for the box itself only.
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')
const crypto = require('node:crypto')
const playback = require('./playback.js')
const { findLocal, playable } = require('./local.js')

const FOLDER = '_audiobookshelf_'
const BROKEN_MS = 2 * 60 * 1000
const NOTICE_MS = 15 * 1000
// a stream that breaks off: asked again after these waits (W-01: up to three new tries at the same place)
const RETRY_MS = [2000, 5000, 10000]

// what the display shows (i18n of the display: display.js)
const NOTE = {
  lost: 'lost', // "Verbindung verloren" (W-01)
  broken: 'broken', // "Datei kann nicht abgespielt werden" (W-06)
  unreachable: 'unreachable', // "Server nicht erreichbar"
}

/** Is the request from the box itself (the player part, mpv)? Not through the proxy of port 80 (8201, see request-guard.ts). */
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
 * changed(itemId, progress, done) (the tabs show the new progress).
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
      // (another account's: it cannot be sent any more)
      if (session.userId && userId && session.userId !== userId) {
        queue.remove(session.id)
        continue
      }
      try {
        await account.authorized(client, (t) => client.syncLocal(t, session, device))
        queue.remove(session.id)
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
      // (not reachable, or the server no longer knows the session - restarted: kept, sent as a session of the box)
      if (error.kind === 'auth') return false
      queue.put(session, data.currentTime, entry.listening)
      log.info(
        `[audiobookshelf] progress kept on the box, sent when the server is reachable (${error.kind ?? 'error'})`,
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
    /** Signed out, another server: nothing of the account before is kept. */
    forget() {
      selected = null
      current = null
      queue.clear()
    },
    get pending() {
      return queue.size
    },
    fromBox,
  }
}

module.exports = { createListening, fromBox, FOLDER, NOTE }
