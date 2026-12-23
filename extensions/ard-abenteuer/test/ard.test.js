// Tests of the "Hörspiel-Abenteuer" extension without a display: the window's place and command line, who may ask, and the API part with a
// fake box (no Chromium, no X server).
// node --test extensions/ard-abenteuer/test/ard.test.js
'use strict'

const test = require('node:test')
const assert = require('node:assert')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const logic = require('../logic.js')
const api = require('../api.js')

const SCREEN = { w: 1920, h: 480 }

// ---- the pure parts ---------------------------------------------------------------------------------------------------------
test('the screen comes from the answer of xdotool', () => {
  assert.deepStrictEqual(logic.parseScreen('1920 480\n'), SCREEN)
  assert.deepStrictEqual(logic.parseScreen(' 800 480 '), { w: 800, h: 480 })
  for (const bad of ['', 'x', '1920', '1920 480 3', '0 0', undefined, null]) assert.strictEqual(logic.parseScreen(bad), null, String(bad))
})

test('the window is the area asked for, cut to the screen', () => {
  assert.deepStrictEqual(logic.parseWindow({ x: '0', y: '72', w: '1920', h: '408', scale: '1' }, SCREEN), { x: 0, y: 72, w: 1920, h: 408, scale: 1 })
  // (more than the screen has: cut)
  const cut = logic.parseWindow({ x: '100', y: '100', w: '5000', h: '5000' }, SCREEN)
  assert.deepStrictEqual([cut.x, cut.y, cut.w, cut.h], [100, 100, 1820, 380])
  // (off the screen: the corner)
  const far = logic.parseWindow({ x: '99999', y: '99999', w: '800', h: '400' }, { w: 1000, h: 500 })
  assert.strictEqual(far, null, 'nothing is left to play in')
})

test('a window that is too small, or a query with a number missing, is refused', () => {
  assert.strictEqual(logic.parseWindow({ x: '0', y: '0', w: '100', h: '100' }, SCREEN), null)
  assert.strictEqual(logic.parseWindow({ x: '0', y: '0', w: '800' }, SCREEN), null)
  assert.strictEqual(logic.parseWindow({ x: 'a', y: '0', w: '800', h: '400' }, SCREEN)?.x, 0, 'a number that is none counts as the corner')
  assert.strictEqual(logic.parseWindow(null, SCREEN), null)
  assert.strictEqual(logic.parseWindow({ x: '0', y: '0', w: '800', h: '400' }, null), null)
})

test('the scale is between 1 and 3, in steps of 0.05', () => {
  const at = (scale) => logic.parseWindow({ x: '0', y: '0', w: '800', h: '400', scale }, SCREEN).scale
  assert.strictEqual(at('1.5'), 1.5)
  assert.strictEqual(at('1.333'), 1.35)
  assert.strictEqual(at('0.2'), 1)
  assert.strictEqual(at('9'), 3)
  assert.strictEqual(at('x'), 1)
})

test('the command line opens the page of the ARD in an app window with a profile of its own', () => {
  const args = logic.chromiumArgs({ profile: '/data/profile', cache: '/tmp/c', scale: 1.5 })
  assert.ok(args.includes('--app=https://abenteuer.ard.de/'))
  assert.ok(args.includes('--user-data-dir=/data/profile'))
  assert.ok(args.includes('--force-device-scale-factor=1.5'))
  assert.ok(args.every((a) => typeof a === 'string'))
})

test('a new profile starts without the offer to translate', () => {
  const p = logic.profilePreferences()
  assert.strictEqual(p.translate.enabled, false)
  assert.strictEqual(p.browser.check_default_browser, false)
})

test('only a request from the box itself counts', () => {
  assert.strictEqual(logic.fromBox({ socket: { remoteAddress: '127.0.0.1' }, headers: {} }), true)
  assert.strictEqual(logic.fromBox({ socket: { remoteAddress: '::1' }, headers: {} }), true)
  assert.strictEqual(logic.fromBox({ socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: {} }), true)
  assert.strictEqual(logic.fromBox({ socket: { remoteAddress: '192.168.1.20' }, headers: {} }), false)
  assert.strictEqual(logic.fromBox({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '192.168.1.20' } }), false, 'behind a proxy it is not the box')
  assert.strictEqual(logic.fromBox({}), false)
})

