// Hörspiel-Abenteuer, API part: opens the interactive audio plays of the ARD (abenteuer.ard.de) in a second Chromium window on the box's
// display, below the header of the display's page, and closes it again. The box's own Chromium (the kiosk) keeps running behind it.
//
// The display's page (display.js) asks for it over the box's own address: /open once, /alive every few seconds while its page is open,
// /close when the page is left. A window that hears nothing for ALIVE_LIMIT_MS is closed (the page was reloaded or the box's display
// went away), and one that is left over from a start of the server is closed at the start.
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { execFile, spawn } = require('node:child_process')
const logic = require('./logic.js')

const BINARIES = ['chromium-browser', 'chromium']
const SCREEN_OF_BOX = ':0'
const WATCH_MS = 5 * 1000
const PLACE_TRIES = 40
const PLACE_EVERY_MS = 300
const STOP_GRACE_MS = 3 * 1000

exports.activate = (host) => {
  const log = host.log ?? console
  const deps = host.deps ?? {}
  const dataDir = host.dataDir ?? __dirname
  const exec = deps.execFile ?? execFile
  const start = deps.spawn ?? spawn
  const request = deps.fetch ?? fetch
  const clock = deps.now ?? Date.now
  const kill = deps.kill ?? ((pid, signal) => process.kill(pid, signal))
  const readFile = deps.readFile ?? ((file) => fs.readFileSync(file, 'utf8'))
  const exists = deps.exists ?? ((file) => fs.existsSync(file))
  const later = deps.setTimeout ?? setTimeout
  const sleep = deps.sleep ?? ((ms) => new Promise((resolve) => (deps.setTimeout ?? setTimeout)(resolve, ms)))
  const every = deps.setInterval ?? setInterval
  const stopEvery = deps.clearInterval ?? clearInterval
  const onceExit = deps.onceExit ?? ((fn) => process.once('exit', fn))
  const playerUrl = host.playerUrl ?? 'http://127.0.0.1:5005'
  const profile = path.join(dataDir, 'profile')
  const cache = '/tmp/mpx-ard-abenteuer-cache'
  const pidFile = path.join(dataDir, 'window.pid')
  const env = { ...process.env, DISPLAY: SCREEN_OF_BOX, ...(deps.env ?? {}) }

  const current = { pid: 0, lastAlive: 0, watch: null, raised: 0, opening: false }

  /** A program of the box, its output as text; `ok` false when it did not run or ended with an error. */
  const run = (file, args, timeout = 4000) =>
    new Promise((resolve) => {
      try {
        exec(file, args, { env, timeout }, (error, stdout) => resolve({ ok: !error, out: String(stdout ?? '') }))
      } catch {
        resolve({ ok: false, out: '' })
      }
    })

  const findBinary = () => {
    if (deps.binary !== undefined) return deps.binary
    for (const dir of String(process.env.PATH ?? '').split(path.delimiter)) {
      for (const name of BINARIES) if (dir && exists(path.join(dir, name))) return path.join(dir, name)
    }
    return null
  }

  /** The screen of the box, or null when there is no X server (a box without a display). */
  const screen = async () => {
    const answer = await run('xdotool', ['getdisplaygeometry'])
    return answer.ok ? logic.parseScreen(answer.out) : null
  }

  const get = async (url, timeout = 2500) => {
    try {
      const response = await request(url, { signal: AbortSignal.timeout(timeout) })
      let body = null
      try {
        body = await response.json()
      } catch {
        // an answer without JSON
      }
      return { ok: response.ok, body }
    } catch {
      return { ok: false, body: null }
    }
  }

  const alive = (pid) => {
    try {
      kill(pid, 0)
      return true
    } catch {
      return false
    }
  }

  const forget = () => {
    if (current.watch) stopEvery(current.watch)
    current.watch = null
    current.pid = 0
    try {
      fs.rmSync(pidFile, { force: true })
    } catch {
      // not there
    }
  }

  /** Ends the window with its helper processes (it was started as a group of its own). */
  const close = () => {
    const pid = current.pid
    if (!pid) return false
    forget()
    restoreVolume().catch(() => {})
    try {
      kill(-pid, 'SIGTERM')
    } catch {
      return true
    }
    later(() => {
      try {
        kill(-pid, 'SIGKILL')
      } catch {
        // gone
      }
    }, STOP_GRACE_MS)
    return true
  }

  // A window left over from a start of the server (its pid file names it; the command line must still be ours).
  const closeLeftover = () => {
    let pid = 0
    try {
      pid = Number.parseInt(readFile(pidFile), 10)
    } catch {
      return
    }
    if (!(pid > 1)) return
    let cmdline = ''
    try {
      cmdline = readFile(`/proc/${pid}/cmdline`).replace(/\0/g, ' ')
    } catch {
      // not running
    }
    if (logic.ownsProcess(cmdline, profile)) {
      try {
        kill(-pid, 'SIGTERM')
      } catch {
        // gone
      }
    }
    try {
      fs.rmSync(pidFile, { force: true })
    } catch {
      // not there
    }
  }

  /** The window of the process comes up a moment after the start; it goes to its place and in front of the kiosk. */
  const place = async (pid, geometry) => {
    for (let i = 0; i < PLACE_TRIES && current.pid === pid; i += 1) {
      const found = await run('xdotool', ['search', '--onlyvisible', '--pid', String(pid)])
      const ids = found.out.split('\n').filter((l) => /^\d+$/.test(l.trim())).map((l) => l.trim())
      if (ids.length > 0) {
        for (const id of ids) {
          await run('xdotool', ['windowmove', id, String(geometry.x), String(geometry.y)])
          await run('xdotool', ['windowsize', id, String(geometry.w), String(geometry.h)])
          await run('xdotool', ['windowraise', id])
        }
        return true
      }
      await new Promise((resolve) => later(resolve, PLACE_EVERY_MS))
    }
    return false
  }

  // host.settings() answers with a promise (and with the manifest defaults behind the stored values)
  const readSettings = async () => {
    try {
      return (typeof host.settings === 'function' ? await host.settings() : null) ?? {}
    } catch {
      return {}
    }
  }
  const pauseMusic = async () => {
    if ((await readSettings()).pauseMusic === false) return
    const local = await get(`${playerUrl}/local`)
    if (local.body?.playing === true) await get(`${playerUrl}/pause?src=ard`)
  }

  // The box starts at its start volume (often 10 %) and the page of the game has no volume keys of the box: the game would be too quiet to
  // hear. So the box volume is raised (in the player's own steps of 5, so its maximum volume holds) to the setting while the window is open,
  // and put back when it closes. What was really added is read back from the player.
  const boxVolume = async () => {
    const local = await get(`${playerUrl}/local`)
    const volume = Number(local.body?.volume)
    return Number.isFinite(volume) ? volume : null
  }
  const steps = async (direction, count) => {
    for (let i = 0; i < count; i += 1) await get(`${playerUrl}/${direction}${logic.VOLUME_STEP}?src=ard`, 4000)
  }
  const raiseVolume = async () => {
    const wanted = logic.volumeSetting((await readSettings()).volume)
    if (!wanted) return
    const before = await boxVolume()
    const count = logic.stepsToRaise(before, wanted)
    if (count === 0) return
    await steps('+', count)
    // The player works through its volume steps one after another: wait until the value stops moving before reading what was added.
    let after = await boxVolume()
    for (let i = 0; i < 12; i += 1) {
      await sleep(300)
      const next = await boxVolume()
      const settled = next === after && next !== before
      after = next
      if (settled) break
    }
    current.raised = after === null ? 0 : Math.max(0, after - before)
  }
  const restoreVolume = async () => {
    const count = logic.stepsToRestore(current.raised)
    current.raised = 0
    if (count > 0) await steps('-', count)
  }

  const watch = () => {
    if (current.watch) stopEvery(current.watch)
    current.watch = every(() => {
      if (!current.pid) return
      if (!alive(current.pid) || logic.aliveExpired(current.lastAlive, clock())) {
        log.info?.('[ard-abenteuer] window closed (no word from the display or it ended)')
        close()
      }
    }, WATCH_MS)
    current.watch.unref?.()
  }

  // ---- what the display asks for -----------------------------------------------------------------------------------------------
  const refuse = (res, status, error) => res.status(status).json({ ok: false, error })

  host.route('get', '/state', async (req, res) => {
    if (!logic.fromBox(req)) return refuse(res, 403, 'box_only')
    const available = Boolean(findBinary()) && Boolean(await screen())
    res.json({ available, open: current.pid > 0 && alive(current.pid) })
  })

  host.route('get', '/open', async (req, res) => {
    if (!logic.fromBox(req)) return refuse(res, 403, 'box_only')
    const binary = findBinary()
    if (!binary) return refuse(res, 409, 'no_chromium')
    const size = await screen()
    if (!size) return refuse(res, 409, 'no_screen')
    const geometry = logic.parseWindow(req.query, size)
    if (!geometry) return refuse(res, 400, 'bad_window')

    current.lastAlive = clock()
    if (current.pid > 0 && alive(current.pid)) {
      // (the page was opened again while the window is still there: only back to its place)
      place(current.pid, geometry)
      return res.json({ ok: true, again: true })
    }
    // (a second /open while the music is paused and the volume raised - a double tap, the page loaded again - would start a second
    // window nobody follows, and raise the volume twice)
    if (current.opening) return res.json({ ok: true, again: true })
    current.opening = true
    try {
      await pauseMusic()
      await raiseVolume().catch((error) => log.warn?.(`[ard-abenteuer] volume: ${error?.message ?? error}`))
      return openWindow(res, binary, geometry)
    } finally {
      current.opening = false
    }
  })

  const openWindow = (res, binary, geometry) => {
    try {
      fs.mkdirSync(path.join(profile, 'Default'), { recursive: true })
      fs.mkdirSync(cache, { recursive: true })
      // (a new profile starts with the preferences of this extension; one that exists keeps what Chromium wrote)
      const preferences = path.join(profile, 'Default', 'Preferences')
      if (!fs.existsSync(preferences)) fs.writeFileSync(preferences, JSON.stringify(logic.profilePreferences()))
      const child = start(binary, logic.chromiumArgs({ profile, cache, scale: geometry.scale, lang: host.config?.()?.mupibox?.ttsLanguage || 'de' }), {
        env,
        detached: true,
        stdio: 'ignore',
      })
      // (a window that ends by itself - crashed, closed by its page - puts the volume back as a closed one does)
      child.on?.('error', (error) => {
        log.warn?.(`[ard-abenteuer] chromium: ${error?.message ?? error}`)
        if (current.pid === child.pid) close()
      })
      child.on?.('exit', () => {
        if (current.pid === child.pid) close()
      })
      child.unref?.()
      if (!(child.pid > 1)) {
        restoreVolume().catch(() => {})
        return refuse(res, 500, 'start_failed')
      }
      current.pid = child.pid
      try {
        fs.writeFileSync(pidFile, String(child.pid))
      } catch {
        // without a pid file only a leftover window of a crashed server stays
      }
      watch()
      place(child.pid, geometry)
      return res.json({ ok: true })
    } catch (error) {
      log.warn?.(`[ard-abenteuer] start: ${error?.message ?? error}`)
      restoreVolume().catch(() => {})
      return refuse(res, 500, 'start_failed')
    }
  }

  host.route('get', '/alive', (req, res) => {
    if (!logic.fromBox(req)) return refuse(res, 403, 'box_only')
    current.lastAlive = clock()
    res.json({ ok: true, open: current.pid > 0 && alive(current.pid) })
  })

  host.route('get', '/close', (req, res) => {
    if (!logic.fromBox(req)) return refuse(res, 403, 'box_only')
    res.json({ ok: true, closed: close() })
  })

  closeLeftover()
  onceExit(() => {
    if (current.pid > 0) {
      try {
        kill(-current.pid, 'SIGTERM')
      } catch {
        // gone
      }
    }
  })

  // (handed in directly: for the tests)
  return { close, state: () => ({ pid: current.pid, lastAlive: current.lastAlive }) }
}
