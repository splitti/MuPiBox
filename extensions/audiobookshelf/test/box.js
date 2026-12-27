// A box around the API part for the tests (its routes served over HTTP as the core does), signed in at the fake server, and
// the player part on top of a pretended mpv.
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')

const { activate } = require('../api.js')
const { _forTests: player } = require('../player.js')
const { createFakeAbs } = require('./fake-abs.js')

const PREFIX = '/api/ext/audiobookshelf'

// ---- a box around the API part: its routes served over HTTP as the core does (express-like), /api/network and the library ----

async function createBox(t, { settings = {}, abs, media = null, localLibrary = [] } = {}) {
  const lines = []
  const routes = []
  const listeners = []
  let current = { ...settings }
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    res.status = (code) => {
      res.statusCode = code
      return res
    }
    res.json = (data) => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(data))
    }
    res.type = (type) => {
      res.setHeader('Content-Type', type)
      return res
    }
    res.set = (name, value) => {
      res.setHeader(name, value)
      return res
    }
    res.send = (data) => res.end(data)
    if (url.pathname === '/api/network') return res.json(abs.state.network)
    if (url.pathname === '/api/library/children') {
      const parent = url.searchParams.get('path')
      return res.json(localLibrary.filter((m) => m.libraryPath.split('/').slice(0, -1).join('/') === parent))
    }
    const sub = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length) : null
    const method = req.method.toLowerCase()
    for (const r of routes) {
      if (r.method !== method || sub === null) continue
      const names = []
      const re = new RegExp(
        `^${r.sub.replace(/:([a-z]+)/g, (_m, n) => {
          names.push(n)
          return '([^/]+)'
        })}$`,
      )
      const m = re.exec(sub)
      if (!m) continue
      let body = ''
      req.on('data', (c) => {
        body += c
      })
      req.on('end', () => {
        req.query = Object.fromEntries(url.searchParams)
        req.params = Object.fromEntries(names.map((n, i) => [n, m[i + 1]]))
        try {
          req.body = body ? JSON.parse(body) : {}
        } catch {
          req.body = {}
        }
        Promise.resolve(r.handler(req, res)).catch((error) => {
          res.statusCode = 500
          res.end(String(error))
        })
      })
      return
    }
    res.statusCode = 404
    res.end()
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  const host = {
    id: 'audiobookshelf',
    version: '0.3.0',
    dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'abs-listen-')),
    apiUrl: base,
    paths: { media: media ?? fs.mkdtempSync(path.join(os.tmpdir(), 'abs-media-')) },
    log: {
      info: (l) => lines.push(['info', l]),
      warn: (l) => lines.push(['warn', l]),
      error: (l) => lines.push(['error', l]),
    },
    settings: () => Promise.resolve(current),
    onSettings: (fn) => listeners.push(fn),
    route: (method, sub, handler, options) => routes.push({ method, sub, handler, session: options?.session === true }),
    libraryChanged: () => {
      host.changes = (host.changes ?? 0) + 1
    },
  }
  const ask = async (sub, options = {}) => {
    const res = await fetch(`${base}${PREFIX}${sub}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers ?? {}) },
    })
    return res.ok ? res.json() : null
  }
  t.after(() => new Promise((resolve) => server.close(resolve)))
  return {
    host,
    routes,
    lines,
    base,
    ask,
    change: async (patch) => {
      current = { ...current, ...patch }
      for (const fn of listeners) await fn(current)
    },
  }
}

/** A box signed in at the fake server, the libraries on the tabs. */
async function signedIn(t, options = {}) {
  // (media, localLibrary and ext are the box's: the fake server has its own audio - options.absMedia)
  const { media: _m, localLibrary: _l, ext: _e, absMedia, ...forAbs } = options
  const abs = createFakeAbs({ ...forAbs, ...(absMedia ? { media: absMedia } : {}) })
  const url = await abs.start()
  const box = await createBox(t, {
    abs,
    settings: { server: url, authMethod: 'local', homeWifi: '', tagFilter: '' },
    media: options.media,
    localLibrary: options.localLibrary,
  })
  const ext = activate(box.host, { checkEveryMs: 3600000, retryMs: [40, 40, 40], ...(options.ext ?? {}) })
  await ext.ready
  t.after(async () => {
    ext.stop()
    abs.state.down = false
    await abs.stop()
  })
  const loginRoute = box.routes.find((r) => r.method === 'post' && r.sub === '/loginlocal')
  await new Promise((resolve) =>
    loginRoute.handler(
      { body: { values: { username: 'mupibox', password: 'right-password' } }, query: {}, headers: {} },
      { json: resolve, status: () => ({ json: resolve }) },
    ),
  )
  await ext.check()
  return { abs, url, box, ext }
}

/** mpv and the player of the box, played: the logic of player.js on top of them. */
function playerFor(box) {
  const clock = { t: 1_000_000 }
  const mpv = { entries: [], index: -1, stopped: 0 }
  let tick = null
  const logic = player.createPlayback({
    ask: box.ask,
    stop: () => {
      mpv.stopped++
      logic.onStop()
    },
    meta: () => ({ path: player.FOLDER }),
    index: () => mpv.index,
    now: () => clock.t,
    every: (_ms, fn) => {
      tick = fn
      return 1
    },
    playEntries(entries, index, at) {
      mpv.entries = entries
      mpv.index = index
      mpv.at = at
    },
  })
  /** mpv plays `seconds` (one second a tick) from second `from` of its track. */
  const play = async (seconds, from) => {
    for (let i = 0; i < seconds; i++) {
      clock.t += 1000
      logic.progress(from + i + 1, mpv.index)
      tick()
    }
    await settle()
  }
  const pause = async () => {
    clock.t += 3000
    tick()
    await settle()
  }
  return { logic, mpv, clock, play, pause, tick: () => tick() }
}

// (what the player part sent is on its way: the API part answers one after the other)
const settle = () => new Promise((resolve) => setTimeout(resolve, 120))

module.exports = { createBox, signedIn, playerFor, settle, PREFIX }
