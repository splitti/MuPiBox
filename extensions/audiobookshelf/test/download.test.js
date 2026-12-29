// Milestone 5: download and delete (FA-010, FA-011, FA-012, FA-026, FA-029; D-01 to D-15) and the progress of a copy on the box
// (FA-039: started from Home Assistant).
// node --test extensions/audiobookshelf/test/*.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { signedIn, settle } = require('./box.js')
const { fileNames, audioFilesOf } = require('../lib/download.js')
const { safeName, nameKey, folderKeys, seriesNumber, placeOf, findLocal } = require('../lib/local.js')
const { placeIn, timeIn } = require('../lib/copies.js')
const { _forTests: player } = require('../player.js')

const BIG = { bavail: 1e9, bsize: 4096 }
// (where the downloads go - FA-011: a book in no series is a series of its own, the books of a series have their number)
const COLLECTION = 'audiobook/Collection of Beatrix Potter Stories/Collection of Beatrix Potter Stories'
const PETER = ['audiobook', 'Peter Rabbit', '01 - The Tale of Peter Rabbit']

/** A box signed in, downloads with short waits; `statfs` as the card says it. */
async function box(t, { statfs = () => BIG, media, ext = {}, ...options } = {}) {
  const dir = media ?? fs.mkdtempSync(path.join(os.tmpdir(), 'abs-media-'))
  const got = await signedIn(t, {
    ...options,
    media: dir,
    ext: {
      ...ext,
      downloadDeps: {
        statfs,
        retryMs: [20, 20, 20],
        reserveBytes: 0,
        idleMs: 150,
        sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      },
    },
  })
  return { ...got, media: dir }
}

/** A route of the API part called as the app (with the parents' login) or the core does: its JSON answer. */
function call(b, method, sub, { body = {}, query = {}, remote = '127.0.0.1' } = {}) {
  const route = b.box.routes.find((r) => r.method === method && r.sub === sub)
  assert.ok(route, `no route ${method} ${sub}`)
  return new Promise((resolve) => {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code
        return this
      },
      json: (data) => resolve({ status: res.statusCode, body: data }),
      type: () => res,
      set: () => res,
      send: (data) => resolve({ status: res.statusCode, body: data }),
    }
    route.handler({ body, query, headers: {}, socket: { remoteAddress: remote, localPort: 8200 } }, res)
  })
}

/** Until no download runs or waits. */
async function done(b) {
  for (let i = 0; i < 200 && (b.ext.downloads.job || b.ext.downloads.queue.length); i++) await settle()
  await settle()
}

const filesIn = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : null)
const partialLeft = (media) => {
  const dir = path.join(media, '.audiobookshelf-partial')
  return fs.existsSync(dir) ? fs.readdirSync(dir) : []
}

// ---- names ----

test('names: a title as a folder (forbidden characters as spaces), compared the same; the files keep their names when they sort right', () => {
  assert.equal(safeName('Teil 1: Anfang / Ende?'), 'Teil 1 Anfang Ende')
  assert.equal(safeName('...versteckt.'), 'versteckt')
  assert.equal(nameKey('Teil 1: Anfang'), nameKey('teil 1 anfang'))
  assert.ok(Buffer.byteLength(safeName('ä'.repeat(300))) <= 200)
  const files = (names) => names.map((n) => ({ name: n, ext: path.extname(n) }))
  assert.deepEqual(fileNames(files(['01 First.mp3', '02 Second.mp3'])), ['01 First.mp3', '02 Second.mp3'])
  // (the box would play "b" before "c" before "a": numbers before them keep the order of the book)
  assert.deepEqual(fileNames(files(['c.mp3', 'a.mp3', 'b.mp3'])), ['01 - c.mp3', '02 - a.mp3', '03 - b.mp3'])
  assert.deepEqual(fileNames(files(['x.mp3', 'X.mp3'])), ['01 - x.mp3', '02 - X.mp3'])
  assert.deepEqual(
    audioFilesOf({
      media: {
        audioFiles: [
          { index: 2, ino: 'b', metadata: { filename: 'b.mp3', size: 5 } },
          { index: 1, ino: 'a', metadata: { filename: 'a.mp3', size: 3 }, duration: 9 },
        ],
      },
    }).map((f) => [f.ino, f.ext, f.size]),
    [
      ['a', '.mp3', 3],
      ['b', '.mp3', 5],
    ],
  )
  assert.deepEqual(placeIn([120, 80], 150), { index: 1, at: 30 })
  assert.deepEqual(placeIn([120, 80], 999), { index: 1, at: 80 })
  assert.equal(timeIn([120, 80], 1, 30), 150)
})

// ---- FA-010, FA-011: the download ----

test('FA-010, FA-011: a tick in the app loads the book to audiobook/<series>/<nn> - <title> - its files whole, its cover, nothing half left; the box lists it', async (t) => {
  const b = await box(t)
  const before = b.box.host.changes ?? 0
  const picked = await call(b, 'post', '/dlpick', { body: { id: 'en-1', checked: true } })
  assert.deepEqual(picked.body, { ok: true, message: 'Download gestartet' })
  await done(b)
  const dir = path.join(b.media, 'audiobook', 'Peter Rabbit', '01 - The Tale of Peter Rabbit')
  assert.deepEqual(filesIn(dir), ['cover.jpg', 'peter.mp3'])
  // (the author is not part of the path)
  assert.equal(fs.existsSync(path.join(b.media, 'audiobook', 'Autor')), false)
  assert.equal(fs.readFileSync(path.join(dir, 'peter.mp3')).length, 1000)
  assert.equal(fs.readFileSync(path.join(dir, 'cover.jpg'), 'utf8'), 'JPEG-en-1')
  assert.deepEqual(partialLeft(b.media), [])
  assert.equal(b.box.host.changes, before + 1)
  assert.equal(b.ext.downloads.last.kind, 'done')
  // (the tick stays: it is on the box; the display has no arrow for it)
  const rows = (await call(b, 'get', '/dlchoices')).body.rows
  assert.equal(rows.find((r) => r.id === 'en-1').checked, true)
  assert.equal(rows.find((r) => r.id === 'en-2').checked, false)
  const shown = (await call(b, 'get', '/downloads', { query: { lib: 'lib-en' } })).body
  assert.ok(shown.local.includes('en-1'))
  // (the list "Auf der Box" has it, with a button to delete)
  const list = (await call(b, 'get', '/dllist')).body.items
  assert.equal(list.length, 1)
  assert.equal(list[0].id, 'audiobook/Peter Rabbit/01 - The Tale of Peter Rabbit')
  assert.deepEqual(
    list[0].actions.map((a) => a.label),
    ['Löschen'],
  )
  assert.match(list[0].image, /dlcover/)
})

