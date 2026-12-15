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

function createActions({ playerUrl, log = console, fetchFn = fetch }) {
  const percent = (step) => Math.min(10, Math.max(1, Math.round(Number(step) || 5)))
  const player = async (command) => {
    const response = await fetchFn(`${playerUrl}/${command}?src=remote`, { signal: AbortSignal.timeout(4000) })
    return response.ok
  }
  const meta = async () => {
    const response = await fetchFn(`${playerUrl}/local`, { signal: AbortSignal.timeout(4000) })
    return response.ok ? await response.json() : null
  }
  const run = {
    toggle: async () => player(isPlaying(await meta()) ? 'pause' : 'play'),
    next: () => player('next'),
    prev: () => player('previous'),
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

module.exports = { isPlaying, createActions }
