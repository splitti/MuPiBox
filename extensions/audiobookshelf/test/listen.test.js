// Milestone 4: listening and progress (FA-006, FA-009, FA-016, FA-017, FA-023, FA-024, FA-035; W-01 to W-07).
// node --test extensions/audiobookshelf/test/*.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const playback = require('../lib/playback.js')
const { findLocal, sameName } = require('../lib/local.js')
const { fromBox, owned } = require('../lib/listen.js')
const { signedIn, playerFor, settle } = require('./box.js')
const { createFakeAbs } = require('./fake-abs.js')

// ---- the tracks of a book ----

test('tracks: the chapters of one file are the tracks; a chapter across two files makes the files the tracks', () => {
  const one = playback.filesOf({ audioTracks: [{ startOffset: 0, duration: 300, contentUrl: '/api/items/a/file/1' }] })
  const chapters = [
    { start: 0, end: 100, title: 'I' },
    { start: 100, end: 200, title: 'II' },
    { start: 200, end: 300.4, title: 'III' },
  ]
  assert.deepEqual(
    playback.tracksOf(one, chapters).map((t) => [t.file, t.from, t.to, t.title]),
    [
      [0, 0, 100, 'I'],
      [0, 100, 200, 'II'],
      [0, 200, 300, 'III'],
    ],
  )
  const two = playback.filesOf({
    audioTracks: [
      { startOffset: 120, duration: 80, contentUrl: '/api/items/a/file/2', title: '02 Second.mp3' },
      { startOffset: 0, duration: 120, contentUrl: '/api/items/a/file/1', title: '01 First.mp3' },
    ],
  })
  const across = playback.tracksOf(two, [
    { start: 0, end: 150, title: 'A' },
    { start: 150, end: 200, title: 'B' },
  ])
  assert.deepEqual(
    across.map((t) => [t.file, t.from, t.to, t.title, t.at]),
    [
      [0, 0, 120, '01 First', 0],
      [1, 0, 80, '02 Second', 120],
    ],
  )
  // (no chapters: the files)
  assert.equal(playback.tracksOf(two, []).length, 2)
  // a place of the book in the tracks, and back
  assert.deepEqual(playback.locate(across, 130), { index: 1, at: 10 })
  assert.deepEqual(playback.locate(playback.tracksOf(one, chapters), 126), { index: 1, at: 126 })
  assert.equal(playback.bookTime(two, across, 1, 10), 130)
})

test('the clock: right within two minutes of the server; a place heard offline is dated by the time since then (W-05)', () => {
  assert.equal(playback.clockRight(new Date(1_000_000_000_000).toUTCString(), 1_000_000_090_000), true)
  assert.equal(playback.clockRight(new Date(1_000_000_000_000).toUTCString(), 1_000_000_600_000), false)
  assert.equal(playback.clockRight(undefined, Date.now()), false)
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'abs-q-')), 'progress.json')
  let clock = 5_000 // (the box's clock is far off while it is offline)
  let uptime = 100
  const queue = playback.createQueue(file, { now: () => clock, mark: () => ({ boot: 'b1', uptime }) })
  queue.put({ id: 's1', userId: 'u1', displayTitle: 'X' }, 42, 30)
  assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  // an hour later the clock is right: the place counts as heard an hour ago
  clock = 1_800_000_000_000
  uptime = 3700
  const [due] = playback.createQueue(file, { now: () => clock, mark: () => ({ boot: 'b1', uptime }) }).due()
  assert.equal(due.updatedAt, 1_800_000_000_000 - 3600 * 1000)
  assert.equal(due.currentTime, 42)
  assert.equal(due.boot, undefined)
  // after a restart of the box: the time it had then
  const [after] = playback.createQueue(file, { now: () => clock, mark: () => ({ boot: 'b2', uptime: 10 }) }).due()
  assert.equal(after.updatedAt, 5_000)
})

// ---- a tap on a book, the stream ----