test('FA-010: the arrow at the display loads the same - from the box itself only', async (t) => {
  const b = await box(t)
  const far = await call(b, 'get', '/download', { query: { id: 'en-c' }, remote: '192.168.1.20' })
  assert.equal(far.status, 403)
  assert.deepEqual(await b.box.ask('/download?id=en-c'), { ok: true, kind: 'started' })
  await done(b)
  assert.deepEqual(filesIn(path.join(b.media, COLLECTION)), ['01 First.mp3', '02 Second.mp3'])
  // (D-11: the book has no cover - it stays, without one)
  assert.ok(b.box.lines.some(([level, l]) => level === 'warn' && /no cover/.test(l)))
  assert.equal(b.ext.copies.get(COLLECTION).downloaded, true)
})

test('D-13: a second download waits in a row, the same book only once; both come', async (t) => {
  const b = await box(t)
  assert.equal((await b.box.ask('/download?id=en-c')).kind, 'started')
  assert.equal((await b.box.ask('/download?id=en-1')).kind, 'queued')
  assert.deepEqual(await b.box.ask('/download?id=en-1'), { ok: false, kind: 'busy' })
  const states = (await call(b, 'get', '/downloads', { query: { lib: 'lib-en' } })).body.jobs
  assert.equal(states['en-c'].state, 'loading')
  assert.equal(states['en-1'].state, 'queued')
  await done(b)
  assert.ok(fs.existsSync(path.join(b.media, COLLECTION)))
  assert.ok(fs.existsSync(path.join(b.media, ...PETER)))
  // (the display asked while they loaded: it sees them on the box at once now, not 20 s later)
  const local = (await call(b, 'get', '/downloads', { query: { lib: 'lib-en' } })).body.local
  assert.deepEqual(local.sort(), ['en-1', 'en-c'])
  // (the hidden folder of the downloads is gone)
  assert.equal(fs.existsSync(path.join(b.media, '.audiobookshelf-partial')), false)
})

test('D-06, FA-026: a book on the box already (by its title, also put there by hand) is not loaded again and stays on its tab', async (t) => {
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-media-'))
  const own = path.join(media, 'audiobook', 'Meine', 'the tale of PETER rabbit')
  fs.mkdirSync(own, { recursive: true })
  fs.writeFileSync(path.join(own, '1.mp3'), Buffer.alloc(64, 1))
  const b = await box(t, { media })
  assert.deepEqual(await b.box.ask('/download?id=en-1'), { ok: false, kind: 'exists' })
  const picked = await call(b, 'post', '/dlpick', { body: { id: 'en-1', checked: true } })
  assert.deepEqual(picked.body, { ok: false, message: 'Hörbuch ist schon auf der Box' })
  assert.ok((await b.box.ask('/tabs')).tabs.length > 0)
  assert.ok((await call(b, 'get', '/downloads', { query: { lib: 'lib-en' } })).body.local.includes('en-1'))
  // (taking the tick off deletes nothing)
  const off = await call(b, 'post', '/dlpick', { body: { id: 'en-1', checked: false } })
  assert.equal(off.body.ok, false)
  assert.ok(fs.existsSync(own))
})

test('FA-011: the place of a download - the series and the number in it, no author; a book in no series is its own', () => {
  const peter = { series: [{ name: 'Peter Rabbit', sequence: '3' }], authorName: 'Beatrix Potter' }
  assert.deepEqual(placeOf(peter, 'The Tale of the Flopsy Bunnies'), {
    folder: 'Peter Rabbit',
    album: '03 - The Tale of the Flopsy Bunnies',
  })
  assert.deepEqual(placeOf({ authorName: 'Heinrich Hoffmann' }, 'Der Struwwelpeter'), {
    folder: 'Der Struwwelpeter',
    album: 'Der Struwwelpeter',
  })
  // (only the text of the server: "Name #3"; of several series the first)
  assert.deepEqual(placeOf({ seriesName: 'Peter Rabbit #12, Sammlung #2' }, 'X'), {
    folder: 'Peter Rabbit',
    album: '12 - X',
  })
  // (no number, or one that is not a number: the title alone)
  assert.deepEqual(placeOf({ series: [{ name: 'Reihe', sequence: '' }] }, 'X'), { folder: 'Reihe', album: 'X' })
  assert.deepEqual(placeOf({ series: [{ name: 'Reihe', sequence: 'Band A' }] }, 'X'), { folder: 'Reihe', album: 'X' })
  // (what a folder cannot have; a series without a name is none)
  assert.deepEqual(placeOf({ series: [{ name: 'A/B: C', sequence: '1.5' }] }, 'Teil 1: Anfang'), {
    folder: 'A B C',
    album: '01.5 - Teil 1 Anfang',
  })
  assert.deepEqual(placeOf({ series: [{ name: ' ', sequence: '1' }] }, 'X'), { folder: 'X', album: 'X' })
  assert.equal(placeOf({}, ' / '), null)
  assert.equal(seriesNumber('7'), '07')
  assert.equal(seriesNumber('123'), '123')
  assert.equal(seriesNumber('2a'), '02a')
  assert.equal(seriesNumber('x'), '')
})

test('FA-017, FA-026: a folder with the number of the series before the title is the book (also one put there by hand)', async () => {
  assert.deepEqual(folderKeys('03 - The Tale'), ['03 - the tale', 'the tale'])
  assert.deepEqual(folderKeys('The Tale'), ['the tale'])
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-media-'))
  const own = path.join(media, 'audiobook', 'Peter Rabbit', '02 - The Tale of Benjamin Bunny')
  fs.mkdirSync(own, { recursive: true })
  fs.writeFileSync(path.join(own, '1.mp3'), Buffer.alloc(64, 1))
  assert.equal(
    (await findLocal(media, 'the tale of benjamin bunny')).rel,
    'audiobook/Peter Rabbit/02 - The Tale of Benjamin Bunny',
  )
  assert.equal(await findLocal(media, 'Benjamin Bunny'), null)
  fs.rmSync(media, { recursive: true, force: true })
})

