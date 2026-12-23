'use strict'
// node --test extensions/remote/test/remote.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const logic = require('../logic.js')
const { createActions, isPlaying, phoneIsTarget } = require('../actions.js')
const { createRunner } = require('../runner.js')
const { activate } = require('../api.js')

const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'))
const silent = { info() {}, warn() {}, error() {} }

test('manifest: settings and the logic agree (actions, defaults, step)', () => {
  for (const [slot, action] of Object.entries(logic.DEFAULT_ACTIONS)) {
    assert.equal(manifest.settings[slot].default, action, slot)
    assert.deepEqual(manifest.settings[slot].options, logic.ACTIONS, slot)
  }
  assert.equal(manifest.settings.step.default, 5)
  assert.ok(manifest.settings.step.options.includes(5))
  assert.equal(manifest.settings.device.default, '')
  // every setting has an item on the page, every item points to a setting
  const keys = manifest.ui.items.filter((i) => i.key).map((i) => i.key)
  assert.deepEqual([...keys].sort(), Object.keys(manifest.settings).sort())
  for (const item of manifest.ui.items.filter((i) => i.key && Array.isArray(i.choices) && manifest.settings[i.key].options)) {
    assert.deepEqual(item.choices.map((c) => c.value), manifest.settings[item.key].options, item.key)
  }
})

test('udev rule: the file names a group and a mode and matches only input devices of the hid subsystem', () => {
  const rule = fs.readFileSync(path.join(__dirname, '..', '99-mpx-remote.rules'), 'utf8')
  assert.match(rule, /SUBSYSTEM=="input"/)
  assert.match(rule, /SUBSYSTEMS=="hid"/)
  assert.match(rule, /GROUP="gpio", MODE="0660"/)
  assert.doesNotMatch(rule, /RUN|PROGRAM|IMPORT/)
})

test('readSettings: defaults, unknown actions fall back, the step is 1 to 10', () => {
  assert.deepEqual(logic.readSettings(undefined).actions, logic.DEFAULT_ACTIONS)
  assert.equal(logic.readSettings({}).step, 5)
  assert.equal(logic.readSettings({ playPause: 'shutdown' }).actions.playPause, 'toggle')
  assert.equal(logic.readSettings({ next: 'none' }).actions.next, 'none')
  assert.equal(logic.readSettings({ step: 3 }).step, 3)
  assert.equal(logic.readSettings({ step: 0 }).step, 5)
  assert.equal(logic.readSettings({ step: 50 }).step, 5)
  assert.equal(logic.readSettings({ step: 'x' }).step, 5)
  assert.equal(logic.readSettings({ device: '  C10 ' }).device, 'C10')
})

test('actionFor: the five keys of the remote do what the settings say', () => {
  const s = logic.readSettings({})
  const press = (code, value = 1) => logic.actionFor(s, { event: 'key', code, value })
  assert.deepEqual(press(164), { action: 'toggle', step: 5, slot: 'playPause' })
  assert.deepEqual(press(163), { action: 'next', step: 5, slot: 'next' })
  assert.deepEqual(press(165), { action: 'prev', step: 5, slot: 'prev' })
  assert.deepEqual(press(115), { action: 'volUp', step: 5, slot: 'volUp' })
  assert.deepEqual(press(114), { action: 'volDown', step: 5, slot: 'volDown' })
  // letting go does nothing; an unknown key does nothing
  assert.equal(press(164, 0), null)
  assert.equal(press(30), null)
  assert.equal(logic.actionFor(s, null), null)
  assert.equal(logic.actionFor(s, { event: 'device', state: 'open' }), null)
})

test('actionFor: a held key repeats only the volume keys; "none" switches a key off', () => {
  const s = logic.readSettings({ next: 'none', step: 2 })
  assert.equal(logic.actionFor(s, { event: 'key', code: 164, value: 2 }), null)
  assert.equal(logic.actionFor(s, { event: 'key', code: 163, value: 1 }), null)
  assert.deepEqual(logic.actionFor(s, { event: 'key', code: 115, value: 2 }), { action: 'volUp', step: 2, slot: 'volUp' })
  assert.deepEqual(logic.actionFor(s, { event: 'key', code: 114, value: 2 }), { action: 'volDown', step: 2, slot: 'volDown' })
})

test('readEvent: one line of the key reader', () => {
  assert.deepEqual(logic.readEvent('{"event":"ready"}'), { event: 'ready' })
  assert.deepEqual(logic.readEvent('{"event":"key","code":164,"value":1,"name":"C10"}'), { event: 'key', code: 164, value: 1, name: 'C10' })
  assert.deepEqual(logic.readEvent('{"event":"device","state":"open","name":"C10"}'), { event: 'device', state: 'open', name: 'C10' })
  assert.equal(logic.readEvent('{"event":"device","state":"maybe"}'), null)
  assert.equal(logic.readEvent('{"event":"key","code":"x","value":1}'), null)
  assert.equal(logic.readEvent('not json'), null)
  assert.equal(logic.readEvent('{"event":"other"}'), null)
})

