/**
 * The check of the podcasts after the box has started: every podcast of the library is fetched anew and the answer is
 * checked - it has episodes, and its newest one is not older than the copy the box kept. A podcast that fails is tried
 * again: attempts at 0, 40, 80, 120 and 160 s after the first (five within three minutes).
 *
 * Why: the box is often switched off for hours (no clock of its own, the network comes up a little after the start). One
 * fetch right after the start that failed meant the list stayed as it was until somebody opened the podcast - the
 * newest episode of a podcast came 47 minutes late on a box that had been started at once.
 */

export interface StartCheckDeps {
  /** The feeds of the library (all users) */
  feeds(): Promise<string[]>
  /** The copy kept on the box, if any - read before the fetch */
  cached(feed: string): Promise<unknown | null>
  /** Fetches the feed anew and keeps it (throws when that fails); returns the feed as it is now */
  refresh(feed: string): Promise<unknown>
  /** Goes on with a feed that was found current (pictures of the newest episodes) */
  current?(feed: string, now: unknown): void
  wait(ms: number): Promise<void>
  now(): number
  log(line: string): void
  error(line: string): void
}

export interface StartCheckResult {
  current: string[]
  failed: { feed: string; why: string }[]
}

export const START_CHECK_ATTEMPTS = 5
export const START_CHECK_SPACING_MS = 40_000

type RssText = string | { _text?: unknown; _cdata?: unknown } | undefined | null

const textOf = (v: RssText): string => {
  if (typeof v === 'string') return v
  const o = v as { _text?: unknown; _cdata?: unknown } | undefined | null
  return typeof o?._cdata === 'string' ? o._cdata : typeof o?._text === 'string' ? o._text : ''
}

const itemsOf = (feed: unknown): Record<string, RssText>[] => {
  const raw = (feed as { rss?: { channel?: { item?: unknown } } } | null | undefined)?.rss?.channel?.item
  return (Array.isArray(raw) ? raw : raw ? [raw] : []) as Record<string, RssText>[]
}

/** The date of a feed's newest episode (ms), or null when no episode has a date */
export function newestEpisodeMs(feed: unknown): number | null {
  let newest: number | null = null
  for (const it of itemsOf(feed)) {
    const when = Date.parse(textOf(it.pubDate))
    if (Number.isFinite(when) && (newest === null || when > newest)) newest = when
  }
  return newest
}

/** What tells two copies of a feed apart for the box: the number of episodes and the newest one (title, date) */
export function feedSignature(feed: unknown): string {
  const items = itemsOf(feed)
  const first = items[0]
  return `${items.length}|${textOf(first?.title)}|${textOf(first?.pubDate)}`
}

/** Is the feed just fetched good to be the one of the box: with episodes, and not older than the copy kept before? */
export function feedCheck(
  before: unknown | null,
  now: unknown,
): { ok: true } | { ok: false; why: string; older?: true } {
  if (itemsOf(now).length === 0) return { ok: false, why: 'no episodes in the answer' }
  const was = newestEpisodeMs(before)
  const is = newestEpisodeMs(now)
  if (was !== null && is !== null && is < was)
    return { ok: false, why: 'the answer is older than the copy kept (its newest episode is gone)', older: true }
  return { ok: true }
}

export async function checkFeedsAtStart(
  deps: StartCheckDeps,
  opts: { attempts?: number; spacingMs?: number } = {},
): Promise<StartCheckResult> {
  const attempts = opts.attempts ?? START_CHECK_ATTEMPTS
  const spacing = opts.spacingMs ?? START_CHECK_SPACING_MS
  const feeds = [...new Set(await deps.feeds())]
  const current: string[] = []
  const why = new Map<string, string>()
  // (what each feed answered last time: an older answer that comes twice the same is no stale mirror, the newest episode was taken down)
  const lastAnswer = new Map<string, string>()
  let pending = feeds
  const began = deps.now()
  for (let attempt = 1; attempt <= attempts && pending.length; attempt++) {
    // (round n starts n * spacing after the first, a slow round does not push the others further out)
    if (attempt > 1) await deps.wait(Math.max(0, began + (attempt - 1) * spacing - deps.now()))
    const left: string[] = []
    for (const feed of pending) {
      try {
        const before = await deps.cached(feed).catch(() => null)
        const now = await deps.refresh(feed)
        const verdict = feedCheck(before, now)
        const signature = feedSignature(now)
        const withdrawn = !verdict.ok && verdict.older === true && lastAnswer.get(feed) === signature
        lastAnswer.set(feed, signature)
        if (verdict.ok || withdrawn) {
          current.push(feed)
          deps.current?.(feed, now)
        } else {
          why.set(feed, verdict.ok ? 'unknown' : verdict.why)
          left.push(feed)
        }
      } catch (error) {
        why.set(feed, String((error as Error)?.message ?? error))
        left.push(feed)
      }
    }
    pending = left
  }
  const failed = pending.map((feed) => ({ feed, why: why.get(feed) ?? 'unknown' }))
  if (failed.length) {
    for (const f of failed)
      deps.error(`podcast check at start: ${f.feed} not current after ${attempts} attempts (${f.why})`)
  }
  deps.log(
    `podcast check at start: ${current.length} of ${feeds.length} podcasts current${failed.length ? `, ${failed.length} not` : ''}`,
  )
  return { current, failed }
}
