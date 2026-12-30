// node --test extensions/audiobookshelf/test/*.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const http = require('node:http')
const https = require('node:https')

const { activate, _forTests } = require('../api.js')
const { normalizeServer, createClient } = require('../lib/abs.js')
const { precondition, createReporter } = require('../lib/connection.js')
const { createStore } = require('../lib/store.js')
const { parseReturn, createPending, REDIRECT, TTL_MS } = require('../lib/oidc.js')
const { expiryOf } = require('../lib/account.js')
const { request } = require('../lib/http.js')
const { createFakeAbs, jwt } = require('./fake-abs.js')

const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'))
const en = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'i18n', 'en.json'), 'utf8'))

// ---- a box around the API part ----

function createHost({ settings, apiUrl, dataDir }) {
  const lines = []
  const routes = {}
  const listeners = []
  let current = { ...settings }
  const host = {
    id: 'audiobookshelf',
    dataDir: dataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'abs-ext-')),
    apiUrl,
    log: {
      info: (l) => lines.push(['info', l]),
      warn: (l) => lines.push(['warn', l]),
      error: (l) => lines.push(['error', l]),
    },
    settings: () => Promise.resolve(current),
    onSettings: (fn) => listeners.push(fn),
    route: (method, sub, handler, options) => {
      routes[`${method} ${sub}`] = { handler, session: options?.session === true }
    },
  }
  const call = async (method, sub, { body, query, headers } = {}) => {
    const route = routes[`${method} ${sub}`]
    assert.ok(route, `no route ${method} ${sub}`)
    return new Promise((resolve) => {
      const out = { status: 200, body: undefined, headers: {} }
      const res = {
        headersSent: false,
        status(code) {
          out.status = code
          return res
        },
        type(t) {
          out.headers['content-type'] = t
          return res
        },
        json(data) {
          out.body = data
          resolve(out)
        },
        send(data) {
          out.body = data
          resolve(out)
        },
        redirect(code, location) {
          out.status = code
          out.headers.location = location
          resolve(out)
        },
      }
      const req = {
        body: body ?? {},
        query: query ?? {},
        headers: { host: 'box.local', ...(headers ?? {}) },
        protocol: 'http',
      }
      Promise.resolve(route.handler(req, res)).catch((error) => resolve({ status: 500, body: String(error) }))
    })
  }
  const change = async (patch) => {
    current = { ...current, ...patch }
    for (const fn of listeners) await fn(current)
  }
  /** A setting written as the player part does (host.settings.set): undefined takes it away. */
  const set = (key, value) => {
    current = { ...current }
    if (value === undefined) delete current[key]
    else current[key] = value
  }
  return { host, routes, lines, call, change, set }
}

async function setup(t, settings = {}, options = {}) {
  const abs = createFakeAbs(options)
  const url = await abs.start()
  const box = createHost({
    settings: { server: url, authMethod: 'local', homeWifi: '', allowSelfSigned: false, oidcRedirect: '', ...settings },
    apiUrl: url,
    dataDir: options.dataDir,
  })
  const ext = activate(box.host, { checkEveryMs: 3600000, now: options.now, ...(options.ext ?? {}) })
  await ext.ready
  t.after(async () => {
    ext.stop()
    await abs.stop()
  })
  return { abs, url, box, ext }
}

// (the page has two blocks: the check under the address - /check - and the state of the sign-in - /state)
const rows = async (box) =>
  Object.fromEntries(
    [...(await box.call('get', '/check')).body.rows, ...(await box.call('get', '/state')).body.rows].map((r) => [
      r.label,
      r,
    ]),
  )
const logText = (box) => box.lines.map((l) => l[1]).join('\n')

// ---- manifest ----

test('manifest: hostApi 23, a page of its own, every setting on the page, choices = options', () => {
  assert.equal(manifest.hostApi, 23)
  assert.equal(manifest.ui.place, 'system')
  assert.deepEqual(manifest.resources, {})
  const keys = manifest.ui.items.filter((i) => i.key).map((i) => i.key)
  // (tagFilter, the text field before 1.5.0, has no field any more: it stays a setting only to be taken over once and to be
  // reset by "Alle Daten löschen" - FA-041; the tags chosen are a list of the API part, lib/selection.js)
  assert.deepEqual([...keys, 'tagFilter'].sort(), Object.keys(manifest.settings).sort())
  const tags = manifest.ui.items.find((i) => i.type === 'checklist' && i.state === '/api/ext/audiobookshelf/filtertags')
  assert.equal(tags.post, '/api/ext/audiobookshelf/filterpick')
  assert.match(tags.help, /‚Schlagwörter‘ \(nicht ‚Kategorien‘\)/)
  const method = manifest.ui.items.find((i) => i.key === 'authMethod')
  assert.deepEqual(
    method.choices.map((c) => c.value),
    manifest.settings.authMethod.options,
  )
  for (const item of manifest.ui.items.filter((i) => ['status', 'form'].includes(i.type))) {
    for (const part of ['state', 'form', 'post'].filter((p) => item[p]))
      assert.match(item[part], /^\/api\/ext\/audiobookshelf\/[a-z]{1,30}$/)
  }
  // no secret setting: tokens and the API key are in the encrypted file of the data folder (settings go into every backup)
  assert.ok(Object.values(manifest.settings).every((s) => s.type !== 'secret'))
})

