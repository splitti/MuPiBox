// node --test extensions/buttons/test/buttons.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { EventEmitter } = require('node:events')
const { createDebouncer, createButton, createTwin, REPEAT_MS, DEBOUNCE_MS } = require('../logic.js')
const { readInputs, ACTIONS, BUTTONS, TWINS } = require('../inputs.js')
const { gpiodMajor, headerChip, gpiomonArgs, parseEdge, createReader } = require('../reader.js')
const { outputTargets, nextOutput, isPlaying, createActions } = require('../actions.js')
const { _test } = require('../api.js')
const source = require('./manifest-source.js')

/** A clock that only moves when the test says so: set / clear as the logic wants them, advance(ms) runs what is due, in order. */
function clock() {
  let now = 0
  let ids = 0
  const waiting = new Map()
  return {
    set(fn, ms) {
      const id = ++ids
      waiting.set(id, { at: now + ms, fn })
      return id
    },
    clear(id) {
      waiting.delete(id)
    },
    advance(ms) {
      const end = now + ms
      for (;;) {
        const due = [...waiting.entries()].filter(([, w]) => w.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0]
        if (!due) break
        waiting.delete(due[0])
        now = due[1].at
        due[1].fn()
      }
      now = end
    },
    pending: () => waiting.size,
  }
}

// ---------- the levels of a pin ----------

test('a level counts once it stayed: the bounce of the contacts is no press', () => {
  const timers = clock()
  const seen = []
  const d = createDebouncer({ timers, onChange: (p) => seen.push(p) })
  // down, up, down within a few milliseconds, then it stays down
  d.feed(true)
  timers.advance(3)
  d.feed(false)
  timers.advance(3)
  d.feed(true)
  timers.advance(DEBOUNCE_MS - 1)
  assert.deepEqual(seen, [])
  timers.advance(1)
  assert.deepEqual(seen, [true])
  // a spike while it is held changes nothing
  d.feed(false)
  timers.advance(5)
  d.feed(true)
  timers.advance(100)
  assert.deepEqual(seen, [true])
  d.feed(false)
  timers.advance(DEBOUNCE_MS)
  assert.deepEqual(seen, [true, false])
  d.stop()
  assert.equal(timers.pending(), 0)
})

// ---------- one button: short and long ----------

const button = (options) => {
  const timers = clock()
  const fired = []
  const b = createButton({ holdMs: 1000, timers, fire: (kind) => fired.push(kind), ...options })
  return { timers, fired, b }
}

test('dual action: the short press fires when the button is let go, the long one as soon as the hold time is reached', () => {
  const { timers, fired, b } = button({ hasLong: true })
  b.press()
  timers.advance(400)
  assert.deepEqual(fired, [], 'nothing while it is held: it may become a long press')
  b.release()
  assert.deepEqual(fired, ['short'])
  b.press()
  timers.advance(999)
  assert.deepEqual(fired, ['short'])
  timers.advance(1)
  assert.deepEqual(fired, ['short', 'long'], 'the long press does not wait for the release')
  timers.advance(5000)
  b.release()
  assert.deepEqual(fired, ['short', 'long'], 'no short press after a long one, and no repeat without hold_repeat')
  assert.equal(timers.pending(), 0)
})

test('dual action with repeat: the long action again and again while the button stays down', () => {
  const { timers, fired, b } = button({ hasLong: true, repeat: true })
  b.press()
  timers.advance(1000 + 3 * REPEAT_MS)
  assert.deepEqual(fired, ['long', 'long', 'long', 'long'])
  b.release()
  timers.advance(5000)
  assert.equal(fired.length, 4, 'let go: it stops')
})

test('a button without a long action fires at once - and repeats after the hold time when it is held', () => {
  const plain = button({ hasLong: false })
  plain.b.press()
  assert.deepEqual(plain.fired, ['short'], 'nothing to wait for')
  plain.timers.advance(5000)
  plain.b.release()
  assert.deepEqual(plain.fired, ['short'])

  const louder = button({ hasLong: false, repeat: true })
  louder.b.press()
  louder.timers.advance(999)
  assert.equal(louder.fired.length, 1)
  louder.timers.advance(1 + 2 * REPEAT_MS)
  assert.deepEqual(louder.fired, ['short', 'short', 'short', 'short'])
  louder.b.release()
  louder.timers.advance(5000)
  assert.equal(louder.fired.length, 4)
})

test('a press that is reported twice, or a release without a press, changes nothing', () => {
  const { timers, fired, b } = button({ hasLong: true })
  b.release()
  b.press()
  b.press()
  timers.advance(100)
  b.release()
  b.release()
  assert.deepEqual(fired, ['short'])
  // (stop: nothing fires afterwards)
  b.press()
  b.stop()
  timers.advance(5000)
  assert.deepEqual(fired, ['short'])
})

// ---------- two buttons, six actions ----------

const twin = (options) => {
  const timers = clock()
  const fired = []
  const t = createTwin({ holdMs: 1000, timers, fire: (kind) => fired.push(kind), ...options })
  return { timers, fired, t }
}

test('twin: each button alone, short and long', () => {
  const { timers, fired, t } = twin()
  t.press('a')
  timers.advance(200)
  t.release('a')
  t.press('b')
  timers.advance(200)
  t.release('b')
  assert.deepEqual(fired, ['short_a', 'short_b'])
  t.press('a')
  timers.advance(1000)
  assert.deepEqual(fired, ['short_a', 'short_b', 'long_a'])
  timers.advance(3000)
  t.release('a')
  assert.deepEqual(fired, ['short_a', 'short_b', 'long_a'], 'no repeat without hold_repeat, no short press after the long one')
  t.press('b')
  timers.advance(1000)
  t.release('b')
  assert.equal(fired.at(-1), 'long_b')
})

test('twin: both together, short and long - the second one may come a moment later', () => {
  const { timers, fired, t } = twin()
  t.press('a')
  timers.advance(60)
  t.press('b')
  timers.advance(200)
  t.release('a')
  assert.deepEqual(fired, [], 'one is still down')
  timers.advance(50)
  t.release('b')
  assert.deepEqual(fired, ['short_ab'])
  // long: the hold time counts from the moment both are down
  t.press('b')
  timers.advance(700)
  t.press('a')
  timers.advance(999)
  assert.deepEqual(fired, ['short_ab'])
  timers.advance(1)
  assert.deepEqual(fired, ['short_ab', 'long_ab'])
  t.release('a')
  t.release('b')
  assert.deepEqual(fired, ['short_ab', 'long_ab'])
})

test('twin with repeat: only a single button repeats, never both together', () => {
  const { timers, fired, t } = twin({ repeat: true })
  t.press('b')
  timers.advance(1000 + 2 * REPEAT_MS)
  assert.deepEqual(fired, ['long_b', 'long_b', 'long_b'])
  // (the other button pressed while this one repeats: it is not part of this press)
  t.press('a')
  timers.advance(REPEAT_MS)
  assert.equal(fired.length, 4)
  t.release('b')
  timers.advance(5000)
  assert.equal(fired.length, 4, 'its own button is up: the repeat ends, although the other is still down')
  t.release('a')
  assert.equal(fired.length, 4, 'and no short press of the other one')

  fired.length = 0
  t.press('a')
  t.press('b')
  timers.advance(1000 + 5 * REPEAT_MS)
  assert.deepEqual(fired, ['long_ab'])
  t.release('a')
  t.release('b')
  assert.equal(timers.pending(), 0)
})

