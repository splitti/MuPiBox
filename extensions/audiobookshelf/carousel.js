// Audiobookshelf on the display: the row of covers of a library or a series, drawn the way the box draws its own lists (FA-036),
// in each of the views of the app's "Aussehen" and "Ansicht" (RB-030): Cover Flow as an endless ring or as a row, the "Bühne" of
// the children's themes, several covers side by side. An extension cannot use the box's carousel (RB-031): this is a copy of
// src/frontend-box/src/app/swiper/swiper.component.{html,ts} (MuPiBox 5.1.9, commit 32dba034) without Angular - the same
// elements, the same classes, the same numbers - and it borrows the style scope of the box's own carousel (the attributes Angular
// gives its elements), so the box's style sheets and the theme draw it. Found nothing of that: `look()` says so and the page
// keeps its own grid.
// The arrow of a book (FA-010): at the top right of the cover in the middle; with several covers side by side at each one. It has
// a tap area of its own (48 px) and a tap on it never starts the book.

// (Cover Flow, the stage and the ring: the numbers of swiper.component.ts)
const COMPACT_TOP = 60
const HEADER_HEIGHT = 70
const REFERENCE_HEIGHT = 480
const COMPACT_COVER = 350
const COMPACT_CENTER = 370
const COMPACT_SIDE = 270
const COVERFLOW_COVER = 300
const BAR_HEIGHT = 72
const BAR_COVER_TOP = 76
const STAGE_OFFSET = [0, 250, 420, 560]
const STAGE_STEP = 140
const STAGE_SCALE = [1, 0.65, 0.45, 0.35]
const STAGE_OPACITY = [1, 0.6, 0.3, 0]
const STAGE_PIXELS_PER_COVER = 180
const COVERFLOW_STRIP = (800 / 2 - 300 / 2) / 3
const COVERFLOW_GAP = 50
const COVERFLOW_ANGLE = 71.5
const COVERFLOW_ANGLE_PLAIN = 65
const COVERFLOW_DEPTH = 100
const COVERFLOW_PERSPECTIVE = 1000
const RING_PIXELS_PER_COVER = 120
// (per-view.ts)
const PITCH = 800 / 3
const PITCH_MIN = 244

/** How many covers a row of the given width shows (per-view.ts). */
export function albumsPerView(width) {
  if (!Number.isFinite(width) || width <= 0) return 3
  return Math.max(3, Math.min(Math.round(width / PITCH), Math.floor(width / PITCH_MIN)))
}

/** The strip a side cover of a short Cover Flow shows (swiper.component.ts, coverflowFewStep). */
export function coverflowFewStep(room, onSide, sides, coverWidth, angle = COVERFLOW_ANGLE) {
  const radians = (angle * Math.PI) / 180
  const p = COVERFLOW_PERSPECTIVE
  const lift = (coverWidth / 2) * Math.sin(radians)
  const reach = (coverWidth / 2) * Math.cos(radians)
  const outerScale = p / (p - (-COVERFLOW_DEPTH + lift))
  const innerScale = p / (p + COVERFLOW_DEPTH + lift)
  const centre = (coverWidth / 2 + COVERFLOW_GAP) / innerScale + reach
  const single = (centre + reach) * outerScale - coverWidth / 2
  const full = room / Math.max(sides, 1)
  const n = Math.max(onSide, 1)
  const eased = sides > 1 ? single + ((full - single) * Math.min(n - 1, sides - 1)) / (sides - 1) : single
  return Math.min(eased, room / n)
}

/** How many covers the stage shows on each side for a row of this width (stageSides). */
export function stageSides(width) {
  const half = (Number.isFinite(width) ? width : 0) / 2
  return Math.max(2, Math.floor((half - STAGE_OFFSET[2] - 30) / STAGE_STEP) + 2)
}

