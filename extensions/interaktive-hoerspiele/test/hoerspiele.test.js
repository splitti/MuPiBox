// Tests of the "Interaktive Hörspiele" extension without a display or the internet: the story rules, the data of a scene and a play, and the
// API part with a fake content server and a temporary folder.
// node --test extensions/interaktive-hoerspiele/test/hoerspiele.test.js
'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const logic = require('../logic.js')
const api = require('../api.js')

const engine = () => import('../engine.js')

// ---- a small story, as the content server delivers it ---------------------------------------------------------------------------
const rawScene = (id, extra = {}) => ({
  id,
  title: `Scene ${id}`,
  question: null,
  delay_decisions: 10,
  decision: `Go to ${id}`,
  subtitles: [],
  subtitles_host: [{ speaker: 'Host', start: 0, end: 2, text: 'Hello' }],
  bell_enabled: false,
  bell_timecode: 0,
  audio_scene: { url: `/uploads/scene_${id}_abc.wav` },
  audio_host: null,
  visual: [],
  decisions: [],
  set_variables: [],
  auto_jumps: [],
  ...extra,
})

const rawPlay = {
  id: 7,
  slug: 'a_play',
  title: 'A play',
  subline: 'Your game',
  subline_end: 'The end',
  description: [{ type: 'paragraph', children: [{ type: 'text', text: 'Once upon a time' }] }],
  copy_end: [
    { children: [{ text: '{% if verloren == "true" %}' }] },
    { children: [{ text: 'You lost.' }] },
    { children: [{ text: '{% elseif bells < 3 %}' }] },
    { children: [{ text: 'Few bells: {count}' }] },
    { children: [{ text: '{% else %}' }] },
    { children: [{ text: 'Many bells {bells}' }] },
    { children: [{ text: '{% endif %}' }] },
  ],
  has_bells: true,
  badge_text: 'Neu',
  cover_image: { url: '/uploads/cover_1.jpg' },
  start_scene: { id: 1 },
  end_scenes: [{ id: 5 }, { id: 6 }],
  play_variables: [{ key: 'verloren', value: 'false' }, { key: 'bells', value: '9' }],
  end_actions: [
    { label: 'Again', kind: 'restart', condition_variable: 'verloren', condition_value: 'false', target_scene: null },
    { label: 'Retry', kind: 'retry_checkpoint', condition_variable: 'verloren', condition_value: 'true', target_scene: { id: 3 } },
    { label: 'Evil', kind: 'format_disk', condition_variable: null, condition_value: null, target_scene: null },
  ],
}

// ---- the data -----------------------------------------------------------------------------------------------------------------
test('a scene is cut to what the display needs; file names only, and only plain ones', () => {
  const scene = logic.normalizeScene(
    rawScene(4, {
      question: 'Which way?',
      audio_host: { url: '/uploads/host_4.wav' },
      visual: [{ center_x: 0, center_y: -90, burns: true, burns_factor: 1, image: [{ url: '/uploads/pic_4.jpg' }] }, { image: [{ url: '/uploads/../../etc/passwd' }] }],
      decisions: [{ id: 8, decision: 'Left', audio_decision: { url: '/uploads/sample_8.wav' } }, { id: 'x' }, { id: 9, decision: 'Right', audio_decision: null }],
      auto_jumps: [{ variable: 'bells', operator: '<', value: '3', target_scene: { id: 11 } }, { variable: '', operator: '<', value: '1', target_scene: { id: 12 } }],
      set_variables: [{ key: 'verloren', value: 'true' }],
      bell_enabled: true,
      bell_timecode: 11.35,
    }),
  )
  assert.equal(scene.id, 4)
  assert.equal(scene.audioScene, 'scene_4_abc.wav')
  assert.equal(scene.audioHost, 'host_4.wav')
  assert.deepEqual(scene.visuals.map((v) => v.file), ['pic_4.jpg'], 'a path out of the folder is dropped')
  assert.deepEqual(scene.decisions, [{ id: 8, label: 'Left', audio: 'sample_8.wav' }, { id: 9, label: 'Right', audio: null }])
  assert.deepEqual(scene.autoJumps, [{ variable: 'bells', operator: '<', value: '3', target: 11 }])
  assert.deepEqual(scene.bell, { enabled: true, at: 11.35 })
  assert.deepEqual(scene.setVariables, [{ key: 'verloren', value: 'true' }])
  assert.equal(logic.normalizeScene({ title: 'no id' }), null)
})

