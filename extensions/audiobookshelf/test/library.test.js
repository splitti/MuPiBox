// Milestone 3: the libraries on the display (FA-005 to FA-008, FA-014, FA-015, FA-022, FA-025, V-09).
// node --test extensions/audiobookshelf/test/*.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { activate } = require('../api.js')
const library = require('../lib/library.js')
const { createCovers } = require('../lib/covers.js')
const { createFakeAbs, item } = require('./fake-abs.js')

// ---- a box around the API part (the routes as the core gives them) ----

function createHost({ settings, apiUrl, dataDir }) {
  const lines = []
  const routes = {}
  const listeners = []
  let current = { ...settings }
  const host = {
    id: 'audiobookshelf',
    dataDir: dataDir ?? fs.mkdtempSync(path.join(os.tmpdir(), 'abs-lib-')),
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
  const call = (method, sub, { body, query } = {}) => {
    const route = routes[`${method} ${sub}`]
    assert.ok(route, `no route ${method} ${sub}`)
    return new Promise((resolve) => {
      const out = { status: 200, body: undefined, headers: {} }
      const res = {
        status(code) {
          out.status = code
          return res
        },
        type(t) {
          out.headers['content-type'] = t
          return res
        },
        set(name, value) {
          out.headers[name.toLowerCase()] = value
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
      const req = { body: body ?? {}, query: query ?? {}, headers: { host: 'box.local' }, protocol: 'http' }
      Promise.resolve(route.handler(req, res)).catch((error) => resolve({ status: 500, body: String(error) }))
    })
  }
  const change = async (patch) => {
    current = { ...current, ...patch }
    for (const fn of listeners) await fn(current)
  }
  return { host, routes, lines, call, change }
}

/** A box signed in at the fake server, the libraries loaded. */
async function signedIn(t, settings = {}, options = {}) {
  const abs = createFakeAbs(options)
  const url = await abs.start()
  const box = createHost({
    settings: {
      server: url,
      authMethod: 'local',
      homeWifi: '',
      allowSelfSigned: false,
      oidcRedirect: '',
      tagFilter: '',
      ...settings,
    },
    apiUrl: url,
  })
  const clock = options.clock ?? { t: Date.now() }
  const ext = activate(box.host, { checkEveryMs: 3600000, now: () => clock.t })
  await ext.ready
  t.after(async () => {
    ext.stop()
    await abs.stop()
  })
  const login = await box.call('post', '/loginlocal', {
    body: { values: { username: 'mupibox', password: 'right-password' } },
  })
  assert.equal(login.body.ok, true)
  await ext.check()
  return { abs, url, box, ext, clock }
}

const tabs = async (box) => (await box.call('get', '/tabs')).body.tabs
const rows = async (box) =>
  Object.fromEntries(
    [...(await box.call('get', '/check')).body.rows, ...(await box.call('get', '/state')).body.rows].map((r) => [
      r.label,
      r.value,
    ]),
  )

// ---- building a library (no network) ----

test('build: series as folders in their order, books without a series beside them, all in alphabetical order (FA-014)', () => {
  const items = [
    item('b', 'Zebra'),
    item('s2', 'Zweiter Teil', { series: 'Reihe #2' }),
    item('a', 'Apfel'),
    item('s1', 'Erster Teil', { series: 'Reihe #1' }),
    item('n', 'Nachtigall'),
  ]
  const series = [{ id: 'ser', name: 'Reihe', books: [{ id: 's1' }, { id: 's2' }] }]
  const { entries, count } = library.build({ items, series })
  assert.equal(count, 5)
  assert.deepEqual(
    entries.map((e) => (e.type === 'series' ? `[${e.name}: ${e.books.map((b) => b.title).join(', ')}]` : e.title)),
    ['Apfel', 'Nachtigall', '[Reihe: Erster Teil, Zweiter Teil]', 'Zebra'],
  )
  const folder = entries.find((e) => e.type === 'series')
  assert.equal(folder.coverOf, 's1')
  assert.equal(folder.cover, '1000')
})

test('build: numbers sort as numbers, umlauts as letters', () => {
  const { entries } = library.build({
    items: [item('1', 'Teil 10'), item('2', 'Teil 9'), item('3', 'Ärger'), item('4', 'Bär')],
    series: [],
  })
  assert.deepEqual(
    entries.map((e) => e.title),
    ['Ärger', 'Bär', 'Teil 9', 'Teil 10'],
  )
})

test('build: begun with its progress, finished with a tick, from the server (FA-006)', () => {
  const progress = new Map([
    ['a', { progress: 0.42, finished: false }],
    ['b', { progress: 1, finished: true }],
    ['c', { progress: 0.001, finished: false }],
  ])
  const { entries } = library.build({
    items: [item('a', 'A'), item('b', 'B'), item('c', 'C'), item('d', 'D')],
    series: [],
    progress,
  })
  assert.deepEqual(
    entries.map((e) => [e.title, e.progress, e.done]),
    [
      ['A', 42, false],
      ['B', 100, true],
      ['C', 1, false],
      ['D', 0, false],
    ],
  )
})

test('build: the tag filter ignores case, an empty one shows all, series lose what the filter hides (FA-015, FA-008)', () => {
  const items = [
    item('1', 'Struwwelpeter', { tags: ['Kinder'] }),
    item('2', 'Max und Moritz', { tags: [' kinder '] }),
    item('3', 'Faust', { tags: ['Klassiker'] }),
    item('4', 'Teil 1', { tags: ['KINDER'], series: 'R #1' }),
    item('5', 'Teil 2', { series: 'R #2' }),
  ]
  const series = [{ id: 'r', name: 'R', books: [{ id: '4' }, { id: '5' }] }]
  assert.equal(library.build({ items, series }).count, 5)
  const kids = library.build({ items, series, tags: [' Kinder '] })
  assert.equal(kids.count, 3)
  assert.deepEqual(
    kids.entries.find((e) => e.type === 'series').books.map((b) => b.id),
    ['4'],
  )
  assert.equal(library.build({ items, series, tags: ['Krimi'] }).count, 0)
  assert.equal(library.build({ items, series, tags: ['Krimi'] }).entries.length, 0)
  // (FA-041: several tags - a book with at least one of them; empty ones count as none)
  assert.equal(library.build({ items, series, tags: ['Klassiker', 'kinder'] }).count, 4)
  assert.equal(library.build({ items, series, tags: ['Krimi', 'KLASSIKER'] }).count, 1)
  assert.equal(library.build({ items, series, tags: ['', ' '] }).count, 5)
})

test('tagsOf: the tags of all books (also of those hidden), one entry when only the case differs, the way most books write it; no genres, no podcasts', () => {
  const raw = {
    libs: [
      {
        items: [
          item('1', 'A', { tags: ['kinder', 'Klassiker'], genres: ['Krimi'] }),
          item('2', 'B', { tags: ['Kinder'] }),
          item('3', 'C', { tags: [' Kinder ', 'abend'] }),
          { ...item('4', 'D', { tags: ['Podcast-Tag'] }), mediaType: 'podcast' },
        ],
      },
      { items: [item('5', 'E', { tags: ['Zoo', ''] })] },
    ],
  }
  assert.deepEqual(library.tagsOf(raw), [
    { key: 'abend', name: 'abend' },
    { key: 'kinder', name: 'Kinder' },
    { key: 'klassiker', name: 'Klassiker' },
    { key: 'zoo', name: 'Zoo' },
  ])
  assert.deepEqual(library.tagsOf(null), [])
})

test('build: the tag filter reads only the tags ("Schlagwörter"), never the genres ("Kategorien") (FA-015, NFA-006, F-041)', () => {
  const items = [
    item('1', 'Struwwelpeter', { tags: ['Kinder'] }),
    item('2', 'Robinson', { genres: ['Kinder'] }),
    item('3', 'Beides', { tags: ['kinder'], genres: ['Kinder'] }),
  ]
  const kids = library.build({ items, series: [], tags: ['Kinder'] })
  assert.deepEqual(kids.entries.map((e) => e.id).sort(), ['1', '3'])
  // (a genre alone finds nothing, whatever its case)
  assert.equal(library.build({ items: [items[1]], series: [], tags: ['kinder'] }).count, 0)
})

test('build: no podcasts, nothing missing or broken, a book in two series only once, a series without visible books not at all', () => {
  const items = [
    { ...item('p', 'Folge'), mediaType: 'podcast' },
    { ...item('m', 'Weg'), isMissing: true },
    item('x', 'Doppelt'),
  ]
  const series = [
    { id: 's1', name: 'Eins', books: [{ id: 'x' }] },
    { id: 's2', name: 'Zwei', books: [{ id: 'x' }] },
    { id: 's3', name: 'Leer', books: [{ id: 'm' }] },
  ]
  const { entries } = library.build({ items, series })
  assert.deepEqual(
    entries.map((e) => e.name ?? e.title),
    ['Eins'],
  )
})

test('build: a book without a cover gets none (the display draws the box card with its name)', () => {
  const { entries } = library.build({ items: [item('a', 'A', { cover: false })], series: [] })
  assert.equal(entries[0].cover, '')
})

test('letterOf: the first letter or digit of the name, upper case (the tabs, FA-025)', () => {
  assert.equal(library.letterOf('Hörbücher (Deutsch)'), 'H')
  assert.equal(library.letterOf('  „ölig“'), 'Ö')
  assert.equal(library.letterOf('1001 Nacht'), '1')
  assert.equal(library.letterOf('—'), '?')
})

test('allPages: page by page until all are there; a page shorter than asked for is the last', async () => {
  const all = Array.from({ length: library.PAGE * 2 + 5 }, (_, i) => i)
  const asked = []
  const got = await library.allPages(async (page, limit) => {
    asked.push(page)
    return { total: all.length, results: all.slice(page * limit, page * limit + limit) }
  }, 10000)
  assert.equal(got.length, all.length)
  assert.deepEqual(asked, [0, 1, 2])
  assert.equal(
    (
      await library.allPages(
        async (page, limit) => ({ total: 9999, results: all.slice(page * limit, page * limit + limit) }),
        300,
      )
    ).length,
    300,
  )
})

test('versionOf: the same entries the same version, a change another', () => {
  const a = library.build({ items: [item('a', 'A')], series: [] }).entries
  const b = library.build({
    items: [item('a', 'A')],
    series: [],
    progress: new Map([['a', { progress: 0.5 }]]),
  }).entries
  assert.equal(library.versionOf(a), library.versionOf(structuredClone(a)))
  assert.notEqual(library.versionOf(a), library.versionOf(b))
})

// ---- the covers ----

test('covers: kept in the folder (mode 600), fetched once even when asked twice at once, an old version goes', async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'abs-cov-')), 'covers')
  const covers = createCovers(dir)
  let fetched = 0
  const fetch = async () => {
    fetched += 1
    return { bytes: Buffer.from('jpeg') }
  }
  const [a, b] = await Promise.all([covers.get('item1', '100', fetch), covers.get('item1', '100', fetch)])
  assert.equal(String(a), 'jpeg')
  assert.equal(String(b), 'jpeg')
  assert.equal(fetched, 1)
  assert.equal(String(await covers.get('item1', '100', fetch)), 'jpeg')
  assert.equal(fetched, 1)
  assert.equal(fs.statSync(path.join(dir, 'item1.100.jpg')).mode & 0o777, 0o600)
  await covers.get('item1', '200', fetch)
  assert.deepEqual(fs.readdirSync(dir), ['item1.200.jpg'])
  assert.equal(await covers.get('../etc', '1', fetch), null)
  assert.equal(await covers.get('none', '1', async () => null), null)
  covers.clear()
  assert.equal(fs.existsSync(dir), false)
})

