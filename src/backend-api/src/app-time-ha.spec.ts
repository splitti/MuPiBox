import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import request from 'supertest'
import { AppTimeBudget } from './app-time'
const dir = mkdtempSync(path.join(os.tmpdir(), 'classic-ha-app-time-'))
process.env.MUPIBOX_HA_DIR = dir
const { tokenHash } = await import('./ha/ha-store')
const { buildApp } = await import('./ha/ha-api')
after(() => rmSync(dir, { recursive: true, force: true }))
const read = 'classic-ha-read-token-0123456789', parent = 'classic-ha-parent-token-0123456789'
writeFileSync(path.join(dir, 'clients.json'), JSON.stringify([
  { client_id: 'read-client', client_name: 'read', token_sha256: tokenHash(read), scopes: ['read', 'control'], paired_at: '' },
  { client_id: 'parent-client', client_name: 'parent', token_sha256: tokenHash(parent), scopes: ['read', 'control', 'parental_control'], paired_at: '' },
]))
writeFileSync(path.join(dir, 'device.json'), JSON.stringify({ device_id: '00000000-0000-4000-8000-000000000000' }))
const budget = new AppTimeBudget(path.join(dir, 'budget.json'), () => ({ enabled: true, limitMinutes: 30 }))
const deps = { getMupiboxConfig: () => ({}), updateMupiboxConfig: async () => undefined, covers: {} as never }
const app = buildApp({ ...deps, appTime: budget })
const route = '/api/ha/v1/parental/app-time/action'
const post = (token?: string, body: unknown = { action: 'extend_games_today', minutes: 15 }) => {
  const r = request(app).post(route).set('Content-Type', 'application/json')
  if (token) r.set('Authorization', `Bearer ${token}`)
  return r.send(JSON.stringify(body))
}
describe('Classic HA app-time security', () => {
  it('requires its own scope and rejects invalid requests', async () => {
    assert.equal((await post()).status, 401)
    assert.equal((await post(read)).status, 403)
    assert.equal((await post(parent, { action: 'reset_games_today', minutes: 15 })).status, 400)
    assert.equal((await post(parent, { action: 'extend_games_today', minutes: 241 })).status, 400)
    assert.equal((await budget.state()).extension_minutes, 0)
    const result = await post(parent)
    assert.equal(result.status, 200)
    assert.equal(result.body.remaining_seconds_today, 2700)
    assert.equal((await post(parent, { action: 'reset_games_today', minutes: 0 })).body.remaining_seconds_today, 1800)
  })
  it('does not advertise or accept an absent provider', async () => {
    const old = buildApp(deps)
    const state = await request(old).get('/api/ha/v1/info').set('Authorization', `Bearer ${read}`)
    assert.equal(state.status, 200)
    assert.ok(!state.body.capabilities.includes('parental_app_time'))
    assert.ok((await request(app).get('/api/ha/v1/info').set('Authorization', `Bearer ${read}`)).body.capabilities.includes('parental_app_time'))
    assert.equal((await request(old).post(route).set('Authorization', `Bearer ${parent}`).send({ action: 'reset_games_today', minutes: 0 })).status, 503)
  })
})