test('only plain names of known file types are media', () => {
  assert.equal(logic.mediaName('/uploads/a_b-1.wav'), 'a_b-1.wav')
  assert.equal(logic.mediaName('x.JPG'), 'x.JPG')
  for (const bad of ['/uploads/../x.wav', 'a/b.wav', '..wav', 'x.exe', 'x', '', null, undefined, '/etc/passwd', 'a b.wav']) assert.equal(logic.mediaName(bad), null, String(bad))
})

test('a play: variables without "bells", the known kinds of end buttons, the end scenes', () => {
  const play = logic.normalizePlay(rawPlay)
  assert.equal(play.slug, 'a_play')
  assert.deepEqual(play.variables, { verloren: 'false' })
  assert.deepEqual(play.endScenes, [5, 6])
  assert.deepEqual(play.endActions.map((a) => a.kind), ['restart', 'retry_checkpoint'])
  assert.equal(play.endActions[1].target, 3)
  assert.deepEqual(play.description, ['Once upon a time'])
  assert.equal(play.cover, 'cover_1.jpg')
  assert.equal(logic.normalizePlay({ ...rawPlay, slug: '../x' }), null)
  assert.equal(logic.normalizePlay({ ...rawPlay, start_scene: null }), null)
})

test('only the box itself may change something', () => {
  assert.equal(logic.fromBox({ socket: { remoteAddress: '127.0.0.1' }, headers: {} }), true)
  assert.equal(logic.fromBox({ socket: { remoteAddress: '::ffff:127.0.0.1' }, headers: {} }), true)
  assert.equal(logic.fromBox({ socket: { remoteAddress: '192.168.1.50' }, headers: {} }), false)
  assert.equal(logic.fromBox({ socket: { remoteAddress: '192.168.1.50' }, headers: {} }, ['192.168.1.50']), true, 'the box reached by its own address')
  assert.equal(logic.fromBox({ socket: { remoteAddress: '127.0.0.1' }, headers: { 'x-forwarded-for': '1.2.3.4' } }), false)
})

test('a saved position keeps only what the player can use', () => {
  const ok = logic.cleanSave({ play: 'a_play', scene: '12', phase: 'host', t: '33.37', bells: '4,5,x,5', vars: '{"verloren":"true","bells":"99","__proto__":"x","n":3}', title: 'T' }, 'a_play')
  assert.deepEqual(ok, { scene: 12, phase: 'host', t: 33.4, bells: [4, 5], vars: { verloren: 'true', n: '3' }, title: 'T' })
  assert.equal(logic.cleanSave({ play: 'other', scene: '1' }, 'a_play'), null)
  assert.equal(logic.cleanSave({ play: 'a_play', scene: '-3' }, 'a_play'), null)
  const odd = logic.cleanSave({ play: 'a_play', scene: '1', phase: 'weird', t: '-4', vars: 'not json' }, 'a_play')
  assert.deepEqual([odd.phase, odd.t, odd.vars], ['scene', 0, {}])
})

// ---- the rules ----------------------------------------------------------------------------------------------------------------
test('comparisons: numbers as numbers, anything else for equality only', async () => {
  const { compare } = await engine()
  assert.equal(compare(2, '<', '3'), true)
  assert.equal(compare('3', '>=', 3), true)
  assert.equal(compare(10, '<', 9), false, 'not as text')
  assert.equal(compare('true', '==', 'true'), true)
  assert.equal(compare('a', '!=', 'b'), true)
  assert.equal(compare('a', '<', 'b'), false)
})

test('a run starts with the play\'s variables, takes over a saved one and sets variables when a scene is entered', async () => {
  const { newRun, runFrom, enterScene } = await engine()
  const play = logic.normalizePlay(rawPlay)
  const run = newRun(play)
  assert.deepEqual(run, { vars: { verloren: 'false' }, bells: [] })
  const back = runFrom(play, { vars: { verloren: 'true', evil: 'x' }, bells: [3, 3, 'a', 4] })
  assert.deepEqual(back, { vars: { verloren: 'true' }, bells: [3, 4] })
  enterScene(run, { setVariables: [{ key: 'verloren', value: 'true' }, { key: 'bells', value: '50' }] })
  assert.deepEqual(run, { vars: { verloren: 'true' }, bells: [] }, 'the bells are not a variable that can be set')
})

