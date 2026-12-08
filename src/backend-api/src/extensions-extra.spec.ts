// NODE_ENV=test npx tsx --test src/extensions-extra.spec.ts
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

process.env.NODE_ENV = 'test'

describe('second choices beside a field: a list of them, one that asks the extension for its choices (hostApi 21)', () => {
  const choices = [{ value: 'none', label: 'Keine' }, { value: 'vol', label: 'Lauter' }, { value: 'album', label: 'Album' }]
  const settings = {
    act: { type: 'string', default: 'none', options: ['none', 'vol', 'album'] },
    step: { type: 'number', default: 5, options: [1, 5] },
    album: { type: 'string', default: '' },
    pin: { type: 'gpio' },
  }
  const step = { key: 'step', label: 'Schritt', when: ['vol'], choices: [{ value: 1, label: '1' }, { value: 5, label: '5' }] }
  const from = { key: 'album', label: 'Album', when: ['album'], from: '/api/ext/look/names' }
  const make = (extra: unknown, hostApi = 21, spec: Record<string, unknown> = settings) => ({
    id: 'look', name: 'Look', version: '1.0.0', hostApi, resources: {}, settings: spec, ui: { title: 'Look', items: [{ key: 'act', label: 'Aktion', choices, extra }] },
  })
  const files = new Set<string>()

  it('takes one extra as before, and a list of them from hostApi 21', async () => {
    const { checkManifest, HOST_API } = await import('./app-api/extensions')
    assert.ok(HOST_API >= 21)
    assert.equal(checkManifest(make(step, 5), files), null)
    assert.equal(checkManifest(make([step, from]), files), null)
    assert.equal(checkManifest(make([step]), files), null)
    assert.ok(checkManifest(make([step, from], 20), files), 'an older box knows no list')
    assert.ok(checkManifest(make([]), files), 'none at all')
    assert.ok(checkManifest(make([step, from, { ...step, key: 'step' }, step]), files), 'at most three')
  })

  it('takes the choices from a route of the extension when the setting is a plain text', async () => {
    const { checkManifest } = await import('./app-api/extensions')
    // (an older box has no `from`)
    assert.ok(checkManifest(make(from, 20), files))
    assert.equal(checkManifest(make(from), files), null)
    assert.ok(checkManifest(make({ ...from, from: '/api/ext/other/names' }), files), 'a route of another extension')
    assert.ok(checkManifest(make({ ...from, from: '/names' }), files))
    assert.ok(checkManifest(make({ ...from, from: 'https://x.test/api/ext/look/names' }), files))
    // (a setting with options is chosen from the manifest's list; a pin and a secret are not texts to choose)
    assert.ok(checkManifest(make({ ...from, key: 'step' }), files))
    assert.ok(checkManifest(make({ ...from, key: 'pin' }), files))
    assert.ok(checkManifest(make({ ...from, choices: [{ value: 'a', label: 'A' }] }), files), 'either the choices or the route')
    // (shown for values the field has, and not beside itself)
    assert.ok(checkManifest(make({ ...from, when: ['nope'] }), files))
    assert.ok(checkManifest(make({ ...from, key: 'act' }), files))
    assert.ok(checkManifest(make([from, { ...from }]), files), 'a setting once')
  })

  it('keeps the choices of an extra with options as they were', async () => {
    const { checkManifest } = await import('./app-api/extensions')
    assert.ok(checkManifest(make({ ...step, choices: [{ value: 1, label: '1' }] }), files), 'every option named')
    assert.ok(checkManifest(make({ ...step, when: [] }), files))
    assert.ok(checkManifest(make({ ...step, key: 'album' }), files), 'the text setting has no options to choose from')
  })
})
