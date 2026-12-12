// Interactive audio plays, display part: its own tab beside the categories. A tap opens the list of plays (the look of the ARD's page), a
// play opens its page (Continue / Start over), and the player fills the screen. The arrow in the corner steps back one page at a time:
// player -> play -> list -> the display. In the player "save this spot" keeps the place so the next visit can go on from there.

import { mountPlayer } from './player.js'
import { CSS } from './style.js'
import { textsFor } from './texts.js'

const TAB_ID = 'interaktive-hoerspiele'
const STATE_EVERY_MS = 60000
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
  const lang = document.documentElement.lang
  const t = textsFor(lang)
  // (a play's cover: the small picture of its album folder when there is one - the original is a heavy PNG for the small computer)
  const coverSrc = (play) => (play.thumb ? `${api.apiUrl}${play.thumb}` : mediaSrc(play.cover ?? play.titleImage))
  const mediaSrc = (file) => `${api.apiUrl}/ext/${api.id}/media?f=${encodeURIComponent(file)}`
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

    async function load() {
      scroll.replaceChildren(el('h1', 'ih-head', t.heading), el('div', 'ih-note', t.loading))
      const answer = await api.fetchApi('/plays')
      if (dead) return
      scroll.replaceChildren(el('h1', 'ih-head', t.heading))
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
      const grid = el('div', 'ih-grid')
      for (const play of answer.plays) {
        const card = el('button', 'ih-card')
        card.type = 'button'
        card.setAttribute('aria-label', play.title)
        if (play.cover ?? play.titleImage) card.style.backgroundImage = `url("${coverSrc(play)}")`
        if (play.badge) card.append(el('span', 'ih-badge', play.badge))
        if (play.language && play.language !== 'Deutsch') card.append(el('span', 'ih-lang', play.language))
        card.append(el('b', '', play.title))
        card.onclick = () => ctx.go('detail', { play })
        grid.append(card)
      }
      scroll.append(grid, el('p', 'ih-credit', t.credit))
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

    async function drawActions() {
      const progress = await api.fetchApi(`/progress?play=${encodeURIComponent(play.slug)}`)
      if (dead) return
      const saved = progress?.saved ?? null
      actions.replaceChildren()
      if (saved) {
        actions.append(pill(t.resume, () => ctx.go('player', { play, saved })), pill(t.restart, () => ctx.go('player', { play, saved: null }), 'ih-pill'))
        actions.lastChild.classList.add('ih-soft')
        const when = savedDate(saved.savedAt, lang)
        actions.append(el('span', 'ih-meta', [saved.title, when && `${t.savedAt} ${when}`].filter(Boolean).join(' · ')))
        const forget = pill(t.forget, async () => {
          await api.fetchApi(`/forget?play=${encodeURIComponent(play.slug)}`)
          drawActions()
        }, 'ih-ghost')
        actions.append(forget)
      } else {
        actions.append(pill(t.play, () => ctx.go('player', { play, saved: null })))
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
    const state = await api.fetchApi('/state')
    tab(state?.available === true)
  }
  tab(false)
  refresh()
  api.every(STATE_EVERY_MS, refresh)

  // ---- the plays as albums of the library --------------------------------------------------------------------------------------
  // (the API part keeps a folder per play in the media; a tap on its tile opens the page of that play, not the player. The folders
  // it knows are read with the state, so a folder of the user's own is never taken over)
  const albums = new Map() // libraryPath -> slug
  api.every(STATE_EVERY_MS, async () => {
    const state = await api.fetchApi('/state')
    if (!state) return
    albums.clear()
    for (const [folder, slug] of Object.entries(state.albums ?? {})) albums.set(folder, slug)
  })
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
