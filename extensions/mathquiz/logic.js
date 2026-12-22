// The pure logic of the math quiz: questions per age level (6 to 12), the adaptive level and the reward rules.
// No files, no network, no timers: api.js connects it to the box, the tests (test/logic.test.js) run it alone.
'use strict'

const MIN_LEVEL = 6
const MAX_LEVEL = 12

/** A whole number in [min, max], from rng() in [0, 1). */
function int(rng, min, max) {
  return min + Math.floor(rng() * (max - min + 1))
}

function pick(rng, list) {
  return list[Math.floor(rng() * list.length)]
}

function clampLevel(level) {
  const n = Math.round(Number(level))
  if (!Number.isFinite(n)) return MIN_LEVEL
  return Math.min(MAX_LEVEL, Math.max(MIN_LEVEL, n))
}

// Each level is a list of makers; a maker returns { text, answer } with a whole-number answer.
// Roughly the German primary-school curriculum: class 1 at 6, class 6/7 at 12.
const add = (a, b) => ({ text: `${a} + ${b}`, answer: a + b })
const sub = (a, b) => ({ text: `${a} − ${b}`, answer: a - b })
const mul = (a, b) => ({ text: `${a} × ${b}`, answer: a * b })
const div = (a, b) => ({ text: `${a * b} ÷ ${b}`, answer: a })

const LEVELS = {
  // within 10
  6: [
    (r) => {
      const a = int(r, 0, 10)
      return add(a, int(r, 0, 10 - a))
    },
    (r) => {
      const a = int(r, 1, 10)
      return sub(a, int(r, 0, a))
    },
  ],
  // within 20, crossing ten, doubles
  7: [
    (r) => {
      const a = int(r, 2, 18)
      return add(a, int(r, 1, 20 - a))
    },
    (r) => {
      const a = int(r, 10, 20)
      return sub(a, int(r, 1, a))
    },
    (r) => {
      const a = int(r, 2, 10)
      return add(a, a)
    },
  ],
  // within 100, times tables 2, 5 and 10
  8: [
    (r) => {
      const a = int(r, 10, 90)
      return add(a, int(r, 1, 100 - a))
    },
    (r) => {
      const a = int(r, 20, 100)
      return sub(a, int(r, 1, a))
    },
    (r) => mul(int(r, 1, 10), pick(r, [2, 5, 10])),
    (r) => div(int(r, 1, 10), pick(r, [2, 5, 10])),
  ],
  // the whole 1×1, division, within 1000 in tens
  9: [
    (r) => mul(int(r, 2, 10), int(r, 2, 10)),
    (r) => div(int(r, 2, 10), int(r, 2, 10)),
    (r) => {
      const a = int(r, 10, 90) * 10
      return add(a, int(r, 1, 100 - a / 10) * 10)
    },
    (r) => {
      const a = int(r, 20, 100) * 10
      return sub(a, int(r, 1, a / 10) * 10)
    },
  ],
  // three digits, 2-digit × 1-digit, division by one digit, × 10 / × 100
  10: [
    (r) => add(int(r, 100, 899), int(r, 10, 99)),
    (r) => {
      const a = int(r, 200, 999)
      return sub(a, int(r, 10, 199))
    },
    (r) => mul(int(r, 11, 30), int(r, 2, 9)),
    (r) => div(int(r, 11, 30), int(r, 2, 9)),
    (r) => mul(int(r, 2, 99), pick(r, [10, 100])),
  ],
  // order of operations, squares, division by two digits
  11: [
    (r) => {
      const a = int(r, 2, 30)
      const b = int(r, 2, 9)
      const c = int(r, 2, 9)
      return { text: `${a} + ${b} × ${c}`, answer: a + b * c }
    },
    (r) => {
      const b = int(r, 2, 9)
      const c = int(r, 2, 9)
      const a = b * c + int(r, 1, 40)
      return { text: `${a} − ${b} × ${c}`, answer: a - b * c }
    },
    (r) => {
      const a = int(r, 2, 15)
      return { text: `${a}²`, answer: a * a }
    },
    (r) => div(int(r, 2, 12), int(r, 11, 15)),
    (r) => mul(int(r, 11, 25), pick(r, [20, 30, 40, 50])),
  ],
  // negative numbers, percent, simple equations, brackets
  12: [
    (r) => {
      const a = int(r, 1, 15)
      return sub(a, int(r, a + 1, a + 15))
    },
    (r) => {
      const a = -int(r, 1, 20)
      const b = int(r, 1, 30)
      return { text: `(${a}) + ${b}`, answer: a + b }
    },
    (r) => {
      const p = pick(r, [10, 20, 25, 50])
      const base = (100 / gcd(p, 100)) * int(r, 1, 12)
      return { text: `${p} % von ${base}`, answer: (p * base) / 100 }
    },
    (r) => {
      const x = int(r, 2, 30)
      const a = int(r, 2, 30)
      return { text: `x + ${a} = ${x + a}`, answer: x, ask: 'x' }
    },
    (r) => {
      const x = int(r, 2, 12)
      const a = int(r, 2, 12)
      return { text: `${a} · x = ${a * x}`, answer: x, ask: 'x' }
    },
    (r) => {
      const c = int(r, 2, 9)
      const b = int(r, 1, 10)
      const a = b + int(r, 1, 10)
      return { text: `(${a} − ${b}) × ${c}`, answer: (a - b) * c }
    },
  ],
}

