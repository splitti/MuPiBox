// Phone stream, display part: a "Phone" tab after the categories while a phone (or another device) is connected over Bluetooth as
// the sender of audio. A tap opens a page that is built like the player page: the cover, the title, the progress, the keys
// (previous, play / pause, next), the volume of the box and - when the box can see the queue of the phone - a button at the
// bottom edge of the cover that opens the queue as a track list, looking like the one of an album.

/** The texts of the page (the language of the display; English when it is not one of these). */
export const TEXTS = {
  de: { title: 'Handy', idle: 'Verbunden – spielt nichts', playing: 'Spielt', prev: 'Zurück', next: 'Weiter', play: 'Abspielen', pause: 'Pause', louder: 'Lauter', quieter: 'Leiser', queue: 'Warteschlange', close: 'Zu', trackOf: 'Titel {n} von {t}', shuffle: 'Zufall', repeat: 'Wiederholen', box: 'Box', phone: 'Handy' },
  sv: { title: 'Mobil', idle: 'Ansluten – spelar inget', playing: 'Spelar', prev: 'Föregående', next: 'Nästa', play: 'Spela', pause: 'Paus', louder: 'Högre', quieter: 'Lägre', queue: 'Kö', close: 'Stäng', trackOf: 'Spår {n} av {t}', shuffle: 'Blanda', repeat: 'Upprepa', box: 'Boxen', phone: 'Mobil' },
  en: { title: 'Phone', idle: 'Connected – nothing playing', playing: 'Playing', prev: 'Previous', next: 'Next', play: 'Play', pause: 'Pause', louder: 'Louder', quieter: 'Quieter', queue: 'Queue', close: 'Close', trackOf: 'Track {n} of {t}', shuffle: 'Shuffle', repeat: 'Repeat', box: 'Box', phone: 'Phone' },
  fr: { title: 'Téléphone', idle: 'Connecté – ne joue rien', playing: 'Lecture en cours', prev: 'Précédent', next: 'Suivant', play: 'Lire', pause: 'Pause', louder: 'Plus fort', quieter: 'Moins fort', queue: 'File d’attente', close: 'Fermer', trackOf: 'Titre {n} sur {t}', shuffle: 'Aléatoire', repeat: 'Répéter', box: 'Box', phone: 'Tél.' },
  es: { title: 'Móvil', idle: 'Conectado – no reproduce nada', playing: 'Reproduciendo', prev: 'Anterior', next: 'Siguiente', play: 'Reproducir', pause: 'Pausa', louder: 'Más alto', quieter: 'Más bajo', queue: 'Cola', close: 'Cerrar', trackOf: 'Título {n} de {t}', shuffle: 'Aleatorio', repeat: 'Repetir', box: 'Caja', phone: 'Móvil' },
  it: { title: 'Telefono', idle: 'Collegato – non riproduce nulla', playing: 'In riproduzione', prev: 'Indietro', next: 'Avanti', play: 'Riproduci', pause: 'Pausa', louder: 'Più forte', quieter: 'Più piano', queue: 'Coda', close: 'Chiudi', trackOf: 'Brano {n} di {t}', shuffle: 'Casuale', repeat: 'Ripeti', box: 'Box', phone: 'Telefono' },
  nl: { title: 'Telefoon', idle: 'Verbonden – speelt niets', playing: 'Speelt', prev: 'Vorige', next: 'Volgende', play: 'Afspelen', pause: 'Pauze', louder: 'Harder', quieter: 'Zachter', queue: 'Wachtrij', close: 'Sluiten', trackOf: 'Titel {n} van {t}', shuffle: 'Willekeurig', repeat: 'Herhalen', box: 'Box', phone: 'Telefoon' },
  da: { title: 'Telefon', idle: 'Forbundet – afspiller ikke noget', playing: 'Afspiller', prev: 'Forrige', next: 'Næste', play: 'Afspil', pause: 'Pause', louder: 'Højere', quieter: 'Lavere', queue: 'Kø', close: 'Luk', trackOf: 'Nummer {n} af {t}', shuffle: 'Bland', repeat: 'Gentag', box: 'Boks', phone: 'Telefon' },
  nb: { title: 'Telefon', idle: 'Tilkoblet – spiller ikke noe', playing: 'Spiller', prev: 'Forrige', next: 'Neste', play: 'Spill', pause: 'Pause', louder: 'Høyere', quieter: 'Lavere', queue: 'Kø', close: 'Lukk', trackOf: 'Spor {n} av {t}', shuffle: 'Tilfeldig', repeat: 'Gjenta', box: 'Boks', phone: 'Telefon' },
  fi: { title: 'Puhelin', idle: 'Yhdistetty – ei toista mitään', playing: 'Toistaa', prev: 'Edellinen', next: 'Seuraava', play: 'Toista', pause: 'Tauko', louder: 'Kovemmalle', quieter: 'Hiljemmalle', queue: 'Jono', close: 'Sulje', trackOf: 'Kappale {n} / {t}', shuffle: 'Sekoita', repeat: 'Toista uudelleen', box: 'Laatikko', phone: 'Puhelin' },
  pl: { title: 'Telefon', idle: 'Połączony – nic nie odtwarza', playing: 'Odtwarza', prev: 'Wstecz', next: 'Dalej', play: 'Odtwarzaj', pause: 'Pauza', louder: 'Głośniej', quieter: 'Ciszej', queue: 'Kolejka', close: 'Zamknij', trackOf: 'Utwór {n} z {t}', shuffle: 'Losowo', repeat: 'Powtarzaj', box: 'Box', phone: 'Telefon' },
  pt: { title: 'Telemóvel', idle: 'Ligado – não reproduz nada', playing: 'A reproduzir', prev: 'Anterior', next: 'Seguinte', play: 'Reproduzir', pause: 'Pausa', louder: 'Mais alto', quieter: 'Mais baixo', queue: 'Fila', close: 'Fechar', trackOf: 'Faixa {n} de {t}', shuffle: 'Aleatório', repeat: 'Repetir', box: 'Caixa', phone: 'Telemóvel' },
  tr: { title: 'Telefon', idle: 'Bağlı – bir şey çalmıyor', playing: 'Çalıyor', prev: 'Önceki', next: 'Sonraki', play: 'Oynat', pause: 'Duraklat', louder: 'Daha yüksek', quieter: 'Daha kısık', queue: 'Sıra', close: 'Kapat', trackOf: 'Parça {n} / {t}', shuffle: 'Karışık', repeat: 'Tekrarla', box: 'Kutu', phone: 'Telefon' },
  uk: { title: 'Телефон', idle: 'З’єднано – нічого не грає', playing: 'Грає', prev: 'Назад', next: 'Далі', play: 'Відтворити', pause: 'Пауза', louder: 'Гучніше', quieter: 'Тихіше', queue: 'Черга', close: 'Закрити', trackOf: 'Трек {n} з {t}', shuffle: 'Перемішати', repeat: 'Повторити', box: 'Бокс', phone: 'Телефон' },
  ru: { title: 'Телефон', idle: 'Подключён – ничего не играет', playing: 'Играет', prev: 'Назад', next: 'Далее', play: 'Воспроизвести', pause: 'Пауза', louder: 'Громче', quieter: 'Тише', queue: 'Очередь', close: 'Закрыть', trackOf: 'Трек {n} из {t}', shuffle: 'Вперемешку', repeat: 'Повтор', box: 'Бокс', phone: 'Телефон' },
  cs: { title: 'Telefon', idle: 'Připojeno – nic nehraje', playing: 'Hraje', prev: 'Zpět', next: 'Další', play: 'Přehrát', pause: 'Pauza', louder: 'Hlasitěji', quieter: 'Tišeji', queue: 'Fronta', close: 'Zavřít', trackOf: 'Skladba {n} z {t}', shuffle: 'Náhodně', repeat: 'Opakovat', box: 'Box', phone: 'Telefon' },
  el: { title: 'Κινητό', idle: 'Συνδεδεμένο – δεν παίζει τίποτα', playing: 'Παίζει', prev: 'Προηγούμενο', next: 'Επόμενο', play: 'Αναπαραγωγή', pause: 'Παύση', louder: 'Πιο δυνατά', quieter: 'Πιο σιγά', queue: 'Ουρά', close: 'Κλείσιμο', trackOf: 'Κομμάτι {n} από {t}', shuffle: 'Τυχαία', repeat: 'Επανάληψη', box: 'Box', phone: 'Κινητό' },
}