test('manifest: the patterns accept what they should', () => {
  const server = new RegExp(manifest.settings.server.pattern)
  for (const ok of ['', 'http://192.168.1.10:13378', 'https://abs.example.org', 'https://example.org/audiobookshelf'])
    assert.ok(server.test(ok), ok)
  for (const bad of ['ftp://x', 'abs.example.org', 'http://x/?a=1', 'http:// x']) assert.ok(!server.test(bad), bad)
  const redirect = new RegExp(manifest.settings.oidcRedirect.pattern)
  for (const ok of ['', 'audiobookshelf://oauth', 'http://mupibox/api/ext/audiobookshelf/oidc'])
    assert.ok(redirect.test(ok), ok)
  for (const bad of ['http://mupibox:8200/x', 'http://box/x?y=1']) assert.ok(!redirect.test(bad), bad)
  assert.ok(new RegExp(manifest.settings.homeWifi.pattern).test('x'.repeat(32)))
  assert.ok(!new RegExp(manifest.settings.homeWifi.pattern).test('x'.repeat(33)))
})

test('NFA-007: no special way for one plugin - the code asks no Home Assistant, MQTT or other extension; the player part only uses the host of the player', () => {
  const root = path.join(__dirname, '..')
  const files = [
    'api.js',
    'player.js',
    'display.js',
    'carousel.js',
    ...fs.readdirSync(path.join(root, 'lib')).map((f) => `lib/${f}`),
  ]
  for (const file of files) {
    // (the code without its comments)
    const code = fs
      .readFileSync(path.join(root, file), 'utf8')
      .split('\n')
      .filter((line) => !/^\s*(\/\/|\/\*|\*)/.test(line))
      .map((line) => line.replace(/\s\/\/ .*$/, ''))
      .join('\n')
    assert.doesNotMatch(
      code,
      /home.?assistant|mqtt|:8123|\/ext\/(?!audiobookshelf|\$\{(ID|api\.id)\})|extensions\/(?!audiobookshelf)/i,
      file,
    )
  }
  const player = fs.readFileSync(path.join(root, 'player.js'), 'utf8')
  const used = new Set([...player.matchAll(/host\.([a-zA-Z]+)/g)].map((m) => m[1]))
  // (the settings and a route: for "Alle Daten löschen" only, NFA-008)
  assert.deepEqual([...used].sort(), ['albums', 'dataDir', 'engine', 'meta', 'playback', 'route', 'settings'])
})

test('i18n: every German text of the manifest and of the API part has an English one', () => {
  const texts = [manifest.name, manifest.description, manifest.ui.title, manifest.ui.help]
  for (const item of manifest.ui.items) {
    texts.push(item.label)
    if (item.help) texts.push(item.help)
    if (item.confirm) texts.push(item.confirm)
    for (const c of item.choices ?? []) texts.push(c.label)
  }
  texts.push(..._forTests.TEXTS)
  // (names that are the same in English)
  const same = new Set(['Audiobookshelf', 'API-Key', 'OpenID Connect (OIDC)', 'Server', 'Status'])
  const missing = [...new Set(texts)].filter((t) => !(t in en) && !same.has(t))
  assert.deepEqual(missing, [])
  for (const [de, text] of Object.entries(en))
    assert.equal((de.match(/\{\}/g) ?? []).length, (text.match(/\{\}/g) ?? []).length, de)
})

// ---- settings, addresses ----

test('normalizeServer: http(s) with host, port and path, no slash at the end; anything else is none', () => {
  assert.equal(normalizeServer(' http://abs.local:13378/ '), 'http://abs.local:13378')
  assert.equal(normalizeServer('https://x.org/audiobookshelf/'), 'https://x.org/audiobookshelf')
  assert.equal(normalizeServer('ftp://x'), '')
  assert.equal(normalizeServer('http://user:pw@x'), '')
  assert.equal(normalizeServer(''), '')
  const s = _forTests.readSettings({
    server: 'http://a/',
    authMethod: 'weird',
    homeWifi: '  Home ',
    allowSelfSigned: 'yes',
  })
  assert.deepEqual(s, {
    server: 'http://a',
    authMethod: 'local',
    homeWifi: 'Home',
    allowSelfSigned: false,
    oidcRedirect: '',
    tagFilter: '',
  })
})

test('originOf: the address the app is opened with; a strange Host header gives none', () => {
  assert.equal(_forTests.originOf({ headers: { host: 'mupibox' }, protocol: 'http' }), 'http://mupibox')
  assert.equal(
    _forTests.originOf({ headers: { host: '192.168.1.5:8200' }, protocol: 'http' }),
    'http://192.168.1.5:8200',
  )
  assert.equal(_forTests.originOf({ headers: { host: 'a"><script>' }, protocol: 'http' }), null)
})

// ---- FA-003, FA-018: when to connect and how loud ----

test('precondition: home network set -> only in that WiFi (a LAN cable is away); none -> only online', () => {
  const server = 'http://abs'
  assert.equal(precondition({ server: '', homeWifi: '' }, { onlinestate: 'online' }), 'unconfigured')
  assert.equal(precondition({ server, homeWifi: 'Home' }, { wifi: 'Home', onlinestate: 'online' }), 'check')
  assert.equal(precondition({ server, homeWifi: 'Home' }, { wifi: 'Cafe', onlinestate: 'online' }), 'away')
  assert.equal(precondition({ server, homeWifi: 'Home' }, { wifi: '', onlinestate: 'online' }), 'away')
  assert.equal(precondition({ server, homeWifi: 'Home' }, null), 'away')
  // (the local server works without internet: only the WiFi counts)
  assert.equal(precondition({ server, homeWifi: 'Home' }, { wifi: 'Home', onlinestate: 'offline' }), 'check')
  assert.equal(precondition({ server, homeWifi: '' }, { onlinestate: 'online' }), 'check')
  assert.equal(precondition({ server, homeWifi: '' }, { onlinestate: 'offline' }), 'offline')
  assert.equal(precondition({ server, homeWifi: '' }, null), 'offline')
})

