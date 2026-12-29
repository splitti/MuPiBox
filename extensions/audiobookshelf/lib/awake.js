// FA-040: a download is not idle - the box's idle shutdown must not switch it off meanwhile.
//
// TRANSITIONAL, the one place of it (NFA-009, F-047, RB-035): Classic 5.1.9 has no way for an extension to say "not idle".
// idle_shutdown.sh only looks at the player and at the file the display's photos touch (/tmp/mupibox-photos-awake, younger
// than 150 s). So this borrows that file - a justified deviation from "only own files" (NFA-008). With release 1.6.0 the
// core's own function (FA-045, a PR of its own) takes its place: then only this file changes.
//
// Restrictive: the file is touched only while a download loads or waits in the row, never because the extension runs or
// checks. When the last one ends (done, failed, cancelled, the extension stopped), the touching stops and the idle time of
// the box begins anew. A test reads the core's sources: does idle_shutdown.sh still read the file?
const fs = require('node:fs')

const AWAKE_FILE = '/tmp/mupibox-photos-awake'
// (the shutdown counts the file for 150 s: touched every 30 s, a slow card or a busy box still keeps it fresh)
const EVERY_MS = 30 * 1000

/** `busy()`: does a download load or wait? `poke()` when one starts; `stop()` when the extension stops. */
function createAwake({ busy, log, file = AWAKE_FILE, everyMs = EVERY_MS }) {
  let timer = null
  const touch = () => {
    const now = new Date()
    try {
      fs.utimesSync(file, now, now)
    } catch {
      try {
        fs.writeFileSync(file, '')
      } catch {
        // (not writable: the box may switch off as before - D-05 then)
      }
    }
  }
  const tick = () => {
    if (busy()) return touch()
    clearInterval(timer)
    timer = null
    log?.info?.('[audiobookshelf] no download any more: the idle shutdown counts again')
  }
  return {
    poke() {
      if (!busy()) return
      touch()
      if (timer) return
      log?.info?.('[audiobookshelf] a download runs: the box stays on (idle shutdown paused)')
      timer = setInterval(tick, everyMs)
      timer.unref?.()
    },
    get on() {
      return timer !== null
    },
    stop() {
      clearInterval(timer)
      timer = null
    },
  }
}

module.exports = { createAwake, AWAKE_FILE }
