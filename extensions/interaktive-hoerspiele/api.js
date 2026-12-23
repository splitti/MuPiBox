// Interactive audio plays, API part: the content comes from the ARD's server (abenteuer.ard.de) and is kept on the box as it is played,
// so a play that was heard once (or loaded for offline use) needs no internet. The display asks for
//   /plays      the list of plays (kept six hours; an old copy when the ARD cannot be reached) and the saved positions
//   /scene      one scene of a play (the story graph), /media one audio or picture file, /prefetch loads the next scenes ahead
//   /progress, /save, /forget   the saved position of a play ("save current position")
//   /offline    loads a whole play in the background, /offline/state tells how far it is
// Files that are copied into <data>/cache/ by hand (same names as on the server) are used as they are.
'use strict'

const cp = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const logic = require('./logic.js')

const PLAYS_FRESH_MS = 6 * 60 * 60 * 1000
const SCENE_FRESH_MS = 24 * 60 * 60 * 1000
const MAX_FILE = 120 * 1024 * 1024
const MIN_FREE_FOR_OFFLINE = 1.5 * 1024 * 1024 * 1024
// (a file is loaded while playing only with this much left on the SD card: the box itself needs room to run)
const MIN_FREE_FOR_FILE = 500 * 1024 * 1024
const FETCH_TIMEOUT_MS = 20 * 1000
const FILE_TIMEOUT_MS = 120 * 1000