test('NFA-008: "Alle Daten löschen" stops a download and the waiting ones; nothing half is left and nothing is "the last one"', async (t) => {
  const b = await box(t)
  assert.equal((await b.box.ask('/download?id=en-c')).kind, 'started')
  assert.equal((await b.box.ask('/download?id=en-1')).kind, 'queued')
  b.ext.downloads.forget()
  await done(b)
  assert.equal(b.ext.downloads.last, null)
  assert.deepEqual(b.ext.downloads.queue, [])
  assert.deepEqual(partialLeft(b.media), [])
  assert.equal(fs.existsSync(path.join(b.media, ...PETER)), false)
})

test('D-15: a book the box cannot play from a folder (m4b) is not loaded: "Format wird nicht unterstützt", a note at the display', async (t) => {
  const b = await box(t)
  const before = (await b.box.ask('/notice')).n
  assert.equal((await b.box.ask('/download?id=en-r')).kind, 'started')
  await done(b)
  assert.equal(b.ext.downloads.last.kind, 'format')
  assert.equal(filesIn(path.join(b.media, 'audiobook')), null)
  const note = await b.box.ask('/notice')
  assert.ok(note.n > before)
  assert.equal(note.text, 'format')
})

test('D-01: too little room - it does not start; the app says how much it needs and how much is free', async (t) => {
  const b = await box(t, { statfs: () => ({ bavail: 1, bsize: 1500 }) })
  assert.deepEqual(await b.box.ask('/download?id=en-c'), { ok: false, kind: 'space' })
  const rows = (await call(b, 'get', '/dlstate')).body.rows
  const last = rows.find((r) => r.label === 'Zuletzt')
  assert.equal(last.tone, 'error')
  assert.match(last.value, /Nicht genug Speicherplatz · Benötigt: 2 KB · Frei: 2 KB/)
  assert.equal(b.abs.state.downloadCalls.length, 0)
})

test('D-03: the connection breaks off - the rest is asked for from the same byte; for good: given up after three tries, nothing left', async (t) => {
  const b = await box(t)
  b.abs.state.breakDownloads = 1
  await b.box.ask('/download?id=en-1')
  await done(b)
  assert.equal(b.ext.downloads.last.kind, 'done')
  assert.deepEqual(
    b.abs.state.downloadCalls.map((c) => c.range),
    ['', 'bytes=500-'],
  )
  const again = await box(t)
  again.abs.state.breakDownloads = 99
  const before = (await again.box.ask('/notice')).n
  await again.box.ask('/download?id=en-c')
  await done(again)
  assert.equal(again.ext.downloads.last.kind, 'lost')
  assert.equal(again.abs.state.downloadCalls.length, 4)
  assert.equal(filesIn(path.join(again.media, 'audiobook')), null)
  assert.deepEqual(partialLeft(again.media), [])
  const note = await again.box.ask('/notice')
  assert.ok(note.n > before)
  assert.equal(note.text, 'dlLost')
  assert.ok(again.box.lines.some(([level, l]) => level === 'error' && /download of .* failed: lost/.test(l)))
})

test('D-04: the server does not answer (nothing comes) - three new tries, then "Server antwortet nicht"', async (t) => {
  const b = await box(t)
  b.abs.state.hangDownloads = true
  await call(b, 'post', '/dlpick', { body: { id: 'en-1', checked: true } })
  await done(b)
  assert.equal(b.ext.downloads.last.kind, 'server')
  assert.equal(b.abs.state.downloadCalls.length, 4)
  assert.deepEqual(partialLeft(b.media), [])
  const last = (await call(b, 'get', '/dlstate')).body.rows.find((r) => r.label === 'Zuletzt')
  assert.match(last.value, /Server antwortet nicht/)
})

test('D-10: a file of the wrong size is fetched anew; again and again: "Download fehlerhaft"', async (t) => {
  const b = await box(t)
  b.abs.state.shortDownloads = 1
  await b.box.ask('/download?id=en-1')
  await done(b)
  assert.equal(b.ext.downloads.last.kind, 'done')
  assert.equal(fs.statSync(path.join(b.media, ...PETER, 'peter.mp3')).size, 1000)
  const again = await box(t)
  again.abs.state.shortDownloads = 99
  await again.box.ask('/download?id=en-1')
  await done(again)
  assert.equal(again.ext.downloads.last.kind, 'corrupt')
  assert.equal(filesIn(path.join(again.media, 'audiobook')), null)
})

test('D-14: cancelled in the app - it stops at once, its files go; the waiting ones can be cancelled too', async (t) => {
  const b = await box(t)
  b.abs.state.hangDownloads = true
  await b.box.ask('/download?id=en-c')
  await b.box.ask('/download?id=en-1')
  await settle()
  const rows = (await call(b, 'get', '/dlstate')).body.rows
  assert.equal(rows.find((r) => r.label === 'Lädt').button.label, 'Abbrechen')
  assert.equal(rows.find((r) => r.label === 'Wartet').value, 'The Tale of Peter Rabbit')
  assert.equal((await call(b, 'post', '/dlcancelall')).body.ok, true)
  assert.equal((await call(b, 'post', '/dlcancel')).body.ok, true)
  await done(b)
  assert.equal(b.ext.downloads.last.kind, 'cancelled')
  assert.deepEqual(partialLeft(b.media), [])
  assert.equal(filesIn(path.join(b.media, 'audiobook')), null)
})

// ---- FA-044: the auto-download - the books with a tag chosen for it, one after the other ----

/** A box with a clock (the libraries load again after 5 minutes) and tags at the server: id -> tags. */
async function autoBox(t, tags, options = {}) {
  const clock = { t: 1_000_000 }
  const b = await box(t, { ...options, ext: { now: () => clock.t, ...(options.ext ?? {}) } })
  // (the second and third Peter Rabbit get audio of their own: the fake has it only for the first)
  const peter = b.abs.state.media['en-1']
  for (const [id, title, ino] of [
    ['en-2', 'The Tale of Benjamin Bunny', '7202'],
    ['en-3', 'The Tale of the Flopsy Bunnies', '7203'],
  ])
    b.abs.state.media[id] = { ...peter, title, files: peter.files.map((f) => ({ ...f, ino })) }
  setTags(b, tags)
  await reloadLibraries(b, clock)
  return { ...b, clock }
}
function setTags(b, tags) {
  for (const lib of b.abs.state.libraries)
    for (const item of lib.items) if (Object.hasOwn(tags, item.id)) item.media.tags = tags[item.id]
}
async function reloadLibraries(b, clock) {
  clock.t += 5 * 60 * 1000 + 1
  await b.ext.check()
  await settle()
}
const autoTick = async (b, id, checked = true) => (await call(b, 'post', '/autopick', { body: { id, checked } })).body
const filterTick = async (b, id, checked = true) =>
  (await call(b, 'post', '/filterpick', { body: { id, checked } })).body