test('a bell is counted once, when the scene\'s audio has passed its time', async () => {
  const { ringBell, newRun } = await engine()
  const run = newRun({})
  const scene = { id: 9, bell: { enabled: true, at: 11.35 } }
  assert.equal(ringBell(run, scene, 5), false)
  assert.equal(ringBell(run, scene, 11.4), true)
  assert.equal(ringBell(run, scene, 12), false)
  assert.deepEqual(run.bells, [9])
  assert.equal(ringBell(run, { id: 10, bell: { enabled: false, at: 0 } }, 99), false)
})

test('what follows a scene: jump, ending, one way, choices or a dead end', async () => {
  const { nextAfterAudio, newRun, choicesDue } = await engine()
  const play = logic.normalizePlay(rawPlay)
  const run = newRun(play)
  const base = { id: 2, decisions: [], autoJumps: [], delay: 10 }
  assert.deepEqual(nextAfterAudio({ ...base, id: 5 }, play, run), { kind: 'end' })
  assert.deepEqual(nextAfterAudio({ ...base, decisions: [{ id: 8 }] }, play, run), { kind: 'single', id: 8 })
  assert.deepEqual(nextAfterAudio({ ...base, decisions: [{ id: 8 }, { id: 9 }] }, play, run), { kind: 'choices' })
  assert.deepEqual(nextAfterAudio(base, play, run), { kind: 'deadend' })
  const jumping = { ...base, id: 5, autoJumps: [{ variable: 'bells', operator: '<', value: '3', target: 6 }, { variable: 'bells', operator: '>=', value: '3', target: 7 }] }
  assert.deepEqual(nextAfterAudio(jumping, play, run), { kind: 'jump', id: 6 })
  run.bells = [1, 2, 3]
  assert.deepEqual(nextAfterAudio(jumping, play, run), { kind: 'jump', id: 7 })
  // (the choices come up after the delay of the host's speech; not on an ending, not for a single way)
  const two = { ...base, decisions: [{ id: 8 }, { id: 9 }] }
  assert.equal(choicesDue(two, play, 9.9), false)
  assert.equal(choicesDue(two, play, 10), true)
  assert.equal(choicesDue({ ...two, id: 5 }, play, 99), false)
  assert.equal(choicesDue({ ...base, decisions: [{ id: 8 }] }, play, 99), false)
})

test('a scene that leads nowhere gives the choices of the scene before back after the delay of the host\'s speech', async () => {
  const { backChoicesDue, newRun } = await engine()
  const play = logic.normalizePlay(rawPlay)
  const run = newRun(play)
  const dead = { id: 2, decisions: [], autoJumps: [], delay: 10 }
  assert.equal(backChoicesDue(dead, play, run, 9.9), false)
  assert.equal(backChoicesDue(dead, play, run, 10), true)
  assert.equal(backChoicesDue({ ...dead, delay: undefined }, play, run, 10), true, 'ten seconds when the scene says nothing')
  assert.equal(backChoicesDue({ ...dead, id: 5 }, play, run, 99), false, 'an ending shows its page instead')
  assert.equal(backChoicesDue({ ...dead, decisions: [{ id: 8 }] }, play, run, 99), false, 'a scene with a way on is not a dead end')
  assert.equal(backChoicesDue({ ...dead, autoJumps: [{ variable: 'bells', operator: '>=', value: '0', target: 6 }] }, play, run, 99), false)
})

test('the end page: text by the conditions, the number of bells, the buttons that apply', async () => {
  const { copyFor, pickActions, newRun } = await engine()
  const play = logic.normalizePlay(rawPlay)
  const run = newRun(play)
  run.bells = [1, 2]
  assert.deepEqual(copyFor(play.copyEnd, run), ['Few bells: 2'])
  run.bells = [1, 2, 3]
  assert.deepEqual(copyFor(play.copyEnd, run), ['Many bells {bells}'])
  run.vars.verloren = 'true'
  assert.deepEqual(copyFor(play.copyEnd, run), ['You lost.'])
  assert.deepEqual(pickActions(play, run).map((a) => a.label), ['Retry'])
  run.vars.verloren = 'false'
  assert.deepEqual(pickActions(play, run).map((a) => a.label), ['Again'])
  // (nested conditions)
  const nested = ['{% if a == 1 %}', 'A', '{% if b == 2 %}', 'B', '{% endif %}', '{% endif %}', 'always']
  assert.deepEqual(copyFor(nested, { vars: { a: '1', b: '2' }, bells: [] }), ['A', 'B', 'always'])
  assert.deepEqual(copyFor(nested, { vars: { a: '1', b: '0' }, bells: [] }), ['A', 'always'])
  assert.deepEqual(copyFor(nested, { vars: { a: '0', b: '2' }, bells: [] }), ['always'])
})

