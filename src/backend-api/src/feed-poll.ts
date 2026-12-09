import { feedSignature } from './feed-start-check'

/**
 * The regular fetch of the podcasts while the box runs: every feed of the library is fetched again when its turn comes
 * (every 15 minutes; a server that gives no ETag / Last-Modified, so that every fetch is a whole one, every 30), so that
 * a new episode is on the box a few minutes after it came out, without anybody opening the podcast. A fetch that finds
 * the feed unchanged costs next to nothing (a conditional request, see fetchRemote in server.ts).
 *
 * A feed that fails waits twice as long each time (15, 30, 60 minutes at most) and starts again after one success. A
 * feed somebody fetched a moment ago (the display, the app, the check after the start) is not fetched again. Without
 * internet the round is skipped.
 */

export const POLL_INTERVAL_MS = 15 * 60 * 1000
export const POLL_INTERVAL_NO_VALIDATORS_MS = 30 * 60 * 1000
export const POLL_MAX_WAIT_MS = 60 * 60 * 1000

export interface PollDeps {
  feeds(): Promise<string[]>
  offline(): boolean
  /** Was it fetched less than `ms` ago by anybody? */
  fetchedWithin(feed: string, ms: number): boolean
  /** Does the server of the feed give validators (ETag / Last-Modified) - a fetch of it can be a cheap one? */
  cheap(feed: string): boolean
  cached(feed: string): Promise<unknown | null>
  refresh(feed: string): Promise<unknown>
  /** Feeds with something new after this round */
  changed(feeds: string[]): void
  now(): number
  error(line: string): void
}

interface FeedState {
  failures: number
  /** when it is its turn again (now()) */
  next: number
}

export class FeedPoller {
  private readonly state = new Map<string, FeedState>()
  private running = false

  constructor(private readonly deps: PollDeps) {}

  /** One round: every feed whose turn has come. Returns the feeds that were fetched. */
  async round(): Promise<string[]> {
    if (this.running || this.deps.offline()) return []
    this.running = true
    const fetched: string[] = []
    const changed: string[] = []
    try {
      const feeds = [...new Set(await this.deps.feeds())]
      for (const feed of [...this.state.keys()]) if (!feeds.includes(feed)) this.state.delete(feed)
      for (const feed of feeds) {
        if (this.deps.offline()) break
        const st = this.state.get(feed) ?? { failures: 0, next: 0 }
        this.state.set(feed, st)
        const now = this.deps.now()
        if (st.next > now) continue
        const every = this.deps.cheap(feed) ? POLL_INTERVAL_MS : POLL_INTERVAL_NO_VALIDATORS_MS
        // (somebody fetched it a moment ago: its turn comes after the interval counted from then)
        if (this.deps.fetchedWithin(feed, every)) {
          st.next = now + every
          continue
        }
        try {
          const before = feedSignature(await this.deps.cached(feed).catch(() => null))
          const after = feedSignature(await this.deps.refresh(feed))
          st.failures = 0
          st.next = this.deps.now() + every
          fetched.push(feed)
          if (before !== after) changed.push(feed)
        } catch (error) {
          st.failures++
          st.next = this.deps.now() + Math.min(POLL_MAX_WAIT_MS, every * 2 ** (st.failures - 1))
          this.deps.error(
            `podcast fetch of ${feed} failed (${st.failures} in a row): ${String((error as Error)?.message ?? error)}`,
          )
        }
      }
    } finally {
      this.running = false
    }
    if (changed.length) this.deps.changed(changed)
    return fetched
  }
}