/** Where the covers of the stage are at `position` (a cover's number, fractional while dragged): [{ index, transform, opacity, z }]. */
export function stageLayout(position, count, width) {
  const last = count - 1
  const sides = stageSides(width)
  const reach = sides + 1
  const o = STAGE_OFFSET
  const between = (table, a) => {
    const i = Math.min(Math.floor(a), 2)
    return table[i] + (table[i + 1] - table[i]) * Math.min(a - i, 1)
  }
  const offsetOf = (a) => (a <= 3 ? between(o, a) : o[3] + (a - 3) * STAGE_STEP)
  const scaleOf = (a) => (a <= 3 ? between(STAGE_SCALE, a) : STAGE_SCALE[3])
  const opacityOf = (a) => {
    const clear = STAGE_OPACITY[2]
    if (a <= 2) return between(STAGE_OPACITY, a)
    return a <= sides ? clear : clear * Math.max(0, sides + 1 - a)
  }
  const items = []
  for (let i = Math.max(0, Math.floor(position) - reach); i <= Math.min(last, Math.ceil(position) + reach); i++) {
    const off = i - position
    const a = Math.min(Math.abs(off), reach)
    items.push({
      index: i,
      transform: `translateX(${Math.sign(off) * offsetOf(a)}px) scale(${scaleOf(a)})`,
      opacity: opacityOf(a),
      z: 10 - Math.round(a * 2),
    })
  }
  return items
}

/** How many covers the ring shows on each side (ringShape). */
export function ringShape(count, width) {
  const room = width / 2 - COVERFLOW_COVER / 2
  const max = Math.max(3, Math.floor(room / COVERFLOW_STRIP))
  const others = Math.max(count - 1, 0)
  return others <= 2 * max
    ? { max, left: Math.ceil(others / 2), right: Math.floor(others / 2) }
    : { max, left: max, right: max }
}

/**
 * The view the box shows its lists in now: `config` is the box's /config, `doc` the display's document. `scope` is the style
 * scope of the box's carousel ({ host, content }: the attributes of its elements), null when none is found - then nothing of
 * this can be drawn.
 */
export function look(config, doc = document) {
  const m = config?.mupibox ?? {}
  const body = doc.body.classList
  const coverflow = m.theme === 'coverflow'
  const km = body.contains('km')
  const box = doc.querySelector('mupi-swiper')
  let scope = null
  if (box) {
    const host = [...box.attributes].find((a) => a.name.startsWith('_nghost'))?.name
    const inner = box.querySelector('*')
    const content = inner ? [...inner.attributes].find((a) => a.name.startsWith('_ngcontent'))?.name : undefined
    if (host && content) scope = { host, content }
  }
  const theme = [...body].find((c) => c.startsWith('km-theme-'))?.slice('km-theme-'.length) ?? ''
  return {
    scope,
    coverflow,
    loop: m.coverflowLoop === true,
    names: m.coverflowShowNames === true,
    hideScrollbar: m.hideScrollbar === true,
    fullScrollbar: m.scrollbarStyle === 'full',
    km,
    stage: !coverflow && km && body.contains('km-stage'),
    autoRead: km && m.themeStageAutoRead === true,
    tts: m.tts == null || m.tts?.enabled === true ? { volume: m.tts?.volume ?? '' } : null,
    compact: !km && body.contains('mupi-header-hidden'),
    placeholder: theme ? `/theme-data/${theme}/cover-platzhalter.svg` : '',
    /** a short key of all of it: another view, the row is drawn anew */
    key: [
      coverflow,
      m.coverflowLoop === true,
      m.coverflowShowNames === true,
      m.hideScrollbar === true,
      m.scrollbarStyle,
      km,
      body.contains('km-stage'),
      body.contains('mupi-header-hidden'),
      theme,
    ].join('|'),
  }
}

const TICK = 'checkmark'

/**
 * The row of covers in `root` (filled; emptied by `destroy`). `items`: [{ id, name, cover (address or ''), folder, progress,
 * done, book }]; `start`: the number of the cover to begin at. `on`: { open(item, node), say(name), download(item), moved(index) }.
 * `arrow(item)`: the arrow of a book (an element; null: none). Returns { setItems(items), refresh(), position(), destroy() }.
 */
