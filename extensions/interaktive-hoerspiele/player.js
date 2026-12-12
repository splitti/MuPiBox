// Interactive audio plays, the player page: a scene's picture fills the page, the audio plays (scene first, then the host), the choices
// come up as speech bubbles and a tap leads on. The rules are in engine.js; this file plays the audio and draws.
// Top left is the arrow of the display's overlay (back), top right "save this spot".

import {
  backChoicesDue,
  choicesDue,
  coverPosition,
  copyFor,
  enterScene,
  lineAt,
  newRun,
  nextAfterAudio,
  pickActions,
  ringBell,
  runFrom,
  snapshot,
  visualAt,
} from './engine.js'

const SUBS_KEY = 'mpx-ih-subtitles'
const SPEED_KEY = 'mpx-ih-speed'
const SPEEDS = [0.75, 1, 1.25]

const ICONS = {
  bookmark: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"><path d="M6 3.5h12v17l-6-4.5-6 4.5z"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round"><path d="M4.5 12.5l5 5 10-11"/></svg>',
  skip: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M5 5l9 7-9 7zM16 5h3v14h-3z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>',
  play: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M7 4.5v15l13-7.5z"/></svg>',
  volDown: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9.2a4 4 0 0 1 0 5.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  volUp: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M3 9.5h3.5L11 5.5v13l-4.5-4H3z"/><path d="M14.5 8.5a5 5 0 0 1 0 7M17.5 5.8a9 9 0 0 1 0 12.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  back10: '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4v5h5"/><path d="M4.6 14a8 8 0 1 0 1.4-6.5L4 9"/><text x="12" y="15.6" text-anchor="middle" font-size="7.4" font-weight="700" fill="currentColor" stroke="none">10</text></svg>',
  fwd10: '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 4v5h-5"/><path d="M19.400 14a8 8 0 1 1-1.400-6.500L20 9"/><text x="12" y="15.6" text-anchor="middle" font-size="7.4" font-weight="700" fill="currentColor" stroke="none">10</text></svg>',
  speed: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="4.5" r="1.8" fill="currentColor" stroke="none"/><path d="M12 8.5l-2.5 3.5 3 2.500 1 5.500M12 8.500l3.500 3 3 .5M9.500 12l-3 1.500M13 14.500l-2.500 5"/></svg>',
  map: '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.500 6.500l5.500-2 6 2 5.500-2v13l-5.500 2-6-2-5.500 2z"/><path d="M9 4.500v13M15 6.500v13"/></svg>',
  quote: '<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor"><path d="M4 6h7v6.5c0 3-1.8 4.8-4.8 5.5l-.7-1.6C7.6 15.8 8.3 14.8 8.3 13H4zM13 6h7v6.5c0 3-1.8 4.8-4.8 5.5l-.7-1.6c2.1-.6 2.8-1.6 2.8-3.4H13z"/></svg>',
  bell: '<svg viewBox="0 0 24 24" width="20" height="20" fill="#ffdd00" stroke="#ffdd00" stroke-width="1.2" stroke-linejoin="round"><path d="M12 3a1.6 1.6 0 0 1 1.6 1.6v.5A6 6 0 0 1 18 11v3.2l1.6 2.2H4.4L6 14.2V11a6 6 0 0 1 4.4-5.9v-.5A1.6 1.6 0 0 1 12 3zM10 18h4a2 2 0 0 1-4 0z"/></svg>',
}

function el(tag, className, text) {
  const node = document.createElement(tag)
  if (className) node.className = className
  if (text !== undefined) node.textContent = text
  return node
}

/**
 * Mounts the player of one play into `content`.
 * ctx: { api, t, play, saved (a saved position or null), toList() (back to the list of plays) }
 * Returns the function that cleans up.
 */
