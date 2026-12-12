// Phone stream, API part (runs in the server of the box): a phone (or tablet, laptop) that is connected over Bluetooth as the
// sender of audio is noticed, its sound is routed to the box's speaker, and the display gets a tab for it while it is there.
//
//   pairing               ->  POST /pair (the page, with the login), POST /pairbox (a button of the box: only from the box itself)
//   what is connected     ->  `pactl list sources`: bluez_source.<MAC>.a2dp_source, every 2 s
//   the sound             ->  PulseAudio's own policy module loops it to the speaker; when there is no such loop, one is loaded here
//   the keys of the phone ->  AVRCP over BlueZ's D-Bus (busctl): play, pause, next, previous, and what the phone says it plays
//   the box's own player  ->  paused when the phone starts to play (setting "pauseBox")
'use strict'

const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs')
const path = require('node:path')
const dns = require('node:dns').promises
const logic = require('./logic.js')
const coverlib = require('./covers.js')

const TICK_MS = 2000
// how long a phone that refused its slider being set is left alone before the next try
const PHONE_SET_RETRY_MS = 10000
// how often the box's player is asked while the phone plays (a start of the box pauses the phone at once)
const WATCH_MS = 500
// a phone's value this long after it was set tells whether it took it; within this many percent it did (its own steps round it)
const PHONE_SET_CHECK_MS = 6000
const PHONE_STEP_SLACK = 4
const COMMAND_MS = 6000
const KEYS = { play: 'Play', pause: 'Pause', next: 'Next', prev: 'Previous', previous: 'Previous', stop: 'Stop' }

