// node --test extensions/phone/test
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const logic = require('../logic.js')
const api = require('../api.js')

const SOURCES = `Source #1
	State: SUSPENDED
	Name: alsa_output.platform-soc_sound.stereo-fallback.monitor
	Description: Monitor of Built-in Audio
Source #7
	State: RUNNING
	Name: bluez_source.AA_BB_CC_DD_EE_FF.a2dp_source
	Description: Pixel 8
Source #8
	State: IDLE
	Name: bluez_output.11_22_33_44_55_66.1.monitor
	Description: Monitor of Headphones
`

test('finds the phone among the sources and ignores monitors', () => {
  const found = logic.parseSources(SOURCES)
  assert.equal(found.length, 1)
  assert.deepEqual(found[0], { name: 'bluez_source.AA_BB_CC_DD_EE_FF.a2dp_source', mac: 'AA:BB:CC:DD:EE:FF', description: 'Pixel 8', state: 'RUNNING' })
  assert.deepEqual(logic.parseSources(''), [])
  assert.equal(logic.parseSources('Source #3\n\tName: bluez_input.AA_BB_CC_DD_EE_FF.0\n\tState: IDLE\n')[0].mac, 'AA:BB:CC:DD:EE:FF')
})

test('reads the name and the state of a device', () => {
  const info = logic.parseInfo('Device AA:BB:CC:DD:EE:FF (public)\n\tName: Pixel\n\tAlias: Annas Handy\n\tIcon: phone\n\tPaired: yes\n\tConnected: yes\n')
  assert.deepEqual(info, { name: 'Annas Handy', icon: 'phone', connected: true, paired: true })
  assert.equal(logic.deviceName({ name: '' }, { description: 'AA-BB-CC-DD-EE-FF', mac: 'AA:BB:CC:DD:EE:FF' }), 'AA:BB:CC:DD:EE:FF')
  assert.equal(logic.deviceName({ name: '' }, { description: 'Pixel 8', mac: 'x' }), 'Pixel 8')
})

test('reads the status and the track from busctl', () => {
  assert.equal(logic.parseStatus('s "playing"\n'), 'playing')
  assert.equal(logic.parseStatus('Failed'), '')
  const track = logic.parseTrack('a{sv} 3 "Title" s "Let \\"It\\" Be" "Artist" s "The Beatles" "Duration" u 243000')
  assert.deepEqual(track, { title: 'Let "It" Be', artist: 'The Beatles', album: '' })
})

test('knows a loopback that already takes the phone, and the id of a new one', () => {
  const modules = '12\tmodule-loopback\tsource=bluez_source.AA_BB_CC_DD_EE_FF.a2dp_source sink=alsa_output.x\n'
  assert.equal(logic.hasLoopback(modules, 'bluez_source.AA_BB_CC_DD_EE_FF.a2dp_source'), true)
  assert.equal(logic.hasLoopback(modules, 'bluez_source.11_22_33_44_55_66.a2dp_source'), false)
  assert.equal(logic.parseModuleId('27\n'), 27)
  assert.equal(logic.parseModuleId('Failure: Module initialization failed'), null)
})

test('only a real MAC makes an object path', () => {
  assert.equal(logic.devicePath('aa:bb:cc:dd:ee:ff'), '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF')
  assert.equal(logic.devicePath('../../x'), null)
})

test('settings: odd values are the defaults', () => {
  assert.deepEqual(logic.readConfig(undefined), { pauseBox: true, pausePhone: true, coverLookup: true, pairMinutes: 2 })
  assert.deepEqual(logic.readConfig({ pauseBox: false, pairMinutes: 5 }), { pauseBox: false, pausePhone: true, coverLookup: true, pairMinutes: 5 })
  assert.deepEqual(logic.readConfig({ pairMinutes: 9 }), { pauseBox: true, pausePhone: true, coverLookup: true, pairMinutes: 2 })
})

test('the phone plays when the sound flows or it says so itself', () => {
  assert.equal(logic.isPhonePlaying({ state: 'RUNNING' }, ''), true)
  assert.equal(logic.isPhonePlaying({ state: 'IDLE' }, 'playing'), true)
  assert.equal(logic.isPhonePlaying({ state: 'IDLE' }, 'paused'), false)
  assert.equal(logic.isPhonePlaying({ state: 'RUNNING' }, 'paused'), false)
  assert.equal(logic.isPhonePlaying({ state: 'RUNNING' }, ''), true)
  assert.equal(logic.isPhonePlaying(undefined, 'playing'), false)
})

// ---- the API part with pretend commands -------------------------------------------------------------------------------------------

function setup({ sources = '', status = 's "playing"', player = { currentPlayer: 'mplayer', playing: false }, modules = '', queue = '', settings: initial = {}, dataDir } = {}) {
  const calls = []
  const state = { sources, status, modules, queue }
  const exec = (cmd, args, _opts, done) => {
    calls.push([cmd, ...args])
    const key = `${cmd} ${args.join(' ')}`
    let out = ''
    let fail = false
    if (key === 'pactl list sources') out = state.sources
    else if (key === 'pactl list short modules') out = state.modules
    else if (key === 'pactl list sink-inputs') out = state.sinkInputs ?? ''
    else if (cmd === 'pactl' && args[0] === 'set-sink-input-volume') (state.inputVolumes ??= []).push(`${args[1]}=${args[2]}`)
    else if (cmd === 'pactl' && args[0] === 'load-module') out = '31\n'
    else if (cmd === 'bluetoothctl' && args[0] === 'info') out = state.info?.[args[1]] ?? 'Alias: Pixel\nConnected: yes\n'
    else if (cmd === 'bluetoothctl' && args[0] === 'show') out = 'Controller 2C\n\tAlias: mupibox\n'
    else if (cmd === 'busctl' && args.includes('Status') && args.includes('Shuffle') && args.includes('get-property')) out = state.modes === undefined ? '' : `${state.status}
u ${state.position ?? 1000}
${state.modes}`
    else if (cmd === 'busctl' && args.includes('Shuffle') && args.includes('get-property')) out = state.modes ?? ''
    else if (cmd === 'busctl' && args.includes('set-property') && (args.includes('Shuffle') || args.includes('Repeat'))) state.modeSet = `${args[args.length - 3]}=${args[args.length - 1]}`
    else if (cmd === 'busctl' && args.includes('tree')) out = state.tree ?? ''
    else if (cmd === 'busctl' && args.includes('Volume') && args.includes('get-property')) out = state.phoneVolume === undefined ? '' : `q ${state.phoneVolume}`
    else if (cmd === 'busctl' && args.includes('Volume') && args.includes('set-property')) (state.phoneVolumeSet = args[args.length - 1], state.phoneKeepsVolume || (state.phoneVolume = Number(args[args.length - 1])))
    else if (cmd === 'busctl' && args.includes('Position') && args.includes('get-property')) out = state.position === undefined ? '' : `u ${state.position}`
    else if (cmd === 'busctl' && args.includes('Status')) out = state.status
    else if (cmd === 'busctl' && args.includes('Track')) out = 'a{sv} 2 "Title" s "Song" "Artist" s "Band"'
    else if (cmd === 'busctl' && args.includes('ListItems')) out = state.queue ?? ''
    else if (cmd === 'busctl' && args[1] === 'call') (state.sent ??= []).push(args.slice(5).join(' '))
    setImmediate(() => done(fail ? new Error('x') : null, out))
  }
  const fetched = []
  const fetch = async (url, options) => {
    fetched.push(String(url))
    if (options?.body) (state.bodies ??= []).push(String(options.body))
    for (const [part, answer] of state.answers ?? []) {
      if (!String(url).includes(part)) continue
      if (answer === 'fail') throw new Error('offline')
      return { ok: !answer?.status, status: answer?.status ?? 200, json: async () => answer }
    }
    const set = /\/=(\d+)/.exec(String(url))
    if (set) player.volume = Number(set[1])
    // (a step as the player takes it: up to its maximum - player.maxVolume, else 100)
    const stepped = /\/([+-]\d+)(\?|$)/.exec(String(url))
    if (stepped && typeof player.volume === 'number') player.volume = Math.max(0, Math.min(player.maxVolume ?? 100, player.volume + Number(stepped[1])))
    return { ok: true, json: async () => player }
  }
  const procs = []
  const spawn = () => {
    const proc = new EventEmitter()
    proc.written = ''
    proc.stdin = { write: (t) => (proc.written += t), end() {} }
    proc.stdout = new EventEmitter()
    proc.kill = () => proc.emit('exit')
    setImmediate(() => proc.emit('spawn'))
    procs.push(proc)
    return proc
  }
  const routes = {}
  const settings = initial
  const host = {
    playerUrl: 'http://player',
    dataDir,
    settings: () => settings,
    log: { info() {}, debug() {}, warn() {} },
    deps: { execFile: exec, fetch, spawn, now: () => state.now ?? Date.now(), resolve: async (name) => state.dns?.[name] ?? ['93.184.216.34'] },
    route: (method, sub, handler, options) => (routes[`${method} ${sub}`] = { handler, options }),
    say: async (t) => (host.said = t),
    config: () => ({ mupibox: { ttsLanguage: 'en', host: 'MuPiBox' } }),
  }
  const part = api.activate(host)
  const call = async (key, req = {}) => {
    let out
    const res = { json: (v) => (out = v), status: (c) => ((res.code = c), res) }
    await routes[key].handler({ body: {}, query: {}, headers: {}, socket: { remoteAddress: '127.0.0.1', localPort: 8200 }, ...req }, res)
    return { out, code: res.code }
  }
  return { part, call, routes, calls, fetched, state, procs, host, player }
}