test('a tap on a book: the player page opens the folder of the extension; the player gets the chapters from where the account got to (FA-006, FA-009); no session before the player starts (FA-023, W-02)', async (t) => {
  const { abs, box } = await signedIn(t)
  const tap = await box.ask('/play?id=en-r')
  assert.equal(tap.ok, true)
  assert.deepEqual(tap.media, {
    type: 'library',
    category: 'audiobook',
    id: '_audiobookshelf_',
    libraryPath: '_audiobookshelf_',
    title: 'The Tale of Little Pig Robinson',
    artist: 'Autor',
    noResume: true,
  })
  // (no session before the player starts: a block of the playing time starts nothing - FA-023)
  assert.equal(abs.state.sessions.size, 0)
  const now = await box.ask('/now')
  assert.equal(now.ok, true)
  assert.equal(now.tracks.length, 3)
  assert.deepEqual(
    now.tracks.map((x) => x.title),
    ['Chapter I', 'Chapter II', 'Chapter III'],
  )
  // the account got to 42 % of 300 s: chapter II at second 126
  assert.deepEqual(now.start, { index: 1, at: 126 })
  // (mpv gets the files from the stream server of the API part on 127.0.0.1, at an address of this session)
  assert.match(now.tracks[0].url, /^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{32}\/0$/)
  assert.equal(now.tracks[1].url.replace(/\/\d+$/, ''), now.tracks[0].url.replace(/\/\d+$/, ''))
  assert.equal(abs.state.deviceInfo.clientName, 'MuPiBox')
  assert.match(abs.state.deviceInfo.deviceId, /^[a-f0-9-]{36}$/)
  // (a book that is not on a tab: nothing)
  assert.equal((await box.ask('/play?id=nope')).ok, false)
})

test('a finished book starts from the beginning', async (t) => {
  const { box } = await signedIn(t)
  await box.ask('/play?id=en-1')
  const now = await box.ask('/now')
  assert.deepEqual(now.start, { index: 0, at: 0 })
  assert.deepEqual(
    now.tracks.map((x) => x.title),
    ['peter'],
  )
})

test('the stream: the audio file passes through with its Range, the token stays in the API part; only the open session, only for the box itself', async (t) => {
  const { abs, box } = await signedIn(t)
  await box.ask('/play?id=en-c')
  const now = await box.ask('/now')
  // (a chapter goes on into the next file: the files are the tracks)
  assert.deepEqual(
    now.tracks.map((x) => x.title),
    ['01 First', '02 Second'],
  )
  const part = await fetch(now.tracks[1].url, { headers: { Range: 'bytes=10-19' } })
  assert.equal(part.status, 206)
  assert.equal(part.headers.get('content-range'), 'bytes 10-19/800')
  assert.deepEqual([...new Uint8Array(await part.arrayBuffer())], Array(10).fill(3))
  const whole = await fetch(now.tracks[0].url)
  assert.equal(whole.status, 200)
  assert.equal((await whole.arrayBuffer()).byteLength, 1200)
  assert.deepEqual(abs.state.fileCalls, [
    { ino: '7102', range: 'bytes=10-19' },
    { ino: '7101', range: '' },
  ])
  const other = now.tracks[0].url.replace(/[a-f0-9]{32}/, 'f'.repeat(32))
  assert.equal((await fetch(other)).status, 404)
  assert.equal((await fetch(now.tracks[0].url.replace(/\/0$/, '/7'))).status, 404)
  // (a new session: the address of the one before is gone)
  await box.ask('/now')
  assert.equal((await fetch(now.tracks[0].url)).status, 404)
  // from another device of the network, or through the proxy of port 80: not at all
  assert.equal(fromBox({ socket: { remoteAddress: '192.168.1.20', localPort: 8200 } }), false)
  assert.equal(fromBox({ socket: { remoteAddress: '127.0.0.1', localPort: 8201 } }), false)
  assert.equal(fromBox({ socket: { remoteAddress: '::ffff:127.0.0.1', localPort: 8200 } }), true)
  for (const sub of ['/now', '/sync', '/broken']) {
    const route = box.routes.find((r) => r.sub === sub)
    const out = await new Promise((resolve) => {
      const res = {
        status: (code) => ({ json: (body) => resolve({ code, body }) }),
        json: (body) => resolve({ code: 200, body }),
      }
      route.handler(
        { socket: { remoteAddress: '10.0.0.7', localPort: 8200 }, query: {}, params: {}, headers: {}, body: {} },
        res,
      )
    })
    assert.equal(out.code, 403, sub)
  }
})