test('the subtitle line and the picture at a time', async () => {
  const { lineAt, visualAt } = await engine()
  const lines = [{ start: 0, end: 2, text: 'a' }, { start: 2, end: 5, text: 'b' }]
  assert.equal(lineAt(lines, 1).text, 'a')
  assert.equal(lineAt(lines, 2).text, 'b')
  assert.equal(lineAt(lines, 5), null)
  assert.equal(lineAt(null, 1), null)
  const one = [{ file: 'a' }]
  assert.equal(visualAt(one, 99, NaN).file, 'a')
  const even = [{ file: 'a' }, { file: 'b' }, { file: 'c' }]
  assert.equal(visualAt(even, 1, 30).file, 'a')
  assert.equal(visualAt(even, 15, 30).file, 'b')
  assert.equal(visualAt(even, 29, 30).file, 'c')
  const timed = [{ file: 'a', timecode: 0 }, { file: 'b', timecode: 10 }]
  assert.equal(visualAt(timed, 9, NaN).file, 'a')
  assert.equal(visualAt(timed, 10, NaN).file, 'b')
  assert.equal(visualAt([], 0, 0), null)
})

test('a snapshot has the place, the time and what has been decided', async () => {
  const { snapshot, newRun } = await engine()
  const play = logic.normalizePlay(rawPlay)
  const run = newRun(play)
  run.bells = [3]
  assert.deepEqual(snapshot(play, 12, 'host', 33.37, run), { play: 'a_play', scene: 12, phase: 'host', t: 33.4, bells: [3], vars: { verloren: 'false' } })
  assert.equal(snapshot(play, 12, 'x', NaN, run).t, 0)
})

test('a picture is placed so the scene\'s focus point is in the middle, as far as the cover allows', async () => {
  const { coverPosition } = await engine()
  // (a square picture on a 800x480 page: it fills the width and is 320 too high; the focus point sets which 480 of it show)
  const page = { w: 800, h: 480 }
  const square = { w: 2048, h: 2048 }
  assert.deepEqual(coverPosition({ x: 0, y: 0 }, square, page), { x: 50, y: 50 })
  assert.equal(coverPosition({ x: 0, y: -90 }, square, page).y, 0, 'the top of the picture')
  assert.equal(coverPosition({ x: 0, y: 90 }, square, page).y, 100, 'the bottom')
  assert.equal(coverPosition({ x: 40, y: 0 }, square, page).x, 50, 'nothing to move on the axis that fits exactly')
  const mid = coverPosition({ x: 0, y: -10 }, square, page).y
  assert.ok(mid > 0 && mid < 50, String(mid))
})

// ---- the API part --------------------------------------------------------------------------------------------------------------
const mkdtemp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mpx-ih-'))

