// Bluetooth remote control: runs the key reader (keys.py) as a child process of the server and hands over what it reports (one JSON
// object per line). When it ends (an error, a restart of the server) it is started again a few seconds later, then more slowly.
'use strict'

const { spawn } = require('node:child_process')
const { readEvent } = require('./logic.js')

/**
 * `command` and `args` start the reader; onEvent(event) gets every report. `spawnFn` and the timers are for the tests.
 * start() runs it, stop() ends it and lets go of the devices (resolves when the child has gone).
 */
function createRunner({ command, args, onEvent, log = console, spawnFn = spawn, setTimer = setTimeout, clearTimer = clearTimeout, now = Date.now }) {
  const state = { running: false, starts: 0, error: '' }
  let child = null
  let stopped = true
  let retry = null
  let delay = 3000

  const launch = () => {
    if (stopped) return
    state.starts++
    let buffer = ''
    const started = now()
    const proc = spawnFn(command, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    child = proc
    state.running = true
    proc.stdout.on('data', (data) => {
      buffer += data.toString('utf8')
      let at = buffer.indexOf('\n')
      while (at >= 0) {
        const line = buffer.slice(0, at).trim()
        buffer = buffer.slice(at + 1)
        const event = line ? readEvent(line) : null
        if (event) {
          if (event.event === 'error') state.error = event.code
          try {
            onEvent(event)
          } catch (error) {
            log.warn(`[remote] handler failed: ${error?.message ?? error}`)
          }
        }
        at = buffer.indexOf('\n')
      }
    })
    proc.stderr?.on('data', (data) => {
      const text = data.toString('utf8').trim()
      if (text) state.error = text.split('\n').pop().slice(0, 120)
    })
    const ended = (reason) => {
      if (child !== proc) return
      child = null
      state.running = false
      if (stopped) return
      // (it ran for a while: start again soon; it ended at once: more and more slowly)
      delay = now() - started > 60000 ? 3000 : Math.min(delay * 2, 5 * 60 * 1000)
      log.warn(`[remote] key reader ended (${reason}) - started again in ${Math.round(delay / 1000)} s`)
      retry = setTimer(() => {
        retry = null
        launch()
      }, delay)
    }
    proc.on('error', (error) => {
      state.error = error.code === 'ENOENT' ? 'python3 is not installed' : String(error.message ?? error)
      ended(state.error)
    })
    proc.on('exit', (code, signal) => ended(signal ? `signal ${signal}` : `code ${code}`))
  }

  return {
    start() {
      if (!stopped) return
      stopped = false
      delay = 3000
      state.error = ''
      launch()
    },
    stop() {
      stopped = true
      if (retry) clearTimer(retry)
      retry = null
      const proc = child
      if (!proc) return Promise.resolve()
      return new Promise((resolve) => {
        const done = () => resolve()
        proc.once('exit', done)
        try {
          proc.kill('SIGTERM')
        } catch {
          done()
        }
        // (a child that does not leave: the next start must not wait for it)
        setTimer(done, 2000)
      })
    },
    kill() {
      stopped = true
      try {
        child?.kill('SIGKILL')
      } catch {
        /* gone already */
      }
    },
    state: () => ({ ...state }),
  }
}

module.exports = { createRunner }
