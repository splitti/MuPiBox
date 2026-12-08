// Buttons & GPIO Input - the API part (runs in the server of the box): physical buttons on GPIO pins control the box.
//
//   settings (which pin does what, chosen in the app)  ->  inputs.js
//   the levels of the pins (gpiomon)                   ->  reader.js
//   what a press means (short, long, both buttons)     ->  logic.js
//   what an action does (the player, the output)       ->  actions.js
//   the albums the library gave a name                 ->  albums.js (the action "Album abspielen")
//
// The pins are the user's choice (settings of the type "gpio": the box offers only pins nothing else holds). When the settings
// are saved, the pins are let go and taken anew.
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const albums = require('./albums.js')
const { readInputs } = require('./inputs.js')
const { createDebouncer, createButton, createTwin } = require('./logic.js')
const { createReader } = require('./reader.js')
const { createActions } = require('./actions.js')

/**
 * Everything between the pins and the actions for one set of settings. `makeReader` and `actions` are handed in (the tests have
 * their own); feed(pin, pressed) is what the reader calls for every edge.
 */
function createRuntime({ inputs, actions, makeReader, timers, log = console, onEvent = () => undefined }) {
  const debouncers = new Map()
  const machines = []
  const fire = (input, kind, action, arg) => {
    onEvent({ at: Date.now(), input, kind, action })
    if (action !== 'none') actions.do(action, arg)
  }
  // (what an action is given: the album's name for "Album abspielen", else the volume step)
  const argOf = (action, steps, albums, kind) => (action === 'album' ? albums[kind] : steps[kind])
  // (an album or switching off is done once while the button is held, even with "Beim Halten wiederholen": the album started anew four
  // times a second, each start looking for it on the NAS first, held up the other buttons)
  const ONCE = new Set(['album', 'shutdown'])
  for (const b of inputs.buttons) {
    const machine = createButton({
      holdMs: b.holdMs,
      repeat: b.repeat && !ONCE.has(b.long !== 'none' ? b.long : b.short),
      hasLong: b.long !== 'none',
      timers,
      fire: (kind) => {
        const which = kind === 'long' ? 'long' : 'short'
        const action = b[which]
        fire(b.name, kind, action, argOf(action, b.steps, b.albums, which))
      },
    })
    machines.push(machine)
    debouncers.set(b.pin, createDebouncer({ timers, onChange: (pressed) => (pressed ? machine.press() : machine.release()) }))
  }
  for (const t of inputs.twins) {
    const machine = createTwin({ holdMs: t.holdMs, repeat: t.repeat && !ONCE.has(t.actions.long_a) && !ONCE.has(t.actions.long_b), timers, fire: (kind) => fire(t.name, kind, t.actions[kind], argOf(t.actions[kind], t.steps, t.albums, kind)) })
    machines.push(machine)
    for (const which of ['a', 'b']) {
      debouncers.set(t[which], createDebouncer({ timers, onChange: (pressed) => (pressed ? machine.press(which) : machine.release(which)) }))
    }
  }
  // (a pin that is active high - a touch module drives it high while it is touched - is pressed on the rising edge, not the falling one;
  // the pins of the others have the pull-up, those of touch modules only have it when a button of the other kind is there)
  const high = new Set(inputs.high ?? [])
  const feed = (pin, pressed) => debouncers.get(pin)?.feed(high.has(pin) ? !pressed : pressed)
  const bias = inputs.pins.length > 0 && inputs.pins.every((pin) => high.has(pin)) ? 'pull-down' : 'pull-up'
  const reader = makeReader({ pins: [...inputs.pins], bias, onEdge: feed, log })
  return {
    feed,
    start: () => reader.start(),
    async stop() {
      for (const d of debouncers.values()) d.stop()
      for (const m of machines) m.stop()
      await reader.stop()
    },
    kill: () => reader.kill(),
    state: () => reader.state(),
  }
}

// (a start the display has not taken within this time is not wanted any more: the display was away)
const PENDING_MS = 20000

