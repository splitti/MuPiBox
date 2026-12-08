// The weather, detail page of the display part (SMHI only): the forecast of the next days as a table and as charts of the temperature,
// the precipitation and the wind. It opens over the dials when you tap one of them (the temperature dial opens the temperature chart, the
// rain dial the precipitation chart, the wind dials the wind chart, the others the table: a line for each day as on the page of SMHI, a
// tap shows the hours of the day). The data come from the API part
// (`/forecast`, see `smhiForecast` in api.js): one step per hour for the first days, later one per 3, 6 and 12 hours. A fifth tab, the
// radar, is the map (map.js).

import { mountMap } from './map.js'
import { symbolSvg } from './symbols.js'

const HOUR_MS = 3600 * 1000
const DAY_MS = 24 * HOUR_MS
export { symbolSvg }
/** How wide a day is in a chart: the charts are wider than the page and scroll sideways. */
export const PX_PER_DAY = 260
const AXIS_WIDTH = 54
const PAD = 14 // the room before the first and after the last step
const TOP = 36 // above the plot (the wind arrows)
const BOTTOM = 44 // under the plot (the hours and the days)

export const TABS = ['table', 'temp', 'rain', 'wind', 'radar']

/** The tab that a dial opens: the charts of the temperature, the rain and the wind; the table for the others. */
export function tabForDial(id) {
  return id === 'temp' ? 'temp' : id === 'rain' ? 'rain' : id === 'wind' || id === 'dir' ? 'wind' : 'table'
}

/** A number as text with the decimal sign of the language ("–" when it is missing). */
export function formatNumber(value, digits = 1, decimal = ',') {
  return Number.isFinite(value) ? value.toFixed(digits).replace('.', decimal) : '–'
}

/** A scale with round steps that holds `lo` and `hi`: `{ min, max, ticks }`. */
export function niceScale(lo, hi, count = 5) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: 0, max: 1, ticks: [0, 1] }
  if (hi - lo < 1e-9) hi = lo + 1
  const raw = (hi - lo) / count
  const magnitude = 10 ** Math.floor(Math.log10(raw))
  const norm = raw / magnitude
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * magnitude
  const min = Math.floor(lo / step + 1e-9) * step
  const max = Math.ceil(hi / step - 1e-9) * step
  const n = Math.round((max - min) / step)
  return { min: Number(min.toFixed(10)), max: Number(max.toFixed(10)), ticks: Array.from({ length: n + 1 }, (_, i) => Number((min + i * step).toFixed(10))) }
}

/** What a time zone says about a moment: the hour of the day, the day of the month and the month there (the box's own zone when unknown). */
export function localParts(ms, zone) {
  const options = { hour: 'numeric', day: 'numeric', month: 'numeric', hourCycle: 'h23' }
  let parts
  try {
    parts = new Intl.DateTimeFormat('en-GB', zone ? { ...options, timeZone: zone } : options).formatToParts(ms)
  } catch {
    parts = new Intl.DateTimeFormat('en-GB', options).formatToParts(ms)
  }
  const get = (type) => Number(parts.find((p) => p.type === type)?.value)
  return { hour: get('hour') % 24, day: get('day'), month: get('month') }
}

/** The moments (ms) at which a day begins in the time zone, between `from` and `to`; the first is the one before or at `from`. */
export function dayStarts(from, to, zone) {
  const out = []
  let t = Math.floor(from / HOUR_MS) * HOUR_MS
  for (; t <= to; t += HOUR_MS) if (localParts(t, zone).hour === 0) out.push(t)
  // (the day `from` lies in began before it: the first start is then in front of the first one found)
  if (out.length === 0) out.push(from)
  else if (out[0] > from) out.unshift(out[0] - DAY_MS)
  return out
}

/** The steps of the forecast grouped by the day they fall in (in the time zone of the place): `[{ start, items }]`. */
export function groupByDay(hours, zone) {
  const days = []
  let key = ''
  for (const h of hours) {
    const p = localParts(h.t, zone)
    const k = `${p.month}-${p.day}`
    if (k !== key) {
      days.push({ start: h.t, items: [] })
      key = k
    }
    days.at(-1).items.push(h)
  }
  return days
}

/** The name of a day in the language: "Mi 2.12." (the short weekday, the day and the month). */
export function dayLabel(ms, zone, lang) {
  const options = { weekday: 'short', day: 'numeric', month: 'numeric' }
  try {
    return new Intl.DateTimeFormat(lang, zone ? { ...options, timeZone: zone } : options).format(ms)
  } catch {
    return new Intl.DateTimeFormat('en', options).format(ms)
  }
}

export const hourLabel = (ms, zone) => String(localParts(ms, zone).hour).padStart(2, '0')

// ---------- the charts ----------

const COLORS = { temp: '#ff8a3d', rain: '#3b9cff', wind: '#2ec4b6', gust: '#ff6b6b', zero: '#4aa3ff' }

