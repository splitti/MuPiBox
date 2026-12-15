// Bluetooth remote control: what an action does. The player is asked as the display and the buttons extension ask it (its commands on
// localhost). One action after the other; a key that repeats faster than the box answers does not build a queue.
'use strict'

// (so many may wait: the actions that pile up while the player is slow must not play on after the key is let go)
const MAX_WAITING = 3

/** Is something playing? The same test as the player's own: Spotify says "pause", the local player "playing". */
function isPlaying(meta) {
  if (meta?.currentPlayer === 'spotify') return meta.pause === false
  if (meta?.currentPlayer === 'mplayer') return meta.playing === true
  return false
}

/**
 * Is the phone the one to steer? A phone that is connected as the sender of audio (the phone extension) and plays - or that is paused
 * while the box's own player is not playing: then the key wakes the phone again. `phone` is the answer of the phone extension's /now.
 */
function phoneIsTarget(phone, boxMeta) {
  if (!phone || phone.connected !== true) return false
  if (phone.playing === true) return true
  return phone.status === 'paused' && !isPlaying(boxMeta)
}

function createActions({ playerUrl, apiUrl = '', log = console, fetchFn = fetch }) {
  const percent = (step) => Math.min(10, Math.max(1, Math.round(Number(step) || 5)))
  const player = async (command) => {
    const response = await fetchFn(`${playerUrl}/${command}?src=remote`, { signal: AbortSignal.timeout(4000) })
    // (what the player answers is the only way to see that a command arrived: a key that does nothing is told here)
    if (!response.ok) log.warn(`[remote] the player did not take "${command}": HTTP ${response.status}`)
    else log.info(`[remote] ${command}`)
    return response.ok
  }
  const meta = async () => {
    const response = await fetchFn(`${playerUrl}/local`, { signal: AbortSignal.timeout(4000) })
    return response.ok ? await response.json() : null
  }
  // The phone that plays over Bluetooth: its own keys (AVRCP) are the ones to press, the box's player has nothing to skip. A box without
  // the phone extension, or a phone that is not there, gives null: the box's player is steered as before.
  const phoneState = async () => {
    if (!apiUrl) return null
    try {
      const response = await fetchFn(`${apiUrl}/api/ext/phone/now`, { signal: AbortSignal.timeout(4000) })
      return response.ok ? await response.json() : null
    } catch {
      return null
    }
  }
  const phoneKey = async (key) => {
    const response = await fetchFn(`${apiUrl}/api/ext/phone/key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }), signal: AbortSignal.timeout(4000) })
    if (!response.ok) log.warn(`[remote] the phone did not take "${key}": HTTP ${response.status}`)
    else log.info(`[remote] phone ${key}`)
    return response.ok
  }
  // (the player's command, or - when the phone is the one that plays - the same key on the phone)
  const steer = async (boxCommand, phoneKeyName) => {
    const phone = await phoneState()
    if (phone?.connected === true && phoneIsTarget(phone, phone.status === 'paused' ? await meta() : null)) return phoneKey(phoneKeyName ?? boxCommand)
    return player(boxCommand)
  }
  const run = {
    toggle: async () => {
      const phone = await phoneState()
      const box = await meta()
      if (phoneIsTarget(phone, box)) return phoneKey(phone.playing === true ? 'pause' : 'play')
      return player(isPlaying(box) ? 'pause' : 'play')
    },
    next: () => steer('next', 'next'),
    prev: () => steer('previous', 'prev'),
    replay: () => player('replay'),
    volUp: (step) => player(`+${percent(step)}`),
    volDown: (step) => player(`-${percent(step)}`),
    ffwd: () => player('seek+30'),
    rewind: () => player('seek-30'),
    stop: () => player('stop'),
  }
  let waiting = 0
  let chain = Promise.resolve()
  return {
    /** Does the action (a name of ACTIONS; `step`: the percent of a volume action); resolves when it is done, never rejects. */
    do(name, step) {
      if (!Object.hasOwn(run, name)) return Promise.resolve(false)
      if (waiting >= MAX_WAITING) return Promise.resolve(false)
      waiting++
      chain = chain
        .then(() => run[name](step))
        .catch((error) => log.warn(`[remote] ${name} failed: ${error?.message ?? error}`))
        .then(() => {
          waiting--
        })
      return chain.then(() => true)
    },
  }
}

module.exports = { isPlaying, phoneIsTarget, createActions }