test('FA-044: the books with a tag chosen are loaded one after the other, also those the tabs hide; one tagged later comes by itself', async (t) => {
  const b = await autoBox(t, { 'en-c': ['Gute Nacht'], 'en-1': ['gute nacht'], 'de-1': ['Kinder'] })
  // (the tabs show only "Kinder": the auto-download has its own choice)
  assert.deepEqual(await filterTick(b, 'kinder'), { ok: true })
  const list = (await call(b, 'get', '/autotags')).body.rows
  assert.deepEqual(
    list.map((r) => [r.id, r.checked]),
    [
      ['gute nacht', false],
      ['kinder', false],
      ['klassiker', false],
    ],
  )
  const asked = b.abs.state.calls.filter((c) => /\/api\/libraries/.test(c)).length
  assert.deepEqual(await autoTick(b, 'gute nacht'), { ok: true })
  await done(b)
  // (no load of its own at the server: what was loaded is enough)
  assert.equal(b.abs.state.calls.filter((c) => /\/api\/libraries/.test(c)).length, asked)
  assert.equal(fs.existsSync(path.join(b.media, COLLECTION)), true)
  assert.equal(fs.existsSync(path.join(b.media, ...PETER)), true)
  assert.equal(b.ext.downloads.last.kind, 'done')
  assert.ok(b.box.lines.some(([, l]) => /auto-download: 2 audiobooks in the row/.test(l)))
  assert.ok(b.box.lines.some(([, l]) => /downloaded \(auto\): audiobook\/Peter Rabbit/.test(l)))
  // (tagged at the server later: the next load of the libraries brings it)
  setTags(b, { 'en-2': ['Gute Nacht'] })
  await reloadLibraries(b, b.clock)
  await done(b)
  assert.equal(fs.existsSync(path.join(b.media, 'audiobook', 'Peter Rabbit', '02 - The Tale of Benjamin Bunny')), true)
  // (on the box already: nothing again, nothing said)
  const last = b.ext.downloads.last
  await reloadLibraries(b, b.clock)
  await done(b)
  assert.equal(b.ext.downloads.last, last)
  // (nothing ticked: off)
  assert.deepEqual(await autoTick(b, 'gute nacht', false), { ok: true })
  setTags(b, { 'en-3': ['Gute Nacht'] })
  await reloadLibraries(b, b.clock)
  await done(b)
  assert.equal(
    fs.existsSync(path.join(b.media, 'audiobook', 'Peter Rabbit', '03 - The Tale of the Flopsy Bunnies')),
    false,
  )
})

test('FA-044, F-045: a book deleted in the app stays deleted - also after a restart; loaded by hand it is a normal book again', async (t) => {
  const b = await autoBox(t, { 'en-c': ['Auto'] })
  await autoTick(b, 'auto')
  await done(b)
  const rel = COLLECTION
  assert.equal((await call(b, 'post', '/dldelete', { body: { id: rel } })).body.ok, true)
  await reloadLibraries(b, b.clock)
  await done(b)
  assert.equal(fs.existsSync(path.join(b.media, rel)), false)
  const kept = JSON.parse(fs.readFileSync(path.join(b.box.host.dataDir, 'selection.json'), 'utf8'))
  assert.deepEqual(kept, { filter: [], auto: ['Auto'], deleted: ['en-c'] })
  // (by hand: it loads, and it is off the list)
  assert.equal((await call(b, 'post', '/dlpick', { body: { id: 'en-c', checked: true } })).body.ok, true)
  await done(b)
  assert.equal(fs.existsSync(path.join(b.media, rel)), true)
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(b.box.host.dataDir, 'selection.json'), 'utf8')).deleted, [])
})

test('FA-044: one wished for by hand comes before the automatic ones; cancelled ones are not loaded again', async (t) => {
  const b = await autoBox(t, { 'en-c': ['Auto'], 'en-1': ['Auto'], 'en-2': ['Auto'] })
  b.abs.state.hangDownloads = true
  await autoTick(b, 'auto')
  await settle()
  assert.equal(b.ext.downloads.job.id, 'en-c')
  assert.deepEqual(
    b.ext.downloads.queue.map((e) => e.id),
    ['en-1', 'en-2'],
  )
  assert.equal((await b.box.ask('/download?id=en-3')).kind, 'queued')
  assert.deepEqual(
    b.ext.downloads.queue.map((e) => e.id),
    ['en-3', 'en-1', 'en-2'],
  )
  // (cancelled in the app: the next loads leave them out)
  b.ext.downloads.cancel('en-1')
  b.abs.state.hangDownloads = false
  b.ext.downloads.cancel('en-c')
  await done(b)
  await reloadLibraries(b, b.clock)
  await done(b)
  assert.equal(fs.existsSync(path.join(b.media, ...PETER)), false)
  assert.equal(fs.existsSync(path.join(b.media, COLLECTION)), false)
  assert.equal(fs.existsSync(path.join(b.media, 'audiobook', 'Peter Rabbit', '02 - The Tale of Benjamin Bunny')), true)
})