test('nothing connected: no tab, no loop', async () => {
  const t = setup()
  await t.part.tick()
  assert.equal((await t.call('get /now')).out.connected, false)
  await t.part.stop()
})

test('a phone appears: connected, named, a loop is loaded, the box pauses when it plays', async () => {
  // (it comes after the start of the server: one that was there already only counts from the second pass on)
  const t = setup({ player: { currentPlayer: 'mplayer', playing: true } })
  await t.part.tick()
  t.state.sources = SOURCES
  await t.part.tick()
  const { out } = await t.call('get /now')
  assert.equal(out.connected, true)
  assert.equal(out.name, 'Pixel')
  assert.equal(out.playing, true)
  assert.equal(out.title, 'Song')
  assert.equal(out.boxName, 'mupibox')
  assert.ok(t.calls.some((c) => c[0] === 'pactl' && c[1] === 'load-module' && c[3] === 'source=bluez_source.AA_BB_CC_DD_EE_FF.a2dp_source'))
  assert.ok(t.fetched.some((u) => u.startsWith('http://player/pause')), 'the box player was paused')
  await t.part.stop()
})

test('does not pause the box when the setting is off, nor load a loop PulseAudio already made', async () => {
  const t = setup({ sources: SOURCES, player: { currentPlayer: 'mplayer', playing: true }, settings: { pauseBox: false }, modules: '9\tmodule-loopback\tsource=bluez_source.AA_BB_CC_DD_EE_FF.a2dp_source\n' })
  await t.part.tick()
  assert.ok(!t.calls.some((c) => c[1] === 'load-module'))
  assert.ok(!t.fetched.some((u) => u.includes('/pause')))
  await t.part.stop()
})

test('the phone starts while the box plays: the box pauses, even when a quick look saw the start first', async () => {
  const t = setup({ sources: SOURCES.replace('RUNNING', 'IDLE'), status: 's "paused"', player: { currentPlayer: 'mplayer', playing: true } })
  t.state.now = 1000
  t.state.modes = 's "off"' + String.fromCharCode(10) + 's "off"'
  await t.part.tick()
  t.fetched.length = 0
  // the phone starts; the display's look (/now) sees it before the pass does
  t.state.status = 's "playing"'
  t.state.sources = SOURCES
  t.state.now = 2000
  assert.equal((await t.call('get /now')).out.playing, true)
  t.state.now = 3000
  await t.part.tick()
  assert.ok(t.fetched.some((u) => u.includes('/pause')), t.fetched.join(' '))
  await t.part.stop()
})

test('the phone goes: the tab is gone and our own loop is unloaded', async () => {
  const t = setup({ sources: SOURCES })
  await t.part.tick()
  t.state.sources = ''
  await t.part.tick()
  assert.equal((await t.call('get /now')).out.connected, false)
  assert.ok(t.calls.some((c) => c[0] === 'pactl' && c[1] === 'unload-module' && c[2] === '31'))
  await t.part.stop()
})

test('a key goes to the phone over AVRCP, an unknown key does not', async () => {
  const t = setup({ sources: SOURCES })
  await t.part.tick()
  assert.equal((await t.call('post /key', { body: { key: 'next' } })).out.ok, true)
  assert.ok(t.calls.some((c) => c[0] === 'busctl' && c.includes('Next') && c.includes('/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF/player0')))
  assert.equal((await t.call('post /key', { body: { key: 'rm -rf' } })).out.ok, false)
  await t.part.stop()
})

test('pairing: opens with a no-input agent, trusts the new device, closes again', async () => {
  const t = setup()
  assert.equal(t.routes['post /pair'].options?.session, true)
  const { out } = await t.call('post /pair')
  assert.equal(out.ok, true)
  const proc = t.procs[0]
  assert.match(proc.written, /agent NoInputNoOutput/)
  assert.match(proc.written, /discoverable on/)
  assert.match(proc.written, /system-alias MuPiBox\n/)
  assert.equal(logic.visibleName('x; rm'), null)
  assert.equal((await t.call('get /now')).out.pairing, true)
  proc.stdout.emit('data', '\x1b[0;94m[CHG]\x1b[0m Device 11:22:33:44:55:66 Paired: yes\n')
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.match(proc.written, /trust 11:22:33:44:55:66/)
  proc.stdout.emit('data', '[agent] Confirm passkey 123456 (yes/no): ')
  proc.stdout.emit('data', '\n')
  assert.match(proc.written, /yes\n/)
  await t.part.stop()
  assert.match(proc.written, /discoverable off/)
  assert.equal((await t.call('get /now')).out.pairing, false)
})

test('the button of the box: only from the box itself, and it says it is ready', async () => {
  const t = setup()
  assert.equal((await t.call('post /pairbox', { socket: { remoteAddress: '192.168.1.5', localPort: 8200 } })).code, 403)
  assert.equal(t.procs.length, 0)
  assert.equal((await t.call('post /pairbox', { headers: { 'x-forwarded-for': '1.2.3.4' } })).code, 403)
  assert.equal((await t.call('post /pairbox', { socket: { remoteAddress: '127.0.0.1', localPort: 8201 } })).code, 403)
  assert.equal((await t.call('post /pairbox')).out.ok, true)
  assert.equal(t.host.said, 'Bluetooth is ready')
  await t.part.stop()
})

test('the status block says what is going on', () => {
  assert.deepEqual(logic.statusRows({ connected: false }), [{ label: 'Gerät', value: 'Kein Handy verbunden', tone: 'warn' }])
  const rows = logic.statusRows({ connected: true, name: 'Pixel', playing: true, title: 'Song', artist: 'Band' })
  assert.equal(rows[0].value, 'Pixel')
  assert.equal(rows[2].value, 'Band – Song')
  assert.equal(logic.statusRows({ pairing: true, pairingLeft: 61, boxName: 'mupibox' })[0].label, 'Koppeln')
})

test('reads the position and the length of the track', () => {
  assert.equal(logic.parsePosition('u 135870\n'), 135870)
  assert.equal(logic.parsePosition('Failed'), -1)
  assert.equal(logic.parseDuration('a{sv} 2 "Title" s "X" "Duration" u 318000'), 318000)
  assert.equal(logic.parseDuration('a{sv} 1 "Title" s "X"'), 0)
})

test('the volume keys change the volume of the box through its player', async () => {
  const t = setup({ sources: SOURCES, player: { currentPlayer: 'mplayer', playing: false, volume: 40 } })
  await t.part.tick()
  assert.equal((await t.call('get /now')).out.volume, 40)
  assert.equal((await t.call('post /key', { body: { key: 'volup' } })).out.ok, true)
  assert.ok(t.fetched.some((u) => u.startsWith('http://player/+5?src=phone')))
  assert.equal((await t.call('get /now')).out.volume, 45)
  await t.call('post /key', { body: { key: 'voldown' } })
  assert.ok(t.fetched.some((u) => u.startsWith('http://player/-5?src=phone')))
  assert.equal((await t.call('get /now')).out.volume, 40)
  await t.part.stop()
})

test('the state carries the position, the length and the cover', async () => {
  const t = setup({ sources: SOURCES })
  await t.part.tick()
  const { out } = await t.call('get /now')
  assert.equal(out.title, 'Song')
  assert.equal(typeof out.position, 'number')
  assert.equal(out.cover, '')
  await t.part.stop()
})

test('a mode changed on the phone shows with the next look, without waiting for the pass', async () => {
  const t = setup({ sources: SOURCES })
  t.state.now = 5000
  t.state.modes = 's "off"' + String.fromCharCode(10) + 's "off"'
  await t.part.tick()
  assert.equal((await t.call('get /now')).out.shuffle, 'off')
  // the phone's own button: shuffle on, paused - no pass in between, a moment later
  t.state.modes = 's "alltracks"' + String.fromCharCode(10) + 's "singletrack"'
  t.state.status = 's "paused"'
  t.state.now = 6000
  const next = (await t.call('get /now')).out
  assert.equal(next.shuffle, 'alltracks')
  assert.equal(next.repeat, 'singletrack')
  assert.equal(next.playing, false)
  await t.part.stop()
})

test('the two volumes together: the box leads at first, then whichever moved', () => {
  assert.deepEqual(logic.volumeSync(-1, 30, 48), { to: 'phone', value: 30 })
  assert.deepEqual(logic.volumeSync(-1, 30, 30), { to: '', value: 30 })
  assert.deepEqual(logic.volumeSync(30, 30, 80), { to: 'box', value: 80 })
  assert.deepEqual(logic.volumeSync(30, 55, 30), { to: 'phone', value: 55 })
  assert.deepEqual(logic.volumeSync(30, 30, 30), { to: '', value: 30 })
  // both moved: the phone wins; both at the new value already: nothing to do
  assert.deepEqual(logic.volumeSync(30, 40, 80), { to: 'box', value: 80 })
  assert.deepEqual(logic.volumeSync(30, 60, 60), { to: '', value: 60 })
  // every percent survives the 127 steps of the phone
  for (let p = 0; p <= 100; p++) assert.equal(logic.parseTransportVolume(`q ${logic.transportValue(p)}`), p)
})