test('reporter: away and offline are info, failures are errors, each only once until the state changes', () => {
  const lines = []
  const r = createReporter({
    info: (l) => lines.push(['info', l]),
    warn: (l) => lines.push(['warn', l]),
    error: (l) => lines.push(['error', l]),
  })
  r.report('away')
  r.report('away')
  r.report('unreachable')
  r.report('unreachable')
  r.report('connected')
  r.report('relogin')
  r.report('offline')
  assert.deepEqual(
    lines.map((l) => l[0]),
    ['info', 'error', 'info', 'error', 'info'],
  )
})

// ---- FA-021: the encrypted account ----

test('store: encrypted, mode 600, nothing readable in the file, another key cannot read it', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-store-'))
  const store = createStore(dir)
  assert.equal(store.load(), null)
  store.save({
    server: 'http://abs',
    method: 'local',
    user: { username: 'mupibox' },
    accessToken: 'AAA-secret-access',
    refreshToken: 'RRR-secret-refresh',
  })
  const raw = fs.readFileSync(store.file, 'utf8')
  assert.ok(!raw.includes('secret') && !raw.includes('mupibox'))
  assert.equal(fs.statSync(store.file).mode & 0o777, 0o600)
  assert.equal(fs.statSync(path.join(dir, 'key.bin')).mode & 0o777, 0o600)
  assert.equal(store.load().refreshToken, 'RRR-secret-refresh')
  fs.writeFileSync(path.join(dir, 'key.bin'), Buffer.alloc(32, 7))
  assert.equal(store.load(), null)
  assert.equal(store.unreadable(), true)
})

test('expiryOf: the exp of a JWT, 0 without', () => {
  assert.equal(expiryOf(jwt({ exp: 123 })), 123)
  assert.equal(expiryOf('not-a-jwt'), 0)
})

// ---- OIDC helpers ----

test('parseReturn: code and state from the pasted address; nothing without them', () => {
  assert.deepEqual(parseReturn('audiobookshelf://oauth?code=abc&state=xyz'), { code: 'abc', state: 'xyz' })
  assert.deepEqual(parseReturn(' http://box/api/ext/audiobookshelf/oidc?state=s1&code=c1#x '), {
    code: 'c1',
    state: 's1',
  })
  assert.equal(parseReturn('audiobookshelf://oauth?code=undefined&state=xyz'), null)
  assert.equal(parseReturn('nothing'), null)
  assert.ok(REDIRECT.test('audiobookshelf://oauth'))
  assert.ok(!REDIRECT.test('http://box:8200/x'))
})

test('pending: an OIDC sign-in is good for 10 minutes', () => {
  let t = 0
  const p = createPending(() => t)
  const s = p.add({ a: 1 })
  assert.equal(p.get(s).a, 1)
  t = TTL_MS + 1
  assert.equal(p.get(s), null)
})

// ---- V-08: certificates ----

test('http: a self-signed certificate is refused, and accepted with the setting (V-08)', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-cert-'))
  try {
    execFileSync(
      'openssl',
      [
        'req',
        '-x509',
        '-newkey',
        'rsa:2048',
        '-nodes',
        '-keyout',
        path.join(dir, 'k.pem'),
        '-out',
        path.join(dir, 'c.pem'),
        '-days',
        '1',
        '-subj',
        '/CN=localhost',
      ],
      { stdio: 'ignore' },
    )
  } catch {
    t.skip('openssl is not there')
    return
  }
  const server = https.createServer(
    { key: fs.readFileSync(path.join(dir, 'k.pem')), cert: fs.readFileSync(path.join(dir, 'c.pem')) },
    (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ app: 'audiobookshelf', serverVersion: '3.0.1' }))
    },
  )
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  t.after(() => server.close())
  const url = `https://localhost:${server.address().port}`
  await assert.rejects(createClient({ server: url }).status(), (e) => e.kind === 'cert')
  assert.equal((await createClient({ server: url, allowSelfSigned: true }).status()).version, '3.0.1')
})

test('http: nothing listening is "unreachable", a strange address "bad-url"', async () => {
  await assert.rejects(request('http://127.0.0.1:1/status', { timeoutMs: 2000 }), (e) => e.kind === 'unreachable')
  await assert.rejects(request('file:///etc/passwd'), (e) => e.kind === 'bad-url')
})

// ---- the API part with a server ----

test('local: a wrong password saves nothing (V-04); the right one signs in, the password is kept nowhere (FA-004, FA-021)', async (t) => {
  const { abs, box } = await setup(t)
  assert.equal((await rows(box)).Anmeldung.value, 'Nicht angemeldet')
  const form = await box.call('get', '/loginlocal')
  // (U-07: one field per step - the name first)
  assert.deepEqual(
    form.body.fields.map((f) => f.key),
    ['username'],
  )
  // (FA-032: every field shows an example or a hint)
  assert.ok(form.body.fields.every((f) => f.help))

  const bad = await box.call('post', '/loginlocal', { body: { values: { username: 'mupibox', password: 'wrong' } } })
  assert.deepEqual(bad.body, { ok: false, message: 'Anmeldung fehlgeschlagen' })
  assert.equal(fs.existsSync(path.join(box.host.dataDir, 'account.enc')), false)
  assert.ok(box.lines.some(([level, l]) => level === 'error' && /sign-in \(local\) failed: auth 401/.test(l)))

  const ok = await box.call('post', '/loginlocal', {
    body: { values: { username: 'mupibox', password: 'right-password' } },
  })
  assert.deepEqual(ok.body, { ok: true, message: 'Angemeldet als mupibox' })
  const r = await rows(box)
  assert.equal(r.Anmeldung.value, 'Angemeldet als mupibox')
  assert.equal(r.Anmeldung.button.post, '/api/ext/audiobookshelf/logout')
  assert.equal(r.Anmeldeweg.value, 'Benutzername und Passwort')
  const file = fs.readFileSync(path.join(box.host.dataDir, 'account.enc'), 'utf8')
  for (const secret of abs.secrets()) {
    assert.ok(!file.includes(secret), 'a secret in the file')
    assert.ok(!logText(box).includes(secret), 'a secret in the log')
  }
  assert.ok(!JSON.stringify(createStore(box.host.dataDir).load()).includes('right-password'))
})

