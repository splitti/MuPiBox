// Downloads (FA-010, FA-011, FA-029): a book of the server goes to the box's audiobooks, audiobook/<series>/<nn> - <title> (a
// book in no series: audiobook/<title>/<title>), with its cover as cover.jpg - a folder like any other of the box, there also without the extension. The files are written to a hidden
// folder first (PARTIAL, on the same card) and moved to their place only when every one is complete: a download that fails, is
// cancelled or is cut by a power loss leaves nothing half in the library (D-02 to D-05, D-14). One download at a time, the
// others wait in a row (D-13). Started at the display of the box or in the app: the same (FA-010).
const fs = require('node:fs')
const path = require('node:path')
const { findLocal, placeOf, safeName, AUDIO, CATEGORY } = require('./local.js')

// the hidden folder of the download that runs (in the media folder, next to the categories: the box does not list it)
const PARTIAL = '.audiobookshelf-partial'
// this much stays free on the card after a download (the box needs room of its own)
const RESERVE_BYTES = 256 * 1024 * 1024
// a download that breaks off: tried again after these waits (D-03, D-04: up to three new tries), from the byte it got to
const RETRY_MS = [2000, 5000, 10000]
// nothing of the file came for this long: the server does not answer (D-04)
const IDLE_MS = 30 * 1000

// What a download ended with, as fixed sentences (the app translates them, i18n/en.json; the display has its own, display.js)
const DL = {
  started: 'Download gestartet',
  queued: 'Wird als Nächstes geladen',
  busy: 'Wird schon geladen',
  done: 'Auf die Box geladen',
  space: 'Nicht genug Speicherplatz',
  full: 'Speicher voll, Download abgebrochen',
  lost: 'Verbindung verloren, bitte später erneut laden',
  server: 'Server antwortet nicht',
  interrupted: 'Download wurde unterbrochen',
  exists: 'Hörbuch ist schon auf der Box',
  forbidden: 'Keine Berechtigung zum Herunterladen',
  relogin: 'Bitte in der Admin-Oberfläche neu anmelden',
  gone: 'Hörbuch nicht mehr verfügbar',
  corrupt: 'Download fehlerhaft',
  write: 'Speichern nicht möglich',
  cancelled: 'Download abgebrochen',
  format: 'Format wird nicht unterstützt',
  unreachable: 'Server nicht erreichbar',
}
// the cause in the app, after the sentence (D-01, D-07)
const HINT = {
  forbidden: 'Am Server dem Konto der Box das Recht „Herunterladen“ geben',
  need: 'Benötigt: {}',
  free: 'Frei: {}',
}
// (these end a download at once; the others are tried again)
const FINAL = new Set(['space', 'full', 'write', 'forbidden', 'relogin', 'gone', 'format', 'exists', 'cancelled'])

const dlError = (kind, extra = {}) => Object.assign(new Error(`download: ${kind}`), { dl: kind, ...extra })