test('while a page is open, box and phone volume follow each other - not otherwise', async () => {
  const tree = ['/org/bluez', '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF', '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF/fd0'].join(String.fromCharCode(10))
  const t = setup({ sources: SOURCES, player: { currentPlayer: 'mplayer', playing: false, volume: 30 } })
  Object.assign(t.state, { tree, phoneVolume: logic.transportValue(48), now: 1000 })
  await t.part.tick()
  // no page open: nothing is touched
  let shown = (await t.call('get /now')).out
  assert.equal(shown.volume, 48)
  assert.equal(shown.boxVolume, 30)
  assert.equal(t.state.phoneVolumeSet, undefined)
  // a page opens: the phone is set to the box (30 %)
  shown = (await t.call('get /now', { query: { sync: '1' } })).out
  assert.equal(shown.volume, 30)
  assert.equal(shown.boxVolume, 30)
  assert.equal(t.state.phoneVolume, logic.transportValue(30))
  // the phone's slider goes to 80 %: the box follows
  t.state.phoneVolume = logic.transportValue(80)
  t.state.now = 2000
  shown = (await t.call('get /now', { query: { sync: '1' } })).out
  assert.equal(shown.boxVolume, 80)
  assert.ok(t.fetched.some((u) => u.includes('/=80')))
  // the box goes to 55 % (its knob): the phone follows
  t.state.now = 4000
  t.player.volume = 55
  shown = (await t.call('get /now', { query: { sync: '1' } })).out
  assert.equal(t.state.phoneVolume, logic.transportValue(55))
  assert.equal(shown.volume, 55)
  // the page closes: after a few seconds nothing follows any more
  t.state.now = 20000
  t.state.phoneVolume = logic.transportValue(10)
  shown = (await t.call('get /now')).out
  assert.equal(shown.boxVolume, 55)
  assert.equal(t.state.phoneVolume, logic.transportValue(10))
  await t.part.stop()
})

test('a phone that keeps its own volume when it is set does not pull the box back to it', async () => {
  const tree = ['/org/bluez', '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF', '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF/fd0'].join(String.fromCharCode(10))
  const t = setup({ sources: SOURCES, player: { currentPlayer: 'mplayer', playing: false, volume: 30 } })
  Object.assign(t.state, { tree, phoneVolume: logic.transportValue(30), now: 1000, phoneKeepsVolume: true })
  await t.part.tick()
  await t.call('get /now', { query: { sync: '1' } })
  // the box is turned up to 50 %: the phone is asked to follow, says yes, but stays at 30 %
  t.player.volume = 50
  t.state.now = 2000
  await t.call('get /now', { query: { sync: '1' } })
  assert.equal(t.state.phoneVolumeSet, String(logic.transportValue(50)))
  t.state.now = 4000
  await t.part.tick()
  let shown = (await t.call('get /now', { query: { sync: '1' } })).out
  // the box keeps its 50 % - it was set back to the phone's 30 % before
  assert.ok(!t.fetched.some((u) => u.includes('/=30')))
  assert.equal(shown.volume, 50)
  // the keys of the page turn the box now
  t.state.now = 6000
  await t.call('post /key', { body: { key: 'volup' } })
  assert.ok(t.fetched.some((u) => /\/\+\d+(\?|$)/.test(u)))
  shown = (await t.call('get /now', { query: { sync: '1' } })).out
  assert.equal(shown.boxVolume, 55)
  // at the box's maximum the page shows what the player kept, not one step more
  t.player.maxVolume = 55
  t.state.now = 8000
  await t.call('post /key', { body: { key: 'volup' } })
  shown = (await t.call('get /now', { query: { sync: '1' } })).out
  assert.equal(shown.boxVolume, 55)
  assert.equal(shown.volume, 55)
  await t.part.stop()
})

test('the loopback is turned up by what the phone turns the sound down', async () => {
  assert.equal(logic.makeupPercent(100), 100)
  assert.equal(logic.makeupPercent(56), 150)
  assert.equal(logic.makeupPercent(70), 143)
  assert.equal(logic.makeupPercent(20), 150)
  assert.equal(logic.makeupPercent(-1), 100)
  const text = ['Sink Input #7', '	media.name = "Loopback from Other"', 'Sink Input #10', '	media.name = "Loopback from Pixel"', 'Sink Input #11', '	media.name = "mplayer"'].join(String.fromCharCode(10))
  assert.equal(logic.loopbackInput(text, 'Pixel'), 10)
  assert.equal(logic.loopbackInput(text, ''), 7)
  assert.equal(logic.loopbackInput('Sink Input #3' + String.fromCharCode(10) + '	media.name = "mplayer"', 'Pixel'), null)
  const tree = ['/org/bluez', '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF', '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF/fd0'].join(String.fromCharCode(10))
  const t = setup({ sources: SOURCES })
  Object.assign(t.state, { tree, phoneVolume: logic.transportValue(56), now: 1000, sinkInputs: 'Sink Input #10' + String.fromCharCode(10) + '	media.name = "Loopback from Pixel"' })
  await t.part.tick()
  assert.deepEqual(t.state.inputVolumes, ['10=150%'])
  // nothing changes: nothing is set again
  t.state.now = 3000
  await t.part.tick()
  assert.equal(t.state.inputVolumes.length, 1)
  // the slider moves: the loopback follows
  t.state.phoneVolume = logic.transportValue(80)
  t.state.now = 5000
  await t.part.tick()
  assert.equal(t.state.inputVolumes.at(-1), '10=125%')
  await t.part.stop()
})

test('the place goes on between two looks, and the winding keys are held down and let go', async () => {
  const t = setup({ sources: SOURCES })
  t.state.now = 10000
  t.state.position = 5000
  await t.part.tick()
  // 1.5 s later the answer has moved on by as much (the display counts on from it)
  t.state.now = 11500
  const shown = (await t.call('get /now')).out
  assert.ok(shown.position >= 6400 && shown.position <= 7000, String(shown.position))
  assert.equal((await t.call('post /key', { body: { key: 'ff' } })).out.ok, true)
  assert.equal((await t.call('post /key', { body: { key: 'windstop' } })).out.ok, true)
  assert.equal((await t.call('post /key', { body: { key: 'rew' } })).out.ok, true)
  assert.deepEqual(t.state.sent.slice(-3), ['Press y 0x49', 'Release', 'Press y 0x48'])
  await t.part.stop()
})

test('busctl text with its C escapes: umlauts, quotes, apostrophes', () => {
  const bs = String.fromCharCode(92)
  assert.equal(logic.unescapeC(`besch${bs}303${bs}274tze`), 'beschütze')
  assert.equal(logic.unescapeC(`${bs}303${bs}205${bs}303${bs}204${bs}303${bs}226${bs}303${bs}274`), 'ÅÄÖü')
  assert.equal(logic.unescapeC(`erhalt${bs}'s ${bs}"x${bs}" a${bs}${bs}b`), `erhalt's "x" a${bs}b`)
  assert.equal(logic.unescapeC(`${bs}xc3${bs}xa4 ${bs}342${bs}200${bs}223`), 'ä –')
  assert.equal(logic.unescapeC('plain ü'), 'plain ü')
  const track = logic.parseTrack(`a{sv} 2 "Title" s "Gott erhalt${bs}'s (besch${bs}303${bs}274tze)" "Artist" s "Sj${bs}303${bs}266 ${bs}303${bs}205"`)
  assert.equal(track.title, "Gott erhalt's (beschütze)")
  assert.equal(track.artist, 'Sjö Å')
})

test('every language of the display has all the texts of the page, and the box says it is ready in each', async () => {
  const d = await import('../display.js')
  const keys = Object.keys(d.TEXTS.en).sort()
  const langs = Object.keys(d.TEXTS)
  // (the 17 languages of the app: de, en, fr, es, it, nl, sv, da, nb, fi, pl, pt, tr, uk, ru, cs, el)
  assert.equal(langs.length, 17)
  for (const lang of langs) {
    assert.deepEqual(Object.keys(d.TEXTS[lang]).sort(), keys, lang)
    assert.ok(Object.values(d.TEXTS[lang]).every((text) => typeof text === 'string' && text), lang)
    assert.ok(d.TEXTS[lang].trackOf.includes('{n}') && d.TEXTS[lang].trackOf.includes('{t}'), lang)
    assert.notEqual(logic.readyText(lang), '', lang)
  }
  assert.equal(logic.readyText('fr-FR'), 'Le Bluetooth est prêt')
  assert.equal(logic.readyText('xx'), 'Bluetooth ist bereit')
})

