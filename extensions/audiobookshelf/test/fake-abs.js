// A stand-in for an Audiobookshelf server (the parts of 3.0.1 the extension uses), plus /api/network of the box.
const http = require('node:http')
const crypto = require('node:crypto')

const b64url = (s) => Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const jwt = (payload) => `${b64url('{"alg":"HS256","typ":"JWT"}')}.${b64url(JSON.stringify(payload))}.sig`

/** An item as the minified list of 3.0.1 has it. */
const item = (id, title, { tags = [], cover = true, series = '', author = 'Autor', updatedAt = 1000 } = {}) => ({
  id,
  mediaType: 'book',
  updatedAt,
  media: {
    coverPath: cover ? `/metadata/items/${id}/cover.jpg` : null,
    duration: 600,
    tags,
    metadata: { title, authorName: author, seriesName: series },
  },
})

/** The libraries of the test server (as the real one in ~/development/abs-testserver, a little more). */
function sampleLibraries() {
  return [
    {
      id: 'lib-de',
      name: 'Hörbücher (Deutsch)',
      mediaType: 'book',
      displayOrder: 1,
      items: [
        item('de-1', 'Der Struwwelpeter', { tags: ['Kinder'] }),
        item('de-2', 'Max und Moritz', { tags: ['kinder'], cover: false }),
        item('de-3', 'Faust', { tags: ['Klassiker'] }),
      ],
      series: [],
    },
    {
      id: 'lib-en',
      name: 'Audiobooks (English)',
      mediaType: 'book',
      displayOrder: 2,
      items: [
        item('en-r', 'The Tale of Little Pig Robinson'),
        item('en-c', 'Collection of Beatrix Potter Stories', { cover: false }),
        item('en-1', 'The Tale of Peter Rabbit', { series: 'Peter Rabbit #1' }),
        item('en-2', 'The Tale of Benjamin Bunny', { series: 'Peter Rabbit #2' }),
        item('en-3', 'The Tale of the Flopsy Bunnies', { series: 'Peter Rabbit #3' }),
      ],
      series: [{ id: 'ser-pr', name: 'Peter Rabbit', books: [{ id: 'en-1' }, { id: 'en-2' }, { id: 'en-3' }] }],
    },
    { id: 'lib-pod', name: 'Podcasts', mediaType: 'podcast', displayOrder: 3, items: [], series: [] },
  ]
}