test('FA-044: the card full - one message in the app, no new try at every load; m4b and the account without the right: nothing, without a word', async (t) => {
  const full = await autoBox(t, { 'en-c': ['Auto'], 'en-1': ['Auto'] }, { statfs: () => ({ bavail: 1, bsize: 1500 }) })
  await autoTick(full, 'auto')
  await done(full)
  assert.equal(full.ext.downloads.last.kind, 'space')
  assert.equal(full.box.lines.filter(([, l]) => /auto-download paused: the card is full/.test(l)).length, 1)
  const at = full.ext.downloads.last.at
  await reloadLibraries(full, full.clock)
  await done(full)
  assert.equal(full.ext.downloads.last.at, at)
  assert.equal(full.abs.state.downloadCalls.length, 0)
  // (D-15: an m4b book is left out, the last download stays what it was)
  const m4b = await autoBox(t, { 'en-r': ['Auto'] })
  await autoTick(m4b, 'auto')
  await done(m4b)
  assert.equal(m4b.ext.downloads.last, null)
  assert.ok(
    m4b.box.lines.some(([, l]) => /auto-download of "The Tale of Little Pig Robinson" left out: format/.test(l)),
  )
  await reloadLibraries(m4b, m4b.clock)
  await done(m4b)
  assert.equal(m4b.box.lines.filter(([, l]) => /left out: format/.test(l)).length, 1)
  // (no right to download: nothing automatic - the warning of FA-042 says it)
  const no = await autoBox(t, { 'en-c': ['Auto'] })
  no.ext._account.raw.user.canDownload = false
  await autoTick(no, 'auto')
  await done(no)
  assert.equal(no.ext.downloads.last, null)
  assert.deepEqual(no.ext.downloads.queue, [])
})

test('FA-044: switched off, the waiting ones leave the row; the list is only for the parents', async (t) => {
  const b = await autoBox(t, { 'en-c': ['Auto'], 'en-1': ['Auto'], 'en-2': ['Auto'] })
  b.abs.state.hangDownloads = true
  await autoTick(b, 'auto')
  await settle()
  assert.equal(b.ext.downloads.queue.length, 2)
  await autoTick(b, 'auto', false)
  assert.deepEqual(b.ext.downloads.queue, [])
  for (const sub of ['/autotags', '/autopick']) assert.equal(b.box.routes.find((r) => r.sub === sub).session, true)
  b.ext.downloads.cancel()
  b.abs.state.hangDownloads = false
  await done(b)
})

// ---- FA-040: the box stays on while a download loads (the transitional way, lib/awake.js - NFA-009) ----

/** A box whose "not idle" file lies in a folder of the test, touched every `everyMs`. */
async function awakeBox(t, everyMs = 40) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-awake-'))
  const file = path.join(dir, 'mupibox-photos-awake')
  const b = await box(t, { ext: { awake: { file, everyMs } } })
  const touched = () => (fs.existsSync(file) ? fs.statSync(file).mtimeMs : 0)
  return { ...b, file, touched }
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms))

test('FA-040: while a download loads or waits the box stays on - the file is touched; after the last one it is not any more', async (t) => {
  const b = await awakeBox(t)
  // (signed in, checked, nothing loads: never touched)
  await b.ext.check()
  await pause(120)
  assert.equal(fs.existsSync(b.file), false)
  b.abs.state.hangDownloads = true
  await b.box.ask('/download?id=en-c')
  await b.box.ask('/download?id=en-1')
  assert.ok(fs.existsSync(b.file), 'touched at once')
  // (it keeps being touched while the first hangs and the second waits)
  let before = b.touched()
  await pause(150)
  assert.ok(b.touched() > before, 'touched again while it loads')
  assert.ok(b.box.lines.some(([, l]) => /a download runs: the box stays on/.test(l)))
  // (the first cancelled: the second still waits - still on)
  b.ext.downloads.cancel('en-c')
  await settle()
  before = b.touched()
  await pause(150)
  assert.ok(b.touched() > before, 'the next one keeps it on')
  b.abs.state.hangDownloads = false
  b.ext.downloads.cancel()
  await done(b)
  await pause(100)
  // (nothing loads or waits: not touched any more - the idle time of the box begins anew)
  before = b.touched()
  await pause(150)
  assert.equal(b.touched(), before)
  assert.ok(b.box.lines.some(([, l]) => /no download any more: the idle shutdown counts again/.test(l)))
})

test('FA-040: a failed download or the extension switched off - the box may switch off again; repeated failures do not keep it on', async (t) => {
  const b = await awakeBox(t)
  b.abs.state.down = true
  // (the server gone: the download fails after its tries)
  await b.box.ask('/download?id=en-1')
  await done(b)
  await pause(100)
  let before = b.touched()
  await pause(150)
  assert.equal(b.touched(), before)
  b.abs.state.down = false
  b.abs.state.hangDownloads = true
  await b.box.ask('/download?id=en-c')
  b.ext.stop()
  await pause(60)
  before = b.touched()
  await pause(150)
  assert.equal(b.touched(), before)
})

test('FA-040, NFA-009: the core still reads the file - idle_shutdown.sh counts /tmp/mupibox-photos-awake younger than 150 s', () => {
  const root = path.join(__dirname, '..', '..', '..')
  const script = fs.readFileSync(path.join(root, 'scripts', 'mupibox', 'idle_shutdown.sh'), 'utf8')
  const { AWAKE_FILE } = require('../lib/awake.js')
  assert.ok(script.includes(`PHOTOS_AWAKE="${AWAKE_FILE}"`), 'idle_shutdown.sh names the file')
  assert.match(script, /stat -c %Y "\$\{PHOTOS_AWAKE\}".*< 150/)
  // (the only place of the extension that knows it: lib/awake.js - the exchange in 1.6.0 stays small)
  const own = (dir) =>
    fs
      .readdirSync(dir, { withFileTypes: true })
      .flatMap((e) =>
        e.isDirectory() ? (e.name === 'test' ? [] : own(path.join(dir, e.name))) : [path.join(dir, e.name)],
      )
  const users = own(path.join(__dirname, '..'))
    .filter((f) => f.endsWith('.js'))
    .filter((f) => fs.readFileSync(f, 'utf8').includes('photos-awake'))
    .map((f) => path.relative(path.join(__dirname, '..'), f))
  assert.deepEqual(users, [path.join('lib', 'awake.js')])
})