test('a length that only the text names (Sveriges Radio Play): hours and minutes of the date line', () => {
  const line = (text) => logic.durationFromText(text)
  assert.equal(line('7 jan. 2020 • Kl 05:45 • 1:21 tim'), 81 * 60000 + 30000)
  assert.equal(line('17 dec. 2019 • Kl 12:18 • 1:02 tim'), 62 * 60000 + 30000)
  assert.equal(line('3 mars 2021 • Kl 18:03 • 58 min'), 58 * 60000 + 30000)
  assert.equal(line('1 tim 5 min'), 65 * 60000 + 30000)
  assert.equal(line('2 timmar'), 120 * 60000 + 30000)
  // the time of day is not a length; a text without one gives 0
  assert.equal(line('7 jan. 2020 • Kl 05:45'), 0)
  assert.equal(line('Eswaramoi 1992-1998'), 0)
  assert.equal(line(''), 0)
})

test('the volume line shows the box volume, and the phone slider when it differs', async () => {
  const d = await import('../display.js')
  const tx = d.textsFor('de')
  assert.equal(d.volumeText({ boxVolume: 83, volume: 48 }, tx), 'Box 83 % · Handy 48 %')
  assert.equal(d.volumeText({ boxVolume: 83, volume: 83 }, tx), '83 %')
  assert.equal(d.volumeText({ boxVolume: 83, volume: -1 }, tx), '83 %')
  assert.equal(d.volumeText({ boxVolume: -1, volume: 48 }, tx), 'Handy 48 %')
  assert.equal(d.volumeText({}, tx), '')
})

test('the display helpers: times and the position that goes on', async () => {
  const d = await import('../display.js')
  assert.equal(d.clockText(185000), '3:05')
  assert.equal(d.clockText(-1), '')
  assert.equal(d.positionNow({ position: 10000, duration: 60000, playing: true }, 2000), 12000)
  assert.equal(d.positionNow({ position: 59000, duration: 60000, playing: true }, 5000), 60000)
  assert.equal(d.positionNow({ position: 10000, duration: 60000, playing: false }, 5000), 10000)
  assert.equal(d.positionNow({ position: -1 }, 1000), -1)
  assert.equal(d.queueCount({ items: [{}, {}, {}], current: 1 }), '2 / 3')
  assert.equal(d.queueCount({ items: [{}, {}], current: -1 }), '2')
  assert.equal(d.queueCount({ items: [], current: -1 }), '')
})

const B = '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF/player0/NowPlaying/'
const QUEUE = JSON.stringify({
  type: 'a{oa{sv}}',
  data: [
    {
      [`${B}item2`]: { Metadata: { data: { Title: { data: 'Zwei' }, TrackNumber: { data: 2 } } } },
      [`${B}item1`]: { Name: { data: 'Song' }, Metadata: { data: { Title: { data: 'Song' }, Artist: { data: 'Band' }, TrackNumber: { data: 1 } } } },
      '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF/player0/Filesystem/item1': { Name: { data: 'Ordner' } },
    },
  ],
})

test('the queue of the phone: in order, only NowPlaying, the playing track found; junk gives an empty list', () => {
  const items = logic.parseQueue(QUEUE)
  assert.deepEqual(items.map((i) => i.title), ['Song', 'Zwei'])
  assert.equal(logic.currentIndex(items, { title: 'Song', artist: 'Band' }), 0)
  assert.equal(logic.currentIndex(items, { title: 'Nope' }), -1)
  assert.deepEqual(logic.parseQueue('not json'), [])
  assert.deepEqual(logic.parseQueue('{}'), [])
})

test('only an item of this device queue is played', () => {
  assert.equal(logic.isQueueItem('AA:BB:CC:DD:EE:FF', `${B}item3`), true)
  assert.equal(logic.isQueueItem('AA:BB:CC:DD:EE:FF', `${B}item3 ; x`), false)
  assert.equal(logic.isQueueItem('AA:BB:CC:DD:EE:FF', '/org/bluez/hci0/dev_11_22_33_44_55_66/player0/NowPlaying/item3'), false)
})

test('GET /queue gives the list when BlueZ can browse the phone, an empty answer when it cannot', async () => {
  const t = setup({ sources: SOURCES, queue: QUEUE })
  await t.part.tick()
  const { out } = await t.call('get /queue')
  assert.equal(out.available, true)
  assert.deepEqual(out.items.map((i) => i.title), ['Song', 'Zwei'])
  assert.equal(out.current, 0)
  assert.ok(t.calls.some((c) => c.includes('ChangeFolder') && c.includes(`${B.slice(0, -1)}`)))
  await t.part.stop()
  const none = setup({ sources: SOURCES })
  await none.part.tick()
  assert.equal((await none.call('get /queue')).out.items.length, 0)
  await none.part.stop()
})

test('a tap on a queue entry plays it on the phone - nothing else is accepted', async () => {
  const t = setup({ sources: SOURCES, queue: QUEUE })
  await t.part.tick()
  assert.equal((await t.call('post /key', { body: { item: `${B}item2` } })).out.ok, true)
  assert.ok(t.calls.some((c) => c[0] === 'busctl' && c.includes(`${B}item2`) && c.includes('Play') && c.includes('org.bluez.MediaItem1')))
  const before = t.calls.length
  assert.equal((await t.call('post /key', { body: { item: '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF/agent' } })).out.ok, false)
  assert.equal(t.calls.length, before)
  await t.part.stop()
})

test('the volume is the phone volume: it is shown as it is, the keys move it, the volume of the box stays as it is', async () => {
  const tree = ['/org/bluez', '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF', '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF/fd0'].join(String.fromCharCode(10))
  const t = setup({ sources: SOURCES, player: { currentPlayer: 'mplayer', playing: false, volume: 40 } })
  Object.assign(t.state, { tree, phoneVolume: 76, now: 1000 }) // 76 of 127 = 60 %
  await t.part.tick()
  const shown = (await t.call('get /now')).out
  assert.equal(shown.volume, 60)
  assert.equal(shown.boxVolume, 40)
  // a key moves the phone's slider by 5 % (6 of 127), nothing is asked of the box's player
  assert.equal((await t.call('post /key', { body: { key: 'volup' } })).out.ok, true)
  assert.equal(t.state.phoneVolumeSet, String(logic.transportValue(65)))
  assert.ok(!t.fetched.some((u) => /^http:\/\/player\/[+=-]/.test(u)))
  // the phone's slider moved by itself: the next look shows it, and the box's volume is left alone
  t.state.phoneVolume = 25
  t.state.now = 9000
  assert.equal((await t.call('get /now')).out.volume, 20)
  assert.ok(!t.fetched.some((u) => u.includes('/=')))
  await t.part.stop()
})

test('a phone without a volume of its own: the keys change the volume of the box as before', async () => {
  const t = setup({ sources: SOURCES, player: { currentPlayer: 'mplayer', playing: false, volume: 40 } })
  await t.part.tick()
  assert.equal((await t.call('get /now')).out.volume, 40)
  await t.call('post /key', { body: { key: 'volup' } })
  assert.ok(t.fetched.some((u) => u.startsWith('http://player/+5?src=phone')))
  await t.part.stop()
})

test('the volume helpers: the value of the stream, its path, percent to AVRCP', () => {
  assert.equal(logic.parseTransportVolume('q 127'), 100)
  assert.equal(logic.parseTransportVolume('q 300'), -1)
  assert.equal(logic.transportValue(100), 127)
  assert.equal(logic.transportPath(['/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF/fd0', '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF/fd0/x'].join(String.fromCharCode(10)), 'aa:bb:cc:dd:ee:ff'), '/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF/fd0')
  assert.equal(logic.transportPath('', 'AA:BB:CC:DD:EE:FF'), null)
})


test('an album of the box starts while the phone plays: the phone is paused - not when the box was playing already, not with the setting off', async () => {
  const player = { currentPlayer: 'mplayer', playing: false }
  const t = setup({ sources: SOURCES, player })
  await t.part.tick()
  const paused = () => t.calls.filter((c) => c.includes('Pause')).length
  assert.equal(paused(), 0)
  player.playing = true
  await t.part.tick()
  assert.equal(paused(), 1)
  // (the box goes on playing: nothing more is sent)
  await t.part.tick()
  assert.equal(paused(), 1)
  await t.part.stop()

  // seen by the half-second look, before the next pass: the phone is paused at once, and the pass after it sends nothing more
  const quickPlayer = { currentPlayer: 'mplayer', playing: false }
  const quick = setup({ sources: SOURCES, player: quickPlayer })
  await quick.part.tick()
  quickPlayer.currentPlayer = 'spotify'
  quickPlayer.pause = false
  await quick.part.watchBox()
  assert.equal(quick.calls.filter((c) => c.includes('Pause')).length, 1)
  await quick.part.watchBox()
  await quick.part.tick()
  assert.equal(quick.calls.filter((c) => c.includes('Pause')).length, 1)
  // (nor is the box paused by it: the phone did not start)
  assert.ok(!quick.fetched.some((u) => /\/pause(\?|$)/.test(u)))
  await quick.part.stop()

  const already = setup({ sources: SOURCES, player: { currentPlayer: 'mplayer', playing: true }, settings: { pauseBox: false } })
  await already.part.tick()
  await already.part.tick()
  assert.equal(already.calls.filter((c) => c.includes('Pause')).length, 0)
  await already.part.stop()

  const offPlayer = { currentPlayer: 'mplayer', playing: false }
  const off = setup({ sources: SOURCES, player: offPlayer, settings: { pausePhone: false } })
  await off.part.tick()
  offPlayer.playing = true
  await off.part.tick()
  assert.equal(off.calls.filter((c) => c.includes('Pause')).length, 0)
  await off.part.stop()
})