/**
 * What a chart shows: the values of the steps in the chosen unit, `{ key, unit, decimals, values }` with a scale that holds them.
 * `conv` counts the answers of the box over: `{ temp(v), rain(v), wind(v), units: { temp, rain, wind, press }, decimals: { ... }, decimal }`.
 */
export function chartOf(kind, hours, conv) {
  const col = (key, f) => hours.map((h) => (Number.isFinite(h[key]) ? f(h[key]) : null))
  const bounds = (lists) => {
    const all = lists.flat().filter((v) => Number.isFinite(v))
    return all.length ? [Math.min(...all), Math.max(...all)] : [0, 1]
  }
  if (kind === 'temp') {
    const values = col('temp', conv.temp)
    const [lo, hi] = bounds([values])
    return { kind, unit: conv.units.temp, decimals: 0, series: { temp: values }, scale: niceScale(lo, hi, 5) }
  }
  if (kind === 'rain') {
    const values = col('rain', conv.rain)
    const [, hi] = bounds([values])
    // (a scale of at least 2 mm: a drizzle does not look like a storm)
    const scale = niceScale(0, Math.max(hi, conv.rain(2)), 4)
    return { kind, unit: conv.units.rain, decimals: conv.decimals.rain, series: { rain: values }, scale }
  }
  const wind = col('wind', conv.wind)
  const gust = col('gust', conv.wind)
  const [, hi] = bounds([wind, gust])
  return { kind: 'wind', unit: conv.units.wind, decimals: 0, series: { wind, gust }, scale: niceScale(0, Math.max(hi, conv.wind(10)), 4) }
}

const chartSize = (hours, height) => {
  const first = hours[0]
  const last = hours.at(-1)
  const t0 = Math.min(first.t, first.from ?? first.t)
  return { t0, width: Math.ceil(PAD * 2 + ((last.t - t0) / DAY_MS) * PX_PER_DAY), plotHeight: Math.max(60, height - TOP - BOTTOM) }
}

/**
 * Draws a chart into two canvases: a narrow one with the scale at the left (it stays where it is) and a wide one with the plot, which the
 * page scrolls sideways. `o`: `{ kind, hours, conv, zone, lang, tx, height, color, scale }`; returns `{ axis, plot }`.
 */
