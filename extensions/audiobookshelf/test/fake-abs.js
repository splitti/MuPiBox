// A stand-in for an Audiobookshelf server (the parts of 3.0.1 the extension uses), plus /api/network of the box.
const http = require('node:http')
const crypto = require('node:crypto')

const b64url = (s) => Buffer.from(s).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const jwt = (payload) => `${b64url('{"alg":"HS256","typ":"JWT"}')}.${b64url(JSON.stringify(payload))}.sig`

/** An item as the minified list of 3.0.1 has it. */
const item = (
  id,
  title,
  { tags = [], genres = [], cover = true, series = '', author = 'Autor', updatedAt = 1000, size = 2000 } = {},
) => ({
  id,
  mediaType: 'book',
  updatedAt,
  media: {
    coverPath: cover ? `/metadata/items/${id}/cover.jpg` : null,
    duration: 600,
    size,
    tags,
    // (the genres - "Kategorien" in the German web app - are another field than the tags, "Schlagwörter")
    // (series as the real server gives an item with ?expanded=1: the list and the text "Name #3")
    metadata: {
      title,
      authorName: author,
      seriesName: series,
      series: series
        ? [{ id: `ser-${id}`, name: series.replace(/\s+#\S+$/, ''), sequence: /#(\S+)$/.exec(series)?.[1] ?? '' }]
        : [],
      genres,
    },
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
        item('en-c', 'Collection of Beatrix Potter Stories', { cover: false, author: 'Beatrix Potter' }),
        item('en-1', 'The Tale of Peter Rabbit', { series: 'Peter Rabbit #1' }),
        item('en-2', 'The Tale of Benjamin Bunny', { series: 'Peter Rabbit #2' }),
        item('en-3', 'The Tale of the Flopsy Bunnies', { series: 'Peter Rabbit #3' }),
      ],
      series: [{ id: 'ser-pr', name: 'Peter Rabbit', books: [{ id: 'en-1' }, { id: 'en-2' }, { id: 'en-3' }] }],
    },
    { id: 'lib-pod', name: 'Podcasts', mediaType: 'podcast', displayOrder: 3, items: [], series: [] },
  ]
}

/** The audio of the test books: Robinson one file with 3 chapters, the collection two files with one chapter each... and a chapter across both. */
function sampleMedia() {
  const bytes = (n, c) => Buffer.alloc(n, c)
  return {
    'en-r': {
      title: 'The Tale of Little Pig Robinson',
      duration: 300,
      files: [{ ino: '7001', start: 0, duration: 300, title: 'robinson.m4b', bytes: bytes(3000, 1) }],
      chapters: [
        { id: 0, start: 0, end: 100, title: 'Chapter I' },
        { id: 1, start: 100, end: 200, title: 'Chapter II' },
        { id: 2, start: 200, end: 300, title: 'Chapter III' },
      ],
    },
    'en-c': {
      title: 'Collection of Beatrix Potter Stories',
      duration: 200,
      files: [
        { ino: '7101', start: 0, duration: 120, title: '01 First.mp3', bytes: bytes(1200, 2) },
        { ino: '7102', start: 120, duration: 80, title: '02 Second.mp3', bytes: bytes(800, 3) },
      ],
      // (one chapter goes on into the second file: the files are the tracks)
      chapters: [
        { id: 0, start: 0, end: 150, title: 'Part one' },
        { id: 1, start: 150, end: 200, title: 'Part two' },
      ],
    },
    'en-1': {
      title: 'The Tale of Peter Rabbit',
      duration: 100,
      files: [{ ino: '7201', start: 0, duration: 100, title: 'peter.mp3', bytes: bytes(1000, 4) }],
      chapters: [],
    },
  }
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
    // what plays: libraryItemId -> { title, duration, files: [{ ino, start, duration, title, bytes }], chapters }
    media: options.media ?? sampleMedia(),
    sessions: new Map(),
    sessionCount: 0,
    syncs: [],
    localSessions: [],
    fileCalls: [],
    breakFiles: false,
    // downloads (/file/:ino/download): the calls, so many that break off in the middle, so many with a wrong size, a file that hangs
    downloadCalls: [],
    breakDownloads: 0,
    shortDownloads: 0,
    hangDownloads: false,
    // the server's clock runs this far from the box's (W-05)
    clockOffsetMs: 0,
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
          ...(state.clockOffsetMs ? { Date: new Date(Date.now() + state.clockOffsetMs).toUTCString() } : {}),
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
          const play = /^\/api\/items\/([^/]+)\/play$/.exec(url.pathname)
          if (play) {
            if (!signedIn) return send(401, 'Unauthorized')
            const id = decodeURIComponent(play[1])
            const media = state.media[id]
            if (!media) return send(404, 'Not found')
            const p = state.progress[id]
            const sid = `ses-${++state.sessionCount}`
            const startTime = p && !p.isFinished ? (p.currentTime ?? p.progress * media.duration) : 0
            state.sessions.set(sid, { itemId: id, currentTime: startTime, timeListening: 0, open: true })
            state.deviceInfo = JSON.parse(body || '{}').deviceInfo
            return send(200, {
              id: sid,
              userId: 'u1',
              libraryId: 'lib-en',
              libraryItemId: id,
              bookId: `book-${id}`,
              displayTitle: media.title,
              displayAuthor: 'Beatrix Potter',
              duration: media.duration,
              playMethod: 0,
              startTime,
              currentTime: startTime,
              startedAt: Date.now(),
              audioTracks: media.files.map((f, i) => ({
                index: i + 1,
                startOffset: f.start,
                duration: f.duration,
                title: f.title,
                contentUrl: `/api/items/${id}/file/${f.ino}`,
                mimeType: 'audio/mpeg',
              })),
              chapters: media.chapters,
            })
          }
          const session = /^\/api\/session\/([^/]+)\/(sync|close)$/.exec(url.pathname)
          if (session) {
            if (!signedIn) return send(401, 'Unauthorized')
            const s = state.sessions.get(session[1])
            if (!s?.open) return send(404, 'Not found')
            const data = JSON.parse(body || '{}')
            state.syncs.push({ id: session[1], kind: session[2], ...data })
            s.currentTime = data.currentTime
            s.timeListening += Number(data.timeListened) || 0
            if (session[2] === 'close') s.open = false
            const duration = state.media[s.itemId].duration
            state.progress[s.itemId] = {
              progress: Math.min(1, data.currentTime / duration),
              currentTime: data.currentTime,
              isFinished: data.currentTime >= duration - 1,
              lastUpdate: Date.now(),
            }
            return send(200, 'OK')
          }
          if (url.pathname === '/api/session/local' && req.method === 'POST') {
            if (!signedIn) return send(401, 'Unauthorized')
            const data = JSON.parse(body || '{}')
            state.localSessions.push(data)
            const media = state.media[data.libraryItemId]
            if (!media) return send(404, 'Media item not found')
            const p = state.progress[data.libraryItemId]
            // (as the server does it: a place heard later on another device stays - FA-024)
            if (!p?.lastUpdate || p.lastUpdate <= data.updatedAt)
              state.progress[data.libraryItemId] = {
                progress: Math.min(1, data.currentTime / media.duration),
                currentTime: data.currentTime,
                isFinished: data.currentTime >= media.duration - 1,
                lastUpdate: data.updatedAt,
              }
            return send(200, 'OK')
          }
          const expanded = /^\/api\/items\/([^/]+)$/.exec(url.pathname)
          if (expanded) {
            if (!signedIn) return send(401, 'Unauthorized')
            const id = decodeURIComponent(expanded[1])
            const media = state.media[id]
            const listed = state.libraries
              .flatMap((l) => l.items.map((i) => ({ ...i, libraryId: l.id })))
              .find((i) => i.id === id)
            if (!media || !listed) return send(404, 'Not found')
            return send(200, {
              id,
              libraryId: listed.libraryId,
              media: {
                id: `book-${id}`,
                duration: media.duration,
                metadata: {
                  title: media.title,
                  authorName: listed.media.metadata.authorName,
                  seriesName: listed.media.metadata.seriesName,
                  series: listed.media.metadata.series,
                },
                chapters: media.chapters,
                audioFiles: media.files.map((f, i) => ({
                  index: i + 1,
                  ino: f.ino,
                  duration: f.duration,
                  metadata: { filename: f.title, ext: `.${f.title.split('.').pop()}`, size: f.bytes.length },
                })),
              },
            })
          }
          const progressOf = /^\/api\/me\/progress\/([^/]+)$/.exec(url.pathname)
          if (progressOf) {
            if (!signedIn) return send(401, 'Unauthorized')
            const p = state.progress[decodeURIComponent(progressOf[1])]
            if (!p) return send(404, 'Not found')
            const media = state.media[decodeURIComponent(progressOf[1])]
            return send(200, {
              currentTime: p.currentTime ?? p.progress * (media?.duration ?? 0),
              isFinished: p.isFinished === true,
            })
          }
          const dl = /^\/api\/items\/([^/]+)\/file\/([^/]+)\/download$/.exec(url.pathname)
          if (dl) {
            const name = state.access.get(bearer) ?? (apiKeys.has(bearer) ? 'mupibox' : null)
            if (!name) return send(401, 'Unauthorized')
            if (!users[name].permissions.download) return send(403, 'Forbidden')
            const media = state.media[decodeURIComponent(dl[1])]
            const f = media?.files.find((x) => x.ino === dl[2])
            if (!f) return send(404, 'Not found')
            state.downloadCalls.push({ ino: f.ino, range: req.headers.range ?? '' })
            if (state.hangDownloads) {
              res.writeHead(200, { 'Content-Type': 'audio/mpeg', 'Content-Length': f.bytes.length })
              return res.write(f.bytes.subarray(0, 10))
            }
            const bytes = state.shortDownloads > 0 ? f.bytes.subarray(0, f.bytes.length - 10) : f.bytes
            if (state.shortDownloads > 0) state.shortDownloads--
            const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''))
            const from = m?.[1] ? Number(m[1]) : 0
            const to = m?.[2] ? Math.min(Number(m[2]), bytes.length - 1) : bytes.length - 1
            if (from >= bytes.length) return send(416, 'Range Not Satisfiable')
            const part = bytes.subarray(from, to + 1)
            res.writeHead(m ? 206 : 200, {
              'Content-Type': 'audio/mpeg',
              'Accept-Ranges': 'bytes',
              'Content-Length': part.length,
              ...(m ? { 'Content-Range': `bytes ${from}-${to}/${bytes.length}` } : {}),
            })
            if (state.breakDownloads > 0) {
              state.breakDownloads--
              res.write(part.subarray(0, Math.floor(part.length / 2)))
              return setTimeout(() => req.socket.destroy(), 20)
            }
            return res.end(part)
          }
          const file = /^\/api\/items\/([^/]+)\/file\/([^/]+)$/.exec(url.pathname)
          if (file) {
            if (!signedIn) return send(401, 'Unauthorized')
            const media = state.media[decodeURIComponent(file[1])]
            const f = media?.files.find((x) => x.ino === file[2])
            if (!f) return send(404, 'Not found')
            state.fileCalls.push({ ino: f.ino, range: req.headers.range ?? '' })
            const bytes = f.bytes
            const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''))
            const from = m?.[1] ? Number(m[1]) : 0
            const to = m?.[2] ? Math.min(Number(m[2]), bytes.length - 1) : bytes.length - 1
            const part = bytes.subarray(from, to + 1)
            res.writeHead(m ? 206 : 200, {
              'Content-Type': 'audio/mpeg',
              'Accept-Ranges': 'bytes',
              'Content-Length': part.length,
              ...(m ? { 'Content-Range': `bytes ${from}-${to}/${bytes.length}` } : {}),
            })
            // (a number: so many answers break off in the middle, then they come whole)
            if (state.breakFiles) {
              if (typeof state.breakFiles === 'number') state.breakFiles--
              res.write(part.subarray(0, Math.floor(part.length / 2)))
              return setTimeout(() => req.socket.destroy(), 20)
            }
            return res.end(part)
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

module.exports = { createFakeAbs, jwt, item, sampleLibraries, sampleMedia }