test('local: the sign-in survives a restart of the box (FA-021)', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-restart-'))
  const first = await setup(t, {}, { dataDir })
  await first.box.call('post', '/loginlocal', { body: { values: { username: 'mupibox', password: 'right-password' } } })
  first.ext.stop()
  // a new start of the API part with the same data folder, against the same server
  const box = createHost({ settings: { server: first.url, authMethod: 'local' }, apiUrl: first.url, dataDir })
  const ext = activate(box.host, { checkEveryMs: 3600000 })
  await ext.ready
  t.after(() => ext.stop())
  const r = await rows(box)
  assert.equal(r.Anmeldung.value, 'Angemeldet als mupibox')
  assert.equal(r.Verbindung.value, 'Verbunden')
  assert.equal(await ext.authorized((token) => ext.client().me(token)).then((u) => u.username), 'mupibox')
})

test('tokens: an ending access token is renewed and the new refresh token saved at once (RB-019)', async (t) => {
  const { abs, box, ext } = await setup(t, {}, { accessTtl: 30 })
  await box.call('post', '/loginlocal', { body: { values: { username: 'mupibox', password: 'right-password' } } })
  // (the check after the sign-in loads the libraries, and renews the short token on the way)
  await ext.check()
  const before = createStore(box.host.dataDir).load()
  const user = await ext.authorized((token) => ext.client().me(token))
  assert.equal(user.username, 'mupibox')
  assert.ok(abs.state.calls.includes('/auth/refresh'))
  const after = createStore(box.host.dataDir).load()
  assert.notEqual(after.refreshToken, before.refreshToken)
  assert.ok(abs.state.refresh.has(after.refreshToken))
})

test('tokens: a refresh token the server no longer takes -> "Neu anmelden", also after a restart (FA-027, V-03)', async (t) => {
  const { abs, box, ext, url } = await setup(t, {}, { accessTtl: 30 })
  await box.call('post', '/loginlocal', { body: { values: { username: 'mupibox', password: 'right-password' } } })
  abs.state.refresh.clear()
  await assert.rejects(
    ext.authorized((token) => ext.client().me(token)),
    (e) => e.kind === 'auth',
  )
  assert.equal((await rows(box)).Anmeldung.value, 'Neu anmelden')
  assert.equal((await rows(box)).Anmeldung.tone, 'error')
  await ext.check()
  assert.ok(box.lines.some(([level, l]) => level === 'error' && /sign in again/.test(l)))
  const again = createHost({ settings: { server: url, authMethod: 'local' }, apiUrl: url, dataDir: box.host.dataDir })
  const ext2 = activate(again.host, { checkEveryMs: 3600000 })
  await ext2.ready
  t.after(() => ext2.stop())
  assert.equal((await rows(again)).Anmeldung.value, 'Neu anmelden')
  // a new sign-in clears it
  await again.call('post', '/loginlocal', { body: { values: { username: 'mupibox', password: 'right-password' } } })
  assert.equal((await rows(again)).Anmeldung.value, 'Angemeldet als mupibox')
})

test('one account per box: a new sign-in replaces the one before and ends its session at the server (FA-020)', async (t) => {
  const { abs, box } = await setup(t)
  await box.call('post', '/loginlocal', { body: { values: { username: 'mupibox', password: 'right-password' } } })
  const first = createStore(box.host.dataDir).load().refreshToken
  await box.call('post', '/loginlocal', { body: { values: { username: 'mupibox', password: 'right-password' } } })
  assert.deepEqual(abs.state.loggedOut, [first])
  await box.change({ authMethod: 'apikey' })
  await box.call('post', '/loginkey', { body: { values: { apiKey: 'valid-api-key' } } })
  const now = createStore(box.host.dataDir).load()
  assert.equal(now.method, 'apikey')
  assert.equal(now.refreshToken, '')
  assert.equal((await rows(box)).Anmeldeweg.value, 'API-Key')
})

test('API key: an invalid key saves nothing (V-05), a valid one signs in (FA-004)', async (t) => {
  const { box } = await setup(t, { authMethod: 'apikey' })
  assert.deepEqual(
    (await box.call('get', '/loginkey')).body.fields.map((f) => f.key),
    ['apiKey'],
  )
  const bad = await box.call('post', '/loginkey', { body: { values: { apiKey: 'nope' } } })
  assert.deepEqual(bad.body, { ok: false, message: 'API-Key ungültig' })
  assert.equal(fs.existsSync(path.join(box.host.dataDir, 'account.enc')), false)
  const ok = await box.call('post', '/loginkey', { body: { values: { apiKey: 'valid-api-key' } } })
  assert.equal(ok.body.ok, true)
})

test('API key: revoked at the server -> "Neu anmelden" (V-05, V-03)', async (t) => {
  const { abs, box, ext } = await setup(t, { authMethod: 'apikey' })
  await box.call('post', '/loginkey', { body: { values: { apiKey: 'valid-api-key' } } })
  abs.apiKeys.clear()
  await assert.rejects(
    ext.authorized((token) => ext.client().me(token)),
    (e) => e.kind === 'auth',
  )
  assert.equal((await rows(box)).Anmeldung.value, 'Neu anmelden')
})