test('shuffle and repeat of the phone: shown, and changed with the keys', async () => {
  const t = setup({ sources: SOURCES })
  t.state.modes = 's "off"' + String.fromCharCode(10) + 's "alltracks"'
  await t.part.tick()
  const shown = (await t.call('get /now')).out
  assert.equal(shown.shuffle, 'off')
  assert.equal(shown.repeat, 'alltracks')
  assert.equal((await t.call('post /key', { body: { key: 'shuffle' } })).out.ok, true)
  assert.equal(t.state.modeSet, 'Shuffle=alltracks')
  assert.equal((await t.call('get /now')).out.shuffle, 'alltracks')
  // repeat goes all -> one -> off
  assert.equal((await t.call('post /key', { body: { key: 'repeat' } })).out.ok, true)
  assert.equal(t.state.modeSet, 'Repeat=singletrack')
  await t.part.stop()
  // a phone that does not tell its modes has none to change
  const bare = setup({ sources: SOURCES })
  await bare.part.tick()
  assert.equal((await bare.call('post /key', { body: { key: 'shuffle' } })).out.ok, false)
  assert.equal((await bare.call('get /now')).out.shuffle, '')
  await bare.part.stop()
})

test('the modes in the words of the player page', async () => {
  const d = await import('../display.js')
  assert.equal(d.shuffleOn({ shuffle: 'alltracks' }), true)
  assert.equal(d.shuffleOn({ shuffle: 'off' }), false)
  assert.equal(d.shuffleOn({}), false)
  assert.equal(d.repeatMode({ repeat: 'singletrack' }), 'one')
  assert.equal(d.repeatMode({ repeat: 'alltracks' }), 'all')
  assert.equal(d.repeatMode({ repeat: 'off' }), 'off')
  assert.equal(logic.nextRepeat('off'), 'alltracks')
  assert.equal(logic.nextRepeat('alltracks'), 'singletrack')
  assert.equal(logic.nextRepeat('singletrack'), 'off')
  assert.equal(logic.nextShuffle('alltracks'), 'off')
  assert.deepEqual(logic.parseModes('junk'), { shuffle: '', repeat: '' })
})

// ---- the sources of the cover (covers.js) ---------------------------------------------------------------------------------------

const covers = require('../covers.js')

