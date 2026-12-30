// Audiobookshelf on the display: a tab per audiobook library of the server (FA-007, FA-025), with the first letter of its
// name in the picture. A tap opens the library full screen: the covers in the box's own carousel (FA-036, carousel.js; a plain
// grid of tiles where that cannot be drawn), the series
// as folders (FA-014), what was begun with its progress and what was finished with a tick (FA-006). The tabs are there only
// while the API part shows libraries - away from home, offline, the server gone or the sign-in no longer accepted they go,
// and they come back by themselves (FA-022).
// A tap on a book plays it in the player page of the box: the copy on the box if it has one (FA-017), else from the server
// (FA-009, player.js). What goes wrong is said in a short note at the bottom (W-01, W-06).
// The arrow at a cover downloads the book to the box (FA-010); while it loads, a ring shows how far (FA-029). A book on the box
// has no arrow (FA-026). Nothing is deleted at the display (FA-012).
// The header of the box stays (FA-037): the page begins below it, the tab of the library is marked, the other tabs, the
// player's status, WiFi and battery work as ever (a tap on them closes the page). In a series the header looks like the one
// of the box's sub-lists: back, the name, the player's status, WiFi and battery. None of this is an interface of the box
// (RB-031): when its elements are not found, the page lies over everything with an arrow of its own, as before.

import { createCarousel, look } from './carousel.js'

const ASK_EVERY_MS = 15000
// while the API part checks the server often (it went away, the WiFi is there): the tabs are asked for this often
const ASK_SOON_MS = 5000
// back from the player page to the list: the page of the library opens again at the book (FA-036) if it was left this lately
const BACK_MS = 6 * 60 * 60 * 1000
const NOTICE_EVERY_MS = 3000
const NOTE_MS = 6000
const DOWNLOADS_EVERY_MS = 2000
const STYLE_ID = 'mpx-audiobookshelf-style'

/** The notes of the display (its language; English when it is not German). */
const TEXTS = {
  de: {
    lost: 'Verbindung verloren',
    broken: 'Datei kann nicht abgespielt werden',
    unreachable: 'Server nicht erreichbar',
    // downloads (lib/download.js)
    queued: 'Wird als Nächstes geladen',
    busy: 'Wird schon geladen',
    space: 'Nicht genug Speicherplatz',
    full: 'Speicher voll, Download abgebrochen',
    server: 'Server antwortet nicht',
    exists: 'Hörbuch ist schon auf der Box',
    forbidden: 'Keine Berechtigung zum Herunterladen',
    relogin: 'Bitte in der Admin-Oberfläche neu anmelden',
    gone: 'Hörbuch nicht mehr verfügbar',
    corrupt: 'Download fehlerhaft',
    write: 'Speichern nicht möglich',
    format: 'Format wird nicht unterstützt',
    // (the connection broke off while a download ran: not "lost" of the stream)
    dlLost: 'Verbindung verloren, bitte später erneut laden',
  },
  en: {
    lost: 'Connection lost',
    broken: 'The file cannot be played',
    unreachable: 'Server not reachable',
    queued: 'Loads next',
    busy: 'Already loading',
    space: 'Not enough storage space',
    full: 'Storage full, download cancelled',
    server: 'The server does not answer',
    exists: 'The audiobook is on the box already',
    forbidden: 'No permission to download',
    relogin: 'Please sign in again in the admin app',
    gone: 'The audiobook is no longer available',
    corrupt: 'Download faulty',
    write: 'Cannot save',
    format: 'Format not supported',
    dlLost: 'Connection lost, please load again later',
  },
}
export const textsFor = (lang) =>
  TEXTS[
    String(lang ?? '')
      .slice(0, 2)
      .toLowerCase()
  ] ?? TEXTS.en

