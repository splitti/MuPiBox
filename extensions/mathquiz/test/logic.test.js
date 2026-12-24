'use strict'
const test = require('node:test')
const assert = require('node:assert')
const logic = require('../logic')

// a repeatable random source
const seeded = (seed) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}

test('every level makes whole-number answers that fit its range', () => {
  const rng = seeded(42)
  for (let level = 6; level <= 12; level++) {
    for (let i = 0; i < 2000; i++) {
      const q = logic.makeQuestion(level, rng)
      assert.ok(Number.isInteger(q.answer), `${q.text} = ${q.answer}`)
      assert.strictEqual(q.level, level)
      if (level < 12) assert.ok(q.answer >= 0, `negative below 12: ${q.text}`)
      if (level === 6) assert.ok(q.answer <= 10, q.text)
      if (level === 7) assert.ok(q.answer <= 20, q.text)
      if (level === 8) assert.ok(q.answer <= 100, q.text)
    }
  }
})

test('the texts compute to the answer', () => {
  const rng = seeded(7)
  for (let level = 6; level <= 12; level++) {
    for (let i = 0; i < 500; i++) {
      const q = logic.makeQuestion(level, rng)
      if (q.ask === 'x' || q.text.includes('%') || q.text.includes('²')) continue
      const js = q.text.replace(/×|·/g, '*').replace(/÷/g, '/').replace(/−/g, '-')
      assert.strictEqual(Function(`return (${js})`)(), q.answer, q.text)
    }
  }
})

test('levels are clamped to 6..12', () => {
  assert.strictEqual(logic.makeQuestion(3).level, 6)
  assert.strictEqual(logic.makeQuestion(99).level, 12)
  assert.strictEqual(logic.clampLevel('x'), 6)
})

test('adaptive level: 4 right up, 2 wrong down, within age-1..age+2', () => {
  const l = logic.createLevel(8, true)
  for (let i = 0; i < 4; i++) l.record(true)
  assert.strictEqual(l.get(), 9)
  for (let i = 0; i < 40; i++) l.record(true)
  assert.strictEqual(l.get(), 10)
  for (let i = 0; i < 40; i++) l.record(false)
  assert.strictEqual(l.get(), 7)
  const fixed = logic.createLevel(8, false)
  for (let i = 0; i < 10; i++) fixed.record(true)
  assert.strictEqual(fixed.get(), 8)
  const top = logic.createLevel(12, true)
  for (let i = 0; i < 20; i++) top.record(true)
  assert.strictEqual(top.get(), 12)
})

test('answers are parsed strictly', () => {
  assert.strictEqual(logic.parseAnswer('12'), 12)
  assert.strictEqual(logic.parseAnswer('-7'), -7)
  assert.strictEqual(logic.parseAnswer('−7'), -7)
  assert.strictEqual(logic.parseAnswer('1e3'), null)
  assert.strictEqual(logic.parseAnswer(''), null)
  assert.strictEqual(logic.parseAnswer('12.5'), null)
})

test('reward: per answer, cut to the daily maximum, nothing without a limit', () => {
  const s = logic.readSettings({ minutesPerCorrect: 3, dailyMax: 10 })
  assert.strictEqual(logic.rewardFor(s, 0, true), 3)
  assert.strictEqual(logic.rewardFor(s, 9, true), 1)
  assert.strictEqual(logic.rewardFor(s, 10, true), 0)
  assert.strictEqual(logic.rewardFor(s, 0, false), 0)
})

test('settings: defaults and ranges', () => {
  assert.deepStrictEqual(logic.readSettings({}), { age: 8, adapt: true, minutesPerCorrect: 2, dailyMax: 20, onlyWhenLow: false, timeLimit: 30 })
  assert.strictEqual(logic.readSettings({ minutesPerCorrect: 99 }).minutesPerCorrect, 10)
})

test('onlyWhenLow opens at 10 minutes left or when used up', () => {
  const s = logic.readSettings({ onlyWhenLow: true })
  const pt = (remainingSeconds, blockSource = null) => ({ enabled: true, blockSource, playtime: { enabled: true, remainingSeconds } })
  assert.strictEqual(logic.quizOpen(s, pt(3600)), false)
  assert.strictEqual(logic.quizOpen(s, pt(600)), true)
  assert.strictEqual(logic.quizOpen(s, pt(0, 'playtime')), true)
  assert.strictEqual(logic.quizOpen(s, { enabled: false }), true)
  assert.strictEqual(logic.quizOpen(logic.readSettings({}), pt(3600)), true)
})

test('time limit per question', () => {
  assert.strictEqual(logic.readSettings({ timeLimit: 0 }).timeLimit, 0)
  assert.strictEqual(logic.readSettings({ timeLimit: 999 }).timeLimit, 300)
  assert.strictEqual(logic.readSettings({ timeLimit: 'x' }).timeLimit, 30)
  assert.strictEqual(logic.tooLate(30, 31000), false) // within the grace
  assert.strictEqual(logic.tooLate(30, 30000 + logic.TIME_GRACE_MS + 1), true)
  assert.strictEqual(logic.tooLate(0, 10 ** 9), false) // no time limit
})