test('twin: one of both let go early - no long press of both, the short one when the other is up too', () => {
  const { timers, fired, t } = twin()
  t.press('a')
  t.press('b')
  timers.advance(300)
  t.release('a')
  timers.advance(3000)
  assert.deepEqual(fired, [])
  t.release('b')
  assert.deepEqual(fired, ['short_ab'])
  // pressed again while the other is still down: the hold time of both starts anew
  t.press('a')
  t.press('b')
  timers.advance(500)
  t.release('b')
  timers.advance(200)
  t.press('b')
  timers.advance(999)
  assert.deepEqual(fired, ['short_ab'])
  timers.advance(1)
  assert.deepEqual(fired, ['short_ab', 'long_ab'])
})

// ---------- the settings as inputs ----------

test('the settings give the inputs: only buttons with a pin and something to do', () => {
  const inputs = readInputs({ b1Pin: 17, b1Short: 'volUp', b1ShortStep: 3, b1Long: 'none', b1Hold: 1, b1Repeat: false, b2Pin: 0, b2Short: 'next', b3Pin: 22, b3Short: 'none', b3Long: 'none', b4Pin: 23, b4Short: 'prev', b4Long: 'volDown', b4LongStep: 10, b4Hold: 1.5, b4Repeat: true })
  // (every action has its own volume step: 5 percent until one is chosen)
  assert.deepEqual(inputs.buttons, [
    { name: 'button 1', pin: 17, short: 'volUp', long: 'none', steps: { short: 3, long: 5 }, albums: { short: '', long: '' }, holdMs: 1000, repeat: false },
    { name: 'button 4', pin: 23, short: 'prev', long: 'volDown', steps: { short: 5, long: 10 }, albums: { short: '', long: '' }, holdMs: 1500, repeat: true },
  ])
  const twin = readInputs({ t1PinA: 5, t1PinB: 6, t1LongA: 'volDown', t1LongAStep: 2, t1LongB: 'volUp', t1LongBStep: 99 }).twins[0]
  assert.deepEqual(twin.steps, { short_a: 5, short_b: 5, short_ab: 5, long_a: 2, long_b: 5, long_ab: 5 })
  assert.deepEqual(inputs.pins, [17, 23], 'a button that does nothing holds no pin')
  assert.deepEqual(inputs.problems, [])
})

test('settings that make no sense are left out and named: a pin twice, half a twin, a twin on one pin', () => {
  const inputs = readInputs({
    b1Pin: 17,
    b1Short: 'toggle',
    b2Pin: 17,
    b2Short: 'next',
    t1PinA: 5,
    t1PinB: 0,
    t1ShortA: 'prev',
    t2PinA: 6,
    t2PinB: 6,
    t2ShortA: 'prev',
  })
  assert.deepEqual(inputs.pins, [17])
  assert.equal(inputs.buttons.length, 1)
  assert.equal(inputs.twins.length, 0)
  assert.equal(inputs.problems.length, 3)
  // a twin on a pin a button has
  const clash = readInputs({ b1Pin: 17, b1Short: 'toggle', t1PinA: 17, t1PinB: 27, t1ShortA: 'prev' })
  assert.deepEqual(clash.pins, [17])
  assert.match(clash.problems[0], /GPIO 17 is used twice/)
})

test('what is not a pin, an action or a time does no harm', () => {
  for (const bad of [null, undefined, 'x', 42, []]) assert.deepEqual(readInputs(bad).pins, [])
  const inputs = readInputs({ b6ShortStep: 99, b1Pin: '17', b2Pin: 1, b3Pin: 28, b4Pin: 17.5, b5Pin: 4, b5Short: 'rm -rf', b5Long: '__proto__', b6Pin: 5, b6Short: 'next', b6Hold: 'long', t1PinA: 6, t1PinB: 7, t1ShortAB: 'toggle', t1Hold: 99 })
  assert.deepEqual(inputs.buttons.map((b) => [b.pin, b.short, b.long, b.holdMs, b.steps.short]), [[5, 'next', 'none', 1000, 5]])
  assert.deepEqual(inputs.twins.map((t) => [t.a, t.b, t.actions.short_ab, t.actions.long_a, t.holdMs]), [[6, 7, 'toggle', 'none', 5000]])
})

// ---------- gpiomon ----------

test('gpiomon of libgpiod 1 (Debian 12) and 2 (Debian 13): the version, the arguments, a line', () => {
  assert.equal(gpiodMajor('gpiomon (libgpiod) v1.6.3\nCopyright (C) 2017-2018 Bartosz Golaszewski'), 1)
  assert.equal(gpiodMajor('gpiomon (libgpiod) v2.2.1'), 2)
  for (const none of ['', undefined, null, 'command not found', 'gpiomon']) assert.equal(gpiodMajor(none), 0)

  assert.deepEqual(gpiomonArgs(1, 'gpiochip0', [17, 27]), ['--bias=pull-up', '--line-buffered', '--format=%o %e', 'gpiochip0', '17', '27'])
  assert.deepEqual(gpiomonArgs(2, 'gpiochip4', [17, 27]), ['--chip', 'gpiochip4', '--bias', 'pull-up', '--edges', 'both', '--format', '%o %E', '17', '27'])

  // a falling edge is a press: the button pulls the pin to GND
  assert.deepEqual(parseEdge(1, '17 0'), { pin: 17, pressed: true })
  assert.deepEqual(parseEdge(1, '17 1'), { pin: 17, pressed: false })
  assert.deepEqual(parseEdge(2, '27 falling'), { pin: 27, pressed: true })
  assert.deepEqual(parseEdge(2, ' 27 rising \r'), { pin: 27, pressed: false })
  for (const junk of ['', 'event: FALLING EDGE offset: 17', '17', '17 2', 'x 0', '170 0 1', null]) assert.equal(parseEdge(1, junk), null, String(junk))
  for (const junk of ['27 1', '27 2', '27 both', 'gpiomon: cannot find line 99']) assert.equal(parseEdge(2, junk), null, junk)
})

test('the chip of the header pins: the RP1 of a Pi 5, the SoC of the others', () => {
  const pi5 = 'gpiochip0 [pinctrl-rp1] (54 lines)\ngpiochip10 [gpio-brcmstb@107d508500] (32 lines)\ngpiochip14 [touchscreen-panel-r] (16 lines)'
  assert.equal(headerChip(pi5), 'gpiochip0')
  // (a Pi 5 with a kernel before the chips were renumbered)
  assert.equal(headerChip('gpiochip0 [gpio-brcmstb@107d508500] (32 lines)\ngpiochip4 [pinctrl-rp1] (54 lines)'), 'gpiochip4')
  assert.equal(headerChip('gpiochip0 [pinctrl-bcm2711] (58 lines)\ngpiochip1 [raspberrypi-exp-gpio] (8 lines)'), 'gpiochip0')
  assert.equal(headerChip('gpiochip1 [raspberrypi-exp-gpio] (8 lines)\ngpiochip0 [pinctrl-bcm2835] (54 lines)'), 'gpiochip0')
  assert.equal(headerChip(''), 'gpiochip0')
  assert.equal(headerChip(undefined), 'gpiochip0')
})