test('a window without a word from the display for too long is expired', () => {
  assert.strictEqual(logic.aliveExpired(1000, 1000 + logic.ALIVE_LIMIT_MS), false)
  assert.strictEqual(logic.aliveExpired(1000, 1001 + logic.ALIVE_LIMIT_MS), true)
})

test('a pid file only counts for a process whose command line names our profile', () => {
  assert.strictEqual(logic.ownsProcess('chromium --user-data-dir=/data/profile --app=x', '/data/profile'), true)
  assert.strictEqual(logic.ownsProcess('chromium --user-data-dir=/home/dietpi/.config/chromium', '/data/profile'), false)
  assert.strictEqual(logic.ownsProcess('', '/data/profile'), false)
  assert.strictEqual(logic.ownsProcess(undefined, '/data/profile'), false)
})

// ---- the API part with a fake box -----------------------------------------------------------------------------------------
function fakeBox(options = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ard-test-'))
  const routes = {}
  const calls = { spawn: [], kill: [], exec: [], fetch: [] }
  const alive = new Set()
  let now = 1_000_000
  const timers = []
  let nextPid = 4000
  let volume = options.volume ?? 10
  const deps = {
    binary: options.binary === undefined ? '/usr/bin/chromium' : options.binary,
    now: () => now,
    onceExit: () => {},
    sleep: () => new Promise((resolve) => setImmediate(resolve)),
    // (the timers are not run by the clock: the test moves them on)
    setInterval: (fn) => {
      const timer = { fn, unref() {} }
      timers.push(timer)
      return timer
    },
    clearInterval: (timer) => {
      const i = timers.indexOf(timer)
      if (i >= 0) timers.splice(i, 1)
    },
    setTimeout: (fn) => {
      fn()
      return 0
    },
    execFile: (file, args, _opts, callback) => {
      calls.exec.push([file, ...args])
      if (file === 'xdotool' && args[0] === 'getdisplaygeometry') {
        return options.noScreen ? callback(new Error('no display')) : callback(null, '1920 480\n')
      }
      if (file === 'xdotool' && args[0] === 'search') return callback(null, '12345\n')
      return callback(null, '')
    },
    spawn: (file, args, opts) => {
      const child = new EventEmitter()
      child.pid = nextPid
      nextPid += 1
      child.unref = () => {}
      alive.add(child.pid)
      calls.spawn.push({ file, args, opts, child })
      return child
    },
    kill: (pid, signal) => {
      calls.kill.push([pid, signal])
      if (signal === 0) {
        if (!alive.has(pid)) throw new Error('ESRCH')
        return true
      }
      alive.delete(Math.abs(pid))
      return true
    },
    fetch: async (url) => {
      calls.fetch.push(url)
      if (String(url).endsWith('/local')) return { ok: true, json: async () => ({ playing: options.playing === true, volume }) }
      const step = /\/([+-])5\?/.exec(String(url))
      if (step) {
        const change = step[1] === '+' ? 5 : -5
        setImmediate(() => { volume = Math.min(options.cap ?? 100, Math.max(0, volume + change)) })
      }
      return { ok: true, json: async () => ({}) }
    },
    readFile: (file) => {
      if (options.pidFile && String(file).endsWith('window.pid')) return options.pidFile
      if (options.cmdline && /\/proc\/\d+\/cmdline$/.test(String(file))) return options.cmdline
      throw new Error('ENOENT')
    },
  }
  const host = {
    dataDir,
    deps,
    playerUrl: 'http://player',
    log: { info() {}, warn() {} },
    settings: async () => options.settings ?? {},
    route: (method, sub, handler) => {
      routes[`${method} ${sub}`] = handler
    },
  }
  const instance = api.activate(host)
  const call = async (sub, { query = {}, from = '127.0.0.1', headers = {} } = {}) => {
    let status = 200
    let body = null
    const res = {
      status(code) {
        status = code
        return res
      },
      json(value) {
        body = value
        return res
      },
    }
    await routes[`get ${sub}`]({ query, headers, socket: { remoteAddress: from } }, res)
    return { status, body }
  }
  return { volume: () => volume, instance, call, calls, timers, alive, advance: (ms) => { now += ms }, dataDir, cleanup: () => fs.rmSync(dataDir, { recursive: true, force: true }) }
}

