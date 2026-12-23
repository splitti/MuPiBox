import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { checkFeedsAtStart, feedCheck, newestEpisodeMs, type StartCheckDeps } from './feed-start-check'

const feedOf = (...dates: string[]) => ({
  rss: { channel: { item: dates.map((d, i) => ({ pubDate: { _text: d }, title: { _text: `E${i}` } })) } },
})
const OLD = feedOf('Mon, 07 Dec 2026 18:05:48 +0100', 'Sat, 05 Dec 2026 14:41:55 +0100')
const NEW = feedOf('Wed, 09 Dec 2026 17:08:55 +0100', 'Mon, 07 Dec 2026 18:05:48 +0100')

describe('feedCheck', () => {
  it('takes a newer or an equal feed', () => {
    assert.equal(feedCheck(OLD, NEW).ok, true)
    assert.equal(feedCheck(OLD, OLD).ok, true)
    assert.equal(feedCheck(null, OLD).ok, true)
  })
  it('refuses a feed without episodes and one older than the copy kept', () => {
    assert.equal(feedCheck(OLD, feedOf()).ok, false)
    assert.equal(feedCheck(NEW, OLD).ok, false)
  })
  it('a feed without dates only needs episodes', () => {
    assert.equal(newestEpisodeMs({ rss: { channel: { item: [{ title: 'x' }] } } }), null)
    assert.equal(feedCheck(OLD, { rss: { channel: { item: [{ title: 'x' }] } } }).ok, true)
  })
})

function deps(over: Partial<StartCheckDeps> & { answers: Record<string, (n: number) => unknown> }) {
  const calls: Record<string, number> = {}
  const waits: number[] = []
  const errors: string[] = []
  const logs: string[] = []
  let clock = 0
  const d: StartCheckDeps = {
    feeds: async () => Object.keys(over.answers),
    cached: async () => OLD,
    refresh: async (feed) => {
      calls[feed] = (calls[feed] ?? 0) + 1
      clock += 2000
      const r = over.answers[feed](calls[feed])
      if (r instanceof Error) throw r
      return r
    },
    wait: async (ms) => {
      waits.push(ms)
      clock += ms
    },
    now: () => clock,
    log: (l) => logs.push(l),
    error: (l) => errors.push(l),
    ...over,
  }
  return { d, calls, waits, errors, logs }
}

describe('checkFeedsAtStart', () => {
  it('one attempt when the feed is current at once', async () => {
    const t = deps({ answers: { a: () => NEW } })
    const r = await checkFeedsAtStart(t.d)
    assert.deepEqual(r.current, ['a'])
    assert.equal(t.calls.a, 1)
    assert.deepEqual(t.waits, [])
  })
  it('tries again after a failure, 40 s after the first attempt each time, and stops when current', async () => {
    const t = deps({ answers: { a: (n) => (n < 3 ? new Error('aborted') : NEW) } })
    const r = await checkFeedsAtStart(t.d)
    assert.deepEqual(r.current, ['a'])
    assert.equal(t.calls.a, 3)
    // (the fetch itself took 2 s each time: the waits make the rounds start at 0, 40 and 80 s)
    assert.deepEqual(t.waits, [38_000, 38_000])
    assert.equal(t.errors.length, 0)
  })
  it('five attempts at most, all within three minutes, then the failure is reported', async () => {
    const t = deps({ answers: { a: () => new Error('aborted'), b: () => NEW } })
    const r = await checkFeedsAtStart(t.d)
    assert.equal(t.calls.a, 5)
    assert.equal(t.calls.b, 1)
    assert.deepEqual(r.current, ['b'])
    assert.equal(r.failed[0].feed, 'a')
    assert.equal(t.errors.length, 1)
    assert.match(t.errors[0], /not current after 5 attempts/)
    assert.ok(t.waits.length === 4 && t.waits.reduce((x, y) => x + y, 0) + 5 * 2000 <= 180_000 + 10_000)
  })
  it('an answer older than the copy kept counts as not current', async () => {
    const t = deps({
      answers: { a: (n) => (n === 1 ? feedOf('Sat, 05 Dec 2026 14:41:55 +0100') : NEW) },
      cached: async () => OLD,
    })
    const r = await checkFeedsAtStart(t.d)
    assert.deepEqual(r.current, ['a'])
    assert.equal(t.calls.a, 2)
  })
  it('a newest episode that was taken down: the same older answer twice is current, not a failure', async () => {
    const older = feedOf('Sat, 05 Dec 2026 14:41:55 +0100')
    const t = deps({ answers: { a: () => older }, cached: async () => NEW })
    const r = await checkFeedsAtStart(t.d)
    assert.deepEqual(r.current, ['a'])
    assert.deepEqual(r.failed, [])
    assert.equal(t.calls.a, 2)
    assert.equal(t.errors.length, 0)
  })
  it('older answers that differ each time (a mirror catching up) stay not current', async () => {
    const t = deps({
      answers: { a: (n) => feedOf(`Sat, ${String(n).padStart(2, '0')} Dec 2026 14:41:55 +0100`) },
      cached: async () => feedOf('Sun, 20 Dec 2026 14:41:55 +0100'),
    })
    const r = await checkFeedsAtStart(t.d)
    assert.deepEqual(r.current, [])
    assert.equal(r.failed.length, 1)
  })
  it('the same feed twice in the library is checked once', async () => {
    const t = deps({ answers: { a: () => NEW }, feeds: async () => ['a', 'a'] })
    await checkFeedsAtStart(t.d)
    assert.equal(t.calls.a, 1)
  })
})