test('D-05: a download cut by a power loss - at the next start its half files go, it does not start again, the app says so', () => {
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-media-'))
  const half = path.join(media, '.audiobookshelf-partial', 'en-c')
  fs.mkdirSync(half, { recursive: true })
  fs.writeFileSync(path.join(half, '01 First.mp3'), 'half')
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-data-'))
  fs.writeFileSync(
    path.join(dataDir, 'download.json'),
    JSON.stringify({ id: 'en-c', title: 'Collection of Beatrix Potter Stories' }),
  )
  const { createDownloads } = require('../lib/download.js')
  const lines = []
  const d = createDownloads({
    host: { dataDir, paths: { media } },
    log: { info: (l) => lines.push(l), warn: () => undefined },
    account: {},
    clientFor: () => ({}),
    connected: () => true,
    bookOn: () => null,
    copies: {},
  })
  assert.equal(fs.existsSync(path.join(media, '.audiobookshelf-partial')), false)
  assert.equal(fs.existsSync(path.join(dataDir, 'download.json')), false)
  assert.equal(d.last.kind, 'interrupted')
  assert.equal(d.job, null)
  assert.ok(lines.some((l) => /interrupted/.test(l)))
})

test('D-07: the account may not download - it does not start ("Keine Berechtigung zum Herunterladen", the hint in the app); a 403 later stops it', async (t) => {
  const b = await box(t)
  b.abs.users.mupibox.permissions.download = false
  await b.box.ask('/download?id=en-1')
  await done(b)
  assert.equal(b.ext.downloads.last.kind, 'forbidden')
  const last = (await call(b, 'get', '/dlstate')).body.rows.find((r) => r.label === 'Zuletzt')
  assert.match(
    last.value,
    /Keine Berechtigung zum Herunterladen · Am Server dem Konto der Box das Recht „Herunterladen“ geben/,
  )
  // (the sign-in stays good: a 403 of a download is no refused account)
  assert.equal(b.ext.state().auth, 'ok')
  // (known before: not even started)
  b.ext._account.raw.user.canDownload = false
  assert.deepEqual(await b.box.ask('/download?id=en-1'), { ok: false, kind: 'forbidden' })
})

test('FA-043: without the right to download the display shows no arrow; the check of the account (every 10 minutes) follows the server', async (t) => {
  const clock = { t: 1_000_000 }
  const b = await box(t, { ext: { now: () => clock.t } })
  const shown = async () => (await call(b, 'get', '/downloads', { query: { lib: 'lib-en' } })).body
  assert.equal((await shown()).can, true)
  // (taken away at the server: the box knows it with the next check of the account, not before)
  b.abs.users.mupibox.permissions.download = false
  await b.ext.check()
  assert.equal((await shown()).can, true)
  clock.t += 10 * 60 * 1000 + 1
  await b.ext.check()
  assert.equal((await shown()).can, false)
  assert.ok(b.box.lines.some(([, l]) => /the account may no longer download/.test(l)))
  assert.deepEqual(await b.box.ask('/download?id=en-1'), { ok: false, kind: 'forbidden' })
  // (given again: the arrows come back with the next check)
  b.abs.users.mupibox.permissions.download = true
  clock.t += 10 * 60 * 1000 + 1
  await b.ext.check()
  assert.equal((await shown()).can, true)
  assert.ok(b.box.lines.some(([, l]) => /the account may now download/.test(l)))
})

test('D-08: the sign-in is no longer accepted - renewed once, else given up: "Bitte in der Admin-Oberfläche neu anmelden"', async (t) => {
  const b = await box(t)
  b.abs.state.access.clear()
  b.abs.state.refresh.clear()
  await b.box.ask('/download?id=en-1')
  await done(b)
  assert.equal(b.ext.downloads.last.kind, 'relogin')
  assert.equal(filesIn(path.join(b.media, 'audiobook')), null)
})

test('D-09: the book is gone at the server - given up, the libraries are loaded anew', async (t) => {
  const b = await box(t)
  delete b.abs.state.media['en-1']
  const calls = b.abs.state.calls.filter((c) => c === '/api/libraries').length
  await b.box.ask('/download?id=en-1')
  await done(b)
  assert.equal(b.ext.downloads.last.kind, 'gone')
  await settle()
  assert.ok(b.abs.state.calls.filter((c) => c === '/api/libraries').length > calls)
})

test('D-12: the card cannot be written - given up: "Speichern nicht möglich"', async (t) => {
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-media-'))
  const b = await box(t, { media })
  // (where the hidden folder must go, a file is in the way)
  fs.writeFileSync(path.join(media, '.audiobookshelf-partial'), 'x')
  await b.box.ask('/download?id=en-1')
  await done(b)
  assert.equal(b.ext.downloads.last.kind, 'write')
})

test('the box away from home or offline: a download does not start ("Server nicht erreichbar"); signing out stops what runs', async (t) => {
  const b = await box(t)
  b.abs.state.hangDownloads = true
  await b.box.ask('/download?id=en-c')
  await settle()
  await call(b, 'post', '/logout')
  await done(b)
  assert.equal(b.ext.downloads.last.kind, 'cancelled')
  assert.deepEqual(await b.box.ask('/download?id=en-1'), { ok: false, kind: 'gone' })
})

// ---- FA-012: delete in the app only ----

test('FA-012: "Löschen" in the app deletes the copy on the box (and the empty folder of the series), never the book at the server', async (t) => {
  const b = await box(t)
  await b.box.ask('/download?id=en-1')
  await done(b)
  const rel = 'audiobook/Peter Rabbit/01 - The Tale of Peter Rabbit'
  const cover = await call(b, 'get', '/dlcover', { query: { rel } })
  assert.equal(String(cover.body), 'JPEG-en-1')
  const calls = b.abs.state.calls.length
  const removed = await call(b, 'post', '/dldelete', { body: { id: rel } })
  assert.deepEqual(removed.body, { ok: true, message: 'Gelöscht' })
  assert.equal(fs.existsSync(path.join(b.media, 'audiobook', 'Peter Rabbit')), false)
  assert.ok(fs.existsSync(path.join(b.media, 'audiobook')))
  assert.equal(b.ext.copies.get(rel), null)
  assert.deepEqual((await call(b, 'get', '/dllist')).body.items, [])
  // (nothing went to the server)
  assert.equal(b.abs.state.calls.length, calls)
  assert.ok(b.abs.state.media['en-1'])
  // (only what the box downloaded, inside the audiobooks)
  assert.equal((await call(b, 'post', '/dldelete', { body: { id: 'audiobook/../music' } })).body.ok, false)
  // (the routes that delete need the parents' login)
  assert.equal(b.box.routes.find((r) => r.sub === '/dldelete').session, true)
})

// ---- FA-026, FA-016: the progress of a copy on the box ----