test('actions: louder and quieter use the step in percent, play/pause asks the player first', async () => {
  const calls = []
  const fetchFn = async (url) => {
    calls.push(url)
    return { ok: true, json: async () => ({ currentPlayer: 'mplayer', playing: true }) }
  }
  const actions = createActions({ playerUrl: 'http://p', log: silent, fetchFn })
  await actions.do('volUp', 5)
  await actions.do('volDown', 5)
  await actions.do('next')
  await actions.do('prev')
  await actions.do('toggle')
  assert.deepEqual(calls, [
    'http://p/+5?src=remote',
    'http://p/-5?src=remote',
    'http://p/next?src=remote',
    'http://p/previous?src=remote',
    'http://p/local',
    'http://p/pause?src=remote',
  ])
  assert.equal(await actions.do('shutdown'), false)
  assert.equal(isPlaying({ currentPlayer: 'spotify', pause: false }), true)
  assert.equal(isPlaying({ currentPlayer: 'mplayer', playing: false }), false)
})

test('actions: a step outside 1 to 10 is cut; a slow player does not build a queue', async () => {
  const calls = []
  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const fetchFn = async (url) => {
    calls.push(url)
    await gate
    return { ok: true, json: async () => ({}) }
  }
  const actions = createActions({ playerUrl: 'http://p', log: silent, fetchFn })
  const done = [actions.do('volUp', 99), actions.do('volUp', 5), actions.do('volUp', 5), actions.do('volUp', 5), actions.do('volUp', 5)]
  release()
  const results = await Promise.all(done)
  assert.deepEqual(results, [true, true, true, false, false])
  assert.equal(calls[0], 'http://p/+10?src=remote')
  assert.equal(calls.length, 3)
})

function fakeChild() {
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.killed = false
  child.kill = () => {
    child.killed = true
    setImmediate(() => child.emit('exit', null, 'SIGTERM'))
  }
  return child
}

test('runner: reports of the reader come line by line; a reader that ends is started again', () => {
  const children = []
  const timers = []
  const events = []
  const runner = createRunner({
    command: 'python3',
    args: ['keys.py'],
    onEvent: (e) => events.push(e),
    log: silent,
    spawnFn: () => {
      const c = fakeChild()
      children.push(c)
      return c
    },
    setTimer: (fn, ms) => {
      timers.push({ fn, ms })
      return timers.length
    },
    clearTimer: () => undefined,
  })
  runner.start()
  assert.equal(children.length, 1)
  children[0].stdout.emit('data', Buffer.from('{"event":"ready"}\n{"event":"key","code":164,"value":1,"na'))
  children[0].stdout.emit('data', Buffer.from('me":"C10"}\ngarbage\n'))
  assert.deepEqual(events.map((e) => e.event), ['ready', 'key'])
  children[0].emit('exit', 1, null)
  assert.equal(runner.state().running, false)
  assert.equal(timers.length, 1)
  timers[0].fn()
  assert.equal(children.length, 2)
})

test('runner: stop() ends the reader and does not start it again', async () => {
  const children = []
  const timers = []
  const runner = createRunner({
    command: 'python3',
    args: [],
    onEvent: () => undefined,
    log: silent,
    spawnFn: () => {
      const c = fakeChild()
      children.push(c)
      return c
    },
    setTimer: (fn, ms) => {
      timers.push({ fn, ms })
      return timers.length
    },
    clearTimer: () => undefined,
  })
  runner.start()
  await runner.stop()
  assert.equal(children[0].killed, true)
  assert.equal(runner.state().running, false)
  // (no new start was planned)
  assert.equal(timers.filter((t) => t.ms === 3000).length, 0)
})

test('api: a pressed key calls the player; the state page shows the device and the last key', async () => {
  const routes = {}
  const done = []
  let runnerArgs = null
  let emit = null
  const host = {
    log: silent,
    playerUrl: 'http://p',
    settings: async () => ({ playPause: 'toggle', step: 5 }),
    route: (method, p, handler) => {
      routes[`${method} ${p}`] = handler
    },
  }
  const instance = activate(host, {
    actions: { do: (name, step) => done.push([name, step]) },
    createRunner: (args) => {
      runnerArgs = args
      emit = args.onEvent
      return { start() {}, stop: async () => undefined, kill() {}, state: () => ({ running: true, error: '' }) }
    },
  })
  await new Promise((resolve) => setImmediate(resolve))
  await instance.apply({ step: 5 })
  assert.deepEqual(runnerArgs.args.slice(1), [])
  emit({ event: 'device', state: 'open', name: 'C10' })
  emit({ event: 'key', code: 115, value: 1, name: 'C10' })
  emit({ event: 'key', code: 115, value: 0, name: 'C10' })
  emit({ event: 'key', code: 164, value: 1, name: 'C10' })
  assert.deepEqual(done, [['volUp', 5], ['toggle', 5]])
  let body
  routes['get /state']({}, { json: (b) => (body = b) })
  assert.equal(body.rows[0].value, 'C10')
  assert.equal(body.rows[0].tone, 'ok')
  assert.match(body.rows[1].value, /Play\/Pause/)
  emit({ event: 'device', state: 'gone', name: 'C10' })
  routes['get /state']({}, { json: (b) => (body = b) })
  assert.match(body.rows[0].value, /Keine verbunden/)
})

