// Phone stream: the parts without side effects - what `pactl`, `bluetoothctl` and `busctl` say, turned into plain values, and the
// text of the status block. api.js does the running of the commands.
'use strict'

const MAC = /^(?:[0-9A-F]{2}:){5}[0-9A-F]{2}$/i

/** How many percent a press of the volume keys changes the box's volume (the player's own step of +5 / -5). */
const VOLUME_STEP = 5
/** How long the box is visible for new devices when the user asks for it (the choices of the setting "pairMinutes"). */
const PAIR_MINUTES = [1, 2, 5]
const DEFAULT_PAIR_MINUTES = 2

/** The settings; whatever is missing or odd is the default. */
function readConfig(settings) {
  const minutes = Number(settings?.pairMinutes)
  return {
    pauseBox: settings?.pauseBox !== false,
    pausePhone: settings?.pausePhone !== false,
    coverLookup: settings?.coverLookup !== false,
    pairMinutes: PAIR_MINUTES.includes(minutes) ? minutes : DEFAULT_PAIR_MINUTES,
  }
}

/** "AA_BB_CC_DD_EE_FF" (the Pulse spelling) -> "AA:BB:CC:DD:EE:FF". */
function macFromPulse(text) {
  const found = /([0-9A-F]{2}(?:_[0-9A-F]{2}){5})/i.exec(String(text))
  return found ? found[1].replace(/_/g, ':').toUpperCase() : null
}

/** The BlueZ object path of a device ("/org/bluez/hci0/dev_AA_BB_CC_DD_EE_FF"), null for anything that is not a MAC. */
function devicePath(mac) {
  return MAC.test(String(mac)) ? `/org/bluez/hci0/dev_${String(mac).toUpperCase().replace(/:/g, '_')}` : null
}

/**
 * The Bluetooth sources of `pactl list sources` (LC_ALL=C): a phone (or a tablet, a laptop) that is connected as the sender of
 * A2DP audio shows up as `bluez_source.<MAC>.a2dp_source` (older PulseAudio: `bluez_input.<MAC>.0`). The monitors of sinks (a
 * Bluetooth headphone) end in ".monitor" and are not meant.
 */