exports.activate = (host) => {
  const log = host.log ?? console
  const deps = host.deps ?? {}
  const request = deps.fetch ?? fetch
  const clock = deps.now ?? Date.now
  const dataDir = host.dataDir ?? __dirname
  const cacheDir = path.join(dataDir, 'cache')
  const sceneDir = path.join(dataDir, 'scenes')
  const playsFile = path.join(dataDir, 'plays.json')
  const savesFile = path.join(dataDir, 'saves.json')
  const playerUrl = host.playerUrl ?? 'http://127.0.0.1:5005'
  const ownAddresses = deps.addresses ?? (() => Object.values(os.networkInterfaces()).flat().filter(Boolean).map((i) => i.address))
  const fromBox = (req) => logic.fromBox(req, ownAddresses())

  // (host.settings() answers with a promise, with the manifest defaults behind the stored values)
  const settings = async () => {
    try {
      return (typeof host.settings === 'function' ? await host.settings() : null) ?? {}
    } catch {
      return {}
    }
  }
  const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)))
  // (the parts of loads cut short - power gone, server restarted - carry another process id and are never taken up again)
  fs.promises
    .readdir(cacheDir)
    .then((names) => Promise.all(names.filter((n) => n.endsWith('.part')).map((n) => fs.promises.unlink(path.join(cacheDir, n)).catch(() => {}))))
    .catch(() => {})
  const warn = (message) => (log.warn ?? log.info ?? console.warn).call(log, `[Extension interaktive-hoerspiele] ${message}`)

  // ---- small helpers -------------------------------------------------------------------------------------------------------
  const readJson = async (file) => {
    try {
      return JSON.parse(await fs.promises.readFile(file, 'utf8'))
    } catch {
      return null
    }
  }
  /** Written whole or not at all: a power cut leaves the old file, never half of a new one. */
  const writeJson = async (file, value) => {
    await fs.promises.mkdir(path.dirname(file), { recursive: true })
    const tmp = `${file}.${process.pid}.tmp`
    await fs.promises.writeFile(tmp, JSON.stringify(value))
    await fs.promises.rename(tmp, file)
  }
  const getJson = async (url) => {
    const response = await request(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return response.json()
  }
  const ageOf = async (file) => {
    try {
      return clock() - (await fs.promises.stat(file)).mtimeMs
    } catch {
      return Infinity
    }
  }

  // ---- plays and scenes ----------------------------------------------------------------------------------------------------
  let playsMemory = { at: 0, plays: null }

  async function getPlays() {
    if (playsMemory.plays && clock() - playsMemory.at < PLAYS_FRESH_MS) return playsMemory.plays
    let plays = null
    if ((await ageOf(playsFile)) < PLAYS_FRESH_MS) plays = await readJson(playsFile)
    if (!plays) {
      try {
        const body = await getJson(logic.playsUrl())
        plays = (Array.isArray(body?.data) ? body.data : []).map(logic.normalizePlay).filter(Boolean)
        if (plays.length > 0) await writeJson(playsFile, plays)
      } catch (error) {
        warn(`list of plays: ${error}`)
        plays = await readJson(playsFile) // (old, but better than none)
      }
    }
    if (Array.isArray(plays) && plays.length > 0) playsMemory = { at: clock(), plays }
    return Array.isArray(plays) ? plays : []
  }

  const refreshing = new Set()
  async function getScene(id) {
    const file = path.join(sceneDir, `${id}.json`)
    const kept = await readJson(file)
    if (kept) {
      // (an old copy is used as it is and fetched anew in the background: a box in a WLAN without internet does not wait
      // 20 s for every scene of a play loaded for offline)
      if ((await ageOf(file)) >= SCENE_FRESH_MS && !refreshing.has(id)) {
        refreshing.add(id)
        fetchScene(id, file).finally(() => refreshing.delete(id))
      }
      return kept
    }
    return (await fetchScene(id, file)) ?? readJson(file)
  }

  async function fetchScene(id, file) {
    try {
      const body = await getJson(logic.sceneUrl(id))
      const scene = logic.normalizeScene(Array.isArray(body?.data) ? body.data[0] : null)
      if (scene && scene.id === id) {
        await writeJson(file, scene)
        return scene
      }
    } catch (error) {
      warn(`scene ${id}: ${error}`)
    }
    return null
  }

  // ---- media: kept on the disk -----------------------------------------------------------------------------------------------
  const loading = new Map()

  /** The file on the disk (loaded first when it is not there yet); null when it cannot be had. One load per file at a time. */
  async function ensureFile(name) {
    const file = path.join(cacheDir, name)
    try {
      if ((await fs.promises.stat(file)).size > 0) return file
    } catch {
      // (not there yet)
    }
    if (loading.has(name)) return loading.get(name)
    const job = (async () => {
      const tmp = `${file}.${process.pid}.part`
      try {
        if ((await freeBytes()) < MIN_FREE_FOR_FILE) throw new Error('disk is full')
        const response = await request(logic.mediaUrl(name), { signal: AbortSignal.timeout(FILE_TIMEOUT_MS) })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        if (Number(response.headers?.get?.('content-length') ?? 0) > MAX_FILE) throw new Error('file too large')
        const buffer = Buffer.from(await response.arrayBuffer())
        if (buffer.length === 0 || buffer.length > MAX_FILE) throw new Error('empty or too large')
        await fs.promises.mkdir(cacheDir, { recursive: true })
        await fs.promises.writeFile(tmp, buffer)
        await fs.promises.rename(tmp, file)
        return file
      } catch (error) {
        warn(`file ${name}: ${error}`)
        await fs.promises.unlink(tmp).catch(() => {})
        return null
      } finally {
        loading.delete(name)
      }
    })()
    loading.set(name, job)
    return job
  }

  const filesOf = (scene) => [scene.audioScene, scene.audioHost, ...scene.visuals.map((v) => v.file), ...scene.decisions.map((d) => d.audio)].filter(Boolean)

  // ---- saved positions ----------------------------------------------------------------------------------------------------
  let savesTurn = Promise.resolve()
  const withSaves = (change) => {
    const run = savesTurn.then(async () => {
      const saves = (await readJson(savesFile)) ?? {}
      const result = change(saves)
      if (result?.write) await writeJson(savesFile, saves)
      return result?.value
    })
    savesTurn = run.catch(() => {})
    return run
  }

  // ---- a whole play for offline use -------------------------------------------------------------------------------------------
  const offline = new Map() // slug -> { state, done, total, failed }

  async function freeBytes() {
    try {
      const stat = await fs.promises.statfs(dataDir)
      return stat.bavail * stat.bsize
    } catch {
      return Infinity
    }
  }

  async function loadWholePlay(play) {
    const job = offline.get(play.slug)
    const seen = new Set()
    const queue = [play.startScene, ...play.endScenes]
    const files = new Set([play.cover, play.coverEnd, play.titleImage].filter(Boolean))
    try {
      while (queue.length > 0) {
        const id = queue.shift()
        if (seen.has(id)) continue
        seen.add(id)
        const scene = await getScene(id)
        if (!scene) {
          job.failed += 1
          continue
        }
        for (const file of filesOf(scene)) files.add(file)
        for (const d of scene.decisions) queue.push(d.id)
        for (const j of scene.autoJumps) queue.push(j.target)
      }
      job.total = files.size
      for (const name of files) {
        if ((await freeBytes()) < MIN_FREE_FOR_OFFLINE / 3) throw new Error('disk is full')
        if (!(await ensureFile(name))) job.failed += 1
        job.done += 1
      }
      job.state = job.failed === 0 ? 'done' : 'partial'
    } catch (error) {
      warn(`offline ${play.slug}: ${error}`)
      job.state = 'failed'
    }
  }

  // ---- music pauses when a play starts ---------------------------------------------------------------------------------------
  async function pauseMusic() {
    if ((await settings()).pauseMusic === false) return
    try {
      const local = await (await request(`${playerUrl}/local`, { signal: AbortSignal.timeout(2500) })).json()
      if (local?.playing === true) await request(`${playerUrl}/pause?src=interaktive-hoerspiele`, { signal: AbortSignal.timeout(2500) })
    } catch {
      // (the player is not there or does not answer: nothing to pause)
    }
  }

  // ---- the volume of the box -------------------------------------------------------------------------------------------------
  // The player page has the volume keys of the box (like the page of the phone): they change the volume the player has, the same one
  // the rotary encoder and the web app use, so that a story is as loud as any album at the same volume.
  const VOLUME_STEP = 5
  const boxVolume = async () => {
    try {
      const local = await (await request(`${playerUrl}/local`, { signal: AbortSignal.timeout(2500) })).json()
      const volume = Number(local?.volume)
      return Number.isFinite(volume) ? volume : null
    } catch {
      return null
    }
  }

  // ---- what the display asks for ---------------------------------------------------------------------------------------------
  const refuse = (res, status, error) => res.status(status).json({ ok: false, error })
  const own = (req, res) => {
    if (fromBox(req)) return true
    refuse(res, 403, 'box_only')
    return false
  }
  const playOf = async (slug) => (await getPlays()).find((p) => p.slug === slug) ?? null

  // ---- the plays as albums of the library ------------------------------------------------------------------------------------
  // Each play is a folder media/audiobook/<title> that holds only its cover picture (and a marker file): the library lists it like any
  // album, and the display's tap on it opens the play (display.js). Only folders with the marker are ever changed or removed.
  const CATEGORY = 'audiobook'
  const MARKER = '.interaktive-hoerspiele'
  const albumsFile = path.join(dataDir, 'albums.json')
  let albums = {} // libraryPath -> slug
  let thumbs = {} // slug -> the small picture of the album folder, as the library serves it (a path below the server's /api)

  async function syncAlbums() {
    const media = host.paths?.media
    if (!media) return
    // (placement "tab": no albums in the library - the ones this extension made are taken away below. Also none while the box's own
    // display told that its core cannot open an album with the page of a play: a tap would start the normal player there)
    const wanted = (await settings()).placement !== 'tab' && libraryOk !== false
    const plays = wanted ? await getPlays() : []
    if (wanted && plays.length === 0) return
    const root = path.join(media, CATEGORY)
    const next = {}
    const nextThumbs = {}
    let changed = false
    for (const play of plays) {
      const name = logic.folderName(play.title)
      if (!name) continue
      const dir = path.join(root, name)
      const owned = await fs.promises.stat(path.join(dir, MARKER)).then(() => true, () => false)
      const exists = await fs.promises.stat(dir).then(() => true, () => false)
      if (exists && !owned) continue // (a folder of the user's own: left alone)
      const picture = play.cover ? await ensureFile(play.cover) : null
      const target = picture ? path.join(dir, `cover${path.extname(picture).toLowerCase()}`) : null
      if (!owned) {
        await fs.promises.mkdir(dir, { recursive: true })
        await fs.promises.writeFile(path.join(dir, MARKER), play.slug)
        changed = true
      }
      if (target && !(await fs.promises.stat(target).then((s) => s.size > 0, () => false))) {
        await fs.promises.copyFile(picture, target)
        changed = true
      }
      next[`${CATEGORY}/${name}`] = play.slug
      if (target) nextThumbs[play.slug] = `/library/file?path=${encodeURIComponent(`${CATEGORY}/${name}/${path.basename(target)}`)}&w=400`
    }
    // (a play that is gone from the list: its folder goes, but only when it is ours)
    for (const entry of await fs.promises.readdir(root, { withFileTypes: true }).catch(() => [])) {
      if (!entry.isDirectory() || next[`${CATEGORY}/${entry.name}`]) continue
      const dir = path.join(root, entry.name)
      if (await fs.promises.stat(path.join(dir, MARKER)).then(() => true, () => false)) {
        await fs.promises.rm(dir, { recursive: true, force: true })
        changed = true
      }
    }
    albums = next
    thumbs = nextThumbs
    await writeJson(albumsFile, { albums: next, thumbs: nextThumbs })
    if (changed) host.libraryChanged?.()
  }

  const syncSafely = () => syncAlbums().catch((error) => warn(`albums: ${error}`))
  readJson(albumsFile).then((kept) => {
    if (kept?.albums && Object.keys(albums).length === 0) {
      albums = kept.albums
      thumbs = kept.thumbs ?? {}
    }
  })
  // (a few seconds after the start, then every few hours; the box may have no network yet at the start)
  setTimeout(syncSafely, 15 * 1000).unref?.()
  setInterval(syncSafely, PLAYS_FRESH_MS).unref?.()

  // (a change of the setting is taken up within seconds: the albums come or go without a restart)
  // (does the display's core open the albums of the plays itself? Told by the box's own display with /state?library=1 or =0;
  // unknown until it did: the albums are left as they are)
  let libraryOk
  const placementNow = async () => {
    const chosen = (await settings()).placement
    return chosen === 'library' && libraryOk === false ? 'tab' : chosen
  }
  let lastPlacement
  setInterval(async () => {
    const now = await placementNow()
    if (lastPlacement !== undefined && now !== lastPlacement) await syncSafely()
    lastPlacement = now
  }, 10 * 1000).unref?.()

  // (the box itself may ask for the albums to be made now, e.g. after a change of the list)
  host.route('get', '/sync', async (req, res) => {
    if (!fromBox(req)) return res.status(403).json({ ok: false, error: 'box_only' })
    await syncSafely()
    res.json({ ok: true, albums })
  })

  host.route('get', '/state', async (req, res) => {
    if (fromBox(req) && (req.query?.library === '1' || req.query?.library === '0')) {
      const before = libraryOk
      libraryOk = req.query.library === '1'
      if (before !== libraryOk) syncSafely()
    }
    // (the language of the box's display: the page itself always says "en", so the texts follow the box's setting)
    const config = host.config?.() ?? {}
    res.json({ available: fromBox(req), origin: logic.ORIGIN, albums, placement: (await placementNow()) ?? null, lang: config.displayLanguage ?? config.mupibox?.ttsLanguage ?? null })
  })

  host.route('get', '/plays', async (req, res) => {
    if (!own(req, res)) return
    const plays = await getPlays()
    const saves = (await readJson(savesFile)) ?? {}
    res.set('Cache-Control', 'no-store').json({ ok: plays.length > 0, plays: plays.map((p) => (thumbs[p.slug] ? { ...p, thumb: thumbs[p.slug] } : p)), saves })
  })

  host.route('get', '/scene', async (req, res) => {
    if (!own(req, res)) return
    const id = logic.idOf(req.query?.id)
    if (id === null) return refuse(res, 400, 'bad_id')
    const scene = await getScene(id)
    if (!scene) return refuse(res, 502, 'unavailable')
    res.set('Cache-Control', 'no-store').json({ ok: true, scene })
  })

  // A small copy of a picture (300 px high, a JPEG) for the list: the covers of the ARD are up to 4000 px wide, too heavy to decode in
  // a row on the small computer. Made once with ffmpeg and kept beside the original; when ffmpeg is not there the original is served.
  const thumbJobs = new Map()
  async function thumbFile(name) {
    const out = path.join(cacheDir, `thumb_${name.replace(/\.[^.]+$/, '')}.jpg`)
    if (await fs.promises.stat(out).then((s) => s.size > 0, () => false)) return out
    if (thumbJobs.has(name)) return thumbJobs.get(name)
    const job = (async () => {
      const source = await ensureFile(name)
      if (!source) return null
      const tmp = `${out}.${process.pid}.part.jpg`
      try {
        await new Promise((resolve, reject) =>
          (deps.execFile ?? cp.execFile)('ffmpeg', ['-v', 'error', '-y', '-i', source, '-vf', 'scale=-2:300', '-frames:v', '1', '-q:v', '4', tmp], { timeout: 20000 }, (error) => (error ? reject(error) : resolve())),
        )
        await fs.promises.rename(tmp, out)
        return out
      } catch (error) {
        warn(`thumbnail ${name}: ${error}`)
        await fs.promises.unlink(tmp).catch(() => {})
        return null
      } finally {
        thumbJobs.delete(name)
      }
    })()
    thumbJobs.set(name, job)
    return job
  }

  host.route('get', '/media', async (req, res) => {
    const name = logic.mediaName(req.query?.f)
    if (!name) return res.status(400).end()
    const small = req.query?.small === '1' && /\.(png|jpe?g|webp)$/i.test(name)
    const file = (small ? await thumbFile(name) : null) ?? (await ensureFile(name))
    if (!file) return res.status(502).end()
    res.set('Cache-Control', 'public, max-age=86400')
    res.sendFile(file, { dotfiles: 'allow', headers: { 'Content-Type': logic.MEDIA_TYPES[file.split('.').pop().toLowerCase()] } })
  })

  // (the next scenes' files are loaded while the one before is playing; the answer does not wait for them)
  host.route('get', '/prefetch', async (req, res) => {
    if (!own(req, res)) return
    const ids = logic.idList(req.query?.ids)
    res.json({ ok: true, count: ids.length })
    for (const id of ids) {
      const scene = await getScene(id)
      if (scene) for (const name of filesOf(scene)) await ensureFile(name)
    }
  })

  host.route('get', '/start', async (req, res) => {
    if (!own(req, res)) return
    await pauseMusic()
    res.json({ ok: true })
  })

  // /volume tells the volume of the box (percent); with dir=up or dir=down it changes it by one step of the player first.
  host.route('get', '/volume', async (req, res) => {
    if (!own(req, res)) return
    const dir = String(req.query?.dir ?? '')
    const before = await boxVolume()
    let volume = before
    if (dir === 'up' || dir === 'down') {
      try {
        await request(`${playerUrl}/${dir === 'up' ? '+' : '-'}${VOLUME_STEP}?src=interaktive-hoerspiele`, { signal: AbortSignal.timeout(4000) })
      } catch {
        // (the player does not answer: the volume stays as it is)
      }
      // The player carries its steps out one after another: wait until the new value shows (at its limits it never does).
      for (let i = 0; i < 8 && volume === before; i += 1) {
        await sleep(150)
        volume = await boxVolume()
      }
    }
    res.set('Cache-Control', 'no-store').json({ ok: true, volume })
  })

  host.route('get', '/progress', async (req, res) => {
    if (!own(req, res)) return
    const saves = (await readJson(savesFile)) ?? {}
    res.set('Cache-Control', 'no-store').json({ ok: true, saved: saves[String(req.query?.play)] ?? null })
  })

  host.route('get', '/save', async (req, res) => {
    if (!own(req, res)) return
    const play = await playOf(String(req.query?.play))
    const clean = play ? logic.cleanSave(req.query, play.slug) : null
    if (!clean) return refuse(res, 400, 'bad_position')
    await withSaves((saves) => {
      saves[play.slug] = { ...clean, savedAt: clock() }
      return { write: true }
    })
    res.json({ ok: true })
  })

  host.route('get', '/forget', async (req, res) => {
    if (!own(req, res)) return
    const slug = String(req.query?.play)
    await withSaves((saves) => {
      if (!Object.hasOwn(saves, slug)) return { write: false }
      delete saves[slug]
      return { write: true }
    })
    res.json({ ok: true })
  })

  host.route('get', '/offline', async (req, res) => {
    if (!own(req, res)) return
    const play = await playOf(String(req.query?.play))
    if (!play) return refuse(res, 404, 'unknown_play')
    if (offline.get(play.slug)?.state === 'loading') return res.json({ ok: true, state: 'loading' })
    // (marked first: a second tap while the free space is asked does not start a second load)
    const before = offline.get(play.slug)
    offline.set(play.slug, { state: 'loading', done: 0, total: 0, failed: 0 })
    if ((await freeBytes()) < MIN_FREE_FOR_OFFLINE) {
      if (before) offline.set(play.slug, before)
      else offline.delete(play.slug)
      return refuse(res, 507, 'disk_space')
    }
    loadWholePlay(play)
    res.json({ ok: true, state: 'loading' })
  })

  host.route('get', '/offline/state', (req, res) => {
    if (!own(req, res)) return
    const job = offline.get(String(req.query?.play))
    res.set('Cache-Control', 'no-store').json({ ok: true, ...(job ?? { state: 'idle', done: 0, total: 0, failed: 0 }) })
  })
}