const AREA = { x: '0', y: '72', w: '1920', h: '408', scale: '1' }

test('the state says whether a window can open here', async () => {
  const box = fakeBox()
  assert.deepStrictEqual((await box.call('/state')).body, { available: true, open: false })
  box.cleanup()
  const none = fakeBox({ binary: null })
  assert.strictEqual((await none.call('/state')).body.available, false, 'no Chromium')
  none.cleanup()
  const blind = fakeBox({ noScreen: true })
  assert.strictEqual((await blind.call('/state')).body.available, false, 'no X server')
  blind.cleanup()
})

test('opening starts a Chromium of its own as a group and puts its window below the header', async () => {
  const box = fakeBox()
  const answer = await box.call('/open', { query: AREA })
  assert.deepStrictEqual(answer.body, { ok: true })
  assert.strictEqual(box.calls.spawn.length, 1)
  const { file, args, opts } = box.calls.spawn[0]
  assert.strictEqual(file, '/usr/bin/chromium')
  assert.ok(args.includes('--app=https://abenteuer.ard.de/'))
  assert.strictEqual(opts.detached, true)
  assert.strictEqual(opts.env.DISPLAY, ':0')
  await ticks()
  const moves = box.calls.exec.filter((c) => c[1] === 'windowmove' || c[1] === 'windowsize' || c[1] === 'windowraise')
  assert.deepStrictEqual(moves, [
    ['xdotool', 'windowmove', '12345', '0', '72'],
    ['xdotool', 'windowsize', '12345', '1920', '408'],
    ['xdotool', 'windowraise', '12345'],
  ])
  assert.strictEqual((await box.call('/state')).body.open, true)
  assert.ok(fs.existsSync(path.join(box.dataDir, 'window.pid')), 'the pid file is written')
  const preferences = JSON.parse(fs.readFileSync(path.join(box.dataDir, 'profile', 'Default', 'Preferences'), 'utf8'))
  assert.strictEqual(preferences.translate.enabled, false, 'the new profile gets its preferences')
  box.cleanup()
})

test('opening again while the window is up only puts it back in place', async () => {
  const box = fakeBox()
  await box.call('/open', { query: AREA })
  const again = await box.call('/open', { query: AREA })
  assert.deepStrictEqual(again.body, { ok: true, again: true })
  assert.strictEqual(box.calls.spawn.length, 1)
  box.cleanup()
})

test('closing ends the whole group and clears the pid file', async () => {
  const box = fakeBox()
  await box.call('/open', { query: AREA })
  const pid = box.calls.spawn[0].child.pid
  const answer = await box.call('/close')
  assert.deepStrictEqual(answer.body, { ok: true, closed: true })
  assert.ok(box.calls.kill.some(([p, s]) => p === -pid && s === 'SIGTERM'))
  assert.ok(!fs.existsSync(path.join(box.dataDir, 'window.pid')))
  assert.strictEqual((await box.call('/state')).body.open, false)
  assert.strictEqual((await box.call('/close')).body.closed, false, 'nothing left to close')
  box.cleanup()
})

test('a window without a word from the display is closed by the watch', async () => {
  const box = fakeBox()
  await box.call('/open', { query: AREA })
  const pid = box.calls.spawn[0].child.pid
  assert.strictEqual(box.timers.length, 1)
  box.advance(logic.ALIVE_LIMIT_MS - 1000)
  await box.call('/alive')
  box.advance(logic.ALIVE_LIMIT_MS - 1000)
  box.timers[0].fn()
  assert.ok(!box.calls.kill.some(([p, s]) => p === -pid && s === 'SIGTERM'), 'the display spoke in time')
  box.advance(2000)
  box.timers[0]?.fn()
  assert.ok(box.calls.kill.some(([p, s]) => p === -pid && s === 'SIGTERM'), 'then it did not')
  box.cleanup()
})