export function renderChart(o) {
  const { hours, conv, zone, lang, height, color } = o
  const chart = chartOf(o.kind, hours, conv)
  const { t0, width, plotHeight } = chartSize(hours, height)
  const x = (t) => PAD + ((t - t0) / DAY_MS) * PX_PER_DAY
  const { min, max, ticks } = chart.scale
  const y = (v) => TOP + plotHeight - ((v - min) / (max - min)) * plotHeight
  const dpr = Math.max(1, Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1))
  const make = (w) => {
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(height * dpr)
    canvas.style.cssText = `width:${w}px;height:${height}px;display:block`
    const ctx = canvas.getContext('2d')
    ctx.scale(dpr, dpr)
    return { canvas, ctx }
  }
  const { canvas: axis, ctx: a } = make(AXIS_WIDTH)
  const { canvas: plot, ctx: c } = make(width)
  const font = (size, weight = 500) => `${weight} ${size}px sans-serif`
  const line = 'rgba(128,128,128,0.28)'

  // the scale: lines through the plot, the numbers in the narrow canvas
  a.fillStyle = color
  a.font = font(13)
  a.textAlign = 'right'
  a.textBaseline = 'middle'
  c.lineWidth = 1
  for (const tick of ticks) {
    c.strokeStyle = line
    c.beginPath()
    c.moveTo(0, Math.round(y(tick)) + 0.5)
    c.lineTo(width, Math.round(y(tick)) + 0.5)
    c.stroke()
    a.fillText(formatNumber(tick, Math.abs(tick % 1) > 1e-9 ? 1 : 0, conv.decimal), AXIS_WIDTH - 6, y(tick))
  }
  a.textAlign = 'right'
  a.textBaseline = 'alphabetic'
  a.font = font(12, 700)
  a.fillText(chart.unit, AXIS_WIDTH - 6, 16)

  // the days: a line where each begins, its name in the middle of it; the hours 6, 12 and 18 small under the plot
  const t1 = hours.at(-1).t
  const starts = dayStarts(t0, t1, zone)
  c.textAlign = 'center'
  c.textBaseline = 'alphabetic'
  starts.forEach((start, i) => {
    const next = starts[i + 1] ?? start + DAY_MS
    if (start > t0) {
      c.strokeStyle = 'rgba(128,128,128,0.5)'
      c.beginPath()
      c.moveTo(Math.round(x(start)) + 0.5, TOP)
      c.lineTo(Math.round(x(start)) + 0.5, height - 8)
      c.stroke()
    }
    const left = Math.max(x(start), 0)
    const right = Math.min(x(next), width)
    c.fillStyle = color
    c.font = font(14, 700)
    if (right - left > 50) c.fillText(dayLabel(start + 12 * HOUR_MS, zone, lang), (left + right) / 2, height - 8)
    c.font = font(12)
    c.globalAlpha = 0.7
    for (const h of [6, 12, 18]) {
      const at = start + h * HOUR_MS
      if (at > t0 && at <= t1 && x(at) < right) c.fillText(String(h), x(at), height - 26)
    }
    c.globalAlpha = 1
  })

  const path = (values) => {
    c.beginPath()
    let pen = false
    hours.forEach((h, i) => {
      const v = values[i]
      if (!Number.isFinite(v)) {
        pen = false
        return
      }
      if (pen) c.lineTo(x(h.t), y(v))
      else c.moveTo(x(h.t), y(v))
      pen = true
    })
  }

  if (chart.kind === 'temp') {
    const values = chart.series.temp
    if (min < 0 && max > 0) {
      c.strokeStyle = COLORS.zero
      c.setLineDash([6, 5])
      c.beginPath()
      c.moveTo(0, y(0))
      c.lineTo(width, y(0))
      c.stroke()
      c.setLineDash([])
    }
    // (a soft area under the line)
    const base = y(Math.max(min, Math.min(0, max)))
    const gradient = c.createLinearGradient(0, TOP, 0, TOP + plotHeight)
    gradient.addColorStop(0, 'rgba(255,138,61,0.30)')
    gradient.addColorStop(1, 'rgba(255,138,61,0.02)')
    path(values)
    const lastIndex = values.map((v, i) => (Number.isFinite(v) ? i : -1)).filter((i) => i >= 0).at(-1)
    const firstIndex = values.findIndex((v) => Number.isFinite(v))
    if (firstIndex >= 0) {
      c.lineTo(x(hours[lastIndex].t), base)
      c.lineTo(x(hours[firstIndex].t), base)
      c.closePath()
      c.fillStyle = gradient
      c.fill()
    }
    c.strokeStyle = COLORS.temp
    c.lineWidth = 2.5
    c.lineJoin = 'round'
    path(values)
    c.stroke()
    // (the highest and the lowest value of each day)
    c.font = font(13, 700)
    c.fillStyle = color
    c.textAlign = 'center'
    starts.forEach((start, i) => {
      const end = starts[i + 1] ?? start + DAY_MS
      const idx = hours.map((h, k) => k).filter((k) => hours[k].t >= start && hours[k].t < end && Number.isFinite(values[k]))
      if (idx.length < 2) return
      const hi = idx.reduce((m, k) => (values[k] > values[m] ? k : m), idx[0])
      const lo = idx.reduce((m, k) => (values[k] < values[m] ? k : m), idx[0])
      c.textBaseline = 'bottom'
      c.fillText(formatNumber(values[hi], 0, conv.decimal), x(hours[hi].t), y(values[hi]) - 6)
      if (lo !== hi) {
        c.textBaseline = 'top'
        c.fillText(formatNumber(values[lo], 0, conv.decimal), x(hours[lo].t), y(values[lo]) + 6)
      }
    })
  } else if (chart.kind === 'rain') {
    const values = chart.series.rain
    c.fillStyle = COLORS.rain
    hours.forEach((h, i) => {
      const v = values[i]
      if (!Number.isFinite(v) || v <= 0) return
      const left = x(h.from ?? h.t - HOUR_MS)
      const right = x(h.t)
      const top = y(v)
      c.fillRect(left + 0.5, top, Math.max(1.5, right - left - 1), y(0) - top)
    })
    // (the value over a bar that is wide enough for it)
    c.font = font(12, 700)
    c.fillStyle = color
    c.textAlign = 'center'
    c.textBaseline = 'bottom'
    hours.forEach((h, i) => {
      const v = values[i]
      if (!Number.isFinite(v) || v <= 0) return
      const left = x(h.from ?? h.t - HOUR_MS)
      const right = x(h.t)
      if (right - left >= 24) c.fillText(formatNumber(v, conv.decimals.rain, conv.decimal), (left + right) / 2, y(v) - 3)
    })
  } else {
    const { wind, gust } = chart.series
    c.lineJoin = 'round'
    c.strokeStyle = COLORS.gust
    c.lineWidth = 1.8
    c.setLineDash([5, 4])
    path(gust)
    c.stroke()
    c.setLineDash([])
    c.strokeStyle = COLORS.wind
    c.lineWidth = 2.5
    path(wind)
    c.stroke()
    // (arrows along the top: where the wind blows to - at least 46 px apart)
    c.strokeStyle = color
    c.fillStyle = color
    c.lineWidth = 1.6
    let lastX = -999
    hours.forEach((h) => {
      const px = x(h.t)
      if (!Number.isFinite(h.dir) || px - lastX < 46) return
      lastX = px
      c.save()
      c.translate(px, 16)
      c.rotate(((h.dir + 180) * Math.PI) / 180)
      c.beginPath()
      c.moveTo(0, 9)
      c.lineTo(0, -9)
      c.stroke()
      c.beginPath()
      c.moveTo(0, -11)
      c.lineTo(-4.5, -3)
      c.lineTo(4.5, -3)
      c.closePath()
      c.fill()
      c.restore()
    })
  }
  // (the legend of the wind chart is a line of the page above it; the unit stands over the scale)
  return { axis, plot }
}