test('sign out: the session ends at the server and the account is forgotten', async (t) => {
  const { abs, box } = await setup(t)
  await box.call('post', '/loginlocal', { body: { values: { username: 'mupibox', password: 'right-password' } } })
  const token = createStore(box.host.dataDir).load().refreshToken
  const out = await box.call('post', '/logout')
  assert.equal(out.body.ok, true)
  assert.deepEqual(abs.state.loggedOut, [token])
  assert.equal(createStore(box.host.dataDir).load(), null)
  assert.equal((await rows(box)).Anmeldung.value, 'Nicht angemeldet')
})

test('without a server address: the dialog asks for it first', async (t) => {
  const { box } = await setup(t, { server: '' })
  assert.deepEqual((await box.call('get', '/loginlocal')).body, {
    ok: false,
    message: 'Bitte zuerst die Adresse des Servers eintragen und speichern.',
  })
  assert.equal((await rows(box)).Verbindung.value, 'Keine Adresse eingetragen')
})

test('FA-033: the address saved - "Wird geprüft" at once, then the result with the version of the server under it', async (t) => {
  const { abs, box, ext } = await setup(t)
  const check = async () =>
    Object.fromEntries((await box.call('get', '/check')).body.rows.map((r) => [r.label, r.value]))
  assert.equal((await check()).Version, 'Audiobookshelf 3.0.1')
  abs.state.down = true
  // (the app saves the field: onSettings - the check runs, the page says so meanwhile)
  const saving = box.change({ server: 'http://127.0.0.1:1' })
  assert.equal((await check()).Verbindung, 'Wird geprüft')
  assert.equal((await check()).Version, undefined)
  await saving
  assert.equal((await check()).Verbindung, 'Server nicht erreichbar')
  abs.state.down = false
  await box.change({ server: abs.url })
  await ext.check()
  assert.deepEqual(await check(), { Server: abs.url, Verbindung: 'Verbunden', Version: 'Audiobookshelf 3.0.1' })
})

test('FA-032, FA-034: one form per way; OIDC asks the server only while it is chosen, a failure is said again without asking', async (t) => {
  const { abs, box } = await setup(t)
  abs.state.calls.length = 0
  assert.deepEqual((await box.call('get', '/loginoidc')).body, { ok: false, message: 'Als Anmeldeweg OIDC wählen.' })
  assert.ok(!abs.state.calls.includes('/auth/openid'))
  assert.deepEqual(
    (await box.call('get', '/loginkey')).body.fields.map((f) => [f.key, Boolean(f.help)]),
    [['apiKey', true]],
  )
  await box.change({ authMethod: 'oidc' })
  // (the redirect address is not allowed at the server: said, and said again from memory for a while)
  const first = await box.call('get', '/loginoidc')
  assert.equal(first.body.ok, false)
  const asked = abs.state.calls.filter((c) => c === '/auth/openid').length
  assert.equal(asked, 1)
  assert.deepEqual((await box.call('get', '/loginoidc')).body, first.body)
  assert.equal(abs.state.calls.filter((c) => c === '/auth/openid').length, 1)
  // (allowed now, another address: asked again - the address of the login page is on the page, with its hint)
  abs.state.mobileRedirects = ['audiobookshelf://oauth']
  await box.change({ oidcRedirect: 'audiobookshelf://oauth' })
  const form = await box.call('get', '/loginoidc')
  assert.equal(form.body.ok, true)
  // (U-07: one field per step - the address pasted is a step of its own, behind a button)
  assert.deepEqual(
    form.body.fields.map((f) => [f.key, Boolean(f.help)]),
    [['link', true]],
  )
  assert.deepEqual(form.body.links, [
    { label: 'Adresse aus dem Browser einfügen', get: '/api/ext/audiobookshelf/oidcpaste' },
  ])
  const paste = await box.call('get', '/oidcpaste')
  assert.deepEqual(
    paste.body.fields.map((f) => [f.key, Boolean(f.help)]),
    [['returned', true]],
  )
  assert.equal(paste.body.links[0].get, '/api/ext/audiobookshelf/loginoidc')
  assert.equal(box.routes['get /oidcpaste'].session, true)
})

test('U-07: the sign-in with a user name in two steps - the name, then the password; "Anderer Benutzername" starts again', async (t) => {
  let clock = 1000
  const { box } = await setup(t, {}, { now: () => clock })
  const step1 = await box.call('post', '/loginlocal', { body: { values: { username: ' mupibox ' } } })
  assert.deepEqual(step1.body, { ok: true, message: 'Jetzt das Passwort eingeben' })
  // (the app asks the form again after a step: now the password, with the name in the text)
  const step2 = (await box.call('get', '/loginlocal')).body
  assert.deepEqual(
    step2.fields.map((f) => f.key),
    ['password'],
  )
  assert.equal(
    step2.message,
    'Anmeldung als mupibox. Das Passwort wird nur für die Anmeldung verwendet und nicht gespeichert.',
  )
  assert.deepEqual(step2.links, [{ label: 'Anderer Benutzername', get: '/api/ext/audiobookshelf/loginname' }])
  // (a wrong password: the step stays, the name too)
  const bad = await box.call('post', '/loginlocal', { body: { values: { password: 'wrong' } } })
  assert.deepEqual(bad.body, { ok: false, message: 'Anmeldung fehlgeschlagen' })
  assert.deepEqual(
    (await box.call('get', '/loginlocal')).body.fields.map((f) => f.key),
    ['password'],
  )
  const ok = await box.call('post', '/loginlocal', { body: { values: { password: 'right-password' } } })
  assert.deepEqual(ok.body, { ok: true, message: 'Angemeldet als mupibox' })
  // (signed in: the name is forgotten, the form begins with the name again)
  assert.deepEqual(
    (await box.call('get', '/loginlocal')).body.fields.map((f) => f.key),
    ['username'],
  )
  // ("Anderer Benutzername" and a name older than 10 minutes: the first step again)
  await box.call('post', '/loginlocal', { body: { values: { username: 'oma' } } })
  assert.deepEqual(
    (await box.call('get', '/loginname')).body.fields.map((f) => f.key),
    ['username'],
  )
  assert.deepEqual(
    (await box.call('get', '/loginlocal')).body.fields.map((f) => f.key),
    ['username'],
  )
  await box.call('post', '/loginlocal', { body: { values: { username: 'oma' } } })
  clock += 10 * 60 * 1000 + 1
  assert.deepEqual(
    (await box.call('get', '/loginlocal')).body.fields.map((f) => f.key),
    ['username'],
  )
  assert.deepEqual((await box.call('post', '/loginlocal', { body: { values: { password: 'x' } } })).body, {
    ok: false,
    message: 'Bitte zuerst den Benutzernamen eingeben',
  })
  assert.equal(box.routes['get /loginname'].session, true)
})