test('a window that ended on its own is forgotten and /alive says so', async () => {
  const box = fakeBox()
  await box.call('/open', { query: AREA })
  const { child } = box.calls.spawn[0]
  box.alive.delete(child.pid)
  child.emit('exit')
  assert.deepStrictEqual((await box.call('/alive')).body, { ok: true, open: false })
  box.cleanup()
})

test('a request from the network is refused, a bad area too', async () => {
  const box = fakeBox()
  for (const sub of ['/state', '/open', '/alive', '/close']) {
    const answer = await box.call(sub, { query: AREA, from: '192.168.1.20' })
    assert.strictEqual(answer.status, 403, sub)
  }
  assert.strictEqual(box.calls.spawn.length, 0)
  const bad = await box.call('/open', { query: { x: '0', y: '0', w: '10', h: '10' } })
  assert.deepStrictEqual([bad.status, bad.body.error], [400, 'bad_window'])
  const none = fakeBox({ binary: null })
  assert.strictEqual((await none.call('/open', { query: AREA })).status, 409)
  const blind = fakeBox({ noScreen: true })
  assert.strictEqual((await blind.call('/open', { query: AREA })).status, 409)
  box.cleanup()
  none.cleanup()
  blind.cleanup()
})

test('the music is paused first when it plays, and left alone when the setting says so', async () => {
  const playing = fakeBox({ playing: true })
  await playing.call('/open', { query: AREA })
  assert.ok(playing.calls.fetch.some((u) => u === 'http://player/pause?src=ard'))
  playing.cleanup()

  const quiet = fakeBox({ playing: false })
  await quiet.call('/open', { query: AREA })
  assert.ok(!quiet.calls.fetch.some((u) => String(u).includes('/pause')), 'nothing plays: nothing to pause')
  quiet.cleanup()

  const keep = fakeBox({ playing: true, settings: { pauseMusic: false } })
  await keep.call('/open', { query: AREA })
  assert.strictEqual(keep.calls.fetch.length, 0, 'the setting leaves the music alone, the player is not even asked')
  keep.cleanup()
})

test('a window left over from a start of the server is closed if its command line is ours', async () => {
  // (the profile of the box is in a temp directory: the fake command line has to name it)
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ard-test-'))
  const profile = path.join(dataDir, 'profile')
  const kills = []
  const host = {
    dataDir,
    deps: {
      binary: '/usr/bin/chromium',
      readFile: (file) => {
        if (String(file).endsWith('window.pid')) return '4242'
        if (String(file) === '/proc/4242/cmdline') return `chromium\0--user-data-dir=${profile}\0--app=x`
        throw new Error('ENOENT')
      },
      kill: (pid, signal) => kills.push([pid, signal]),
      onceExit: () => {},
    },
    log: { info() {}, warn() {} },
    route() {},
  }
  api.activate(host)
  assert.deepStrictEqual(kills, [[-4242, 'SIGTERM']])

  // (another program with that number: left alone)
  const other = []
  api.activate({
    ...host,
    deps: {
      ...host.deps,
      readFile: (file) => {
        if (String(file).endsWith('window.pid')) return '4242'
        if (String(file) === '/proc/4242/cmdline') return 'chromium\0--user-data-dir=/home/dietpi/.config/chromium'
        throw new Error('ENOENT')
      },
      kill: (pid, signal) => other.push([pid, signal]),
      onceExit: () => {},
    },
  })
  assert.deepStrictEqual(other, [])
  fs.rmSync(dataDir, { recursive: true, force: true })
})

// ---- the display part (only its pure helpers: the page itself needs a browser) -----------------------------------------------
test('the display asks for the area below the header in screen pixels', async () => {
  const { windowQuery, textsFor } = await import('../display.js')
  assert.strictEqual(windowQuery({ left: 0, top: 48, width: 1280, height: 272 }, 1.5), 'x=0&y=72&w=1920&h=408&scale=1.5')
  assert.strictEqual(windowQuery({ left: 0, top: 72, width: 800, height: 408 }, 1, { x: 10, y: 0 }), 'x=10&y=72&w=800&h=408&scale=1')
  assert.strictEqual(windowQuery({ left: -5, top: 0, width: 100, height: 100 }, 0), 'x=0&y=0&w=100&h=100&scale=1', 'a ratio that is none counts as 1')
  assert.strictEqual(textsFor('de-DE').title, 'Hörspiel-Abenteuer')
  assert.strictEqual(textsFor('sv').title, 'Ljudäventyr')
  assert.strictEqual(textsFor('fr').title, 'Hörspiel-Abenteuer', 'German for a language we do not have')
})