// ---------- the table ----------

/** The table of the forecast: a head with the quantities and their units, a line for each step, a line for each new day (not with `days: false`). */
export function renderTable(o) {
  const { hours, conv, zone, lang, tx } = o
  const withDays = o.days !== false
  const table = document.createElement('table')
  table.style.cssText = 'border-collapse:collapse;width:100%;font:500 18px/1.15 var(--ion-font-family,inherit);font-variant-numeric:tabular-nums'
  const head = document.createElement('thead')
  const cells = [
    ['', ''],
    ['', ''],
    [tx.temp, conv.units.temp],
    [tx.precip, conv.units.rain],
    [tx.windChart, conv.units.wind],
    [tx.hum, '%'],
    [tx.baro, conv.units.press],
  ]
  head.innerHTML = `<tr>${cells.map(([name, unit]) => `<th style="position:sticky;top:0;background:var(--detail-bg,#111);padding:6px 6px;text-align:center;font-weight:700;font-size:16px;line-height:1.15;white-space:nowrap">${name}${unit ? `<br><span style="font-weight:500;opacity:.7;font-size:14px">${unit}</span>` : ''}</th>`).join('')}</tr>`
  table.append(head)
  const body = document.createElement('tbody')
  const td = (html, extra = '') => `<td style="padding:4px 6px;text-align:center;border-bottom:1px solid rgba(128,128,128,.22);white-space:nowrap;${extra}">${html}</td>`
  for (const day of groupByDay(hours, zone)) {
    if (withDays) {
      const sep = document.createElement('tr')
      sep.innerHTML = `<td colspan="${cells.length}" style="padding:10px 6px 4px;font-weight:700;font-size:15px;background:rgba(128,128,128,.16)">${dayLabel(day.start, zone, lang)}</td>`
      body.append(sep)
    }
    for (const h of day.items) {
      const row = document.createElement('tr')
      const arrow = Number.isFinite(h.dir) ? `<span style="display:inline-block;transform:rotate(${Math.round(h.dir + 180)}deg);margin-left:6px">↑</span>` : ''
      const gust = Number.isFinite(h.gust) ? ` <span style="opacity:.65">(${formatNumber(conv.wind(h.gust), 0, conv.decimal)})</span>` : ''
      const rain = Number.isFinite(h.rain) ? formatNumber(conv.rain(h.rain), conv.decimals.rain, conv.decimal) : '–'
      const pop = Number.isFinite(h.pop) ? ` <span style="opacity:.65">${Math.round(h.pop)} %</span>` : ''
      row.innerHTML =
        td(`${hourLabel(h.t, zone)}`, 'font-weight:700') +
        td(Number.isFinite(h.symbol) ? symbolSvg(h.symbol, 32) : '', 'padding:2px 6px;line-height:0') +
        td(formatNumber(Number.isFinite(h.temp) ? conv.temp(h.temp) : NaN, conv.decimals.temp, conv.decimal), 'font-weight:700') +
        td(`${rain}${pop}`) +
        td(`${formatNumber(Number.isFinite(h.wind) ? conv.wind(h.wind) : NaN, 0, conv.decimal)}${gust}${arrow}`) +
        td(Number.isFinite(h.hum) ? `${Math.round(h.hum)}` : '–') +
        td(Number.isFinite(h.press) ? formatNumber(conv.press(h.press), conv.decimals.press, conv.decimal) : '–')
      body.append(row)
    }
  }
  table.append(body)
  return table
}

// ---------- the days (as on the page of SMHI: one line for each day, a tap shows the hours) ----------

const mod = (a, n) => ((a % n) + n) % n

/** The day of the month, the month and the year of a moment in the time zone: `{ y, m, d }`. */
export function localDate(ms, zone) {
  const options = { year: 'numeric', month: 'numeric', day: 'numeric' }
  let parts
  try {
    parts = new Intl.DateTimeFormat('en-GB', zone ? { ...options, timeZone: zone } : options).formatToParts(ms)
  } catch {
    parts = new Intl.DateTimeFormat('en-GB', options).formatToParts(ms)
  }
  const get = (type) => Number(parts.find((p) => p.type === type)?.value)
  return { y: get('year'), m: get('month'), d: get('day') }
}

/**
 * Sunrise and sunset (ms; null where the sun does not rise or set that day) of a day (`y`, `m` 1 - 12, `d`) at a place: the almanac
 * formula, good to a minute or two. The moments are those nearest to the middle of the day at the place.
 */