/** A gpiomon that is not one: what it was started with, and stdout / stderr / exit to play it. */
function fakeGpiomon() {
  const started = []
  const spawnFn = (cmd, args) => {
    const proc = new EventEmitter()
    proc.stdout = new EventEmitter()
    proc.stderr = new EventEmitter()
    proc.killed = []
    proc.kill = (signal) => {
      proc.killed.push(signal)
      setImmediate(() => proc.emit('exit', null, signal))
    }
    started.push({ cmd, args, proc })
    return proc
  }
  return { started, spawnFn }
}
const quiet = { info: () => undefined, warn: () => undefined }

test('the reader starts gpiomon for the installed libgpiod and hands on its edges - whole lines only, asked pins only', async () => {
  const { started, spawnFn } = fakeGpiomon()
  const edges = []
  const runFn = async (cmd) => ({ ok: true, out: cmd === 'gpiomon' ? 'gpiomon (libgpiod) v2.2.1' : 'gpiochip0 [pinctrl-rp1] (54 lines)' })
  const reader = createReader({ pins: [17, 27], onEdge: (pin, pressed) => edges.push([pin, pressed]), log: quiet, spawnFn, runFn })
  await reader.start()
  assert.equal(started.length, 1)
  assert.equal(started[0].cmd, 'gpiomon')
  assert.deepEqual(started[0].args, gpiomonArgs(2, 'gpiochip0', [17, 27]))
  const out = started[0].proc.stdout
  out.emit('data', Buffer.from('17 fal'))
  assert.deepEqual(edges, [])
  out.emit('data', Buffer.from('ling\n17 rising\n5 falling\nnonsense\n27 falling\n'))
  assert.deepEqual(edges, [
    [17, true],
    [17, false],
    [27, true],
  ])
  assert.deepEqual({ ...reader.state(), starts: undefined }, { running: true, error: null, chip: 'gpiochip0', version: 2, starts: undefined, pins: [17, 27] })
  await reader.stop()
  assert.deepEqual(started[0].proc.killed, ['SIGTERM'])
  assert.equal(reader.state().running, false)
})

test('the reader says why nothing is read: no gpiomon, or a gpiomon that ends with an error', async () => {
  const none = createReader({ pins: [17], onEdge: () => undefined, log: quiet, spawnFn: () => assert.fail('must not start'), runFn: async () => ({ ok: false, out: '' }) })
  await none.start()
  assert.match(none.state().error, /gpiomon is not installed/)
  await none.stop()

  const { started, spawnFn } = fakeGpiomon()
  const reader = createReader({ pins: [17], onEdge: () => undefined, log: quiet, spawnFn, runFn: async (cmd) => ({ ok: true, out: cmd === 'gpiomon' ? 'gpiomon (libgpiod) v1.6.3' : '' }) })
  await reader.start()
  assert.deepEqual(started[0].args, gpiomonArgs(1, 'gpiochip0', [17]))
  started[0].proc.stderr.emit('data', Buffer.from('gpiomon: error waiting for events: Device or resource busy\n'))
  started[0].proc.emit('exit', 1, null)
  assert.equal(reader.state().running, false)
  assert.match(reader.state().error, /Device or resource busy/)
  // (stopped while it waits for the next try: no second start)
  await reader.stop()
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.equal(started.length, 1)

  // without pins nothing is started at all
  const empty = createReader({ pins: [], onEdge: () => undefined, log: quiet, spawnFn: () => assert.fail('must not start'), runFn: () => assert.fail('must not ask') })
  await empty.start()
  await empty.stop()
})

// ---------- the actions ----------

test('the outputs a press goes through: the sound cards (or the one speaker), then the Bluetooth devices', () => {
  assert.deepEqual(outputTargets({ current: 'box', devices: [], cards: [] }), ['box'])
  assert.equal(nextOutput({ current: 'box', devices: [], cards: [] }), null, 'only one: nothing to switch')
  const two = { current: 'box', devices: [{ mac: 'AA:BB:CC:DD:EE:FF', name: 'Kopfhörer' }], cards: [] }
  assert.equal(nextOutput(two), 'AA:BB:CC:DD:EE:FF')
  assert.equal(nextOutput({ ...two, current: 'AA:BB:CC:DD:EE:FF' }), 'box')
  const cards = { current: 'card:hdmi', devices: [{ mac: 'AA:BB:CC:DD:EE:FF' }], cards: [{ id: 'amp' }, { id: 'hdmi' }] }
  assert.deepEqual(outputTargets(cards), ['card:amp', 'card:hdmi', 'AA:BB:CC:DD:EE:FF'])
  assert.equal(nextOutput(cards), 'AA:BB:CC:DD:EE:FF')
  // (an output the list does not know: the first one)
  assert.equal(nextOutput({ ...cards, current: 'gone' }), 'card:amp')
  assert.deepEqual(outputTargets(null), ['box'])
  assert.deepEqual(outputTargets({ cards: 'x', devices: [{}, { mac: 7 }] }), ['box'])
})

test('playing is what the player itself calls playing', () => {
  assert.equal(isPlaying({ currentPlayer: 'spotify', pause: false }), true)
  assert.equal(isPlaying({ currentPlayer: 'spotify', pause: true }), false)
  assert.equal(isPlaying({ currentPlayer: 'mplayer', playing: true }), true)
  assert.equal(isPlaying({ currentPlayer: 'mplayer', playing: false, pause: false }), false)
  assert.equal(isPlaying({}), false)
  assert.equal(isPlaying(null), false)
})

/** The player and the server as lists of what was asked of them. */
function fakeBox({ meta = {}, outputs = { current: 'box', devices: [], cards: [] }, slow = 0 } = {}) {
  const calls = []
  const fetchFn = async (url, options = {}) => {
    calls.push(`${options.method ?? 'GET'} ${url}${options.body ? ` ${options.body}` : ''}`)
    if (slow) await new Promise((resolve) => setTimeout(resolve, slow))
    const body = url.endsWith('/local') ? meta : url.endsWith('/api/audio-output') ? outputs : { status: 'ok' }
    return { ok: true, status: 200, json: async () => body }
  }
  return { calls, fetchFn }
}
const P = 'http://127.0.0.1:5005'
const A = 'http://127.0.0.1:8200'

test('every action asks the player what the display would ask it', async () => {
  const { calls, fetchFn } = fakeBox({ meta: { currentPlayer: 'mplayer', playing: true, shuffle: false } })
  const actions = createActions({ playerUrl: P, apiUrl: A, log: quiet, fetchFn })
  for (const name of ['next', 'prev', 'replay', 'ffwd', 'rewind', 'stop', 'shutdown']) await actions.do(name)
  assert.deepEqual(calls, ['next', 'previous', 'replay', 'seek+30', 'seek-30', 'stop', 'shutoff'].map((c) => `GET ${P}/${c}?src=buttons`))
  // louder and quieter by the step that comes with the action: 1 to 10 percent, 5 without one
  calls.length = 0
  await actions.do('volUp', 3)
  await actions.do('volDown', 10)
  await actions.do('volUp')
  await actions.do('volDown', 500)
  await actions.do('volUp', 'x')
  assert.deepEqual(calls, ['+3', '-10', '+5', '-10', '+5'].map((c) => `GET ${P}/${c}?src=buttons`))
  calls.length = 0
  await actions.do('toggle')
  await actions.do('shuffle')
  assert.deepEqual(calls, [`GET ${P}/local`, `GET ${P}/pause?src=buttons`, `GET ${P}/local`, `GET ${P}/shuffleon?src=buttons`])
  // every action of the settings is one the extension can do
  const known = createActions({ playerUrl: P, apiUrl: A, log: quiet, fetchFn })
  for (const name of ACTIONS) if (name !== 'none') assert.equal(await known.do(name), true, name)
})

