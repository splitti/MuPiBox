// Interactive audio plays, display part: its own tab beside the categories. A tap opens the list of plays (the look of the ARD's page), a
// play opens its page (Continue / Start over), and the player fills the screen. The arrow in the corner steps back one page at a time:
// player -> play -> list -> the display. In the player "save this spot" keeps the place so the next visit can go on from there.

import { mountPlayer } from './player.js'
import { CSS } from './style.js'
import { textsFor } from './texts.js'

const TAB_ID = 'interaktive-hoerspiele'
const STATE_EVERY_MS = 60000
const ALBUMS_EVERY_MS = 8000
const OFFLINE_POLL_MS = 2000

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/** A saved position's date for the page ("12.12.2026"), in the language of the display. */
export function savedDate(ms, lang) {
  if (!Number.isFinite(ms)) return ''
  try {
    return new Date(ms).toLocaleDateString(String(lang ?? 'de'), { day: 'numeric', month: 'numeric', year: 'numeric' })
  } catch {
    return ''
  }
}

export function activate(api) {
  // (the page's own lang is always "en": the box's setting comes with the state, see refresh() below)
  let lang = document.documentElement.lang
  let t = textsFor(lang)
  // (a play's cover: the small picture of its album folder when there is one - the original is a heavy PNG for the small computer)
  const coverSrc = (play) => (play.thumb ? `${api.apiUrl}${play.thumb}` : mediaSrc(play.cover ?? play.titleImage, true))
  const mediaSrc = (file, small = false) => `${api.apiUrl}/ext/${api.id}/media?f=${encodeURIComponent(file)}${small ? '&small=1' : ''}`
  const tab = (visible) => api.tabs.set({ id: TAB_ID, src: api.url('icon.svg'), visible, onSelect: () => show('list') })

  // ---- pages and the way back --------------------------------------------------------------------------------------------------
  // (the overlay holds one page at a time and its arrow closes it. To make the arrow a step back, a page the arrow closed opens
  // the page before it - only for the arrow: anything else that closes the page leaves it closed)
  let navigating = false
  // (a play opened from its album tile has no list behind it: the arrow of its page goes back to the library)
  const parentOf = {
    list: () => null,
    detail: (data) => (data.direct ? null : { screen: 'list' }),
    player: (data) => ({ screen: 'detail', data: { play: data.play, direct: data.direct } }),
  }

  function show(screen, data = {}) {
    navigating = true
    try {
      api.overlay.open({ title: t.title, flush: true, mount: (content) => mountScreen(screen, data, content) })
    } finally {
      navigating = false
    }
  }

  function mountScreen(screen, data, content) {
    const style = document.createElement('style')
    style.textContent = CSS
    content.append(style)
    // (the theme's own background picture, read from the page behind: the pages of the plays use it as any page of the box does)
    const behind = document.querySelector('ion-app .ion-page') ?? document.body
    const picture = getComputedStyle(behind).backgroundImage
    if (picture && picture !== 'none') content.style.setProperty('--ih-bg-image', picture)
    // (the scrollbar is invisible and shows up softly only while the page moves)
    const scrollTimers = new WeakMap()
    content.addEventListener(
      'scroll',
      (event) => {
        const node = event.target
        if (!(node instanceof Element)) return
        node.classList.add('ih-scrolling')
        clearTimeout(scrollTimers.get(node))
        scrollTimers.set(node, setTimeout(() => node.classList.remove('ih-scrolling'), 900))
      },
      true,
    )
    const arrow = content.parentElement?.querySelector('button')
    let backPressed = false
    const onBack = () => {
      backPressed = true
    }
    arrow?.addEventListener('click', onBack, true)
    const ctx = { api, t, lang, mediaSrc, go: show, toList: () => show('list') }
    const stop = SCREENS[screen](content, data, ctx)
    return () => {
      arrow?.removeEventListener('click', onBack, true)
      if (typeof stop === 'function') stop()
      const parent = parentOf[screen](data)
      if (backPressed && !navigating && parent) setTimeout(() => show(parent.screen, parent.data), 0)
    }
  }

  // ---- the list ----------------------------------------------------------------------------------------------------------------
  function listScreen(content, _data, ctx) {
    const root = el('div', 'ih ih-themed')
    const scroll = el('div', 'ih-scroll')
    root.append(scroll)
    content.append(root)
    let dead = false

    // The shelf looks like the library of the box: round covers with the ring and the shadow of the theme, the title in a pill below.
    // The values are read from a tile of the library behind this page (the theme's own), with the pink look as the fallback.
    function themeLook() {
      const look = {}
      const ring = document.querySelector('.circle-card')
      if (ring) {
        const c = getComputedStyle(ring)
        look['--ih-ring-w'] = c.borderTopWidth
        look['--ih-ring-c'] = c.borderTopColor
        look['--ih-ring-sh'] = c.boxShadow
        const pill = ring.closest('swiper-slide')?.querySelector('.title-row ion-card')
        if (pill) {
          const p = getComputedStyle(pill)
          look['--ih-pill-bg'] = p.backgroundColor
          look['--ih-pill-sh'] = p.boxShadow
          look['--ih-pill-br'] = p.borderRadius
        }
        const title = ring.closest('swiper-slide')?.querySelector('.title-row ion-card-title')
        if (title) {
          const f = getComputedStyle(title)
          look['--ih-pill-c'] = f.color
          look['--ih-pill-font'] = f.fontFamily
          look['--ih-pill-fs'] = f.fontSize
        }
      }
      return look
    }

    async function load() {
      scroll.replaceChildren(el('div', 'ih-note', t.loading))
      const answer = await api.fetchApi('/plays')
      if (dead) return
      scroll.replaceChildren()
      if (!answer?.ok) {
        scroll.append(el('div', 'ih-note', t.noConnection))
        const again = el('button', 'ih-pill', t.retry)
        again.type = 'button'
        again.onclick = load
        const row = el('div', 'ih-actions')
        row.style.justifyContent = 'center'
        row.append(again)
        scroll.append(row)
        return
      }
      for (const [key, value] of Object.entries(themeLook())) root.style.setProperty(key, value)
      // (the covers take the height that is there, at most as big as in the library)
      root.style.setProperty('--ih-d', `${Math.max(120, Math.min(236, (content.clientHeight || 420) - 150))}px`)
      const shelf = el('div', 'ih-shelf')
      for (const play of answer.plays) {
        const tile = el('button', 'ih-tile')
        tile.type = 'button'
        tile.setAttribute('aria-label', play.title)
        const ring = el('span', 'ih-ring')
        // (a background picture, like the pictures of the player: a plain <img> stayed empty on the display)
        if (play.cover ?? play.titleImage) ring.style.backgroundImage = `url("${coverSrc(play)}")`
        const pill = el('span', 'ih-titlepill')
        pill.append(el('span', '', play.title))
        tile.append(ring, pill)
        tile.onclick = () => ctx.go('detail', { play })
        shelf.append(tile)
      }
      // (a thin bar under the shelf shows where it is, when there is more than the screen holds)
      const track = el('div', 'ih-track')
      const thumb = el('div', 'ih-thumb')
      track.append(thumb)
      const syncTrack = () => {
        const more = shelf.scrollWidth > shelf.clientWidth + 2
        track.style.visibility = more ? 'visible' : 'hidden'
        if (!more) return
        const share = shelf.clientWidth / shelf.scrollWidth
        thumb.style.width = `${share * 100}%`
        thumb.style.marginLeft = `${(shelf.scrollLeft / shelf.scrollWidth) * 100}%`
      }
      shelf.addEventListener('scroll', syncTrack, { passive: true })
      scroll.append(shelf, track)
      setTimeout(syncTrack, 0)
    }
    load()
    return () => {
      dead = true
    }
  }

  // ---- one play ----------------------------------------------------------------------------------------------------------------
  function detailScreen(content, data, ctx) {
    const { play } = data
    const root = el('div', 'ih ih-themed')
    const scroll = el('div', 'ih-scroll')
    root.append(scroll)
    content.append(root)
    let dead = false
    let timer = null

    // (only the cover picture is the ARD's: the page itself - colors, buttons, type - is the box's theme, as for any album)
    const cover = el('div', 'ih-cover')
    if (play.cover ?? play.titleImage) cover.style.backgroundImage = `url("${coverSrc(play)}")`
    const actions = el('div', 'ih-actions')
    const stat = el('div', 'ih-stat')
    scroll.classList.add('ih-detail')
    scroll.append(cover, el('h1', 'ih-head', play.title), el('div', 'ih-sub', play.subline || t.heading), actions)

    const meta = [play.author, play.duration, play.age, play.language].filter(Boolean).join(' · ')
    if (meta) scroll.append(el('div', 'ih-meta', meta))
    const text = el('div', 'ih-text')
    for (const paragraph of play.description) text.append(el('p', '', paragraph))
    scroll.append(text, stat, el('p', 'ih-credit', t.credit))

    function pill(label, onClick, className = 'ih-pill') {
      const button = el('button', className, label)
      button.type = 'button'
      button.onclick = onClick
      return button
    }

    // The two main buttons look like those of the ARD page: a wide pill with the text on the left and a small icon on the right,
    // white for the main one, see-through with a thin line for the other.
    const ICON_PLAY = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" fill="currentColor"/></svg>'
    const ICON_AGAIN =
      '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20.500 3.500v5h-5"/></svg>'
    function ardPill(label, onClick, main) {
      const button = el('button', `ih-pill ih-ard ${main ? 'main' : 'soft'}`)
      button.type = 'button'
      button.onclick = onClick
      const icon = el('span', 'ih-ard-icon')
      icon.innerHTML = main ? ICON_PLAY : ICON_AGAIN
      button.append(el('span', '', label), icon)
      return button
    }

    async function drawActions() {
      const progress = await api.fetchApi(`/progress?play=${encodeURIComponent(play.slug)}`)
      if (dead) return
      const saved = progress?.saved ?? null
      actions.replaceChildren()
      if (saved) {
        actions.append(ardPill(t.resume, () => ctx.go('player', { play, saved }), true), ardPill(t.restart, () => ctx.go('player', { play, saved: null }), false))
        const when = savedDate(saved.savedAt, lang)
        actions.append(el('span', 'ih-meta', [saved.title, when && `${t.savedAt} ${when}`].filter(Boolean).join(' · ')))
        const forget = pill(t.forget, async () => {
          await api.fetchApi(`/forget?play=${encodeURIComponent(play.slug)}`)
          drawActions()
        }, 'ih-ghost')
        actions.append(forget)
      } else {
        actions.append(ardPill(t.play, () => ctx.go('player', { play, saved: null }), true))
      }
      actions.append(pill(t.offline, startOffline, 'ih-ghost'))
    }

    async function startOffline() {
      const answer = await api.fetchApi(`/offline?play=${encodeURIComponent(play.slug)}`)
      if (dead) return
      if (!answer?.ok) {
        stat.textContent = answer?.error === 'disk_space' ? t.offlineFull : t.offlinePartial
        return
      }
      poll()
    }
    async function poll() {
      clearTimeout(timer)
      const s = await api.fetchApi(`/offline/state?play=${encodeURIComponent(play.slug)}`)
      if (dead || !s?.ok) return
      if (s.state === 'loading') {
        stat.textContent = `${t.offlineLoading}: ${s.done} ${t.play_of} ${s.total || '…'}`
        timer = setTimeout(poll, OFFLINE_POLL_MS)
      } else if (s.state === 'done') stat.textContent = `✓ ${t.offlineDone}`
      else if (s.state === 'partial' || s.state === 'failed') stat.textContent = t.offlinePartial
    }

    drawActions()
    poll()
    return () => {
      dead = true
      clearTimeout(timer)
    }
  }

  // ---- the player --------------------------------------------------------------------------------------------------------------
  function playerScreen(content, data, ctx) {
    // The picture is 16:9: the player is a frame of that shape, as wide as fits and at most as high as the screen, in the middle.
    // Everything of the player (and the overlay's arrow) sits inside it, so no button reaches the edge of a screen that is cut off there.
    const root = el('div')
    root.style.cssText = 'position:absolute;overflow:hidden;background:#000'
    content.style.background = '#000'
    content.append(root)
    const arrowBar = content.parentElement?.querySelector('button')?.parentElement
    const fit = () => {
      const W = content.clientWidth
      const H = content.clientHeight
      if (!W || !H) return
      const width = Math.min(W, Math.round((H * 16) / 9))
      const height = Math.round((width * 9) / 16)
      const left = Math.round((W - width) / 2)
      Object.assign(root.style, { left: `${left}px`, top: `${Math.round((H - height) / 2)}px`, width: `${width}px`, height: `${height}px` })
      if (arrowBar) arrowBar.style.left = `${left}px`
    }
    fit()
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(fit) : null
    observer?.observe(content)
    const stop = mountPlayer(root, { api, t, play: data.play, saved: data.saved ?? null, toList: ctx.toList })
    return () => {
      observer?.disconnect()
      if (typeof stop === 'function') stop()
    }
  }

  const SCREENS = { list: listScreen, detail: detailScreen, player: playerScreen }

  // ---- the tab ------------------------------------------------------------------------------------------------------------------
  // (shown on the box's own display only: the player needs the box's speakers, a phone's page has no business with it)
  const refresh = async () => {
    // (the state also tells the API part whether this display's core opens an album with the page of its play: see api.js)
    const state = await api.fetchApi(`/state?library=${api.library?.onOpen ? 1 : 0}`)
    if (typeof state?.lang === 'string' && state.lang) {
      lang = state.lang
      t = textsFor(lang)
    }
    // (placement "library": the plays are albums of the library, no tab of their own)
    tab(state?.available === true && state?.placement !== 'library')
  }
  tab(false)
  refresh()
  api.every(STATE_EVERY_MS, refresh)

  // ---- the plays as albums of the library --------------------------------------------------------------------------------------
  // (the API part keeps a folder per play in the media; a tap on its tile opens the page of that play, not the player. The folders
  // it knows are read with the state, so a folder of the user's own is never taken over)
  const albums = new Map() // libraryPath -> slug
  // (read at once and then every few seconds: a tap on an album must find its play even right after the display loaded or the setting
  // "where the plays appear" changed - the tap itself cannot wait for an answer)
  const readAlbums = async () => {
    const state = await api.fetchApi('/state')
    if (!state) return
    albums.clear()
    for (const [folder, slug] of Object.entries(state.albums ?? {})) albums.set(folder, slug)
  }
  readAlbums()
  api.every(ALBUMS_EVERY_MS, readAlbums)
  api.library?.onOpen((media) => {
    const slug = albums.get(media?.libraryPath)
    if (!slug) return false
    api.fetchApi('/plays').then((answer) => {
      const play = answer?.plays?.find((p) => p.slug === slug)
      if (play) show('detail', { play, direct: true })
    })
    return true
  })
}