/** A size for people: 1.2 GB, 69 MB, 512 KB. */
function sizeText(bytes) {
  const n = Number(bytes) || 0
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`
  return `${Math.max(1, Math.round(n / 1e3))} KB`
}

/** The audio files of an item of the server (expanded), in the order of the book: { ino, name, ext, size, duration }. */
function audioFilesOf(item) {
  return (Array.isArray(item?.media?.audioFiles) ? item.media.audioFiles : [])
    .filter((f) => f && !f.exclude && f.ino)
    .map((f) => ({
      ino: String(f.ino),
      index: Number(f.index) || 0,
      name: String(f.metadata?.filename ?? ''),
      ext: String(f.metadata?.ext ?? path.extname(String(f.metadata?.filename ?? ''))).toLowerCase(),
      size: Number(f.metadata?.size) || 0,
      duration: Number(f.duration) || 0,
    }))
    .sort((a, b) => a.index - b.index)
}

/**
 * The names of the files on the box: their own names, made safe - with a number before them when the box would sort them
 * otherwise than the book has them (the player plays a folder in the order of the names).
 */
function fileNames(files) {
  const own = files.map((f, i) => {
    const base = safeName(path.basename(f.name, path.extname(f.name))) || `Track ${i + 1}`
    return `${base}${f.ext}`
  })
  const sorted = [...own].sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
  const unique = new Set(own.map((n) => n.toLowerCase())).size === own.length
  if (unique && sorted.every((n, i) => n === own[i])) return own
  const width = String(files.length).length < 2 ? 2 : String(files.length).length
  return own.map((n, i) => `${String(i + 1).padStart(width, '0')} - ${n}`)
}

/**
 * deps: host, log, now, account, clientFor(), connected(), bookOn(id) (a book on a tab), copies (copies.js), note(kind) (a note
 * on the display), changedLibrary() (the box's lists read anew), reload() (the server's libraries loaded anew), statfs(dir),
 * sleep(ms), retryMs, reserveBytes, idleMs.
 */
function createDownloads(deps) {
  const { host, log, account, clientFor, connected, bookOn, copies } = deps
  const now = deps.now ?? (() => Date.now())
  const note = deps.note ?? (() => undefined)
  const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  const statfs = deps.statfs ?? ((dir) => fs.statfsSync(dir))
  const retryMs = deps.retryMs ?? RETRY_MS
  const reserve = deps.reserveBytes ?? RESERVE_BYTES
  const idleMs = deps.idleMs ?? IDLE_MS
  const media = () => host.paths?.media ?? ''
  const marker = path.join(host.dataDir, 'download.json')

  let queue = [] // [{ id, title, author, size, from }] - from: 'box', 'app' or 'auto' (FA-044)
  let job = null // { id, title, author, from, total, done, abort }
  let last = null // { id, title, kind, need?, free?, at }
  let forgotten = false // "Alle Daten löschen": a download cut by it is not "the last one"

  // (a download that ran when the box went off: its half files go, it is not started again - D-05)
  try {
    const was = JSON.parse(fs.readFileSync(marker, 'utf8'))
    if (was?.id) {
      last = { id: String(was.id), title: String(was.title ?? ''), kind: 'interrupted', at: now() }
      log.info(
        `[audiobookshelf] the download of "${last.title}" was interrupted (the box went off): its files are removed`,
      )
    }
  } catch {
    // (none ran)
  }
  fs.rmSync(marker, { force: true })
  if (media()) fs.rmSync(path.join(media(), PARTIAL), { recursive: true, force: true })

  const kick = () => {
    if (job || !queue.length) return
    const next = queue.shift()
    void run(next)
    // (FA-040: a download runs - the box stays on while it and the ones waiting load, lib/awake.js)
    deps.onStart?.()
  }

  /** One file to `target`, from the byte `have` on; resolves when the server's answer ended (complete or not). */
  function piece(client, itemId, file, target, have, signal, onBytes) {
    return new Promise((resolve, reject) => {
      let done = false
      let answer = null
      let out = null
      let idle = null
      const finish = (error) => {
        if (done) return
        done = true
        clearTimeout(idle)
        signal.removeEventListener('abort', onAbort)
        answer?.abort()
        const close = () => (error ? reject(error) : resolve())
        if (out && !out.closed) {
          out.once('close', close)
          if (error) out.destroy()
          else out.end()
        } else close()
      }
      const onAbort = () => finish(dlError('cancelled'))
      signal.addEventListener('abort', onAbort)
      const watch = () => {
        clearTimeout(idle)
        idle = setTimeout(() => finish(dlError('server', { why: 'no data' })), idleMs)
      }
      watch()
      account
        .authorized(client, async (t) => {
          const res = await client.download(t, itemId, file.ino, have > 0 ? `bytes=${have}-` : undefined)
          if (res.statusCode === 401) {
            res.abort()
            throw Object.assign(new Error('download: not allowed'), { kind: 'auth', status: 401 })
          }
          return res
        })
        .then((res) => {
          answer = res
          if (done) return res.abort()
          const status = res.statusCode ?? 0
          if (status === 403) return finish(dlError('forbidden'))
          if (status === 404) return finish(dlError('gone'))
          if (status === 416 && have >= file.size) return finish()
          if (status !== 200 && status !== 206) return finish(dlError('server', { status }))
          // (the server did not take the Range: the file anew)
          const from = status === 206 ? have : 0
          if (from === 0) onBytes(-have)
          out = fs.createWriteStream(target, { flags: from > 0 ? 'a' : 'w' })
          out.on('error', (error) =>
            finish(
              dlError(error.code === 'ENOSPC' || error.code === 'EDQUOT' ? 'full' : 'write', { code: error.code }),
            ),
          )
          res.on('data', (chunk) => {
            watch()
            onBytes(chunk.length)
            if (!out.write(chunk)) {
              res.pause()
              out.once('drain', () => res.resume())
            }
          })
          res.on('error', () => undefined)
          res.on('close', () => finish(res.complete ? undefined : dlError('lost', { why: 'broke off' })))
        })
        .catch((error) => {
          if (error.dl) return finish(error)
          if (error.kind === 'auth' || error.kind === 'none') return finish(dlError('relogin'))
          finish(dlError(error.code === 'ETIMEDOUT' ? 'server' : 'lost', { code: error.code }))
        })
    })
  }

  /** One audio file, with up to three new tries from where it got to (D-03, D-04); a wrong size is fetched anew (D-10). */
  async function fetchFile(client, itemId, file, target, signal, progress) {
    const sizeNow = () => {
      try {
        return fs.statSync(target).size
      } catch {
        return 0
      }
    }
    let tries = 0
    for (;;) {
      if (signal.aborted) throw dlError('cancelled')
      try {
        await piece(client, itemId, file, target, sizeNow(), signal, progress)
        const size = sizeNow()
        if (!file.size || size === file.size) return
        fs.rmSync(target, { force: true })
        progress(-size)
        throw dlError('corrupt', { why: `${size} of ${file.size} bytes` })
      } catch (error) {
        if (signal.aborted) throw dlError('cancelled')
        if (FINAL.has(error.dl) || tries >= retryMs.length) throw error
        log.info(
          `[audiobookshelf] download: ${error.dl} (${error.why ?? error.code ?? error.status ?? ''}), tried again`,
        )
        await sleep(retryMs[tries++])
      }
    }
  }

  /** The book `entry` to the card: everything into the hidden folder, then moved to its place. */
  async function fetchBook(entry, partial, signal) {
    const client = clientFor()
    let item
    try {
      item = await account.authorized(client, (t) => client.item(t, entry.id))
    } catch (error) {
      if (error.kind === 'gone') throw dlError('gone')
      if (error.kind === 'auth' || error.kind === 'none') throw dlError('relogin')
      throw dlError(error.kind === 'unreachable' && error.code !== 'ETIMEDOUT' ? 'lost' : 'server', {
        code: error.code,
      })
    }
    const files = audioFilesOf(item)
    // (D-15: only what the player of the box plays from a folder - no m4b)
    if (!files.length || files.some((f) => !AUDIO.test(`x${f.ext}`))) throw dlError('format')
    const meta = item.media?.metadata ?? {}
    const title = String(meta.title ?? '').trim() || entry.title
    const author = String(meta.authorName ?? '').trim() || entry.author
    // (FA-011: <series>/<nn> - <title>, a book in no series <title>/<title> - the author is not part of it)
    const place = placeOf(meta, title)
    if (!place) throw dlError('write', { why: 'no name for the folder' })
    const rel = `${CATEGORY}/${place.folder}/${place.album}`
    if (await findLocal(media(), title)) throw dlError('exists')
    const total = files.reduce((n, f) => n + f.size, 0)
    job.total = total
    // (D-01: not started when the card has too little room)
    let free = Number.POSITIVE_INFINITY
    try {
      const st = statfs(media())
      free = Number(st.bavail) * Number(st.bsize)
    } catch {
      // (not known: writing finds out - D-02)
    }
    if (free - reserve < total) throw dlError('space', { need: total, free: Math.max(0, free - reserve) })
    try {
      fs.rmSync(partial, { recursive: true, force: true })
      fs.mkdirSync(partial, { recursive: true })
    } catch (error) {
      throw dlError(error.code === 'ENOSPC' ? 'full' : 'write', { code: error.code })
    }
    log.info(`[audiobookshelf] download of "${title}" begins: ${files.length} files, ${sizeText(total)}`)
    const names = fileNames(files)
    let base = 0
    for (let i = 0; i < files.length; i++) {
      let here = 0
      await fetchFile(client, entry.id, files[i], path.join(partial, names[i]), signal, (n) => {
        here += n
        job.done = base + here
      })
      base += files[i].size
      job.done = base
    }
    // (D-11: a book without its cover stays; the box shows its card for it)
    try {
      const cover = await account.authorized(client, (t) => client.cover(t, entry.id, 800))
      if (cover?.bytes?.length) fs.writeFileSync(path.join(partial, 'cover.jpg'), cover.bytes)
      else log.warn(`[audiobookshelf] download of "${title}": no cover at the server`)
    } catch (error) {
      if (signal.aborted) throw dlError('cancelled')
      log.warn(`[audiobookshelf] download of "${title}": no cover (${error.kind ?? error.code ?? 'error'})`)
    }
    if (signal.aborted) throw dlError('cancelled')
    const final = path.join(media(), rel)
    if (fs.existsSync(final)) throw dlError('exists')
    try {
      fs.mkdirSync(path.dirname(final), { recursive: true })
      fs.renameSync(partial, final)
    } catch (error) {
      throw dlError(error.code === 'ENOSPC' ? 'full' : 'write', { code: error.code })
    }
    const a = account.current(client.base)
    copies.put(rel, {
      itemId: entry.id,
      title,
      author,
      server: client.base,
      userId: a?.user.id ?? '',
      libraryId: String(item.libraryId ?? ''),
      duration: Number(item.media?.duration) || files.reduce((n, f) => n + f.duration, 0),
      durations: files.map((f) => f.duration),
      size: total,
      downloaded: true,
    })
    return rel
  }

  async function run(entry) {
    const controller = new AbortController()
    job = { ...entry, total: entry.size || 0, done: 0, abort: () => controller.abort() }
    try {
      fs.writeFileSync(marker, JSON.stringify({ id: entry.id, title: entry.title }), { mode: 0o600 })
    } catch {
      // (the card is read-only: writing the files finds out)
    }
    const partial = path.join(media(), PARTIAL, safeName(entry.id) || 'book')
    let ended = 'done'
    try {
      const rel = await fetchBook(entry, partial, controller.signal)
      last = { id: entry.id, title: entry.title, kind: 'done', at: now() }
      log.info(`[audiobookshelf] downloaded${entry.from === 'auto' ? ' (auto)' : ''}: ${rel}`)
      deps.changedLibrary?.()
    } catch (error) {
      const kind = controller.signal.aborted ? 'cancelled' : error.dl && DL[error.dl] ? error.dl : 'server'
      ended = kind
      // (FA-044: an automatic one the box cannot play or that is there already is left out without a word - D-15, D-06)
      const quiet = entry.from === 'auto' && (kind === 'format' || kind === 'exists')
      if (!forgotten && !quiet)
        last = { id: entry.id, title: entry.title, kind, need: error.need, free: error.free, at: now() }
      const why = error.why ?? error.code ?? error.status ?? ''
      if (kind === 'cancelled') log.info(`[audiobookshelf] download of "${entry.title}" cancelled`)
      else if (quiet) log.info(`[audiobookshelf] auto-download of "${entry.title}" left out: ${kind}`)
      else
        (log.error ?? log.warn)(
          `[audiobookshelf] download of "${entry.title}" failed: ${kind}${why ? ` (${why})` : ''}`,
        )
      // (the note on the display: for a download started there)
      if (entry.from === 'box' && kind !== 'cancelled') note(kind)
      if (kind === 'gone') deps.reload?.()
    } finally {
      try {
        fs.rmSync(partial, { recursive: true, force: true })
        fs.rmSync(marker, { force: true })
        // (the hidden folder goes when it is empty: nothing of the extension stays in the media folder)
        const top = path.dirname(partial)
        if (fs.existsSync(top) && fs.readdirSync(top).length === 0) fs.rmdirSync(top)
      } catch {
        // (left for the next start of the box)
      }
      job = null
      forgotten = false
      deps.onEnd?.(entry, ended)
      kick()
    }
  }

  return {
    /** A download wished for (`from`: 'box' or 'app'): { ok, kind } - kind a key of DL. */
    async add(id, from = 'app') {
      const book = bookOn(id)
      if (!book) return { ok: false, kind: 'gone' }
      if (job?.id === id || queue.some((e) => e.id === id)) return { ok: false, kind: 'busy' }
      if (!connected()) return { ok: false, kind: 'unreachable' }
      const a = account.current(clientFor().base)
      if (a?.user?.canDownload === false) return { ok: false, kind: 'forbidden' }
      if (await findLocal(media(), book.title)) return { ok: false, kind: 'exists' }
      // (D-01 at once, as far as it is known: the size of the list; the download checks it again with the files)
      try {
        const st = statfs(media())
        const free = Number(st.bavail) * Number(st.bsize) - reserve
        if (book.size && free < book.size) {
          last = { id, title: book.title, kind: 'space', need: book.size, free: Math.max(0, free), at: now() }
          return { ok: false, kind: 'space' }
        }
      } catch {
        // (not known)
      }
      const entry = { id, title: book.title, author: book.author, size: book.size || 0, from }
      // (FA-044: one wished for by hand comes before the automatic ones)
      const firstAuto = from === 'auto' ? -1 : queue.findIndex((e) => e.from === 'auto')
      if (firstAuto < 0) queue.push(entry)
      else queue.splice(firstAuto, 0, entry)
      const waiting = !!job
      kick()
      return { ok: true, kind: waiting ? 'queued' : 'started' }
    },
    /** Cancels the download of `id` (it runs: stopped and its files removed; it waits: out of the row). */
    cancel(id) {
      if (job && (id === undefined || job.id === id)) {
        job.abort()
        return true
      }
      const gone = queue.filter((e) => id === undefined || e.id === id)
      queue = queue.filter((e) => !gone.includes(e))
      if (gone.length) {
        log.info('[audiobookshelf] waiting downloads cancelled')
        // (FA-044: cancelled by hand - the auto-download leaves them out from now on)
        for (const e of gone) deps.onEnd?.(e, 'cancelled')
        return true
      }
      return false
    },
    /** The automatic ones that wait leave the row (FA-044: switched off, or the card is full). */
    dropAuto() {
      queue = queue.filter((e) => e.from !== 'auto')
    },
    /** Everything is stopped (signed out, another server, the extension stops). */
    stopAll() {
      queue = []
      job?.abort()
    },
    /** Everything stopped and forgotten, also the last download ("Alle Daten löschen"). */
    forget() {
      forgotten = true
      queue = []
      last = null
      if (job) job.abort()
      else forgotten = false
    },
    /** Where the download of each book is: id -> { state: 'loading' | 'queued', percent }. */
    states() {
      const out = {}
      if (job)
        out[job.id] = {
          state: 'loading',
          percent: job.total ? Math.min(99, Math.floor((job.done / job.total) * 100)) : 0,
        }
      for (const e of queue) out[e.id] = { state: 'queued', percent: 0 }
      return out
    },
    get job() {
      return job ? { id: job.id, title: job.title, done: job.done, total: job.total } : null
    },
    get queue() {
      return queue.map((e) => ({ id: e.id, title: e.title }))
    },
    get last() {
      return last
    },
    PARTIAL,
  }
}

module.exports = { createDownloads, audioFilesOf, fileNames, sizeText, DL, HINT, PARTIAL }