// ---- the connection (FA-003, FA-018, V-01, V-02) ----

test('home network: away the server is not asked, one info line (V-01); at home it connects', async (t) => {
  const { abs, box, ext } = await setup(t, { homeWifi: 'Home' })
  abs.state.network = { onlinestate: 'online', wifi: 'Cafe' }
  abs.state.calls.length = 0
  await ext.check()
  await ext.check()
  assert.deepEqual(abs.state.calls, ['/api/network', '/api/network'])
  const r = await rows(box)
  assert.equal(r.Verbindung.value, 'Nicht im Heimnetz')
  assert.equal(r['WLAN der Box'].value, 'Cafe')
  assert.equal(box.lines.filter(([level, l]) => level === 'info' && /not in the home network/.test(l)).length, 1)
  assert.ok(!box.lines.some(([level]) => level === 'error'))
  abs.state.network = { onlinestate: 'offline', wifi: 'Home' }
  await ext.check()
  assert.equal((await rows(box)).Verbindung.value, 'Verbunden')
})

test('no home network: offline is only info; online but the server is gone is an error (V-02), once; it comes back by itself', async (t) => {
  const { abs, box, ext } = await setup(t)
  abs.state.network = { onlinestate: 'offline', wifi: '' }
  await ext.check()
  assert.equal((await rows(box)).Verbindung.value, 'Box ist offline')
  assert.ok(!box.lines.some(([level]) => level === 'error'))
  abs.state.network = { onlinestate: 'online', wifi: '' }
  abs.state.down = true
  await ext.check()
  await ext.check()
  assert.equal((await rows(box)).Verbindung.value, 'Server nicht erreichbar')
  assert.equal(box.lines.filter(([level, l]) => level === 'error' && /does not answer/.test(l)).length, 1)
  abs.state.down = false
  await ext.check()
  assert.equal((await rows(box)).Verbindung.value, 'Verbunden')
})

test('FA-022: the server gone while the WiFi is there - checked every 15 s for 10 minutes, then every minute again; no WiFi: not often', async (t) => {
  const clock = { t: 1_000_000 }
  const { abs, box, ext } = await setup(t, {}, { now: () => clock.t, ext: { quickEveryMs: 25 } })
  const statusCalls = () => abs.state.calls.filter((c) => c === '/status').length
  const soon = async () => (await box.call('get', '/tabs')).body.soon
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  assert.equal(await soon(), false)
  // (the server goes, the WiFi is there: checked often, the display is told to ask often)
  abs.state.network = { onlinestate: 'online', wifi: 'Home' }
  abs.state.down = true
  await ext.check()
  assert.equal(await soon(), true)
  let before = statusCalls()
  await wait(200)
  assert.ok(statusCalls() >= before + 2, 'quick checks')
  // (it comes back: the next quick check finds it, then every minute again)
  abs.state.down = false
  await wait(200)
  assert.equal((await rows(box)).Verbindung.value, 'Verbunden')
  assert.equal(await soon(), false)
  before = statusCalls()
  await wait(150)
  assert.equal(statusCalls(), before)
  // (gone for more than 10 minutes: every minute again)
  abs.state.down = true
  await ext.check()
  assert.equal(await soon(), true)
  clock.t += 10 * 60 * 1000 + 1
  assert.equal(await soon(), false)
  await wait(100)
  before = statusCalls()
  await wait(150)
  assert.equal(statusCalls(), before)
  // (no WiFi - a cable or nothing: never often, the battery)
  clock.t += 1000
  abs.state.network = { onlinestate: 'online', wifi: '' }
  await ext.check()
  abs.state.down = false
  await ext.check()
  abs.state.down = true
  await ext.check()
  assert.equal(await soon(), false)
})

// ---- NFA-008: "Alle Daten löschen" before the extension is removed ----