test('api: a device name in the settings goes to the reader', async () => {
  let args = null
  const host = { log: silent, playerUrl: 'http://p', settings: async () => ({}), route() {} }
  const instance = activate(host, {
    actions: { do() {} },
    createRunner: (a) => {
      args = a.args
      return { start() {}, stop: async () => undefined, kill() {}, state: () => ({}) }
    },
  })
  await instance.apply({ device: 'C10' })
  assert.deepEqual(args.slice(1), ['--name', 'C10'])
})

// A phone that plays over Bluetooth (the phone extension): the keys go to the phone, not to the box's own player
function phoneBox({ phone, box = { currentPlayer: '', playing: false } }) {
  const calls = []
  const fetchFn = async (url, init) => {
    calls.push(init?.method ? `${init.method} ${url} ${init.body ?? ''}` : url)
    if (url.endsWith('/api/ext/phone/now')) return phone === null ? { ok: false, status: 404 } : { ok: true, json: async () => phone }
    if (url.endsWith('/local')) return { ok: true, json: async () => box }
    return { ok: true, status: 200, json: async () => ({ ok: true }) }
  }
  return { calls, actions: createActions({ playerUrl: 'http://p', apiUrl: 'http://a', log: silent, fetchFn }) }
}

test('phoneIsTarget: only a connected phone that plays, or one that is paused while the box is silent', () => {
  assert.equal(phoneIsTarget(null, null), false)
  assert.equal(phoneIsTarget({ connected: false, playing: true }, null), false)
  assert.equal(phoneIsTarget({ connected: true, playing: true }, { playing: true, currentPlayer: 'mplayer' }), true)
  assert.equal(phoneIsTarget({ connected: true, playing: false, status: 'paused' }, { playing: false, currentPlayer: 'mplayer' }), true)
  assert.equal(phoneIsTarget({ connected: true, playing: false, status: 'paused' }, { playing: true, currentPlayer: 'mplayer' }), false)
  assert.equal(phoneIsTarget({ connected: true, playing: false, status: 'stopped' }, null), false)
})

test('phone: next, previous and play/pause press the phone\'s keys while it plays', async () => {
  const { calls, actions } = phoneBox({ phone: { connected: true, playing: true, status: 'playing' } })
  await actions.do('next')
  await actions.do('prev')
  await actions.do('toggle')
  const keys = calls.filter((c) => c.startsWith('POST'))
  assert.deepEqual(keys, [
    'POST http://a/api/ext/phone/key {"key":"next"}',
    'POST http://a/api/ext/phone/key {"key":"prev"}',
    'POST http://a/api/ext/phone/key {"key":"pause"}',
  ])
  assert.equal(calls.some((c) => c.startsWith('http://p/') && !c.endsWith('/local')), false, 'the box player gets no command')
})

test('phone: a paused phone is woken by play/pause when the box is silent', async () => {
  const { calls, actions } = phoneBox({ phone: { connected: true, playing: false, status: 'paused' } })
  await actions.do('toggle')
  assert.deepEqual(calls.filter((c) => c.startsWith('POST')), ['POST http://a/api/ext/phone/key {"key":"play"}'])
})

test('phone: without a phone (or without the extension) the box player is steered as before', async () => {
  for (const phone of [null, { connected: false, playing: false }]) {
    const { calls, actions } = phoneBox({ phone })
    await actions.do('next')
    await actions.do('prev')
    assert.deepEqual(calls.filter((c) => c.startsWith('http://p/')), ['http://p/next?src=remote', 'http://p/previous?src=remote'])
    assert.equal(calls.some((c) => c.startsWith('POST')), false)
  }
})

test('phone: louder and quieter always change the box volume', async () => {
  const { calls, actions } = phoneBox({ phone: { connected: true, playing: true, status: 'playing' } })
  await actions.do('volUp', 5)
  assert.deepEqual(calls, ['http://p/+5?src=remote'])
})

test('translations: every language of the app has the same texts, with the same {} as the German key', () => {
  const dir = path.join(__dirname, '..', 'i18n')
  const en = JSON.parse(fs.readFileSync(path.join(dir, 'en.json'), 'utf8'))
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'))
  assert.equal(files.length, 16)
  for (const file of files) {
    const texts = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
    assert.deepEqual(Object.keys(texts), Object.keys(en), file)
    for (const [key, value] of Object.entries(texts)) {
      assert.equal(value.split('{}').length, key.split('{}').length, `${file}: ${key}`)
    }
  }
  // the texts the extension shows by itself are keys (a text of the manifest or of /state without a translation shows German)
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'))
  for (const text of [manifest.name, manifest.description, manifest.ui.help, 'Taste {}', 'Zuletzt gedrückt', 'Nicht bereit: {}']) assert.ok(en[text], text)
})