// (the colours of the box's card for a missing cover, src/frontend-box/src/app/no-cover.ts: the same name gets the same colour)
const COLORS = [
  '#FAF78E',
  '#FBA7B6',
  '#B4D8C4',
  '#E1C5DD',
  '#6CB8F4',
  '#CAE7E3',
  '#B2B2B2',
  '#EEB8C5',
  '#DCDBD9',
  '#FEC7BC',
  '#FFB3BA',
  '#FFDFBA',
  '#FFFFBA',
  '#BAFFC9',
  '#BAE1FF',
  '#E8F4EA',
  '#E0F0E3',
  '#D2E7D6',
  '#C8E1CC',
  '#B8D8BE',
  '#DDF2F4',
  '#84A6D6',
  '#4382BB',
  '#E4CEE0',
  '#A15D98',
  '#E0D6FF',
  '#E3DAFF',
  '#E6DEFF',
  '#E9E2FF',
  '#ECE6FF',
  '#FDE0E0',
  '#F4C1C1',
  '#FDAAAA',
  '#F97C7C',
  '#EE6969',
  '#C6C9D0',
  '#C54B6C',
  '#E5B3BB',
  '#C47482',
  '#D5E4C3',
  '#AF7C74',
  '#B78876',
  '#C99E87',
  '#D2A993',
  '#D9B7A5',
  '#B7C4CF',
  '#EEE3CB',
  '#D7C0AE',
  '#967E76',
  '#C2D9E1',
  '#D29F8C',
  '#D9D3D2',
  '#81B1CC',
  '#FFD9CF',
  '#FFC5C5',
  '#FFEBD8',
  '#C7DCA7',
  '#89B9AD',
  '#DADDB1',
  '#B3A492',
  '#BFB29E',
  '#D6C7AE',
  '#218B82',
  '#9AD9DB',
  '#E5DBD9',
  '#98D4BB',
  '#EB96AA',
  '#F5F0BB',
  '#DBDFAA',
  '#B3C890',
  '#73A9AD',
  '#F9F5F6',
  '#F8E8EE',
  '#FDCEDF',
  '#F2BED1',
  '#C6AC85',
  '#E2E5CB',
  '#D9C2BD',
  '#A2C4C6',
  '#82B2B8',
  '#C4DFDF',
  '#D2E9E9',
  '#E3F4F4',
  '#F8F6F4',
  '#BBD6B8',
  '#AEC2B6',
  '#94AF9F',
  '#DBE4C6',
  '#AAE3E2',
  '#D9ACF5',
  '#FFCEFE',
  '#FDEBED',
  '#8EA4C8',
  '#C3B8AA',
  '#DEDCE4',
  '#DB93A5',
  '#C7CDC5',
  '#898AA6',
  '#C9BBCF',
  '#B7D3DF',
  '#D6EFED',
  '#FFE6E6',
  '#F2D1D1',
  '#DAEAF1',
  '#C6DCE4',
  '#D9D7F1',
  '#FFFDDE',
  '#E7FBBE',
  '#FFCBCB',
  '#F5BFD2',
  '#E5DB9C',
  '#D0BCAC',
  '#BEB4C5',
  '#E6A57E',
  '#CAF7E3',
  '#F8EDED',
  '#F6DFEB',
  '#E4BAD4',
  '#FDFFBC',
  '#FFEEBB',
  '#FFDCB8',
  '#FFC1B6',
  '#FFABE1',
  '#A685E2',
  '#6155A6',
  '#FFD5CD',
  '#EFBBCF',
  '#C3AED6',
  '#8675A9',
]

function hash(text) {
  let h = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  return h >>> 0
}

function hexToHsl(hex) {
  const r = Number.parseInt(hex.slice(1, 3), 16) / 255
  const g = Number.parseInt(hex.slice(3, 5), 16) / 255
  const b = Number.parseInt(hex.slice(5, 7), 16) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  const d = max - min
  if (d === 0) return [0, 0, l * 100]
  const s = d / (1 - Math.abs(2 * l - 1))
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4
  return [Math.round((h * 60 + 360) % 360), Math.round(s * 100), l * 100]
}

function luminance(h, s, l) {
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100)
  const channel = (n) => {
    const k = (n + h / 30) % 12
    const v = l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1))
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(8) + 0.0722 * channel(4)
}

/** The look of the box's card for a missing cover (a gradient from the name's colour, dark or white writing). */
export function noCoverStyle(name) {
  const [h, s] = hexToHsl(COLORS[hash(name) % COLORS.length])
  return {
    background: `linear-gradient(145deg, hsl(${h} ${s}% 30%), hsl(${h} ${s}% 70%))`,
    color: luminance(h, s, 50) > 0.2 ? '#1c1c1c' : '#ffffff',
  }
}

const escXml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** The picture of a library's tab: headphones with the library's first letter between them (an SVG as a data address). */
export function tabIcon(letter) {
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">' +
    '<path d="M80 320v-64a176 176 0 0 1 352 0v64" fill="none" stroke="currentColor" stroke-width="36" stroke-linecap="round"/>' +
    '<rect x="56" y="300" width="80" height="150" rx="34" fill="currentColor" stroke="none"/>' +
    '<rect x="376" y="300" width="80" height="150" rx="34" fill="currentColor" stroke="none"/>' +
    `<text x="256" y="448" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-weight="700" font-size="250" fill="currentColor" stroke="none">${escXml(letter)}</text>` +
    '</svg>'
  return `data:image/svg+xml;utf8,${svg}`
}