test('covers: at most maxFiles are kept, the oldest go; at most `parallel` fetches at a time', async () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'abs-cov-')), 'covers')
  const covers = createCovers(dir, { maxFiles: 3, parallel: 2 })
  let at = 0
  let most = 0
  const fetch = async () => {
    at += 1
    most = Math.max(most, at)
    await new Promise((r) => setTimeout(r, 10))
    at -= 1
    return { bytes: Buffer.from('x') }
  }
  await Promise.all(['a', 'b', 'c', 'd', 'e'].map((id) => covers.get(id, '1', fetch)))
  assert.equal(most, 2)
  assert.equal(fs.readdirSync(dir).length, 3)
})

// ---- the API part with a server ----

test('tabs: one per audiobook library in the order of the server, no podcasts (FA-007, FA-025)', async (t) => {
  const { box } = await signedIn(t)
  assert.deepEqual(await tabs(box), [
    { id: 'lib-de', name: 'Hörbücher (Deutsch)', letter: 'H', v: (await tabs(box))[0].v },
    { id: 'lib-en', name: 'Audiobooks (English)', letter: 'A', v: (await tabs(box))[1].v },
  ])
})

test('library: every book the account sees, without a choice before (FA-008), series as a folder (FA-014), progress (FA-006)', async (t) => {
  const { box } = await signedIn(t)
  const en = (await box.call('get', '/library', { query: { id: 'lib-en' } })).body
  assert.equal(en.name, 'Audiobooks (English)')
  assert.deepEqual(
    en.entries.map((e) => (e.type === 'series' ? `[${e.name}]` : e.title)),
    ['Collection of Beatrix Potter Stories', '[Peter Rabbit]', 'The Tale of Little Pig Robinson'],
  )
  const folder = en.entries[1]
  assert.deepEqual(
    folder.books.map((b) => [b.title, b.progress, b.done]),
    [
      ['The Tale of Peter Rabbit', 100, true],
      ['The Tale of Benjamin Bunny', 0, false],
      ['The Tale of the Flopsy Bunnies', 0, false],
    ],
  )
  assert.equal(en.entries[2].progress, 42)
  assert.equal((await box.call('get', '/library', { query: { id: 'lib-pod' } })).status, 404)
  assert.equal((await box.call('get', '/library', { query: { id: 'nope' } })).status, 404)
})

