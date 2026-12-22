// API part of the math quiz (runs in the box's server, CommonJS). Routes under /api/ext/mathquiz/…
// The server makes the questions and keeps their answers; the display only shows the text and sends what the child
// typed. A right answer adds minutes to today's listening time through the core's own POST /api/playtime/extend
// (today only: the bonus clears itself at the day's reset hour).
'use strict'

const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const logic = require('./logic')

const QUESTION_TTL_MS = 10 * 60 * 1000 // an open question expires after ten minutes (longer than the longest time limit)
const MIN_THINK_MS = 1500 // faster answers earn nothing (tapping through)
const MAX_OPEN = 20

/** Only the box's own display (the kiosk on the box itself) may answer: a phone in the network cannot earn time. */
function fromTheBox(req) {
  const ip = String(req.ip ?? '').replace(/^::ffff:/, '')
  return ip === '127.0.0.1' || ip === '::1'
}

exports.activate = (host) => {
  const earnedFile = path.join(host.dataDir, 'earned.json')
  const open = new Map() // id -> { answer, level, at }
  let level = null // the adaptive level of the user in place (a switch of the user restarts the server)
  let levelKey = ''

  // (host.settings() answers with a Promise: the core reads the file each time, with the manifest's defaults behind it)
  const settings = async () => logic.readSettings(await host.settings())

  const currentLevel = async () => {
    const s = await settings()
    const key = `${s.age}:${s.adapt}`
    if (!level || key !== levelKey) {
      level = logic.createLevel(s.age, s.adapt)
      levelKey = key
    }
    return level
  }
  host.onSettings?.(() => {
    level = null
  })

  const playtime = async () => {
    try {
      const response = await fetch(`${host.apiUrl}/api/playtime`, { signal: AbortSignal.timeout(4000) })
      return response.ok ? await response.json() : null
    } catch {
      return null
    }
  }
  const limitOn = (pt) => pt?.enabled === true && pt.playtime?.enabled === true
  // the logical day of the box (with its reset hour), else the calendar day
  const dayOf = (pt) => pt?.playtime?.date || new Date().toISOString().slice(0, 10)

  const readEarned = (day) => {
    try {
      const data = JSON.parse(fs.readFileSync(earnedFile, 'utf8'))
      return data.date === day && Number.isFinite(data.minutes) ? data.minutes : 0
    } catch {
      return 0
    }
  }
  const writeEarned = (day, minutes) => {
    // (the core does not create the data folder of an extension)
    fs.mkdirSync(host.dataDir, { recursive: true })
    const tmp = `${earnedFile}.tmp`
    fs.writeFileSync(tmp, JSON.stringify({ date: day, minutes }))
    fs.renameSync(tmp, earnedFile)
  }

  const status = async () => {
    const s = await settings()
    const pt = await playtime()
    const earned = readEarned(dayOf(pt))
    const blockedBy = pt?.blockSource ?? null
    return {
      level: (await currentLevel()).get(),
      limit: limitOn(pt),
      remainingSeconds: limitOn(pt) ? Number(pt.playtime.remainingSeconds) || 0 : null,
      blockedBy,
      earnedToday: earned,
      dailyMax: s.dailyMax,
      minutesPerCorrect: s.minutesPerCorrect,
      open: logic.quizOpen(s, pt),
      // during a quiet time or a parent's pause extra minutes would not help (and it is bedtime)
      canEarn: limitOn(pt) && blockedBy !== 'quiet' && blockedBy !== 'override' && logic.rewardFor(s, earned, true) > 0,
    }
  }

  host.route('get', '/status', async (_req, res) => {
    res.json(await status())
  })

  host.route('get', '/question', async (req, res) => {
    if (!fromTheBox(req)) return res.status(403).json({ error: 'display of the box only' })
    const now = Date.now()
    for (const [id, q] of open) if (now - q.at > QUESTION_TTL_MS) open.delete(id)
    while (open.size >= MAX_OPEN) open.delete(open.keys().next().value)
    const q = logic.makeQuestion((await currentLevel()).get())
    const seconds = (await settings()).timeLimit // 0: no time limit
    const id = crypto.randomBytes(8).toString('hex')
    open.set(id, { answer: q.answer, level: q.level, at: now, seconds })
    res.json({ id, text: q.text, ask: q.ask, level: q.level, negative: q.negative, seconds })
  })

  host.route('post', '/answer', async (req, res) => {
    if (!fromTheBox(req)) return res.status(403).json({ error: 'display of the box only' })
    const id = String(req.body?.id ?? '')
    const q = open.get(id)
    if (!q) return res.status(404).json({ error: 'unknown or expired question' })
    // the display sends { timedOut: true } when the time ran out; the server checks the time itself as well
    const timedOut = req.body?.timedOut === true || logic.tooLate(q.seconds, Date.now() - q.at)
    const given = timedOut ? null : logic.parseAnswer(req.body?.answer)
    if (!timedOut && given === null) return res.status(400).json({ error: 'not a number' })
    open.delete(id) // one try per question
    const correct = !timedOut && given === q.answer // too late counts as wrong (also for the adaptive level)
    const newLevel = (await currentLevel()).record(correct)

    let awarded = 0
    const st = await status()
    if (correct && st.canEarn && Date.now() - q.at >= MIN_THINK_MS) {
      const minutes = logic.rewardFor(await settings(), st.earnedToday, true)
      try {
        const response = await fetch(`${host.apiUrl}/api/playtime/extend`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ minutes }),
          signal: AbortSignal.timeout(5000),
        })
        if (response.ok) {
          awarded = minutes
          host.log.info(`mathquiz: +${minutes} min listening time (level ${q.level})`)
          try {
            writeEarned(dayOf(await playtime()), st.earnedToday + minutes)
          } catch (err) {
            host.log.warn(`mathquiz: could not store today's minutes: ${err.message}`)
          }
        } else {
          host.log.warn(`mathquiz: extend failed with ${response.status}`)
        }
      } catch (err) {
        host.log.warn(`mathquiz: extend failed: ${err.message}`)
      }
    }
    res.json({ correct, timedOut, solution: q.answer, awarded, level: newLevel, status: await status() })
  })

  host.log.info('mathquiz: ready')
}