/** A box with a fake content server; `calls` lists what was asked for. */
function setup({ down = false, media = null, changed = () => {}, volume = 10, cap = 100, deaf = false, settings = { pauseMusic: false }, noFfmpeg = false } = {}) {
  let boxVolume = volume
  const dataDir = mkdtemp()
  const routes = {}
  const calls = []
  const scenes = { 1: rawScene(1, { decisions: [{ id: 2, decision: 'Two' }], audio_host: { url: '/uploads/host_1.wav' } }), 2: rawScene(2) }
  const fetchFake = async (url) => {
    calls.push(String(url))
    const u = String(url)
    // (the player of the box)
    if (u.includes(':5005/')) {
      if (deaf) throw new Error('no player')
      const step = /\/([+-])5\?/.exec(u)
      if (step) boxVolume = Math.min(cap, Math.max(0, boxVolume + (step[1] === '+' ? 5 : -5)))
      return { ok: true, status: 200, json: async () => ({ volume: boxVolume }) }
    }
    if (down) throw new Error('offline')
    if (u.includes('/api/plays?')) return { ok: true, status: 200, json: async () => ({ data: [rawPlay] }) }
    const found = /filters\[id\]\[\$eq\]=(\d+)/.exec(u)
    if (found) return { ok: true, status: 200, json: async () => ({ data: scenes[found[1]] ? [scenes[found[1]]] : [] }) }
    if (u.includes('/uploads/')) {
      const body = Buffer.from('RIFFdata')
      return { ok: true, status: 200, headers: { get: () => String(body.length) }, arrayBuffer: async () => body }
    }
    return { ok: false, status: 404 }
  }
  const host = {
    dataDir,
    log: { warn() {}, info() {} },
    settings: () => settings,
    deps: {
      fetch: fetchFake,
      addresses: () => ['192.168.1.2'],
      sleep: async () => {},
      // (ffmpeg: the fake writes the small picture where it is told to)
      execFile: (cmd, args, options, done) => {
        if (noFfmpeg) return done(new Error('not found'))
        fs.writeFileSync(args[args.length - 1], 'JPEGDATA')
        done(null)
      },
    },
    ...(media ? { paths: { media }, libraryChanged: changed } : {}),
    route: (method, sub, handler) => {
      routes[`${method} ${sub}`] = handler
    },
  }
  api.activate(host)
  const call = async (name, query = {}, from = '127.0.0.1') => {
    const out = { status: 200, body: undefined, file: undefined }
    const res = {
      status(code) {
        out.status = code
        return res
      },
      set() {
        return res
      },
      json(body) {
        out.body = body
        return res
      },
      end() {
        return res
      },
      sendFile(file) {
        out.file = file
        return res
      },
    }
    await routes[`get ${name}`]({ query, headers: {}, socket: { remoteAddress: from } }, res)
    return out
  }
  return { call, calls, dataDir }
}

test('the list of plays and a scene come from the content server once, then from the disk', async () => {
  const box = setup()
  const first = await box.call('/plays')
  assert.equal(first.body.ok, true)
  assert.equal(first.body.plays[0].slug, 'a_play')
  await box.call('/plays')
  assert.equal(box.calls.filter((c) => c.includes('/api/plays?')).length, 1)
  const scene = await box.call('/scene', { id: '1' })
  assert.equal(scene.body.scene.audioHost, 'host_1.wav')
  await box.call('/scene', { id: '1' })
  assert.equal(box.calls.filter((c) => c.includes('filters[id][$eq]=1')).length, 1)
  assert.equal((await box.call('/scene', { id: 'x' })).status, 400)
  assert.equal((await box.call('/scene', { id: '99' })).status, 502)
})

test('with no internet the last copies are used', async () => {
  const dataDir = mkdtemp()
  fs.writeFileSync(path.join(dataDir, 'plays.json'), JSON.stringify([logic.normalizePlay(rawPlay)]))
  const old = new Date(Date.now() - 48 * 3600 * 1000)
  fs.utimesSync(path.join(dataDir, 'plays.json'), old, old)
  fs.mkdirSync(path.join(dataDir, 'scenes'))
  fs.writeFileSync(path.join(dataDir, 'scenes', '1.json'), JSON.stringify(logic.normalizeScene(rawScene(1))))
  fs.utimesSync(path.join(dataDir, 'scenes', '1.json'), old, old)
  const routes = {}
  api.activate({
    dataDir,
    log: { warn() {} },
    deps: { fetch: async () => { throw new Error('offline') } },
    route: (m, s, h) => (routes[`${m} ${s}`] = h),
  })
  const run = async (name, query) => {
    let body
    await routes[`get ${name}`]({ query, headers: {}, socket: { remoteAddress: '127.0.0.1' } }, { status: () => ({ json: (b) => (body = b), end() {} }), set: () => ({ json: (b) => (body = b) }), json: (b) => (body = b) })
    return body
  }
  assert.equal((await run('/plays', {})).plays[0].slug, 'a_play')
  assert.equal((await run('/scene', { id: '1' })).scene.id, 1)
})