const CSS = `
.abs-page{position:absolute;inset:0;display:flex;flex-direction:column}
.abs-head{flex:none;height:60px;display:flex;align-items:center;gap:10px;padding:0 16px 0 68px;box-sizing:border-box;min-width:0}
.abs-title{font-size:1.35rem;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
.abs-up{flex:none;display:flex;align-items:center;gap:2px;height:40px;max-width:45%;padding:0 14px 0 6px;border:0;border-radius:20px;background:rgba(127,127,127,.22);color:inherit;font:inherit;font-size:1rem;cursor:pointer}
.abs-up span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.abs-up svg{flex:none;width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
.abs-scroll{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y}
.abs-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:30px 22px;padding:26px 22px 34px}
.abs-tile{min-width:0;-webkit-tap-highlight-color:transparent;user-select:none}
.abs-folder{cursor:pointer}
.abs-card{position:relative;aspect-ratio:1/1;border-radius:12px;background:#262626;box-shadow:0 4px 12px rgba(0,0,0,.35);isolation:isolate}
.abs-card img{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:contain;border-radius:12px}
.abs-card .mupi-no-cover{border-radius:12px;font-size:1.25em}
.abs-stack{position:absolute;left:10px;right:10px;top:-9px;height:30px;border-radius:14px 14px 0 0;background:#3a3a3c;z-index:-1}
.abs-stack+.abs-stack{left:20px;right:20px;top:-18px;background:#2c2c2e;z-index:-2}
.abs-badge{position:absolute;right:-8px;bottom:-8px;width:44px;height:44px;box-sizing:border-box;border:3px solid #000;border-radius:50%;display:grid;place-items:center;background:#fff;color:#1c1c1e;z-index:3}
.abs-badge svg{width:22px;height:22px;fill:currentColor}
.abs-progress{position:absolute;left:10px;right:10px;bottom:10px;height:8px;border-radius:4px;background:rgba(0,0,0,.5);overflow:hidden;z-index:3}
.abs-progress i{display:block;height:100%;border-radius:4px;background:var(--ion-color-primary,#56b6ea)}
.abs-done{position:absolute;right:8px;bottom:8px;width:32px;height:32px;box-sizing:border-box;border-radius:50%;background:#2f9e5b;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.45);color:#fff;display:grid;place-items:center;z-index:3}
.abs-done svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:3;stroke-linecap:round;stroke-linejoin:round}
.abs-book{cursor:pointer}
.abs-book.abs-busy{opacity:.55}
.abs-note{position:fixed;left:50%;bottom:34px;transform:translateX(-50%);max-width:80vw;padding:14px 26px;border-radius:26px;background:rgba(20,20,20,.92);color:#fff;font-size:1.15rem;line-height:1.3;text-align:center;box-shadow:0 6px 20px rgba(0,0,0,.45);z-index:100000;pointer-events:none}
.abs-dl{position:absolute;right:-8px;top:-8px;width:48px;height:48px;box-sizing:border-box;padding:0;border:3px solid #000;border-radius:50%;display:grid;place-items:center;background:#fff;color:#1c1c1e;z-index:4;cursor:pointer;-webkit-tap-highlight-color:transparent}
.abs-dl svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round}
.abs-dl.abs-loading{background:conic-gradient(var(--ion-color-primary,#56b6ea) var(--p,0%),#fff 0);cursor:default}
.abs-dl.abs-loading span,.abs-dl.abs-queued span{display:grid;place-items:center;width:32px;height:32px;border-radius:50%;background:#fff;font-size:.72rem;font-weight:700}
.abs-dl.abs-queued{cursor:default}
.abs-dl.abs-here{display:none}
.abs-fitted .abs-head{display:none}
.abs-row{flex:1;min-height:0;position:relative;overflow:hidden}
.abs-row .abs-carousel-frame{position:absolute;inset:0;overflow:hidden}
.abs-row .abs-carousel{display:block;height:100%}
.abs-carousel .abs-dl{top:8px;right:8px;width:48px;height:48px}
.abs-carousel .km-stage-card .abs-dl{top:4px;right:4px}
.abs-carousel swiper-container.coverflow swiper-slide:not([data-place="c"]) .abs-dl,.abs-carousel .cf-slide:not([data-place="c"]) .abs-dl{display:none}
body.abs-open ion-segment-button.segment-button-checked:not(.abs-on){--color-checked:var(--color);--indicator-color:transparent}
body.abs-open ion-segment-button.segment-button-checked:not(.abs-on)::part(indicator){opacity:0}
ion-segment-button.abs-on::part(indicator){opacity:1}
ion-segment-button.abs-on{--color:var(--color-checked)}
.abs-x-hidden{display:none!important}
.abs-name{margin-top:8px;font-size:1rem;line-height:1.25;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
`

