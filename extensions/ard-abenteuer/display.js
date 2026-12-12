// Hörspiel-Abenteuer, display part: a tab "Hörspiel-Abenteuer" beside the categories. A tap opens a page with the back arrow of the display
// and asks the API part to put a second browser window with the ARD's interactive audio plays (abenteuer.ard.de) on the area below the
// header. While the page is open it says "still here" every few seconds; leaving it (the back arrow) closes the window.

const TEXTS = {
  de: {
    title: 'Hörspiel-Abenteuer',
    opening: 'Das Hörspiel wird geöffnet …',
    failed: 'Das Hörspiel konnte nicht geöffnet werden.',
    gone: 'Das Fenster wurde geschlossen.',
  },
  en: {
    title: 'Audio adventures',
    opening: 'Opening the audio play …',
    failed: 'The audio play could not be opened.',
    gone: 'The window was closed.',
  },
  sv: {
    title: 'Ljudäventyr',
    opening: 'Öppnar ljudspelet …',
    failed: 'Ljudspelet kunde inte öppnas.',
    gone: 'Fönstret stängdes.',
  },
}

const ALIVE_EVERY_MS = 5000
const STATE_EVERY_MS = 60000
// (the window went away on its own: this many answers in a row before the page gives up on it)
const GONE_AFTER = 2

/** The texts for a language code ("de-DE" is "de"); German for one we do not have. */
export function textsFor(lang) {
  return TEXTS[String(lang ?? '').slice(0, 2).toLowerCase()] ?? TEXTS.de
}

/** The query that tells the API part where the window goes: the area of the page in screen pixels. */
export function windowQuery(rect, ratio, offset = { x: 0, y: 0 }) {
  const r = Number(ratio) > 0 ? Number(ratio) : 1
  const px = (v) => Math.max(0, Math.round(v * r))
  return `x=${px(rect.left + offset.x)}&y=${px(rect.top + offset.y)}&w=${px(rect.width)}&h=${px(rect.height)}&scale=${r}`
}

export function activate(api) {
  const t = textsFor(document.documentElement.lang)
  const tab = (visible) => api.tabs.set({ id: 'ard-abenteuer', src: api.url('icon.svg'), visible, onSelect: open })

  // (shown only where the window can open: a box with a screen and a Chromium)
  const refresh = async () => {
    const state = await api.fetchApi('/state')
    tab(state?.available === true)
  }

  function open() {
    api.overlay.open({
      title: t.title,
      mount(content) {
        const note = document.createElement('p')
        note.style.cssText = 'margin:0;padding:16px;text-align:center;font:600 18px/1.3 var(--ion-font-family, inherit)'
        note.textContent = t.opening
        content.append(note)

        let closed = false
        let timer = null
        let gone = 0
        const stop = () => {
          if (timer) clearInterval(timer)
          timer = null
        }

        // (laid out first: the area's place is only known once the page is in)
        requestAnimationFrame(() =>
          requestAnimationFrame(async () => {
            if (closed) return
            const rect = content.getBoundingClientRect()
            const offset = { x: window.screenX || 0, y: window.screenY || 0 }
            const answer = await api.fetchApi(`/open?${windowQuery(rect, window.devicePixelRatio, offset)}`)
            if (closed) return
            if (!answer?.ok) {
              note.textContent = t.failed
              return
            }
            timer = setInterval(async () => {
              const state = await api.fetchApi('/alive')
              if (closed) return
              gone = state?.open === true ? 0 : gone + 1
              if (gone >= GONE_AFTER) {
                stop()
                note.textContent = t.gone
              }
            }, ALIVE_EVERY_MS)
          }),
        )

        return () => {
          closed = true
          stop()
          api.fetchApi('/close')
        }
      },
    })
  }

  tab(false)
  refresh()
  api.every(STATE_EVERY_MS, refresh)
}