// ---- the progress ----

test('progress: every 30 s while it plays, at a pause and at the stop to the server; the tab shows it at once (FA-016)', async (t) => {
  const { abs, box } = await signedIn(t)
  await box.ask('/play?id=en-r')
  const p = playerFor(box)
  const started = await p.logic.play()
  assert.deepEqual(started, { album: 'The Tale of Little Pig Robinson', totalTracks: 3 })
  // mpv: every chapter from its start to its end (back and the list begin there), chapter II first, then a jump to 126
  assert.equal(p.mpv.index, 1)
  assert.equal(p.mpv.entries[1].options, 'start=100.000,end=200.000')
  assert.equal(p.mpv.entries[0].options, 'start=0.000,end=100.000')
  assert.equal(p.mpv.at, 126)
  await p.play(35, 126)
  const first = abs.state.syncs[0]
  assert.equal(first.kind, 'sync')
  assert.ok(first.timeListened >= 28 && first.timeListened <= 31, String(first.timeListened))
  assert.ok(first.currentTime > 150 && first.currentTime < 160)
  // the place in the track the player page shows
  assert.deepEqual(p.logic.progress(171, 1), { position: 71, duration: 100, progress: 71 })
  await p.pause()
  assert.equal(abs.state.syncs.length, 2)
  assert.equal(abs.state.syncs[1].currentTime, 171)
  p.logic.onStop()
  await settle()
  assert.equal(abs.state.syncs.at(-1).kind, 'close')
  assert.equal(abs.state.progress['en-r'].currentTime, 171)
  // (the tab: 171 of 300 s)
  const lib = await box.ask('/library?id=lib-en')
  assert.equal(lib.entries.find((e) => e.id === 'en-r').progress, 57)
})

test('FA-038, NFA-007: Home Assistant (integration and MQTT) asks and steers the player of the box - what it reads and does with a stream fits one chapter', async (t) => {
  // (the player of the box asks these functions of the extension for every one who asks it: the display, Home Assistant, MQTT,
  //  the buttons - none is asked for by name)
  const { abs, box } = await signedIn(t)
  await box.ask('/play?id=en-r')
  const p = playerFor(box)
  // album and totalTracks of /local
  assert.deepEqual(await p.logic.play(), { album: 'The Tale of Little Pig Robinson', totalTracks: 3 })
  // currentTrackname and the track list of currentTracknr
  assert.equal(p.logic.trackName(2), 'Chapter II')
  assert.deepEqual(
    p.logic.tracklist().map((x) => [x.position, x.name]),
    [
      [1, 'Chapter I'],
      [2, 'Chapter II'],
      [3, 'Chapter III'],
    ],
  )
  // positionSeconds and durationSeconds: of the chapter, not of the file
  assert.deepEqual(p.logic.progress(126, 1), { position: 26, duration: 100, progress: 26 })
  // seekpos:<percent> - a place of the same chapter, as a time of its file; "previous" at the start of the chapter: 0 %
  assert.equal(p.logic.seek(50, 1), 150)
  assert.equal(p.logic.seek(0, 1), 100)
  assert.equal(p.logic.seek(100, 1), 200)
  // next: mpv plays the next chapter - the numbers follow
  p.mpv.index = 2
  assert.deepEqual(p.logic.progress(230, 2), { position: 30, duration: 100, progress: 30 })
  assert.equal(p.logic.seek(50, 2), 250)
  // pause and stop of Home Assistant are those of the player: the place goes to the server (FA-016)
  await p.play(5, 230)
  await p.pause()
  assert.equal(abs.state.syncs.at(-1).currentTime, 235)
  p.logic.onStop()
  await settle()
  assert.equal(abs.state.syncs.at(-1).kind, 'close')
  assert.equal(abs.state.progress['en-r'].currentTime, 235)
})