/** The player part's route of "Alle Daten löschen" on a port of its own, writing the settings of `box` (as host.settings.set). */
async function fakePlayer(t, box) {
  const { _forTests: playerPart } = require('../player.js')
  const handler = playerPart.wipeHandler({ dataDir: box.host.dataDir, settings: { set: box.set } })
  const server = http.createServer((req, res) => {
    const out = {
      status(code) {
        res.statusCode = code
        return out
      },
      json(data) {
        res.setHeader('content-type', 'application/json')
        res.end(JSON.stringify(data))
      },
    }
    if (req.method === 'POST' && req.url === '/ext/audiobookshelf/wipe') handler(req, out)
    else out.status(404).json({})
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())
  return `http://127.0.0.1:${server.address().port}`
}

test('NFA-008: "Alle Daten löschen" signs out at the server and leaves nothing of the extension: data folder empty, settings gone', async (t) => {
  const { abs, box, ext } = await setup(t)
  box.host.playerUrl = await fakePlayer(t, box)
  await box.call('post', '/loginlocal', { body: { values: { username: 'mupibox', password: 'right-password' } } })
  await ext.check()
  assert.ok(fs.readdirSync(box.host.dataDir).includes('account.enc'))
  // (a tag chosen - FA-041: it goes as well)
  assert.deepEqual((await box.call('post', '/filterpick', { body: { id: 'kinder', checked: true } })).body, {
    ok: true,
  })
  assert.ok(fs.readdirSync(box.host.dataDir).includes('selection.json'))
  // (only with the parents' login, and asked first in the app)
  assert.equal(box.routes['post /wipe'].session, true)
  const action = manifest.ui.items.find((i) => i.post === '/api/ext/audiobookshelf/wipe')
  assert.equal(action.type, 'action')
  assert.ok(
    action.confirm.length >= 1 && action.confirm.length <= 160,
    'the app takes a question of up to 160 characters',
  )
  abs.state.calls.length = 0
  const wiped = await box.call('post', '/wipe')
  assert.deepEqual(wiped.body, { ok: true, message: 'Alle Daten der Erweiterung gelöscht' })
  assert.ok(abs.state.calls.includes('/logout'), 'the session at the server ends')
  assert.deepEqual(fs.readdirSync(box.host.dataDir), [])
  const left = await box.host.settings()
  for (const key of ['server', 'homeWifi', 'authMethod', 'oidcRedirect', 'tagFilter', 'allowSelfSigned'])
    assert.ok(!(key in left), key)
  const r = await rows(box)
  assert.equal(r.Anmeldung.value, 'Nicht angemeldet')
  assert.ok(box.lines.some(([level, l]) => level === 'info' && /all data of the extension deleted$/.test(l)))
  assert.deepEqual((await box.call('get', '/tabs')).body.tabs, [])
  assert.equal(ext.downloads.last, null)
  assert.deepEqual((await box.call('get', '/filtertags')).body.rows, [])
})

test('NFA-008: the player part resets the settings only with the key the API part left, once; without the player the data still go', async (t) => {
  const { box } = await setup(t)
  const { _forTests: playerPart } = require('../player.js')
  const { issueToken } = require('../lib/wipe.js')
  const handler = playerPart.wipeHandler({ dataDir: box.host.dataDir, settings: { set: box.set } })
  const answer = (token) => {
    const out = { status: 200 }
    const res = {
      status(code) {
        out.status = code
        return res
      },
      json(data) {
        out.body = data
      },
    }
    handler({ headers: token === undefined ? {} : { 'x-abs-wipe': token } }, res)
    return out.status
  }
  assert.equal(answer('guessed'), 403)
  assert.ok('server' in (await box.host.settings()))
  const token = issueToken(box.host.dataDir)
  assert.equal(answer(`${token.slice(0, -1)}x`), 403)
  // (a wrong try takes the key: the right one is not taken after it)
  assert.equal(answer(token), 403)
  const again = issueToken(box.host.dataDir)
  assert.equal(answer(again), 200)
  assert.ok(!('server' in (await box.host.settings())))
  assert.equal(answer(again), 403)
  // (no player: the data go all the same, the app says the settings stayed)
  const other = await setup(t)
  other.box.host.playerUrl = 'http://127.0.0.1:1'
  fs.writeFileSync(path.join(other.box.host.dataDir, 'copies.json'), '{}')
  const wiped = await other.box.call('post', '/wipe')
  assert.deepEqual(wiped.body, {
    ok: false,
    message: 'Daten gelöscht, die Einstellungen konnten nicht zurückgesetzt werden',
  })
  assert.deepEqual(fs.readdirSync(other.box.host.dataDir), [])
})

test('a changed server address: the account of the old server does not count, its tokens are not sent there', async (t) => {
  const { abs, box } = await setup(t)
  await box.call('post', '/loginlocal', { body: { values: { username: 'mupibox', password: 'right-password' } } })
  await box.change({ server: 'http://127.0.0.1:1' })
  const r = await rows(box)
  assert.equal(r.Anmeldung.value, 'Nicht angemeldet')
  assert.equal(r.Verbindung.value, 'Server nicht erreichbar')
  await box.change({ server: abs.url })
  assert.equal((await rows(box)).Anmeldung.value, 'Angemeldet als mupibox')
})

// ---- OIDC (FA-004, V-06, V-07) ----

test('OIDC: a redirect address the server does not allow -> the address to enter there (V-06)', async (t) => {
  const { box } = await setup(t, { authMethod: 'oidc' })
  const form = await box.call('get', '/loginoidc')
  assert.equal(form.body.ok, false)
  assert.match(
    form.body.message,
    /Erlaubte Mobile-Redirect-URIs\): http:\/\/box\.local\/api\/ext\/audiobookshelf\/oidc$/,
  )
})

test('OIDC way 1: back to the box by itself, then "Anmeldung abschließen"', async (t) => {
  const { abs, box } = await setup(t, { authMethod: 'oidc' })
  abs.state.mobileRedirects = ['http://box.local/api/ext/audiobookshelf/oidc']
  const form = await box.call('get', '/loginoidc')
  assert.equal(form.body.ok, true)
  const link = form.body.fields.find((f) => f.key === 'link').value
  assert.match(link, /^http:\/\/box\.local\/api\/ext\/audiobookshelf\/oidcgo\?s=/)
  const state = new URL(link).searchParams.get('s')
  // the parents' browser: the link leads to the provider
  const go = await box.call('get', '/oidcgo', { query: { s: state } })
  assert.equal(go.status, 302)
  assert.match(go.headers.location, /^http:\/\/idp\.example\/auth\?state=/)
  // ... and the server sends it back to the box with the code
  const back = await box.call('get', '/oidc', { query: { state, code: 'good-code' } })
  assert.equal(back.status, 200)
  assert.match(back.body, /Angemeldet als mupibox/)
  const done = await box.call('post', '/loginoidc', { body: { values: { link, returned: '' } } })
  assert.deepEqual(done.body, { ok: true, message: 'Angemeldet als mupibox' })
  assert.equal((await rows(box)).Anmeldeweg.value, 'OpenID Connect (OIDC)')
  assert.ok(!logText(box).includes('good-code'))
})