test('the two actions of the OLED display are routes of that extension: the address as a QR code, and the next layout', async () => {
  const { calls, fetchFn } = fakeBox({ meta: {} })
  const actions = createActions({ playerUrl: P, apiUrl: A, log: quiet, fetchFn })
  await actions.do('address')
  await actions.do('screen')
  assert.deepEqual(calls, [`POST ${A}/api/ext/oled/address`, `POST ${A}/api/ext/oled/mode`])
  assert.equal(source.ACTION_LABELS.address, '(OLED) IP-Adresse als QR-Code anzeigen')
  assert.equal(source.ACTION_LABELS.screen, 'OLED-Anzeige wechseln (Voll / Mix / Kompakt)')
})

test('the phone action is the pairing route of the phone-stream extension', async () => {
  const { calls, fetchFn } = fakeBox({ meta: {} })
  const actions = createActions({ playerUrl: P, apiUrl: A, log: quiet, fetchFn })
  assert.equal(await actions.do('phone'), true)
  assert.deepEqual(calls, [`POST ${A}/api/ext/phone/pairbox`])
  assert.equal(source.ACTION_LABELS.phone, '(Handy-Stream) Handy koppeln')
})

test('play/pause and shuffle go by what the player says; nothing playing means play', async () => {
  const paused = fakeBox({ meta: { currentPlayer: 'spotify', pause: true, shuffle: true } })
  const actions = createActions({ playerUrl: P, apiUrl: A, log: quiet, fetchFn: paused.fetchFn })
  await actions.do('toggle')
  await actions.do('shuffle')
  assert.deepEqual(paused.calls.filter((c) => !c.endsWith('/local')), [`GET ${P}/play?src=buttons`, `GET ${P}/shuffleoff?src=buttons`])
})

test('repeat goes all -> one -> off -> all by what the player says; an older player knows only on and off', async () => {
  const modes = []
  for (const meta of [{ repeatMode: 'off' }, { repeatMode: 'all' }, { repeatMode: 'one' }, { repeat: true }, { repeat: false }, null]) {
    const box = fakeBox({ meta })
    await createActions({ playerUrl: P, apiUrl: A, log: quiet, fetchFn: box.fetchFn }).do('repeat')
    modes.push(box.calls.filter((c) => !c.endsWith('/local')).map((c) => c.replace(`GET ${P}/`, '').replace('?src=buttons', ''))[0])
  }
  assert.deepEqual(modes, ['repeaton', 'repeatone', 'repeatoff', 'repeatoff', 'repeaton', 'repeaton'])
})

test('the output goes to the next one - and stays when there is only one', async () => {
  const one = fakeBox()
  await createActions({ playerUrl: P, apiUrl: A, log: quiet, fetchFn: one.fetchFn }).do('output')
  assert.deepEqual(one.calls, [`GET ${A}/api/audio-output`])
  const two = fakeBox({ outputs: { current: 'box', devices: [{ mac: 'AA:BB:CC:DD:EE:FF' }], cards: [] } })
  await createActions({ playerUrl: P, apiUrl: A, log: quiet, fetchFn: two.fetchFn }).do('output')
  assert.deepEqual(two.calls, [`GET ${A}/api/audio-output`, `POST ${A}/api/audio-output {"target":"AA:BB:CC:DD:EE:FF"}`])
})

test('an unknown action does nothing, a failing one does not stop the next, and a held button builds no queue', async () => {
  const { calls, fetchFn } = fakeBox({ slow: 15 })
  const actions = createActions({ playerUrl: P, apiUrl: A, log: quiet, fetchFn })
  for (const name of ['none', 'nope', '__proto__', 'constructor', 'toString']) assert.equal(await actions.do(name), false, name)
  assert.deepEqual(calls, [])
  // ten presses at once while the box is slow: the first few wait in line, the others are dropped
  const results = await Promise.all(Array.from({ length: 10 }, () => actions.do('volUp')))
  assert.equal(results.filter(Boolean).length, 3)
  assert.equal(calls.length, 3)
  const failing = createActions({
    playerUrl: P,
    apiUrl: A,
    log: quiet,
    fetchFn: async (url) => {
      if (url.includes('/next')) throw new Error('connection refused')
      calls.push(url)
      return { ok: true, json: async () => ({}) }
    },
  })
  calls.length = 0
  assert.equal(await failing.do('next'), true)
  assert.equal(await failing.do('prev'), true)
  assert.deepEqual(calls, [`${P}/previous?src=buttons`])
})

// ---------- from the pin to the action ----------

test('from an edge of a pin to the action: a button, a dual action button and a twin', async () => {
  const timers = clock()
  const done = []
  const events = []
  let fed = null
  const inputs = readInputs({ b1Pin: 17, b1Short: 'toggle', b3Pin: 22, b3Short: 'prev', b3Long: 'replay', b3Hold: 1, t1PinA: 5, t1PinB: 6, t1ShortA: 'prev', t1ShortB: 'next', t1ShortAB: 'toggle', t1LongA: 'volDown', t1LongB: 'volUp', t1LongBStep: 3, t1LongAB: 'output', t1Hold: 1, t1Repeat: true })
  const runtime = _test.createRuntime({
    inputs,
    timers,
    log: quiet,
    actions: { do: (name, step) => done.push(name.startsWith('vol') ? `${name} ${step}` : name) },
    onEvent: (e) => events.push(`${e.input} ${e.kind} ${e.action}`),
    makeReader: ({ pins, onEdge }) => {
      fed = { pins, onEdge }
      return { start: async () => undefined, stop: async () => undefined, kill: () => undefined, state: () => ({ running: true, pins }) }
    },
  })
  await runtime.start()
  assert.deepEqual(fed.pins, [17, 22, 5, 6])
  const press = (pin, ms) => {
    fed.onEdge(pin, true)
    timers.advance(ms)
    fed.onEdge(pin, false)
    timers.advance(DEBOUNCE_MS)
  }
  press(17, 100)
  assert.deepEqual(done, ['toggle'])
  press(22, 300)
  assert.deepEqual(done, ['toggle', 'prev'])
  press(22, 1500)
  assert.deepEqual(done, ['toggle', 'prev', 'replay'])
  // the twin: B held is louder, again and again; both short is play/pause
  done.length = 0
  press(6, DEBOUNCE_MS + 1000 + 2 * REPEAT_MS)
  assert.deepEqual(done, ['volUp 3', 'volUp 3', 'volUp 3'], 'with the step of this action')
  fed.onEdge(5, true)
  fed.onEdge(6, true)
  timers.advance(200)
  fed.onEdge(5, false)
  fed.onEdge(6, false)
  timers.advance(DEBOUNCE_MS)
  assert.equal(done.at(-1), 'toggle')
  assert.equal(events.at(-1), 'twin 1 short_ab toggle')
  // a pin that is not watched, and a bounce shorter than the debounce time: nothing
  done.length = 0
  fed.onEdge(13, true)
  fed.onEdge(17, true)
  timers.advance(5)
  fed.onEdge(17, false)
  timers.advance(1000)
  assert.deepEqual(done, [])
  await runtime.stop()
  assert.equal(timers.pending(), 0, 'stopped: no timer left')
})