test('the end of the book: the session closes at its end, the book is finished', async (t) => {
  const { abs, box } = await signedIn(t)
  await box.ask('/play?id=en-r')
  const p = playerFor(box)
  await p.logic.play()
  p.mpv.index = 2
  await p.play(5, 294)
  await p.logic.onFinished()
  await settle()
  const last = abs.state.syncs.at(-1)
  assert.equal(last.kind, 'close')
  assert.equal(last.currentTime, 300)
  assert.equal(abs.state.progress['en-r'].isFinished, true)
  const lib = await box.ask('/library?id=lib-en')
  assert.equal(lib.entries.find((e) => e.id === 'en-r').done, true)
})

test('W-03: the server not reachable at the stop - the place is kept and sent when it is back (FA-016)', async (t) => {
  const { abs, box, ext } = await signedIn(t)
  await box.ask('/play?id=en-r')
  const p = playerFor(box)
  await p.logic.play()
  await p.play(10, 126)
  abs.state.down = true
  p.logic.onStop()
  await settle()
  assert.equal(ext.listening.pending, 1)
  const kept = fs.readFileSync(path.join(box.host.dataDir, 'progress.json'), 'utf8')
  assert.match(kept, /"currentTime":136/)
  assert.ok(box.lines.some(([level, l]) => level === 'info' && /progress kept on the box/.test(l)))
  // (the server comes back: the next check sends it as a session of the box, with when it was heard)
  abs.state.down = false
  await ext.check()
  assert.equal(ext.listening.pending, 0)
  assert.equal(fs.existsSync(path.join(box.host.dataDir, 'progress.json')), false)
  const sent = abs.state.localSessions.at(-1)
  assert.equal(sent.id, 'ses-1')
  assert.equal(sent.currentTime, 136)
  assert.equal(sent.libraryItemId, 'en-r')
  assert.equal(sent.deviceInfo.clientName, 'MuPiBox')
  assert.ok(Math.abs(sent.updatedAt - Date.now()) < 5000)
  assert.equal(abs.state.progress['en-r'].currentTime, 136)
})

test('FA-024, W-04: a place heard later on the phone wins over the one the box kept offline', async (t) => {
  const { abs, box, ext } = await signedIn(t)
  await box.ask('/play?id=en-r')
  const p = playerFor(box)
  await p.logic.play()
  await p.play(10, 126)
  abs.state.down = true
  p.logic.onStop()
  await settle()
  // (meanwhile the phone listened, further back in the book)
  abs.state.progress['en-r'] = { progress: 0.1, currentTime: 30, isFinished: false, lastUpdate: Date.now() + 60_000 }
  abs.state.down = false
  await ext.check()
  assert.equal(abs.state.localSessions.length, 1)
  assert.equal(abs.state.progress['en-r'].currentTime, 30)
  // the next start begins there
  await box.ask('/play?id=en-r')
  assert.deepEqual((await box.ask('/now')).start, { index: 0, at: 30 })
})

test('W-05: with a wrong clock the kept place waits (one warning), and goes when the clock is right', async (t) => {
  const { abs, box, ext } = await signedIn(t)
  await box.ask('/play?id=en-r')
  const p = playerFor(box)
  await p.logic.play()
  await p.play(5, 126)
  abs.state.down = true
  p.logic.onStop()
  await settle()
  abs.state.down = false
  abs.state.clockOffsetMs = 10 * 60 * 1000
  await ext.check()
  await ext.check()
  assert.equal(ext.listening.pending, 1)
  assert.equal(abs.state.localSessions.length, 0)
  assert.equal(box.lines.filter(([level, l]) => level === 'warn' && /clock of the box/.test(l)).length, 1)
  abs.state.clockOffsetMs = 0
  await ext.check()
  assert.equal(ext.listening.pending, 0)
  assert.equal(abs.state.localSessions.length, 1)
})