function createFakeAbs(options = {}) {
  const users = {
    mupibox: { id: 'u1', username: 'mupibox', password: 'right-password', permissions: { download: true } },
  }
  const apiKeys = new Set(['valid-api-key'])
  const state = {
    accessTtl: options.accessTtl ?? 3600,
    refresh: new Map(), // refresh token -> user name
    access: new Map(), // access token -> user name
    calls: [],
    loggedOut: [],
    mobileRedirects: ['audiobookshelf://oauth'],
    oidcSessions: new Map(), // cookie -> { state, challenge, redirect }
    network: { onlinestate: 'online', wifi: '' },
    down: false,
    libraries: options.libraries ?? sampleLibraries(),
    // libraryItemId -> { progress, isFinished }
    progress: options.progress ?? {
      'en-1': { progress: 1, isFinished: true },
      'en-r': { progress: 0.42, isFinished: false },
    },
    covers: [],
  }
  let counter = 0
  const tokensFor = (name) => {
    counter += 1
    const access = jwt({
      userId: users[name].id,
      type: 'access',
      exp: Math.floor(Date.now() / 1000) + state.accessTtl,
      n: counter,
    })
    const refresh = jwt({ userId: users[name].id, type: 'refresh', n: counter, r: crypto.randomUUID() })
    state.access.set(access, name)
    state.refresh.set(refresh, name)
    return { access, refresh }
  }
  const userJson = (name, t) => ({
    user: {
      id: users[name].id,
      username: name,
      type: 'user',
      permissions: users[name].permissions,
      accessToken: t?.access,
      refreshToken: t?.refresh ?? null,
    },
  })

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    state.calls.push(url.pathname)
    let body = ''
    req.on('data', (c) => {
      body += c
    })
    req.on('end', () => {
      const send = (status, data, headers = {}) => {
        res.writeHead(status, {
          'Content-Type': typeof data === 'string' ? 'text/plain' : 'application/json',
          ...headers,
        })
        res.end(typeof data === 'string' ? data : JSON.stringify(data))
      }
      if (url.pathname === '/api/network') return send(200, state.network)
      if (state.down) return req.socket.destroy()
      const bearer = String(req.headers.authorization ?? '').replace(/^Bearer /, '')
      switch (url.pathname) {
        case '/status':
          return send(200, {
            app: 'audiobookshelf',
            serverVersion: '3.0.1',
            isInit: true,
            authMethods: ['local', 'openid'],
          })
        case '/login': {
          const { username, password } = JSON.parse(body || '{}')
          if (!users[username] || users[username].password !== password) return send(401, 'Unauthorized')
          const t = tokensFor(username)
          const json = userJson(username, t)
          if (req.headers['x-return-tokens'] !== 'true') json.user.refreshToken = null
          return send(200, json)
        }
        case '/auth/refresh': {
          const old = String(req.headers['x-refresh-token'] ?? '')
          const name = state.refresh.get(old)
          if (!name) return send(401, { error: 'Invalid refresh token' })
          state.refresh.delete(old)
          return send(200, userJson(name, tokensFor(name)))
        }
        case '/api/me': {
          const name = state.access.get(bearer) ?? (apiKeys.has(bearer) ? 'mupibox' : null)
          if (!name) return send(401, 'Unauthorized')
          const mediaProgress = Object.entries(state.progress).map(([libraryItemId, p]) => ({ libraryItemId, ...p }))
          return send(200, {
            id: users[name].id,
            username: name,
            type: 'user',
            permissions: users[name].permissions,
            mediaProgress,
          })
        }
        case '/api/libraries': {
          if (!state.access.get(bearer) && !apiKeys.has(bearer)) return send(401, 'Unauthorized')
          return send(200, {
            libraries: state.libraries.map(({ items: _i, series: _s, ...lib }) => lib),
          })
        }
        case '/logout': {
          const token = String(req.headers['x-refresh-token'] ?? '')
          state.loggedOut.push(token)
          state.refresh.delete(token)
          return send(200, { redirect_url: null })
        }
        case '/auth/openid': {
          const redirect = url.searchParams.get('redirect_uri')
          const ok =
            state.mobileRedirects.includes(redirect) ||
            (state.mobileRedirects.length === 1 && state.mobileRedirects[0] === '*')
          if (!ok) return send(400, 'Invalid redirect_uri')
          const sid = `s${crypto.randomUUID()}`
          state.oidcSessions.set(sid, {
            state: url.searchParams.get('state'),
            challenge: url.searchParams.get('code_challenge'),
            redirect,
          })
          return send(302, '', {
            Location: `http://idp.example/auth?state=${url.searchParams.get('state')}`,
            'Set-Cookie': [`connect.sid=${sid}; Path=/; HttpOnly`, 'auth_method=openid-mobile; Path=/; HttpOnly'],
          })
        }
        case '/auth/openid/callback': {
          const sid = /connect\.sid=([^;]+)/.exec(String(req.headers.cookie ?? ''))?.[1]
          const session = sid && state.oidcSessions.get(sid)
          if (!session) return send(400, 'No session')
          const verifier = url.searchParams.get('code_verifier') ?? ''
          const challenge = crypto
            .createHash('sha256')
            .update(verifier)
            .digest('base64')
            .replace(/\+/g, '-')
            .replace(/\//g, '_')
            .replace(/=+$/, '')
          if (
            challenge !== session.challenge ||
            url.searchParams.get('code') !== 'good-code' ||
            url.searchParams.get('state') !== session.state
          ) {
            return send(302, '', { Location: '/login?error=Unauthorized' })
          }
          state.oidcSessions.delete(sid)
          return send(200, userJson('mupibox', tokensFor('mupibox')))
        }
        default: {
          const signedIn = state.access.get(bearer) || apiKeys.has(bearer)
          const list = /^\/api\/libraries\/([^/]+)\/(items|series)$/.exec(url.pathname)
          if (list) {
            if (!signedIn) return send(401, 'Unauthorized')
            const lib = state.libraries.find((l) => l.id === decodeURIComponent(list[1]))
            if (!lib) return send(404, 'Not found')
            const all = list[2] === 'items' ? lib.items : lib.series
            const limit = Number(url.searchParams.get('limit'))
            const page = Number(url.searchParams.get('page') ?? 0)
            const results = limit ? all.slice(page * limit, page * limit + limit) : []
            return send(200, { results, total: all.length, limit, page })
          }
          const cover = /^\/api\/items\/([^/]+)\/cover$/.exec(url.pathname)
          if (cover) {
            if (!signedIn) return send(401, 'Unauthorized')
            const id = decodeURIComponent(cover[1])
            state.covers.push(id)
            const it = state.libraries.flatMap((l) => l.items).find((i) => i.id === id)
            if (!it?.media.coverPath) return send(404, 'Not found')
            res.writeHead(200, { 'Content-Type': 'image/jpeg' })
            return res.end(Buffer.from(`JPEG-${id}`))
          }
          return send(404, 'Not found')
        }
      }
    })
  })

  return {
    state,
    users,
    apiKeys,
    async start() {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
      this.url = `http://127.0.0.1:${server.address().port}`
      return this.url
    },
    stop: () => new Promise((resolve) => server.close(resolve)),
    /** All tokens the fake handed out (to look for them in logs and files). */
    secrets: () => [...state.access.keys(), ...state.refresh.keys(), ...apiKeys, users.mupibox.password],
  }
}

module.exports = { createFakeAbs, jwt, item, sampleLibraries }