function parseSources(text) {
  const out = []
  for (const block of String(text ?? '').split(/^Source #\d+\s*$/m)) {
    const name = /^\s*Name:\s*(\S+)/m.exec(block)?.[1]
    if (!name || !/^bluez_(?:source|input)\./i.test(name) || name.endsWith('.monitor')) continue
    const mac = macFromPulse(name)
    if (!mac) continue
    const description = /^\s*Description:\s*(.+?)\s*$/m.exec(block)?.[1] ?? ''
    out.push({ name, mac, description, state: /^\s*State:\s*(\w+)/m.exec(block)?.[1]?.toUpperCase() ?? 'SUSPENDED' })
  }
  return out
}

/** `bluetoothctl info <MAC>`: the name the device calls itself, and whether it is connected / paired. */
function parseInfo(text) {
  const field = (key) => new RegExp(`^\\s*${key}:\\s*(.+?)\\s*$`, 'm').exec(String(text ?? ''))?.[1]
  return {
    name: field('Alias') ?? field('Name') ?? '',
    icon: field('Icon') ?? '',
    connected: field('Connected') === 'yes',
    paired: field('Paired') === 'yes',
  }
}

/** The name shown for a device: what it calls itself; the Pulse description is "<Name>" too, or the MAC spelt with dashes. */
function deviceName(info, source) {
  const fromPulse = source?.description && !/^[0-9A-F]{2}([-_:][0-9A-F]{2}){5}$/i.test(source.description) ? source.description : ''
  return info?.name || fromPulse || source?.mac || ''
}

/** `busctl get-property ... Status` -> 'playing' | 'paused' | 'stopped' | ... ('' when it is not a clear answer). */
function parseStatus(text) {
  return /^\s*s\s+"([a-z-]+)"/i.exec(String(text ?? ''))?.[1]?.toLowerCase() ?? ''
}

/**
 * busctl writes a string the way C does: a character outside ASCII as the octal bytes of its UTF-8 (`\303\274` for "ü"), a quote,
 * an apostrophe or a backslash with a backslash before it, `\n` and `\t`, `\xNN`. Back to the real text.
 */
function unescapeC(text) {
  const raw = Buffer.from(String(text ?? ''), 'utf8')
  const simple = { n: 10, t: 9, r: 13, a: 7, b: 8, f: 12, v: 11 }
  const bytes = []
  for (let i = 0; i < raw.length; i++) {
    if (raw[i] !== 92 || i + 1 >= raw.length) {
      bytes.push(raw[i])
      continue
    }
    const next = String.fromCharCode(raw[i + 1])
    if (/[0-7]/.test(next)) {
      let digits = ''
      while (digits.length < 3 && i + 1 < raw.length && /[0-7]/.test(String.fromCharCode(raw[i + 1]))) digits += String.fromCharCode(raw[++i])
      bytes.push(parseInt(digits, 8) & 255)
    } else if (next === 'x' && /^[0-9a-f]{2}$/i.test(raw.subarray(i + 2, i + 4).toString())) {
      bytes.push(parseInt(raw.subarray(i + 2, i + 4).toString(), 16))
      i += 3
    } else {
      bytes.push(simple[next] ?? raw[i + 1])
      i++
    }
  }
  return Buffer.from(bytes).toString('utf8')
}

/**
 * The length of an episode that only a text names: Sveriges Radio's Play app sends "Duration 0" and puts the date line
 * "7 jan. 2020 • Kl 05:45 • 1:21 tim" into artist and album. Hours and minutes from such a line, in ms (the minute is rounded, so half
 * of it is added); 0 when there is no length in the text.
 */
function durationFromText(text) {
  const raw = String(text ?? '')
  const clock = /(\d+):(\d{2})\s*tim\b/i.exec(raw)
  const spoken = raw.replace(/\bKl\s*\d{1,2}[:.]\d{2}/gi, '')
  const hours = /(\d+)\s*tim\w*/i.exec(spoken)
  const mins = /(\d+)\s*min\w*/i.exec(spoken)
  const minutes = clock ? Number(clock[1]) * 60 + Number(clock[2]) : Number(hours?.[1] ?? 0) * 60 + Number(mins?.[1] ?? 0)
  return minutes > 0 ? minutes * 60000 + 30000 : 0
}

/** `busctl get-property ... Track` (a{sv} 3 "Title" s "..." "Artist" s "..."): title, artist, album. */
function parseTrack(text) {
  const raw = String(text ?? '')
  const pick = (key) => {
    const found = new RegExp(`"${key}"\\s+s\\s+"((?:[^"\\\\]|\\\\.)*)"`).exec(raw)?.[1]
    return found ? unescapeC(found) : ''
  }
  return { title: pick('Title'), artist: pick('Artist'), album: pick('Album') }
}

/**
 * `busctl get-property ... Shuffle Repeat` (two lines, `s "off"` each; only a phone that has the settings answers): shuffle is
 * 'off' | 'alltracks' | 'group', repeat 'off' | 'singletrack' | 'alltracks' | 'group'; '' for what is not there.
 */
function parseModes(text) {
  const lines = String(text ?? '').split(/\r?\n/)
  const word = (line) => /^\s*s\s+"([a-z]+)"/i.exec(line ?? '')?.[1]?.toLowerCase() ?? ''
  const shuffle = word(lines[0])
  const repeat = word(lines[1])
  return { shuffle: ['off', 'alltracks', 'group'].includes(shuffle) ? shuffle : '', repeat: ['off', 'singletrack', 'alltracks', 'group'].includes(repeat) ? repeat : '' }
}

/**
 * The two volumes together: what to do now. `synced` is what both had at the last look (-1: not together yet - the box leads),
 * `box` and `phone` what they are now (percent). { to: 'phone' | 'box', value } to set one of them, { to: '', value } when they agree.
 * The phone's slider has 127 steps: a difference below 1 % is the same value. When both moved, the phone wins (it is what is touched).
 */
function volumeSync(synced, box, phone) {
  if (synced < 0) return box === phone ? { to: '', value: box } : { to: 'phone', value: box }
  if (phone !== synced) return phone === box ? { to: '', value: phone } : { to: 'box', value: phone }
  if (box !== synced) return { to: 'phone', value: box }
  return { to: '', value: synced }
}

/** The mode the next press of the button chooses: shuffle on / off; repeat all, one, off (as the player's own button does). */
function nextShuffle(current) {
  return current === 'off' ? 'alltracks' : 'off'
}
function nextRepeat(current) {
  return current === 'off' ? 'alltracks' : current === 'alltracks' || current === 'group' ? 'singletrack' : 'off'
}

/** `busctl get-property ... Position` ("u 135870", milliseconds) -> the position in ms, -1 when it is not a clear answer. */
function parsePosition(text) {
  const found = /^\s*u\s+(\d+)/.exec(String(text ?? ''))
  return found ? Number(found[1]) : -1
}

/** The length of the track in ms from the Track property ("Duration" u 318000), 0 when it is not there. */
function parseDuration(text) {
  const found = /"Duration"\s+u\s+(\d+)/.exec(String(text ?? ''))
  return found ? Number(found[1]) : 0
}

/** Lower case, only letters and digits: so that a show's title and what the phone calls it can be compared. */
function plain(text) {
  return String(text ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/**
 * The play queue of the phone from `busctl --json=short call ... MediaFolder1 ListItems`: the items of the "NowPlaying" folder in the
 * order of the queue (their track number, else the number of the item). Only a BlueZ that browses the phone has this (see docs).
 */
function parseQueue(text) {
  let doc
  try {
    doc = JSON.parse(String(text ?? ''))
  } catch {
    return []
  }
  const map = doc?.data?.[0]
  if (!map || typeof map !== 'object') return []
  const items = []
  for (const [path, props] of Object.entries(map)) {
    const index = /\/NowPlaying\/item(\d+)$/.exec(path)?.[1]
    if (index === undefined) continue
    const meta = props?.Metadata?.data ?? {}
    const title = String(meta.Title?.data ?? props?.Name?.data ?? '')
    if (!title) continue
    items.push({ path, index: Number(index), title, artist: String(meta.Artist?.data ?? ''), album: String(meta.Album?.data ?? ''), number: Number(meta.TrackNumber?.data ?? 0) })
  }
  return items.sort((x, y) => x.number - y.number || x.index - y.index).map(({ path, title, artist, album }) => ({ path, title, artist, album }))
}

/** Is `path` an item of the queue of this device's player? (only such a path is played) */
function isQueueItem(mac, path) {
  const base = devicePath(mac)
  return !!base && String(path).startsWith(`${base}/player0/NowPlaying/item`) && /^\d+$/.test(String(path).slice(`${base}/player0/NowPlaying/item`.length))
}

/** The index of the track that plays now in a queue (by its title; -1 when it is not in the list). */
function currentIndex(items, track) {
  if (!track?.title) return -1
  const same = (item) => item.title === track.title && (!track.artist || !item.artist || item.artist === track.artist)
  return items.findIndex(same)
}

/** The object path of the audio stream of a device (`busctl tree org.bluez --list`): ".../dev_<MAC>/fd0", null when there is none. */
function transportPath(treeText, mac) {
  const base = devicePath(mac)
  if (!base) return null
  return (
    String(treeText ?? '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.startsWith(`${base}/fd`) && /^\d+$/.test(line.slice(`${base}/fd`.length))) ?? null
  )
}

/** `busctl get-property ... MediaTransport1 Volume` ("q 61", 0..127 as AVRCP has it) -> percent, -1 when it is not a clear answer. */
function parseTransportVolume(text) {
  const found = /^\s*q\s+(\d+)/.exec(String(text ?? ''))
  return found && Number(found[1]) <= 127 ? Math.round((Number(found[1]) * 100) / 127) : -1
}

/** Percent -> the value AVRCP wants (0..127). */
function transportValue(percent) {
  return Math.round((Math.min(100, Math.max(0, percent)) * 127) / 100)
}

/** Every "Loopback from ..." input (a start of the extension sets them back to 100 %: a run before may have left one turned up). */
function loopbackInputs(text) {
  const ids = []
  for (const block of String(text ?? '').split('Sink Input #').slice(1)) {
    if (/media\.name = "Loopback from /.test(block)) {
      const id = Number(/^\d+/.exec(block)?.[0])
      if (Number.isInteger(id)) ids.push(id)
    }
  }
  return ids
}

// (Bluetooth input devices: a keyboard, a mouse, a game pad - HID and HID over GATT; such a device would type into the display)
const INPUT_SERVICE = /\b0000(1124|1812)-0000-1000-8000-00805f9b34fb\b|Human Interface Device/i
/** `bluetoothctl info` of a device that just paired: is it an input device (not a phone)? Such a one is not trusted but removed. */
function isInputDevice(infoText) {
  const text = String(infoText ?? '')
  return /^\s*Icon:\s*input-/m.test(text) || INPUT_SERVICE.test(text)
}
/** A line of the agent that asks to allow a service of an input device (answered "no"). */
function isInputServiceRequest(line) {
  return INPUT_SERVICE.test(String(line ?? ''))
}

/** The number of the loopback's sink input in `pactl list sink-inputs` ("Loopback from <device>"), null when there is none. */
function loopbackInput(text, deviceName) {
  for (const block of String(text ?? '').split('Sink Input #').slice(1)) {
    const named = /media\.name = "Loopback from ([^"]*)"/.exec(block)
    if (named && (!deviceName || named[1] === deviceName)) return Number(/^\d+/.exec(block)?.[0])
  }
  return null
}

/**
 * What the loopback's volume (percent) must be to cancel the phone's own attenuation: the phone turns the sound down by its slider
 * cubed (measured, Pixel 9 Pro: -3 dB at 87 %, -14 dB at 56 %, -39 dB at 24 %), PulseAudio's percent is cubed too, so 100 / slider
 * undoes it. Then only the box's volume decides how loud it is. Limited (the quiet end of the slider is mostly noise).
 */
// (at most 150 % - about +10 dB: the phone's slider is read every 2 s at most when no page of the tab is open, and a child who turns
// the phone up from a low setting would get the whole make-up on full sound until then - at 300 % that was +28 dB, clipped)
const MAKEUP_MAX = 150
function makeupPercent(phonePercent) {
  if (!(phonePercent > 0)) return 100
  return Math.min(MAKEUP_MAX, Math.max(100, Math.round(10000 / phonePercent)))
}

/** Whether `pactl list short modules` already has a loopback that takes `sourceName` (PulseAudio's own policy module makes one). */
function hasLoopback(modulesText, sourceName) {
  return String(modulesText ?? '')
    .split('\n')
    .some((line) => /\bmodule-loopback\b/.test(line) && line.includes(`source=${sourceName}`))
}

/** The id `pactl load-module` prints (null when it printed anything else). */
function parseModuleId(text) {
  const id = /^\s*(\d+)\s*$/m.exec(String(text ?? ''))?.[1]
  return id ? Number(id) : null
}

/** Is a box player playing? (Spotify says "pause", the local player "playing" - the same test as the buttons' own.) */
function isPlaying(meta) {
  if (meta?.currentPlayer === 'spotify') return meta.pause === false
  if (meta?.currentPlayer === 'mplayer') return meta.playing === true
  return false
}

/**
 * What "the phone is playing" means: what the phone says over AVRCP; a phone without AVRCP is playing while Pulse has audio
 * flowing from its source (RUNNING).
 */
function isPhonePlaying(source, avrcpStatus) {
  if (!source) return false
  // (a phone that says over AVRCP what it does is believed: its source stays RUNNING for a moment after a pause)
  if (avrcpStatus) return avrcpStatus === 'playing'
  return source.state === 'RUNNING'
}

/** The name the box shows to a phone while it is visible: the name of the box from its config (letters, digits, space . _ -), else null. */
function visibleName(configured) {
  const name = String(configured ?? '').trim()
  return /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,29}$/.test(name) ? name : null
}

/** What the box says when a button of the box opened the pairing (there is no screen to look at); the language of the box's voice. */
function readyText(lang) {
  const code = String(lang ?? '').slice(0, 2).toLowerCase()
  const words = {
    en: 'Bluetooth is ready',
    sv: 'Bluetooth är redo',
    fr: 'Le Bluetooth est prêt',
    es: 'El Bluetooth está listo',
    it: 'Il Bluetooth è pronto',
    nl: 'Bluetooth is klaar',
    da: 'Bluetooth er klar',
    nb: 'Bluetooth er klar',
    fi: 'Bluetooth on valmis',
    pl: 'Bluetooth jest gotowy',
    pt: 'O Bluetooth está pronto',
    tr: 'Bluetooth hazır',
    uk: 'Bluetooth готовий',
    ru: 'Bluetooth готов',
    cs: 'Bluetooth je připraven',
    el: 'Το Bluetooth είναι έτοιμο',
  }
  return words[code] ?? 'Bluetooth ist bereit'
}

/** The lines of the status block (settings page) and the text the display shows. */
function statusRows(view) {
  const rows = []
  if (view.error) rows.push({ label: 'Bluetooth', value: view.error, tone: 'error' })
  if (view.pairing) {
    rows.push({ label: 'Koppeln', value: `Die Box ist sichtbar (noch ${Math.max(1, Math.ceil(view.pairingLeft / 60))} Min.): auf dem Handy in den Bluetooth-Einstellungen „${view.boxName || 'MuPiBox'}“ wählen`, tone: 'warn' })
  }
  if (view.connected) {
    rows.push({ label: 'Gerät', value: view.name || view.mac, tone: 'ok' })
    rows.push({ label: 'Zustand', value: view.playing ? 'Spielt' : 'Verbunden, spielt nichts', tone: view.playing ? 'ok' : 'warn' })
    if (view.title) rows.push({ label: 'Titel', value: view.artist ? `${view.artist} – ${view.title}` : view.title })
  } else if (!view.error) {
    rows.push({ label: 'Gerät', value: 'Kein Handy verbunden', tone: 'warn' })
  }
  return rows
}

module.exports = {
  MAC,
  VOLUME_STEP,
  PAIR_MINUTES,
  DEFAULT_PAIR_MINUTES,
  readConfig,
  macFromPulse,
  devicePath,
  parseSources,
  parseInfo,
  deviceName,
  parseStatus,
  parseTrack,
  durationFromText,
  unescapeC,
  plain,
  parseQueue,
  transportPath,
  parseTransportVolume,
  transportValue,
  isQueueItem,
  currentIndex,
  parseModes,
  nextShuffle,
  volumeSync,
  loopbackInput,
  loopbackInputs,
  isInputDevice,
  isInputServiceRequest,
  MAKEUP_MAX,
  makeupPercent,
  nextRepeat,
  parsePosition,
  parseDuration,
  hasLoopback,
  parseModuleId,
  isPlaying,
  isPhonePlaying,
  readyText,
  visibleName,
  statusRows,
}
