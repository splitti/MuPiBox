/** Before any request: 'unconfigured' | 'away' | 'offline' | 'check'. `network`: what /api/network of the box says (or null). */
function precondition({ server, homeWifi }, network) {
  if (!server) return 'unconfigured'
  const home = String(homeWifi ?? '').trim()
  if (home) {
    const wifi = String(network?.wifi ?? '').trim()
    return wifi !== '' && wifi === home ? 'check' : 'away'
  }
  return network?.onlinestate === 'online' ? 'check' : 'offline'
}

/** How a state is written to the log when the box comes into it. */
const LOG_LEVEL = {
  unconfigured: null,
  away: 'info',
  offline: 'info',
  connected: 'info',
  unreachable: 'error',
  cert: 'error',
  relogin: 'error',
}

const LOG_TEXT = {
  away: 'not in the home network - not connecting',
  offline: 'the box is offline - not connecting',
  connected: 'connected',
  unreachable: 'the server does not answer',
  cert: 'the certificate of the server is not trusted',
  relogin: 'the sign-in is no longer accepted - sign in again in the app',
}

/** Keeps the last state and writes a line only when it changes (no line every minute). */
function createReporter(log) {
  let last = null
  return {
    report(state, detail = '') {
      if (state === last) return false
      last = state
      const level = LOG_LEVEL[state]
      if (!level) return true
      const line = `[audiobookshelf] ${LOG_TEXT[state]}${detail ? ` (${detail})` : ''}`
      if (level === 'error') (log.error ?? log.warn)(line)
      else log.info(line)
      return true
    },
    get last() {
      return last
    },
  }
}

module.exports = { precondition, createReporter, LOG_LEVEL }