test('cover: the picture of the server (FA-005), fetched once, kept; only of items on a tab, with the right version', async (t) => {
  const { abs, box } = await signedIn(t)
  const robinson = (await box.call('get', '/library', { query: { id: 'lib-en' } })).body.entries[2]
  const first = await box.call('get', '/cover', { query: { id: robinson.id, v: robinson.cover } })
  assert.equal(first.status, 200)
  assert.equal(first.headers['content-type'], 'image/jpeg')
  assert.equal(String(first.body), 'JPEG-en-r')
  await box.call('get', '/cover', { query: { id: robinson.id, v: robinson.cover } })
  assert.deepEqual(abs.state.covers, ['en-r'])
  // (an item the tabs do not show, a wrong version, a strange id: nothing is asked at the server)
  for (const query of [{ id: 'de-x', v: '1000' }, { id: 'en-r', v: '999' }, { id: '../../x', v: '1000' }, {}]) {
    assert.equal((await box.call('get', '/cover', { query })).status, 404, JSON.stringify(query))
  }
  assert.deepEqual(abs.state.covers, ['en-r'])
})

/** The list of tags on the page (FA-041) and a tick in it, as the app sends it. */
const tagList = async (box) => (await box.call('get', '/filtertags')).body
const tick = async (box, id, checked = true) => (await box.call('post', '/filterpick', { body: { id, checked } })).body