test('OIDC way 2: the address the browser ended on is pasted', async (t) => {
  const { abs, box } = await setup(t, { authMethod: 'oidc', oidcRedirect: 'audiobookshelf://oauth' })
  const form = await box.call('get', '/loginoidc')
  const link = form.body.fields.find((f) => f.key === 'link').value
  const state = new URL(link).searchParams.get('s')
  const early = await box.call('post', '/loginoidc', { body: { values: { link, returned: '' } } })
  assert.equal(early.body.message, 'Die Anmeldung ist noch nicht abgeschlossen. Bitte zuerst beim Anbieter anmelden.')
  const wrong = await box.call('post', '/loginoidc', {
    body: { values: { link, returned: `audiobookshelf://oauth?code=bad&state=${state}` } },
  })
  assert.deepEqual(wrong.body, { ok: false, message: 'Anmeldung fehlgeschlagen' })
  assert.equal(abs.state.oidcSessions.size, 1)
})

test('OIDC way 2 succeeds with the right code', async (t) => {
  const { box } = await setup(t, { authMethod: 'oidc', oidcRedirect: 'audiobookshelf://oauth' })
  const link = (await box.call('get', '/loginoidc')).body.fields.find((f) => f.key === 'link').value
  const state = new URL(link).searchParams.get('s')
  // (the step of its own sends only the address pasted - U-07: it names its sign-in itself)
  const ok = await box.call('post', '/loginoidc', {
    body: { values: { returned: `audiobookshelf://oauth?code=good-code&state=${state}` } },
  })
  assert.deepEqual(ok.body, { ok: true, message: 'Angemeldet als mupibox' })
})

test('FA-042: an account without the right to download signs in on all three ways, with a warning; with the right there is none', async (t) => {
  const way = {
    local: (box) =>
      box.call('post', '/loginlocal', { body: { values: { username: 'mupibox', password: 'right-password' } } }),
    apikey: (box) => box.call('post', '/loginkey', { body: { values: { apiKey: 'valid-api-key' } } }),
    oidc: async (box) => {
      const link = (await box.call('get', '/loginoidc')).body.fields.find((f) => f.key === 'link').value
      const state = new URL(link).searchParams.get('s')
      return box.call('post', '/loginoidc', {
        body: { values: { link, returned: `audiobookshelf://oauth?code=good-code&state=${state}` } },
      })
    },
  }
  for (const method of ['local', 'apikey', 'oidc']) {
    for (const may of [false, true]) {
      const { abs, box, ext } = await setup(t, { authMethod: method, oidcRedirect: 'audiobookshelf://oauth' })
      abs.users.mupibox.permissions.download = may
      const answer = await way[method](box)
      assert.deepEqual(answer.body, { ok: true, message: 'Angemeldet als mupibox' }, method)
      await ext.check()
      const r = await rows(box)
      assert.equal(r.Anmeldung.value, 'Angemeldet als mupibox', method)
      if (may) assert.equal(r.Herunterladen, undefined, method)
      else
        assert.deepEqual(r.Herunterladen, {
          label: 'Herunterladen',
          value: 'Das Recht zum Herunterladen fehlt',
          tone: 'warn',
        })
      // (streaming does not need it: the books are there)
      assert.ok(Number(r.Hörbücher.value) > 0, method)
    }
  }
})

test('OIDC: cancelled at the provider or too late -> "Bitte erneut anmelden" (V-07)', async (t) => {
  let clock = 1000
  const { box } = await setup(t, { authMethod: 'oidc', oidcRedirect: 'audiobookshelf://oauth' }, { now: () => clock })
  const link = (await box.call('get', '/loginoidc')).body.fields.find((f) => f.key === 'link').value
  const state = new URL(link).searchParams.get('s')
  const cancelled = await box.call('get', '/oidc', { query: { state, code: 'undefined', error: 'access_denied' } })
  assert.equal(cancelled.status, 400)
  assert.match(cancelled.body, /Bitte erneut anmelden/)
  const link2 = (await box.call('get', '/loginoidc')).body.fields.find((f) => f.key === 'link').value
  clock += TTL_MS + 1
  const late = await box.call('post', '/loginoidc', { body: { values: { link: link2, returned: '' } } })
  assert.deepEqual(late.body, { ok: false, message: 'Bitte erneut anmelden' })
  assert.equal((await box.call('get', '/oidcgo', { query: { s: new URL(link2).searchParams.get('s') } })).status, 410)
})

test('routes: everything for the app needs the login of the parents; only the two OIDC addresses for the browser, the six for the display and the six for the box itself (each checks) do not', async (t) => {
  const { box } = await setup(t)
  const open = Object.entries(box.routes)
    .filter(([, r]) => !r.session)
    .map(([k]) => k)
    .sort()
  assert.deepEqual(open, [
    'get /broken',
    'get /copy',
    'get /cover',
    'get /download',
    'get /downloads',
    'get /library',
    'get /notice',
    'get /now',
    'get /oidc',
    'get /oidcgo',
    'get /play',
    'get /tabs',
    'post /copysync',
    'post /sync',
  ])
})
