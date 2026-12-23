// The pure parts of the "Hörspiel-Abenteuer" extension: where the second browser window goes, its command line, who may ask for it and when a
// forgotten window is closed. Nothing here touches the box, so the tests run anywhere.
'use strict'

/** The page the window opens: the one of the ARD (the extension opens no other address). */
const START_URL = 'https://abenteuer.ard.de/'

/** The display says "still here" every few seconds while its page is open; a window without a word for this long is closed. */
const ALIVE_LIMIT_MS = 20 * 1000

/** The player changes the volume in steps of this many percent (its /+5 and /-5). */
const VOLUME_STEP = 5

/** The volume setting: 0 = leave the box as it is, else 10 to 100 in steps of 5; anything else counts as 0. */
function volumeSetting(value) {
  const n = Number(value)
  return Number.isInteger(n) && n >= 10 && n <= 100 && n % VOLUME_STEP === 0 ? n : 0
}

/** How many steps up from `current` reach `wanted` (0 when nothing is to be done: no setting, volume unknown or already loud enough). */
function stepsToRaise(current, wanted) {
  if (!wanted || !Number.isFinite(current) || current >= wanted) return 0
  return Math.ceil((wanted - current) / VOLUME_STEP)
}

/** How many steps down put back what was added (`raised` percent). */
function stepsToRestore(raised) {
  return Number.isFinite(raised) && raised > 0 ? Math.ceil(raised / VOLUME_STEP) : 0
}

/** A whole number in [min, max] from a query value; `fallback` when it is none. */
function intIn(value, min, max, fallback) {
  const n = Number(value)
  if (value === undefined || value === '' || !Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.round(n)))
}

/** The screen's size from `xdotool getdisplaygeometry` ("1920 480"); null when it does not look like that. */
function parseScreen(text) {
  const m = /^\s*(\d{3,5})\s+(\d{3,5})\s*$/.exec(String(text ?? ''))
  if (!m) return null
  const w = Number(m[1])
  const h = Number(m[2])
  return w >= 200 && h >= 200 && w <= 16384 && h <= 16384 ? { w, h } : null
}

/**
 * Where the window goes: the query of /open (`x`, `y`, `w`, `h` in screen pixels, `scale` the display's scale) cut to the screen.
 * null when a number is missing or the rectangle is too small to play in.
 */
function parseWindow(query, screen) {
  if (!screen || !query) return null
  for (const key of ['x', 'y', 'w', 'h']) if (query[key] === undefined || query[key] === '') return null
  const x = intIn(query.x, 0, screen.w - 1, 0)
  const y = intIn(query.y, 0, screen.h - 1, 0)
  const w = Math.min(intIn(query.w, 0, screen.w, 0), screen.w - x)
  const h = Math.min(intIn(query.h, 0, screen.h, 0), screen.h - y)
  if (w < 200 || h < 120) return null
  // (the display's scale, in steps of 0.05; a page that is asked for none is drawn like the box's own)
  const scale = Math.round(Math.min(3, Math.max(1, Number(query.scale) || 1)) * 20) / 20
  return { x, y, w, h, scale }
}

/** The arguments of the second Chromium: an app window (no address bar) with a profile of its own, so the box's kiosk keeps its own. */
function chromiumArgs({ url = START_URL, profile, cache, scale = 1, lang = 'de' }) {
  return [
    `--user-data-dir=${profile}`,
    `--disk-cache-dir=${cache}`,
    '--disk-cache-size=33554432',
    `--app=${url}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--noerrdialogs',
    '--disable-infobars',
    '--disable-session-crashed-bubble',
    '--disable-features=Translate,TranslateUI',
    '--password-store=basic',
    '--autoplay-policy=no-user-gesture-required',
    `--lang=${lang}`,
    `--force-device-scale-factor=${scale}`,
  ]
}

/**
 * What the profile of the window starts with: no offer to translate the page (a flag alone did not keep the bar away) and no question
 * about the default browser. Written once; Chromium keeps its own changes after that.
 */
function profilePreferences() {
  return { translate: { enabled: false }, browser: { check_default_browser: false }, profile: { exit_type: 'Normal', exited_cleanly: true } }
}

/** True when a request comes from the box itself: its own display, not a phone in the network (and not through a proxy). */
function fromBox(request) {
  const forwarded = request?.headers?.['x-forwarded-for']
  if (forwarded) return false
  const address = String(request?.socket?.remoteAddress ?? request?.ip ?? '')
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

/** Has the display not said a word for too long? */
function aliveExpired(lastAlive, now, limit = ALIVE_LIMIT_MS) {
  return now - lastAlive > limit
}

/** Is this process the window of this extension (its command line names its profile)? Guards a pid file against a reused number. */
function ownsProcess(cmdline, profile) {
  return typeof cmdline === 'string' && cmdline.length > 0 && cmdline.includes(`--user-data-dir=${profile}`)
}

module.exports = { VOLUME_STEP, volumeSetting, stepsToRaise, stepsToRestore, START_URL, ALIVE_LIMIT_MS, intIn, parseScreen, parseWindow, chromiumArgs, profilePreferences, fromBox, aliveExpired, ownsProcess }