test('the tags chosen: case does not matter, a library without a match has no tab; none at all is V-09', async (t) => {
  const { box, abs, ext, clock } = await signedIn(t)
  const asked = abs.state.calls.length
  assert.deepEqual(await tick(box, 'kinder'), { ok: true })
  // (a tick shows at once and asks the server nothing: the books are there already)
  assert.equal(abs.state.calls.length, asked)
  assert.deepEqual(
    (await tabs(box)).map((x) => x.id),
    ['lib-de'],
  )
  const de = (await box.call('get', '/library', { query: { id: 'lib-de' } })).body
  assert.deepEqual(
    de.entries.map((e) => e.title),
    ['Der Struwwelpeter', 'Max und Moritz'],
  )
  // (two tags: books with at least one of them - F-044)
  await tick(box, 'klassiker')
  assert.deepEqual(
    (await box.call('get', '/library', { query: { id: 'lib-de' } })).body.entries.map((e) => e.title),
    ['Der Struwwelpeter', 'Faust', 'Max und Moritz'],
  )
  await tick(box, 'klassiker', false)
  // (a tag chosen that the server no longer has: no book, no tab - V-09; it stays in the list and can be taken off)
  await tick(box, 'kinder', false)
  assert.deepEqual(await tick(box, 'klassiker'), { ok: true })
  abs.state.libraries[0].items[2].media.tags = []
  clock.t += 5 * 60 * 1000 + 1
  await ext.check()
  assert.deepEqual(await tabs(box), [])
  assert.equal(
    (await rows(box)).Hörbücher,
    'Keine Hörbücher gefunden · Kontorechte am Server und gewählte Schlagwörter prüfen',
  )
  await ext.check()
  assert.equal(box.lines.filter(([level, l]) => level === 'warn' && /no audiobooks found/.test(l)).length, 1)
  assert.deepEqual(
    (await tagList(box)).rows.find((r) => r.id === 'klassiker'),
    { id: 'klassiker', label: 'Klassiker', sub: 'Am Server nicht mehr vergeben', checked: true },
  )
  assert.deepEqual(await tick(box, 'klassiker', false), { ok: true })
  assert.equal(
    (await tagList(box)).rows.find((r) => r.id === 'klassiker'),
    undefined,
  )
  assert.equal((await tabs(box)).length, 2)
  const r = await rows(box)
  assert.equal(r.Hörbücher, '8')
  assert.equal(r.Bibliotheken, 'Hörbücher (Deutsch) · Audiobooks (English)')
})