// ---------- the manifest ----------

test('manifest.json is what test/manifest-source.js writes, and every action has a name in the app', () => {
  assert.equal(fs.readFileSync(source.file, 'utf8').replace(/\r\n/g, '\n'), source.text(), 'run: node extensions/buttons/test/manifest-source.js --write')
  const manifest = source.build()
  assert.deepEqual(Object.keys(source.ACTION_LABELS), ACTIONS)
  const pins = Object.entries(manifest.settings).filter(([, s]) => s.type === 'gpio')
  assert.equal(pins.length, BUTTONS + 2 * TWINS)
  for (const [, spec] of pins) assert.equal(spec.default, 0, 'no pin until the user chooses one')
  // every setting the code reads is one the manifest has, with a field in the app
  // (a name and "it was added" belong to the heading of a button, not to a field of their own)
  for (const key of Object.keys(manifest.settings)) assert.ok(manifest.ui.items.some((i) => i.key === key || i.rename === key || i.optional === key || [i.extra ?? []].flat().some((x) => x.key === key)), key)
  // every action has its volume step beside it, shown for "louder" and "quieter" only
  for (const item of manifest.ui.items.filter((i) => i.choices?.some((c) => c.value === 'volUp'))) {
    const step = item.extra.find((x) => x.when.includes('volUp'))
    assert.deepEqual(step.when, ['volUp', 'volDown'], item.key)
    assert.equal(manifest.settings[step.key].default, 5, step.key)
  }
  assert.equal(manifest.settings.volumeStep, undefined, 'no step for all of them any more')
  // every button and twin can be named; only button 1 is there from the start, the others are added
  const headings = manifest.ui.items.filter((i) => i.type === 'heading')
  assert.equal(headings.length, BUTTONS + TWINS)
  for (const h of headings) assert.equal(manifest.settings[h.rename].default, '', h.rename)
  assert.deepEqual(headings.filter((h) => h.optional === undefined).map((h) => h.rename), ['b1Name'])
  for (const h of headings.filter((x) => x.optional)) assert.equal(manifest.settings[h.optional].default, false, h.optional)
  // the defaults are a set of inputs that works once the pins are chosen
  const defaults = Object.fromEntries(Object.entries(manifest.settings).map(([k, s]) => [k, s.default]))
  let pin = 2
  for (const [key] of pins) defaults[key] = pin++
  const inputs = readInputs(defaults)
  assert.equal(inputs.buttons.length, BUTTONS)
  assert.equal(inputs.twins.length, TWINS)
  assert.deepEqual(inputs.problems, [])
})

// ---------- active high (a touch module such as the TTP223 drives its pin high while it is touched) ----------

test('active high: the pins are named, for a button and for both pins of a twin', () => {
  const s = { b1Pin: 12, b1Short: 'toggle', b1High: true, b3Pin: 22, b3Short: 'prev', t1PinA: 5, t1PinB: 6, t1ShortA: 'prev', t1High: true, t2PinA: 7, t2PinB: 8, t2ShortA: 'next' }
  const inputs = readInputs(s)
  assert.deepEqual(inputs.pins, [12, 22, 5, 6, 7, 8])
  assert.deepEqual(inputs.high, [12, 5, 6])
  // (not set: no pin is active high; a button that was left out holds no pin and says nothing)
  assert.deepEqual(readInputs({ b1Pin: 12, b1Short: 'toggle' }).high, [])
  assert.deepEqual(readInputs({ b1Pin: 12, b1Short: 'none', b1Long: 'none', b1High: true }).high, [])
})

test('active high: gpiomon asks for the pull-down when every pin is a touch module, else the pull-up', () => {
  assert.deepEqual(gpiomonArgs(2, 'gpiochip0', [12], 'pull-down'), ['--chip', 'gpiochip0', '--bias', 'pull-down', '--edges', 'both', '--format', '%o %E', '12'])
  assert.deepEqual(gpiomonArgs(1, 'gpiochip0', [12], 'pull-down'), ['--bias=pull-down', '--line-buffered', '--format=%o %e', 'gpiochip0', '12'])
  const biasOf = (settings) => {
    let bias
    _test.createRuntime({ inputs: readInputs(settings), timers: clock(), log: quiet, actions: { do: () => undefined }, makeReader: (o) => ((bias = o.bias), { start: async () => undefined, stop: async () => undefined, kill: () => undefined, state: () => ({}) }) })
    return bias
  }
  assert.equal(biasOf({ b1Pin: 12, b1Short: 'toggle', b1High: true }), 'pull-down')
  assert.equal(biasOf({ b1Pin: 12, b1Short: 'toggle', b1High: true, b2Pin: 13, b2Short: 'next' }), 'pull-up')
  assert.equal(biasOf({ b1Pin: 12, b1Short: 'toggle' }), 'pull-up')
})

test('active high: the touch is the press (rising edge) and lifting the finger ends it - so "louder" stops with the finger', async () => {
  const timers = clock()
  const done = []
  let fed = null
  const runtime = _test.createRuntime({
    inputs: readInputs({ b1Pin: 12, b1Short: 'none', b1Long: 'volUp', b1Hold: 1, b1Repeat: true, b1LongStep: 2, b1High: true }),
    timers,
    log: quiet,
    actions: { do: (name, step) => done.push(`${name} ${step}`) },
    makeReader: ({ onEdge }) => {
      fed = onEdge
      return { start: async () => undefined, stop: async () => undefined, kill: () => undefined, state: () => ({}) }
    },
  })
  await runtime.start()
  // (the reader says "pressed" for a falling edge: a touch is a rising one - false)
  fed(12, false)
  timers.advance(DEBOUNCE_MS + 1000 + REPEAT_MS)
  assert.deepEqual(done, ['volUp 2', 'volUp 2'], 'held: louder, and again')
  // (the finger goes: a falling edge)
  fed(12, true)
  timers.advance(DEBOUNCE_MS)
  const after = done.length
  timers.advance(3000)
  assert.equal(done.length, after, 'nothing more after the finger is gone')
  await runtime.stop()
})

test('active high: the switch is in the manifest for every button and twin, and needs the pin of its group', () => {
  const m = JSON.parse(fs.readFileSync(source.file, 'utf8'))
  for (const [key, dep] of [...Array.from({ length: BUTTONS }, (_, i) => [`b${i + 1}High`, `b${i + 1}Pin`]), ...Array.from({ length: TWINS }, (_, i) => [`t${i + 1}High`, `t${i + 1}PinA`])]) {
    assert.deepEqual(m.settings[key], { type: 'boolean', default: false, quiet: true }, key)
    const item = m.ui.items.find((i) => i.key === key)
    assert.equal(item?.dep, dep, key)
    assert.match(item.label, /HIGH/)
  }
})