export function sunTimes(y, m, d, lat, lon) {
  const rad = Math.PI / 180
  const n = Math.floor((275 * m) / 9) - Math.floor((m + 9) / 12) * (1 + Math.floor((y - 4 * Math.floor(y / 4) + 2) / 3)) + d - 30
  const lngHour = lon / 15
  const noon = Date.UTC(y, m - 1, d, 12) - lngHour * HOUR_MS
  const event = (rising) => {
    const t = n + ((rising ? 6 : 18) - lngHour) / 24
    const mean = 0.9856 * t - 3.289
    const L = mod(mean + 1.916 * Math.sin(mean * rad) + 0.02 * Math.sin(2 * mean * rad) + 282.634, 360)
    let ra = mod(Math.atan(0.91764 * Math.tan(L * rad)) / rad, 360)
    ra = (ra + Math.floor(L / 90) * 90 - Math.floor(ra / 90) * 90) / 15
    const sinDec = 0.39782 * Math.sin(L * rad)
    const cosDec = Math.cos(Math.asin(sinDec))
    const cosH = (Math.cos(90.833 * rad) - sinDec * Math.sin(lat * rad)) / (cosDec * Math.cos(lat * rad))
    if (!(cosH >= -1 && cosH <= 1)) return null
    const hour = (rising ? 360 - Math.acos(cosH) / rad : Math.acos(cosH) / rad) / 15
    const ut = mod(hour + ra - 0.06571 * t - 6.622 - lngHour, 24)
    let ms = Date.UTC(y, m - 1, d) + ut * HOUR_MS
    while (ms - noon > 12 * HOUR_MS) ms -= DAY_MS
    while (noon - ms > 12 * HOUR_MS) ms += DAY_MS
    return ms
  }
  return { rise: event(true), set: event(false) }
}

/** The symbol that stands for a day: the one that comes most often by day, but a rain, snow or thunder symbol (8 and up) wins over a dry one. */
export function symbolOfDay(symbols) {
  const list = symbols.filter((s) => Number.isFinite(s))
  const wet = list.filter((s) => s >= 8)
  const from = wet.length > 0 ? wet : list
  const count = new Map()
  for (const s of from) count.set(s, (count.get(s) ?? 0) + 1)
  let best = null
  for (const [s, n] of count) if (best === null || n > count.get(best)) best = s
  return best
}

/**
 * The days of the forecast with what SMHI shows for each: `[{ start, items, low, high, symbol, wind, gust, dir, rain, rainMin, rainMax, pop,
 * rise, set }]` in the units of the box's answer (°C, km/h, mm). The steps that end between nine and six o'clock stand for the day (all of
 * them when there are none), the wind is the mean of the day with the gust of the day, the rain the sum of the steps with the range the
 * model expects for the sum.
 */
export function summaryOf(hours, zone, lat, lon) {
  return groupByDay(hours, zone).map(({ start, items }) => {
    const col = (key) => items.map((h) => h[key]).filter((v) => Number.isFinite(v))
    const temps = col('temp')
    const day = items.filter((h) => {
      const hour = localParts(h.t, zone).hour
      return hour >= 9 && hour <= 18
    })
    const sample = day.length > 0 ? day : items
    // (the direction: the mean of the wind vectors, so that a wind from 350 and one from 10 give north)
    let x = 0
    let y = 0
    let speed = 0
    let n = 0
    for (const h of items) {
      if (!Number.isFinite(h.wind)) continue
      speed += h.wind
      n++
      if (Number.isFinite(h.dir)) {
        x += Math.sin((h.dir * Math.PI) / 180) * (h.wind + 0.1)
        y += Math.cos((h.dir * Math.PI) / 180) * (h.wind + 0.1)
      }
    }
    const rain = col('rain').reduce((a, b) => a + b, 0)
    // (the range of the rain: the middle of the lowest and the highest sum, as wide as the steps are together if their errors are independent -
    // not the sum of all the highest, which no day reaches)
    let mid = 0
    let spread = 0
    for (const h of items) {
      const mean = Number.isFinite(h.rain) ? h.rain : 0
      const lo = Number.isFinite(h.rainMin) ? h.rainMin : mean
      const hi = Number.isFinite(h.rainMax) ? h.rainMax : mean
      mid += (lo + hi) / 2
      spread += ((hi - lo) / 2) ** 2
    }
    spread = Math.sqrt(spread)
    const gusts = col('gust')
    const pops = col('pop')
    const date = localDate(start, zone)
    const sun = Number.isFinite(lat) && Number.isFinite(lon) ? sunTimes(date.y, date.m, date.d, lat, lon) : { rise: null, set: null }
    return {
      start,
      items,
      low: temps.length > 0 ? Math.min(...temps) : null,
      high: temps.length > 0 ? Math.max(...temps) : null,
      symbol: symbolOfDay(sample.map((h) => h.symbol)),
      wind: n > 0 ? speed / n : null,
      gust: gusts.length > 0 ? Math.max(...gusts) : null,
      dir: x === 0 && y === 0 ? null : mod((Math.atan2(x, y) * 180) / Math.PI, 360),
      rain,
      rainMin: Math.max(0, Math.min(mid - spread, rain)),
      rainMax: Math.max(mid + spread, rain),
      pop: pops.length > 0 ? Math.max(...pops) : null,
      rise: sun.rise,
      set: sun.set,
    }
  })
}

