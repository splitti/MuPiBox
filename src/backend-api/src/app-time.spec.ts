import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { AppTimeBudget, parseAppTimeAction } from './app-time'

describe('Classic independent app-time budget', () => {
  it('validates actions strictly', () => {
    assert.equal(parseAppTimeAction({ action: 'extend_games_today', minutes: true }), null)
    assert.equal(parseAppTimeAction({ action: 'extend_games_today', minutes: 241 }), null)
    assert.equal(parseAppTimeAction({ action: 'reset_games_today', minutes: 15 }), null)
    assert.equal(parseAppTimeAction({ action: 'reset_games_today', admin: true }), null)
    assert.deepEqual(parseAppTimeAction({ action: 'extend_games_today', minutes: 15 }), { action: 'extend_games_today', minutes: 15 })
  })

  it('counts, extends, persists, resets and rolls over at local midnight', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'classic-app-time-'))
    try {
      const file = path.join(dir, 'budget.json')
      let now = new Date(2026, 11, 11, 12)
      const policy = () => ({ enabled: true, limitMinutes: 1 })
      const budget = new AppTimeBudget(file, policy, () => now)
      assert.equal((await budget.record(60)).remaining_seconds_today, 0)
      await Promise.all([budget.apply({ action: 'extend_games_today', minutes: 15 }), budget.apply({ action: 'extend_games_today', minutes: 30 })])
      const reloaded = new AppTimeBudget(file, policy, () => now)
      assert.equal((await reloaded.state()).extension_minutes, 45)
      assert.equal((await reloaded.state()).remaining_seconds_today, 2700)
      assert.equal((await reloaded.apply({ action: 'reset_games_today', minutes: 0 })).remaining_seconds_today, 60)
      await reloaded.record(10)
      now = new Date(2026, 11, 12, 0)
      assert.equal((await reloaded.state()).used_seconds_today, 0)
      const unlimited = new AppTimeBudget(file, () => ({ enabled: true, limitMinutes: 0 }), () => now)
      assert.equal((await unlimited.state()).remaining_seconds_today, null)
      await writeFile(file, '{broken')
      await assert.rejects(new AppTimeBudget(file, policy, () => now).state())
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