test('FA-026: a copy that plays tells the server where it is (a session of the box), offline it is kept and sent later', async (t) => {
  const b = await box(t)
  await b.box.ask('/download?id=en-c')
  await done(b)
  const start = await b.box.ask(`/copy?path=${encodeURIComponent(COLLECTION)}`)
  assert.equal(start.ok, true)
  assert.equal(start.files, 2)
  // (not tapped on a tab: the place of the account, here none - FA-039)
  assert.deepEqual([start.start, start.tapped], [{ index: 0, at: 0 }, false])
  // (second 30 of the second file: second 150 of the book)
  assert.deepEqual(
    await b.box.ask('/copysync', {
      method: 'POST',
      body: JSON.stringify({ sid: start.sid, index: 1, seconds: 30, listened: 30 }),
    }),
    { ok: true },
  )
  await settle()
  const sent = b.abs.state.localSessions.at(-1)
  assert.equal(sent.libraryItemId, 'en-c')
  assert.equal(sent.currentTime, 150)
  assert.equal(sent.playMethod, 3)
  assert.equal(b.abs.state.progress['en-c'].currentTime, 150)
  assert.equal(b.ext.listening.pending, 0)
  // (offline: kept, and sent when the server is back)
  b.abs.state.down = true
  await b.box.ask('/copysync', {
    method: 'POST',
    body: JSON.stringify({ sid: start.sid, index: 1, seconds: 50, listened: 20, close: true }),
  })
  await settle()
  assert.equal(b.ext.listening.pending, 1)
  b.abs.state.down = false
  await b.ext.check()
  assert.equal(b.ext.listening.pending, 0)
  assert.equal(b.abs.state.progress['en-c'].currentTime, 170)
})

test('FA-026: a copy put there by hand is matched by its title; with other files than the server it is not (said once in the log)', async (t) => {
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-media-'))
  const mine = path.join(media, 'audiobook', 'Potter', 'collection of beatrix potter stories')
  fs.mkdirSync(mine, { recursive: true })
  fs.writeFileSync(path.join(mine, 'a.mp3'), Buffer.alloc(64, 1))
  fs.writeFileSync(path.join(mine, 'b.mp3'), Buffer.alloc(64, 1))
  const odd = path.join(media, 'audiobook', 'Potter', 'The Tale of Peter Rabbit')
  fs.mkdirSync(odd, { recursive: true })
  for (const n of ['1.mp3', '2.mp3']) fs.writeFileSync(path.join(odd, n), Buffer.alloc(64, 1))
  const b = await box(t, { media })
  const rel = 'audiobook/Potter/collection of beatrix potter stories'
  assert.equal((await b.box.ask(`/copy?path=${encodeURIComponent(rel)}`)).ok, true)
  assert.equal(b.ext.copies.get(rel).downloaded, false)
  // (not in the list of the downloads: the app does not delete what was put there by hand)
  assert.deepEqual((await call(b, 'get', '/dllist')).body.items, [])
  const other = 'audiobook/Potter/The Tale of Peter Rabbit'
  assert.equal((await b.box.ask(`/copy?path=${encodeURIComponent(other)}`)).ok, false)
  assert.equal((await b.box.ask(`/copy?path=${encodeURIComponent(other)}`)).ok, false)
  assert.equal(b.box.lines.filter(([, l]) => /has 2 audio files, the server 1/.test(l)).length, 1)
  // (nothing outside the audiobooks)
  assert.equal((await b.box.ask(`/copy?path=${encodeURIComponent('audiobook/../x')}`)).ok, false)
  assert.equal((await b.box.ask('/copy?path=music%2FA%2FB')).ok, false)
})

test('FA-024: a copy tapped on a tab starts where the account got to - once; a finished book from the start', async (t) => {
  const b = await box(t)
  await b.box.ask('/download?id=en-c')
  await done(b)
  b.abs.state.progress['en-c'] = { progress: 0.65, currentTime: 130, isFinished: false, lastUpdate: Date.now() }
  const tap = await b.box.ask('/play?id=en-c')
  assert.equal(tap.local, true)
  const start = await b.box.ask(`/copy?path=${encodeURIComponent(COLLECTION)}`)
  assert.deepEqual([start.start, start.tapped], [{ index: 1, at: 10 }, true])
  // (once: the next start is no tap on the tab)
  assert.equal((await b.box.ask(`/copy?path=${encodeURIComponent(COLLECTION)}`)).tapped, false)
  b.abs.state.progress['en-c'] = { progress: 1, currentTime: 200, isFinished: true }
  await b.box.ask('/play?id=en-c')
  assert.deepEqual((await b.box.ask(`/copy?path=${encodeURIComponent(COLLECTION)}`)).start, { index: 0, at: 0 })
})

test('player part: a copy that plays is reported every 30 s, at a pause and at its end; it jumps once where the API part says', async () => {
  const sent = []
  const jumps = []
  let meta = { path: 'audiobook/A/B', playing: true, pause: false, currentTracknr: 1, positionSeconds: 0 }
  let t = 0
  const w = player.createCopyWatch({
    ask: async (sub, options) => {
      if (sub.startsWith('/copy?')) return { ok: true, sid: 's1', start: { index: 1, at: 10 } }
      sent.push(JSON.parse(options.body))
      return { ok: true }
    },
    meta: () => meta,
    now: () => t,
    jump: async (rel, index, at) => jumps.push([rel, index, at]),
  })
  w.tick()
  await settle()
  assert.deepEqual(jumps, [['audiobook/A/B', 1, 10]])
  meta = { ...meta, currentTracknr: 2, positionSeconds: 10 }
  for (let i = 0; i < 31; i++) {
    t += 1000
    meta = { ...meta, positionSeconds: 10 + i }
    w.tick()
  }
  assert.equal(sent.length, 1)
  assert.equal(sent[0].index, 1)
  assert.equal(sent[0].listened, 30)
  meta = { ...meta, pause: true }
  w.tick()
  assert.equal(sent.length, 2)
  meta = { ...meta, pause: false, finished: true }
  w.tick()
  assert.equal(sent.at(-1).finished, true)
  assert.equal(sent.at(-1).close, true)
  // (another folder, the music, the stream of the server: nothing)
  meta = { path: 'music/X/Y', playing: true }
  w.tick()
  meta = { path: '_audiobookshelf_', playing: true }
  w.tick()
  await settle()
  assert.equal(sent.length, 3)
})