const capital = (text) => (text ? text[0].toLocaleUpperCase() + text.slice(1) : text)

/** The time of day of a moment in a time zone ("08:30"), or "–". */
function clockOf(ms, zone) {
  if (!Number.isFinite(ms)) return '–'
  const options = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
  try {
    return new Intl.DateTimeFormat('en-GB', zone ? { ...options, timeZone: zone } : options).format(ms)
  } catch {
    return new Intl.DateTimeFormat('en-GB', options).format(ms)
  }
}

/** The rain of a day as SMHI writes it: whole millimetres, "1 – 2" for a range, "0" when there is next to none. */
export function rainRange(day, conv) {
  const digits = conv.units.rain === 'mm' ? 0 : conv.decimals.rain
  const lo = conv.rain(day.rainMin)
  const hi = conv.rain(day.rainMax)
  const a = formatNumber(lo, digits, conv.decimal)
  const b = formatNumber(hi, digits, conv.decimal)
  if (!(day.rainMax >= 0.5)) return '0'
  return a === b ? a : `${a} – ${b}`
}

const CHEVRON = '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const ROW_COLUMNS = 'grid-template-columns:2.1fr .8fr 1fr 1.6fr 1.5fr 1.5fr 40px'

/**
 * The page of the days: a line for each day with the symbol, the lowest and the highest temperature, the wind with its gusts, the rain, the
 * times of the sun; a tap on a line (or the button on top for all) shows the hours of the day. Not wider than a table should be, in the
 * middle of the page. `o`: `{ hours, conv, zone, lang, tx, lat, lon }`.
 */
export function renderSummary(o) {
  const { hours, conv, zone, lang, tx } = o
  const wrap = document.createElement('div')
  wrap.style.cssText = 'max-width:1240px;margin:0 auto;font:500 18px/1.2 var(--ion-font-family,inherit);font-variant-numeric:tabular-nums'
  const all = document.createElement('button')
  all.type = 'button'
  all.style.cssText = 'margin:2px 0 8px;min-height:44px;padding:0 18px;border:1px solid rgba(128,128,128,.55);border-radius:6px;background:transparent;color:inherit;font:600 18px/1 var(--ion-font-family,inherit);-webkit-tap-highlight-color:transparent'
  const head = document.createElement('div')
  const cell = (html, align = 'center', extra = '') => `<div style="text-align:${align};${extra}">${html}</div>`
  const unit = (text) => ` <span style="font-weight:500;opacity:.65;font-size:14px">${text}</span>`
  head.style.cssText = `display:grid;${ROW_COLUMNS};align-items:center;padding:8px 6px;border-top:1px solid rgba(128,128,128,.4);border-bottom:1px solid rgba(128,128,128,.4);font-weight:700;font-size:16px`
  head.innerHTML = [cell(tx.dayCol, 'left', 'padding-left:6px'), cell(''), cell(tx.lowHigh), cell(`${tx.windChart} (${tx.gusts})${unit(conv.units.wind)}`), cell(`${tx.precip}${unit(conv.units.rain)}`), cell(tx.sunTimes), cell('')].join('')
  wrap.append(all, head)
  const rows = []
  const compass = Array.isArray(tx.compass) ? tx.compass : []
  const names = (ms) => {
    const make = (options) => {
      try {
        return new Intl.DateTimeFormat(lang, zone ? { ...options, timeZone: zone } : options).format(ms)
      } catch {
        return new Intl.DateTimeFormat('en', options).format(ms)
      }
    }
    return { weekday: capital(make({ weekday: 'long' })), date: make({ day: 'numeric', month: 'long' }) }
  }
  for (const day of summaryOf(hours, zone, o.lat, o.lon)) {
    const section = document.createElement('div')
    section.style.cssText = 'border-bottom:1px solid rgba(128,128,128,.4)'
    const line = document.createElement('div')
    line.style.cssText = `display:grid;${ROW_COLUMNS};align-items:center;min-height:66px;padding:4px 6px;cursor:pointer;-webkit-tap-highlight-color:transparent`
    const { weekday, date } = names(day.start)
    const temp = (v) => (Number.isFinite(v) ? `${Math.round(conv.temp(v))}°` : '–')
    const speed = Number.isFinite(day.wind) ? formatNumber(conv.wind(day.wind), 0, conv.decimal) : '–'
    const gust = Number.isFinite(day.gust) ? ` (${formatNumber(conv.wind(day.gust), 0, conv.decimal)})` : ''
    const from = Number.isFinite(day.dir) && compass.length > 0 ? compass[Math.round(day.dir / (360 / compass.length)) % compass.length] : ''
    // (the arrow points the way the wind blows: from the west it points east)
    const arrow = Number.isFinite(day.dir) ? `<span style="display:inline-block;transform:rotate(${Math.round(day.dir + 90)}deg);margin:0 6px">→</span>` : ' '
    const rain = rainRange(day, conv)
    const pop = rain !== '0' && Number.isFinite(day.pop) ? `<span style="opacity:.6;margin-right:12px">${Math.round(day.pop)}%</span>` : ''
    line.innerHTML =
      `<div style="padding-left:6px"><div style="font-weight:700">${weekday}</div><div>${date}</div></div>` +
      cell(Number.isFinite(day.symbol) ? symbolSvg(day.symbol, 44) : '', 'center', 'line-height:0') +
      cell(`${temp(day.low)} / ${temp(day.high)}`) +
      cell(`${from}${arrow}${speed}${gust}`) +
      cell(`${pop}${rain}`, 'center', rain === '0' ? 'opacity:.7' : '') +
      cell(`${clockOf(day.rise, zone)} / ${clockOf(day.set, zone)}`) +
      cell(`<span class="chev" style="display:inline-block;line-height:0;transition:transform .15s">${CHEVRON}</span>`)
    const detail = document.createElement('div')
    detail.style.cssText = 'display:none;padding:0 0 10px'
    const row = { open: false, line, detail, built: false, day }
    const toggle = (open) => {
      row.open = open
      if (open && !row.built) {
        row.built = true
        detail.append(renderTable({ hours: day.items, conv, zone, lang, tx, days: false }))
      }
      detail.style.display = open ? '' : 'none'
      line.querySelector('.chev').style.transform = open ? 'rotate(180deg)' : ''
      line.setAttribute('aria-expanded', String(open))
      all.textContent = rows.every((r) => r.open) ? tx.closeAll : tx.openAll
    }
    row.toggle = toggle
    line.addEventListener('click', () => toggle(!row.open))
    section.append(line, detail)
    wrap.append(section)
    rows.push(row)
  }
  all.textContent = tx.openAll
  all.addEventListener('click', () => {
    const open = !rows.every((r) => r.open)
    for (const r of rows) r.toggle(open)
  })
  return wrap
}

