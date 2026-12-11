import { randomUUID } from 'node:crypto'
import { AppTimeBudget, type AppTimeAction, type AppTimeProvider, type AppTimeState, localDay } from './app-time'

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
const ID = /^[a-z][a-z0-9-]{1,30}$/
export interface AppTimeSettings {
  enabled: boolean
  apps: string[]
  limitsMinutes: Record<(typeof DAY_KEYS)[number], number>
}
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const validMinutes = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1440
export function parseAppTimeSettings(value: unknown): AppTimeSettings | null {
  if (!object(value) || typeof value.enabled !== 'boolean' || !Array.isArray(value.apps) || value.apps.length > 100 || !value.apps.every((id) => typeof id === 'string' && ID.test(id)) || !object(value.limitsMinutes)) return null
  const limits = value.limitsMinutes
  if (!DAY_KEYS.every((day) => validMinutes(limits[day]))) return null
  return { enabled: value.enabled, apps: [...new Set(value.apps as string[])], limitsMinutes: Object.fromEntries(DAY_KEYS.map((day) => [day, limits[day]])) as AppTimeSettings['limitsMinutes'] }
}
export function parseAppTimeWeekdayLimit(value: unknown): { weekday: (typeof DAY_KEYS)[number]; minutes: number } | null {
  if (!object(value) || Object.keys(value).some((key) => key !== 'weekday' && key !== 'minutes') || typeof value.weekday !== 'string' || !DAY_KEYS.includes(value.weekday as (typeof DAY_KEYS)[number]) || !validMinutes(value.minutes)) return null
  return { weekday: value.weekday as (typeof DAY_KEYS)[number], minutes: value.minutes }
}
export const defaultAppTimeSettings = (): AppTimeSettings => ({ enabled: false, apps: [], limitsMinutes: { sun: 30, mon: 30, tue: 30, wed: 30, thu: 30, fri: 30, sat: 30 } })
export const appTimePolicy = (settings: AppTimeSettings, now: Date) => ({ enabled: settings.enabled, limitMinutes: settings.limitsMinutes[DAY_KEYS[now.getDay()]] })

export type ActivityRequest = { action: 'open' | 'tick' | 'close'; id: string; session?: string }
export function parseActivityRequest(value: unknown): ActivityRequest | null {
  if (!object(value) || typeof value.id !== 'string' || !ID.test(value.id)) return null
  if (value.action === 'open' && value.session === undefined) return { action: 'open', id: value.id }
  if ((value.action === 'tick' || value.action === 'close') && typeof value.session === 'string' && /^[a-f0-9-]{36}$/.test(value.session)) return { action: value.action, id: value.id, session: value.session }
  return null
}
type ActivityResult = { allowed: boolean; session?: string; reason?: string }
type Active = { id: string; session: string; last: number; day: string; flushed: number }

/** A single local display lease; the server, not the browser, measures time. No periodic task while idle. */
export class AppTimeActivity implements AppTimeProvider {
  private active?: Active
  private fraction = 0
  private fractionDay = ''
  private expiry?: NodeJS.Timeout
  private chain: Promise<unknown> = Promise.resolve()
  constructor(private readonly budget: AppTimeBudget, private readonly settings: () => AppTimeSettings, private readonly quiet: () => Promise<boolean>, private readonly now: () => Date = () => new Date(), private readonly mono: () => number = () => performance.now()) {}

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn)
    this.chain = next.catch(() => undefined)
    return next
  }
  private armExpiry(): void {
    clearTimeout(this.expiry)
    const session = this.active?.session
    if (!session) return
    this.expiry = setTimeout(() => {
      void this.serial(async () => {
        if (this.active?.session === session && this.mono() - this.active.last >= 8000) await this.end()
      }).catch(() => undefined)
    }, 8100)
    this.expiry.unref()
  }
  private async end(): Promise<void> {
    clearTimeout(this.expiry)
    this.expiry = undefined
    this.active = undefined
    await this.budget.flush()
  }
  private async account(): Promise<AppTimeState> {
    const active = this.active
    if (!active) return this.budget.state()
    const stamp = this.mono()
    const elapsed = stamp - active.last
    const now = this.now()
    const day = localDay(now)
    if (elapsed < 0 || elapsed > 8000) {
      await this.end()
      return this.budget.state()
    }
    let total = elapsed + (this.fractionDay === day ? this.fraction : 0)
    if (active.day !== day) {
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
      total = Math.min(elapsed, Math.max(0, now.getTime() - midnight))
      active.day = day
    }
    active.last = stamp
    const seconds = Math.floor(total / 1000)
    this.fraction = total % 1000
    this.fractionDay = day
    const persist = stamp - active.flushed >= 30000
    const state = await this.budget.record(seconds, false)
    if (persist) {
      await this.budget.flush()
      active.flushed = stamp
    }
    return state
  }
  state(): Promise<AppTimeState> { return this.serial(() => this.budget.state()) }
  apply(action: AppTimeAction): Promise<AppTimeState> {
    return this.serial(async () => {
      await this.account()
      if (action.action === 'reset_games_today') this.fraction = 0
      return this.budget.apply(action)
    })
  }
  activity(request: ActivityRequest, local: boolean): Promise<ActivityResult> {
    return this.serial(async () => {
      const settings = this.settings()
      const limited = settings.enabled && settings.apps.includes(request.id)
      if (request.action === 'open') {
        // A remote display may still use all unselected apps, but cannot open a quota-controlled game.
        if (!limited) return { allowed: true }
        if (!local) return { allowed: false, reason: 'local_display_only' }
        await this.account()
        await this.end()
        const state = await this.budget.state()
        if (await this.quiet()) return { allowed: false, reason: 'quiet' }
        if (state.remaining_seconds_today === 0) return { allowed: false, reason: 'game_daily_limit' }
        const stamp = this.mono()
        this.active = { id: request.id, session: randomUUID(), last: stamp, day: localDay(this.now()), flushed: stamp }
        this.armExpiry()
        return { allowed: true, session: this.active.session }
      }
      if (!local || !this.active || this.active.id !== request.id || this.active.session !== request.session) return { allowed: false, reason: 'invalid_session' }
      const state = await this.account()
      if (request.action === 'close') {
        await this.end()
        return { allowed: true }
      }
      if (!this.active || !limited || await this.quiet() || state.remaining_seconds_today === 0) {
        await this.end()
        return { allowed: false, reason: state.remaining_seconds_today === 0 ? 'game_daily_limit' : 'session_ended' }
      }
      this.armExpiry()
      return { allowed: true, session: this.active.session }
    })
  }
}