// ---- FA-039: a copy started another way (Home Assistant, a button, the player's own list) ----

const copy = (b) => b.box.ask(`/copy?path=${encodeURIComponent(COLLECTION)}`)
const copySync = (b, body) => b.box.ask('/copysync', { method: 'POST', body: JSON.stringify(body) })

test('FA-039: a copy started not from a tab - the place of the server; finished there: from the start; the server away: the place known last on the box', async (t) => {
  const b = await box(t)
  await b.box.ask('/download?id=en-c')
  await done(b)
  b.abs.state.progress['en-c'] = { progress: 0.65, currentTime: 130, isFinished: false, lastUpdate: 0 }
  // (heard long ago: the box's place later wins, FA-024)
  const started = await copy(b)
  assert.deepEqual([started.start, started.tapped], [{ index: 1, at: 10 }, false])
  // (heard on at the box to second 140, then the server is away: that place is the one known last)
  await copySync(b, { sid: started.sid, index: 1, seconds: 20, listened: 10, close: true })
  await settle()
  assert.equal(b.abs.state.progress['en-c'].currentTime, 140)
  b.abs.state.down = true
  await b.ext.check()
  assert.deepEqual((await copy(b)).start, { index: 1, at: 20 })
  // (kept on the card: also after a restart of the API part)
  assert.equal(b.ext.copies.get(COLLECTION).place.time, 140)
  b.abs.state.down = false
  await b.ext.check()
  b.abs.state.progress['en-c'] = { progress: 1, currentTime: 200, isFinished: true, lastUpdate: Date.now() }
  assert.deepEqual((await copy(b)).start, { index: 0, at: 0 })
})

test('FA-039: stopped before the jump to the place heard last - nothing is kept, nothing goes to the server', async (t) => {
  const b = await box(t)
  await b.box.ask('/download?id=en-c')
  await done(b)
  b.abs.state.progress['en-c'] = { progress: 0.65, currentTime: 130, isFinished: false, lastUpdate: Date.now() }
  const sessions = b.abs.state.localSessions.length
  const started = await copy(b)
  assert.deepEqual(await copySync(b, { sid: started.sid, discard: true }), { ok: true })
  await settle()
  assert.equal(b.ext.listening.pending, 0)
  assert.equal(b.abs.state.localSessions.length, sessions)
  assert.equal(b.abs.state.progress['en-c'].currentTime, 130)
  // (the session is over: nothing more of it)
  assert.deepEqual(await copySync(b, { sid: started.sid, index: 0, seconds: 3, listened: 3 }), { ok: false })
})

/** The player part with a copy that plays: what it sends, where it jumps; `answer` of /copy, `began` where the player began it. */
function watch({ answer, began, jumpTicks = 0 }) {
  const out = { sent: [], jumps: [], t: 0 }
  out.meta = { path: 'audiobook/A/B', playing: true, pause: false, currentTracknr: 1, positionSeconds: 0 }
  let release = null
  out.w = player.createCopyWatch({
    ask: async (sub, options) => {
      if (sub.startsWith('/copy?')) return { ok: true, sid: 's1', ...answer }
      out.sent.push(JSON.parse(options.body))
      return { ok: true }
    },
    meta: () => out.meta,
    now: () => out.t,
    where: async () => began,
    jump: (rel, index, at) => {
      out.jumps.push([rel, index, at])
      if (!jumpTicks) return Promise.resolve()
      return new Promise((r) => {
        release = r
      })
    },
  })
  out.release = () => release?.()
  return out
}

test('FA-039, NFA-007: player part - begun at the start (Home Assistant, say): a jump to the place heard last, nothing reported before', async () => {
  const p = watch({
    answer: { start: { index: 1, at: 10 }, tapped: false },
    began: { index: 0, time: 0.4 },
    jumpTicks: 1,
  })
  p.w.tick()
  await settle()
  assert.deepEqual(p.jumps, [['audiobook/A/B', 1, 10]])
  // (while it jumps: a pause, 40 s - nothing goes)
  for (let i = 0; i < 40; i++) {
    p.t += 1000
    p.meta = { ...p.meta, positionSeconds: i, pause: i % 2 === 0 }
    p.w.tick()
  }
  assert.deepEqual(p.sent, [])
  p.release()
  await settle()
  // (from the place it jumped to)
  p.meta = { ...p.meta, pause: false, currentTracknr: 2, positionSeconds: 10 }
  p.w.tick()
  p.meta = { ...p.meta, pause: true, positionSeconds: 11 }
  p.w.tick()
  assert.deepEqual(
    p.sent.map((x) => [x.index, x.seconds]),
    [[1, 11]],
  )
})

test('FA-039: player part - stopped before the jump: the API part is told to forget it, no place is sent', async () => {
  const p = watch({
    answer: { start: { index: 1, at: 10 }, tapped: false },
    began: { index: 0, time: 0.4 },
    jumpTicks: 1,
  })
  p.w.tick()
  await settle()
  p.meta = { path: '', playing: false }
  p.w.tick()
  await settle()
  assert.deepEqual(p.sent, [{ sid: 's1', discard: true }])
})

test('FA-039: player part - the box went on itself ("Fortsetzen"), or the player tells nothing: no jump; it is reported from there', async () => {
  for (const began of [{ index: 2, time: 30 }, { index: 0, time: 300 }, null]) {
    const p = watch({ answer: { start: { index: 1, at: 10 }, tapped: false }, began })
    p.w.tick()
    await settle()
    assert.deepEqual(p.jumps, [], JSON.stringify(began))
    p.meta = { ...p.meta, currentTracknr: 3, positionSeconds: 31 }
    p.w.tick()
    p.meta = { ...p.meta, pause: true }
    p.w.tick()
    assert.deepEqual(
      p.sent.map((x) => [x.index, x.seconds]),
      [[2, 31]],
    )
  }
  // (begun at the start, the place heard last is the start too: no jump either)
  const p = watch({ answer: { start: { index: 0, at: 0 }, tapped: false }, began: { index: 0, time: 0.2 } })
  p.w.tick()
  await settle()
  assert.deepEqual(p.jumps, [])
})

test('the display: which books lie on the box and which load - only for a library on a tab', async (t) => {
  const b = await box(t)
  assert.deepEqual((await call(b, 'get', '/downloads', { query: { lib: 'nope' } })).body, { local: [], jobs: {} })
})