const FOLDER_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7a2 2 0 0 1 2-2h4.2l2 2H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>'
const TICK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
const DOWN_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14"/></svg>'
const BACK_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5.5L8.5 12l6.5 6.5"/></svg>'

/**
 * The header of the box around the full-screen page `content` (FA-037). `tabSrc`: the picture of the tab of the library (to find
 * it in the header); `onBack()`: the back arrow of a series. `series(name)` shows the header of a series (null: the tabs again),
 * `restore()` takes everything back. Without the elements of the box it does nothing: the page keeps its own arrow.
 */
export function createChrome(content, { tabSrc, onBack, onLeave, doc = document }) {
  const root = content.parentElement
  const bar = root?.firstElementChild !== content ? root?.firstElementChild : null
  const page = doc.querySelector('ion-router-outlet > .ion-page:not(.ion-page-hidden)')
  const header = page?.tagName === 'APP-HOME' ? page.querySelector('ion-header') : null
  const r2 = header?.querySelector('.km-bar') ?? null
  const toolbar = r2 ? null : (header?.querySelector('ion-toolbar') ?? null)
  const marked = [] // [node, class] put on
  const unmarked = [] // [node, class] taken off
  const added = []
  const hidden = []
  let fitted = false
  let gone = false

  const ours = (node) => (node.querySelector('ion-icon')?.src ?? '') === tabSrc
  const fit = () => {
    if (!root || !header || !header.isConnected) return false
    // (the display may be zoomed - html { zoom } of its scaling: the header's place on the screen in CSS pixels of the page)
    const zoom =
      (Number.parseFloat(getComputedStyle(doc.documentElement).zoom) || 1) *
      (Number.parseFloat(getComputedStyle(doc.body).zoom) || 1)
    const bottom = Math.round(header.getBoundingClientRect().bottom / zoom)
    const on = bottom > 0
    if (on === fitted && (!on || root.style.top === `${bottom}px`)) return true
    fitted = on
    root.style.top = on ? `${bottom}px` : ''
    // (the picture of the theme lies where it lies on the page, not shifted down)
    root.style.backgroundAttachment = on ? 'fixed' : ''
    if (bar) bar.style.display = on ? 'none' : ''
    content.classList.toggle('abs-fitted', on)
    return true
  }
  /** The tab of the library marked, the one of the box's list not (it stays the one below the page). */
  const mark = () => {
    if (!header) return
    if (r2) {
      for (const b of r2.querySelectorAll('.km-tab')) {
        if (ours(b) && !b.classList.contains('km-on')) {
          b.classList.add('km-on')
          marked.push([b, 'km-on'])
        } else if (!ours(b) && b.classList.contains('km-on')) {
          b.classList.remove('km-on')
          unmarked.push([b, 'km-on'])
        }
      }
    } else {
      for (const b of header.querySelectorAll('ion-segment-button'))
        if (ours(b)) {
          b.classList.add('abs-on')
          marked.push([b, 'abs-on'])
        }
      doc.body.classList.add('abs-open')
    }
  }
  const unmark = () => {
    for (const [node, cls] of marked.splice(0)) node.classList.remove(cls)
    for (const [node, cls] of unmarked.splice(0)) node.classList.add(cls)
    doc.body.classList.remove('abs-open')
  }
  /** A node like the box's: its attributes of the component's styles copied from `like`. */
  const own = (tag, className, like) => {
    const node = doc.createElement(tag)
    if (className) node.className = className
    for (const a of like?.attributes ?? []) if (a.name.startsWith('_ngcontent')) node.setAttribute(a.name, '')
    node.dataset.absX = ''
    added.push(node)
    return node
  }
  const hide = (node) => {
    if (!node || node.classList.contains('abs-x-hidden')) return
    node.classList.add('abs-x-hidden')
    hidden.push(node)
  }
  const plain = () => {
    for (const node of added.splice(0)) node.remove()
    for (const node of hidden.splice(0)) node.classList.remove('abs-x-hidden')
  }

  /** A tap in the header: on the tab of the library nothing; on the back of a series back; elsewhere the page goes first. */
  const onClick = (event) => {
    const target = event.target instanceof Element ? event.target : null
    if (!target) return
    if (target.closest('[data-abs-back]')) {
      event.stopPropagation()
      onBack()
      return
    }
    const tab = target.closest('.km-tab, ion-segment-button')
    if (tab && ours(tab)) return
    // (the marks back before the box sets its own: the tab tapped is the one marked then)
    restore()
    onLeave()
  }

  const restore = () => {
    if (gone) return
    gone = true
    clearInterval(timer)
    header?.removeEventListener('click', onClick, true)
    unmark()
    plain()
  }

  const ok = fit()
  if (ok) {
    mark()
    header.addEventListener('click', onClick, true)
  }
  // (the page of the box went - the player opened, the settings -, the header folded away or back)
  const timer = setInterval(() => {
    if (!header) return
    if (!header.isConnected || page.classList.contains('ion-page-hidden')) {
      restore()
      onLeave()
      return
    }
    fit()
  }, 400)

  return {
    fitted: () => fitted,
    restore,
    /** The header of a series (the name), or the tabs again (null). */
    series(name) {
      if (!ok || gone) return
      plain()
      if (name === null) return
      if (r2) {
        const resume = r2.querySelector(':scope > .km-hbtn')
        const tabs = r2.querySelector(':scope > .km-tabs-wrap')
        const back = own('button', 'km-hbtn', resume)
        back.type = 'button'
        back.dataset.absBack = ''
        back.setAttribute('aria-label', 'Zurück')
        back.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6" /></svg>'
        const title = own('div', 'km-htitle', tabs)
        const text = own('span', 'km-ht1', tabs)
        text.textContent = name
        title.append(text)
        hide(resume)
        hide(tabs)
        r2.insertBefore(back, r2.firstChild)
        back.after(title)
      } else if (toolbar) {
        const start = toolbar.querySelector(':scope > ion-buttons[slot="start"]')
        const segment = toolbar.querySelector(':scope > ion-segment')
        const buttons = own('ion-buttons', '', start)
        buttons.setAttribute('slot', 'start')
        const back = own('ion-button', '', start)
        back.dataset.absBack = ''
        back.setAttribute('aria-label', 'Zurück')
        const icon = own('ion-icon', '', start)
        icon.setAttribute('slot', 'icon-only')
        icon.setAttribute('name', 'arrow-back-outline')
        back.append(icon)
        buttons.append(back)
        const title = own('ion-title', '', start)
        title.textContent = name
        hide(start)
        hide(segment)
        toolbar.insertBefore(buttons, toolbar.firstChild)
        buttons.after(title)
      }
    },
  }
}

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

