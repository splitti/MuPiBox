// Bluetooth remote control - the API part (runs in the server of the box): a remote control that is paired over Bluetooth (the pairing
// is done on the Bluetooth page of the box) controls the player: play/pause, next, previous, louder, quieter.
//
//   which key does what (settings)            ->  logic.js
//   the keys of the remote (a Python program) ->  keys.py, run by runner.js
//   what an action does (the player)          ->  actions.js
//
// When the settings are saved, the reader is started anew (the name of the device may have changed).
'use strict'

const path = require('node:path')
const { readSettings, actionFor } = require('./logic.js')
const { createRunner } = require('./runner.js')
const { createActions } = require('./actions.js')

const KEY_NAMES = { 164: 'Play/Pause', 200: 'Play/Pause', 201: 'Play/Pause', 207: 'Play/Pause', 163: 'Nächster Titel', 165: 'Vorheriger Titel', 115: 'Lauter', 114: 'Leiser' }
const ACTION_TEXTS = { toggle: 'Play/Pause', next: 'Nächster Titel', prev: 'Vorheriger Titel', replay: 'Von vorn beginnen', volUp: 'Lauter', volDown: 'Leiser', ffwd: '30 Sekunden vor', rewind: '30 Sekunden zurück', stop: 'Stopp' }

exports.activate = (host, deps = {}) => {
  const log = host.log ?? console
  const makeRunner = deps.createRunner ?? createRunner
  const actions = deps.actions ?? createActions({ playerUrl: host.playerUrl, apiUrl: host.apiUrl, log, fetchFn: deps.fetchFn })
  let settings = readSettings({})
  let runner = null
  const devices = new Map() // name -> true while connected
  let last = null // { at, key, action }

  const onEvent = (event) => {
    if (event.event === 'device') {
      if (event.state === 'open') devices.set(event.name, true)
      else devices.delete(event.name)
      log.info(`[remote] ${event.name || 'device'} ${event.state === 'open' ? 'connected' : 'gone'}`)
      return
    }
    const hit = actionFor(settings, event)
    if (!hit) {
      // (a key the remote sends that does nothing: its code is the one to look for)
      if (event.event === 'key' && event.value === 1) log.info(`[remote] key ${event.code} has no action`)
      return
    }
    if (event.value === 1) last = { at: Date.now(), key: KEY_NAMES[event.code] ?? `Taste ${event.code}`, action: ACTION_TEXTS[hit.action] ?? hit.action }
    actions.do(hit.action, hit.step)
  }

  // (one change after the other: the reader of the settings before has let go of the devices before the new one takes them)
  let chain = Promise.resolve()
  const apply = (raw) => {
    chain = chain
      .then(async () => {
        if (runner) await runner.stop()
        runner = null
        devices.clear()
        settings = readSettings(raw)
        runner = makeRunner({
          command: 'python3',
          args: [path.join(__dirname, 'keys.py'), ...(settings.device ? ['--name', settings.device] : [])],
          onEvent,
          log,
        })
        runner.start()
        log.info(`[remote] looking for a Bluetooth remote${settings.device ? ` named "${settings.device}"` : ''}`)
      })
      .catch((error) => log.warn(`[remote] not started: ${error?.message ?? error}`))
    return chain
  }
  // (the server ends: the reader must not stay behind and hold the device)
  process.once('exit', () => runner?.kill?.())
  if (typeof host.onSettings === 'function') host.onSettings(apply)
  Promise.resolve(host.settings()).then(apply)

  // What it sees and what was pressed last (with the login of the parents): to find out whether the remote arrives
  host.route(
    'get',
    '/state',
    (_req, res) => {
      const run = runner?.state?.() ?? { running: false, error: '' }
      const names = [...devices.keys()]
      const rows = [
        names.length > 0
          ? { label: 'Fernbedienung', value: names.join(', '), tone: 'ok' }
          : { label: 'Fernbedienung', value: run.error ? `Nicht bereit: ${run.error}` : 'Keine verbunden – auf der Bluetooth-Seite der Box koppeln', tone: run.error ? 'error' : 'warn' },
      ]
      if (last) rows.push({ label: 'Zuletzt gedrückt', value: `${last.key} › ${last.action}` })
      res.json({ rows })
    },
    { session: true },
  )

  return { apply, _devices: devices }
}