const ITUNES = { results: [{ artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/x/y/100x100bb.jpg' }] }
const SR_EPISODES = {
  hits: [
    { document: { title: 'Ett annat avsnitt' + String.fromCharCode(10), imageUrl: 'https://static-cdn.sr.se/images/1/a.jpg' } },
    { document: { title: 'Molly Sandén – Längtar efter nästa steg' + String.fromCharCode(10), imageUrl: 'https://static-cdn.sr.se/images/5177/4d3f55f4-d62a-48d4-b4b0-ccbff060957f.jpg' } },
  ],
}
const SR_PROGRAMS = {
  programs: [
    { name: 'Lundströms Bokradio', programimage: 'https://static-cdn.sr.se/images/1/a.jpg?preset=api-default-square' },
    { name: 'Radio', programimage: 'https://static-cdn.sr.se/images/1/short.jpg' },
    { name: 'Bokpodden i P1', programimage: 'https://evil.example/x.jpg' },
  ],
}
const SR_CHANNELS = { channels: [{ name: 'P3', image: 'https://static-cdn.sr.se/images/3/p3.jpg?preset=api-default-square' }] }
const ARD = {
  data: {
    search: {
      programSets: {
        nodes: [
          { title: 'Kant für Eilige', image: { url: 'https://api.ardmediathek.de/image-service/images/urn:ard:image:1?w={width}' } },
          { title: 'Katharina Thalbach liest "Sofies Welt"', image: { url: 'https://api.ardmediathek.de/image-service/images/urn:ard:image:2?w={width}&ch=ab' } },
          { title: 'Elsewhere', image: { url: 'https://evil.example/x.png' } },
        ],
      },
    },
  },
}

test('the placeholders of a question: first non-empty, joined, safe for an address, nothing to ask when empty', () => {
  const track = { artist: 'Hubert von Goisern', album: '', title: 'Heast as net & so' }
  assert.equal(covers.fill('q={title}', track, true), 'q=Heast%20as%20net%20%26%20so')
  assert.equal(covers.fill('{album|title}', track, false), 'Heast as net & so')
  assert.equal(covers.fill('{artist+album|title}', track, false), 'Hubert von Goisern Heast as net & so')
  assert.equal(covers.fill('{album}', track, false), null)
  assert.equal(covers.fill('no placeholder, { search(query: $q) { x } }', track, false), 'no placeholder, { search(query: $q) { x } }')
  assert.equal(covers.fill('{title}', { title: 'x'.repeat(300) }, false).length, 120)
  assert.deepEqual(covers.fillBody({ q: '{artist}', n: 5, list: ['{title}'] }, track), { q: 'Hubert von Goisern', n: 5, list: ['Heast as net & so'] })
  assert.equal(covers.fillBody({ q: '{album}' }, track), null)
})

test('a path into the answer: names and places in lists', () => {
  const json = { a: { b: [{ c: 'x' }, { c: 'y' }] }, n: null }
  assert.equal(covers.getPath(json, 'a.b.1.c'), 'y')
  assert.equal(covers.getPath(json, 'a.b.5.c'), undefined)
  assert.equal(covers.getPath(json, 'n.x'), undefined)
  assert.equal(covers.getPath(json, ''), json)
})

test('the picture in an answer: the path, the allowed address, the name of the entry', () => {
  const [itunes, sr, ard] = covers.SOURCES
  // Apple: the first entry, a bigger size, only Apple's picture server
  assert.equal(covers.pickCover(itunes.steps[0], ITUNES, {}), 'https://is1-ssl.mzstatic.com/image/thumb/x/y/600x600bb.jpg')
  assert.equal(covers.pickCover(itunes.steps[0], { results: [{ artworkUrl100: 'https://evil.example/100x100bb.jpg' }] }, {}), '')
  assert.equal(covers.pickCover(itunes.steps[0], { results: [] }, {}), '')
  assert.equal(covers.pickCover(itunes.steps[0], { other: 1 }, {}), '')
  // SR episode: the title must be the phone's, the picture comes as 600 x 600
  const track = { title: 'Molly Sandén – Längtar efter nästa steg', artist: '17 dec. 2019 • Kl 12:18 • 1:02 tim', album: '17 dec. 2019 • Kl 12:18 • 1:02 tim' }
  assert.equal(covers.pickCover(sr.steps[0], SR_EPISODES, track), 'https://image-api.sr.se/v1/static/AA/5177/4d3f55f4-d62a-48d4-b4b0-ccbff060957f.jpg?w=600&h=600&q=75')
  assert.equal(covers.pickCover(sr.steps[0], SR_EPISODES, { title: 'Hej' }), '')
  assert.equal(covers.pickCover(sr.steps[0], { hits: [{ document: { title: 'x', imageUrl: 'https://evil.example/images/1/a.jpg' } }] }, { title: 'x' }), '')
  // SR programmes and channels: equal, or (from six letters on) part of the text; the longest name wins
  const part = sr.steps[1]
  assert.equal(covers.pickCover(part, SR_PROGRAMS, { artist: 'Sveriges Radio', album: 'Lundströms Bokradio', title: 'Avsnitt 4' }), 'https://static-cdn.sr.se/images/1/a.jpg?preset=api-default-square')
  assert.equal(covers.pickCover(part, SR_PROGRAMS, { artist: 'Lundströms Bokradio – Avsnitt 4', title: 'x' }), 'https://static-cdn.sr.se/images/1/a.jpg?preset=api-default-square')
  assert.equal(covers.pickCover(sr.steps[2], SR_CHANNELS, { artist: 'P3', title: 'Musik' }), 'https://static-cdn.sr.se/images/3/p3.jpg?preset=api-default-square')
  assert.equal(covers.pickCover(part, SR_PROGRAMS, { artist: 'Radio Nova', title: 'P3 Guld i P3' }), '')
  assert.equal(covers.pickCover(part, SR_PROGRAMS, { album: 'Bokpodden i P1' }), '')
  // ARD: one contains the other; only the ARD's picture server
  const ardTrack = { artist: 'Katharina Thalbach liest "Sofies Welt"', title: 'Folge 3 (3/21)', album: '' }
  assert.equal(covers.pickCover(ard.steps[0], ARD, ardTrack), 'https://api.ardmediathek.de/image-service/images/urn:ard:image:2?w=600&ch=ab')
  assert.equal(covers.pickCover(ard.steps[0], ARD, { artist: 'Someone else' }), '')
  assert.equal(covers.pickCover(ard.steps[0], ARD, { artist: 'Elsewhere' }), '')
})

test('a step without a list: the answer is one entry, or the list itself', () => {
  const step = { image: 'data.0.cover.url', allow: /^https:\/\/pics\.example\//i }
  assert.equal(covers.pickCover(step, { data: [{ cover: { url: 'https://pics.example/a.jpg' } }] }, {}), 'https://pics.example/a.jpg')
  assert.equal(covers.pickCover({ ...step, image: 'url' }, [{ url: 'https://pics.example/b.jpg' }, { url: 'https://pics.example/c.jpg' }], {}), 'https://pics.example/b.jpg')
  assert.equal(covers.pickCover(step, 'text', {}), '')
  assert.equal(covers.pickCover(step, null, {}), '')
})

test('which sources are asked, in which order', () => {
  assert.deepEqual(covers.sourceOrder({}), ['itunes', 'sr', 'ard'])
  assert.deepEqual(covers.sourceOrder({ coverOrder: 'ard,itunes,sr' }), ['ard', 'itunes', 'sr'])
  // a name that is no source is ignored, a source that is not named comes last, a double counts once
  assert.deepEqual(covers.sourceOrder({ coverOrder: 'sr,nothing,sr' }), ['sr', 'itunes', 'ard'])
  assert.deepEqual(covers.sourceOrder({ coverOrder: 'ard,sr,itunes', coverSr: false }), ['ard', 'itunes'])
  assert.deepEqual(covers.sourceOrder({ coverItunes: false, coverSr: false, coverArd: false }), [])
})

test('the finder asks the sources one after the other, the first picture wins, a list is kept for a day', async () => {
  const asked = []
  const answers = [
    ['itunes.apple.com', { results: [] }],
    ['web-api.sr.se', { hits: [] }],
    ['programs/index', SR_PROGRAMS],
    ['channels', SR_CHANNELS],
    ['ardaudiothek', ARD],
  ]
  let now = 1000
  const request = async (url, options) => {
    asked.push(String(url))
    const answer = answers.find(([part]) => String(url).includes(part))?.[1]
    return { ok: Boolean(answer), status: answer ? 200 : 404, json: async () => answer, options }
  }
  const traced = []
  const finder = covers.createCoverFinder({ request, clock: () => now, trace: (line) => traced.push(line) })
  const found = await finder.find({ artist: 'Sveriges Radio', album: 'Lundströms Bokradio', title: 'Avsnitt 4' }, ['itunes', 'sr', 'ard'])
  assert.equal(found, 'https://static-cdn.sr.se/images/1/a.jpg?preset=api-default-square')
  assert.equal(asked.length, 3) // Apple, the episode search, the programme list - the ARD is not asked any more
  assert.ok(traced.some((line) => line.startsWith('sr: picture ')))
  // the second track: the list of the programmes comes from the day before, only the questions about the track are asked
  asked.length = 0
  await finder.find({ artist: 'x', album: 'y', title: 'z' }, ['sr'])
  assert.ok(!asked.some((url) => url.includes('programs/index')), asked.join(' '))
  now += 25 * 3600000
  await finder.find({ artist: 'x', album: 'y', title: 'z' }, ['sr'])
  assert.ok(asked.some((url) => url.includes('programs/index')))
  // the ARD question: a POST with the show as the search text
  let body = ''
  const post = covers.createCoverFinder({ request: async (_url, options) => ((body = options.body), { ok: true, json: async () => ARD }) })
  assert.equal(await post.find({ artist: 'Katharina Thalbach liest "Sofies Welt"', title: 'Folge 3' }, ['ard']), 'https://api.ardmediathek.de/image-service/images/urn:ard:image:2?w=600&ch=ab')
  assert.equal(JSON.parse(body).variables.q, 'Katharina Thalbach liest "Sofies Welt"')
  // a source that has nothing to ask (no title, no album, no artist) is skipped
  asked.length = 0
  assert.equal(await finder.find({}, ['itunes', 'sr', 'ard']), '')
  assert.deepEqual(asked, [])
})

test('the finder says null when not one source could be reached, and an empty answer when they know nothing', async () => {
  const offline = covers.createCoverFinder({ request: async () => { throw new Error('offline') } })
  assert.equal(await offline.find({ artist: 'a', title: 'b' }, ['itunes', 'ard']), null)
  const errors = covers.createCoverFinder({ request: async () => ({ ok: false, status: 500, json: async () => ({}) }) })
  assert.equal(await errors.find({ artist: 'a', title: 'b' }, ['itunes']), null)
  const empty = covers.createCoverFinder({ request: async () => ({ ok: true, status: 200, json: async () => ({ results: [] }) }) })
  assert.equal(await empty.find({ artist: 'a', title: 'b' }, ['itunes']), '')
  assert.equal(await empty.find({ artist: 'a', title: 'b' }, []), '')
})

test('the box asks the sources of the settings in their order, and again when they change', async () => {
  const order = (settings) => {
    const t = setup({ sources: SOURCES, settings })
    t.state.answers = [['itunes.apple.com', { results: [] }], ['web-api.sr.se', { hits: [] }], ['api.sr.se', { programs: [], channels: [] }], ['ardaudiothek', { data: {} }]]
    return t
  }
  const all = order({})
  await all.part.tick()
  await new Promise((resolve) => setTimeout(resolve, 50))
  const hosts = (t) => t.fetched.filter((u) => /^https:/.test(u)).map((u) => new URL(u).hostname)
  assert.deepEqual([...new Set(hosts(all))], ['itunes.apple.com', 'web-api.sr.se', 'api.sr.se', 'api.ardaudiothek.de'])
  await all.part.stop()
  const reversed = order({ coverOrder: 'ard,itunes', coverSr: false })
  await reversed.part.tick()
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual([...new Set(hosts(reversed))], ['api.ardaudiothek.de', 'itunes.apple.com'])
  await reversed.part.stop()
  const off = order({ coverLookup: false })
  await off.part.tick()
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(hosts(off), [])
  await off.part.stop()
  // a picture that is found goes into the state
  const found = order({})
  found.state.answers.unshift(['itunes.apple.com', ITUNES])
  await found.part.tick()
  await new Promise((resolve) => setTimeout(resolve, 50))
  await found.part.tick()
  assert.equal((await found.call('get /now')).out.cover, 'https://is1-ssl.mzstatic.com/image/thumb/x/y/600x600bb.jpg')
  await found.part.stop()
})

// ---- the user's own cover sources -----------------------------------------------------------------------------------------------

const ROW = { name: 'BR', url: 'https://api.example-br.de/search?q={artist|album|title}', image: 'items.0.cover.url', host: 'img.example-br.de' }

test('an own source: what is a source, what is not, which field is wrong', () => {
  const built = covers.buildCustom(ROW, 0)
  assert.equal(built.source.id, 'custom1')
  assert.equal(built.source.label, 'BR')
  const step = built.source.steps[0]
  assert.equal(step.custom, true)
  assert.equal(step.image, 'items.0.cover.url')
  assert.equal(step.items, '')
  // the picture server is a plain name, turned into the rule: https and exactly this server
  assert.ok(step.allow.test('https://img.example-br.de/a.jpg'))
  assert.ok(!step.allow.test('http://img.example-br.de/a.jpg'))
  assert.ok(!step.allow.test('https://img.example-br.de.evil.example/a.jpg'))
  assert.ok(!step.allow.test('https://evil.example/https://img.example-br.de/a.jpg'))
  assert.ok(!step.allow.test('https://imgXexample-br.de/a.jpg'))
  assert.ok(covers.buildCustom({ ...ROW, host: '*.example-br.de' }).source.steps[0].allow.test('https://a.b.example-br.de/x.jpg'))
  assert.ok(!covers.buildCustom({ ...ROW, host: '*.example-br.de' }).source.steps[0].allow.test('https://example-br.de/x.jpg'))
  assert.deepEqual(covers.buildCustom({}), { empty: true })
  assert.deepEqual(covers.buildCustom({ name: '  ', url: ' ' }), { empty: true })
  const wrong = (patch) => covers.buildCustom({ ...ROW, ...patch }).error
  assert.equal(wrong({ name: '' }), 'name')
  assert.equal(wrong({ name: 'x'.repeat(41) }), 'name')
  for (const url of ['http://api.example-br.de/{title}', 'https://192.168.1.1/{title}', 'https://[::1]/{title}', 'https://localhost/{title}', 'https://nas.local/{title}', 'https://api.example-br.de:8080/{title}', 'https://user:pw@api.example-br.de/{title}', 'https://{title}.example-br.de/x', 'ftp://api.example-br.de/{title}', 'https://api.example-br.de/ {title}', `https://api.example-br.de/${'a'.repeat(200)}{title}`]) assert.equal(wrong({ url }), 'url', url)
  for (const url of ['https://api.example-br.de/search', 'https://api.example-br.de/{foo}', 'https://api.example-br.de/{title', 'https://api.example-br.de/{title}{']) assert.equal(wrong({ url }), 'placeholder', url)
  assert.equal(wrong({ image: '' }), 'image')
  assert.equal(wrong({ image: 'a[0]' }), 'image')
  assert.equal(wrong({ image: '../x' }), 'image')
  for (const host of ['', '10.0.0.1', 'nas.local', 'localhost', 'a', 'https://img.example-br.de', 'img.example-br.de/x', '*.com.']) assert.equal(wrong({ host }), 'host', host)
  // one own source: a second row of an old file is not read
  assert.deepEqual(covers.buildAllCustom([ROW, { ...ROW, name: '' }]).sources.map((source) => source.id), ['custom1'])
  assert.deepEqual(covers.buildAllCustom([ROW, { ...ROW, name: '' }]).problems, [])
  assert.deepEqual(covers.buildAllCustom([{ ...ROW, name: '' }]).problems, [{ row: 1, error: 'name' }])
  assert.deepEqual(covers.buildAllCustom([{}]), { sources: [], problems: [] })
})

test('which addresses count as the internet', () => {
  for (const ok of ['8.8.8.8', '93.184.216.34', '2606:4700::1111', '::ffff:8.8.8.8']) assert.equal(covers.isPublicAddress(ok), true, ok)
  for (const no of ['0.0.0.0', '10.1.1.1', '127.0.0.1', '169.254.1.1', '172.16.0.1', '172.31.255.255', '192.168.1.5', '100.64.0.1', '198.18.0.1', '224.0.0.1', '255.255.255.255', '::', '::1', 'fe80::1', 'fd00::1', 'fc00::1', 'ff02::1', '::ffff:10.0.0.1', '1.2.3.999', 'nonsense', '']) assert.equal(covers.isPublicAddress(no), false, no)
  assert.equal(covers.publicHostName('img.example-br.de'), true)
  for (const no of ['example', 'x.local', 'x.lan', 'localhost', '10.0.0.1', 'a_b.de', '-a.de', 'a.de.', 'IMG EXAMPLE.de']) assert.equal(covers.publicHostName(no), false, no)
})

test('the own sources take their place in the order, an empty row is no source', () => {
  assert.deepEqual(covers.sourceOrder({}, ['custom1']), ['itunes', 'sr', 'ard', 'custom1'])
  assert.deepEqual(covers.sourceOrder({ coverOrder: 'custom1,ard,itunes,sr' }, ['custom1']), ['custom1', 'ard', 'itunes', 'sr'])
  // (a name of an old order that is no source any more is ignored)
  assert.deepEqual(covers.sourceOrder({ coverOrder: 'custom3,custom2' }, ['custom1']), ['itunes', 'sr', 'ard', 'custom1'])
  assert.deepEqual(covers.sourceOrder({ coverOrder: 'custom1' }, []), ['itunes', 'sr', 'ard'])
  assert.deepEqual(covers.sourceOrder({ coverItunes: false, coverSr: false, coverArd: false }, ['custom1']), ['custom1'])
})

test('the finder asks an own source: only a public address, no redirect, the picture only from its server', async () => {
  const source = covers.buildCustom(ROW).source
  const answer = { items: [{ name: 'Radiowissen', cover: { url: 'https://img.example-br.de/a.jpg' } }] }
  const asked = []
  const request = async (url, options) => (asked.push([String(url), options]), { ok: true, status: 200, json: async () => answer })
  let looked = []
  const finder = covers.createCoverFinder({ request, extra: () => [source], resolve: async (name) => (looked.push(name), ['93.184.216.34']) })
  assert.equal(await finder.find({ artist: 'radioWissen' }, ['custom1']), 'https://img.example-br.de/a.jpg')
  assert.equal(asked[0][0], 'https://api.example-br.de/search?q=radioWissen')
  assert.equal(asked[0][1].redirect, 'manual')
  assert.deepEqual(looked, ['api.example-br.de'])
  // the name leads into the home network: nothing is asked
  asked.length = 0
  const inside = covers.createCoverFinder({ request, extra: () => [source], resolve: async () => ['192.168.1.10'] })
  assert.equal(await inside.find({ artist: 'radioWissen' }, ['custom1']), '')
  const mixed = covers.createCoverFinder({ request, extra: () => [source], resolve: async () => ['93.184.216.34', '10.0.0.5'] })
  assert.equal(await mixed.find({ artist: 'radioWissen' }, ['custom1']), '')
  const none = covers.createCoverFinder({ request, extra: () => [source], resolve: async () => [] })
  assert.equal(await none.find({ artist: 'radioWissen' }, ['custom1']), null)
  assert.deepEqual(asked, [])
  // a picture from another server is never taken
  const evil = { items: [{ cover: { url: 'https://evil.example/x.jpg' } }] }
  const other = covers.createCoverFinder({ request: async () => ({ ok: true, status: 200, json: async () => evil }), extra: () => [source], resolve: async () => ['93.184.216.34'] })
  assert.equal(await other.find({ artist: 'radioWissen' }, ['custom1']), '')
  // a path that leads nowhere
  const nowhere = covers.createCoverFinder({ request: async () => ({ ok: true, status: 200, json: async () => ({ items: [] }) }), extra: () => [source], resolve: async () => ['93.184.216.34'] })
  assert.equal(await nowhere.find({ artist: 'radioWissen' }, ['custom1']), '')
  // an answer that announces more than 2 MB is not read
  const big = covers.createCoverFinder({ request: async () => ({ ok: true, status: 200, headers: { get: () => '5000000' }, json: async () => answer }), extra: () => [source], resolve: async () => ['93.184.216.34'] })
  assert.equal(await big.find({ artist: 'radioWissen' }, ['custom1']), null)
  // a built-in source is not led through the check (and may follow what its server says)
  asked.length = 0
  const builtIn = covers.createCoverFinder({ request: async (url, options) => (asked.push(options), { ok: true, status: 200, json: async () => ITUNES }), resolve: async () => [] })
  assert.ok(await builtIn.find({ artist: 'a', title: 'b' }, ['itunes']))
  assert.equal(asked[0].redirect, undefined)
})

test('the own source of the card: form, saving, a wrong entry, a restart', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'phone-covers-'))
  const t = setup({ sources: SOURCES, dataDir: dir })
  assert.equal(t.routes['get /coverform'].options.session, true)
  assert.equal(t.routes['post /coversave'].options.session, true)
  const form = (await t.call('get /coverform')).out
  // four fields
  assert.deepEqual(form.fields.map((f) => f.key), ['name', 'url', 'image', 'host'])
  assert.deepEqual(form.fields.map((f) => f.label), ['Name', 'Adresse', 'Pfad zum Bild', 'Server der Bilder'])
  assert.ok(form.fields.every((f) => f.type === 'text' && f.value === ''))
  const values = (row) => row
  // a wrong entry: nothing is saved, the message says what is wrong
  const bad = (await t.call('post /coversave', { body: { values: values({ ...ROW, url: 'http://api.example-br.de/{title}' }) } })).out
  assert.equal(bad.ok, false)
  assert.match(bad.message, /https:\/\//)
  assert.equal(fs.existsSync(path.join(dir, 'cover-sources.json')), false)
  // a good one: saved, asked at once (after Apple: nothing there)
  t.state.answers = [['itunes.apple.com', { results: [] }], ['web-api.sr.se', { hits: [] }], ['api.sr.se', { programs: [], channels: [] }], ['ardaudiothek', { data: {} }], ['api.example-br.de', { items: [{ cover: { url: 'https://img.example-br.de/s.jpg' } }] }]]
  const saved = (await t.call('post /coversave', { body: { values: values(ROW) } })).out
  assert.deepEqual(saved, { ok: true, message: 'Gespeichert.' })
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, 'cover-sources.json'), 'utf8'))[0].name, 'BR')
  await t.part.tick()
  await new Promise((resolve) => setTimeout(resolve, 50))
  await t.part.tick()
  assert.equal((await t.call('get /now')).out.cover, 'https://img.example-br.de/s.jpg')
  assert.ok(t.fetched.some((url) => url.startsWith('https://api.example-br.de/search?q=')))
  assert.equal((await t.call('get /coverform')).out.fields[0].value, 'BR')
  await t.part.stop()
  // the next start reads the file again; the source can be put first
  const again = setup({ sources: SOURCES, dataDir: dir, settings: { coverOrder: 'custom1,itunes,sr,ard' } })
  again.state.answers = [['api.example-br.de', { items: [{ cover: { url: 'https://img.example-br.de/s.jpg' } }] }]]
  await again.part.tick()
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.match(again.fetched.find((url) => /^https:/.test(url)), /^https:\/\/api\.example-br\.de\//)
  await again.part.stop()
  // a name that leads into the home network is never asked
  const home = setup({ sources: SOURCES, dataDir: dir, settings: { coverOrder: 'custom1,itunes,sr,ard' } })
  home.state.dns = { 'api.example-br.de': ['192.168.1.1'] }
  home.state.answers = [['itunes.apple.com', { results: [] }], ['web-api.sr.se', { hits: [] }], ['api.sr.se', { programs: [], channels: [] }], ['ardaudiothek', { data: {} }]]
  await home.part.tick()
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.ok(!home.fetched.some((url) => url.includes('example-br')))
  await home.part.stop()
  fs.rmSync(dir, { recursive: true, force: true })
})