function gcd(a, b) {
  return b === 0 ? a : gcd(b, a % b)
}

/** A question of this level: { text, answer, ask, negative } (ask: what is asked for, "?" or "x"). */
function makeQuestion(level, rng = Math.random) {
  const lv = clampLevel(level)
  const q = pick(rng, LEVELS[lv])(rng)
  return { text: q.text, answer: q.answer, ask: q.ask ?? '?', level: lv, negative: lv >= 12 }
}

/**
 * The adaptive level. Starts at the age chosen by the parents; with `adapt`, four right answers in a row move one
 * level up (at most two above the age), two wrong in a row one down (at most one below). Always within 6 to 12.
 */
function createLevel(age, adapt) {
  const base = clampLevel(age)
  const top = Math.min(MAX_LEVEL, base + 2)
  const bottom = Math.max(MIN_LEVEL, base - 1)
  let level = base
  let right = 0
  let wrong = 0
  return {
    get: () => level,
    record(correct) {
      if (!adapt) return level
      if (correct) {
        right += 1
        wrong = 0
        if (right >= 4 && level < top) {
          level += 1
          right = 0
        }
      } else {
        wrong += 1
        right = 0
        if (wrong >= 2 && level > bottom) {
          level -= 1
          wrong = 0
        }
      }
      return level
    },
  }
}

/** The settings with the manifest's defaults behind them, each kept in its allowed range. */
function readSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  const num = (v, d, min, max) => {
    const n = Number(v)
    return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d
  }
  return {
    age: clampLevel(s.age ?? 8),
    adapt: s.adapt !== false,
    minutesPerCorrect: num(s.minutesPerCorrect, 2, 1, 10),
    dailyMax: num(s.dailyMax, 20, 0, 120),
    onlyWhenLow: s.onlyWhenLow === true,
    timeLimit: num(s.timeLimit, 30, 0, 300),
  }
}

/** Grace for the way from the server to the display and back: an answer this late after the end still counts. */
const TIME_GRACE_MS = 2000

/**
 * Whether an answer came too late: the question's time (seconds, 0 = no time limit) plus the grace is over.
 */
function tooLate(limitSeconds, elapsedMs, graceMs = TIME_GRACE_MS) {
  if (!(limitSeconds > 0)) return false
  return elapsedMs > limitSeconds * 1000 + graceMs
}

/** Parse what the child typed: a whole number, optionally with a leading minus. null if it is none. */
function parseAnswer(value) {
  const t = String(value ?? '')
    .trim()
    .replace(/^[−–]/, '-')
  if (!/^-?\d{1,6}$/.test(t)) return null
  return Number(t)
}

/**
 * How many minutes a right answer earns now: the minutes per answer, cut to what is left of today's maximum.
 * 0 when the box has no listening-time limit (nothing to extend) or the maximum is reached.
 */
function rewardFor(settings, earnedToday, limitEnabled) {
  if (!limitEnabled) return 0
  const left = Math.max(0, settings.dailyMax - earnedToday)
  return Math.min(settings.minutesPerCorrect, left)
}

/**
 * Whether the quiz may be played now. With onlyWhenLow it opens when 10 minutes or less are left today, or the
 * listening time is used up. Without a limit it is always open (for fun, no reward).
 */
function quizOpen(settings, playtime) {
  if (!settings.onlyWhenLow) return true
  if (!playtime || playtime.enabled !== true || playtime.playtime?.enabled !== true) return true
  if (playtime.blockSource === 'playtime') return true
  return Number(playtime.playtime.remainingSeconds) <= 600
}

module.exports = { MIN_LEVEL, MAX_LEVEL, LEVELS, makeQuestion, createLevel, readSettings, parseAnswer, rewardFor, quizOpen, clampLevel, tooLate, TIME_GRACE_MS }
