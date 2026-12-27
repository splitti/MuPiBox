const crypto = require('node:crypto')

const TTL_MS = 10 * 60 * 1000
const MAX_PENDING = 5

const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

function pkce() {
  const codeVerifier = b64url(crypto.randomBytes(32))
  const codeChallenge = b64url(crypto.createHash('sha256').update(codeVerifier).digest())
  return { codeVerifier, codeChallenge }
}

/** The sign-ins started and not yet finished, by their state (an unguessable value only the parents' browser gets). */
function createPending(now = () => Date.now()) {
  const map = new Map()
  const sweep = () => {
    for (const [state, p] of map) if (now() - p.created > TTL_MS) map.delete(state)
  }
  return {
    add(entry) {
      sweep()
      while (map.size >= MAX_PENDING) map.delete(map.keys().next().value)
      const state = b64url(crypto.randomBytes(24))
      map.set(state, { ...entry, created: now(), done: false })
      return state
    },
    /** The entry, null when unknown or too old (V-07). */
    get(state) {
      sweep()
      return typeof state === 'string' ? (map.get(state) ?? null) : null
    },
    take(state) {
      const p = this.get(state)
      if (p) map.delete(state)
      return p
    },
    latest() {
      sweep()
      return [...map.entries()].pop() ?? null
    },
    get size() {
      return map.size
    },
  }
}

/** code and state from the address the browser ended on (pasted by the parents, way 2); null if it has none. */
function parseReturn(text) {
  const raw = String(text ?? '').trim()
  if (!raw) return null
  const at = raw.indexOf('?')
  if (at < 0) return null
  const q = new URLSearchParams(raw.slice(at + 1).split('#')[0])
  const code = q.get('code')
  const state = q.get('state')
  if (!code || !state || code === 'undefined') return null
  return { code, state }
}

/** The redirect address may only be an address the server can allow: scheme://host/path, no port, no query (RB-020). */
const REDIRECT = /^[A-Za-z][A-Za-z0-9+.-]*:\/\/[\w.-]+(\/[\w./-]*)?$/

module.exports = { pkce, createPending, parseReturn, REDIRECT, TTL_MS }