test('review: a key named like a member of the language is no key, a path reads only own members', async () => {
  const t = setup({ sources: SOURCES })
  await t.part.tick()
  for (const key of ['constructor', 'toString', '__proto__', 'hasOwnProperty']) assert.equal((await t.call('post /key', { body: { key } })).out.ok, false)
  assert.ok(!t.calls.some((c) => c[0] === 'busctl' && c.some((part) => typeof part !== 'string')))
  assert.equal(covers.getPath({ a: { b: 1 } }, 'a.constructor.name'), undefined)
  assert.equal(covers.getPath({ a: [{ b: 1 }] }, 'a.0.b'), 1)
  assert.equal(covers.getPath({}, '__proto__'), undefined)
  await t.part.stop()
})

test('review: a stopped extension runs no more passes (a late timer must not load a loopback again)', async () => {
  const t = setup({ sources: SOURCES })
  await t.part.tick()
  await t.part.stop()
  const before = t.calls.length
  await t.part.tick()
  assert.equal(t.calls.length, before)
})

test('review: a server that answers no (4xx) or with no JSON was reached - only a 5xx or no answer at all is asked for again', async () => {
  const track = { artist: 'a', title: 'b' }
  const status = (code) => covers.createCoverFinder({ request: async () => ({ ok: false, status: code, json: async () => ({}) }) })
  assert.equal(await status(404).find(track, ['itunes']), '')
  assert.equal(await status(410).find(track, ['itunes']), '')
  assert.equal(await status(503).find(track, ['itunes']), null)
  const html = covers.createCoverFinder({ request: async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('Unexpected token <') } }) })
  assert.equal(await html.find(track, ['itunes']), '')
})