test('W-01: the server breaks off in the middle of a file - the rest is asked for from the same byte, mpv gets the whole file', async (t) => {
  const { abs, box } = await signedIn(t)
  await box.ask('/play?id=en-r')
  const now = await box.ask('/now')
  abs.state.breakFiles = 1
  const res = await fetch(now.tracks[0].url, { headers: { Range: 'bytes=1000-' } })
  assert.equal(res.status, 206)
  const bytes = new Uint8Array(await res.arrayBuffer())
  assert.equal(bytes.length, 2000)
  assert.ok(bytes.every((b) => b === 1))
  assert.deepEqual(abs.state.fileCalls, [
    { ino: '7001', range: 'bytes=1000-' },
    { ino: '7001', range: 'bytes=2000-2999' },
  ])
  // (no break for the player part)
  assert.deepEqual(await box.ask(`/broken?sid=${now.sessionId}`), { broken: false })
  assert.ok(box.lines.some(([level, l]) => level === 'info' && /broke off: asked again/.test(l)))
})

test('W-01: the server away for a moment - the file is asked for again (up to three tries) and comes', async (t) => {
  const { abs, box } = await signedIn(t)
  await box.ask('/play?id=en-r')
  const now = await box.ask('/now')
  abs.state.down = true
  setTimeout(() => {
    abs.state.down = false
  }, 60)
  const res = await fetch(now.tracks[0].url, { headers: { Range: 'bytes=0-9' } })
  assert.equal(res.status, 206)
  assert.equal((await res.arrayBuffer()).byteLength, 10)
})

test('W-01: the server gone for good - after three tries the player part stops, keeps the place and the display says "Verbindung verloren"', async (t) => {
  const { abs, box, ext } = await signedIn(t)
  await box.ask('/play?id=en-r')
  const p = playerFor(box)
  await p.logic.play()
  await p.play(10, 126)
  const before = (await box.ask('/notice')).n
  abs.state.down = true
  // (mpv asks for the next part of the file: not to be had, also after three tries)
  assert.equal((await fetch(p.mpv.entries[1].file, { headers: { Range: 'bytes=100-' } })).status, 502)
  await p.logic.onFinished()
  await settle()
  assert.equal(p.mpv.stopped, 1)
  const note = await box.ask('/notice')
  assert.equal(note.n > before, true)
  assert.equal(note.text, 'lost')
  assert.ok(box.lines.some(([level, l]) => level === 'error' && /stream broke off/.test(l)))
  assert.equal(ext.listening.pending, 1)
  assert.match(fs.readFileSync(path.join(box.host.dataDir, 'progress.json'), 'utf8'), /"currentTime":136/)
})

test('a jump of the child to the next chapter is no break: the book plays on', async (t) => {
  const { abs, box } = await signedIn(t)
  await box.ask('/play?id=en-r')
  const p = playerFor(box)
  await p.logic.play()
  await p.play(3, 126)
  p.mpv.index = 2
  p.tick()
  await settle()
  await p.play(3, 200)
  assert.equal(p.mpv.stopped, 0)
  assert.equal(abs.state.sessions.size, 1)
  assert.equal(p.logic._state().pos.book, 203)
})

// ---- a copy on the box ----

test('FA-017: a book that lies on the box plays from there - found by its title, without regard to case; no session at the server', async (t) => {
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-media-'))
  const dir = path.join(media, 'audiobook', 'Beatrix Potter', 'the tale of little pig ROBINSON')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, '01.mp3'), Buffer.alloc(64, 7))
  const rel = 'audiobook/Beatrix Potter/the tale of little pig ROBINSON'
  const entry = {
    type: 'library',
    category: 'audiobook',
    libraryPath: rel,
    title: 'the tale of little pig ROBINSON',
    artist: 'Beatrix Potter',
    cover: '/api/library/file?x',
  }
  const { abs, box } = await signedIn(t, { media, localLibrary: [entry] })
  const tap = await box.ask('/play?id=en-r')
  assert.equal(tap.ok, true)
  assert.equal(tap.local, true)
  assert.deepEqual(tap.media, entry)
  assert.equal(abs.state.sessions.size, 0)
  assert.equal(abs.state.fileCalls.length, 0)
})