test('a media file is loaded once, kept, and only plain names are served', async () => {
  const box = setup()
  const first = await box.call('/media', { f: 'host_1.wav' })
  assert.equal(first.file, path.join(box.dataDir, 'cache', 'host_1.wav'))
  assert.equal(fs.readFileSync(first.file, 'utf8'), 'RIFFdata')
  await box.call('/media', { f: 'host_1.wav' })
  assert.equal(box.calls.filter((c) => c.includes('/uploads/host_1.wav')).length, 1)
  assert.equal((await box.call('/media', { f: '../plays.json' })).status, 400)
  assert.equal((await box.call('/media', { f: 'x.exe' })).status, 400)
  // (a file copied in by hand is used as it is)
  fs.writeFileSync(path.join(box.dataDir, 'cache', 'mine.wav'), 'x')
  await box.call('/media', { f: 'mine.wav' })
  assert.equal(box.calls.filter((c) => c.includes('/uploads/mine.wav')).length, 0)
})

test('the saved position: saved, read back, forgotten; only by the box and only for a known play', async () => {
  const box = setup()
  const query = { play: 'a_play', scene: '2', phase: 'host', t: '12.5', bells: '1,2', vars: '{"verloren":"false"}', title: 'Scene 2' }
  assert.equal((await box.call('/save', query, '192.168.1.77')).status, 403, 'a phone in the network')
  assert.equal((await box.call('/save', { ...query, play: 'nope' })).status, 400)
  assert.equal((await box.call('/save', query)).body.ok, true)
  const back = (await box.call('/progress', { play: 'a_play' })).body.saved
  assert.deepEqual([back.scene, back.phase, back.t, back.bells, back.vars, back.title], [2, 'host', 12.5, [1, 2], { verloren: 'false' }, 'Scene 2'])
  assert.ok(back.savedAt > 0)
  assert.equal((await box.call('/plays')).body.saves.a_play.scene, 2)
  await box.call('/forget', { play: 'a_play' })
  assert.equal((await box.call('/progress', { play: 'a_play' })).body.saved, null)
})

test('a whole play can be loaded for offline use', async () => {
  const box = setup()
  assert.equal((await box.call('/offline', { play: 'a_play' }, '192.168.1.77')).status, 403)
  assert.equal((await box.call('/offline', { play: 'nope' })).status, 404)
  assert.equal((await box.call('/offline', { play: 'a_play' })).body.state, 'loading')
  let state
  for (let i = 0; i < 100; i++) {
    state = (await box.call('/offline/state', { play: 'a_play' })).body
    if (state.state !== 'loading') break
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
  // (scenes 5 and 6 of the play do not exist on the fake server: counted as failed, the rest is loaded)
  assert.equal(state.state, 'partial')
  assert.ok(fs.existsSync(path.join(box.dataDir, 'cache', 'host_1.wav')))
  assert.ok(fs.existsSync(path.join(box.dataDir, 'cache', 'cover_1.jpg')))
})

test('the tab is for the box\'s own display', async () => {
  const box = setup()
  assert.equal((await box.call('/state')).body.available, true)
  assert.equal((await box.call('/state', {}, '192.168.1.77')).body.available, false)
  assert.equal((await box.call('/state', {}, '192.168.1.2')).body.available, true, 'reached by the box\'s own address')
})

test('small=1 serves a small copy of a picture, made once; without ffmpeg the original', async () => {
  const box = setup()
  const small = await box.call('/media', { f: 'cover_1.jpg', small: '1' })
  assert.match(small.file, /thumb_cover_1\.jpg$/)
  assert.equal(fs.readFileSync(small.file, 'utf8'), 'JPEGDATA')
  const again = await box.call('/media', { f: 'cover_1.jpg', small: '1' })
  assert.equal(again.file, small.file)
  assert.match((await box.call('/media', { f: 'cover_1.jpg' })).file, /cover_1\.jpg$/, 'without small: the original')
  assert.doesNotMatch((await box.call('/media', { f: 'host_1.wav', small: '1' })).file, /thumb_/, 'no small copy of a sound')
  const bare = setup({ noFfmpeg: true })
  assert.doesNotMatch((await bare.call('/media', { f: 'cover_1.jpg', small: '1' })).file, /thumb_/)
})

test('folderName: a title becomes a safe folder name', () => {
  const logic = require('../logic.js')
  assert.equal(logic.folderName('Albrecht Dürer: Ritter/Tod?'), 'Albrecht Dürer Ritter Tod')
  assert.equal(logic.folderName('..'), null)
  assert.equal(logic.folderName('  a   b '), 'a b')
})

test('each play becomes an album folder with its cover; only its own folders are touched', async () => {
  const media = mkdtemp()
  let changes = 0
  const box = setup({ media, changed: () => changes++ })
  const done = await box.call('/sync')
  assert.equal(done.body.ok, true)
  const [folder, slug] = Object.entries(done.body.albums)[0]
  assert.equal(slug, 'a_play')
  assert.match(folder, /^audiobook\//)
  const dir = path.join(media, folder)
  assert.ok(fs.existsSync(path.join(dir, '.interaktive-hoerspiele')))
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('cover.')), 'cover picture')
  assert.equal(changes, 1)
  await box.call('/sync')
  assert.equal(changes, 1, 'nothing new, nothing announced')
  assert.deepEqual((await box.call('/state')).body.albums, done.body.albums)
  assert.equal((await box.call('/sync', {}, '8.8.8.8')).status, 403, 'only the box itself')
  // a folder of the user's own with the same name is left alone
  const own = mkdtemp()
  fs.mkdirSync(path.join(own, 'audiobook', path.basename(folder)), { recursive: true })
  fs.writeFileSync(path.join(own, 'audiobook', path.basename(folder), 'mine.mp3'), 'x')
  const other = setup({ media: own })
  assert.deepEqual((await other.call('/sync')).body.albums, {})
  assert.deepEqual(fs.readdirSync(path.join(own, 'audiobook', path.basename(folder))), ['mine.mp3'])
})

