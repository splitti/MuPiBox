// A stand-in for an Audiobookshelf server (the parts of 3.0.1 the extension uses for signing in), plus /api/network of the box.
const http = require('node:http')
const crypto = require('node:crypto')

const b64url = (s) => Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const jwt = (payload) => `${b64url('{"alg":"HS256","typ":"JWT"}')}.${b64url(JSON.stringify(payload))}.sig`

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
          return send(200, { id: users[name].id, username: name, type: 'user', permissions: users[name].permissions })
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
        default:
          return send(404, 'Not found')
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

module.exports = { createFakeAbs, jwt }