// ---------- the page ----------

/** The colour a page shows behind its content: the first one that is not transparent on the way up (so that the detail page covers the dials). */
function backdropOf(el) {
  for (let node = el; node; node = node.parentElement) {
    const color = getComputedStyle(node).backgroundColor
    if (color && color !== 'transparent' && !/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(color)) return color
  }
  return '#111'
}

/**
 * The detail page over `parent` (the content of the weather page). `o`: `{ conv, tx, lang, initial (the tab to open), onClose, apiUrl, fetchApi }` (the last two for the radar map).
 * `setForecast(answer)` gives it the answer of the box (`null` when there is none); until then it says that it loads.
 */
export function mountDetail(parent, o) {
  const { conv, tx, lang, onClose } = o
  let mapView = null // the map of the radar tab, while it is shown
  let tab = TABS.includes(o.initial) ? o.initial : 'table'
  let answer // undefined: loading; null or without hours: no forecast
  const layer = document.createElement('div')
  const bg = backdropOf(parent)
  layer.style.cssText = `position:absolute;inset:0;z-index:5;display:flex;flex-direction:column;background:${bg};color:inherit`
  layer.style.setProperty('--detail-bg', bg)
  const bar = document.createElement('div')
  // (room at the left for the back arrow of the page, which floats there)
  const BAR_CSS = 'flex:none;display:flex;align-items:center;gap:6px;padding:8px 12px 6px 72px;overflow-x:auto;scrollbar-width:none'
  const BODY_CSS = 'flex:1;min-height:0;position:relative;display:flex'
  bar.style.cssText = BAR_CSS
  const buttons = new Map()
  const tabLabel = { table: tx.table, temp: tx.temp, rain: tx.precip, wind: tx.windChart, radar: tx.radar }
  for (const name of TABS) {
    const b = document.createElement('button')
    b.type = 'button'
    b.textContent = tabLabel[name]
    b.style.cssText = 'min-height:44px;padding:0 16px;border:0;border-radius:22px;font:700 17px/1 var(--ion-font-family,inherit);color:inherit;-webkit-tap-highlight-color:transparent;white-space:nowrap'
    b.addEventListener('click', () => select(name))
    buttons.set(name, b)
    bar.append(b)
  }
  const close = document.createElement('button')
  close.type = 'button'
  close.textContent = '✕'
  close.setAttribute('aria-label', 'close')
  close.style.cssText = 'margin-left:auto;min-width:44px;min-height:44px;border:0;border-radius:22px;background:rgba(128,128,128,.25);color:inherit;font:700 20px/1 sans-serif'
  close.addEventListener('click', () => onClose?.())
  bar.append(close)
  const legend = document.createElement('div')
  legend.style.cssText = 'flex:none;min-height:0;display:flex;gap:18px;padding:0 16px 0 72px;font:500 14px/1 var(--ion-font-family,inherit);opacity:.85'
  const body = document.createElement('div')
  body.style.cssText = BODY_CSS
  layer.append(bar, legend, body)
  parent.append(layer)

  const message = (text) => {
    mapView?.destroy()
    mapView = null
    body.textContent = ''
    const d = document.createElement('div')
    d.style.cssText = 'margin:auto;font:500 18px/1.3 var(--ion-font-family,inherit);opacity:.8;text-align:center;padding:0 24px'
    d.textContent = text
    body.append(d)
  }

  const swatch = (css, text) => {
    const item = document.createElement('span')
    item.style.cssText = 'display:inline-flex;align-items:center;gap:6px'
    const s = document.createElement('span')
    s.style.cssText = `display:inline-block;width:26px;height:0;border-top:${css}`
    item.append(s, text)
    return item
  }

  let drawn = ''
  const render = () => {
    // (the map runs up to the top edge of the page, the tabs float over it)
    const full = tab === 'radar'
    bar.style.cssText = full ? `${BAR_CSS};position:absolute;top:0;left:0;right:0;z-index:3;pointer-events:none` : BAR_CSS
    body.style.cssText = full ? 'position:absolute;inset:0;display:flex' : BODY_CSS
    const idle = full ? 'rgba(0,0,0,.62)' : 'rgba(128,128,128,.25)'
    for (const [name, b] of buttons) {
      b.style.background = name === tab ? '#2f80ed' : idle
      b.style.color = name === tab || full ? '#fff' : 'inherit'
      b.style.pointerEvents = 'auto'
      b.setAttribute('aria-pressed', String(name === tab))
    }
    close.style.background = idle
    close.style.color = full ? '#fff' : 'inherit'
    close.style.pointerEvents = 'auto'
    legend.textContent = ''
    if (answer === undefined) return message(tx.loading)
    const hours = Array.isArray(answer?.hours) ? answer.hours.filter((h) => Number.isFinite(h?.t)) : []
    // (the radar needs the place, not the steps)
    if (tab === 'radar' ? !(Number.isFinite(answer?.lat) && Number.isFinite(answer?.lon)) : hours.length === 0) return message(tx.noForecast)
    const zone = answer.zone
    const color = getComputedStyle(layer).color
    // (the legend first: it takes room from the chart)
    if (tab === 'wind') legend.append(swatch(`3px solid ${COLORS.wind}`, tx.wind), swatch(`3px dashed ${COLORS.gust}`, tx.gusts))
    // (a little room under the chart for the scroll bar, which would cut the names of the days)
    const height = Math.max(120, (body.clientHeight || 300) - (tab === 'table' ? 0 : 12))
    // (the map follows the size of the page by itself, and keeps where it was dragged to)
    const key = tab === 'radar' ? 'radar' : `${tab}|${body.clientWidth}x${height}`
    if (key === drawn) return
    drawn = key
    mapView?.destroy()
    mapView = null
    body.textContent = ''
    if (tab === 'radar') {
      mapView = mountMap(body, { lat: answer.lat, lon: answer.lon, zone, lang, tx, apiUrl: o.apiUrl, fetchApi: o.fetchApi })
      return
    }
    if (tab === 'table') {
      const scroll = document.createElement('div')
      scroll.style.cssText = 'flex:1;min-width:0;overflow-y:auto;overflow-x:hidden;touch-action:pan-y;padding:0 12px 8px;scrollbar-width:thin;scrollbar-color:rgba(128,128,128,.5) transparent'
      scroll.append(renderSummary({ hours, conv, zone, lang, tx, lat: answer.lat, lon: answer.lon }))
      body.append(scroll)
      return
    }
    const { axis, plot } = renderChart({ kind: tab, hours, conv, zone, lang, height, color })
    const scroller = document.createElement('div')
    scroller.style.cssText = 'flex:1;min-width:0;overflow-x:auto;overflow-y:hidden;touch-action:pan-x;scrollbar-width:thin;scrollbar-color:rgba(128,128,128,.5) transparent'
    scroller.append(plot)
    body.append(axis, scroller)
  }

  function select(name) {
    tab = name
    drawn = ''
    render()
  }

  // (the page can change its size while it is open: the charts are as high as the page)
  let timer = null
  const observer =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
          clearTimeout(timer)
          timer = setTimeout(() => {
            if (answer !== undefined) render()
          }, 150)
        })
  observer?.observe(body)
  render()

  return {
    setForecast(next) {
      answer = next
      drawn = ''
      render()
    },
    destroy() {
      mapView?.destroy()
      clearTimeout(timer)
      observer?.disconnect()
      layer.remove()
    },
  }
}