test('FA-041: the list holds the tags of the books the account sees, ticks stay over a restart; the tag filter of 1.4.0 is taken over once', async (t) => {
  // (an update from 1.4.0: the text field said "KINDER", there is no selection.json yet)
  const { box, ext, url } = await signedIn(t, { tagFilter: 'KINDER' })
  assert.ok(
    box.lines.some(([level, l]) => level === 'info' && /the tag filter of before is now the tag chosen/.test(l)),
  )
  assert.deepEqual(await tagList(box), {
    rows: [
      { id: 'kinder', label: 'Kinder', checked: true },
      { id: 'klassiker', label: 'Klassiker', checked: false },
    ],
  })
  assert.deepEqual(
    (await tabs(box)).map((x) => x.id),
    ['lib-de'],
  )
  // (nothing ticked: all books; a line that is not in the list changes nothing)
  assert.deepEqual(await tick(box, 'kinder', false), { ok: true })
  assert.equal((await tabs(box)).length, 2)
  assert.deepEqual(await tick(box, 'krimi'), { ok: false })
  await tick(box, 'klassiker')
  const file = JSON.parse(fs.readFileSync(path.join(box.host.dataDir, 'selection.json'), 'utf8'))
  assert.deepEqual(file, { filter: ['Klassiker'], auto: [], deleted: [] })
  assert.equal((fs.statSync(path.join(box.host.dataDir, 'selection.json')).mode & 0o777).toString(8), '600')
  // (a new start - an update of the extension: the ticks stay, the old text field is not taken over again)
  ext.stop()
  const again = createHost({
    settings: { server: url, authMethod: 'local', tagFilter: 'KINDER' },
    apiUrl: url,
    dataDir: box.host.dataDir,
  })
  const ext2 = activate(again.host, { checkEveryMs: 3600000 })
  await ext2.ready
  t.after(() => ext2.stop())
  await ext2.check()
  assert.deepEqual(
    (await again.call('get', '/filtertags')).body.rows.filter((r) => r.checked).map((r) => r.id),
    ['klassiker'],
  )
  assert.deepEqual(
    (await again.call('get', '/tabs')).body.tabs.map((x) => x.id),
    ['lib-de'],
  )
  // (only with the parents' login)
  assert.equal(again.routes['get /filtertags'].session, true)
})

