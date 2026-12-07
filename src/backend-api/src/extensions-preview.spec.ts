// NODE_ENV=test npx tsx --test src/extensions-preview.spec.ts
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

process.env.NODE_ENV = 'test'

describe('a preview beside fields (hostApi 20)', () => {
  const choices = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]
  const settings = {
    frame: { type: 'string', default: 'a', options: ['a', 'b'], quiet: true },
    back: { type: 'string', default: 'a', options: ['a', 'b'], quiet: true },
    pin: { type: 'gpio' },
  }
  const field = (key: string) => ({ key, label: key, choices })
  const preview = { type: 'preview', label: 'Vorschau', file: 'preview.html', with: 2, keys: ['frame', 'back'] }
  const make = (items: unknown[], hostApi = 20, extra: Record<string, unknown> = {}) => ({
    id: 'look', name: 'Look', version: '1.0.0', hostApi, resources: {}, display: 'display.js', settings, ...extra, ui: { title: 'Look', items },
  })
  const files = new Set<string>(['display.js', 'preview.html'])

  it('is valid beside the fields before it, with the page in the package', async () => {
    const { checkManifest, HOST_API } = await import('./app-api/extensions')
    assert.ok(HOST_API >= 20)
    assert.equal(checkManifest(make([field('frame'), field('back'), preview]), files), null)
    // (in a card: a heading before the fields, another field after the preview)
    assert.equal(checkManifest(make([{ type: 'heading', label: 'H', card: true }, field('frame'), field('back'), preview, field('frame')]), files), null)
  })

  it('needs hostApi 20, a page that is in the package, fields with choices before it, and settings that exist', async () => {
    const { checkManifest } = await import('./app-api/extensions')
    assert.ok(checkManifest(make([field('frame'), field('back'), preview], 19), files))
    assert.ok(checkManifest(make([field('frame'), field('back'), preview]), new Set(['display.js'])))
    assert.ok(checkManifest(make([field('frame'), field('back'), { ...preview, file: '../x.html' }]), files))
    assert.ok(checkManifest(make([field('frame'), field('back'), { ...preview, file: 'preview.js' }]), new Set(['display.js', 'preview.js'])))
    // (more fields than there are before it, a heading among them, none at all)
    assert.ok(checkManifest(make([field('frame'), preview]), files))
    assert.ok(checkManifest(make([field('frame'), field('back'), { ...preview, with: 0 }]), files))
    assert.ok(checkManifest(make([{ type: 'heading', label: 'H' }, field('back'), preview]), files))
    // (keys: there must be some, they must be settings, and no pin or secret)
    assert.ok(checkManifest(make([field('frame'), field('back'), { ...preview, keys: [] }]), files))
    assert.ok(checkManifest(make([field('frame'), field('back'), { ...preview, keys: ['nope'] }]), files))
    assert.ok(checkManifest(make([field('frame'), field('back'), { ...preview, keys: ['pin'] }]), files))
    // (it is no setting itself)
    assert.ok(checkManifest(make([field('frame'), field('back'), { ...preview, key: 'frame' }]), files))
  })
})