export function createCarousel(root, { view, items: first, start = 0, on, arrow, apiOrigin = '' }) {
  const doc = root.ownerDocument
  const scope = view.scope
  let items = first
  let index = Math.max(0, Math.min(start, items.length - 1))
  const cleanups = []
  const missing = new Set()

  /** An element in the box's style scope. */
  const el = (tag, className, attrs) => {
    const node = doc.createElement(tag)
    node.setAttribute(scope.content, '')
    if (className) node.className = className
    for (const [k, v] of Object.entries(attrs ?? {})) node.setAttribute(k, v)
    return node
  }
  const icon = (name) => el('ion-icon', '', { name })
  const placeholder = view.placeholder ? `${apiOrigin}${view.placeholder}` : ''

  // the host: the box's carousel element, its classes and its scaling (compact, cf-big - see swiper.component.ts)
  const host = doc.createElement('mupi-swiper')
  host.setAttribute(scope.host, '')
  host.className = 'abs-carousel'
  const coverflowLoop = view.coverflow && view.loop
  const coverflowBig = coverflowLoop && !view.km && !view.compact
  const compactRowTop = view.coverflow ? 20 : 35
  const compactScale = () => {
    const h = window.innerHeight
    if (view.coverflow && !view.loop) return COMPACT_COVER / COVERFLOW_COVER
    if (view.coverflow) {
      const k = (COMPACT_CENTER * (h / REFERENCE_HEIGHT)) / COVERFLOW_COVER
      return Number.isFinite(k) && k > 0 ? k : 1
    }
    const k = (h - COMPACT_TOP) / (h - HEADER_HEIGHT - compactRowTop)
    return Number.isFinite(k) ? Math.min(1.3, Math.max(1, k)) : 1
  }
  if (view.compact) host.classList.add('compact')
  if (coverflowBig) host.classList.add('cf-big')
  {
    const k = compactScale()
    host.style.setProperty('--swiper-k', k.toFixed(4))
    const shift = coverflowBig ? BAR_COVER_TOP - BAR_HEIGHT - compactRowTop * k : COMPACT_TOP - compactRowTop * k
    host.style.setProperty('--swiper-shift', `${shift.toFixed(1)}px`)
  }
  // (the lists of the box: the theme draws them below .medialist-content)
  const frame = doc.createElement('div')
  frame.className = 'medialist-content abs-carousel-frame'
  frame.append(host)
  root.append(frame)
  const width = () => host.clientWidth || root.clientWidth || window.innerWidth

  const sideScale = (t) => {
    if (!coverflowLoop || (!view.compact && !coverflowBig)) return 1
    const full = COMPACT_SIDE / COMPACT_CENTER
    return 1 - (1 - full) * Math.min(t, 1)
  }
  const angleMax = coverflowLoop ? COVERFLOW_ANGLE : COVERFLOW_ANGLE_PLAIN

  const say = (name) => on.say(name)
  const moved = (i) => {
    index = i
    on.moved(i)
  }

  /** The picture of a cover: the theme's placeholder (children's themes), or the card with the name, when there is none. */
  const picture = (item, { lazy = false, dataSrc = false } = {}) => {
    const src = item.cover
    if (view.km) {
      if (!src || missing.has(src)) {
        const img = el('img', 'km-placeholder', { draggable: 'false', alt: '' })
        if (placeholder) img.src = placeholder
        return img
      }
    } else if (!src || missing.has(src)) {
      const card = el('div', 'mupi-no-cover')
      const look = on.noCover(item.name)
      card.style.background = look.background
      card.style.color = look.color
      card.append(el('span', '', {}))
      card.firstChild.textContent = item.name
      return card
    }
    const img = el('img', '', { draggable: 'false', alt: '' })
    img.ondragstart = () => false
    if (lazy) img.loading = 'lazy'
    if (dataSrc) img.dataset.src = src
    img.src = src
    img.onerror = () => {
      missing.add(src)
      img.replaceWith(picture(item, { lazy, dataSrc }))
    }
    return img
  }
  /** The marks of a cover: its progress or its tick. */
  const marks = (card, item) => {
    if (item.done) {
      const done = el('span', 'ep-done', { 'aria-hidden': 'true' })
      done.append(icon(TICK))
      card.append(done)
    } else if (item.progress > 0) {
      const bar = el('span', 'ep-progress', { 'aria-hidden': 'true' })
      const fill = el('i')
      fill.style.width = `${item.progress}%`
      bar.append(fill)
      card.append(bar)
    }
  }
  const withArrow = (card, item) => {
    const a = item.folder ? null : arrow(item)
    if (a) card.append(a)
  }
  const isArrow = (event) => (event.target instanceof Element ? event.target.closest('.abs-dl') : null)

  /** A tap on an arrow: the download, never the book (FA-010). */
  const arrowTap = (event, item) => {
    const a = isArrow(event)
    if (!a) return false
    event.preventDefault()
    event.stopPropagation()
    if (item && !item.folder) on.download(item, a)
    return true
  }

  // ---- several covers side by side (and Cover Flow as a row): Swiper, as the box ----
  function buildSwiper() {
    const cf = view.coverflow
    const perView = albumsPerView(width())
    const sw = el('swiper-container', cf ? 'coverflow' : '')
    if (view.fullScrollbar) sw.classList.add('sb-full')
    if (!cf && view.km && items.length < perView) sw.classList.add('km-few')
    const attrs = cf
      ? {
          'watch-slides-progress': 'true',
          'centered-slides': 'true',
          'slides-per-view': 'auto',
          'space-between': '-272',
          'grab-cursor': 'true',
          'touch-ratio': '0.67',
        }
      : {
          'slides-per-view': String(perView),
          'free-mode': 'false',
          'css-mode': 'true',
          speed: '900',
          'touch-ratio': '0.5',
          'slides-per-group': '1',
          resistance: 'true',
          'resistance-ratio': '0.85',
        }
    Object.assign(attrs, {
      scrollbar: String(!view.hideScrollbar),
      'scrollbar-hide': 'false',
      'scrollbar-draggable': 'true',
      'scrollbar-drag-size': 'auto',
      'scrollbar-snap-on-release': 'true',
    })
    if (index > 0) attrs['initial-slide'] = String(index)
    for (const [k, v] of Object.entries(attrs)) sw.setAttribute(k, v)
    items.forEach((item, i) => {
      const slide = el('swiper-slide')
      slide.dataset.i = String(i)
      const grid = el('ion-grid')
      const row = el('ion-row', 'img-row')
      const col = el('ion-col', '', { size: '12' })
      const card = el('ion-card', 'ep-anchor')
      if (cf) {
        if (item.folder) {
          card.classList.add('cf-folder')
          card.append(el('span', 'cf-stack'), el('span', 'cf-stack'))
        }
        card.append(picture(item))
        if (item.folder) {
          const badge = el('span', 'cf-badge')
          badge.append(icon('folder'))
          card.append(badge)
        }
      } else if (view.km) {
        if (item.folder) {
          card.classList.add('km-folder')
          card.append(el('span', 'km-stack'), el('span', 'km-stack'))
        }
        card.append(picture(item, { lazy: true }))
        if (item.folder) {
          const badge = el('span', 'km-badge')
          badge.append(icon('folder'))
          card.append(badge)
        }
      } else card.append(picture(item, { lazy: true }))
      marks(card, item)
      withArrow(card, item)
      if (!cf)
        card.addEventListener('click', (event) => {
          if (arrowTap(event, item)) return
          on.open(item, slide)
        })
      col.append(card)
      row.append(col)
      grid.append(row)
      slide.append(grid)
      if (cf) {
        if (view.names) {
          const name = el('div', 'coverflow-name')
          name.textContent = item.name
          slide.append(name)
        }
      } else {
        const title = el('ion-row', 'title-row')
        const tcol = el('ion-col', '', { size: '12' })
        const tcard = el('ion-card')
        const head = el('ion-card-header')
        const text = el('ion-card-title', 'ion-text-nowrap truncate-text ion-text-center')
        text.textContent = item.name
        head.append(text)
        tcard.append(head)
        tcard.addEventListener('click', () => {
          say(item.name)
          tcard.classList.toggle('km-speaking', view.km)
          setTimeout(() => tcard.classList.remove('km-speaking'), 1800)
        })
        tcol.append(tcard)
        title.append(tcol)
        grid.append(title)
      }
      sw.append(slide)
    })
    host.append(sw)
    const swiper = () => sw.swiper
    const onChange = () => {
      const s = swiper()
      if (s && typeof s.activeIndex === 'number') moved(s.activeIndex)
      if (cf) applyCoverflow()
    }
    sw.addEventListener('swiperslidechange', onChange)
    let coverWidth = 0
    // Cover Flow: the centered cover faces front, all others tilted towards it (applyCoverflow)
    function applyCoverflow() {
      const s = swiper()
      if (!s?.slides) return
      const slides = Array.from(s.slides)
      const firstSlide = slides[0]
      if (!firstSlide) return
      if (!coverWidth) coverWidth = firstSlide.offsetWidth
      const cw = coverWidth || 300
      const unit = cw + (Number(s.params.spaceBetween) || 0)
      const room = s.width / 2 - cw / 2
      const visibleSides = Math.max(3, Math.floor(room / COVERFLOW_STRIP))
      const total = items.length
      const position = slides[0].progress ?? 0
      const coversOnSide = (side) =>
        total > visibleSides
          ? visibleSides
          : Math.min(visibleSides, Math.max(1, side > 0 ? total - 1 - position : position))
      for (const slide of slides) {
        const progress = slide.progress ?? 0
        const t = Math.abs(progress)
        if (t > visibleSides + 1) {
          if (slide.dataset.far !== '1') {
            slide.dataset.far = '1'
            slide.style.visibility = 'hidden'
            slide.style.transform = 'none'
          }
          continue
        }
        if (slide.dataset.far === '1') {
          slide.dataset.far = ''
          slide.style.visibility = ''
        }
        const side = -Math.sign(progress)
        const place = t < 0.5 ? 'c' : side < 0 ? 'l' : 'r'
        if (slide.dataset.place !== place) slide.dataset.place = place
        const angle = angleMax * Math.min(t, 1)
        const radians = (angle * Math.PI) / 180
        const z = -COVERFLOW_DEPTH * Math.min(t, 1)
        const outerZ = z + (cw / 2) * Math.sin(radians)
        const scale = COVERFLOW_PERSPECTIVE / (COVERFLOW_PERSPECTIVE - outerZ)
        if (total <= visibleSides) {
          const reach = (cw / 2) * Math.cos(radians)
          const strip = coverflowFewStep(room, coversOnSide(side), visibleSides, cw, angleMax)
          const centre = (cw / 2 + t * strip) / scale - reach
          const offset = -progress * unit
          slide.style.transformOrigin = `${cw / 2 - offset}px 50%`
          slide.style.transform = `perspective(${COVERFLOW_PERSPECTIVE}px) translateX(${side * centre}px) translateZ(${z}px) rotateY(${-side * angle}deg) scale(${sideScale(t)}) translateX(${-offset}px)`
          slide.style.zIndex = String(1000 - Math.round(t * 10))
          continue
        }
        if (slide.style.transformOrigin) slide.style.transformOrigin = ''
        const step = room / coversOnSide(side)
        const shift = side * ((cw / 2 + t * (step - unit)) / scale - (cw / 2) * Math.cos(radians))
        slide.style.transform = `perspective(${COVERFLOW_PERSPECTIVE}px) translateX(${shift}px) translateZ(${z}px) rotateY(${-side * angle}deg) scale(${sideScale(t)})`
        slide.style.zIndex = String(1000 - Math.round(t * 10))
      }
    }
    if (cf) {
      for (const name of ['swiperprogress', 'swipersettranslate', 'swiperinit'])
        sw.addEventListener(name, applyCoverflow)
      setTimeout(applyCoverflow, 0)
      setTimeout(applyCoverflow, 400)
      // a side cover comes to the middle, the one in the middle opens - found by its place (slideClicked)
      sw.addEventListener('click', (event) => {
        const s = swiper()
        if (!s) return
        const current = s.activeIndex
        const slides = Array.from(s.slides)
          .map((slide, i) => ({ slide, i }))
          .sort((a, b) => Math.abs(a.i - current) - Math.abs(b.i - current))
        for (const { slide, i } of slides) {
          const r = slide.getBoundingClientRect()
          if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
            continue
          if (i !== current) {
            if (!isArrow(event)) s.slideTo(i, 300)
            return
          }
          if (arrowTap(event, items[i])) return
          on.open(items[i], slide)
          return
        }
      })
    }
    return {
      destroy: () => sw.remove(),
      relayout: () => {
        swiper()?.update?.()
        coverWidth = 0
        if (cf) applyCoverflow()
      },
    }
  }

  // ---- Cover Flow without an end: the ring (the covers around the middle, put by hand) ----
  function buildRing() {
    const row = el('div', 'cf-ring')
    host.append(row)
    const n = items.length
    let pos = index
    let base = Math.round(pos)
    let animation
    let drag
    let ignoreClick = false
    const wrap = (i) => ((i % n) + n) % n
    const shape = () => ringShape(n, row.clientWidth || width())
    const ringIndex = () => wrap(Math.round(pos))
    const draw = () => {
      const { left, right } = shape()
      row.replaceChildren()
      for (let i = base - left - 2; i <= base + right + 2; i++) {
        const item = items[wrap(i)]
        const slide = el('div', 'cf-slide')
        slide.dataset.i = String(i)
        const grid = el('ion-grid')
        const r = el('ion-row', 'img-row')
        const col = el('ion-col', '', { size: '12' })
        const card = el('ion-card', 'ep-anchor')
        if (item.folder) {
          card.classList.add('cf-folder')
          card.append(el('span', 'cf-stack'), el('span', 'cf-stack'))
        }
        card.append(picture(item))
        if (item.folder) {
          const badge = el('span', 'cf-badge')
          badge.append(icon('folder'))
          card.append(badge)
        }
        marks(card, item)
        withArrow(card, item)
        col.append(card)
        r.append(col)
        grid.append(r)
        slide.append(grid)
        if (view.names) {
          const name = el('div', 'coverflow-name')
          name.textContent = item.name
          slide.append(name)
        }
        row.append(slide)
      }
      layout()
    }
    const layout = () => {
      const cw = COVERFLOW_COVER
      const room = (row.clientWidth || width()) / 2 - cw / 2
      const { max, left, right } = shape()
      for (const slide of row.querySelectorAll('.cf-slide')) {
        const offset = Number(slide.dataset.i) - pos
        if (offset <= -left - 1 || offset >= right + 1) {
          if (slide.style.visibility !== 'hidden') slide.style.visibility = 'hidden'
          continue
        }
        if (slide.style.visibility) slide.style.visibility = ''
        const side = offset < 0 ? -1 : 1
        const t = Math.abs(offset)
        const angle = angleMax * Math.min(t, 1)
        const radians = (angle * Math.PI) / 180
        const z = -COVERFLOW_DEPTH * Math.min(t, 1)
        const scale = COVERFLOW_PERSPECTIVE / (COVERFLOW_PERSPECTIVE - (z + (cw / 2) * Math.sin(radians)))
        const reach = (cw / 2) * Math.cos(radians)
        const strip = coverflowFewStep(room, side < 0 ? left : right, max, cw, angleMax)
        const centre = (cw / 2 + t * strip) / scale - reach
        slide.style.transform = `perspective(${COVERFLOW_PERSPECTIVE}px) translateX(${side * centre}px) translateZ(${z}px) rotateY(${-side * angle}deg) scale(${sideScale(t)})`
        slide.style.opacity = String(offset < -left ? offset + left + 1 : offset > right ? right + 1 - offset : 1)
        slide.style.zIndex = String(1000 - Math.round(t * 10))
        const place = t < 0.5 ? 'c' : side < 0 ? 'l' : 'r'
        if (slide.dataset.place !== place) slide.dataset.place = place
      }
    }
    const setPos = (p) => {
      pos = p
      const b = Math.round(p)
      if (b !== base) {
        base = b
        draw()
      } else layout()
    }
    const settle = () => moved(ringIndex())
    const move = (to, ms) => {
      if (animation !== undefined) cancelAnimationFrame(animation)
      animation = undefined
      if (ms <= 0 || to === pos) {
        setPos(to)
        settle()
        return
      }
      const from = pos
      const t0 = performance.now()
      const step = (now) => {
        const k = Math.min(1, (now - t0) / ms)
        setPos(from + (to - from) * (1 - (1 - k) ** 3))
        if (k < 1) animation = requestAnimationFrame(step)
        else {
          animation = undefined
          settle()
        }
      }
      animation = requestAnimationFrame(step)
    }
    row.addEventListener('pointerdown', (event) => {
      if (!event.isPrimary) return
      if (animation !== undefined) cancelAnimationFrame(animation)
      animation = undefined
      drag = { x: event.clientX, pos, moved: false, samples: [{ x: event.clientX, t: performance.now() }] }
    })
    row.addEventListener('pointermove', (event) => {
      if (!drag || !event.isPrimary) return
      const dx = event.clientX - drag.x
      if (!drag.moved && Math.abs(dx) > 8) {
        drag.moved = true
        row.setPointerCapture?.(event.pointerId)
      }
      if (!drag.moved) return
      drag.samples.push({ x: event.clientX, t: performance.now() })
      if (drag.samples.length > 6) drag.samples.shift()
      setPos(drag.pos - dx / RING_PIXELS_PER_COVER)
    })
    const up = () => {
      const d = drag
      drag = undefined
      if (!d) return
      if (!d.moved) {
        if (pos !== Math.round(pos)) move(Math.round(pos), 200)
        return
      }
      ignoreClick = true
      setTimeout(() => {
        ignoreClick = false
      }, 0)
      const a = d.samples[0]
      const b = d.samples[d.samples.length - 1]
      const seconds = Math.max((b.t - a.t) / 1000, 0.016)
      const speed = -(b.x - a.x) / seconds / RING_PIXELS_PER_COVER
      const target = Math.round(pos + Math.max(-4, Math.min(4, speed * 0.2)))
      move(target, Math.min(700, 250 + 110 * Math.abs(target - pos)))
    }
    row.addEventListener('pointerup', up)
    row.addEventListener('pointercancel', up)
    row.addEventListener('click', (event) => {
      if (ignoreClick) return
      const hits = [...row.querySelectorAll('.cf-slide')]
        .filter((s) => s.style.visibility !== 'hidden' && Number(s.style.opacity) > 0.3)
        .map((s) => ({ s, i: Number(s.dataset.i) }))
        .sort((a, b) => Math.abs(a.i - pos) - Math.abs(b.i - pos))
      for (const { s, i } of hits) {
        const r = s.getBoundingClientRect()
        if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom)
          continue
        if (Math.abs(i - pos) > 0.3) {
          if (!isArrow(event)) move(i, 300)
          return
        }
        const item = items[wrap(i)]
        if (arrowTap(event, item)) return
        on.open(item, s)
        return
      }
    })
    draw()
    // (the row has its width only once it is in the page)
    const t = setTimeout(draw, 0)
    cleanups.push(() => {
      clearTimeout(t)
      if (animation !== undefined) cancelAnimationFrame(animation)
    })
    return { destroy: () => row.remove(), relayout: draw }
  }

  // ---- the stage of the children's themes ("Bühne") ----
  function buildStage() {
    const wrap = el('div', 'km-stage-wrap')
    const stage = el('div', 'km-stage')
    wrap.append(stage)
    host.append(wrap)
    let dragDx = 0
    let pointerX
    let dragged = false
    let nameButton = null
    let bar = null
    const clamp = (i) => Math.max(0, Math.min(i, items.length - 1))
    const go = (i) => {
      const before = clamp(index)
      const c = clamp(i)
      moved(c)
      if (c !== before && view.autoRead) say(items[c].name)
      draw()
    }
    const draw = () => {
      const last = items.length - 1
      const position = Math.max(-0.4, Math.min(clamp(index) - dragDx / STAGE_PIXELS_PER_COVER, last + 0.4))
      wrap.classList.toggle('km-stage-dragging', dragDx !== 0)
      stage.replaceChildren()
      for (const it of stageLayout(position, items.length, wrap.clientWidth || width())) {
        const item = items[it.index]
        const b = el('button', 'km-stage-item')
        b.type = 'button'
        if (item.folder) b.classList.add('km-folder')
        b.style.transform = it.transform
        b.style.opacity = String(it.opacity)
        b.style.zIndex = String(it.z)
        if (item.folder) b.append(el('span', 'km-stack'), el('span', 'km-stack'))
        const card = el('div', 'km-stage-card ep-anchor')
        card.append(picture(item))
        marks(card, item)
        // (only the cover in the middle has its arrow)
        if (it.index === clamp(index)) withArrow(card, item)
        b.append(card)
        if (item.folder) {
          const badge = el('span', 'km-badge')
          badge.append(icon('folder'))
          b.append(badge)
        }
        b.addEventListener('click', (event) => {
          if (dragged) return
          if (it.index === clamp(index)) {
            if (arrowTap(event, item)) return
            on.open(item, b)
          } else go(it.index)
        })
        stage.append(b)
      }
      const cur = items[clamp(index)]
      nameButton?.remove()
      nameButton = null
      if (cur) {
        nameButton = el('button', 'km-stage-name')
        nameButton.type = 'button'
        const span = el('span')
        span.textContent = cur.name
        nameButton.append(span)
        nameButton.addEventListener('click', () => {
          say(cur.name)
          nameButton.classList.add('km-speaking')
          setTimeout(() => nameButton?.classList.remove('km-speaking'), 1800)
        })
        wrap.append(nameButton)
      }
      bar?.remove()
      bar = null
      if (!view.hideScrollbar && items.length >= 2) {
        const total = items.length
        const w = Math.max(view.fullScrollbar ? 0.08 : 0.12, 1 / total)
        const x = (clamp(index) / (total - 1)) * (1 - w)
        bar = el('div', 'km-stage-bar')
        if (view.fullScrollbar) bar.classList.add('sb-full')
        const thumb = el('i')
        thumb.style.width = `${w * 100}%`
        thumb.style.marginLeft = `${x * 100}%`
        bar.append(thumb)
        let from
        const at = (event) => {
          const r = bar.getBoundingClientRect()
          const f = ((event.clientX - r.left) / Math.max(1, r.width) - w / 2) / Math.max(0.01, 1 - w)
          index = clamp(Math.round(Math.max(0, Math.min(1, f)) * (total - 1)))
          draw()
        }
        bar.addEventListener('pointerdown', (event) => {
          from = index
          bar.setPointerCapture?.(event.pointerId)
          at(event)
        })
        bar.addEventListener('pointermove', (event) => {
          if (from !== undefined) at(event)
        })
        const end = () => {
          if (from === undefined) return
          const to = index
          index = from
          from = undefined
          go(to)
        }
        bar.addEventListener('pointerup', end)
        bar.addEventListener('pointercancel', end)
        wrap.append(bar)
      }
    }
    stage.addEventListener('pointerdown', (event) => {
      pointerX = event.clientX
      dragged = false
    })
    stage.addEventListener('pointermove', (event) => {
      if (pointerX === undefined) return
      const dx = event.clientX - pointerX
      if (Math.abs(dx) > 8) dragged = true
      if (dragged) {
        dragDx = dx
        draw()
      }
    })
    const up = () => {
      if (pointerX === undefined) return
      pointerX = undefined
      const dx = dragDx
      dragDx = 0
      if (dragged) {
        go(index - Math.round(dx / STAGE_PIXELS_PER_COVER))
        setTimeout(() => {
          dragged = false
        }, 0)
      } else draw()
    }
    stage.addEventListener('pointerup', up)
    stage.addEventListener('pointerleave', up)
    stage.addEventListener('pointercancel', up)
    draw()
    const t = setTimeout(draw, 0)
    cleanups.push(() => clearTimeout(t))
    return { destroy: () => wrap.remove(), relayout: draw }
  }

  const build = () => {
    if (!items.length) return { destroy() {}, relayout() {} }
    if (view.coverflow && view.loop && items.length >= 3) return buildRing()
    if (view.stage) return buildStage()
    return buildSwiper()
  }
  let shown = build()
  const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => shown.relayout())
  resize?.observe(host)

  return {
    /** A new list (the library loaded anew): it stays on the cover it stood on, found by its id. */
    setItems(next) {
      const id = items[index]?.id
      items = next
      const found = next.findIndex((x) => x.id === id)
      index = found >= 0 ? found : Math.max(0, Math.min(index, next.length - 1))
      shown.destroy()
      shown = build()
    },
    position: () => index,
    destroy() {
      resize?.disconnect()
      for (const fn of cleanups.splice(0)) fn()
      shown.destroy()
      frame.remove()
    },
  }
}
