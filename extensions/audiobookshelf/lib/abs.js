const { request, open, cookiesOf } = require('./http.js')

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

function createClient({ server, allowSelfSigned = false, requestFn = request, openFn = open }) {
  const base = normalizeServer(server)
  const call = (path, options = {}) => {
    if (!base) return Promise.reject(absError('bad-url', 'no server address'))
    return requestFn(`${base}${path}`, { allowSelfSigned, ...options })
  }
  const unexpected = (res, what) => absError('server', `${what}: HTTP ${res.status}`, res.status)
  /** A GET of the API with the account's token: the JSON answer; 401/403 is 'auth', 404 'gone'. */
  const getJson = async (path, token, what, options = {}) => {
    const res = await call(path, { headers: { Authorization: `Bearer ${token}` }, ...options })
    if (res.status === 401 || res.status === 403) throw absError('auth', `${what}: not allowed`, res.status)
    if (res.status === 404) throw absError('gone', `${what}: not found`, 404)
    const body = res.json()
    if (res.status !== 200 || body === null) throw unexpected(res, what)
    return body
  }

  return {
    base,

    /** `timeoutMs`: how long to wait for the answer (the quick checks after the server went away wait less). */
    async status(timeoutMs) {
      const res = await call('/status', timeoutMs ? { timeoutMs } : {})
      const body = res.json()
      if (res.status !== 200 || body?.app !== 'audiobookshelf')
        throw absError('server', 'not an Audiobookshelf server', res.status)
      return {
        version: String(body.serverVersion ?? ''),
        authMethods: Array.isArray(body.authMethods) ? body.authMethods : [],
        // (the server's clock, to check the box's before progress heard offline is sent: W-05)
        date: res.headers?.date,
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

    /** The libraries the account sees, in the order set at the server (each with its media type). */
    async libraries(token) {
      const body = await getJson('/api/libraries', token, 'libraries')
      const list = Array.isArray(body.libraries) ? body.libraries : []
      return list
        .map((l) => ({
          id: String(l?.id ?? ''),
          name: String(l?.name ?? ''),
          mediaType: String(l?.mediaType ?? ''),
          order: Number(l?.displayOrder) || 0,
        }))
        .filter((l) => l.id)
        .sort((a, b) => a.order - b.order)
    },

    /** One page of the items of a library (the short form the lists of the web app use). */
    async items(token, libraryId, page, limit) {
      const q = new URLSearchParams({
        limit: String(limit),
        page: String(page),
        minified: '1',
        sort: 'media.metadata.title',
      })
      const body = await getJson(`/api/libraries/${encodeURIComponent(libraryId)}/items?${q}`, token, 'items', {
        maxBytes: 16 * 1024 * 1024,
        timeoutMs: 30000,
      })
      return { total: Number(body.total) || 0, results: Array.isArray(body.results) ? body.results : [] }
    },

    /** One page of the series of a library; the books of each come in the order of the series. */
    async series(token, libraryId, page, limit) {
      const q = new URLSearchParams({ limit: String(limit), page: String(page) })
      const body = await getJson(`/api/libraries/${encodeURIComponent(libraryId)}/series?${q}`, token, 'series', {
        maxBytes: 16 * 1024 * 1024,
        timeoutMs: 30000,
      })
      return { total: Number(body.total) || 0, results: Array.isArray(body.results) ? body.results : [] }
    },

    /** How far the account got in each item: libraryItemId -> { progress 0..1, finished }. */
    async progress(token) {
      const body = await getJson('/api/me', token, 'me', { maxBytes: 16 * 1024 * 1024 })
      const map = new Map()
      for (const p of Array.isArray(body.mediaProgress) ? body.mediaProgress : []) {
        // (a podcast's episode has an episodeId; only books are shown)
        if (!p?.libraryItemId || p.episodeId) continue
        map.set(String(p.libraryItemId), { progress: Number(p.progress) || 0, finished: p.isFinished === true })
      }
      return map
    },

    /** An item with all it has (its audio files with their names, sizes and lengths): for a download and a copy on the box. */
    async item(token, itemId) {
      return getJson(`/api/items/${encodeURIComponent(itemId)}?expanded=1`, token, 'item', {
        maxBytes: 16 * 1024 * 1024,
        timeoutMs: 30000,
      })
    },

    /** Where the account is in an item: { currentTime, finished }, null if it never began it. */
    async mediaProgress(token, itemId) {
      try {
        const body = await getJson(`/api/me/progress/${encodeURIComponent(itemId)}`, token, 'progress')
        return { currentTime: Number(body.currentTime) || 0, finished: body.isFinished === true }
      } catch (error) {
        if (error.kind === 'gone') return null
        throw error
      }
    },

    /**
     * An audio file of an item to download, as it streams (`range`: "bytes=<from>-" to go on). The download route of the
     * server checks the account's right to download (RB-021: 403 without it).
     */
    async download(token, itemId, ino, range) {
      if (!base) throw absError('bad-url', 'no server address')
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(String(itemId)) || !/^[A-Za-z0-9_-]{1,80}$/.test(String(ino)))
        throw absError('bad-url', 'not a file')
      const headers = { Authorization: `Bearer ${token}`, Accept: '*/*', ...(range ? { Range: range } : {}) }
      return openFn(`${base}/api/items/${encodeURIComponent(itemId)}/file/${encodeURIComponent(ino)}/download`, {
        headers,
        allowSelfSigned,
        timeoutMs: 30000,
      })
    },

    /** The cover of an item as a JPEG (at most `width` pixels wide); null if it has none. */
    async cover(token, itemId, width = 400) {
      const q = new URLSearchParams({ width: String(width), format: 'jpeg' })
      const res = await call(`/api/items/${encodeURIComponent(itemId)}/cover?${q}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'image/*' },
        maxBytes: 8 * 1024 * 1024,
        timeoutMs: 20000,
      })
      if (res.status === 401 || res.status === 403) throw absError('auth', 'cover: not allowed', res.status)
      if (res.status === 404) return null
      if (res.status !== 200) throw unexpected(res, 'cover')
      return { type: String(res.headers['content-type'] ?? 'image/jpeg').split(';')[0], bytes: res.bytes }
    },

    /**
     * Opens a playback session of the server for an item (FA-016: the box is a device of the account, its listening shows in
     * the statistics). The files are played as they are (direct play: mpv plays every format the server has).
     * The answer: the session as the box keeps it, the audio files and the chapters; `startTime` is where the account got to
     * (0 for a finished book: the server starts it anew).
     */
    async play(token, itemId, deviceInfo) {
      const res = await call(`/api/items/${encodeURIComponent(itemId)}/play`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: { deviceInfo, forceDirectPlay: true, mediaPlayer: 'mpv', supportedMimeTypes: [] },
        maxBytes: 16 * 1024 * 1024,
        timeoutMs: 30000,
      })
      if (res.status === 401 || res.status === 403) throw absError('auth', 'play: not allowed', res.status)
      if (res.status === 404) throw absError('gone', 'play: not found', 404)
      const body = res.json()
      if (res.status !== 200 || !body?.id) throw unexpected(res, 'play')
      return {
        session: {
          id: String(body.id),
          userId: String(body.userId ?? ''),
          libraryId: String(body.libraryId ?? ''),
          libraryItemId: String(body.libraryItemId ?? itemId),
          bookId: String(body.bookId ?? ''),
          episodeId: null,
          mediaType: 'book',
          displayTitle: String(body.displayTitle ?? ''),
          displayAuthor: String(body.displayAuthor ?? ''),
          duration: Number(body.duration) || 0,
          playMethod: Number(body.playMethod) || 0,
          mediaPlayer: 'mpv',
          startTime: Number(body.startTime ?? body.currentTime) || 0,
          startedAt: Number(body.startedAt) || Date.now(),
        },
        audioTracks: Array.isArray(body.audioTracks) ? body.audioTracks : [],
        chapters: Array.isArray(body.chapters) ? body.chapters : [],
        date: res.headers.date,
      }
    },

    /**
     * Tells an open session of the server where the box is (`currentTime` in the book) and how long it listened since the last
     * time (`timeListened`). `close`: the session ends. A session the server no longer knows (it restarted) is 'gone'.
     */
    async sync(token, sessionId, data, close = false) {
      const res = await call(`/api/session/${encodeURIComponent(sessionId)}/${close ? 'close' : 'sync'}`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: data,
      })
      if (res.status === 401 || res.status === 403) throw absError('auth', 'sync: not allowed', res.status)
      if (res.status === 404) throw absError('gone', 'sync: session not open', 404)
      if (res.status !== 200) throw unexpected(res, 'sync')
      return { date: res.headers.date }
    },

    /**
     * A session the box heard without the server (W-03): the server takes its place in the book only if nothing was heard
     * later on another device (`updatedAt`, FA-024).
     */
    async syncLocal(token, session, deviceInfo) {
      const res = await call('/api/session/local', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: { ...session, deviceInfo },
      })
      if (res.status === 401) throw absError('auth', 'local session: not allowed', res.status)
      // (the item is gone or the account may no longer see it: nothing to keep)
      if (res.status === 403 || res.status === 404) throw absError('gone', 'local session: item not there', res.status)
      if (res.status !== 200) throw unexpected(res, 'local session')
      return true
    },

    /** An audio file of a session as it streams (`range`: the Range header of the player); the answer is passed on. */
    async file(token, contentUrl, range) {
      if (!base) throw absError('bad-url', 'no server address')
      if (!/^\/api\/items\/[A-Za-z0-9_-]+\/file\/[A-Za-z0-9_-]+$/.test(contentUrl))
        throw absError('bad-url', 'not a file')
      const headers = { Authorization: `Bearer ${token}`, Accept: '*/*', ...(range ? { Range: range } : {}) }
      return openFn(`${base}${contentUrl}`, { headers, allowSelfSigned })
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
