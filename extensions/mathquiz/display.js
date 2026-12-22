// Display part of the math quiz (runs in the kiosk browser, ES module).
// A button in the header (also on the lock screen when the listening time is used up) and a tab open the quiz page:
// the question on the left, a number pad on the right. The server makes the questions and checks the answers.

const STAR = '★'

export function activate(api) {
  const base = `${api.apiUrl}/ext/${api.id}`
  const getJson = async (p) => {
    try {
      const r = await fetch(`${base}${p}`, { cache: 'no-store' })
      return r.ok ? await r.json() : null
    } catch {
      return null
    }
  }
  const postJson = async (p, body) => {
    try {
      const r = await fetch(`${base}${p}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      return r.ok ? await r.json() : null
    } catch {
      return null
    }
  }

  const el = (tag, css, text) => {
    const e = document.createElement(tag)
    if (css) e.style.cssText = css
    if (text !== undefined) e.textContent = text
    return e
  }

  const minutesText = (s) => {
    const m = Math.max(0, Math.round(Number(s) / 60))
    return m === 1 ? '1 Minute' : `${m} Minuten`
  }

  function openQuiz() {
    api.overlay.open({
      title: 'Rechen-Quiz',
      mount(content) {
        let closed = false
        let question = null
        let typed = ''
        let busy = false
        let nextTimer = null
        let tick = null // the countdown of the question's time

        // Every size is a multiple of --u, taken by the browser from the quiz area itself (container units, not the browser
        // window and not a measurement in JavaScript): 1 u is 1/100 of its width or 1/52 of its height, whichever is smaller.
        const u = (n) => `calc(var(--u) * ${n})`
        const frame = el('div', 'position:absolute;inset:0;container-type:size')
        const root = el('div', `position:absolute;inset:0;--u:min(1cqw, calc(100cqh / 52));display:flex;gap:${u(3)};padding:${u(2)} ${u(3)} ${u(3)};box-sizing:border-box;align-items:stretch;font-family:var(--ion-font-family,inherit)`)
        frame.append(root)
        const panel = `min-width:0;min-height:0;box-sizing:border-box;border-radius:${u(3)};background:rgba(0,0,0,.62);color:#fff`
        const left = el('div', `${panel};flex:1.25;display:flex;flex-direction:column;justify-content:safe center;gap:${u(2)};padding:${u(3)} ${u(4)};overflow:hidden`)
        // (flex:none everywhere: a line never gets squeezed under the next one)
        const info = el('div', `flex:none;font-weight:600;font-size:${u(3)};line-height:1.3;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis`)
        const qText = el('div', `flex:none;font-weight:800;font-size:${u(9)};line-height:1.15;white-space:nowrap;overflow:hidden`)
        const answer = el('div', `flex:none;font-weight:800;font-size:${u(7)};line-height:1.15;padding:${u(1)} ${u(3)};border-radius:${u(2)};background:rgba(255,255,255,.1);border:${u(0.5)} solid rgba(255,255,255,.25);letter-spacing:.05em;white-space:nowrap;overflow:hidden`)
        // the time left for this question: a bar that shrinks, with the seconds at its end (hidden without a time limit)
        const timeRow = el('div', `flex:none;display:flex;align-items:center;gap:${u(2)};visibility:hidden`)
        const timeTrack = el('div', `flex:1;height:${u(1.6)};border-radius:${u(1)};background:rgba(255,255,255,.15);overflow:hidden`)
        const timeBar = el('div', `height:100%;width:100%;border-radius:inherit;background:var(--ion-color-warning,#ffc409)`)
        const timeText = el('div', `flex:none;font-weight:700;font-size:${u(3.2)};line-height:1;min-width:${u(7)};text-align:right;font-variant-numeric:tabular-nums`)
        timeTrack.append(timeBar)
        timeRow.append(timeTrack, timeText)
        const feedback = el('div', `flex:none;font-weight:700;font-size:${u(3.6)};line-height:1.25;min-height:${u(4.5)}`)
        left.append(info, qText, timeRow, answer, feedback)

        const pad = el('div', `${panel};flex:1;display:grid;grid-template-columns:repeat(3,1fr);grid-auto-rows:1fr;gap:${u(1.6)};padding:${u(2)}`)
        const keyCss = `border:none;border-radius:${u(2)};font-weight:800;font-size:${u(6)};line-height:1;color:inherit;background:rgba(255,255,255,.18);font-family:inherit;touch-action:manipulation;min-height:0`
        const keys = ['7', '8', '9', '4', '5', '6', '1', '2', '3', '−', '0', '⌫']
        let minusKey = null
        for (const k of keys) {
          const b = el('button', keyCss, k)
          b.addEventListener('click', () => press(k))
          if (k === '−') minusKey = b
          pad.append(b)
        }
        const ok = el('button', `${keyCss};grid-column:1 / span 3;background:var(--ion-color-success,#2dd36f);color:#fff`, 'OK')
        ok.addEventListener('click', () => void submit())
        pad.append(ok)

        root.append(left, pad)
        content.append(frame)

        // the question as large as fits: 9 u, in steps down to 4 u when a long one is wider than its line
        // (clientWidth and scrollWidth are layout sizes: an opening animation of the page does not change them)
        const fitQuestion = () => {
          if (!qText.clientWidth) return
          let size = 9
          qText.style.fontSize = u(size)
          while (qText.scrollWidth > qText.clientWidth && size > 4) {
            size -= 0.5
            qText.style.fontSize = u(size)
          }
        }
        // again whenever the panel changes its size (it has none until the page is shown)
        const resize = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fitQuestion()) : null
        resize?.observe(left)
        document.fonts?.ready.then(() => !closed && fitQuestion())

        const stopTimer = () => {
          clearInterval(tick)
          tick = null
        }
        // counts down from the time the server gave the question; at 0 the question counts as wrong
        const startTimer = (seconds) => {
          stopTimer()
          if (!(seconds > 0)) {
            timeRow.style.visibility = 'hidden'
            return
          }
          const end = Date.now() + seconds * 1000
          timeRow.style.visibility = 'visible'
          const draw = () => {
            const left = Math.max(0, end - Date.now())
            timeBar.style.width = `${(left / (seconds * 1000)) * 100}%`
            timeBar.style.background = left <= 5000 ? 'var(--ion-color-danger,#eb445a)' : 'var(--ion-color-warning,#ffc409)'
            timeText.textContent = `${Math.ceil(left / 1000)} s`
            if (left === 0) {
              stopTimer()
              void submit(true)
            }
          }
          draw()
          tick = setInterval(draw, 100)
        }

        const showAnswer = () => {
          answer.textContent = typed === '' ? (question?.ask === 'x' ? 'x = ' : '?') : `${question?.ask === 'x' ? 'x = ' : ''}${typed}`
        }

        function press(k) {
          if (busy || !question) return
          if (k === '⌫') typed = typed.slice(0, -1)
          else if (k === '−') typed = typed.startsWith('-') ? typed.slice(1) : `-${typed}`
          else if (typed.replace('-', '').length < 6) typed += k
          showAnswer()
        }

        const showStatus = (s) => {
          if (!s) {
            info.textContent = ''
            return
          }
          const stars = STAR.repeat(Math.max(1, s.level - 5))
          // (the minutes first: on a narrow display the end of the line is cut off)
          info.textContent = s.limit ? `${s.earnedToday} von ${s.dailyMax} Min. · Stufe ${s.level} ${stars}` : `Stufe ${s.level} ${stars}`
        }
        // why there are no minutes now: shown in the feedback line while a new question waits for its answer
        const noteFor = (s) => {
          if (!s) return ''
          if (!s.limit) return 'Nur zum Spaß – es ist kein Hörzeit-Limit an.'
          if (s.blockedBy === 'quiet') return 'Ruhezeit – jetzt gibt es keine Minuten.'
          if (!s.canEarn) return 'Für heute hast du alle Minuten verdient!'
          return ''
        }

        async function next() {
          if (closed) return
          typed = ''
          feedback.textContent = ''
          feedback.style.color = ''
          const [q, s] = await Promise.all([getJson('/question'), getJson('/status')])
          if (closed) return
          showStatus(s)
          if (s && !s.open) {
            question = null
            startTimer(0)
            qText.textContent = 'Noch nicht …'
            fitQuestion()
            answer.textContent = ''
            feedback.textContent = `Das Quiz öffnet, wenn nur noch 10 Minuten Hörzeit übrig sind. Jetzt noch: ${minutesText(s.remainingSeconds)}.`
            return
          }
          if (!q) {
            question = null
            startTimer(0)
            qText.textContent = 'Hoppla!'
            feedback.textContent = 'Das Quiz ist gerade nicht erreichbar.'
            return
          }
          question = q
          minusKey.style.visibility = q.negative ? 'visible' : 'hidden'
          qText.textContent = `${q.text}${q.ask === 'x' ? '' : ' = ?'}`
          fitQuestion()
          showAnswer()
          feedback.style.color = ''
          feedback.textContent = noteFor(s)
          startTimer(q.seconds)
        }

        async function submit(timeUp = false) {
          if (busy || !question) return
          if (!timeUp && (typed === '' || typed === '-')) return
          busy = true
          stopTimer()
          const r = await postJson('/answer', timeUp ? { id: question.id, timedOut: true } : { id: question.id, answer: typed })
          busy = false
          if (closed) return
          if (!r) {
            feedback.textContent = 'Das hat nicht geklappt. Neue Aufgabe …'
          } else if (r.correct) {
            feedback.style.color = 'var(--ion-color-success,#2dd36f)'
            feedback.textContent = r.awarded > 0 ? `Richtig! +${r.awarded} ${r.awarded === 1 ? 'Minute' : 'Minuten'} Hörzeit` : 'Richtig, super!'
          } else {
            feedback.style.color = 'var(--ion-color-danger,#eb445a)'
            feedback.textContent = r.timedOut ? `Zeit um! Richtig ist ${r.solution}.` : `Leider nicht. Richtig ist ${r.solution}.`
          }
          showStatus(r?.status)
          question = null
          nextTimer = setTimeout(() => void next(), r?.correct ? 1300 : 2600)
        }

        void next()
        return () => {
          closed = true
          clearTimeout(nextTimer)
          stopTimer()
          resize?.disconnect()
        }
      },
    })
  }

  // the header: a small "1+2" badge, on every page with the status bar (the lock screen too)
  api.header.add({
    mount(host) {
      const b = el('button', 'border:2px solid currentColor;border-radius:8px;background:transparent;color:inherit;font-weight:800;font-size:15px;line-height:1;padding:3px 6px;white-space:nowrap', '1+2')
      b.setAttribute('aria-label', 'Rechen-Quiz')
      b.addEventListener('click', (e) => {
        e.stopPropagation()
        openQuiz()
      })
      host.append(b)
      return () => b.remove()
    },
  })

  api.tabs.set({ id: 'mathquiz', src: api.url('icon.svg'), visible: true, onSelect: openQuiz })
}