test('placement tab: no albums in the library, the ones made before go; placement library: the tab is left to the albums', async () => {
  const media = mkdtemp()
  const first = setup({ media })
  const made = Object.keys((await first.call('/sync')).body.albums)
  assert.equal(made.length, 1)
  assert.ok(fs.existsSync(path.join(media, made[0])))
  const tabbed = setup({ media, settings: { pauseMusic: false, placement: 'tab' } })
  const answer = await tabbed.call('/sync')
  assert.deepEqual(answer.body.albums, {})
  assert.equal(fs.existsSync(path.join(media, made[0])), false, 'the folder of this extension is removed')
  assert.equal((await tabbed.call('/state')).body.placement, 'tab')
})

test('a core that cannot open the albums with the page of a play: the plays stay in the tab, no albums', async () => {
  const media = mkdtemp()
  const box = setup({ media, settings: { pauseMusic: false, placement: 'library' } })
  assert.equal(Object.keys((await box.call('/sync')).body.albums).length, 1, 'unknown yet: albums as chosen')
  const told = await box.call('/state', { library: '0' })
  assert.equal(told.body.placement, 'tab', 'the display says its core cannot: the tab it is')
  await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual((await box.call('/state')).body.albums, {}, 'albums taken away')
  assert.equal((await box.call('/state', { library: '1' }, '8.8.8.8')).body.placement, 'tab', 'only the box itself can tell')
  assert.equal((await box.call('/state', { library: '1' })).body.placement, 'library')
})

// ---- the volume of the box (the keys of the player page) ---------------------------------------------------------------------------
test('the volume route tells the volume of the box and moves it by the steps of the player', async () => {
  const box = setup({ volume: 10 })
  assert.deepEqual((await box.call('/volume')).body, { ok: true, volume: 10 })
  assert.equal((await box.call('/volume', { dir: 'up' })).body.volume, 15)
  assert.equal((await box.call('/volume', { dir: 'up' })).body.volume, 20)
  assert.equal((await box.call('/volume', { dir: 'down' })).body.volume, 15)
  assert.ok(box.calls.some((u) => u.includes('/+5?src=interaktive-hoerspiele')))
  assert.ok(box.calls.some((u) => u.includes('/-5?src=interaktive-hoerspiele')))
  assert.equal((await box.call('/volume', { dir: 'sideways' })).body.volume, 15, 'anything else only reads')
})

test('at the maximum volume of the box the key leaves it, and a player that does not answer gives no number', async () => {
  const box = setup({ volume: 20, cap: 20 })
  assert.equal((await box.call('/volume', { dir: 'up' })).body.volume, 20)
  const deaf = setup({ deaf: true })
  assert.deepEqual((await deaf.call('/volume')).body, { ok: true, volume: null })
})

test('only the box itself may change the volume', async () => {
  const box = setup()
  assert.equal((await box.call('/volume', { dir: 'up' }, '8.8.8.8')).status, 403)
  assert.ok(!box.calls.some((u) => u.includes('/+5')))
})