export function activate(api) {
  // the tabs shown now: library id -> { name, letter, v }
  const known = new Map()
  const coverUrl = (id, v) =>
    `${api.apiUrl}/ext/${api.id}/cover?id=${encodeURIComponent(id)}&v=${encodeURIComponent(v)}`

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style')
    style.id = STYLE_ID
    style.textContent = CSS
    document.head.append(style)
  }

  // (a book of the server is no folder of the box: "Fortsetzen" of the box does not keep it - its place is at the server)
  api.player.noResumeFolder('_audiobookshelf_')

  let language = ''
  // the box's settings (the view of its lists: theme, Cover Flow, scrollbar - FA-036)
  let config = null
  const loadLanguage = async () => {
    try {
      config = await (await fetch(`${api.apiUrl}/config`)).json()
      language = typeof config?.displayLanguage === 'string' ? config.displayLanguage : ''
    } catch {
      // (the last language stays)
    }
  }
  void loadLanguage()

  /** A short note at the bottom of the display (one at a time). */
  let noteTimer = null
  const showNote = (key) => {
    const text = textsFor(language)[key]
    if (!text) return
    document.querySelector('.abs-note')?.remove()
    const box = el('div', 'abs-note', text)
    box.setAttribute('role', 'status')
    document.body.append(box)
    clearTimeout(noteTimer)
    noteTimer = setTimeout(() => box.remove(), NOTE_MS)
  }

  // the notes of the API part (a stream that broke off while the player page is open): each once
  let noticeSeen = -1
  api.every(NOTICE_EVERY_MS, async () => {
    const answer = await api.fetchApi('/notice')
    if (!answer || typeof answer.n !== 'number') return
    if (noticeSeen >= 0 && answer.n > noticeSeen && answer.text) showNote(answer.text)
    noticeSeen = answer.n
  })

  /** A tap on a book: the API part says what plays (the copy on the box, or the stream) and the player page opens. */
  let starting = false
  const playBook = async (book, node) => {
    if (starting) return
    starting = true
    node.classList.add('abs-busy')
    try {
      const answer = await api.fetchApi(`/play?id=${encodeURIComponent(book.id)}`)
      if (!answer?.ok || !answer.media) return showNote(answer?.notice ?? 'unreachable')
      const media = answer.local
        ? answer.media
        : { ...answer.media, cover: book.cover ? coverUrl(book.id, book.cover) : undefined }
      // (the page of the library lies over everything: it goes, the player page of the box shows; back from it, it comes again)
      const back = where
      api.overlay.close()
      api.player.open(media)
      if (back) comeBack(back)
    } finally {
      starting = false
      node.classList.remove('abs-busy')
    }
  }

  // where the page of a library stands: { id, series, index } (set by the page while it is open)
  let where = null
  // the place of each list (library | series): the cover it stood on
  const places = new Map()

  /** Back from the player page to the start page: the library opens again at the book that was tapped (FA-036). */
  let backWatch = null
  const comeBack = (back) => {
    clearInterval(backWatch)
    const since = Date.now()
    let atPlayer = false
    backWatch = setInterval(() => {
      const at = location.pathname
      if (at === '/player') atPlayer = true
      else if (atPlayer || Date.now() - since > 10000) {
        clearInterval(backWatch)
        backWatch = null
        if (!atPlayer || at !== '/home' || Date.now() - since > BACK_MS) return
        // (once the start page shows again: the header the page fits under)
        setTimeout(() => {
          if (location.pathname === '/home' && known.has(back.id)) openLibrary(back.id, back)
        }, 450)
      }
    }, 300)
  }

  /** The arrow of a book: the download starts (or waits); what does not work is said in a note. */
  const download = async (book, after) => {
    const answer = await api.fetchApi(`/download?id=${encodeURIComponent(book.id)}`)
    if (!answer) showNote('unreachable')
    else if (answer.kind === 'queued') showNote('queued')
    else if (!answer.ok) showNote(answer.kind === 'lost' ? 'dlLost' : (answer.kind ?? 'unreachable'))
    after()
  }

  /** How the arrow of a book looks: a ring while it loads, dots while it waits, gone when the book is on the box. */
  const showState = (button, local, job) => {
    button.classList.toggle('abs-here', local && !job)
    button.classList.toggle('abs-loading', job?.state === 'loading')
    button.classList.toggle('abs-queued', job?.state === 'queued')
    if (job?.state === 'loading') {
      button.style.setProperty('--p', `${job.percent}%`)
      button.replaceChildren(el('span', '', `${job.percent}`))
    } else if (job?.state === 'queued') button.replaceChildren(el('span', '', '…'))
    else if (!button.querySelector('svg')) button.innerHTML = DOWN_SVG
  }

  /** A tile: the cover (or the box's card with the name), a folder's stack and sign, progress or tick, the name below. */
  const tile = (entry) => {
    const folder = entry.type === 'series'
    const name = folder ? entry.name : entry.title
    const node = el('div', `abs-tile ${folder ? 'abs-folder' : 'abs-book'}`)
    node.dataset.id = entry.id
    const card = el('div', 'abs-card')
    if (folder) card.append(el('span', 'abs-stack'), el('span', 'abs-stack'))
    const noCover = () => {
      const look = noCoverStyle(name)
      const box = el('div', 'mupi-no-cover')
      box.style.background = look.background
      box.style.color = look.color
      box.append(el('span', '', name))
      return box
    }
    const coverId = folder ? entry.coverOf : entry.id
    if (entry.cover) {
      const img = document.createElement('img')
      img.loading = 'lazy'
      img.decoding = 'async'
      img.draggable = false
      img.alt = ''
      img.src = coverUrl(coverId, entry.cover)
      img.onerror = () => img.replaceWith(noCover())
      card.append(img)
    } else card.append(noCover())
    if (folder) {
      const badge = el('span', 'abs-badge')
      badge.innerHTML = FOLDER_SVG
      card.append(badge)
    }
    if (!folder) {
      // (hidden until the API part says the book is not on the box: no arrow for a copy that lies here)
      const button = el('button', 'abs-dl abs-here')
      button.type = 'button'
      button.innerHTML = DOWN_SVG
      button.setAttribute('aria-label', `${name}: download`)
      card.append(button)
    }
    if (folder) {
      // (the folder's sign is above)
    } else if (entry.done) {
      const done = el('span', 'abs-done')
      done.innerHTML = TICK_SVG
      card.append(done)
    } else if (entry.progress > 0) {
      const bar = el('span', 'abs-progress')
      const fill = el('i')
      fill.style.width = `${entry.progress}%`
      bar.append(fill)
      card.append(bar)
    }
    node.append(card, el('div', 'abs-name', name))
    node.setAttribute('aria-label', name)
    return node
  }

  /** The full-screen page of a library. */
  let openId = null
  const openLibrary = (id, back = null) => {
    const tab = known.get(id)
    if (!tab) return
    // (its tab tapped again while it is open: it stays as it is)
    if (openId === id && document.querySelector(`[data-ext-overlay="${api.id}"]`)) return
    openId = id
    clearInterval(backWatch)
    backWatch = null
    api.overlay.open({
      title: tab.name,
      flush: true,
      mount(content) {
        const chrome = createChrome(content, {
          tabSrc: tabIcon(tab.letter),
          onBack: () => up(),
          onLeave: () => api.overlay.close(),
        })
        const page = el('div', 'abs-page')
        const head = el('div', 'abs-head')
        const scroll = el('div', 'abs-scroll')
        // (the row of covers as the box draws it: carousel.js)
        const row = el('div', 'abs-row')
        page.append(head, scroll, row)
        content.append(page)
        let data = null
        let series = back?.series ?? null // the id of the series shown, null = the library
        let backTo = back // (back from the player: the cover to stand on)
        let carousel = null
        let carouselKey = ''
        const arrows = new Map() // book id -> the arrows of the carousel
        let libraryScroll = 0
        let closed = false
        /** Back from a series to the library. */
        const up = () => {
          if (!series) return
          series = null
          render(false)
          scroll.scrollTop = libraryScroll
        }
        // another view of the lists (a theme, the top bar folded away): the carousel is drawn anew
        const relook = new MutationObserver(() => {
          if (data && carousel && look(config).key !== carouselKey.split('|').slice(0, 9).join('|')) render(true)
        })
        relook.observe(document.body, { attributes: true, attributeFilter: ['class'] })
        let dl = null // what /downloads said last: { local: [ids], jobs: { id: { state, percent } }, can }

        /** The arrows of the books shown, as the API part says. */
        const paint = () => {
          if (!dl) return
          const local = new Set(dl.local)
          // (FA-043: the account may not download - no arrow, as for a book on the box; a running download keeps its ring)
          const here = { has: (bookId) => !dl.can || local.has(bookId) }
          for (const node of scroll.querySelectorAll('.abs-book')) {
            const button = node.querySelector('.abs-dl')
            if (button) showState(button, here.has(node.dataset.id), dl.jobs[node.dataset.id])
          }
          for (const [bookId, list] of arrows) {
            for (const a of [...list]) {
              if (!a.isConnected) list.delete(a)
              else showState(a, here.has(bookId), dl.jobs[bookId])
            }
          }
        }
        /** The arrow of a book in the carousel (hidden until the API part says the book is not on the box). */
        const arrowFor = (item) => {
          const a = el('span', 'abs-dl abs-here')
          a.setAttribute('role', 'button')
          a.setAttribute('aria-label', `${item.name}: download`)
          a.innerHTML = DOWN_SVG
          if (!arrows.has(item.id)) arrows.set(item.id, new Set())
          arrows.get(item.id).add(a)
          if (dl) showState(a, !dl.can || new Set(dl.local).has(item.id), dl.jobs[item.id])
          return a
        }
        const askDownloads = async () => {
          const next = await api.fetchApi(`/downloads?lib=${encodeURIComponent(id)}`)
          if (closed || !next || !Array.isArray(next.local)) return
          dl = { local: next.local, jobs: next.jobs ?? {}, can: next.can !== false }
          paint()
        }
        /** A book's tile: a tap plays it, a tap on its arrow downloads it. */
        const bookTile = (book) => {
          const t = tile(book)
          t.onclick = (event) => {
            const button = event.target instanceof Element ? event.target.closest('.abs-dl') : null
            if (!button) return void playBook(book, t)
            event.stopPropagation()
            if (button.classList.contains('abs-loading') || button.classList.contains('abs-queued')) return
            void download(book, () => void askDownloads())
          }
          return t
        }

        /** The entries of the list shown as the carousel's covers. */
        const itemsOf = (entries) =>
          entries.map((e) =>
            e.type === 'series'
              ? { id: e.id, name: e.name, cover: e.cover ? coverUrl(e.coverOf, e.cover) : '', folder: true, entry: e }
              : {
                  id: e.id,
                  name: e.title,
                  cover: e.cover ? coverUrl(e.id, e.cover) : '',
                  progress: e.progress,
                  done: e.done,
                  entry: e,
                },
          )
        const placeKey = () => `${id}|${series ?? ''}`
        /** The carousel of the box's view (FA-036); false when it cannot be drawn (no header of the box, nothing to borrow). */
        const renderCarousel = (entries) => {
          const view = chrome.fitted() ? look(config) : null
          if (!view?.scope) {
            carousel?.destroy()
            carousel = null
            row.style.display = 'none'
            scroll.style.display = ''
            return false
          }
          row.style.display = ''
          scroll.style.display = 'none'
          const items = itemsOf(entries)
          const key = `${view.key}|${placeKey()}`
          if (carousel && key === carouselKey) {
            carousel.setItems(items)
            return true
          }
          carousel?.destroy()
          carouselKey = key
          const start =
            backTo && backTo.id === id && (backTo.series ?? null) === series
              ? backTo.index
              : (places.get(placeKey()) ?? 0)
          backTo = null
          carousel = createCarousel(row, {
            view,
            items,
            start,
            apiOrigin: new URL(api.apiUrl).origin,
            arrow: arrowFor,
            on: {
              open: (item, node) => {
                if (item.folder) {
                  places.set(placeKey(), carousel.position())
                  series = item.id
                  render(false)
                } else {
                  where = { id, series, index: carousel.position() }
                  void playBook(item.entry, node)
                }
              },
              download: (item) => void download(item.entry, () => void askDownloads()),
              say: (name) => {
                if (!view.tts) return
                void api.fetch(
                  `/current/say/${encodeURIComponent(name)}${view.tts.volume ? `/${view.tts.volume}` : ''}`,
                )
              },
              moved: (i) => places.set(placeKey(), i),
              noCover: noCoverStyle,
            },
          })
          return true
        }

        const render = (keepScroll) => {
          const top = scroll.scrollTop
          head.replaceChildren()
          const grid = el('div', 'abs-grid')
          const shownSeries = series && data.entries.find((e) => e.type === 'series' && e.id === series)
          if (series && !shownSeries) series = null
          if (shownSeries) {
            const back = el('button', 'abs-up')
            back.type = 'button'
            back.innerHTML = BACK_SVG
            back.append(el('span', '', data.name))
            back.onclick = () => up()
            head.append(back, el('div', 'abs-title', shownSeries.name))
            for (const book of shownSeries.books) grid.append(bookTile(book))
          } else {
            head.append(el('div', 'abs-title', data.name))
            for (const entry of data.entries) {
              if (entry.type !== 'series') {
                grid.append(bookTile(entry))
                continue
              }
              const t = tile(entry)
              t.onclick = () => {
                libraryScroll = scroll.scrollTop
                series = entry.id
                render(false)
                scroll.scrollTop = 0
              }
              grid.append(t)
            }
          }
          chrome.series(shownSeries ? shownSeries.name : null)
          if (renderCarousel(shownSeries ? shownSeries.books : data.entries)) {
            scroll.replaceChildren()
            paint()
            return
          }
          scroll.replaceChildren(grid)
          paint()
          if (keepScroll) scroll.scrollTop = top
        }

        const load = async () => {
          const next = await api.fetchApi(`/library?id=${encodeURIComponent(id)}`)
          if (closed) return
          // (the library is no longer shown - the server is gone, the sign-in no longer accepted: the page goes with its tab)
          if (!next) return api.overlay.close()
          if (data && next.v === data.v) return
          const first = !data
          data = next
          render(!first)
        }
        void load()
        void askDownloads()
        const timer = setInterval(() => {
          if (!known.has(id)) api.overlay.close()
          else if (known.get(id).v !== data?.v) void load()
        }, 5000)
        const dlTimer = setInterval(() => void askDownloads(), DOWNLOADS_EVERY_MS)
        return () => {
          closed = true
          relook.disconnect()
          carousel?.destroy()
          carousel = null
          chrome.restore()
          clearInterval(timer)
          clearInterval(dlTimer)
        }
      },
    })
  }

  // The tabs: asked from the API part; a tab is set only when it changed
  let askedAt = 0
  let soon = false
  api.every(ASK_SOON_MS, async () => {
    if (Date.now() - askedAt < (soon ? ASK_SOON_MS : ASK_EVERY_MS) - 500) return
    askedAt = Date.now()
    const answer = await api.fetchApi('/tabs')
    // (no answer for a moment - the server restarts: no change)
    if (!answer || !Array.isArray(answer.tabs)) return
    soon = answer.soon === true
    // (the order of the libraries is the one set at the server: another order sets the tabs anew, in the new one)
    // (the tabs there are must be the start of the new order, else a new one or a moved one would stand in the wrong place)
    const wanted = answer.tabs.map((t) => t.id)
    const have = [...known.keys()].filter((k) => wanted.includes(k))
    if (have.some((k, i) => wanted[i] !== k)) {
      for (const id of known.keys()) api.tabs.remove(id)
      known.clear()
    }
    const now = new Set()
    for (const t of answer.tabs) {
      now.add(t.id)
      const before = known.get(t.id)
      known.set(t.id, { name: t.name, letter: t.letter, v: t.v })
      if (before && before.letter === t.letter && before.name === t.name) continue
      api.tabs.set({ id: t.id, src: tabIcon(t.letter), visible: true, onSelect: () => openLibrary(t.id) })
    }
    for (const id of [...known.keys()]) {
      if (now.has(id)) continue
      known.delete(id)
      api.tabs.remove(id)
    }
  })
}