const ticks = async () => {
  for (let i = 0; i < 30; i += 1) await new Promise((resolve) => setImmediate(resolve))
}

// ---- the box volume ---------------------------------------------------------------------------------------------------------
test('the volume setting is 0 (unchanged) or a multiple of 5 from 10 to 100', () => {
  assert.deepStrictEqual([0, 30, 40, 70, 100].map(logic.volumeSetting), [0, 30, 40, 70, 100])
  assert.deepStrictEqual([undefined, null, '', 'x', 7, 5, 105, 33, -10].map(logic.volumeSetting), [0, 0, 0, 0, 0, 0, 0, 0, 0])
})

test('the steps up reach the wanted volume, and nothing happens when it is already loud enough or not known', () => {
  assert.strictEqual(logic.stepsToRaise(10, 40), 6)
  assert.strictEqual(logic.stepsToRaise(12, 40), 6, 'a step too many is cut by the player\'s own maximum')
  assert.strictEqual(logic.stepsToRaise(40, 40), 0)
  assert.strictEqual(logic.stepsToRaise(60, 40), 0, 'never turned down')
  assert.strictEqual(logic.stepsToRaise(null, 40), 0)
  assert.strictEqual(logic.stepsToRaise(10, 0), 0)
  assert.strictEqual(logic.stepsToRestore(30), 6)
  assert.strictEqual(logic.stepsToRestore(0), 0)
  assert.strictEqual(logic.stepsToRestore(undefined), 0)
})

test('opening raises the quiet box to the setting in the player\'s steps, closing puts it back', async () => {
  const box = fakeBox({ volume: 10, settings: { volume: 40 } })
  await box.call('/open', { query: AREA })
  assert.strictEqual(box.volume(), 40)
  assert.strictEqual(box.calls.fetch.filter((u) => String(u).includes('/+5?src=ard')).length, 6)
  await box.call('/close')
  await ticks()
  assert.strictEqual(box.volume(), 10, 'back where it was')
  box.cleanup()
})

test('the maximum volume of the box holds and only what was really added is taken back', async () => {
  const box = fakeBox({ volume: 10, cap: 25, settings: { volume: 60 } })
  await box.call('/open', { query: AREA })
  assert.strictEqual(box.volume(), 25, 'the player does not go above its maximum')
  await box.call('/close')
  await ticks()
  assert.strictEqual(box.volume(), 10)
  box.cleanup()
})

test('a box that is loud enough, or a setting of "unchanged", is left alone', async () => {
  const loud = fakeBox({ volume: 50, settings: { volume: 40 } })
  await loud.call('/open', { query: AREA })
  assert.ok(!loud.calls.fetch.some((u) => String(u).includes('/+5')))
  await loud.call('/close')
  await ticks()
  assert.strictEqual(loud.volume(), 50)
  loud.cleanup()

  const off = fakeBox({ volume: 10, settings: { volume: 0 } })
  await off.call('/open', { query: AREA })
  assert.strictEqual(off.volume(), 10)
  off.cleanup()
})

test('a window that ends by itself puts the volume back too', async () => {
  const box = fakeBox({ volume: 10, settings: { volume: 40 } })
  await box.call('/open', { query: AREA })
  assert.strictEqual(box.volume(), 40)
  const { child } = box.calls.spawn[0]
  box.alive.delete(child.pid)
  child.emit('exit')
  await ticks()
  assert.strictEqual(box.volume(), 10, 'back where it was')
  box.cleanup()
})

test('a second open while the first one is still raising the volume starts no second window', async () => {
  const box = fakeBox({ volume: 10, settings: { volume: 40 } })
  const [first, second] = await Promise.all([box.call('/open', { query: AREA }), box.call('/open', { query: AREA })])
  assert.strictEqual(box.calls.spawn.length, 1)
  assert.deepStrictEqual([first.body.ok, second.body.again], [true, true])
  assert.strictEqual(box.volume(), 40, 'raised once')
  box.cleanup()
})