test('V-09: an account that sees no audiobook library has no tab and the hint in the app', async (t) => {
  const { box } = await signedIn(
    t,
    {},
    { libraries: [{ id: 'p', name: 'Podcasts', mediaType: 'podcast', displayOrder: 1, items: [], series: [] }] },
  )
  assert.deepEqual(await tabs(box), [])
  assert.match((await rows(box)).Hörbücher, /^Keine Hörbücher gefunden/)
})

test('FA-022: the server gone - no tabs, no library, no cover; back - they come back by themselves', async (t) => {
  const { abs, box, ext } = await signedIn(t)
  abs.state.down = true
  await ext.check()
  assert.deepEqual(await tabs(box), [])
  assert.equal((await box.call('get', '/library', { query: { id: 'lib-en' } })).status, 404)
  assert.equal((await box.call('get', '/cover', { query: { id: 'en-r', v: '1000' } })).status, 404)
  abs.state.down = false
  await ext.check()
  assert.equal((await tabs(box)).length, 2)
})

test('V-01: away from the home network the tabs go, at home they come back', async (t) => {
  const { abs, box, ext } = await signedIn(t)
  await box.change({ homeWifi: 'Zuhause' })
  abs.state.network = { onlinestate: 'online', wifi: 'Cafe' }
  await ext.check()
  assert.deepEqual(await tabs(box), [])
  abs.state.network = { onlinestate: 'online', wifi: 'Zuhause' }
  await ext.check()
  assert.equal((await tabs(box)).length, 2)
})

test('V-03: a sign-in the server no longer takes - no tabs', async (t) => {
  const { abs, box, ext, clock } = await signedIn(t, {}, { accessTtl: 30 })
  abs.state.refresh.clear()
  // (the next loading of the libraries needs a new token, and the server refuses the refresh token)
  clock.t += 6 * 60 * 1000
  await ext.check()
  assert.equal((await rows(box)).Anmeldung, 'Neu anmelden')
  assert.deepEqual(await tabs(box), [])
})

test('covers stay: another tag filter and a restart of the box do not fetch them again', async (t) => {
  const { abs, box, ext, url } = await signedIn(t)
  const robinson = (await box.call('get', '/library', { query: { id: 'lib-en' } })).body.entries[2]
  await box.call('get', '/cover', { query: { id: robinson.id, v: robinson.cover } })
  await tick(box, 'kinder')
  await ext.check()
  await tick(box, 'kinder', false)
  await ext.check()
  await box.call('get', '/cover', { query: { id: robinson.id, v: robinson.cover } })
  ext.stop()
  // (a new start of the API part with the same data folder)
  const again = createHost({ settings: { server: url, authMethod: 'local' }, apiUrl: url, dataDir: box.host.dataDir })
  const ext2 = activate(again.host, { checkEveryMs: 3600000 })
  await ext2.ready
  t.after(() => ext2.stop())
  assert.equal((await again.call('get', '/cover', { query: { id: robinson.id, v: robinson.cover } })).status, 200)
  assert.deepEqual(abs.state.covers, ['en-r'])
})