exports.activate = (host) => {
  const log = host.log ?? console
  let runtime = null
  // ---- the albums of the library that have a name ----
  const albumsFile = path.join(host.dataDir ?? __dirname, 'albums.json')
  const readJson = () => {
    try {
      return JSON.parse(fs.readFileSync(albumsFile, 'utf8'))
    } catch {
      return null
    }
  }
  let store = albums.readData(readJson())
  const saveStore = () => {
    try {
      fs.mkdirSync(path.dirname(albumsFile), { recursive: true })
      const temp = `${albumsFile}.${process.pid}.tmp`
      fs.writeFileSync(temp, JSON.stringify(store), { mode: 0o600 })
      fs.renameSync(temp, albumsFile)
      return true
    } catch (error) {
      log.warn(`[buttons] albums not saved: ${error?.message ?? error}`)
      return false
    }
  }
  // A start the display has to make: { seq, media, at }. The display asks for it every second (GET /pending, once) and starts the medium
  // as a tap on a tile does; a box without the DSI display has no page that asks - the server starts it.
  let pending = null
  // (counted on from the moment of the start: a display that still holds the number of the last start, after the API part alone was
  // started again, does not take the next one for it)
  let seq = Date.now()
  const headless = () => host.config?.()?.mupibox?.headless === true
  const takePending = () => {
    const command = pending && Date.now() - pending.at < PENDING_MS ? pending : null
    pending = null
    return command
  }
  const deliver = async () => {
    const command = takePending()
    if (!command) return
    const target = albums.playerPathOf(command.media)
    if (!target) return log.warn('[buttons] the album cannot be started')
    try {
      const response = await fetch(`${host.playerUrl}/current/${target}${target.includes('?') ? '&' : '?'}src=buttons`, { signal: AbortSignal.timeout(4000) })
      if (!response.ok) log.warn(`[buttons] the player did not take the start: HTTP ${response.status}`)
    } catch (error) {
      log.warn(`[buttons] the player did not take the start: ${error?.message ?? error}`)
    }
  }
  // Is the album still there? true / false, or null when it cannot be told (the NAS is away, a service that is asked online): then
  // it is tried. Only what the box itself can see is looked at: a folder of the SD card, a folder of the NAS, an entry of the library.
  const apiJson = async (route) => {
    try {
      const response = await fetch(`${host.apiUrl}${route}`, { signal: AbortSignal.timeout(6000) })
      return response.ok ? await response.json() : null
    } catch {
      return null
    }
  }
  const stillThere = async (media) => {
    if (media.type === 'library' && media.libraryPath) {
      const base = host.paths?.media
      return typeof base === 'string' && base !== '' ? fs.existsSync(path.join(base, media.libraryPath)) : null
    }
    if (media.type === 'nas' && media.nasPath) {
      const parent = media.nasPath.replace(/\/+$/, '').replace(/\/[^/]*$/, '')
      if (parent === '') return null
      const list = await apiJson(`/api/nas/children?path=${encodeURIComponent(parent)}`)
      return Array.isArray(list) ? list.some((entry) => entry?.nasPath === media.nasPath) : null
    }
    if (media.type === 'rss' || media.type === 'radio') {
      const list = await apiJson('/api/data')
      return Array.isArray(list) ? list.some((entry) => entry?.type === media.type && entry?.id === media.id) : null
    }
    return null
  }
  const startAlbum = async (name) => {
    const entry = albums.find(store, name)
    if (!entry) return log.warn(`[buttons] album "${name}" has no medium (any more)`)
    // (a press finds out that the album is gone: nothing is started, and the name says so in the list of the settings)
    const there = await stillThere(entry.media)
    if (albums.setGone(store, name, there === false)) saveStore()
    if (there === false) return log.warn(`[buttons] album "${entry.name}" (${entry.title}) is not in the library any more - nothing started`)
    pending = { seq: ++seq, media: entry.media, at: Date.now() }
    if (headless()) await deliver()
  }
  let problems = []
  const events = []
  // (one change after the other: the pins of the settings before are free before the new ones are taken)
  let chain = Promise.resolve()
  const apply = (settings) => {
    chain = chain
      .then(async () => {
        if (runtime) await runtime.stop()
        runtime = null
        const inputs = readInputs(settings)
        problems = inputs.problems
        for (const p of problems) log.warn(`[buttons] ${p}`)
        if (inputs.pins.length === 0) return
        runtime = createRuntime({
          inputs,
          actions: createActions({ playerUrl: host.playerUrl, apiUrl: host.apiUrl, log, startAlbum }),
          makeReader: createReader,
          log,
          onEvent: (event) => {
            events.push(event)
            if (events.length > 20) events.shift()
          },
        })
        await runtime.start()
        log.info(`[buttons] watching GPIO ${inputs.pins.join(', ')} (${inputs.buttons.length} button(s), ${inputs.twins.length} twin(s))`)
      })
      .catch((error) => log.warn(`[buttons] not started: ${error?.message ?? error}`))
    return chain
  }
  // (the server ends: gpiomon must not stay behind and hold the pins)
  process.once('exit', () => runtime?.kill())
  if (typeof host.onSettings === 'function') host.onSettings(apply)
  Promise.resolve(host.settings()).then(apply)

  // What it watches and what was pressed last (with the login of the parents): to see whether a button arrives
  host.route(
    'get',
    '/state',
    (_req, res) => {
      res.json({ ...(runtime ? runtime.state() : { running: false, error: null, pins: [] }), problems, events })
    },
    { session: true },
  )

  // The names the library gave albums, as the choices of "Album abspielen" in the settings
  host.route('get', '/names', (_req, res) => res.json({ items: albums.choices(store) }), { session: true })

  // The library: "Button zuordnen" gives an album a name; the names an album has; taking a name away
  host.route(
    'post',
    '/assign',
    (req, res) => {
      const result = albums.assign(store, { name: req.body?.name, media: req.body?.media, cover: req.body?.cover, replace: req.body?.replace === true })
      if (!result.ok) {
        const message = {
          bad_name: 'Gib dem Button einen Namen.',
          not_startable: 'Dieses Medium lässt sich keinem Button zuordnen.',
          full: 'Es gibt schon zu viele Buttons – nimm einen weg.',
          exists: 'Dieser Name gehört schon zu einem anderen Album.',
        }[result.error]
        return res.status(result.error === 'exists' ? 409 : 400).json({ ok: false, error: result.error, previous: result.previous ?? '', message })
      }
      if (!saveStore()) return res.status(500).json({ ok: false, error: 'not_saved', message: 'Das konnte nicht gespeichert werden.' })
      res.json({ ok: true, previous: result.previous })
    },
    { session: true },
  )
  host.route(
    'post',
    '/assignedfor',
    (req, res) => {
      const media = albums.sanitizeMedia(req.body?.media)
      if (!media) return res.json({ items: [] })
      res.json({ items: albums.forMedium(store, media).map((item) => ({ name: item.name })) })
    },
    { session: true },
  )
  host.route(
    'post',
    '/unassign',
    (req, res) => {
      if (!albums.remove(store, req.body?.name)) return res.status(404).json({ ok: false, error: 'no_name', message: 'Diesen Button gibt es nicht mehr.' })
      if (!saveStore()) return res.status(500).json({ ok: false, error: 'not_saved', message: 'Das konnte nicht gespeichert werden.' })
      res.json({ ok: true })
    },
    { session: true },
  )

  // The library took albums away (deleted on the SD card, removed from the library): their names go too.
  // { media: [...] } or { libraryPath } or { nasPath } - the folder and everything below it
  host.route(
    'post',
    '/forget',
    (req, res) => {
      const removed = albums.forget(store, { media: req.body?.media, libraryPath: req.body?.libraryPath, nasPath: req.body?.nasPath })
      if (removed.length > 0) {
        saveStore()
        log.info(`[buttons] names taken away with their albums: ${removed.join(', ')}`)
      }
      res.json({ ok: true, removed: removed.length })
    },
    { session: true },
  )

  // What the display asks for every second: the album to start (once)
  host.route('get', '/pending', (_req, res) => {
    const command = takePending()
    res.json(command ? { seq: command.seq, media: command.media } : {})
  })

  // (handed in directly: for the tests)
  return { startAlbum }
}

exports._test = { createRuntime }
