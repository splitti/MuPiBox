// node --test extensions/audiobookshelf/test/*.test.js
// The display part borrows from the box (FA-036, FA-037): the classes and elements of its header and its carousel, the numbers of
// its carousel. These tests read the box's own source in this repository: a change there that this copy would miss fails here.
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..')
const app = path.join(root, '..', '..', 'src', 'frontend-box', 'src', 'app')
const read = (...parts) => fs.readFileSync(path.join(...parts), 'utf8')

/** All the box's display source below a directory (ts, html, scss). */
const allOf = (dir) => {
  let out = ''
  for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, name.name)
    if (name.isDirectory()) out += allOf(p)
    else if (/\.(ts|html|scss)$/.test(name.name) && !/\.spec\.ts$/.test(name.name))
      out += `\n${fs.readFileSync(p, 'utf8')}`
  }
  return out
}
const box = allOf(path.join(app, '..'))
const swiper = ['html', 'ts', 'scss'].map((x) => read(app, 'swiper', `swiper.component.${x}`)).join('\n')
const carousel = read(root, 'carousel.js')
const display = read(root, 'display.js')

const has = (text, word) => new RegExp(`(^|[^\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`).test(text)

test("FA-037: the header classes and elements the display part fits under are still the box's", () => {
  for (const word of [
    'km-bar',
    'km-tab',
    'km-on',
    'km-hbtn',
    'km-htitle',
    'ion-page-hidden',
    'ion-router-outlet',
    'ion-segment',
    'ion-toolbar',
  ]) {
    assert.ok(display.includes(word), `display.js uses ${word}`)
    assert.ok(has(box, word), `the box still has ${word}`)
  }
  // the page of the extension: the box gives its root data-ext-overlay="<id>" (extension-host.service.ts)
  assert.ok(display.includes('data-ext-overlay'))
  assert.match(read(app, 'extension-host.service.ts'), /dataset\['extOverlay'\] = id/)
  // (the top bar folded away: the carousel is drawn as the box's then)
  for (const word of ['mupi-header-hidden', 'km-theme-']) {
    assert.ok(carousel.includes(word), `carousel.js uses ${word}`)
    assert.ok(has(box, word), `the box still has ${word}`)
  }
})

test("FA-036: the classes of the carousel are still the ones of the box's carousel", () => {
  // every class the copy gives its elements
  const used = new Set()
  for (const m of carousel.matchAll(/\bel\('[\w-]+', '([^']+)'/g)) for (const c of m[1].split(/\s+/)) used.add(c)
  for (const m of carousel.matchAll(/classList\.(?:add|toggle)\('([\w-]+)'/g)) used.add(m[1])
  // (its own: the frame and the host it is drawn in, the extension's arrow)
  for (const own of ['abs-carousel', 'abs-carousel-frame', 'abs-dl', 'abs-here']) used.delete(own)
  assert.ok(used.size > 20, `found the classes (${used.size})`)
  for (const c of used) {
    const where = c.startsWith('ion-') || c === 'truncate-text' || c === 'medialist-content' ? box : swiper
    assert.ok(has(where, c), `the box's carousel still has the class ${c}`)
  }
  // the elements and the Swiper settings
  for (const word of [
    'mupi-swiper',
    'swiper-container',
    'swiper-slide',
    'ion-card-title',
    'km-stage',
    'mupi-no-cover',
  ]) {
    assert.ok(has(box, word), `the box still has ${word}`)
  }
  for (const attr of [
    'space-between="-272"',
    'touch-ratio="0.67"',
    'slides-per-view="auto"',
    'centered-slides="true"',
  ]) {
    assert.ok(swiper.includes(attr), `the box's Cover Flow still has ${attr}`)
  }
  for (const k of ['coverflowLoop', 'coverflowShowNames', 'hideScrollbar', 'scrollbarStyle', 'themeStageAutoRead']) {
    assert.ok(carousel.includes(k) && has(box, k), `the setting ${k} is still read by the box`)
  }
  // the scope of the styles: Angular gives the carousel's elements its attributes (an encapsulated component)
  assert.doesNotMatch(read(app, 'swiper', 'swiper.component.ts'), /ViewEncapsulation\.(None|ShadowDom)/)
})

test("FA-036: the numbers of the carousel are the box's", () => {
  const ts = read(app, 'swiper', 'swiper.component.ts')
  const perView = read(app, 'per-view.ts')
  const constants = [...carousel.matchAll(/^const ([A-Z_]+) = (.+)$/gm)].filter(([, n]) => n !== 'TICK')
  assert.ok(constants.length >= 20, `found the numbers (${constants.length})`)
  for (const [, name, value] of constants) {
    const inBox = name.startsWith('PITCH')
      ? perView.includes(`const ${name} = ${value}`)
      : ts.includes(`static readonly ${name} = ${value}`)
    assert.ok(inBox, `${name} = ${value} as in the box`)
  }
  // the functions copied
  for (const fn of ['coverflowFewStep', 'stageSides', 'ringShape', 'applyCoverflow', 'albumsPerView']) {
    assert.ok(has(box, fn), `the box still has ${fn}`)
  }
  // the placeholder of the children's themes
  assert.match(read(app, 'theme', 'km-themes.ts'), /coverPlaceholder: '\/theme-data\/blue\/cover-platzhalter\.svg'/)
})

test('carousel: covers per row, the stage, the ring', async () => {
  const { albumsPerView, stageSides, stageLayout, ringShape, coverflowFewStep } = await import('../carousel.js')
  assert.equal(albumsPerView(800), 3)
  assert.equal(albumsPerView(1280), 5)
  assert.equal(albumsPerView(0), 3)
  assert.equal(stageSides(800), 2)
  assert.ok(stageSides(1920) > 2)
  const stage = stageLayout(1, 3, 800)
  assert.deepEqual(
    stage.map((x) => x.index),
    [0, 1, 2],
  )
  const middle = stage.find((x) => x.index === 1)
  assert.equal(middle.transform, 'translateX(0px) scale(1)')
  assert.equal(middle.opacity, 1)
  assert.ok(middle.z > stage[0].z)
  assert.equal(stage[0].transform, 'translateX(-250px) scale(0.65)')
  assert.deepEqual(ringShape(3, 800), { max: 3, left: 1, right: 1 })
  assert.deepEqual(ringShape(20, 800), { max: 3, left: 3, right: 3 })
  const strip = coverflowFewStep(250, 1, 3, 300)
  assert.ok(strip > 0 && strip <= 250)
})

test('carousel: the view - Cover Flow, the stage, the settings; no scope without the box carousel', async () => {
  const { look } = await import('../carousel.js')
  const docOf = (classes) => ({
    body: { classList: Object.assign(new Set(classes), { contains: (c) => classes.includes(c) }) },
    querySelector: () => null,
  })
  const blue = look({ mupibox: { theme: 'blue' } }, docOf(['km', 'km-theme-blue', 'km-stage']))
  assert.equal(blue.scope, null)
  assert.equal(blue.stage, true)
  assert.equal(blue.coverflow, false)
  assert.equal(blue.placeholder, '/theme-data/blue/cover-platzhalter.svg')
  assert.deepEqual(blue.tts, { volume: '' })
  const cf = look(
    { mupibox: { theme: 'coverflow', coverflowLoop: true, coverflowShowNames: true, tts: { enabled: false } } },
    docOf(['cf']),
  )
  assert.equal(cf.coverflow, true)
  assert.equal(cf.loop, true)
  assert.equal(cf.names, true)
  assert.equal(cf.stage, false)
  assert.equal(cf.tts, null)
  assert.notEqual(blue.key, cf.key)
})