// ---------- "Album abspielen": the albums the library gave a name ----------

const albums = require('../albums.js')
const album = (extra = {}) => ({ type: 'library', category: 'audiobook', artist: 'Bibi', title: 'Folge 1', libraryPath: 'audiobook/Bibi/Folge 1', cover: '/api/cover/x', ...extra })

test('albums: a name is given to an album, can be given to another one, and is taken away again', () => {
  const data = albums.emptyData()
  assert.deepEqual(albums.assign(data, { name: '  Rot  ', media: album(), cover: '/api/cover/x' }), { ok: true, previous: '' })
  assert.equal(albums.find(data, 'rot').name, 'Rot', 'upper and lower case do not tell names apart')
  assert.equal(albums.find(data, 'Rot').title, 'Folge 1 – Bibi')
  // the same album again: nothing changes, no question
  assert.deepEqual(albums.assign(data, { name: 'rot', media: album() }), { ok: true, previous: '' })
  // another album: only when it is said to be wanted
  const other = album({ title: 'Folge 2', libraryPath: 'audiobook/Bibi/Folge 2' })
  assert.deepEqual(albums.assign(data, { name: 'Rot', media: other }), { ok: false, error: 'exists', previous: 'Folge 1 – Bibi' })
  assert.deepEqual(albums.assign(data, { name: 'Rot', media: other, replace: true }), { ok: true, previous: 'Folge 1 – Bibi' })
  assert.equal(albums.find(data, 'Rot').media.libraryPath, 'audiobook/Bibi/Folge 2')
  assert.deepEqual(albums.forMedium(data, other).map((x) => x.name), ['Rot'])
  assert.deepEqual(albums.forMedium(data, album()), [])
  assert.deepEqual(albums.choices(data), [{ value: 'Rot', label: 'Rot – Folge 2 – Bibi' }])
  assert.equal(albums.remove(data, 'ROT'), true)
  assert.equal(albums.remove(data, 'Rot'), false)
  assert.deepEqual(albums.choices(data), [])
})

test('albums: no name, no medium that can be started, an artist or a folder, too many names', () => {
  const data = albums.emptyData()
  assert.equal(albums.assign(data, { name: ' \n\t ', media: album() }).error, 'bad_name')
  assert.equal(albums.assign(data, { name: 'A', media: { type: 'library' } }).error, 'not_startable')
  assert.equal(albums.assign(data, { name: 'A', media: { type: 'spotify', artistid: 'x' } }).error, 'not_startable', 'a whole artist of Spotify opens a list')
  assert.equal(albums.assign(data, { name: 'A', media: album({ browse: 'entries' }) }).error, 'not_startable', 'a collection is no album')
  assert.equal(albums.assign(data, { name: 'A', media: { type: 'unknown', id: 'x' } }).error, 'not_startable')
  assert.equal(albums.cleanName('x'.repeat(80)).length, albums.MAX_NAME)
  assert.equal(albums.cleanName('a\u0000b\u007fc'), 'a b c')
  for (let n = 0; n < 100; n++) assert.equal(albums.assign(data, { name: `B${n}`, media: album({ libraryPath: `a/b/${n}`, title: `T${n}` }) }).ok, true)
  assert.equal(albums.assign(data, { name: 'one more', media: album() }).error, 'full')
  // (a name that is there can still be changed when the store is full)
  assert.equal(albums.assign(data, { name: 'B1', media: album(), replace: true }).ok, true)
})

test('albums: a damaged file gives an empty store, a foreign entry is left out, the cover is a safe address', () => {
  for (const bad of [null, 'x', 5, [], {}, { items: null }, { items: 'x' }]) assert.deepEqual(albums.readData(bad), albums.emptyData())
  const data = albums.readData({ items: { a: { name: 'Gut', media: album(), cover: 'javascript:alert(1)' }, b: { name: 'Schlecht', media: { type: 'library' } }, c: { name: '', media: album() } } })
  assert.deepEqual(Object.values(data.items).map((x) => [x.name, x.cover]), [['Gut', '']])
  assert.equal(albums.sanitizeImage('http://box.local/cover/a.jpg'), '/cover/a.jpg')
  assert.equal(albums.sanitizeImage('/api/cover?x=1'), '/api/cover?x=1')
})

test('albums: the address the player is asked, as the display builds it', () => {
  assert.equal(albums.playerPathOf(album()), 'musicsearch/library/album/audiobook:Bibi:Folge%201')
  assert.equal(albums.playerPathOf({ type: 'library', category: 'music', artist: 'A B', title: 'C' }), 'musicsearch/library/album/music:A%20B:C')
  assert.equal(albums.playerPathOf({ type: 'nas', nasPath: 'a/b' }), 'musicsearch/nas/a%2Fb')
  assert.equal(albums.playerPathOf({ type: 'spotify', id: 'abc' }), 'spotify/now/spotify:album:abc:0:0')
  assert.equal(albums.playerPathOf({ type: 'spotify', playlistid: 'p1' }), 'spotify/now/spotify:playlist:p1:0:0')
  assert.equal(albums.playerPathOf({ type: 'tidal' }), null)
})

test('album action: the settings name the album for a button and for a twin', () => {
  assert.ok(ACTIONS.includes('album'))
  const inputs = readInputs({ b1Pin: 17, b1Short: 'album', b1ShortAlbum: ' Rot ', b1Long: 'album', b1LongAlbum: 'Gelb', t1PinA: 5, t1PinB: 6, t1ShortAB: 'album', t1ShortABAlbum: 'Blau', t1LongA: 'album', t1LongAAlbum: 'Grün' })
  assert.deepEqual(inputs.buttons[0].albums, { short: 'Rot', long: 'Gelb' })
  assert.equal(inputs.twins[0].albums.short_ab, 'Blau')
  assert.equal(inputs.twins[0].albums.long_a, 'Grün')
  assert.equal(inputs.twins[0].albums.short_a, '')
})

test('album action: a press hands the name of the album over - the volume steps stay for the volume', async () => {
  const timers = clock()
  const done = []
  let fed = null
  const runtime = _test.createRuntime({
    inputs: readInputs({ b1Pin: 12, b1Short: 'album', b1ShortAlbum: 'Rot', b1ShortStep: 7, b2Pin: 13, b2Short: 'volDown', b2ShortStep: 3 }),
    timers,
    log: quiet,
    actions: { do: (name, arg) => done.push(`${name} ${arg}`) },
    makeReader: ({ onEdge }) => {
      fed = onEdge
      return { start: async () => undefined, stop: async () => undefined, kill: () => undefined, state: () => ({}) }
    },
  })
  await runtime.start()
  fed(12, true)
  timers.advance(DEBOUNCE_MS + 10)
  fed(12, false)
  timers.advance(DEBOUNCE_MS + 10)
  fed(13, true)
  timers.advance(DEBOUNCE_MS + 10)
  fed(13, false)
  timers.advance(DEBOUNCE_MS + 10)
  assert.deepEqual(done, ['album Rot', 'volDown 3'])
  await runtime.stop()
})