exports.activate = (host) => {
  const log = host.log ?? console
  const deps = host.deps ?? {}
  const exec = deps.execFile ?? execFile
  const start = deps.spawn ?? spawn
  const request = deps.fetch ?? fetch
  const clock = deps.now ?? Date.now
  // The user's own cover sources (the fields "Eigene Quelle" of the page; the manual page handy-stream-cover.md): one row in a file of the extension
  // (without a data folder - a test - it is kept in memory only; nothing is ever written into the extension's own folder)
  const coverFile = host.dataDir ? path.join(host.dataDir, 'cover-sources.json') : null
  const readRows = () => {
    if (!coverFile) return []
    try {
      const rows = JSON.parse(fs.readFileSync(coverFile, 'utf8'))
      return Array.isArray(rows) ? rows.slice(0, coverlib.CUSTOM_IDS.length) : []
    } catch {
      return []
    }
  }
  let customRows = readRows()
  let custom = coverlib.buildAllCustom(customRows)
  const readSettings = (settings) => ({ ...logic.readConfig(settings), coverSources: coverlib.sourceOrder(settings, custom.sources.map((source) => source.id)) })
  const settingsNow = () => readSettings(typeof host.settings === 'function' ? host.settings() : {})
  let config = settingsNow()

  const run = (cmd, args, env) =>
    new Promise((resolve) => {
      exec(cmd, args, { timeout: COMMAND_MS, maxBuffer: 1024 * 1024, env: { ...process.env, ...env, LC_ALL: 'C' } }, (err, stdout) =>
        resolve({ ok: !err, stdout: String(stdout ?? '') }),
      )
    })
  const pactl = (...args) => run('pactl', args)
  const busctl = (...args) => run('busctl', ['--system', ...args])

  // ---- what is connected ---------------------------------------------------------------------------------------------------------
  let view = { connected: false, mac: '', name: '', playing: false, status: '', title: '', artist: '', album: '', source: '' }
  const covers = new Map() // "artist|album" -> the picture's address ('' when there is none): asked once per album
  let position = { ms: -1, duration: 0, at: 0 }
  let volume = -1 // the volume of the box (percent), -1: not known yet
  // did the phone play at the last pass (null: not known yet - after a start of the server the first pass only looks; false: no phone,
  // so one that connects playing is a start)
  let phoneWasPlaying = null
  let boxWasPlaying = null // did the box's own player play at the last look (null: not known yet)
  let loopbackId = null // the module this part loaded (never one of PulseAudio's own)
  let boxName = ''
  let error = ''
  let pairing = null // { until, proc, timer }
  let ticking = null // the pass that is running (a second ask gets the same one)
  let stopped = false // the extension is switched off: no pass any more (a timer that is still waiting must not load a loopback again)

  // (a box without an adapter, or a bluetoothd that does not answer - bluetoothctl then waits until its time is up: asked again only
  // after a minute, not at every look of the display)
  let boxNameTriedAt = -Infinity
  const adapterName = async () => {
    if (boxName || clock() - boxNameTriedAt < 60000) return boxName
    boxNameTriedAt = clock()
    const shown = await run('bluetoothctl', ['show'])
    boxName = /^\s*Alias:\s*(.+?)\s*$/m.exec(shown.stdout)?.[1] ?? ''
    return boxName
  }

  const unloadLoopback = async () => {
    if (loopbackId === null) return
    const id = loopbackId
    loopbackId = null
    await pactl('unload-module', String(id))
  }

  // The loop from the phone to the speaker: PulseAudio's module-bluetooth-policy makes one on its own; only when there is none,
  // this part loads one (and removes it when the phone goes).
  const ensureLoopback = async (source) => {
    if (loopbackId !== null || stopped) return
    const modules = await pactl('list', 'short', 'modules')
    if (!modules.ok || logic.hasLoopback(modules.stdout, source.name)) return
    const loaded = await pactl('load-module', 'module-loopback', `source=${source.name}`, 'latency_msec=150')
    loopbackId = loaded.ok ? logic.parseModuleId(loaded.stdout) : null
    if (loopbackId === null) log.warn(`[phone] no loopback for ${source.name}`)
  }

  const askPlayer = async (command) => {
    try {
      const response = await request(`${host.playerUrl}/${command}?src=phone`, { signal: AbortSignal.timeout(4000) })
      return response.ok
    } catch {
      return false
    }
  }

  // what the box's player says (null when it does not answer): what plays, and the volume of the box
  const readLocal = async () => {
    try {
      const response = await request(`${host.playerUrl}/local`, { signal: AbortSignal.timeout(4000) })
      return response.ok ? await response.json() : null
    } catch {
      return null
    }
  }

  // The volume of the phone: its slider (AVRCP "absolute volume") is read from and written to the audio stream's transport. The phone
  // itself turns the sound down by it before it sends it, so this is the volume that counts; the box's own volume (the player's, the
  // knob, the maximum) stays as it is and counts on top - the two are NOT tied together (that made the sound twice as quiet).
  let phoneVolume = -1 // percent, -1: not known (a phone without it)
  let phoneVolumeAt = 0
  let transportKept = { mac: '', path: '' }
  const transportOf = async (mac) => {
    if (transportKept.mac === mac && transportKept.path) return transportKept.path
    const tree = await busctl('tree', 'org.bluez', '--list')
    const path = tree.ok ? logic.transportPath(tree.stdout, mac) : null
    transportKept = { mac, path: path ?? '' }
    return path
  }
  // the play state and the modes of the player: one call, at most every 400 ms
  let quickAt = 0
  const refreshQuick = async () => {
    const path = player(view.mac)
    if (!path || clock() - quickAt < 400) return
    quickAt = clock()
    const asked = await busctl('get-property', 'org.bluez', path, 'org.bluez.MediaPlayer1', 'Status', 'Position', 'Shuffle', 'Repeat')
    if (!asked.ok || !view.connected) return
    const lines = asked.stdout.split(String.fromCharCode(10))
    const status = logic.parseStatus(lines[0])
    const at = logic.parsePosition(lines[1])
    const modes = logic.parseModes(lines.slice(2).join(String.fromCharCode(10)))
    // (the place as the phone says it now: the display counts on from it)
    if (at >= 0) position = { ...position, ms: at, at: clock() }
    view = { ...view, status: status || view.status, playing: logic.isPhonePlaying({ state: view.sourceState }, status || view.status), shuffle: modes.shuffle, repeat: modes.repeat }
  }
  const readPhoneVolume = async (mac) => {
    phoneVolumeAt = clock()
    const path = await transportOf(mac)
    const asked = path ? await busctl('get-property', 'org.bluez', path, 'org.bluez.MediaTransport1', 'Volume') : null
    // (a stream that is gone has a new path next time)
    if (path && !asked.ok) transportKept = { mac: '', path: '' }
    // (a look that failed - bluetoothd busy, a moment while the stream is set up again - keeps the last value: taken for "not known",
    // the loopback fell back from its makeup (up to 150 %) to 100 % for a pass, the sound went a third quieter every few seconds. A
    // phone that is gone is cleared in pass(); one without the slider never had a value)
    if (asked?.ok) phoneVolume = logic.parseTransportVolume(asked.stdout)
  }

  const player = (mac) => {
    const base = logic.devicePath(mac)
    return base ? `${base}/player0` : null
  }

  const NO_TRACK = { status: '', title: '', artist: '', album: '', position: -1, duration: 0, shuffle: '', repeat: '' }
  const readPlayer = async (mac) => {
    const path = player(mac)
    if (!path) return NO_TRACK
    const status = await busctl('get-property', 'org.bluez', path, 'org.bluez.MediaPlayer1', 'Status')
    // (a phone without AVRCP has no player: nothing to ask for the track)
    if (!status.ok) return NO_TRACK
    const [track, at, modes] = await Promise.all([
      busctl('get-property', 'org.bluez', path, 'org.bluez.MediaPlayer1', 'Track'),
      busctl('get-property', 'org.bluez', path, 'org.bluez.MediaPlayer1', 'Position'),
      busctl('get-property', 'org.bluez', path, 'org.bluez.MediaPlayer1', 'Shuffle', 'Repeat'),
    ])
    const text = track.ok ? track.stdout : ''
    const named = logic.parseTrack(text)
    const place = at.ok ? logic.parsePosition(at.stdout) : -1
    // (an app that sends no length - Sveriges Radio's - may name it in the text; a place beyond it makes the length the place)
    let duration = logic.parseDuration(text) || logic.durationFromText(named.album || named.artist)
    if (duration > 0 && place > duration) duration = place
    return {
      status: logic.parseStatus(status.stdout),
      ...named,
      duration,
      position: place,
      ...(modes.ok ? logic.parseModes(modes.stdout) : { shuffle: '', repeat: '' }),
    }
  }

  // (an app that puts one line into artist and album - Sveriges Radio's date line - has a picture per title, not per album)
  const coverKey = (track) => (track.album && track.album !== track.artist ? `${track.artist}|${track.album}` : `${track.artist}|${track.album}|${track.title}`)
  // The picture of the album: a phone sends none over Bluetooth, so the box asks the internet once for each album (setting "coverLookup"),
  // the sources of `coverOrder` one after the other (covers.js; the manual page handy-stream-cover.md). The answer is not waited for: the
  // picture comes with a later pass.
  // (at most 3 s: a resolver that does not answer must not hold up the lookup - the name then counts as not public)
  const resolveName =
    deps.resolve ??
    (async (name) => {
      let timer
      const late = new Promise((_resolve, reject) => (timer = setTimeout(() => reject(new Error('dns timeout')), 3000)))
      try {
        return (await Promise.race([dns.lookup(name, { all: true }), late])).map((found) => found.address)
      } finally {
        clearTimeout(timer)
      }
    })
  const finder = coverlib.createCoverFinder({
    request: (url, options) => request(url, options),
    clock,
    extra: () => custom.sources,
    resolve: async (name) => {
      try {
        return await resolveName(name)
      } catch {
        return []
      }
    },
  })
  let askedSources = ''
  let generation = 0 // counts the changes of the sources: an answer that comes after one is for the old sources and is dropped
  const retryAt = new Map() // key -> when a cover that could not be asked for is tried again
  const RETRY_MS = 30000
  const lookupCover = (track) => {
    const key = coverKey(track)
    // (other sources or another order: what was found so far is asked for again)
    const sources = `${config.coverSources.join(',')}|${JSON.stringify(customRows)}`
    if (sources !== askedSources) {
      askedSources = sources
      generation++
      covers.clear()
      retryAt.clear()
    }
    if (!config.coverLookup || !config.coverSources.length || covers.has(key) || !track.title || (retryAt.get(key) ?? 0) > clock()) return
    covers.set(key, '')
    if (covers.size > 100) covers.delete(covers.keys().next().value)
    const mine = generation
    const settle = (found) => {
      if (mine !== generation) return
      // (null: no source could be reached - not remembered as "no cover", asked again after a while, not at every pass)
      if (found === null) {
        covers.delete(key)
        retryAt.set(key, clock() + RETRY_MS)
        if (retryAt.size > 100) retryAt.delete(retryAt.keys().next().value)
      } else covers.set(key, found)
    }
    finder
      .find(track, config.coverSources)
      .then(settle)
      .catch(() => settle(null))
  }
  const coverOf = (track) => covers.get(coverKey(track)) ?? ''

  const pass = async () => {
    try {
      const listed = await pactl('list', 'sources')
      if (!listed.ok) {
        // (no PulseAudio: nothing to listen to)
        error = 'PulseAudio antwortet nicht'
        view = { ...view, connected: false, playing: false }
        return
      }
      error = ''
      const source = logic.parseSources(listed.stdout)[0]
      if (!source) {
        if (view.connected) log.info(`[phone] ${view.name || view.mac} is gone`)
        await unloadLoopback()
        view = { connected: false, mac: '', name: '', playing: false, status: '', title: '', artist: '', album: '', source: '' }
        position = { ms: -1, duration: 0, at: 0 }
        boxWasPlaying = null
        phoneWasPlaying = false
        phoneVolume = -1
        makeupKept = { id: -1, percent: 100 }
        phoneRefuses = false
        lastPhoneSet = { value: -1, before: -1, at: Number.NEGATIVE_INFINITY }
        transportKept = { mac: '', path: '' }
        return
      }
      const local = await readLocal()
      if (Number.isFinite(local?.volume)) volume = local.volume
      const now = await readPlayer(source.mac)
      // (another phone: it is asked again whether it takes its slider being set)
      if (view.mac !== source.mac) {
        phoneRefuses = false
        lastPhoneSet = { value: -1, before: -1, at: Number.NEGATIVE_INFINITY }
      }
      let name = view.mac === source.mac ? view.name : ''
      if (!name) {
        const info = logic.parseInfo((await run('bluetoothctl', ['info', source.mac])).stdout)
        name = logic.deviceName(info, source)
        log.info(`[phone] ${name} (${source.mac}) is connected`)
      }
      await ensureLoopback(source)
      await readPhoneVolume(source.mac)
      await applyMakeup(false)
      await syncVolumes()
      const playing = logic.isPhonePlaying(source, now.status)
      // (not compared with `view`: the quick look of /now updates that in between, and the start would go unseen)
      const started = playing && phoneWasPlaying === false
      phoneWasPlaying = playing
      lookupCover(now)
      position = { ms: now.position, duration: now.duration, at: clock() }
      view = { connected: true, mac: source.mac, name, playing, status: now.status, title: now.title, artist: now.artist, album: now.album, shuffle: now.shuffle, repeat: now.repeat, source: source.name, sourceState: source.state }
      // The phone starts: the box's own player makes way (it is paused, not stopped - the place is kept)
      if (started && config.pauseBox && logic.isPlaying(local)) await askPlayer('pause')
      // The other way round: an album of the box starts while the phone plays - the phone makes way (it is paused, not stopped)
      const boxPlaying = logic.isPlaying(local)
      const boxStarted = boxPlaying && boxWasPlaying === false
      if (local) boxWasPlaying = boxPlaying
      if (boxStarted && !started && config.pausePhone && playing) await press('pause')
    } catch (err) {
      log.warn(`[phone] ${String(err?.message ?? err)}`)
    }
  }
  const tick = () => (stopped ? Promise.resolve() : (ticking ??= pass().finally(() => (ticking = null))))

  // A start of the box while the phone plays, seen quickly: the pass above comes every 2 s and is slow itself (pactl, busctl), so the
  // phone and the box played side by side for a few seconds. While the phone plays, only the box's player is asked (a request on the
  // box itself, no process) every half second; the pass does the rest.
  let watching = false
  const watchBox = async () => {
    if (stopped || watching || !view.connected || !view.playing || !config.pausePhone || boxWasPlaying !== false) return
    watching = true
    try {
      const local = await readLocal()
      if (stopped || !local || !logic.isPlaying(local) || boxWasPlaying !== false || !view.playing) return
      boxWasPlaying = true
      if (await press('pause')) view = { ...view, playing: false, status: 'paused' }
    } catch {
      // (asked again in half a second)
    } finally {
      watching = false
    }
  }

  // ---- the queue of the phone ----------------------------------------------------------------------------------------------------
  // Only a BlueZ that browses the phone has it (its player then has the interface MediaFolder1): the answer says so with
  // `available: false`, and the display shows no list. The folder "NowPlaying" is made the current one before every look.
  let queueKept = { at: 0, mac: '', title: '', answer: { available: false, items: [], current: -1 } }
  const readQueue = async () => {
    if (!view.connected) return { available: false, items: [], current: -1 }
    if (queueKept.mac === view.mac && queueKept.title === view.title && clock() - queueKept.at < 4000) return queueKept.answer
    const base = player(view.mac)
    let answer = { available: false, items: [], current: -1 }
    if (base) {
      await busctl('call', 'org.bluez', base, 'org.bluez.MediaFolder1', 'ChangeFolder', 'o', `${base}/NowPlaying`)
      const listed = await busctl('--json=short', 'call', 'org.bluez', base, 'org.bluez.MediaFolder1', 'ListItems', 'a{sv}', '2', 'Start', 'u', '0', 'End', 'u', '199')
      if (listed.ok) {
        const items = logic.parseQueue(listed.stdout)
        answer = { available: true, items, current: logic.currentIndex(items, view) }
      }
    }
    queueKept = { at: clock(), mac: view.mac, title: view.title, answer }
    return answer
  }

  // The phone's slider turns the sound down on its way here (cubed, see logic.makeupPercent); the loopback is turned up by as much, so that
  // the sound is as loud as anything else the box plays at the same volume.
  let makeupKept = { id: -1, percent: 100 }
  const applyMakeup = async (cheap) => {
    const percent = logic.makeupPercent(phoneVolume)
    if (cheap && percent === makeupKept.percent) return
    const listed = await pactl('list', 'sink-inputs')
    const id = listed.ok ? logic.loopbackInput(listed.stdout, view.name) : null
    if (id === null) return
    if (makeupKept.id === id && makeupKept.percent === percent) return
    const set = await pactl('set-sink-input-volume', String(id), `${percent}%`)
    if (set.ok) makeupKept = { id, percent }
  }

  // ---- the volumes: together while a page of the tab is open ------------------------------------------------------------------------
  // The display says so with every look (`/now?sync=1`); for a few seconds after the last one the volume of the box and the slider of
  // the phone follow each other. On opening the box leads (the phone is set to it); then whichever moved since last time is followed.
  // (Both count: at 30 % and 30 % the sound is about 9 % of the full one.)
  let syncUntil = 0
  let synced = -1 // the value both had at the last look (-1: not together yet)
  let syncing = false
  let boxReadAt = 0
  // (a phone that refuses its slider being set - bluetoothd "Unable to set volume" - is not asked again at every look of the display,
  // which came several times a second, but after a while)
  let phoneSetFailedAt = Number.NEGATIVE_INFINITY
  // A phone that says yes to its slider being set but keeps its own value (an iPhone did: bluetoothd "Unable to set volume", the
  // property was written all the same): its old value came back at the next look, was taken for a move of the phone's slider, and
  // the box's volume was set back to it - turned up on the box, it fell back to 30 % again and again. Such a phone is left alone
  // until it connects anew: the two volumes are not tied, the box's keys turn the box (its makeup still follows the slider).
  let phoneRefuses = false
  let lastPhoneSet = { value: -1, before: -1, at: Number.NEGATIVE_INFINITY }
  const setPhoneVolume = async (percent) => {
    const path = await transportOf(view.mac)
    if (!path) return false
    const set = await busctl('set-property', 'org.bluez', path, 'org.bluez.MediaTransport1', 'Volume', 'q', String(logic.transportValue(percent)))
    if (set.ok) {
      lastPhoneSet = { value: percent, before: phoneVolume, at: clock() }
      phoneVolume = percent
      await applyMakeup(true)
    }
    return set.ok
  }
  const syncVolumes = async () => {
    if (syncing) return
    // (the phone's value a few seconds after it was set is the old one again, and far from the new: it did not take it - see
    // phoneRefuses. A slider moved by hand meanwhile goes somewhere else. Its own steps - an iPhone has 16 - round it by a few percent)
    const near = (a, b) => Math.abs(a - b) <= PHONE_STEP_SLACK
    if (!phoneRefuses && phoneVolume >= 0 && lastPhoneSet.before >= 0 && clock() - lastPhoneSet.at < PHONE_SET_CHECK_MS && !near(phoneVolume, lastPhoneSet.value) && near(phoneVolume, lastPhoneSet.before)) {
      phoneRefuses = true
      synced = -1
      log.info(`[phone] ${view.name || view.mac} does not take its volume being set - the box's volume stays its own`)
    }
    if (phoneRefuses || !view.connected || clock() > syncUntil || phoneVolume < 0) {
      if (clock() > syncUntil || !view.connected) synced = -1
      return
    }
    syncing = true
    try {
      if (clock() - boxReadAt > 500) {
        const local = await readLocal()
        if (Number.isFinite(local?.volume)) volume = local.volume
        boxReadAt = clock()
      }
      if (volume < 0) return
      const move = logic.volumeSync(synced, volume, phoneVolume)
      if (move.to === 'phone') {
        if (clock() - phoneSetFailedAt < PHONE_SET_RETRY_MS) return
        if (await setPhoneVolume(move.value)) synced = move.value
        else phoneSetFailedAt = clock()
      } else if (move.to === 'box') {
        if (await askPlayer(`=${move.value}`)) {
          volume = move.value
          synced = move.value
          // (the player may need a moment to say the same: its old answer is not taken for a change of the box)
          boxReadAt = clock() + 600
        }
      } else {
        synced = move.value
      }
    } finally {
      syncing = false
    }
  }

  // ---- the keys of the phone ------------------------------------------------------------------------------------------------------
  const press = async (key) => {
    if (key === 'volup' || key === 'voldown') {
      const step = key === 'volup' ? logic.VOLUME_STEP : -logic.VOLUME_STEP
      // the phone's own volume (what makes the sound louder or quieter on its way here) ...
      if (view.connected && !phoneRefuses) {
        await readPhoneVolume(view.mac)
        const target = Math.min(100, Math.max(0, phoneVolume + step))
        // (a phone at its top - or bottom - has no further to go: the box's volume moves then. Before, the key did nothing, and the
        // box's 30 % seemed to come back at every press)
        const path = phoneVolume >= 0 && target !== phoneVolume ? await transportOf(view.mac) : null
        if (path) {
          const set = await busctl('set-property', 'org.bluez', path, 'org.bluez.MediaTransport1', 'Volume', 'q', String(logic.transportValue(target)))
          if (set.ok) {
            lastPhoneSet = { value: target, before: phoneVolume, at: clock() }
            phoneVolume = target
            await applyMakeup(true)
            await syncVolumes()
            return true
          }
        }
      }
      // ... a phone that has none: the box's volume, which is the same for everything it plays
      const done = await askPlayer(step > 0 ? `+${step}` : String(step))
      // (what the player made of it: its maximum - the box's, or the own one for headphones - stops it. Counted on by the step, the
      // page showed 35 % at a maximum of 30 % and fell back a moment later)
      if (done) {
        const local = await readLocal()
        if (Number.isFinite(local?.volume)) volume = local.volume
        else if (volume >= 0) volume = Math.min(100, Math.max(0, volume + step))
        boxReadAt = clock()
      }
      return done
    }
    if (key === 'shuffle' || key === 'repeat') {
      const path = player(view.mac)
      // (a phone that does not tell its modes has none to change)
      if (!view.connected || !path || !(key === 'shuffle' ? view.shuffle : view.repeat)) return false
      const next = key === 'shuffle' ? logic.nextShuffle(view.shuffle) : logic.nextRepeat(view.repeat)
      const set = await busctl('set-property', 'org.bluez', path, 'org.bluez.MediaPlayer1', key === 'shuffle' ? 'Shuffle' : 'Repeat', 's', next)
      if (set.ok) {
        view = { ...view, [key]: next }
        // (the phone needs a moment to say the same: its old answer is not taken for the new state)
        quickAt = clock() + 500
        setTimeout(() => void tick(), 600)
      }
      return set.ok
    }
    // winding: the key is held down (AVRCP "fast forward" / "rewind", passthrough 0x49 / 0x48) until it is let go
    if (key === 'ff' || key === 'rew' || key === 'windstop') {
      const path = player(view.mac)
      if (!view.connected || !path) return false
      const sent = key === 'windstop' ? await busctl('call', 'org.bluez', path, 'org.bluez.MediaPlayer1', 'Release') : await busctl('call', 'org.bluez', path, 'org.bluez.MediaPlayer1', 'Press', 'y', key === 'ff' ? '0x49' : '0x48')
      if (key === 'windstop') setTimeout(() => void tick(), 300)
      return sent.ok
    }
    const method = Object.hasOwn(KEYS, String(key)) ? KEYS[String(key)] : null
    if (!method || !view.connected) return false
    const path = player(view.mac)
    if (!path) return false
    const sent = await busctl('call', 'org.bluez', path, 'org.bluez.MediaPlayer1', method)
    if (sent.ok) setTimeout(() => void tick(), 400)
    return sent.ok
  }

  // ---- pairing --------------------------------------------------------------------------------------------------------------------
  const pairingLeft = () => (pairing ? Math.max(0, Math.round((pairing.until - clock()) / 1000)) : 0)

  const stopPairing = () => {
    if (!pairing) return
    const { proc, timer } = pairing
    pairing = null
    clearTimeout(timer)
    try {
      proc.stdin.write('discoverable off\npairable off\nquit\n')
      proc.stdin.end()
    } catch {
      // already gone
    }
    setTimeout(() => proc.kill(), 2500).unref?.()
  }

  // The box answers "just works" (no screen, no keys) and trusts whatever pairs with it, so that it connects by itself next time.
  // (answers once bluetoothctl runs - or could not be started: a missing program is an 'error' event after the call, not an exception)
  const startPairing = () => {
    if (pairing) {
      // (asked again: the time begins anew - also after a device paired a moment ago and the window was about to close)
      clearTimeout(pairing.timer)
      pairing.until = clock() + config.pairMinutes * 60000
      pairing.timer = setTimeout(stopPairing, config.pairMinutes * 60000)
      pairing.timer.unref?.()
      return pairing.started
    }
    let proc
    try {
      proc = start('bluetoothctl', [], { stdio: ['pipe', 'pipe', 'ignore'] })
    } catch (err) {
      log.warn(`[phone] bluetoothctl: ${String(err?.message ?? err)}`)
      return Promise.resolve(false)
    }
    let answer
    const started = new Promise((resolve) => (answer = resolve))
    proc.on('spawn', () => answer(true))
    // (a stand-in without the event - the tests - counts as started)
    setTimeout(() => answer(true), 1500).unref?.()
    proc.on('error', (err) => {
      answer(false)
      log.warn(`[phone] bluetoothctl: ${String(err?.message ?? err)}`)
      if (pairing?.proc === proc) stopPairing()
    })
    // (a write to a bluetoothctl that has just ended is an error event of the pipe, not an exception: without a listener it would stop the server)
    proc.stdin?.on?.('error', () => undefined)
    proc.on('exit', () => {
      if (pairing?.proc === proc) {
        clearTimeout(pairing.timer)
        pairing = null
      }
    })
    let buffer = ''
    proc.stdout?.on('data', (chunk) => {
      buffer += String(chunk)
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const raw of lines) {
        // (bluetoothctl writes colours and control characters even into a pipe)
        const line = raw.replace(/\x1b\[[0-9;]*[A-Za-z]|[\x00-\x08\x0b-\x1f]/g, '').trim()
        const paired = /Device ((?:[0-9A-F]{2}:){5}[0-9A-F]{2}) Paired: yes/i.exec(line)?.[1]
        if (paired) {
          log.info(`[phone] ${paired} paired`)
          void acceptPaired(proc, paired)
          // (a moment for the phone to finish before the box goes invisible again: the timer of the window, so that a new tap on
          // "Handy koppeln" opens it for the whole time again)
          if (pairing?.proc === proc) {
            clearTimeout(pairing.timer)
            pairing.until = Math.min(pairing.until, clock() + 6000)
            pairing.timer = setTimeout(stopPairing, 6000)
            pairing.timer.unref?.()
          }
        } else if (/Authorize service|Request authorization/i.test(line) && logic.isInputServiceRequest(line)) {
          // (a keyboard or a mouse: it would type into the display - not allowed)
          proc.stdin.write('no\n')
        } else if (/Confirm passkey|Request confirmation|Authorize service|Request authorization/i.test(line)) {
          proc.stdin.write('yes\n')
        }
      }
    })
    const ms = config.pairMinutes * 60000
    pairing = { until: clock() + ms, proc, timer: setTimeout(stopPairing, ms), started }
    pairing.timer.unref?.()
    // (a phone lists "DietPi" otherwise: the name of the box in its settings is the one the user knows)
    const shown = logic.visibleName(host.config?.()?.mupibox?.host)
    if (shown) boxName = shown
    proc.stdin.write(`power on\n${shown ? `system-alias ${shown}\n` : ''}agent NoInputNoOutput\ndefault-agent\npairable on\ndiscoverable on\n`)
    log.info(`[phone] pairing open for ${config.pairMinutes} min`)
    return started
  }
  // A device that paired is trusted (it connects by itself next time) - unless it is an input device (a keyboard, a mouse): one in
  // reach of the box while the window is open must not type into the display. That one is removed again.
  const acceptPaired = async (proc, mac) => {
    const info = await run('bluetoothctl', ['info', mac])
    const say = (line) => {
      if (pairing?.proc === proc) proc.stdin.write(`${line}\n`)
      else void run('bluetoothctl', line.split(' '))
    }
    if (logic.isInputDevice(info.stdout)) {
      log.warn(`[phone] ${mac} is an input device: not trusted, removed`)
      say(`remove ${mac}`)
    } else say(`trust ${mac}`)
  }

  // ---- the routes -----------------------------------------------------------------------------------------------------------------
  const stateBody = async (sync = false) => {
    if (sync) syncUntil = clock() + 4000
    const name = await adapterName()
    // (what changes quickly is asked for when it is wanted - not only with the pass every two seconds: a key or a slider on the phone shows at once)
    if (view.connected) await Promise.all([clock() - phoneVolumeAt > 400 ? readPhoneVolume(view.mac) : null, refreshQuick()])
    if (view.connected) {
      await syncVolumes()
      await applyMakeup(true)
    }
    return {
      connected: view.connected,
      mac: view.mac,
      name: view.name,
      playing: view.playing,
      status: view.status,
      title: view.title,
      artist: view.artist,
      album: view.album,
      shuffle: view.shuffle ?? '',
      repeat: view.repeat ?? '',
      pairing: pairing !== null,
      pairingLeft: pairingLeft(),
      boxName: name,
      volume: phoneVolume >= 0 && !phoneRefuses ? phoneVolume : volume,
      boxVolume: volume,
      // (the place as of now: the answer of the last look is up to two seconds old, and the display counts on from the moment it gets this one)
      position: position.ms >= 0 && view.playing ? Math.min(position.duration > 0 ? position.duration : Infinity, position.ms + Math.max(0, clock() - position.at)) : position.ms,
      duration: position.duration,
      cover: coverOf(view),
      error,
    }
  }

  // the state of the status block (page)
  host.route(
    'get',
    '/state',
    async (_req, res) => {
      const body = await stateBody()
      res.json({ ...body, rows: logic.statusRows(body) })
    },
    { session: true },
  )
  // the same for the display (on the box's own network, as the other tabs have it)
  host.route('get', '/now', async (req, res) => res.json(await stateBody(String(req.query?.sync ?? '') === '1')))

  host.route(
    'post',
    '/pair',
    async (_req, res) => {
      const ok = await startPairing()
      res.json(ok ? { ok: true, message: `Die Box ist ${config.pairMinutes} Minuten sichtbar. Auf dem Handy in den Bluetooth-Einstellungen die Box wählen.` } : { ok: false, message: 'Bluetooth lässt sich nicht öffnen' })
    },
    { session: true },
  )
  // The same for a button of the box (the buttons extension): not behind the login, but only from the box itself
  const fromTheBox = (req) => {
    const from = String(req.socket?.remoteAddress ?? '')
    // (the box's web server proxies to 8201: never from there, whatever header it sets)
    return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(from) && !req.headers['x-forwarded-for'] && req.socket?.localPort !== 8201
  }
  host.route('post', '/pairbox', async (req, res) => {
    if (!fromTheBox(req)) return res.status(403).json({ ok: false })
    const ok = await startPairing()
    if (ok) void host.say?.(logic.readyText(host.config?.()?.mupibox?.ttsLanguage))
    res.json({ ok })
  })

  // the keys of the display: play, pause, next, previous
  host.route('post', '/key', async (req, res) => {
    const item = req.body?.item
    if (item !== undefined) {
      const ok = view.connected && logic.isQueueItem(view.mac, item) && (await busctl('call', 'org.bluez', String(item), 'org.bluez.MediaItem1', 'Play')).ok
      if (ok) setTimeout(() => void tick(), 600)
      return res.json({ ok })
    }
    const ok = await press(req.body?.key ?? req.query?.key)
    res.json({ ok })
  })
  // The user's own cover source: four fields (the form of the card "Cover-Quellen"). Only with the login.
  const COVER_LABELS = { name: 'Name', url: 'Adresse', image: 'Pfad zum Bild', host: 'Server der Bilder' }
  const COVER_ERRORS = {
    name: 'Jede Quelle braucht einen Namen (höchstens 40 Zeichen).',
    url: 'Die Adresse muss mit https:// beginnen und einen Namen im Internet haben (keine IP-Adresse, kein Port, kein Name im Heimnetz).',
    placeholder: 'In der Adresse muss {artist}, {album} oder {title} stehen, und sonst nichts in geschweiften Klammern.',
    image: 'Der Pfad zum Bild fehlt oder enthält ein Zeichen, das nicht erlaubt ist (Buchstaben, Ziffern, Punkte, -).',
    host: 'Der Server der Bilder muss ein Name im Internet sein, z. B. img.example.de oder *.example.de.',
  }
  host.route(
    'get',
    '/coverform',
    (_req, res) => {
      const fields = coverlib.CUSTOM_IDS.flatMap((_id, index) =>
        coverlib.CUSTOM_COLUMNS.map((key) => ({ key, label: COVER_LABELS[key], type: 'text', value: String(customRows[index]?.[key] ?? ''), maxLength: 200 })),
      )
      res.json({
        ok: true,
        title: 'Eigene Cover-Quellen',
        message:
          'Eine eigene Quelle; sind alle Felder leer, zählt sie nicht. In der Adresse stehen {artist}, {album} oder {title} für das, was das Handy meldet. Der Pfad zum Bild ist der Weg zur Bildadresse in der JSON-Antwort, z. B. results.0.image. Bilder werden nur vom angegebenen Server geladen. Mehr steht in der Anleitung zu den Cover-Quellen im Handbuch.',
        fields,
        submit: 'Speichern',
      })
    },
    { session: true },
  )
  host.route(
    'post',
    '/coversave',
    (req, res) => {
      const values = req.body?.values ?? {}
      const rows = coverlib.CUSTOM_IDS.map(() => Object.fromEntries(coverlib.CUSTOM_COLUMNS.map((key) => [key, String(values[key] ?? '').trim().slice(0, 200)])))
      const built = coverlib.buildAllCustom(rows)
      if (built.problems.length) return res.json({ ok: false, message: COVER_ERRORS[built.problems[0].error] })
      try {
        if (coverFile) {
          fs.mkdirSync(path.dirname(coverFile), { recursive: true })
          fs.writeFileSync(coverFile, `${JSON.stringify(rows, null, 1)}\n`)
        }
      } catch (err) {
        log.warn?.(`phone: cover sources not saved: ${String(err?.message ?? err)}`)
        return res.json({ ok: false, message: 'Hat nicht geklappt' })
      }
      customRows = rows
      custom = built
      config = settingsNow()
      res.json({ ok: true, message: 'Gespeichert.' })
    },
    { session: true },
  )
  // the queue of the phone for the display's page
  host.route('get', '/queue', async (_req, res) => res.json(await readQueue()))

  host.onSettings?.((settings) => {
    config = readSettings(settings)
  })

  // ---- start and end --------------------------------------------------------------------------------------------------------------
  // The host does not call stop() (switching the extension off restarts the server): what a run before may have left is put right
  // here - a loop from the phone turned up for its slider goes back to 100 %, and a pairing window cut off by the restart is closed
  // (BlueZ keeps "pairable" without a time limit).
  const tidy = (async () => {
    const listed = await pactl('list', 'sink-inputs')
    if (listed.ok) for (const id of logic.loopbackInputs(listed.stdout)) await pactl('set-sink-input-volume', String(id), '100%')
    await run('bluetoothctl', ['pairable', 'off'])
  })().catch(() => undefined)
  void tidy.then(() => tick())
  const timer = setInterval(() => void tick(), TICK_MS)
  timer.unref?.()
  const watcher = setInterval(() => void watchBox(), WATCH_MS)
  watcher.unref?.()

  return {
    tick,
    watchBox,
    state: stateBody,
    // (the extension is switched off or removed: no loop, no open pairing)
    stop: async () => {
      stopped = true
      clearInterval(timer)
      clearInterval(watcher)
      await ticking
      stopPairing()
      if (makeupKept.id >= 0) await pactl('set-sink-input-volume', String(makeupKept.id), '100%')
      await unloadLoopback()
    },
  }
}
