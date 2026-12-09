import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  FeedPoller,
  POLL_INTERVAL_MS,
  POLL_INTERVAL_NO_VALIDATORS_MS,
  POLL_MAX_WAIT_MS,
  type PollDeps,
} from './feed-poll'
import { feedSignature } from './feed-start-check'

const feedOf = (...titles: string[]) => ({
  rss: {
    channel: {
      item: titles.map((t) => ({
        title: { _text: t },
        pubDate: { _text: `Wed, 09 Dec 2026 ${10 + titles.indexOf(t)}:00:00 +0100` },
      })),
    },
  },
})

function setup(over: Partial<PollDeps> = {}) {
  let clock = 1_000_000
  const refreshed: string[] = []
  const changes: string[][] = []
  const errors: string[] = []
  const copies: Record<string, unknown> = { a: feedOf('Folge 1'), b: feedOf('Folge 1') }
  const next: Record<string, () => unknown> = {}
  const deps: PollDeps = {
    feeds: async () => ['a', 'b'],
    offline: () => false,
    fetchedWithin: () => false,
    cheap: () => true,
    cached: async (f) => copies[f],
    refresh: async (f) => {
      refreshed.push(f)
      const r = next[f] ? next[f]() : copies[f]
      if (r instanceof Error) throw r
      copies[f] = r
      return r
    },
    changed: (f) => changes.push(f),
    now: () => clock,
    error: (l) => errors.push(l),
    ...over,
  }
  return {
    p: new FeedPoller(deps),
    refreshed,
    changes,
    errors,
    next,
    tick: (ms: number) => {
      clock += ms
    },
  }
}

describe('feedSignature', () => {
  it('tells a feed with a new newest episode from the one before', () => {
    assert.notEqual(feedSignature(feedOf('Folge 2', 'Folge 1')), feedSignature(feedOf('Folge 1')))
    assert.equal(feedSignature(feedOf('Folge 1')), feedSignature(feedOf('Folge 1')))
  })
})

describe('FeedPoller', () => {
  it('fetches every feed in the first round, none again before its turn', async () => {
    const t = setup()
    assert.deepEqual(await t.p.round(), ['a', 'b'])
    t.tick(5 * 60_000)
    assert.deepEqual(await t.p.round(), [])
    t.tick(10 * 60_000 + 1)
    assert.deepEqual(await t.p.round(), ['a', 'b'])
  })
  it('a feed whose server gives no validators waits 30 minutes', async () => {
    const t = setup({ cheap: () => false })
    await t.p.round()
    t.tick(POLL_INTERVAL_MS + 1)
    assert.deepEqual(await t.p.round(), [])
    t.tick(POLL_INTERVAL_NO_VALIDATORS_MS - POLL_INTERVAL_MS)
    assert.deepEqual(await t.p.round(), ['a', 'b'])
  })
  it('names the feeds with something new after the round', async () => {
    const t = setup()
    t.next.a = () => feedOf('Folge 2', 'Folge 1')
    await t.p.round()
    assert.deepEqual(t.changes, [['a']])
  })
  it('a feed that was fetched a moment ago by somebody else is left alone', async () => {
    const t = setup({ fetchedWithin: (f) => f === 'a' })
    assert.deepEqual(await t.p.round(), ['b'])
  })
  it('a failing feed waits twice as long each time, up to an hour, and the others go on', async () => {
    const t = setup()
    t.next.a = () => new Error('aborted')
    await t.p.round()
    assert.deepEqual(t.refreshed, ['a', 'b'])
    t.tick(POLL_INTERVAL_MS + 1)
    assert.deepEqual(await t.p.round(), ['b'])
    // (a failed again: now 30 minutes)
    t.tick(POLL_INTERVAL_MS + 1)
    assert.deepEqual(await t.p.round(), ['b'])
    t.tick(POLL_INTERVAL_MS)
    assert.ok((await t.p.round()).includes('b'))
    assert.ok(t.errors.length >= 2)
    for (let i = 0; i < 6; i++) {
      t.tick(POLL_MAX_WAIT_MS + 1)
      await t.p.round()
    }
    // (never longer than the maximum: after that much time it is tried)
    const before = t.refreshed.filter((f) => f === 'a').length
    t.tick(POLL_MAX_WAIT_MS + 1)
    await t.p.round()
    assert.equal(t.refreshed.filter((f) => f === 'a').length, before + 1)
  })
  it('after a success the failures are forgotten', async () => {
    const t = setup()
    t.next.a = () => new Error('x')
    await t.p.round()
    t.tick(POLL_INTERVAL_MS + 1)
    await t.p.round()
    // (failed twice: 30 minutes)
    delete t.next.a
    t.tick(2 * POLL_INTERVAL_MS + 1)
    assert.ok((await t.p.round()).includes('a'))
    // (a success: the next turn is after 15 minutes again)
    t.tick(POLL_INTERVAL_MS + 1)
    assert.ok((await t.p.round()).includes('a'))
  })
  it('nothing happens without internet', async () => {
    const t = setup({ offline: () => true })
    assert.deepEqual(await t.p.round(), [])
    assert.deepEqual(t.refreshed, [])
  })
  it('a feed that left the library is forgotten, one that came is fetched', async () => {
    let feeds = ['a']
    const t = setup({ feeds: async () => feeds })
    await t.p.round()
    feeds = ['b']
    assert.deepEqual(await t.p.round(), ['b'])
  })
})