test('album action: the action asks for the album it is given, and nothing else', async () => {
  const started = []
  const actions = createActions({ playerUrl: 'http://p', apiUrl: 'http://a', log: quiet, fetchFn: async () => ({ ok: true, json: async () => ({}) }), startAlbum: async (name) => void started.push(name) })
  assert.equal(await actions.do('album', 'Rot'), true)
  assert.deepEqual(started, ['Rot'])
  // (without the extension's own start - a test, an old caller - it does nothing and does not fail)
  assert.equal(await createActions({ playerUrl: 'http://p', apiUrl: 'http://a', log: quiet, fetchFn: async () => ({ ok: true }) }).do('album', 'Rot'), true)
})

test('album action: the manifest has the album list beside every action, the display part, and quiet settings', () => {
  const m = JSON.parse(fs.readFileSync(source.file, 'utf8'))
  assert.equal(m.display, 'display.js')
  assert.ok(m.hostApi >= 21)
  for (const [key, spec] of Object.entries(m.settings)) assert.equal(spec.quiet, true, key)
  const actionItems = m.ui.items.filter((i) => i.choices?.some((c) => c.value === 'album'))
  assert.equal(actionItems.length, BUTTONS * 2 + TWINS * 6)
  for (const item of actionItems) {
    const list = item.extra.find((x) => x.when.includes('album'))
    assert.deepEqual(list.when, ['album'], item.key)
    assert.equal(list.from, '/api/ext/buttons/names', item.key)
    assert.deepEqual(m.settings[list.key], { type: 'string', default: '', quiet: true }, list.key)
    assert.equal(list.choices, undefined, 'the choices come from the route')
  }
  assert.equal(source.ACTION_LABELS.album, 'Album abspielen mit Taster')
})

// ---------- the routes of the albums, with a host of the test's own ----------

const os = require('node:os')
const path = require('node:path')
const api = require('../api.js')

/** A host that only keeps the routes: call(method, route, body) runs one like the box does and answers { status, body }. */
function fakeHost(extra = {}) {
  const routes = new Map()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'buttons-'))
  const host = {
    dataDir: dir,
    playerUrl: 'http://player',
    apiUrl: 'http://api',
    log: quiet,
    settings: async () => ({}),
    route: (method, route, handler, options) => routes.set(`${method} ${route}`, { handler, options }),
    ...extra,
  }
  const call = async (method, route, body = {}) => {
    const entry = routes.get(`${method} ${route}`)
    assert.ok(entry, `no route ${method} ${route}`)
    let result = { status: 200, body: null }
    const res = { status: (code) => ((result.status = code), res), json: (value) => ((result.body = value), res) }
    await entry.handler({ body }, res)
    return result
  }
  return { host, call, routes, dir }
}

test('album routes: a name is given, listed for the album and for the settings, and taken away; only parents may', async () => {
  const { host, call, routes, dir } = fakeHost()
  api.activate(host)
  for (const [key, { options }] of routes) if (key !== 'get /pending') assert.equal(options?.session, true, `${key} needs the login of the parents`)
  assert.equal(routes.get('get /pending').options, undefined, 'the display asks for the start without a login')
  assert.deepEqual((await call('get', '/names')).body, { items: [] })
  assert.equal((await call('post', '/assign', { name: '', media: album() })).status, 400)
  assert.equal((await call('post', '/assign', { name: 'Rot', media: { type: 'library' } })).status, 400)
  assert.deepEqual((await call('post', '/assign', { name: 'Rot', media: album(), cover: '/api/cover/x' })).body, { ok: true, previous: '' })
  const other = album({ title: 'Folge 2', libraryPath: 'audiobook/Bibi/Folge 2' })
  const clash = await call('post', '/assign', { name: 'rot', media: other })
  assert.equal(clash.status, 409)
  assert.equal(clash.body.error, 'exists')
  assert.equal((await call('post', '/assign', { name: 'rot', media: other, replace: true })).body.previous, 'Folge 1 – Bibi')
  // (the name stays as it was typed last)
  assert.deepEqual((await call('get', '/names')).body.items.map((i) => i.value), ['rot'])
  assert.deepEqual((await call('post', '/assignedfor', { media: other })).body.items, [{ name: 'rot' }])
  assert.deepEqual((await call('post', '/assignedfor', { media: album() })).body.items, [])
  assert.deepEqual((await call('post', '/assignedfor', { media: 'x' })).body.items, [])
  // (kept in a file of the extension: a new start of the server still has it)
  const again = fakeHost({ dataDir: dir })
  api.activate(again.host)
  assert.deepEqual((await again.call('get', '/names')).body.items.map((i) => i.value), ['rot'])
  assert.equal((await call('post', '/unassign', { name: 'ROT' })).status, 200)
  assert.equal((await call('post', '/unassign', { name: 'Rot' })).status, 404)
  assert.deepEqual((await call('get', '/names')).body, { items: [] })
})

test('album start: the display gets the album once, and only while it is fresh; an unknown name starts nothing', async () => {
  const { host, call } = fakeHost()
  const { startAlbum } = api.activate(host)
  await call('post', '/assign', { name: 'Rot', media: album() })
  assert.deepEqual((await call('get', '/pending')).body, {})
  await startAlbum('Nicht da')
  assert.deepEqual((await call('get', '/pending')).body, {}, 'a name that is gone starts nothing')
  await startAlbum('rot')
  const first = (await call('get', '/pending')).body
  assert.equal(first.media.libraryPath, 'audiobook/Bibi/Folge 1')
  assert.equal(typeof first.seq, 'number')
  assert.deepEqual((await call('get', '/pending')).body, {}, 'once')
  // (a second press is a start of its own)
  await startAlbum('Rot')
  assert.ok((await call('get', '/pending')).body.seq > first.seq)
  // (the display was away: a start older than twenty seconds is not wanted any more)
  const realNow = Date.now
  await startAlbum('Rot')
  Date.now = () => realNow() + 21000
  try {
    assert.deepEqual((await call('get', '/pending')).body, {})
  } finally {
    Date.now = realNow
  }
})

test('album start: a box without the DSI display starts the album itself, through the player', async () => {
  const asked = []
  const realFetch = global.fetch
  global.fetch = async (url) => (asked.push(String(url)), { ok: true })
  try {
    const { host, call } = fakeHost({ config: () => ({ mupibox: { headless: true } }) })
    const { startAlbum } = api.activate(host)
    await call('post', '/assign', { name: 'Rot', media: album() })
    await startAlbum('Rot')
    assert.deepEqual(asked, ['http://player/current/musicsearch/library/album/audiobook:Bibi:Folge%201?src=buttons'])
    assert.deepEqual((await call('get', '/pending')).body, {}, 'nothing is left for a display')
  } finally {
    global.fetch = realFetch
  }
})

// ---------- albums that are gone from the library ----------