test('covers.ownedBy: the covers of another server or account go', () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'abs-cov-')), 'covers')
  const covers = createCovers(dir)
  covers.ownedBy('http://a|u1')
  fs.writeFileSync(path.join(dir, 'x.1.jpg'), 'x')
  covers.ownedBy('http://a|u1')
  assert.ok(fs.existsSync(path.join(dir, 'x.1.jpg')))
  covers.ownedBy('http://a|u2')
  assert.ok(!fs.existsSync(path.join(dir, 'x.1.jpg')))
  assert.ok(!fs.readFileSync(path.join(dir, 'owner'), 'utf8').includes('http'))
})

test('signing out: no tabs, the kept covers are gone', async (t) => {
  const { box } = await signedIn(t)
  const robinson = (await box.call('get', '/library', { query: { id: 'lib-en' } })).body.entries[2]
  await box.call('get', '/cover', { query: { id: robinson.id, v: robinson.cover } })
  assert.ok(fs.existsSync(path.join(box.host.dataDir, 'covers')))
  await box.call('post', '/logout')
  assert.deepEqual(await tabs(box), [])
  assert.equal(fs.existsSync(path.join(box.host.dataDir, 'covers')), false)
})

test('freshness: the libraries are loaded again after 5 minutes, or when a tab is opened after a minute', async (t) => {
  const { abs, box, ext, clock } = await signedIn(t)
  const loads = () => abs.state.calls.filter((c) => c === '/api/libraries').length
  const before = loads()
  await ext.check()
  assert.equal(loads(), before)
  abs.state.progress['en-2'] = { progress: 0.5, isFinished: false }
  clock.t += 61 * 1000
  await box.call('get', '/library', { query: { id: 'lib-en' } })
  await ext.check()
  assert.equal(loads(), before + 1)
  const bunny = (await box.call('get', '/library', { query: { id: 'lib-en' } })).body.entries[1].books[1]
  assert.equal(bunny.progress, 50)
  clock.t += 5 * 60 * 1000 + 1
  await ext.check()
  assert.equal(loads(), before + 2)
})

test('routes: the three for the display need no parents login (the core guards them with "Anmeldung verlangen")', async (t) => {
  const { box } = await signedIn(t)
  for (const r of ['get /tabs', 'get /library', 'get /cover']) assert.equal(box.routes[r].session, false, r)
})

test('nothing secret reaches the display: no token, no address of the server in the answers', async (t) => {
  const { abs, box, url } = await signedIn(t)
  const text = JSON.stringify([
    (await box.call('get', '/tabs')).body,
    (await box.call('get', '/library', { query: { id: 'lib-en' } })).body,
  ])
  for (const secret of abs.secrets()) assert.ok(!text.includes(secret))
  assert.ok(!text.includes(url))
  assert.ok(!text.includes('/metadata/'))
})

// ---- the display part (no DOM here: its pure helpers) ----

test('display: the tab picture is an SVG data address Ionic takes (";utf8,"), the letter escaped', async () => {
  const { tabIcon, noCoverStyle } = await import('../display.js')
  const src = tabIcon('H')
  assert.match(src, /^data:image\/svg\+xml;utf8,<svg /)
  assert.match(src, />H<\/text>/)
  assert.ok(!tabIcon('<').includes('<<'))
  assert.match(tabIcon('<'), />&lt;<\/text>/)
  assert.deepEqual(noCoverStyle('Max und Moritz'), noCoverStyle('Max und Moritz'))
  assert.match(noCoverStyle('Max und Moritz').background, /^linear-gradient\(145deg, hsl\(/)
})
