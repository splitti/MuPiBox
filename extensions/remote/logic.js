// Bluetooth remote control: which key does what. The settings say an action for each key of a remote (play/pause, next, previous,
// louder, quieter); the keys a remote sends are the media keys of the Linux input layer.
'use strict'

// what a key can do (the names the settings store)
const ACTIONS = ['none', 'toggle', 'next', 'prev', 'replay', 'volUp', 'volDown', 'ffwd', 'rewind', 'stop']

// the key codes of Linux (linux/input-event-codes.h) and the setting each one belongs to
const KEY_SLOTS = {
  164: 'playPause', // KEY_PLAYPAUSE
  200: 'playPause', // KEY_PLAYCD
  201: 'playPause', // KEY_PAUSECD
  207: 'playPause', // KEY_PLAY
  163: 'next', // KEY_NEXTSONG
  165: 'prev', // KEY_PREVIOUSSONG
  115: 'volUp', // KEY_VOLUMEUP
  114: 'volDown', // KEY_VOLUMEDOWN
}

// the default of each setting (the manifest has the same ones, see test/remote.test.js)
const DEFAULT_ACTIONS = { playPause: 'toggle', next: 'next', prev: 'prev', volUp: 'volUp', volDown: 'volDown' }
const DEFAULT_STEP = 5

/** The volume step in percent: 1 to 10, 5 when nothing sensible is said. */
function stepOf(value) {
  const n = Math.round(Number(value))
  return Number.isFinite(n) && n >= 1 && n <= 10 ? n : DEFAULT_STEP
}

/** settings -> { actions: { playPause, next, prev, volUp, volDown }, step, device } (only actions that exist; the device name is a part to look for) */
function readSettings(settings) {
  const s = settings && typeof settings === 'object' ? settings : {}
  const actions = {}
  for (const slot of Object.keys(DEFAULT_ACTIONS)) {
    const value = s[slot]
    actions[slot] = typeof value === 'string' && ACTIONS.includes(value) ? value : DEFAULT_ACTIONS[slot]
  }
  const device = typeof s.device === 'string' ? s.device.trim().slice(0, 40) : ''
  return { actions, step: stepOf(s.step), device }
}

/**
 * What a report of the key reader (`{ event: 'key', code, value }`) leads to: `{ action, step, slot }` or null.
 * Pressing (value 1) does the action; holding (value 2) repeats only a volume key, so a held "louder" goes on (the remote may send no
 * repeat at all: then it is one step for each press); letting go does nothing.
 */
function actionFor(settings, event) {
  if (!event || event.event !== 'key') return null
  const slot = KEY_SLOTS[event.code]
  if (!slot) return null
  const action = settings.actions[slot]
  if (action === 'none') return null
  if (event.value === 2 && action !== 'volUp' && action !== 'volDown') return null
  if (event.value !== 1 && event.value !== 2) return null
  return { action, step: settings.step, slot }
}

/** One line of the key reader -> the report (an object with `event`), or null for anything that is not one. */
function readEvent(line) {
  let value
  try {
    value = JSON.parse(String(line))
  } catch {
    return null
  }
  if (!value || typeof value !== 'object' || typeof value.event !== 'string') return null
  switch (value.event) {
    case 'ready':
      return { event: 'ready' }
    case 'device':
      return value.state === 'open' || value.state === 'gone' ? { event: 'device', state: value.state, name: String(value.name ?? '').slice(0, 80) } : null
    case 'key':
      return Number.isInteger(value.code) && Number.isInteger(value.value) ? { event: 'key', code: value.code, value: value.value, name: String(value.name ?? '').slice(0, 80) } : null
    case 'error':
      return { event: 'error', code: String(value.code ?? '').slice(0, 120) }
    default:
      return null
  }
}

module.exports = { ACTIONS, KEY_SLOTS, DEFAULT_ACTIONS, DEFAULT_STEP, stepOf, readSettings, actionFor, readEvent }