test('forget: the names go with their albums - one album, an entry by its id, a folder and everything below it', () => {
  const data = albums.emptyData()
  const a = album()
  const b = album({ title: 'Folge 2', libraryPath: 'audiobook/Bibi/Folge 2' })
  const c = album({ title: 'Anderes', libraryPath: 'audiobook/Bibi Blocksberg/Folge 1' })
  const feed = { type: 'rss', category: 'other', artist: 'Podcast', id: 'https://feed.test/a' }
  const nas = { type: 'nas', nasPath: '/music/A/B', title: 'B' }
  const nas2 = { type: 'nas', nasPath: '/music/A/B2', title: 'B2' }
  for (const [name, media] of [['a', a], ['b', b], ['c', c], ['feed', feed], ['nas', nas], ['nas2', nas2]]) assert.equal(albums.assign(data, { name, media }).ok, true)
  // (nothing named: nothing goes; a path that is only the start of a name does not match it)
  assert.deepEqual(albums.forget(data, {}), [])
  assert.deepEqual(albums.forget(data, { libraryPath: '' , nasPath: '' }), [])
  assert.deepEqual(albums.forget(data, { libraryPath: 'audiobook/Bibi' }).sort(), ['a', 'b'], 'the folder and what is below it, not "Bibi Blocksberg"')
  assert.deepEqual(albums.forget(data, { media: [{ ...feed, title: 'renamed' }, { type: 'library' }] }), ['feed'], 'the same entry, whatever it is called now')
  assert.deepEqual(albums.forget(data, { nasPath: '/music/A/B/' }), ['nas'])
  assert.deepEqual(albums.choices(data).map((x) => x.value), ['c', 'nas2'])
  assert.deepEqual(albums.forget(data, { media: 'x' }), [])
})

test('gone: a name is marked when a press found its album missing, and is clean again when the album is there or the name is given anew', () => {
  const data = albums.emptyData()
  albums.assign(data, { name: 'Rot', media: album() })
  assert.equal(albums.setGone(data, 'rot', false), false, 'nothing to change')
  assert.equal(albums.setGone(data, 'rot', true), true)
  assert.equal(albums.setGone(data, 'rot', true), false)
  assert.deepEqual(albums.choices(data), [{ value: 'Rot', label: 'Rot – Folge 1 – Bibi', gone: true }])
  // (it is kept in the file)
  assert.equal(albums.readData(JSON.parse(JSON.stringify(data))).items.rot.gone, true)
  assert.equal(albums.setGone(data, 'Rot', false), true)
  assert.equal(albums.choices(data)[0].gone, undefined)
  assert.equal(albums.setGone(data, 'nobody', true), false)
  albums.setGone(data, 'Rot', true)
  albums.assign(data, { name: 'Rot', media: album() })
  assert.equal(albums.choices(data)[0].gone, undefined, 'given anew')
})

test('album start: an album that is gone is not started - from the SD card, from the NAS, an entry of the library; what cannot be told is tried', async () => {
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'media-'))
  fs.mkdirSync(path.join(media, 'audiobook/Bibi/Folge 1'), { recursive: true })
  const asked = []
  let nasList = [{ nasPath: '/music/A/B' }]
  let dataList = [{ type: 'rss', id: 'https://feed.test/a' }]
  const realFetch = global.fetch
  global.fetch = async (url) => {
    asked.push(String(url))
    if (String(url).includes('/api/nas/children')) return nasList === null ? { ok: false } : { ok: true, json: async () => nasList }
    if (String(url).includes('/api/data')) return dataList === null ? { ok: false } : { ok: true, json: async () => dataList }
    return { ok: true }
  }
  try {
    const { host, call } = fakeHost({ paths: { media } })
    const { startAlbum } = api.activate(host)
    const names = {
      sd: album(),
      sdGone: album({ title: 'Weg', libraryPath: 'audiobook/Bibi/Weg' }),
      nas: { type: 'nas', nasPath: '/music/A/B', title: 'B' },
      feed: { type: 'rss', category: 'other', artist: 'P', id: 'https://feed.test/a' },
      spotify: { type: 'spotify', id: 'abc', title: 'S' },
    }
    for (const [name, m] of Object.entries(names)) assert.equal((await call('post', '/assign', { name, media: m })).status, 200)
    const started = async (name) => {
      await startAlbum(name)
      return Boolean((await call('get', '/pending')).body.media)
    }
    const goneOf = async (name) => (await call('get', '/names')).body.items.find((i) => i.value === name).gone === true
    assert.equal(await started('sd'), true)
    assert.equal(await started('sdGone'), false, 'a folder that is not on the card')
    assert.equal(await goneOf('sdGone'), true, 'and the list says so')
    assert.equal(await goneOf('sd'), false)
    assert.equal(await started('nas'), true)
    nasList = []
    assert.equal(await started('nas'), false, 'a NAS folder that its parent does not list any more')
    assert.equal(await goneOf('nas'), true)
    nasList = null
    assert.equal(await started('nas'), true, 'the NAS is away: it is tried, and the mark is gone again')
    assert.equal(await goneOf('nas'), false)
    assert.equal(await started('feed'), true)
    dataList = []
    assert.equal(await started('feed'), false, 'an entry that is not in the library any more')
    dataList = null
    assert.equal(await started('feed'), true)
    asked.length = 0
    assert.equal(await started('spotify'), true, 'a service that is asked online is not looked at')
    assert.deepEqual(asked, [])
    // (the file of the library is read the way the box serves it: the NAS parent of "/music/A/B" is "/music/A")
    assert.ok(!asked.some((u) => u.includes('nas/children')))
  } finally {
    global.fetch = realFetch
  }
})

test('forget route: the app tells what it deleted; only parents may', async () => {
  const { host, call, routes } = fakeHost()
  api.activate(host)
  assert.equal(routes.get('post /forget').options?.session, true)
  await call('post', '/assign', { name: 'a', media: album() })
  await call('post', '/assign', { name: 'b', media: album({ title: 'B', libraryPath: 'audiobook/Bibi/B' }) })
  assert.deepEqual((await call('post', '/forget', { libraryPath: 'audiobook/Bibi/B' })).body, { ok: true, removed: 1 })
  assert.deepEqual((await call('post', '/forget', { media: [album()] })).body, { ok: true, removed: 1 })
  assert.deepEqual((await call('post', '/forget', {})).body, { ok: true, removed: 0 })
  assert.deepEqual((await call('get', '/names')).body, { items: [] })
})

test('an album or switching off is done once while the button is held, even with repeat on', async () => {
  const timers = clock()
  const done = []
  let fed = null
  const inputs = readInputs({ b1Pin: 17, b1Short: 'toggle', b1Long: 'album', b1Hold: 1, b1Repeat: true, b2Pin: 22, b2Short: 'volUp', b2Hold: 1, b2Repeat: true })
  const runtime = _test.createRuntime({
    inputs,
    timers,
    log: quiet,
    actions: { do: (name) => done.push(name) },
    makeReader: ({ pins, onEdge }) => {
      fed = { pins, onEdge }
      return { start: async () => undefined, stop: async () => undefined, kill: () => undefined, state: () => ({ running: true, pins }) }
    },
  })
  await runtime.start()
  const hold = (pin, ms) => {
    fed.onEdge(pin, true)
    timers.advance(ms)
    fed.onEdge(pin, false)
    timers.advance(DEBOUNCE_MS)
  }
  hold(17, DEBOUNCE_MS + 1000 + 4 * REPEAT_MS)
  assert.deepEqual(done, ['album'])
  // (louder, held: still again and again)
  done.length = 0
  hold(22, DEBOUNCE_MS + 1000 + 2 * REPEAT_MS)
  assert.ok(done.length >= 3 && done.every((a) => a === 'volUp'), done.join())
  await runtime.stop()
})