test('review: an answer is read in pieces and dropped when it grows past the limit, whatever the server said about its size', async () => {
  const chunk = new Uint8Array(1000000).fill(32)
  const stream = (count, tail) => {
    let sent = 0
    return { getReader: () => ({ read: async () => (sent < count ? ((sent += 1), { done: false, value: chunk }) : { done: true }), cancel: async () => { stream.cancelled = true } }), tail }
  }
  const big = covers.createCoverFinder({ request: async () => ({ ok: true, status: 200, headers: { get: () => null }, body: stream(30) }) })
  assert.equal(await big.find({ artist: 'a', title: 'b' }, ['itunes']), null)
  assert.equal(stream.cancelled, true)
  const small = covers.createCoverFinder({
    request: async () => {
      const text = new TextEncoder().encode(JSON.stringify({ results: [{ artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/x/100x100bb.jpg' }] }))
      let done = false
      return { ok: true, status: 200, headers: { get: () => null }, body: { getReader: () => ({ read: async () => (done ? { done: true } : ((done = true), { done: false, value: text })), cancel: async () => undefined }) } }
    },
  })
  assert.equal(await small.find({ artist: 'a', title: 'b' }, ['itunes']), 'https://is1-ssl.mzstatic.com/image/thumb/x/600x600bb.jpg')
})

test('review: more special IPv6 ranges are no public address', () => {
  for (const address of ['fec0::1', '2002:7f00:1::1', '64:ff9b::7f00:1', 'ff02::1', 'fe80::1', '::1']) assert.equal(covers.isPublicAddress(address), false, address)
  assert.equal(covers.isPublicAddress('2606:4700:4700::1111'), true)
})

test('review: a cover that could not be asked for (offline) is not asked for at every pass, only after a while', async () => {
  const t = setup({ sources: SOURCES, settings: { coverSr: false, coverArd: false } })
  t.state.answers = [['itunes.apple.com', 'fail']]
  await t.part.tick()
  await new Promise((resolve) => setTimeout(resolve, 50))
  const asked = () => t.fetched.filter((u) => u.includes('itunes.apple.com')).length
  assert.equal(asked(), 1)
  for (let i = 0; i < 3; i++) {
    await t.part.tick()
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  assert.equal(asked(), 1)
  await t.part.stop()
})

// ---- review -----------------------------------------------------------------------------------------------------------------------

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

test('review: a keyboard that pairs is removed, not trusted, and its input service is refused', async () => {
  const t = setup()
  t.state.info = { '22:33:44:55:66:77': ['Name: Keys', '\tIcon: input-keyboard', '\tUUID: Human Interface Device... (00001124-0000-1000-8000-00805f9b34fb)'].join(String.fromCharCode(10)) }
  await t.call('post /pair')
  const proc = t.procs[0]
  proc.stdout.emit('data', `[agent] Authorize service 00001124-0000-1000-8000-00805f9b34fb (yes/no): ${String.fromCharCode(10)}`)
  assert.ok(proc.written.endsWith(`no${String.fromCharCode(10)}`))
  proc.stdout.emit('data', `[CHG] Device 22:33:44:55:66:77 Paired: yes${String.fromCharCode(10)}`)
  await wait(10)
  assert.match(proc.written, /remove 22:33:44:55:66:77/)
  assert.doesNotMatch(proc.written, /trust 22:33/)
  assert.equal(logic.isInputDevice(`Icon: phone${String.fromCharCode(10)}UUID: Audio Source (0000110a-0000-1000-8000-00805f9b34fb)`), false)
  assert.equal(logic.isInputDevice('\tIcon: input-mouse'), true)
  await t.part.stop()
})

test('review: a new tap on pairing after a device paired keeps the window open', async () => {
  const t = setup()
  t.state.now = 1000
  await t.call('post /pair')
  const proc = t.procs[0]
  proc.stdout.emit('data', `[CHG] Device 11:22:33:44:55:66 Paired: yes${String.fromCharCode(10)}`)
  assert.ok((await t.call('get /now')).out.pairingLeft <= 6)
  await t.call('post /pair')
  assert.equal(t.procs.length, 1)
  assert.equal((await t.call('get /now')).out.pairingLeft, 120)
  await t.part.stop()
})

test('review: pairing that cannot start says so', async () => {
  const t = setup()
  await t.part.stop()
  const routes = {}
  const broken = () => {
    const proc = new EventEmitter()
    proc.stdin = { write() {}, end() {}, on() {} }
    proc.stdout = new EventEmitter()
    proc.kill = () => {}
    setImmediate(() => proc.emit('error', new Error('spawn bluetoothctl ENOENT')))
    return proc
  }
  const part = api.activate({ ...t.host, deps: { ...t.host.deps, spawn: broken }, route: (m, p, h) => (routes[`${m} ${p}`] = h) })
  let out
  await routes['post /pair']({ body: {}, query: {}, headers: {}, socket: {} }, { json: (v) => (out = v) })
  assert.equal(out.ok, false)
  await part.stop()
})

test('review: a start of the server turns loops left up back to 100 % and closes pairing; a phone already playing does not pause the box', async () => {
  const t = setup({ sources: SOURCES, player: { currentPlayer: 'mplayer', playing: true } })
  await t.part.stop()
  t.state.sinkInputs = ['Sink Input #12', '\tmedia.name = "Loopback from Pixel"'].join(String.fromCharCode(10))
  t.state.inputVolumes = []
  t.fetched.length = 0
  const calls = []
  const exec = (cmd, args, o, done) => {
    calls.push([cmd, ...args])
    t.host.deps.execFile(cmd, args, o, done)
  }
  const part = api.activate({ ...t.host, deps: { ...t.host.deps, execFile: exec }, route: () => undefined })
  await wait(30)
  await part.tick()
  assert.equal(t.state.inputVolumes[0], '12=100%')
  assert.ok(calls.some((c) => c[0] === 'bluetoothctl' && c[1] === 'pairable' && c[2] === 'off'))
  assert.ok(!t.fetched.some((u) => u.includes('/pause')), 'the first pass after a start only looks')
  await part.stop()
})

test('review: a phone that connects while it plays pauses the box', async () => {
  const t = setup({ player: { currentPlayer: 'mplayer', playing: true } })
  await t.part.tick()
  t.state.sources = SOURCES
  await t.part.tick()
  assert.ok(t.fetched.some((u) => u.includes('/pause')))
  await t.part.stop()
})

test('review: no adapter - bluetoothctl show is asked once a minute, not at every look', async () => {
  const t = setup()
  t.state.now = 1000
  const shows = () => t.calls.filter((c) => c[0] === 'bluetoothctl' && c[1] === 'show').length
  await t.call('get /now')
  const first = shows()
  t.state.now = 2000
  await t.call('get /now')
  assert.equal(shows(), first)
  await t.part.stop()
})

test('review: old IPv4-compatible and documentation addresses are not public; a redirect of an own source is its answer', async () => {
  assert.equal(covers.isPublicAddress('::7f00:1'), false)
  assert.equal(covers.isPublicAddress('::127.0.0.1'), false)
  assert.equal(covers.isPublicAddress('2001:db8::1'), false)
  assert.equal(covers.isPublicAddress('2a00:1450:4001::200e'), true)
  const source = covers.buildCustom(ROW).source
  const finder = covers.createCoverFinder({ request: async () => ({ ok: false, status: 301 }), extra: () => [source], resolve: async () => ['93.184.216.34'] })
  assert.equal(await finder.find({ artist: 'radioWissen' }, ['custom1']), '')
})

test('review: a short name is not found inside a long one (ARD: "either")', () => {
  const step = { items: 'list', image: 'img', name: 'title', names: ['artist'], match: 'either', allow: /^https:\/\/x\.de\// }
  const json = { list: [{ title: 'Die Sendung mit dem Kind', img: 'https://x.de/1.jpg' }] }
  assert.equal(covers.pickCover(step, json, { artist: 'Kind' }), '')
  assert.equal(covers.pickCover(step, json, { artist: 'Die Sendung mit dem Kind - Folge 3' }), 'https://x.de/1.jpg')
})