export function mountPlayer(content, ctx) {
  const { api, t, play } = ctx
  const mediaSrc = (file) => `${api.apiUrl}/ext/${api.id}/media?f=${encodeURIComponent(file)}`
  const sceneMemory = new Map()
  let run = runFrom(play, ctx.saved)
  let current = null
  let phase = 'scene'
  let atEnd = false
  let revealed = false
  let mapOpen = false
  let memo = null // the choices last shown: { scene, disabledId }, for a dead end
  let dead = false
  let syntheticStart = 0
  let syntheticTimer = null
  let toastTimer = null
  let subsOn = false
  try {
    subsOn = localStorage.getItem(SUBS_KEY) === '1' || (api.settings?.()?.subtitles === true && localStorage.getItem(SUBS_KEY) !== '0')
  } catch {
    // (no storage: subtitles are off)
  }

  const audio = new Audio()
  audio.preload = 'auto'
  const sample = new Audio()
  // (the speed of the story: 0.75, 1 or 1.25; kept for the next visit)
  let speed = 1
  try {
    const kept = Number(localStorage.getItem(SPEED_KEY))
    if (SPEEDS.includes(kept)) speed = kept
  } catch {
    // (not kept: normal speed)
  }
  audio.defaultPlaybackRate = speed
  audio.playbackRate = speed
  // (the story plays at full strength: the volume keys of this page change the volume of the box, like for any album)
  let boxVolume = null

  // ---- the page ------------------------------------------------------------------------------------------------------------------
  const root = el('div', 'ih')
  const layers = [el('div', 'ih-bg'), el('div', 'ih-bg')]
  let layerOn = 0
  const shade = el('div', 'ih-shade')
  const title = el('h2', 'ih-title', play.title)
  const bells = el('div', 'ih-bells')
  const stage = el('div', 'ih-stage')
  const subs = el('div', 'ih-subs')
  const busy = el('div', 'ih-busy', t.loading)
  busy.hidden = true

  const saveButton = el('button', 'ih-save')
  saveButton.type = 'button'
  const setSaveLabel = (done) => {
    saveButton.classList.toggle('done', done)
    saveButton.innerHTML = `${done ? ICONS.check : ICONS.bookmark}<span></span>`
    saveButton.lastChild.textContent = done ? t.saved : t.saveHere
  }
  setSaveLabel(false)

  const bar = el('div', 'ih-bar')
  const skipButton = el('button', 'ih-round')
  skipButton.type = 'button'
  skipButton.setAttribute('aria-label', t.skip)
  skipButton.className = 'ih-menu-item'
  skipButton.innerHTML = `${ICONS.skip}<span>${t.skip}</span>`
  const pauseButton = el('button', 'ih-round')
  pauseButton.type = 'button'
  pauseButton.setAttribute('aria-label', t.pause)
  // (the play/pause button lives in the middle of the page; down in the bar are the quick menu with the speed, and the map)
  const speedButton = el('button', 'ih-round')
  speedButton.type = 'button'
  speedButton.setAttribute('aria-label', t.quickMenu)
  speedButton.innerHTML = ICONS.speed
  const mapButton = el('button', 'ih-round')
  mapButton.type = 'button'
  mapButton.setAttribute('aria-label', t.mapOpen)
  mapButton.innerHTML = ICONS.map
  const speedMenu = el('div', 'ih-menu')
  speedMenu.hidden = true
  const speedItems = SPEEDS.map((value) => {
    const item = el('button', 'ih-menu-item', `${value}×`)
    item.type = 'button'
    item.setAttribute('aria-label', `${t.speed} ${value}x`)
    return item
  })
  speedMenu.append(...speedItems, skipButton)
  const subsButton = el('button', 'ih-round')
  subsButton.type = 'button'
  subsButton.setAttribute('aria-label', t.subtitles)
  subsButton.innerHTML = ICONS.quote
  const volDownButton = el('button', 'ih-round')
  volDownButton.type = 'button'
  volDownButton.setAttribute('aria-label', t.volumeDown)
  volDownButton.innerHTML = ICONS.volDown
  const volUpButton = el('button', 'ih-round')
  volUpButton.type = 'button'
  volUpButton.setAttribute('aria-label', t.volumeUp)
  volUpButton.innerHTML = ICONS.volUp
  const volLevel = el('span', 'ih-vol-level')
  const right = el('div', 'ih-right')
  right.append(volDownButton, volLevel, volUpButton, subsButton)
  bar.append(speedButton, mapButton, right)

  // The controls in the middle, as on the ARD page: ten seconds back and forward, a big play/pause button in a ring that shows how far the
  // part has come, and the time. They show while paused and for a few seconds after a tap on the picture, so they do not cover it.
  const center = el('div', 'ih-center')
  const back10Button = el('button', 'ih-round')
  back10Button.type = 'button'
  back10Button.setAttribute('aria-label', t.back10)
  back10Button.innerHTML = ICONS.back10
  const forward10Button = el('button', 'ih-round')
  forward10Button.type = 'button'
  forward10Button.setAttribute('aria-label', t.forward10)
  forward10Button.innerHTML = ICONS.fwd10
  const ringBox = el('div', 'ih-ringbox')
  const RING = 2 * Math.PI * 70
  ringBox.innerHTML = `<svg viewBox="0 0 150 150" aria-hidden="true"><circle cx="75" cy="75" r="70" fill="rgba(0,0,0,.35)" stroke="rgba(255,255,255,.28)" stroke-width="5"/><circle class="ih-ring" cx="75" cy="75" r="70" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-dasharray="${RING.toFixed(1)}" stroke-dashoffset="${RING.toFixed(1)}"/></svg>`
  const ringArc = ringBox.querySelector('.ih-ring')
  const centerPause = el('button', 'ih-round ih-big')
  centerPause.type = 'button'
  const timeText = el('span', 'ih-time')
  ringBox.append(centerPause, timeText)
  center.append(back10Button, ringBox, forward10Button)

  // The map, as on the ARD page: the way through the story so far (white), the other ways at each step and the choices that are open now
  // (outlined). It covers the lower part of the page, the top of the picture stays to be seen.
  const mapPanel = el('div', 'ih-map')
  mapPanel.hidden = true
  const mapScroll = el('div', 'ih-map-scroll')
  const mapTree = el('div', 'ih-map-tree')
  mapScroll.append(mapTree)
  const zoomIn = el('button', 'ih-zoom', '+')
  zoomIn.type = 'button'
  zoomIn.setAttribute('aria-label', t.zoomIn)
  const zoomOut = el('button', 'ih-zoom', '−')
  zoomOut.type = 'button'
  zoomOut.setAttribute('aria-label', t.zoomOut)
  const zoomBox = el('div', 'ih-zoombox')
  zoomBox.append(zoomIn, zoomOut)
  mapPanel.append(mapScroll, zoomBox)
  let mapZoom = 1
  const trail = []

  root.append(...layers, shade, title, bells, stage, subs, center, mapPanel, saveButton, speedMenu, bar, busy)
  content.append(root)

  // The bells are counted (they decide jumps and the ending page) but the ARD page does not show the counter, so neither does this page:
  // the element stays hidden by its style.
  const showBells = () => {
    if (!play.hasBells) return
    bells.innerHTML = `${ICONS.bell}<span>${run.bells.length}</span>`
  }
  const toast = (message) => {
    root.querySelector('.ih-toast')?.remove()
    const node = el('div', 'ih-toast', message)
    root.append(node)
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => node.remove(), 2000)
  }
  const syncPause = () => {
    pauseButton.innerHTML = audio.paused ? ICONS.play : ICONS.pause
    pauseButton.setAttribute('aria-label', audio.paused ? t.resumePlayback : t.pause)
    centerPause.innerHTML = audio.paused ? ICONS.play : ICONS.pause
    centerPause.setAttribute('aria-label', audio.paused ? t.resumePlayback : t.pause)
    showCenter()
  }
  const clock = (seconds) => {
    const s = Math.max(0, Math.floor(Number(seconds) || 0))
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  }
  const syncRing = () => {
    const duration = audio.duration
    const known = Number.isFinite(duration) && duration > 0
    const share = known ? Math.min(1, audio.currentTime / duration) : 0
    ringArc.style.strokeDashoffset = String(RING * (1 - share))
    timeText.textContent = known ? `${clock(audio.currentTime)} / ${clock(duration)}` : ''
  }
  let centerTimer = null
  function showCenter(stay = false) {
    clearTimeout(centerTimer)
    if (revealed || mapOpen || !current) return center.classList.remove('on')
    center.classList.add('on')
    // (while it plays the controls go away again after a few seconds; paused they stay)
    if (!audio.paused && !stay) centerTimer = setTimeout(() => center.classList.remove('on'), 5000)
  }
  const syncSubs = () => {
    subsButton.classList.toggle('on', subsOn)
    if (!subsOn) subs.replaceChildren()
  }
  const showVolume = () => {
    volLevel.textContent = boxVolume === null ? '' : `${boxVolume} %`
    volDownButton.disabled = boxVolume !== null && boxVolume <= 0
    volUpButton.disabled = boxVolume !== null && boxVolume >= 100
  }
  let volumeBusy = false
  const changeVolume = async (dir) => {
    if (volumeBusy) return
    volumeBusy = true
    try {
      const answer = await api.fetchApi(`/volume?dir=${dir}`)
      if (Number.isFinite(answer?.volume)) boxVolume = answer.volume
    } catch {
      // (the box does not answer: the shown value stays)
    }
    volumeBusy = false
    showVolume()
  }
  volDownButton.onclick = () => changeVolume('down')
  volUpButton.onclick = () => changeVolume('up')
  api
    .fetchApi('/volume')
    .then((answer) => {
      if (Number.isFinite(answer?.volume)) boxVolume = answer.volume
      showVolume()
    })
    .catch(() => {})
  showVolume()
  syncPause()
  syncSubs()
  showBells()

  // ---- picture -------------------------------------------------------------------------------------------------------------------
  let shownFile = null
  function setBackground(visual) {
    if (!visual || visual.file === shownFile) return
    shownFile = visual.file
    const next = layers[1 - layerOn]
    next.className = 'ih-bg'
    next.style.backgroundImage = `url("${mediaSrc(visual.file)}")`
    // (the top of a picture always shows; what does not fit is cut off at the bottom)
    next.style.backgroundPosition = '50% 0%'
    // (once the picture is known, its focus point goes to the middle of the page)
    const probe = new Image()
    probe.onload = () => {
      const page = { w: next.clientWidth, h: next.clientHeight }
      if (!probe.naturalWidth || !page.w || !page.h) return
      const at = coverPosition(visual, { w: probe.naturalWidth, h: probe.naturalHeight }, page)
      next.style.backgroundPosition = `${at.x}% 0%`
    }
    probe.src = mediaSrc(visual.file)
    next.style.setProperty('--ih-burns', String(1 + 0.12 * Math.max(0.2, visual.factor || 1)))
    next.style.animation = 'none'
    void next.offsetWidth
    next.style.animation = ''
    if (visual.burns) next.classList.add('burns', ...(visual.invert ? ['inv'] : []))
    next.classList.add('on')
    layers[layerOn].classList.remove('on')
    layerOn = 1 - layerOn
  }

  // ---- loading -------------------------------------------------------------------------------------------------------------------
  async function loadScene(id) {
    if (sceneMemory.has(id)) return sceneMemory.get(id)
    const answer = await api.fetchApi(`/scene?id=${id}`)
    if (answer?.ok && answer.scene) sceneMemory.set(id, answer.scene)
    return answer?.scene ?? null
  }
  const prefetch = (scene) => {
    const ids = [...scene.decisions.map((d) => d.id), ...scene.autoJumps.map((j) => j.target)].filter((id) => !sceneMemory.has(id))
    if (ids.length > 0) api.fetchApi(`/prefetch?ids=${ids.slice(0, 8).join(',')}`)
  }

  // ---- time of the running part ------------------------------------------------------------------------------------------------
  const position = () => (syntheticTimer ? (performance.now() - syntheticStart) / 1000 : audio.currentTime || 0)

  function clearRunning() {
    clearTimeout(syntheticTimer)
    syntheticTimer = null
    audio.pause()
    sample.pause()
  }

  // ---- the course of a scene ---------------------------------------------------------------------------------------------------
  async function enter(id, from = {}) {
    atEnd = false
    clearRunning()
    stage.replaceChildren()
    root.querySelector('.ih-end')?.remove()
    saveButton.hidden = false
    // (the "loading" cover only shows when a scene takes a moment)
    const wait = setTimeout(() => !dead && (busy.hidden = false), 350)
    const scene = await loadScene(id)
    clearTimeout(wait)
    if (dead) return
    if (!scene) {
      busy.textContent = t.problem
      const again = el('button', 'ih-pill', t.retry)
      again.type = 'button'
      again.onclick = () => {
        busy.textContent = t.loading
        enter(id, from)
      }
      busy.append(document.createElement('br'), again)
      return
    }
    busy.textContent = t.loading
    busy.hidden = true
    current = scene
    if (trail.at(-1)?.scene.id !== scene.id) trail.push({ scene })
    if (trail.length > 80) trail.shift()
    if (mapOpen) renderMap()
    enterScene(run, scene)
    revealed = false
    showBells()
    title.textContent = play.title
    // (a scene without a picture keeps the one before; the very first has the host's)
    const visual = visualAt(scene.visuals, from.t ?? 0, NaN) ?? scene.visuals[0]
    if (visual) setBackground(visual)
    else if (!shownFile && play.hostImage) setBackground({ file: play.hostImage, x: 0, y: 0, burns: false, invert: false, factor: 1 })
    prefetch(scene)
    showCenter()
    const hostFirst = from.phase === 'host' || !scene.audioScene
    startPart(hostFirst ? 'host' : 'scene', hostFirst && from.phase !== 'host' ? 0 : (from.t ?? 0))
  }

  function startPart(which, at) {
    phase = which
    const file = which === 'scene' ? current.audioScene : current.audioHost
    // While the host speaks the page shows the host's picture (the ARD page does the same), not the one of the scene.
    if (which === 'host' && file && play.hostImage) setBackground({ file: play.hostImage, x: 0, y: 0, burns: false, invert: false, factor: 1 })
    if (!file) {
      if (which === 'scene') return startPart('host', 0)
      // (no host audio: the choices still come after their delay)
      syntheticStart = performance.now() - at * 1000
      if (current.decisions.length >= 2 && !isEnd()) {
        const wait = Math.max(0, current.delay - at) * 1000
        syntheticTimer = setTimeout(() => {
          syntheticTimer = null
          showChoices({ scene: current, disabledId: null })
        }, wait)
        return
      }
      return finishAudio()
    }
    audio.src = mediaSrc(file)
    audio.playbackRate = speed
    if (at > 0) {
      audio.addEventListener(
        'loadedmetadata',
        () => {
          audio.currentTime = Math.min(at, Math.max(0, (audio.duration || at) - 0.2))
        },
        { once: true },
      )
    }
    audio.play().catch(() => syncPause())
  }

  const isEnd = () => play.endScenes.includes(current.id)

  function finishAudio() {
    if (dead || !current) return
    const next = nextAfterAudio(current, play, run)
    if (next.kind === 'jump' || next.kind === 'single') return enter(next.id)
    if (next.kind === 'end') return showEnd()
    if (next.kind === 'choices') return revealed ? undefined : showChoices({ scene: current, disabledId: null })
    // (a dead end: the choices of the scene before, the way just taken switched off)
    return memo ? showChoices(memo) : showEnd()
  }

  function showChoices(source) {
    revealed = true
    showCenter()
    if (mapOpen) renderMap()
    memo = { scene: source.scene, disabledId: source.disabledId }
    stage.replaceChildren()
    const scene = source.scene
    if (scene.question) stage.append(el('div', 'ih-q', scene.question))
    scene.decisions.forEach((decision, index) => {
      const button = el('button', `ih-c ${index % 2 === 0 ? 'l' : 'r'}`)
      button.type = 'button'
      button.style.animationDelay = `${0.12 * (index + 1)}s`
      button.disabled = decision.id === source.disabledId
      button.append(document.createTextNode(decision.label || scene.title))
      if (decision.audio) {
        const hear = el('span', 'ih-hear')
        hear.setAttribute('role', 'button')
        hear.setAttribute('aria-label', t.listen)
        hear.innerHTML = ICONS.play
        hear.onclick = (event) => {
          event.stopPropagation()
          audio.pause()
          sample.src = mediaSrc(decision.audio)
          sample.play().catch(() => {})
        }
        button.append(hear)
        button.style.paddingLeft = '56px'
      }
      button.onclick = () => {
        memo = { scene, disabledId: decision.id }
        enter(decision.id)
      }
      stage.append(button)
    })
  }

  function showEnd() {
    atEnd = true
    clearRunning()
    stage.replaceChildren()
    const page = el('div', 'ih-end')
    page.append(el('h2', '', play.sublineEnd || play.title))
    for (const paragraph of copyFor(play.copyEnd, run)) {
      if (paragraph === '{hr}' || /^<hr\s*\/?>$/i.test(paragraph) || paragraph === '---') {
        page.append(document.createElement('hr'))
        continue
      }
      const p = el('p')
      paragraph.split(/(\{bells\})/i).forEach((part) => {
        if (/^\{bells\}$/i.test(part)) {
          const row = el('span', 'ih-bellrow')
          row.innerHTML = ICONS.bell.repeat(Math.min(run.bells.length, 12))
          p.append(row)
        } else p.append(document.createTextNode(part))
      })
      page.append(p)
    }
    const actions = el('div', 'ih-actions')
    for (const action of pickActions(play, run)) {
      const button = el('button', 'ih-pill', action.label)
      button.type = 'button'
      button.onclick = () => {
        if (action.kind === 'choose_play') return ctx.toList()
        if (action.kind === 'restart') {
          run = newRun(play)
          memo = null
          return enter(play.startScene)
        }
        // (back to a checkpoint: the variables start over, the bells stay counted)
        run.vars = { ...play.variables }
        return enter(action.target ?? play.startScene)
      }
      actions.append(button)
    }
    page.append(actions)
    root.append(page)
    saveButton.hidden = true
    const cover = play.coverEnd ?? play.cover
    if (cover) setBackground({ file: cover, x: 0, y: 0, burns: false, invert: false, factor: 1 })
  }

  // ---- audio events --------------------------------------------------------------------------------------------------------------
  audio.addEventListener('timeupdate', () => {
    if (!current) return
    const time = audio.currentTime
    syncRing()
    if (phase === 'scene' && ringBell(run, current, time)) {
      showBells()
      bells.classList.remove('ring')
      void bells.offsetWidth
      bells.classList.add('ring')
    }
    if (phase === 'host' && !revealed) {
      if (choicesDue(current, play, time)) showChoices({ scene: current, disabledId: null })
      else if (memo && backChoicesDue(current, play, run, time)) showChoices(memo)
    }
    const lines = phase === 'scene' ? current.subtitles : current.subtitlesHost
    if (subsOn) {
      const line = lineAt(lines, time)
      const shown = subs.firstChild?.textContent ?? ''
      if ((line?.text ?? '') !== shown) {
        subs.replaceChildren()
        if (line) subs.append(el('span', '', line.text))
      }
    }
    // (the host's picture stays while the host speaks)
    if (phase === 'scene' && current.visuals.length > 1) setBackground(visualAt(current.visuals, time, audio.duration))
  })
  audio.addEventListener('ended', () => {
    if (phase === 'scene') startPart('host', 0)
    else finishAudio()
  })
  audio.addEventListener('loadedmetadata', syncRing)
  audio.addEventListener('play', syncPause)
  audio.addEventListener('pause', syncPause)
  audio.addEventListener('error', () => {
    if (dead || !audio.src) return
    busy.hidden = false
    busy.textContent = t.problem
  })
  sample.addEventListener('ended', () => {})

  // ---- the buttons -------------------------------------------------------------------------------------------------------------------
  skipButton.onclick = () => {
    if (!current) return
    if (phase === 'scene') startPart('host', 0)
    else if (syntheticTimer) {
      clearTimeout(syntheticTimer)
      syntheticTimer = null
      if (current.decisions.length >= 2 && !isEnd()) showChoices({ scene: current, disabledId: null })
      else finishAudio()
    } else if (audio.duration) audio.currentTime = Math.max(0, audio.duration - 0.05)
    else finishAudio()
  }
  pauseButton.onclick = () => {
    if (audio.paused) audio.play().catch(() => {})
    else audio.pause()
  }
  centerPause.onclick = () => {
    pauseButton.onclick()
    showCenter()
  }
  back10Button.onclick = () => {
    audio.currentTime = Math.max(0, audio.currentTime - 10)
    syncRing()
    showCenter()
  }
  forward10Button.onclick = () => {
    if (!audio.duration) return
    audio.currentTime = Math.min(audio.currentTime + 10, audio.duration - 0.05)
    syncRing()
    showCenter()
  }
  // ---- quick menu (speed) and map -----------------------------------------------------------------------------------------------
  const syncSpeed = () => {
    for (const [index, item] of speedItems.entries()) item.classList.toggle('on', SPEEDS[index] === speed)
  }
  const setSpeed = (value) => {
    speed = value
    audio.defaultPlaybackRate = value
    audio.playbackRate = value
    sample.playbackRate = value
    try {
      localStorage.setItem(SPEED_KEY, String(value))
    } catch {
      // (not kept)
    }
    syncSpeed()
  }
  for (const [index, item] of speedItems.entries()) {
    item.onclick = () => {
      setSpeed(SPEEDS[index])
      speedMenu.hidden = true
    }
  }
  syncSpeed()
  skipButton.addEventListener('click', () => {
    speedMenu.hidden = true
  })
  speedButton.onclick = () => {
    speedMenu.hidden = !speedMenu.hidden
  }
  const pillNode = (text, chosen) => {
    const node = el('div', chosen ? 'ih-node on' : 'ih-node', text || '…')
    return node
  }
  function renderMap() {
    mapTree.replaceChildren()
    const rows = trail.map((step, index) => {
      const before = index > 0 ? trail[index - 1].scene : null
      const others = before ? before.decisions.filter((d) => d.id !== step.scene.id && d.label).map((d) => d.label) : []
      return { text: step.scene.title, chosen: true, others }
    })
    const last = trail.at(-1)?.scene
    if (last && !play.endScenes.includes(last.id)) {
      const open = last.decisions.map((d) => d.label).filter(Boolean)
      if (open.length > 0) rows.push({ text: open[0], chosen: false, others: open.slice(1) })
    }
    for (const row of rows) {
      const line = el('div', 'ih-mrow')
      const left = el('div', 'ih-mside l')
      const right = el('div', 'ih-mside r')
      for (const [index, label] of row.others.entries()) (index % 2 === 0 ? right : left).append(pillNode(label, false))
      const spine = pillNode(row.text, row.chosen)
      spine.classList.add('main')
      line.append(left, spine, right)
      mapTree.append(line)
    }
    mapTree.style.zoom = String(mapZoom)
  }
  const toggleMap = (open) => {
    mapOpen = open
    mapPanel.hidden = !open
    mapButton.classList.toggle('on', open)
    mapButton.setAttribute('aria-label', open ? t.mapClose : t.mapOpen)
    if (open) {
      speedMenu.hidden = true
      renderMap()
      mapScroll.scrollTop = mapScroll.scrollHeight
    }
    showCenter()
  }
  mapButton.onclick = () => toggleMap(!mapOpen)
  const zoomMap = (step) => {
    mapZoom = Math.min(1.6, Math.max(0.6, Math.round((mapZoom + step) * 10) / 10))
    mapTree.style.zoom = String(mapZoom)
  }
  zoomIn.onclick = () => zoomMap(0.2)
  zoomOut.onclick = () => zoomMap(-0.2)

  // a tap on the picture shows or hides the controls in the middle
  root.addEventListener('click', (event) => {
    if (!speedMenu.hidden && !event.target.closest('.ih-menu') && !event.target.closest('button')) speedMenu.hidden = true
    if (event.target.closest('button') || event.target.closest('.ih-map') || revealed || mapOpen || !current) return
    if (center.classList.contains('on') && !audio.paused) {
      clearTimeout(centerTimer)
      center.classList.remove('on')
    } else showCenter()
  })
  subsButton.onclick = () => {
    subsOn = !subsOn
    try {
      localStorage.setItem(SUBS_KEY, subsOn ? '1' : '0')
    } catch {
      // (not kept)
    }
    syncSubs()
  }
  // The place is kept as a query for the API part; the button does it by hand, leaving the player does it on its own (like the ARD
  // page: the next visit offers "Continue" and "Start over").
  function saveQuery() {
    const snap = snapshot(play, current.id, phase, position(), run)
    return new URLSearchParams({
      play: snap.play,
      scene: String(snap.scene),
      phase: snap.phase,
      t: String(snap.t),
      bells: snap.bells.join(','),
      vars: JSON.stringify(snap.vars),
      title: current.title,
    })
  }
  saveButton.onclick = async () => {
    if (!current) return
    const answer = await api.fetchApi(`/save?${saveQuery()}`)
    if (dead) return
    if (answer?.ok) {
      setSaveLabel(true)
      setTimeout(() => !dead && setSaveLabel(false), 2200)
    } else toast(t.saveFailed)
  }

  // ---- start -----------------------------------------------------------------------------------------------------------------------
  api.fetchApi('/start')
  const saved = ctx.saved
  if (saved) enter(saved.scene, { phase: saved.phase, t: saved.t })
  else enter(play.startScene)

  return () => {
    // (not at the very start and not on the end page: there is nothing to continue from)
    if (current && !atEnd && (current.id !== play.startScene || position() > 5)) api.fetchApi(`/save?${saveQuery()}`)
    dead = true
    clearRunning()
    clearTimeout(toastTimer)
    audio.removeAttribute('src')
    audio.load()
    sample.removeAttribute('src')
  }
}