test('W-06: a copy on the box that cannot be played: a message, no stream instead', async (t) => {
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-media-'))
  const dir = path.join(media, 'audiobook', 'The Tale of Peter Rabbit')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, '01.mp3'), '')
  const { abs, box } = await signedIn(t, { media })
  const tap = await box.ask('/play?id=en-1')
  assert.deepEqual(tap, { ok: false, notice: 'broken' })
  assert.equal(abs.state.sessions.size, 0)
  assert.ok(box.lines.some(([level, l]) => level === 'error' && /cannot be played/.test(l)))
})

test('local copies: the name of the folder is the title (case, spaces and Unicode form do not count); a folder without audio is none', async () => {
  const media = fs.mkdtempSync(path.join(os.tmpdir(), 'abs-media-'))
  fs.mkdirSync(path.join(media, 'audiobook', 'A', 'Max  und Moritz', 'cover'), { recursive: true })
  fs.mkdirSync(path.join(media, 'audiobook', 'B', 'MAX UND MORITZ'), { recursive: true })
  fs.writeFileSync(path.join(media, 'audiobook', 'B', 'MAX UND MORITZ', 'b.ogg'), 'x')
  assert.equal((await findLocal(media, 'Max und Moritz')).rel, 'audiobook/B/MAX UND MORITZ')
  assert.equal(await findLocal(media, 'Faust'), null)
  assert.equal(sameName('Für Elise'.normalize('NFD')), sameName('FÜR ELISE'))
})

test('not reachable: a tap says so; signing out keeps what was kept for a new sign-in (FA-035)', async (t) => {
  const { abs, box, ext } = await signedIn(t)
  await box.ask('/play?id=en-r')
  const p = playerFor(box)
  await p.logic.play()
  await p.play(5, 126)
  abs.state.down = true
  p.logic.onStop()
  await settle()
  await ext.check()
  assert.deepEqual(await box.ask('/play?id=en-r'), { ok: false })
  assert.equal(ext.listening.pending, 1)
  await box.ask('/logout', { method: 'POST', body: '{}' })
  assert.equal(ext.listening.pending, 1)
  assert.ok(fs.existsSync(path.join(box.host.dataDir, 'progress.json')))
  assert.ok(box.lines.some(([level, l]) => level === 'info' && /kept until the same account signs in again/.test(l)))
})

/** A place heard while the server was away: kept on the box (W-03). */
async function keptOffline(t) {
  const b = await signedIn(t)
  await b.box.ask('/play?id=en-r')
  const p = playerFor(b.box)
  await p.logic.play()
  await p.play(10, 126)
  b.abs.state.down = true
  p.logic.onStop()
  await settle()
  assert.equal(b.ext.listening.pending, 1)
  return b
}
const signIn = (box, sub, values) => box.ask(sub, { method: 'POST', body: JSON.stringify({ values }) })

test('FA-035: signed out, then the same account again - by an API key now - the place kept goes to the server', async (t) => {
  const { abs, box, ext } = await keptOffline(t)
  await box.ask('/logout', { method: 'POST', body: '{}' })
  abs.state.down = false
  // (the same account, another way of the sign-in: the server and the account count, not the way)
  assert.equal((await signIn(box, '/loginkey', { apiKey: 'valid-api-key' })).ok, true)
  await ext.check()
  assert.equal(ext.listening.pending, 0)
  assert.equal(abs.state.localSessions.at(-1).currentTime, 136)
  assert.equal(abs.state.progress['en-r'].currentTime, 136)
})

