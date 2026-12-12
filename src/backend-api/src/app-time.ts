/**
 * Independent app time accounting, deliberately separate from media playtime.
 * The HA adapter MUST only be installed when a trusted local app runtime
 * uses this same budget for admission and enforcement.
 */
import { promises as fs } from 'node:fs'
import { writeJson } from './json-file'

export interface AppTimeState {
  limit_active: boolean
  used_seconds_today: number
  remaining_seconds_today: number | null
  limit_minutes: number
  extension_minutes: number
}
export type AppTimeAction = { action: 'extend_games_today' | 'reset_games_today'; minutes: number }
export interface AppTimeProvider {
  state(): Promise<AppTimeState>
  apply(action: AppTimeAction): Promise<AppTimeState>
}
export interface AppTimePolicy { enabled: boolean; limitMinutes: number }
type Day = { date: string; seconds: number; bonus: number }

const validCounter = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
export function parseAppTimeAction(value: unknown): AppTimeAction | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const body = value as Record<string, unknown>
  if (Object.keys(body).some((key) => key !== 'action' && key !== 'minutes')) return null
  const minutes = body.minutes === undefined ? 0 : body.minutes
  if (!validCounter(minutes)) return null
  if (body.action === 'extend_games_today' && minutes >= 1 && minutes <= 240) return { action: body.action, minutes }
  if (body.action === 'reset_games_today' && minutes === 0) return { action: body.action, minutes }
  return null
}

export function localDay(now: Date): string {
  return [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-')
}

export function quota(policy: AppTimePolicy, day: Day): AppTimeState {
  if (!validCounter(policy.limitMinutes) || policy.limitMinutes > 1440) throw new Error('Invalid app time policy')
  const active = policy.enabled && policy.limitMinutes > 0
  return {
    limit_active: active,
    used_seconds_today: day.seconds,
    remaining_seconds_today: active ? Math.max(0, (policy.limitMinutes + day.bonus) * 60 - day.seconds) : null,
    limit_minutes: policy.limitMinutes,
    extension_minutes: day.bonus,
  }
}

/**
 * Serialized, persisted box-local counter. Call record only from trusted
 * runtime code measuring actual active seconds (not a client-provided count).
 * Caller splits measured intervals at local midnight and never passes another
 * user's activity. No polling, timer or disk write on an unchanged read.
 */
export class AppTimeBudget implements AppTimeProvider {
  private chain: Promise<unknown> = Promise.resolve()
  private current?: Day
  private dirty = false

  constructor(private readonly file: string, private readonly policy: () => AppTimePolicy, private readonly now: () => Date = () => new Date()) {}

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn)
    this.chain = next.catch(() => undefined)
    return next
  }

  private async day(): Promise<Day> {
    const date = localDay(this.now())
    if (!this.current) {
      let raw: unknown
      try {
        raw = JSON.parse(await fs.readFile(this.file, 'utf8'))
      } catch (error) {
        // (a file cut off or garbled: handled below like a broken checkpoint)
        if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
        if (error instanceof SyntaxError) raw = null
      }
      if (raw !== undefined) {
        const d = raw as Partial<Day> | null
        // A broken checkpoint would lock every limited app and the parents' reset for good: today starts at 0 instead.
        if (!d || typeof d.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.date) || !validCounter(d.seconds) || !validCounter(d.bonus) || d.bonus > Math.floor(Number.MAX_SAFE_INTEGER / 60) - 1440) console.warn('[app-time] checkpoint unreadable - today starts at 0')
        else this.current = { date: d.date, seconds: d.seconds, bonus: d.bonus }
      }
    }
    if (!this.current || this.current.date !== date) {
      // The clock went back (a Pi without a clock chip, started before it has the time from the net): up to a day back
      // the counters are kept - they are today's, the clock is late - so that a restart after midnight does not refill
      // them. Further back (the clock had once jumped ahead) today starts anew, or the counters would stick to that day.
      if (this.current && this.current.date > date && Date.parse(this.current.date) - Date.parse(date) <= 86400000) return this.current
      this.current = { date, seconds: 0, bonus: 0 }
      this.dirty = false
    }
    return this.current
  }

  private async save(day: Day): Promise<void> {
    await writeJson(this.file, day, { mode: 0o600 })
    this.current = day
    this.dirty = false
  }

  state(): Promise<AppTimeState> {
    return this.serial(async () => quota(this.policy(), await this.day()))
  }

  apply(action: AppTimeAction): Promise<AppTimeState> {
    return this.serial(async () => {
      const parsed = parseAppTimeAction(action)
      if (!parsed) throw new Error('Invalid app time action')
      const day = await this.day()
      // Keep total daily bonus bounded; fail instead of silently truncating.
      const next = parsed.action === 'reset_games_today'
        ? { ...day, seconds: 0, bonus: 0 }
        : { ...day, bonus: day.bonus + parsed.minutes }
      if (!validCounter(next.bonus) || next.bonus > Math.floor(Number.MAX_SAFE_INTEGER / 60) - 1440) throw new Error('Daily bonus counter overflow')
      const state = quota(this.policy(), next)
      await this.save(next)
      return state
    })
  }

  flush(): Promise<void> {
    return this.serial(async () => {
      const day = await this.day()
      if (this.dirty) await this.save(day)
    })
  }

  record(seconds: number, persist = true): Promise<AppTimeState> {
    return this.serial(async () => {
      if (!validCounter(seconds) || seconds > 60) throw new Error('Invalid measured app time interval')
      const day = await this.day()
      const policy = this.policy()
      const next = { ...day, seconds: policy.enabled ? day.seconds + seconds : day.seconds }
      if (!validCounter(next.seconds)) throw new Error('App time counter overflow')
      const state = quota(policy, next)
      if (next.seconds !== day.seconds) {
        if (persist) await this.save(next)
        else {
          this.current = next
          this.dirty = true
        }
      }
      return state
    })
  }
}
