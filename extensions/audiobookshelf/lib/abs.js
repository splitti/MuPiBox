const { request, cookiesOf } = require('./http.js')

function absError(kind, message, status) {
  const error = new Error(message)
  error.kind = kind
  if (status) error.status = status
  return error
}

/** The address as the box keeps it: http(s)://host[:port][/path] without a slash at the end; '' if it is none. */
function normalizeServer(raw) {
  const text = String(raw ?? '').trim()
  if (!/^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(text)) return ''
  try {
    const url = new URL(text)
    if (url.username || url.password) return ''
    return `${url.protocol}//${url.host}${url.pathname}`.replace(/\/+$/, '')
  } catch {
    return ''
  }
}

/** The user as the box keeps it (no tokens). */
function userOf(body) {
  const u = body?.user ?? body
  return {
    id: String(u?.id ?? ''),
    username: String(u?.username ?? ''),
    type: String(u?.type ?? ''),
    canDownload: u?.permissions?.download === true,
  }
}

function createClient({ server, allowSelfSigned = false, requestFn = request }) {
  const base = normalizeServer(server)
  const call = (path, options = {}) => {
    if (!base) return Promise.reject(absError('bad-url', 'no server address'))
    return requestFn(`${base}${path}`, { allowSelfSigned, ...options })
  }
  const unexpected = (res, what) => absError('server', `${what}: HTTP ${res.status}`, res.status)

  return {
    base,

    async status() {
      const res = await call('/status')
      const body = res.json()
      if (res.status !== 200 || body?.app !== 'audiobookshelf')
        throw absError('server', 'not an Audiobookshelf server', res.status)
      return {
        version: String(body.serverVersion ?? ''),
        authMethods: Array.isArray(body.authMethods) ? body.authMethods : [],
      }
    },

    async loginLocal(username, password) {
      const res = await call('/login', {
        method: 'POST',
        headers: { 'x-return-tokens': 'true' },
        body: { username, password },
        timeoutMs: 20000,
      })
      if (res.status === 401) throw absError('auth', 'wrong user name or password', 401)
      if (res.status === 429) throw absError('rate', 'too many attempts', 429)
      const body = res.json()
      if (res.status !== 200 || !body?.user?.accessToken) throw unexpected(res, 'login')
      return { user: userOf(body), accessToken: body.user.accessToken, refreshToken: body.user.refreshToken ?? '' }
    },

    async refresh(refreshToken) {
      const res = await call('/auth/refresh', { method: 'POST', headers: { 'x-refresh-token': refreshToken } })
      if (res.status === 401 || res.status === 403) throw absError('auth', 'refresh token not accepted', res.status)
      const body = res.json()
      if (res.status !== 200 || !body?.user?.accessToken) throw unexpected(res, 'refresh')
      return {
        user: userOf(body),
        accessToken: body.user.accessToken,
        refreshToken: body.user.refreshToken || refreshToken,
      }
    },

    async me(token) {
      const res = await call('/api/me', { headers: { Authorization: `Bearer ${token}` } })
      if (res.status === 401 || res.status === 403) throw absError('auth', 'token not accepted', res.status)
      const body = res.json()
      if (res.status !== 200 || !body?.id) throw unexpected(res, 'me')
      return userOf(body)
    },

    async logout(refreshToken) {
      const res = await call('/logout', { method: 'POST', headers: { 'x-refresh-token': refreshToken } })
      return res.status === 200
    },

    /** Step 1 of OIDC: the address of the provider's login page and the cookies of the server's session for this sign-in. */
    async oidcStart({ redirectUri, codeChallenge, state }) {
      const q = new URLSearchParams({
        code_challenge: codeChallenge,
        code_challenge_method: 'S256',
        redirect_uri: redirectUri,
        client_id: 'MuPiBox',
        response_type: 'code',
        state,
      })
      const res = await call(`/auth/openid?${q}`)
      if (res.status === 302 && res.headers.location)
        return { authUrl: String(res.headers.location), cookies: cookiesOf(res) }
      if (res.status === 400 && /redirect_uri/i.test(res.text))
        throw absError('redirect', 'redirect address not allowed by the server', 400)
      throw absError('oidc', `OIDC not available: HTTP ${res.status}`, res.status)
    },

    /** Step 3 of OIDC: the code from the provider (through the redirect) against the tokens, with the session cookies of step 1. */
    async oidcFinish({ cookies, state, code, codeVerifier }) {
      const q = new URLSearchParams({ state, code, code_verifier: codeVerifier })
      const res = await call(`/auth/openid/callback?${q}`, {
        headers: { Cookie: cookies.join('; ') },
        timeoutMs: 20000,
      })
      const body = res.json()
      if (res.status === 200 && body?.user?.accessToken)
        return { user: userOf(body), accessToken: body.user.accessToken, refreshToken: body.user.refreshToken ?? '' }
      if (res.status === 400 && /session/i.test(res.text))
        throw absError('expired', 'the sign-in session of the server is gone', 400)
      // (the web flow's answer to a failure: back to the login page with the reason)
      if (res.status === 302 || res.status === 401)
        throw absError('auth', 'the server did not accept the sign-in', res.status)
      throw unexpected(res, 'oidc callback')
    },
  }
}

module.exports = { createClient, normalizeServer, userOf }