test('FA-035: a sign-in that is not accepted any more - the place waits, a new sign-in of the account sends it', async (t) => {
  const { abs, box, ext } = await keptOffline(t)
  abs.state.down = false
  // (the server forgot the sign-in of the box: "Neu anmelden")
  abs.state.refresh.clear()
  abs.state.access.clear()
  await ext.check()
  assert.equal(ext.state().auth, 'relogin')
  assert.equal(ext.listening.pending, 1)
  assert.equal(abs.state.localSessions.length, 0)
  assert.equal((await signIn(box, '/loginlocal', { username: 'mupibox', password: 'right-password' })).ok, true)
  await ext.check()
  assert.equal(ext.listening.pending, 0)
  assert.equal(abs.state.localSessions.at(-1).currentTime, 136)
})

test('FA-035: another account signs in - the place kept is dropped (one info line) and nothing of it is sent', async (t) => {
  const { abs, box, ext } = await keptOffline(t)
  abs.users.oma = { id: 'u2', username: 'oma', password: 'other-password', permissions: { download: true } }
  abs.state.down = false
  assert.equal((await signIn(box, '/loginlocal', { username: 'oma', password: 'other-password' })).ok, true)
  await ext.check()
  assert.equal(ext.listening.pending, 0)
  assert.equal(abs.state.localSessions.length, 0)
  assert.equal(
    box.lines.filter(([level, l]) => level === 'info' && /of another account or server is dropped/.test(l)).length,
    1,
  )
})

test('FA-035: another server - the place kept is dropped at the sign-in there; back at the first server before that it is sent', async (t) => {
  const { abs, box, ext } = await keptOffline(t)
  const other = createFakeAbs()
  const otherUrl = await other.start()
  t.after(() => other.stop())
  // (only the address changes: nothing is dropped - and nothing is sent to the other server)
  await box.change({ server: otherUrl })
  assert.equal(ext.listening.pending, 1)
  await box.change({ server: abs.url })
  abs.state.down = false
  await ext.check()
  assert.equal(ext.listening.pending, 0)
  assert.equal(abs.state.localSessions.length, 1)
})

test('FA-035: another server signed in at - what was kept for the first is dropped', async (t) => {
  const { box, ext } = await keptOffline(t)
  const other = createFakeAbs()
  const otherUrl = await other.start()
  t.after(() => other.stop())
  await box.change({ server: otherUrl })
  assert.equal((await signIn(box, '/loginlocal', { username: 'mupibox', password: 'right-password' })).ok, true)
  await ext.check()
  assert.equal(ext.listening.pending, 0)
  assert.equal(other.state.localSessions.length, 0)
})

test('FA-035: whose a place is - the server and the account; one kept by version 1.0.0 has no server, its account counts', () => {
  assert.equal(owned({ server: 'http://a', userId: 'u1' }, 'http://a', 'u1'), true)
  assert.equal(owned({ server: 'http://a', userId: 'u1' }, 'http://b', 'u1'), false)
  assert.equal(owned({ server: 'http://a', userId: 'u1' }, 'http://a', 'u2'), false)
  assert.equal(owned({ userId: 'u1' }, 'http://b', 'u1'), true)
  assert.equal(owned({ userId: 'u1' }, 'http://b', 'u2'), false)
})

test('no secret leaves the API part: not in the answers to the player and the display, not in the log, not on the card', async (t) => {
  const { abs, box } = await signedIn(t)
  await box.ask('/play?id=en-r')
  const now = await box.ask('/now')
  const p = playerFor(box)
  await p.logic.play()
  await p.play(5, 126)
  abs.state.down = true
  p.logic.onStop()
  await settle()
  const seen = [
    JSON.stringify(now),
    JSON.stringify(await box.ask('/notice')),
    box.lines.map((l) => l[1]).join('\n'),
    fs.readFileSync(path.join(box.host.dataDir, 'progress.json'), 'utf8'),
  ].join('\n')
  for (const secret of abs.secrets()) assert.ok(!seen.includes(secret), 'a secret got out')
})
