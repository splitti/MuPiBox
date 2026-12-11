import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { AppTimeBudget } from './app-time'
import { AppTimeActivity, appTimePolicy, defaultAppTimeSettings, parseActivityRequest, parseAppTimeSettings } from './app-time-activity'

async function fixture(fn: (box: { activity: AppTimeActivity; settings: ReturnType<typeof defaultAppTimeSettings>; advance(ms: number): void; setQuiet(v: boolean): void; file: string; clock(): Date }) => Promise<void>, start = new Date(2026, 11, 11, 12)) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'classic-app-activity-'))
  const file = path.join(dir, 'budget.json')
  let wall = start.getTime(), mono = 0, quiet = false
  const clock = () => new Date(wall)
  const settings = { ...defaultAppTimeSettings(), enabled: true, apps: ['game-test'], limitsMinutes: { sun: 1, mon: 1, tue: 1, wed: 1, thu: 1, fri: 1, sat: 1 } }
  const budget = new AppTimeBudget(file, () => appTimePolicy(settings, clock()), clock)
  const activity = new AppTimeActivity(budget, () => settings, async () => quiet, clock, () => mono)
  try { await fn({ activity, settings, advance(ms) { wall += ms; mono += ms }, setQuiet(v) { quiet = v }, file, clock }) } finally { await rm(dir, { recursive: true, force: true }) }
}

describe('trusted display app-time lifecycle', () => {
  it('only charges explicitly selected apps, rejects remote play and invalid leases', async () => fixture(async ({ activity, advance }) => {
    assert.deepEqual(await activity.activity({ action: 'open', id: 'clock' }, false), { allowed: true })
    assert.equal((await activity.activity({ action: 'open', id: 'game-test' }, false)).allowed, false)
    const opened = await activity.activity({ action: 'open', id: 'game-test' }, true)
    assert.ok(opened.session)
    advance(3000)
    assert.equal((await activity.activity({ action: 'tick', id: 'game-test', session: 'wrong' }, true)).allowed, false)
    assert.equal((await activity.state()).used_seconds_today, 0)
    assert.equal((await activity.activity({ action: 'tick', id: 'game-test', session: opened.session }, true)).allowed, true)
    assert.equal((await activity.state()).used_seconds_today, 3)
    advance(2000)
    await activity.activity({ action: 'close', id: 'game-test', session: opened.session }, true)
    advance(60000)
    assert.equal((await activity.state()).used_seconds_today, 5)
  }))
  it('stops at exhaustion, supports bonus and resets active accounting without changing quiet time', async () => fixture(async ({ activity, advance, setQuiet, file, settings, clock }) => {
    const open = () => activity.activity({ action: 'open', id: 'game-test' }, true)
    const first = await open()
    assert.ok(first.session)
    for (let i = 0; i < 29; i++) { advance(2000); assert.equal((await activity.activity({ action: 'tick', id: 'game-test', session: first.session }, true)).allowed, true) }
    advance(2000)
    assert.equal((await activity.activity({ action: 'tick', id: 'game-test', session: first.session }, true)).reason, 'game_daily_limit')
    assert.equal((await open()).allowed, false)
    await activity.apply({ action: 'extend_games_today', minutes: 15 })
    assert.equal((await activity.state()).remaining_seconds_today, 900)
    setQuiet(true)
    assert.equal((await open()).reason, 'quiet')
    setQuiet(false)
    const next = await open()
    assert.ok(next.session)
    advance(2000)
    await activity.apply({ action: 'reset_games_today', minutes: 0 })
    advance(1000)
    await activity.activity({ action: 'close', id: 'game-test', session: next.session }, true)
    assert.equal((await activity.state()).used_seconds_today, 1)
    const reloaded = new AppTimeBudget(file, () => appTimePolicy(settings, clock()), clock)
    assert.equal((await reloaded.state()).used_seconds_today, 1)
  }))
  it('does not count suspended display time and splits local midnight', async () => fixture(async ({ activity, advance }) => {
    const opened = await activity.activity({ action: 'open', id: 'game-test' }, true)
    advance(3000)
    assert.equal((await activity.activity({ action: 'tick', id: 'game-test', session: opened.session }, true)).allowed, true)
    assert.equal((await activity.state()).used_seconds_today, 1)
    advance(30000)
    assert.equal((await activity.activity({ action: 'tick', id: 'game-test', session: opened.session }, true)).allowed, false)
    assert.equal((await activity.state()).used_seconds_today, 1)
  }, new Date(2026, 11, 11, 23, 59, 58)))
  it('validates settings and requests without coercion', () => {
    const s = defaultAppTimeSettings()
    assert.deepEqual(parseAppTimeSettings(s), s)
    assert.equal(parseAppTimeSettings({ ...s, apps: ['../bad'] }), null)
    assert.equal(parseAppTimeSettings({ ...s, limitsMinutes: { ...s.limitsMinutes, mon: -1 } }), null)
    assert.equal(parseActivityRequest({ action: 'tick', id: 'game-test', session: 4 }), null)
  })
})
