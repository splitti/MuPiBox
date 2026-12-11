import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import request from 'supertest'
import { AppTimeBudget } from './app-time'
import { ClassicHAMedia } from './ha/ha-media'
const dir = mkdtempSync(path.join(os.tmpdir(), 'classic-ha-app-time-'))
process.env.MUPIBOX_HA_DIR = dir
const { tokenHash } = await import('./ha/ha-store')
const { buildApp } = await import('./ha/ha-api')
after(() => rmSync(dir, { recursive: true, force: true }))
const read = 'classic-ha-read-token-0123456789', parent = 'classic-ha-parent-token-0123456789', settingsToken = 'classic-ha-settings-token-0123456789'
writeFileSync(path.join(dir, 'clients.json'), JSON.stringify([
  { client_id: 'refresh-client', client_name: 'refresh', token_sha256: tokenHash('refresh-maintenance-test-token'), scopes: ['read','library_refresh'], paired_at: '' },
  { client_id: 'ui-client', client_name: 'ui', token_sha256: tokenHash('ui-maintenance-test-token'), scopes: ['read','ui_restart'], paired_at: '' },
  { client_id: 'strict-reader', client_name: 'reader', token_sha256: tokenHash('strict-reader-test-token'), scopes: ['read'], paired_at: '' },
  { client_id: 'read-client', client_name: 'read', token_sha256: tokenHash(read), scopes: ['read', 'control'], paired_at: '' },
  { client_id: 'parent-client', client_name: 'parent', token_sha256: tokenHash(parent), scopes: ['read', 'control', 'parental_control'], paired_at: '' },
  { client_id: 'settings-client', client_name: 'settings', token_sha256: tokenHash(settingsToken), scopes: ['read', 'control', 'parental_settings', 'user_profile_control'], paired_at: '' },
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

describe('Classic HA settings and profile scope', () => {
  it('only changes one validated weekday with parental permission', async () => {
    const limits = { mon: 30, tue: 45, wed: 30, thu: 30, fri: 30, sat: 60, sun: 60 }
    const configured = buildApp({ ...deps, appTime: budget, appTimeLimits: () => limits, setAppTimeLimit: async (day, minutes) => { limits[day] = minutes } })
    const url = '/api/ha/v1/parental/app-time/settings'
    const send = (token: string, body: unknown) => request(configured).post(url).set('Authorization', `Bearer ${token}`).send(body as object)
    assert.equal((await send(read, { weekday: 'mon', minutes: 0 })).status, 403)
    assert.equal((await send(parent, { weekday: 'mon', minutes: 0 })).status, 403)
    for (const body of [{ weekday: 'today', minutes: 15 }, { weekday: 'mon', minutes: -1 }, { weekday: 'mon', minutes: 1441 }, { weekday: 'mon', minutes: true }, { weekday: 'mon', minutes: 30, enabled: true }]) {
      assert.equal((await send(settingsToken, body)).status, 400)
    }
    assert.equal(limits.mon, 30)
    assert.equal((await send(settingsToken, { weekday: 'mon', minutes: 0 })).status, 200)
    assert.equal(limits.mon, 0)
    assert.equal(limits.tue, 45)
    const info = await request(configured).get('/api/ha/v1/info').set('Authorization', `Bearer ${read}`)
    assert.ok(info.body.capabilities.includes('parental_app_time_settings'))
    assert.ok(info.body.capabilities.includes('users_select'))
    assert.equal((await request(configured).post('/api/ha/v1/users/select').set('Authorization', `Bearer ${read}`).send({ user_id: 'main' })).status, 403)
    assert.equal((await request(configured).post('/api/ha/v1/users/select').set('Authorization', `Bearer ${parent}`).send({})).status, 403)
    assert.equal((await request(configured).post('/api/ha/v1/users/select').set('Authorization', `Bearer ${settingsToken}`).send({})).status, 400)
  })
})


describe('Classic HA secure media scopes', () => {
  it('requires valid read/control grants and rejects arbitrary media IDs', async () => {
    const media = new ClassicHAMedia(path.join(dir,'media'),path.join(dir,'active.json'),()=>({}))
    const api=buildApp({...deps,media,withMediaLock: async <T>(work:()=>Promise<T>)=>work()})
    const endpoint='/api/ha/v1/media/browse'
    assert.equal((await request(api).get(endpoint)).status,401)
    assert.equal((await request(api).get(endpoint+'?parent=../etc').set('Authorization',`Bearer ${read}`)).status,400)
    assert.equal((await request(api).get(endpoint).set('Authorization',`Bearer ${read}`)).status,200)
    assert.equal((await request(api).post('/api/ha/v1/media/play').send({id:'a'.repeat(64),parent:'root'})).status,401)
    assert.equal((await request(api).post('/api/ha/v1/media/play').set('Authorization','Bearer strict-reader-test-token').send({id:'a'.repeat(64),parent:'root'})).status,403)
    assert.equal((await request(api).post('/api/ha/v1/media/play').set('Authorization',`Bearer ${read}`).send({id:'../etc',parent:'root'})).status,400)
    assert.equal((await request(api).post('/api/ha/v1/media/play').set('Authorization',`Bearer ${read}`).send({id:'a'.repeat(64),parent:'root'})).status,404)
    assert.equal((await request(api).get('/api/ha/v1/providers/status')).status,401)
  })
})


describe('Classic HA maintenance', () => {
  it('isolates scopes, rejects arbitrary actions and coalesces jobs', async () => {
    let release!: () => void
    const pending = new Promise<void>(resolve => { release = resolve })
    let count = 0
    const configured = buildApp({...deps, refreshLibrary: async()=>{count++;await pending}, restartUI: async()=>{throw new Error('test failure')}})
    const endpoint='/api/ha/v1/maintenance'
    const send=(token:string,body:object)=>request(configured).post(endpoint).set('Authorization',`Bearer ${token}`).send(body)
    const refresh={action:'refresh_library'}, restart={action:'restart_ui'}
    assert.equal((await request(configured).post(endpoint).send(refresh)).status,401)
    assert.equal((await send(read,refresh)).status,403)
    assert.equal((await send('refresh-maintenance-test-token',restart)).status,403)
    assert.equal((await send('ui-maintenance-test-token',refresh)).status,403)
    assert.equal((await send('ui-maintenance-test-token',{action:'restart_ui',cmd:'sh'})).status,400)
    assert.equal((await send('ui-maintenance-test-token',{action:'reboot'})).status,400)
    try {
      assert.equal((await send('refresh-maintenance-test-token',refresh)).status,202)
      assert.equal((await send('ui-maintenance-test-token',restart)).status,409)
      assert.equal(count,1)
    } finally {release()}
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal((await send('refresh-maintenance-test-token',refresh)).status,409)
    const info=await request(configured).get('/api/ha/v1/info').set('Authorization',`Bearer ${read}`)
    assert.ok(info.body.capabilities.includes('library_refresh') && info.body.capabilities.includes('ui_restart'))
    const headless=buildApp({...deps,getMupiboxConfig:()=>({mupibox:{headless:true}}),restartUI:async()=>{throw new Error('must not run')}})
    assert.equal((await request(headless).post(endpoint).set('Authorization','Bearer ui-maintenance-test-token').send(restart)).status,409)
  })
})