export function textsFor(lang) {
  return TEXTS[String(lang ?? '').slice(0, 2).toLowerCase()] ?? TEXTS.en
}

/** The line under the name: artist and title, else the state. */
export function nowLine(state, tx) {
  if (state?.title) return state.artist ? `${state.artist} – ${state.title}` : state.title
  return state?.playing ? tx.playing : tx.idle
}

/** "3:05" for a time in ms ('' when it is not known). */
export function clockText(ms) {
  if (!(ms >= 0)) return ''
  const total = Math.floor(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

/** Where the position is now: the answer is a second or two old, and a playing track goes on meanwhile (never past its end). */
export function positionNow(state, age) {
  if (!(state?.position >= 0)) return -1
  const ms = state.position + (state.playing ? Math.max(0, age) : 0)
  return state.duration > 0 ? Math.min(ms, state.duration) : ms
}

/** The text of the queue button under the cover: "3 / 12" (just the count when the playing track is not in the list). */
export function queueCount(queue) {
  const total = queue?.items?.length ?? 0
  if (!total) return ''
  return queue.current >= 0 ? `${queue.current + 1} / ${total}` : String(total)
}

/**
 * The volume line: the box's own volume (what the other pages show) and - when the phone has a slider of its own that differs -
 * the phone's, which counts on top of it ("Box 83 % · Handy 48 %"). '' when nothing is known.
 */
export function volumeText(state, tx) {
  const box = Number(state?.boxVolume)
  const phone = Number(state?.volume)
  const boxPart = box >= 0 ? `${box} %` : ''
  if (!(phone >= 0) || phone === box) return boxPart || (phone >= 0 ? `${phone} %` : '')
  return boxPart ? `${tx.box} ${boxPart} · ${tx.phone} ${phone} %` : `${tx.phone} ${phone} %`
}

/** What the phone says (BlueZ's words) as the player page's: shuffle on or off, repeat 'off' | 'all' | 'one'. */
export function shuffleOn(state) {
  return !!state?.shuffle && state.shuffle !== 'off'
}
export function repeatMode(state) {
  const mode = state?.repeat
  return mode === 'singletrack' ? 'one' : mode === 'alltracks' || mode === 'group' ? 'all' : 'off'
}

export function activate(api) {
  let state = { connected: false }
  let stateAt = 0
  let language = ''
  let queue = { available: false, items: [], current: -1 }
  let queueFor = ''
  let queueAt = 0
  let queueBusy = false
  let queueMisses = 0

  const loadLanguage = async () => {
    try {
      const config = await (await fetch(`${api.apiUrl}/config`)).json()
      language = typeof config?.displayLanguage === 'string' ? config.displayLanguage : ''
    } catch {
      // (the last language stays)
    }
  }

  // The pages of this tab that are open (the player, the queue): while one is, the box keeps the volumes of box and phone together.
  let pagesOpen = 0
  const openPage = (page) =>
    api.overlay.open({
      ...page,
      mount(content) {
        pagesOpen++
        const cleanup = page.mount(content)
        return () => {
          pagesOpen = Math.max(0, pagesOpen - 1)
          if (typeof cleanup === 'function') cleanup()
        }
      },
    })

  // (a key is answered at once: the state is asked for again right after it, so that the page shows what it did)
  const post = (body) => {
    void fetch(`${api.apiUrl}/ext/${api.id}/key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(() => setTimeout(() => void pollNow(), 150))
      .catch(() => undefined)
  }
  const key = (name) => post({ key: name })

  // The queue is asked again when the track changes, else every ten seconds (and `force` asks at once).
  const refreshQueue = async (force) => {
    const at = `${state.title}|${state.artist}`
    if (queueBusy || (!force && at === queueFor && Date.now() - queueAt < 10000)) return
    queueBusy = true
    try {
      const next = await api.fetchApi('/queue')
      // (a look that finds nothing while the track changes is not believed at once: the list stays for two more looks)
      if (next && (next.available || !queue.available || ++queueMisses >= 3)) {
        queue = next
        if (next.available) queueMisses = 0
      }
      queueFor = at
      queueAt = Date.now()
    } finally {
      queueBusy = false
    }
  }
  const hasQueue = () => queue.available && queue.items.length > 0

  const PREV = '<path d="M6 6h2v12H6zM9.5 12 18 18V6z"/>'
  const NEXT = '<path d="M16 6h2v12h-2zM6 18l8.5-6L6 6z"/>'
  const PLAY = '<path d="M8 5v14l11-7z"/>'
  const PAUSE = '<path d="M6 5h4v14H6zM14 5h4v14h-4z"/>'
  const MINUS = '<path d="M5 11h14v2H5z"/>'
  const PLUS = '<path d="M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6z"/>'
  const CLOSE = '<path d="M6.4 5 12 10.6 17.6 5 19 6.4 13.4 12 19 17.6 17.6 19 12 13.4 6.4 19 5 17.6 10.6 12 5 6.4z"/>'
  // the phone of icon.svg, for a cover that is not there: half the size of the cover, in a quiet colour
  const PHONE_GLYPH = '<svg viewBox="0 0 128 128" style="width:52%;height:52%" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="M38 0h52a10 10 0 0 1 10 10v108a10 10 0 0 1-10 10H38a10 10 0 0 1-10-10V10A10 10 0 0 1 38 0zM35 16v82h58V16zM52 6a2 2 0 0 0 0 4h24a2 2 0 0 0 0-4zM64.5 107a6 6 0 1 0 0 12 6 6 0 1 0 0-12z"/></svg>'
  const NO_COVER = 'display:flex;align-items:center;justify-content:center;color:var(--km-lavender,rgba(255,255,255,.6));background:var(--km-night-4,#2b2b2b)'
  const icon = (path, size) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor" aria-hidden="true">${path}</svg>`
  // (the "list" sign of the player's track button)
  const LIST = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>'

  /** Puts the picture and, behind it, the phone symbol into `cover`; returns `draw`, which sets the picture from the state. */
  function fillCover(cover) {
    const picture = document.createElement('img')
    picture.alt = ''
    picture.draggable = false
    picture.style.cssText = 'width:100%;height:100%;object-fit:cover;display:none'
    const placeholder = document.createElement('div')
    placeholder.style.cssText = 'width:100%;height:100%;display:flex;align-items:center;justify-content:center'
    placeholder.innerHTML = PHONE_GLYPH
    cover.append(picture, placeholder)
    // (a picture that does not load - no internet, gone - stays the phone symbol: `draw` runs every second and would show the broken one again)
    let failed = ''
    picture.addEventListener('error', () => {
      failed = picture.getAttribute('src') ?? ''
      picture.style.display = 'none'
      placeholder.style.display = 'flex'
    })
    return () => {
      const has = !!state.cover && state.cover !== failed
      if (has && picture.getAttribute('src') !== state.cover) picture.src = state.cover
      picture.style.display = has ? '' : 'none'
      placeholder.style.display = has ? 'none' : 'flex'
    }
  }

  /** The cover (the album's picture, else a phone on a coloured ground); `draw` sets the picture from the state. */
  function makeCover() {
    const cover = document.createElement('div')
    cover.style.cssText = 'position:relative;width:100%;height:100%;border-radius:10px;overflow:hidden;box-shadow:0 6px 24px rgba(0,0,0,.45);' + NO_COVER
    return { cover, draw: fillCover(cover) }
  }

  async function openPlain() {
    await loadLanguage()
    const tx = textsFor(language)
    openPage({
      title: tx.title,
      mount(content) {
        const box = document.createElement('div')
        box.style.cssText = 'position:absolute;inset:0;display:flex;gap:36px;align-items:center;justify-content:center;padding:8px 24px 16px;font-family:var(--ion-font-family,inherit);overflow:hidden'

        // the cover with the queue button on its bottom edge (like the track button of the player); the room below is for the half of the button
        const coverBox = document.createElement('div')
        coverBox.style.cssText = 'position:relative;flex:none;height:min(calc(100% - 28px),380px);aspect-ratio:1'
        const { cover, draw: drawCover } = makeCover()
        const handle = document.createElement('button')
        handle.type = 'button'
        handle.setAttribute('aria-label', tx.queue)
        handle.style.cssText = 'position:absolute;left:50%;bottom:-24px;transform:translateX(-50%);width:160px;height:48px;border-radius:24px;border:0;padding:0;background:var(--ion-color-primary,#2dd6c7);color:var(--ion-color-primary-contrast,#000);box-shadow:0 4px 12px rgba(0,0,0,.45);display:none;align-items:center;justify-content:center;gap:8px;font:inherit;font-size:20px;font-weight:700;cursor:pointer;-webkit-tap-highlight-color:transparent'
        handle.addEventListener('click', () => void openQueuePlain())
        coverBox.append(cover, handle)

        // the middle: name, title, progress, keys, volume
        const middle = document.createElement('div')
        middle.style.cssText = 'flex:1 1 320px;min-width:260px;max-width:520px;display:flex;flex-direction:column;align-items:center;gap:14px;text-align:center'
        const device = document.createElement('div')
        device.style.cssText = 'font-size:18px;opacity:.7'
        const titleLine = document.createElement('div')
        titleLine.style.cssText = 'font-weight:700;font-size:28px;line-height:1.15;max-width:100%;overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical'
        const artistLine = document.createElement('div')
        artistLine.style.cssText = 'font-size:20px;opacity:.85;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap'

        const progress = document.createElement('div')
        progress.style.cssText = 'width:100%;display:flex;align-items:center;gap:10px;font-size:15px;font-variant-numeric:tabular-nums;opacity:.85'
        const elapsed = document.createElement('span')
        const track = document.createElement('div')
        track.style.cssText = 'flex:1;height:6px;border-radius:3px;background:rgba(255,255,255,.25);overflow:hidden'
        const bar = document.createElement('div')
        bar.style.cssText = 'height:100%;width:0;background:currentColor;border-radius:3px'
        track.append(bar)
        const total = document.createElement('span')
        progress.append(elapsed, track, total)

        const button = (label, path, onTap, size) => {
          const b = document.createElement('button')
          b.type = 'button'
          b.setAttribute('aria-label', label)
          b.style.cssText = `width:${size}px;height:${size}px;border-radius:50%;border:2px solid currentColor;background:transparent;color:inherit;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer`
          b.innerHTML = icon(path, size / 2)
          b.addEventListener('click', onTap)
          return b
        }
        const keys = document.createElement('div')
        keys.style.cssText = 'display:flex;gap:26px;align-items:center'
        const toggle = button(tx.play, PLAY, () => key(state.playing ? 'pause' : 'play'), 84)
        keys.append(button(tx.prev, PREV, () => key('prev'), 62), toggle, button(tx.next, NEXT, () => key('next'), 62))

        // the volume of the box (the phone's sound goes through the same speaker as everything the box plays)
        const volume = document.createElement('div')
        volume.style.cssText = 'display:flex;gap:18px;align-items:center'
        const level = document.createElement('div')
        level.style.cssText = 'min-width:64px;text-align:center;font-size:20px;font-variant-numeric:tabular-nums'
        volume.append(button(tx.quieter, MINUS, () => key('voldown'), 48), level, button(tx.louder, PLUS, () => key('volup'), 48))
        // shuffle and repeat (only what the phone offers); on while they are on
        const modes = document.createElement('div')
        modes.style.cssText = 'display:flex;gap:26px;align-items:center'
        const modeButton = (label, tap) => {
          const b = document.createElement('button')
          b.type = 'button'
          b.setAttribute('aria-label', label)
          b.style.cssText = 'width:48px;height:48px;border-radius:50%;border:2px solid currentColor;background:transparent;color:inherit;display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer'
          b.addEventListener('click', tap)
          return b
        }
        const shuffleBtn = modeButton(tx.shuffle, () => key('shuffle'))
        const repeatBtn = modeButton(tx.repeat, () => key('repeat'))
        modes.append(shuffleBtn, repeatBtn)
        middle.append(device, titleLine, artistLine, progress, keys, volume, modes)

        box.append(coverBox, middle)
        content.append(box)

        let shownCount = ''
        const draw = () => {
          device.textContent = state.name || tx.title
          titleLine.textContent = state.title || nowLine(state, tx)
          artistLine.textContent = state.title ? [state.artist, state.album].filter(Boolean).join(' · ') : ''
          toggle.innerHTML = icon(state.playing ? PAUSE : PLAY, 42)
          toggle.setAttribute('aria-label', state.playing ? tx.pause : tx.play)
          level.textContent = volumeText(state, tx)
          // (the modes: hidden when the phone has none, filled while on)
          const lined = (svg) => svg.replace('<svg ', '<svg width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.400" stroke-linecap="round" stroke-linejoin="round" ')
          shuffleBtn.style.display = state.shuffle ? 'flex' : 'none'
          repeatBtn.style.display = state.repeat ? 'flex' : 'none'
          shuffleBtn.style.background = shuffleOn(state) ? 'rgba(255,255,255,.3)' : 'transparent'
          repeatBtn.style.background = repeatMode(state) !== 'off' ? 'rgba(255,255,255,.3)' : 'transparent'
          shuffleBtn.innerHTML = lined(shuffleIcon)
          repeatBtn.innerHTML = lined(repeatIcon(repeatMode(state) === 'one'))
          drawCover()

          const count = hasQueue() ? queueCount(queue) : ''
          if (count !== shownCount) {
            shownCount = count
            handle.style.display = count ? 'flex' : 'none'
            handle.innerHTML = count ? `${LIST}<span>${count}</span>` : ''
          }

          const at = positionNow(state, Date.now() - stateAt)
          elapsed.textContent = clockText(at)
          total.textContent = clockText(state.duration)
          bar.style.width = at >= 0 && state.duration > 0 ? `${Math.min(100, (at / state.duration) * 100)}%` : '0'
          progress.style.visibility = at >= 0 ? 'visible' : 'hidden'
        }
        draw()
        void refreshQueue()
        const timer = setInterval(() => {
          draw()
          void refreshQueue()
          // (the phone went away: the page closes with its tab)
          if (!state.connected) api.overlay.close()
        }, 500)
        return () => {
          clearInterval(timer)
          box.remove()
        }
      },
    })
  }

  // The queue as a window of its own, built like the track list of an album: the cover and "Close" on the left, the titles as rows
  // on the right (number or play sign, title, artist); the playing one in the accent colour. A tap plays a track on the phone.
  async function openQueuePlain() {
    await refreshQueue(true)
    const tx = textsFor(language)
    openPage({
      title: tx.queue,
      mount(content) {
        const wrap = document.createElement('div')
        wrap.style.cssText = 'position:absolute;inset:0 16px 16px;display:flex;border-radius:28px;background:#161616;overflow:hidden;font-family:var(--ion-font-family,inherit);color:#f2f2f2'

        const side = document.createElement('div')
        side.style.cssText = 'flex:0 0 200px;padding:20px;box-sizing:border-box;display:flex;flex-direction:column;gap:14px'
        const { cover, draw: drawCover } = makeCover()
        cover.style.cssText += ';flex:none;width:160px;height:160px;border-radius:20px;box-shadow:none'
        const closeButton = document.createElement('button')
        closeButton.type = 'button'
        closeButton.style.cssText = 'width:160px;height:64px;border:0;border-radius:32px;background:var(--ion-color-primary,#2dd6c7);color:var(--ion-color-primary-contrast,#000);font:inherit;font-size:20px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:8px;cursor:pointer'
        closeButton.innerHTML = `${icon(CLOSE, 26)}<span>${tx.close}</span>`
        // (back to the player page of the phone)
        closeButton.addEventListener('click', () => void openPlain())
        side.append(cover, closeButton)

        const list = document.createElement('div')
        list.style.cssText = 'flex:1 1 auto;min-width:0;overflow-y:auto;scrollbar-width:none;padding:16px 16px 16px 0;touch-action:pan-y'
        wrap.append(side, list)
        content.append(wrap)
        drawCover()

        let shown = ''
        const drawList = () => {
          const next = JSON.stringify([queue.items, queue.current])
          if (next === shown) return
          shown = next
          list.replaceChildren()
          queue.items.forEach((item, index) => {
            const current = index === queue.current
            const row = document.createElement('button')
            row.type = 'button'
            row.style.cssText = `display:flex;align-items:center;gap:14px;width:100%;min-height:64px;margin:0 0 6px;padding:8px 10px;box-sizing:border-box;border:0;border-radius:20px;text-align:left;font:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent;background:${current ? 'var(--ion-color-primary,#2dd6c7)' : '#262626'};color:${current ? 'var(--ion-color-primary-contrast,#000)' : '#f2f2f2'}`
            const number = document.createElement('div')
            number.style.cssText = `flex:none;display:flex;align-items:center;justify-content:center;width:44px;height:44px;border-radius:22px;background:${current ? 'rgba(0,0,0,.18)' : 'rgba(255,255,255,.1)'};font-size:18px;font-weight:600`
            if (current) number.innerHTML = icon(PLAY, 22)
            else number.textContent = String(index + 1)
            const text = document.createElement('div')
            text.style.cssText = 'flex:1;min-width:0'
            const name = document.createElement('div')
            name.style.cssText = 'font-size:20px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'
            name.textContent = item.title
            text.append(name)
            if (item.artist) {
              const artist = document.createElement('div')
              artist.style.cssText = 'font-size:14px;opacity:.7;white-space:nowrap;overflow:hidden;text-overflow:ellipsis'
              artist.textContent = item.artist
              text.append(artist)
            }
            row.append(number, text)
            row.addEventListener('click', () => {
              post({ item: item.path })
              void openPlain()
            })
            list.append(row)
          })
          // (the playing track is brought into view)
          const at = list.children[queue.current]
          if (at) at.scrollIntoView({ block: 'center' })
        }
        drawList()
        const timer = setInterval(() => {
          drawCover()
          void refreshQueue().then(drawList)
          // (the phone went away: the page closes with its tab)
          if (!state.connected) api.overlay.close()
        }, 1000)
        return () => {
          clearInterval(timer)
          wrap.remove()
        }
      },
    })
  }

  // ---- the same pages in the look of the player page (the round-2 themes: every km theme and coverflow) --------------------------------
  // They use the classes of the theme's own stylesheet (kp-*, kt-*, km-bar), so they look like the page of any album - and when an
  // extension gives the player page its own controls (the media control), the round knob is there too.
  const round = () => document.body.classList.contains('km') || document.body.classList.contains('cf')
  const open = () => (round() ? openRound() : openPlain())
  const openQueue = () => (round() ? openQueueRound() : openQueuePlain())

  // (the icons of the shuffle and repeat buttons; the repeat of one track has a 1 in it)
  const SHUFFLE_PATH = '<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>'
  const repeatIcon = (one) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17 1l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14M7 23l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/>${one ? '<path d="M11 10h1.500v5" stroke-width="2"/>' : ''}</svg>`
  const shuffleIcon = `<svg viewBox="0 0 24 24" aria-hidden="true">${SHUFFLE_PATH}</svg>`
  const BACK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5.5L8.5 12l6.5 6.5"/></svg>'
  const SPEAKER = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path fill="currentColor" d="M3 9.2h3.6L11.2 5v14l-4.6-4.2H3z"/><path d="M15 9.5a4 4 0 0 1 0 5M17.5 7a7.500 7.500 0 0 1 0 10"/></svg>'
  const solid = (inner, size) => `<svg class="kp-solid" viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true">${inner}</svg>`
  const SOLID_PLAY = '<path d="M7 4.5v15l12.500-7.500z"/>'
  const SOLID_PAUSE = '<rect x="6" y="5" width="4.200" height="14" rx="1.200"/><rect x="13.800" y="5" width="4.200" height="14" rx="1.200"/>'
  const SOLID_PREV = '<rect x="5" y="5" width="2.800" height="14" rx="1"/><path d="M19 5v14L8.500 12z"/>'
  const SOLID_NEXT = '<rect x="16.200" y="5" width="2.800" height="14" rx="1"/><path d="M5 5v14l10.500-7z"/>'
  const VOL_DOWN = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M3 9.2h3.6L11.2 5v14l-4.6-4.2H3z"/><path d="M14.500 12h6"/></svg>'
  const VOL_UP = '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="fill" d="M3 9.2h3.6L11.2 5v14l-4.6-4.2H3z"/><path d="M14.500 12h6M17.500 9v6"/></svg>'

  /** What the media control (or any controls of an extension) is told about the phone - the player page's `PlayerControlsState`. */
  const controlsState = () => {
    const at = positionNow(state, Date.now() - stateAt)
    return {
      playing: !!state.playing,
      progress: at >= 0 && state.duration > 0 ? Math.min(100, (at / state.duration) * 100) : 0,
      live: false,
      canSkip: true,
      // (AVRCP has no place to jump to; the winding keys (`wind` below, `ff` / `rew`) are not offered: the phone apps tried ignore them)
      canSeek: false,
      smooth: false,
      position: clockText(at),
      duration: clockText(state.duration),
      shuffle: shuffleOn(state),
      canShuffle: !!state.shuffle,
      repeat: repeatMode(state),
      canRepeat: !!state.repeat,
    }
  }
  let winding = ''
  const controlsHandle = () => {
    const listeners = new Set()
    const none = () => undefined
    return {
      listeners,
      handle: {
        state: controlsState,
        onState: (fn) => {
          listeners.add(fn)
          return () => listeners.delete(fn)
        },
        playPause: () => key(state.playing ? 'pause' : 'play'),
        volUp: () => key('volup'),
        volDown: () => key('voldown'),
        prev: () => key('prev'),
        next: () => key('next'),
        toggleShuffle: () => key('shuffle'),
        cycleRepeat: () => key('repeat'),
        // (said every half second: the key goes down when the mode starts or changes, and up with '0')
        wind: (mode) => {
          const next = mode === '0' ? '' : mode.startsWith('b') ? 'rew' : 'ff'
          if (next === winding) return
          winding = next
          key(next || 'windstop')
        },
        scrub: none,
        seekTo: none,
      },
    }
  }

  /** The header of the player page: the round back button, album (or show) and title, the volume of the box. Returns what draws it anew. */
  function roundHeader(content, tx, onBack) {
    // (the overlay's own back arrow gives way to the one of the theme)
    const own = content.parentElement?.firstElementChild
    if (own && own !== content) own.style.display = 'none'
    const bar = document.createElement('div')
    bar.className = 'km-bar km-bar-player'
    const back = document.createElement('button')
    back.type = 'button'
    back.className = 'km-hbtn'
    back.setAttribute('aria-label', tx.close)
    back.innerHTML = BACK
    back.addEventListener('click', onBack)
    const titles = document.createElement('div')
    titles.className = 'km-htitle kp-titles'
    const t1 = document.createElement('span')
    t1.className = 'kp-t1'
    const t2 = document.createElement('span')
    t2.className = 'kp-t2'
    titles.append(t1, t2)
    const level = document.createElement('div')
    level.style.cssText = 'flex:none;display:flex;align-items:center;gap:6px;font-size:20px;font-weight:600;color:var(--km-on-band);font-variant-numeric:tabular-nums'
    bar.append(back, titles, level)
    return {
      bar,
      draw() {
        // (the album, as on any album's page - a show or a podcast has none: its name stands there)
        t1.textContent = state.album || state.artist || state.name || tx.title
        t2.textContent = state.title && (state.album || state.artist) ? state.title : state.title ? '' : nowLine(state, tx)
        const volumeLine = volumeText(state, tx)
        level.innerHTML = volumeLine ? `${SPEAKER}<span>${volumeLine}</span>` : ''
      },
    }
  }

  /** The cover with a phone on a coloured ground when there is no picture; `draw` follows the state. */
  function roundCover(className) {
    const cover = document.createElement('div')
    cover.className = className
    cover.style.cssText = NO_COVER
    return { cover, draw: fillCover(cover) }
  }

  async function openRound() {
    await loadLanguage()
    const tx = textsFor(language)
    openPage({
      title: tx.title,
      flush: true,
      mount(content) {
        const shell = document.createElement('div')
        shell.className = 'km-r2'
        shell.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden'
        const header = roundHeader(content, tx, () => api.overlay.close())
        const page = document.createElement('div')
        page.className = 'player-content'
        page.style.cssText = 'flex:1;min-height:0;position:relative'
        const kp = document.createElement('div')
        kp.className = 'kp'
        const { cover, draw: drawCover } = roundCover('kp-cover')
        const handle = document.createElement('button')
        handle.type = 'button'
        handle.className = 'kp-tbtn'
        handle.style.display = 'none'
        handle.addEventListener('click', () => void openQueue())
        const panel = document.createElement('div')
        panel.className = 'kp-panel'
        kp.append(cover, handle, panel)

        // the controls: the round knob of the media control when there is one, else the buttons of the player page
        const { handle: controls, listeners } = controlsHandle()
        const ext = document.createElement('div')
        ext.className = 'kp-ctrl kp-ctrl-ext'
        const extHost = document.createElement('div')
        extHost.className = 'kp-ext-host'
        ext.append(extHost)
        kp.append(ext)
        const undoKnob = typeof api.player?.mountControls === 'function' ? api.player.mountControls(extHost, controls) : null
        let draw
        if (undoKnob) {
          draw = () => undefined
        } else {
          ext.remove()
          const ctrl = document.createElement('div')
          ctrl.className = 'kp-ctrl'
          const time = document.createElement('div')
          time.className = 'kp-time'
          const trackBar = document.createElement('div')
          trackBar.style.cssText = 'height:32px;display:flex;align-items:center'
          const rail = document.createElement('div')
          rail.style.cssText = 'width:100%;height:12px;border-radius:6px;background:var(--km-night-3,rgba(255,255,255,.2));overflow:hidden'
          const fill = document.createElement('div')
          fill.style.cssText = 'height:100%;width:0;border-radius:6px;background:var(--km-apricot,#f4a261)'
          rail.append(fill)
          trackBar.append(rail)
          const times = document.createElement('div')
          times.className = 'km-times'
          const elapsed = document.createElement('span')
          const total = document.createElement('span')
          times.append(elapsed, total)
          time.append(trackBar, times)
          const round2 = (cls, label, inner, tap) => {
            const b = document.createElement('button')
            b.type = 'button'
            b.className = `kp-btn ${cls}`
            b.setAttribute('aria-label', label)
            b.innerHTML = inner
            b.addEventListener('click', tap)
            return b
          }
          const main = document.createElement('div')
          main.className = 'kp-row kp-row-main'
          const toggle = round2('kp-play', tx.play, solid(SOLID_PLAY, 46), () => controls.playPause())
          main.append(round2('kp-vol-btn', tx.quieter, VOL_DOWN, () => controls.volDown()), toggle, round2('kp-vol-btn', tx.louder, VOL_UP, () => controls.volUp()))
          const skip = document.createElement('div')
          skip.className = 'kp-row kp-row-skip'
          skip.append(round2('kp-skip', tx.prev, solid(SOLID_PREV, 30), () => controls.prev()), round2('kp-skip', tx.next, solid(SOLID_NEXT, 30), () => controls.next()))
          // shuffle and repeat, as the player's row of the small buttons (only what the phone offers)
          const modes = document.createElement('div')
          modes.className = 'kp-row kp-row-seek'
          const shuffleButton = round2('kp-seek', tx.shuffle, shuffleIcon, () => controls.toggleShuffle())
          const repeatButton = round2('kp-seek', tx.repeat, repeatIcon(false), () => controls.cycleRepeat())
          modes.append(shuffleButton, repeatButton)
          ctrl.append(time, main, skip, modes)
          kp.append(ctrl)
          draw = () => {
            const now = controlsState()
            fill.style.width = `${now.progress}%`
            elapsed.textContent = now.position
            total.textContent = now.duration
            time.style.visibility = now.position ? 'visible' : 'hidden'
            toggle.innerHTML = solid(state.playing ? SOLID_PAUSE : SOLID_PLAY, 46)
            toggle.setAttribute('aria-label', state.playing ? tx.pause : tx.play)
            shuffleButton.style.display = now.canShuffle ? '' : 'none'
            repeatButton.style.display = now.canRepeat ? '' : 'none'
            shuffleButton.classList.toggle('kp-on', now.shuffle)
            repeatButton.classList.toggle('kp-on', now.repeat !== 'off')
            const icon1 = repeatIcon(now.repeat === 'one')
            if (repeatButton.dataset.mode !== now.repeat) {
              repeatButton.dataset.mode = now.repeat
              repeatButton.innerHTML = icon1
            }
          }
        }
        page.append(kp)
        shell.append(header.bar, page)
        content.append(shell)

        let shownCount = ''
        const tick = () => {
          header.draw()
          drawCover()
          draw()
          for (const fn of listeners) fn(controlsState())
          const count = hasQueue() ? queueCount(queue) : ''
          if (count !== shownCount) {
            shownCount = count
            handle.style.display = count ? '' : 'none'
            handle.innerHTML = count ? `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg><span class="kp-tcount">${count}</span>` : ''
          }
        }
        tick()
        void refreshQueue()
        const timer = setInterval(() => {
          tick()
          void refreshQueue()
          // (the phone went away: the page closes with its tab)
          if (!state.connected) api.overlay.close()
        }, 500)
        return () => {
          clearInterval(timer)
          undoKnob?.()
          shell.remove()
        }
      },
    })
  }

  // The queue as the track list of the player page: the cover and "Close" on the left, a row for each title, a pager on the right.
  async function openQueueRound() {
    await refreshQueue(true)
    const tx = textsFor(language)
    openPage({
      title: tx.queue,
      flush: true,
      mount(content) {
        const shell = document.createElement('div')
        shell.className = 'km-r2'
        shell.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column;overflow:hidden'
        const header = roundHeader(content, tx, () => void openRound())
        const page = document.createElement('div')
        page.className = 'player-content'
        page.style.cssText = 'flex:1;min-height:0;position:relative'
        const kt = document.createElement('div')
        kt.className = 'kt'

        const side = document.createElement('div')
        side.className = 'kt-side'
        const { cover, draw: drawCover } = roundCover('kt-cover')
        cover.style.overflow = 'hidden'
        const closeButton = document.createElement('button')
        closeButton.type = 'button'
        closeButton.className = 'kt-close'
        closeButton.innerHTML = `${icon(CLOSE, 24)}<span>${tx.close}</span>`
        closeButton.addEventListener('click', () => void openRound())
        side.append(cover, closeButton)

        const main = document.createElement('div')
        main.className = 'kt-main'
        const head = document.createElement('div')
        head.className = 'kt-head'
        const scroll = document.createElement('div')
        scroll.className = 'kt-scroll'
        main.append(head, scroll)

        const pager = document.createElement('div')
        pager.className = 'kt-pager'
        const pageButton = (direction, path) => {
          const b = document.createElement('button')
          b.type = 'button'
          b.className = 'kt-page'
          b.setAttribute('aria-label', direction < 0 ? 'up' : 'down')
          b.innerHTML = `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`
          // (a page less one row, so the row at the edge stays in sight)
          b.addEventListener('click', () => scroll.scrollBy({ top: direction * Math.max(66, scroll.clientHeight - 66), behavior: 'smooth' }))
          return b
        }
        pager.append(pageButton(-1, 'M6 15l6-6 6 6'), pageButton(1, 'M6 9l6 6 6-6'))
        kt.append(side, main, pager)
        page.append(kt)
        shell.append(header.bar, page)
        content.append(shell)

        let shown = ''
        const drawList = () => {
          const next = JSON.stringify([queue.items, queue.current])
          if (next === shown) return
          shown = next
          head.textContent = queue.current >= 0 ? tx.trackOf.replace('{n}', String(queue.current + 1)).replace('{t}', String(queue.items.length)) : ''
          scroll.replaceChildren()
          queue.items.forEach((item, index) => {
            const row = document.createElement('button')
            row.type = 'button'
            row.className = index === queue.current ? 'kt-row kt-on' : 'kt-row'
            const number = document.createElement('span')
            number.className = 'kt-num'
            if (index === queue.current) number.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">${PLAY}</svg>`
            else number.textContent = String(index + 1)
            const name = document.createElement('span')
            name.className = 'kt-name'
            name.textContent = item.title
            if (item.artist) {
              const small = document.createElement('small')
              small.textContent = item.artist
              name.append(small)
            }
            row.append(number, name)
            row.addEventListener('click', () => {
              post({ item: item.path })
              void openRound()
            })
            scroll.append(row)
          })
          // (the playing track is brought into view)
          scroll.querySelector('.kt-on')?.scrollIntoView({ block: 'center' })
        }
        header.draw()
        drawCover()
        drawList()
        const timer = setInterval(() => {
          header.draw()
          drawCover()
          void refreshQueue().then(drawList)
          // (the phone went away: the page closes with its tab)
          if (!state.connected) api.overlay.close()
        }, 1000)
        return () => {
          clearInterval(timer)
          shell.remove()
        }
      },
    })
  }

  api.tabs.set({ id: 'phone', src: api.url('icon.svg'), visible: false, onSelect: open })

  async function pollNow() {
    const next = await api.fetchApi(pagesOpen > 0 ? '/now?sync=1' : '/now')
    // (a server that does not answer for a moment: no change)
    if (!next) return
    const was = !!state.connected
    state = next
    stateAt = Date.now()
    if (was !== !!next.connected) api.tabs.set({ id: 'phone', src: api.url('icon.svg'), visible: !!next.connected, onSelect: open })
  }
  api.every(1000, pollNow)
}
