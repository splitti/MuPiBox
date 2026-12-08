// The weather, display part: a "Wetter" tab after the categories (when a place is chosen in the app) that opens a full-screen page with
// measuring dials - temperature, humidity, wind speed, wind direction, pressure and rain. The dials are the SteelSeries gauges
// (steelseries.js, BSD-2, see LICENSE-steelseries.md), which come with the extension, so the display draws them without the internet;
// the values come from the API part (api.js), which the page asks every minute. With SMHI as the weather server a tap on a dial opens the
// forecast of the next days as a table and as charts (detail.js).

import { TEXTS, textsFor, fill } from './texts.js'
import { mountDetail, tabForDial } from './detail.js'

/**
 * How often the open page asks the box: every minute. The weather servers give new answers in steps of their own (MET Norway about
 * every half hour, Open-Meteo every quarter of an hour); the box keeps the answer until then and counts the values of MET Norway over
 * to the minute, so a question a minute costs the weather server nothing.
 */
export const REFRESH_MS = 60 * 1000

/** The first of the steps that holds the value, else the last: a scale that fits what the dial shows. */
export function pickMax(value, steps) {
  return steps.find((s) => value <= s) ?? steps[steps.length - 1]
}

// The units to choose (the API part always answers in °C, mm, hPa and km/h): how to count over from those, the text on the dial, the
// decimals of the display and the steps of the scale that fits.
export const UNITS = {
  temp: {
    c: { label: '°C', from: (v) => v, decimals: 1 },
    f: { label: '°F', from: (v) => (v * 9) / 5 + 32, decimals: 1 },
  },
  rain: {
    mm: { label: 'mm', from: (v) => v, decimals: 1, steps: [10, 25, 50, 100, 200, 400] },
    inch: { label: 'inch', from: (v) => v / 25.4, decimals: 2, scaleDecimals: 1, steps: [0.5, 1, 2, 4, 8, 16] },
  },
  press: {
    hpa: { label: 'hPa', from: (v) => v, decimals: 1, base: { min: 960, max: 1060, step: 10 } },
    mb: { label: 'mb', from: (v) => v, decimals: 1, base: { min: 960, max: 1060, step: 10 } },
    inhg: { label: 'inHg', from: (v) => v * 0.02953, decimals: 2, scaleDecimals: 1, base: { min: 28, max: 31.5, step: 0.5 } },
    kpa: { label: 'kPa', from: (v) => v / 10, decimals: 2, base: { min: 96, max: 106, step: 1 } },
  },
  wind: {
    kmh: { label: 'km/h', from: (v) => v, decimals: 1, steps: [30, 60, 120, 200] },
    ms: { label: 'm/s', from: (v) => v / 3.6, decimals: 1, steps: [10, 20, 30, 60] },
    mph: { label: 'mph', from: (v) => v * 0.621371, decimals: 1, steps: [20, 40, 80, 120] },
    kn: { label: 'knots', from: (v) => v * 0.539957, decimals: 1, steps: [20, 40, 60, 100] },
  },
}
const UNIT_DEFAULTS = { temp: 'c', rain: 'mm', press: 'hpa', wind: 'kmh' }
const UNIT_KEYS = { temp: 'tempUnit', rain: 'rainUnit', press: 'pressUnit', wind: 'windUnit' }

/** What the detail page needs to count the answers of the box over to the chosen units: the functions, the unit texts and the decimals. */
export function convFor(settings, tx = TEXTS.de) {
  const u = unitsOf(settings)
  const T = UNITS.temp[u.temp]
  const R = UNITS.rain[u.rain]
  const W = UNITS.wind[u.wind]
  const P = UNITS.press[u.press]
  return {
    temp: T.from,
    rain: R.from,
    wind: W.from,
    press: P.from,
    units: { temp: T.label, rain: R.label, wind: W.label, press: P.label },
    decimals: { temp: T.decimals, rain: R.decimals, wind: W.decimals, press: P.decimals },
    decimal: tx.decimal,
  }
}

/** The chosen units of the settings (an unknown or missing one is the default: °C, mm, hPa, km/h). */
export function unitsOf(settings) {
  const out = {}
  for (const kind of Object.keys(UNIT_KEYS)) {
    const wanted = settings?.[UNIT_KEYS[kind]]
    out[kind] = Object.hasOwn(UNITS[kind], wanted) ? wanted : UNIT_DEFAULTS[kind]
  }
  return out
}

/** The scale of the temperature dial: -20 - 40 °C (-20 - 100 °F), wider (in steps of ten, in °F of twenty) when it is colder or warmer. */
export function temperatureScale(value, unit = 'c') {
  const step = unit === 'f' ? 20 : 10
  const base = unit === 'f' ? { min: -20, max: 100 } : { min: -20, max: 40 }
  if (!Number.isFinite(value)) return base
  const pad = step / 2
  return { min: Math.min(base.min, Math.floor((value - pad) / step) * step), max: Math.max(base.max, Math.ceil((value + pad) / step) * step) }
}

/** The scale of the pressure dial: 960 - 1060 hPa (28 - 31.5 inHg, 96 - 106 kPa), wider when the pressure is outside of it. */
export function pressureScale(value, unit = 'hpa') {
  const { min, max, step } = UNITS.press[unit].base
  if (!Number.isFinite(value)) return { min, max }
  return { min: Math.min(min, Math.floor((value - step) / step) * step), max: Math.max(max, Math.ceil((value + step) / step) * step) }
}

const COLD = 'rgb(0,60,200)'
const COOL = 'rgb(0,140,255)'
const MILD = 'rgb(0,175,120)'
const FRESH = 'rgb(120,200,0)'
const WARM = 'rgb(235,205,0)'
const HOT = 'rgb(255,140,0)'
const RED = 'rgb(225,30,0)'
const RANGE = 'rgba(225,30,0,0.28)'

const tempColor = (t) => (t < -10 ? COLD : t < 0 ? COOL : t < 10 ? MILD : t < 20 ? FRESH : t < 25 ? WARM : t < 30 ? HOT : RED)

/** A coloured scale in steps of five degrees (ten in °F): blue when it is cold, over green and yellow to red when it is hot. */
export function temperatureSections(min, max, unit = 'c') {
  const step = unit === 'f' ? 10 : 5
  const out = []
  for (let from = min; from < max; from += step) {
    const middle = from + step / 2
    out.push({ start: from, stop: Math.min(max, from + step), color: tempColor(unit === 'f' ? ((middle - 32) * 5) / 9 : middle) })
  }
  return out
}

const range = (low, high, min, max) => (Number.isFinite(low) && Number.isFinite(high) && high >= low ? [{ start: clamp(low, min, max), stop: clamp(high, min, max), color: RANGE }] : [])

const fmt = (value, digits = 1, decimal = ',') => (Number.isFinite(value) ? value.toFixed(digits).replace('.', decimal) : '–')
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const trendName = (n) => (n > 0 ? 'UP' : n < 0 ? 'DOWN' : 'STEADY')

/** The dials with their scales, coloured sections, areas and texts for an answer of the API part, in the chosen units. */
/** The dials in the order the settings name (comma separated ids): a dial the text does not name, or names twice, comes in its own place after the others. */
export function orderDials(dials, order) {
  const names = typeof order === 'string' ? order.split(',') : []
  const first = names.filter((n, i) => names.indexOf(n) === i).map((n) => dials.find((d) => d.id === n)).filter(Boolean)
  return [...first, ...dials.filter((d) => !first.includes(d))]
}

export function dialsFor(data, units = UNIT_DEFAULTS, tx = TEXTS.de) {
  const U = {
    temp: UNITS.temp[units.temp] ?? UNITS.temp.c,
    rain: UNITS.rain[units.rain] ?? UNITS.rain.mm,
    press: UNITS.press[units.press] ?? UNITS.press.hpa,
    wind: UNITS.wind[units.wind] ?? UNITS.wind.kmh,
  }
  // (a missing value stays missing)
  const to = (unit) => (v) => (Number.isFinite(v) ? unit.from(v) : v)
  const temp = to(U.temp)
  const press = to(U.press)
  const wind = to(U.wind)
  const rain = to(U.rain)
  const tUnit = U.temp === UNITS.temp.f ? 'f' : 'c'
  const pUnit = Object.keys(UNITS.press).find((k) => UNITS.press[k] === U.press)
  const temperature = temp(data.temperature)
  const t = temperatureScale(temperature, tUnit)
  const pressure = press(data.pressure)
  const p = pressureScale(pressure, pUnit)
  const windSpeed = wind(data.windSpeed)
  const windGust = wind(data.windGust)
  const windMax = pickMax(Math.max(windSpeed || 0, windGust || 0), U.wind.steps)
  // (the rain of the last and of the next 24 hours: both are shown, in two displays; the pointer shows the last 24 hours when they are known)
  const rainPast = rain(data.rainPast24)
  const rainNext = rain(data.rainNext24)
  const rainMax = pickMax(Math.max(rainPast || 0, rainNext || 0), U.rain.steps)
  // (a low and a high pressure are the red ends of the scale)
  const warn = 'rgba(225,30,0,0.55)'
  const pLow = press(975)
  const pHigh = press(1045)
  return [
    { id: 'temp', kind: 'radial', title: tx.temp, unit: U.temp.label, min: t.min, max: t.max, value: temperature, decimals: U.temp.decimals, sections: temperatureSections(t.min, t.max, tUnit), areas: range(temp(data.tempMin), temp(data.tempMax), t.min, t.max), minMeasured: temp(data.tempMin), maxMeasured: temp(data.tempMax), trend: data.trend?.temp ?? 0, caption: '' },
    {
      id: 'hum', kind: 'radial', title: tx.hum, unit: '%', min: 0, max: 100, value: data.humidity, decimals: 1,
      sections: [
        { start: 0, stop: 20, color: WARM },
        { start: 20, stop: 30, color: FRESH },
        { start: 30, stop: 70, color: 'rgb(0,170,60)' },
        { start: 70, stop: 85, color: FRESH },
        { start: 85, stop: 100, color: RED },
      ],
      areas: range(data.humMin, data.humMax, 0, 100), minMeasured: data.humMin, maxMeasured: data.humMax, trend: data.trend?.hum ?? 0, caption: '',
    },
    // (the red band: from the wind to the gust)
    { id: 'wind', kind: 'radial', title: tx.wind, unit: U.wind.label, min: 0, max: windMax, value: windSpeed, decimals: U.wind.decimals, sections: [], areas: range(windSpeed, windGust, 0, windMax), trend: null, caption: Number.isFinite(windGust) ? fill(tx.gust, { v: fmt(windGust, U.wind.decimals, tx.decimal), u: U.wind.label }) : '' },
    { id: 'dir', kind: 'direction', title: tx.dir, latest: data.windDir, average: data.windDirAvg, caption: 'legend' },
    { id: 'baro', kind: 'radial', title: tx.baro, unit: U.press.label, min: p.min, max: p.max, value: pressure, decimals: U.press.decimals, scaleDecimals: U.press.scaleDecimals ?? 0, sections: [], areas: [{ start: p.min, stop: pLow, color: warn }, { start: pHigh, stop: p.max, color: warn }], minMeasured: press(data.pressMin), maxMeasured: press(data.pressMax), trend: data.trend?.press ?? 0, caption: '' },
    {
      id: 'rain', kind: 'radial', title: tx.rain, unit: U.rain.label, min: 0, max: rainMax, value: Number.isFinite(rainPast) ? rainPast : rainNext, decimals: U.rain.decimals, scaleDecimals: U.rain.scaleDecimals ?? 0,
      // (two displays instead of the one of the dial, as the wind direction has: the text above each of them and the value in it)
      lcds: [
        { title: tx.last24, text: fmt(rainPast, U.rain.decimals, tx.decimal) },
        { title: tx.next24, text: fmt(rainNext, U.rain.decimals, tx.decimal) },
      ],
      caption: fill(tx.rainIn, { u: U.rain.label }),
      sections: [
        { start: 0, stop: rainMax * 0.5, color: 'rgb(0,170,60)' },
        { start: rainMax * 0.5, stop: rainMax * 0.8, color: WARM },
        { start: rainMax * 0.8, stop: rainMax, color: RED },
      ],
      areas: [], trend: null,
    },
  ]
}

// Two displays one above the other on a dial, as the wind direction has them: the first over the knob with its text above it, the second
// under the knob with its text below it (sizes and places as parts of the dial). They are drawn into a picture that the dial takes as its
// background layer (`customLayer`), so that the pointer moves over them.
const DISPLAY = { width: 0.305, height: 0.12, tops: [0.32, 0.57], textY: [0.285, 0.725] }
const LAYER_PART = 0.831775 // how much of the dial the library gives a background layer (centred)

export function displaysLayer(ss, size, displays, lcdColor, textColor) {
  const side = Math.round(size * LAYER_PART)
  const offset = (size - side) / 2
  const layer = document.createElement('canvas')
  layer.width = side
  layer.height = side
  const ctx = layer.getContext('2d')
  ctx.fillStyle = textColor
  ctx.font = `${Math.round(size * 0.04)}px sans-serif`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  displays.slice(0, 2).forEach((display, n) => {
    const w = Math.round(size * DISPLAY.width)
    const h = Math.round(size * DISPLAY.height)
    const lcd = document.createElement('canvas')
    new ss.DisplaySingle(lcd, { width: w, height: h, lcdColor, unitStringVisible: false, headerStringVisible: false, valuesNumeric: false }).setValue(display.text)
    ctx.drawImage(lcd, Math.round((size - w) / 2 - offset), Math.round(size * DISPLAY.tops[n] - offset))
    ctx.fillText(display.title, size / 2 - offset, size * DISPLAY.textY[n] - offset, w)
  })
  return layer
}

const GAP = 24 // between two dials
const MARGIN = 16 // the least room at the sides of the row
// what a dial needs besides its own height: the line of text under it, the status line at the bottom, the scroll bar
const ROOM = 30 + 26 + 4 + 16

/**
 * How many dials the row shows side by side and how large each is, for a page of the given size. The dials are as large as
 * the height lets them be; on a page that is wide enough for more than two of them (a wide display) the row shows as many as
 * fit - so the distance of two dials stays what it is on the small display - and the whole set when it fits. A narrow page
 * keeps two, as large as the width allows.
 */
export function viewFor(width, height, total = 6) {
  const byHeight = Math.max(120, height - ROOM)
  const fit = Math.floor((width - 2 * MARGIN + GAP) / (byHeight + GAP))
  const n = Math.max(2, Math.min(fit, Math.max(2, total)))
  const size = Math.max(120, Math.floor(Math.min(byHeight, (width - 2 * MARGIN - (n - 1) * GAP) / n)))
  return { n, size }
}

const PROVIDERS = { openmeteo: 'Open-Meteo', metno: 'MET Norway', smhi: 'SMHI', dwd: 'DWD' }

// How the dials look (the settings name the library's own designs in lower case: "shiny_metal" is `FrameDesign.SHINY_METAL`).
// A value the library does not know - an old setting, a newer library - gives the design the dials always had.
export const LOOK_DEFAULTS = {
  frameDesign: ['FrameDesign', 'METAL'],
  backgroundColor: ['BackgroundColor', 'BEIGE'],
  pointerType: ['PointerType', 'TYPE1'],
  pointerColor: ['ColorDef', 'RED'],
  knobType: ['KnobType', 'METAL_KNOB'],
  knobStyle: ['KnobStyle', 'SILVER'],
}

/** The designs of the dials from the settings, as the library's values: `{ frameDesign, backgroundColor, pointerType, pointerColor, knobType, knobStyle }`. */
export function designsOf(ss, settings) {
  const designs = {}
  for (const [key, [group, fallback]] of Object.entries(LOOK_DEFAULTS)) {
    const wanted = typeof settings?.[key] === 'string' ? settings[key].toUpperCase() : ''
    const table = ss[group] ?? {}
    designs[key] = Object.hasOwn(table, wanted) ? table[wanted] : table[fallback]
  }
  return designs
}

export function activate(api) {
  const settings = api.settings()
  const configured = Number.isFinite(settings?.lat) && Number.isFinite(settings?.lon)
  let library = null

  // (a classic script: the library puts `steelseries` on the page)
  const loadLibrary = () =>
    (library ??= new Promise((resolve, reject) => {
      if (window.steelseries) return resolve(window.steelseries)
      const script = document.createElement('script')
      script.src = api.url('steelseries.js')
      script.onload = () => (window.steelseries ? resolve(window.steelseries) : reject(new Error('no steelseries')))
      script.onerror = () => reject(new Error('steelseries.js did not load'))
      document.head.append(script)
    }))

  // (the page is loaded again when settings change - and by "Änderungen übernehmen": it opens again if it was open, or if the box says so)
  const OPEN_KEY = 'mupibox.weather.open'
  const remember = (on) => {
    try {
      if (on) sessionStorage.setItem(OPEN_KEY, '1')
      else sessionStorage.removeItem(OPEN_KEY)
    } catch {
      // (no storage: the page does not open again by itself)
    }
  }

  // (the texts in the language of the box: asked when the page opens, so a change of the language shows at once)
  let tx = TEXTS.en
  let lang = 'en'
  async function loadLanguage() {
    try {
      const response = await fetch(`${api.apiUrl}/config`)
      const config = response.ok ? await response.json() : null
      tx = textsFor(config?.displayLanguage)
      lang = typeof config?.displayLanguage === 'string' && config.displayLanguage ? config.displayLanguage.slice(0, 2) : lang
    } catch {
      // (the last language stays)
    }
  }

  async function open() {
    await loadLanguage()
    remember(true)
    api.overlay.open({
      title: settings?.placeName ? `${tx.title} – ${settings.placeName}` : tx.title,
      // (the dials use the whole height; the back arrow floats in the corner, where the round dial leaves room)
      flush: true,
      mount(content) {
        const box = document.createElement('div')
        box.style.cssText = 'position:absolute;inset:0;display:flex;flex-direction:column'
        // (the dials in a row you swipe through, as the artists' round covers on the start page: two dials are shown side by side
        // in the middle - more on a wide display, as many as fit; when you let go, the row snaps so that the dials nearest to the
        // middle stand there)
        const row = document.createElement('div')
        row.style.cssText = `flex:1;min-height:0;display:flex;align-items:center;gap:${GAP}px;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;touch-action:pan-x;scrollbar-width:thin;scrollbar-color:rgba(255,255,255,.35) transparent;cursor:grab`
        const foot = document.createElement('div')
        foot.style.cssText = 'flex:none;height:30px;display:flex;align-items:center;justify-content:center;font:500 15px/1 var(--ion-font-family,inherit);opacity:.75;padding:0 16px;text-align:center'
        foot.textContent = tx.loading
        box.append(row, foot)
        content.append(box)

        let ss = null
        let data = null
        let closed = false
        // (what each dial showed last: a new answer moves the pointers from there to the new value, as on the club's page)
        const shown = new Map()
        let lastSize = 0
        let lastKey = ''
        let lastValues = '' // the values the dials show, as text
        let total = 6 // how many dials there are (set when they are drawn)
        // (the detail page with the forecast: opened by a tap on a dial, with SMHI as the weather server)
        let detail = null
        let forecast = null
        let forecastAt = 0
        const closeDetail = () => {
          detail?.destroy()
          detail = null
        }
        const openDetail = async (initial) => {
          if (detail) return
          const page = mountDetail(content, { conv: convFor(settings, tx), tx, lang, initial, onClose: closeDetail, apiUrl: api.apiUrl, fetchApi: (path) => api.fetchApi(path) })
          detail = page
          // (the box keeps the forecast for an hour: a page that is opened again within five minutes shows what it has)
          if (!forecast || Date.now() - forecastAt > 5 * 60 * 1000) {
            const answer = await api.fetchApi('/forecast')
            if (answer?.available) {
              forecast = answer
              forecastAt = Date.now()
            }
          }
          if (!closed && detail === page) page.setForecast(forecast)
        }

        // (the dials side by side as large as the page allows: not higher than the page lets room for a line of text under the
        // dial, the status line at the bottom and the scroll bar; two at the least, as many as fit on a wide page)
        const view = () => viewFor(content.clientWidth, content.clientHeight, total)

        // Every dial is drawn again from the last answer: when the values come (`moving`: the pointers swing to them) and when the
        // page changes its size (a dial has a fixed size; the pointers stand at once).
        const draw = (moving) => {
          if (!ss || !data) return
          const dials = orderDials(dialsFor(data, unitsOf(settings), tx), settings?.order)
          total = dials.length
          const { n, size } = view()
          // (the dials shown stay when the row is drawn again: the number of the dial on the left)
          const first = lastSize ? Math.round(row.scrollLeft / (lastSize + GAP)) : 0
          lastSize = size
          lastKey = `${n}x${size}`
          row.textContent = ''
          // (room on both sides: the first dials stand in the middle at the start, the last ones at the end; a dial snaps
          // to this place on the left)
          const side = Math.max(MARGIN, Math.floor((row.clientWidth - n * size - (n - 1) * GAP) / 2))
          row.style.paddingInline = `${side}px`
          row.style.scrollPaddingLeft = `${side}px`
          // (only these dials are seen: the next one does not look in from the side. A mask, not a clip: the whole row still takes the swipe)
          const mask = `linear-gradient(to right, transparent ${side - 8}px, #000 ${side}px, #000 calc(100% - ${side}px), transparent calc(100% - ${side - 8}px))`
          row.style.maskImage = mask
          row.style.webkitMaskImage = mask
          for (const dial of dials) {
            const cell = document.createElement('div')
            cell.style.cssText = 'flex:none;display:flex;flex-direction:column;align-items:center;gap:4px;scroll-snap-align:start'
            cell.dataset.dial = dial.id
            const canvas = document.createElement('canvas')
            const caption = document.createElement('div')
            caption.style.cssText = 'height:26px;display:flex;align-items:center;gap:14px;font:500 15px/1 var(--ion-font-family,inherit);opacity:.85;white-space:nowrap'
            cell.append(canvas, caption)
            row.append(cell)
            const designs = designsOf(ss, settings)
            const look = {
              size,
              frameDesign: designs.frameDesign,
              backgroundColor: designs.backgroundColor,
              lcdColor: ss.LcdColor.STANDARD,
              foregroundType: ss.ForegroundType.TYPE1,
              knobType: designs.knobType,
              knobStyle: designs.knobStyle,
              ledVisible: false,
              // (seconds of a swing over the whole scale: 5 as on the club's page, the library's own 2.5 is too quick)
              fullScaleDeflectionTime: 5,
            }
            if (dial.kind === 'direction') {
              const gauge = new ss.WindDirection(canvas, { ...look, lcdTitleStrings: [tx.latest, tx.average], pointSymbols: tx.compass, pointerColor: ss.ColorDef.RED, pointerColorAverage: ss.ColorDef.BLUE })
              const latest = Number.isFinite(dial.latest) ? dial.latest : 0
              const average = Number.isFinite(dial.average) ? dial.average : 0
              if (moving) {
                const from = shown.get(dial.id)
                if (from) {
                  gauge.setValueLatest(from.latest)
                  gauge.setValueAverage(from.average)
                }
                gauge.setValueAnimatedLatest(latest)
                gauge.setValueAnimatedAverage(average)
              } else {
                gauge.setValueLatest(latest)
                gauge.setValueAverage(average)
              }
              shown.set(dial.id, { latest, average })
              // (the colours of the two pointers)
              for (const [text, color] of [[tx.latest, 'rgb(225,30,40)'], [tx.average, 'rgb(0,150,220)']]) {
                const item = document.createElement('span')
                item.style.cssText = 'display:inline-flex;align-items:center;gap:6px'
                const bar = document.createElement('span')
                bar.style.cssText = `display:inline-block;width:26px;height:8px;background:${color}`
                item.append(bar, text)
                caption.append(item)
              }
              continue
            }
            const gauge = new ss.Radial(canvas, {
              ...look,
              pointerType: designs.pointerType,
              pointerColor: designs.pointerColor,
              gaugeType: ss.GaugeType.TYPE4,
              minValue: dial.min,
              maxValue: dial.max,
              // (a dial with displays of its own - the rain - has its title and unit under it, and the displays in its background)
              titleString: dial.lcds ? '' : dial.title,
              unitString: dial.lcds ? '' : dial.unit,
              ...(dial.lcds ? { customLayer: displaysLayer(ss, size, dial.lcds, look.lcdColor, designs.backgroundColor.labelColor.getRgbaColor()) } : {}),
              lcdDecimals: dial.decimals,
              // (a scale in inHg or inch has labels like 29.5, not 30)
              fractionalScaleDecimals: dial.scaleDecimals ?? 0,
              ...(dial.scaleDecimals ? { labelNumberFormat: ss.LabelNumberFormat.FRACTIONAL } : {}),
              // (a dial with displays of its own - the rain - has not the one of the library)
              lcdVisible: !dial.lcds,
              section: dial.sections,
              area: dial.areas,
              thresholdVisible: false,
              minMeasuredValueVisible: Number.isFinite(dial.minMeasured),
              maxMeasuredValueVisible: Number.isFinite(dial.maxMeasured),
              // (the arrows are always there, as on the club's page: the one of the trend lights up, steady included)
              trendVisible: Number.isFinite(dial.trend),
            })
            if (Number.isFinite(dial.minMeasured)) gauge.setMinMeasuredValue(clamp(dial.minMeasured, dial.min, dial.max))
            if (Number.isFinite(dial.maxMeasured)) gauge.setMaxMeasuredValue(clamp(dial.maxMeasured, dial.min, dial.max))
            if (Number.isFinite(dial.trend)) gauge.setTrend(ss.TrendState[trendName(dial.trend)])
            const value = Number.isFinite(dial.value) ? clamp(dial.value, dial.min, dial.max) : dial.min
            if (moving) {
              // (the first time from the start of the scale, later from the value shown before)
              if (shown.has(dial.id)) gauge.setValue(shown.get(dial.id))
              gauge.setValueAnimated(value)
            } else gauge.setValue(value)
            shown.set(dial.id, value)
            caption.textContent = dial.caption
          }
          // (the last dials cannot be the left one of the dials shown)
          for (const cell of [...row.children].slice(Math.max(0, row.children.length - n + 1))) cell.style.scrollSnapAlign = 'none'
          row.scrollLeft = Math.min(first, Math.max(0, row.children.length - n)) * (size + GAP)
        }

        // A mouse drags the row too (a finger swipes it by itself)
        let drag = null
        let moved = false // a drag of the mouse is not a tap
        row.addEventListener('pointerdown', (e) => {
          moved = false
          if (e.pointerType !== 'mouse') return
          drag = { x: e.clientX, left: row.scrollLeft }
          row.style.scrollSnapType = 'none'
          row.style.cursor = 'grabbing'
          row.setPointerCapture(e.pointerId)
        })
        row.addEventListener('pointermove', (e) => {
          if (!drag) return
          if (Math.abs(e.clientX - drag.x) > 6) moved = true
          row.scrollLeft = drag.left - (e.clientX - drag.x)
        })
        const letGo = () => {
          if (!drag) return
          drag = null
          row.style.scrollSnapType = 'x mandatory'
          row.style.cursor = 'grab'
        }
        row.addEventListener('pointerup', letGo)
        row.addEventListener('pointercancel', letGo)
        // A tap on a dial (not a swipe, which the browser does not count as one) opens the forecast - the mouse has captured the pointer,
        // so the dial is found by where the tap was
        row.addEventListener('click', (e) => {
          if (moved || data?.provider !== 'smhi') return
          const cell = [...row.children].find((c) => {
            const r = c.getBoundingClientRect()
            return e.clientX >= r.left && e.clientX <= r.right
          })
          if (cell?.dataset.dial) void openDetail(tabForDial(cell.dataset.dial))
        })

        const refresh = async () => {
          const answer = await api.fetchApi('/data')
          if (closed) return
          if (!answer) {
            foot.textContent = data ? `${tx.noServer} – ${tx.lastValues}` : tx.noConn
            return
          }
          if (answer.configured === false) {
            foot.textContent = fill(tx.noPlace, { s: tx.settings, w: tx.title })
            return
          }
          if (answer.error) {
            foot.textContent = data ? `${tx.noAnswer} – ${tx.lastValues}` : `${tx.noAnswer}.`
            return
          }
          // (asked every minute, the dials are drawn again only when a value has changed)
          const { timeText, lastText, nextText, stale, ...values } = answer
          const sig = JSON.stringify(values)
          const changed = sig !== lastValues
          lastValues = sig
          data = answer
          if (changed) draw(true)
          // (the place is in the title already: here when the values came and when the server has new ones)
          foot.textContent = [answer.lastText ? fill(tx.lastUpdate, { t: answer.lastText }) : '', answer.nextText ? fill(tx.nextUpdate, { t: answer.nextText }) : '', [PROVIDERS[answer.provider], answer.station ? `${answer.station}${Number.isFinite(answer.stationKm) ? ` (${fmt(answer.stationKm, 1, tx.decimal)} km)` : ''}` : ''].filter(Boolean).join(' '), answer.stale ? `${tx.noAnswer} – ${tx.lastValues}` : ''].filter(Boolean).join('  ·  ')
        }

        let resizeTimer = null
        const observer =
          typeof ResizeObserver === 'undefined'
            ? null
            : new ResizeObserver(() => {
                clearTimeout(resizeTimer)
                // (the first call of the observer comes at once, with the size the dials already have: it must not cut the swing short)
                resizeTimer = setTimeout(() => {
                  const { n, size } = view()
                  if (`${n}x${size}` !== lastKey) draw(false)
                }, 200)
              })
        observer?.observe(content)
        loadLibrary().then(
          (lib) => {
            if (closed) return
            ss = lib
            void refresh()
          },
          () => {
            foot.textContent = tx.loadFail
          },
        )
        const timer = setInterval(() => void refresh(), REFRESH_MS)
        return () => {
          closed = true
          closeDetail()
          remember(false)
          clearInterval(timer)
          clearTimeout(resizeTimer)
          observer?.disconnect()
          box.remove()
        }
      },
    })
  }

  api.tabs.set({ id: 'weather', src: api.url('icon.svg'), visible: configured, onSelect: open })

  if (configured) {
    let wasOpen = false
    try {
      wasOpen = sessionStorage.getItem(OPEN_KEY) === '1'
    } catch {
      // (see above)
    }
    // (asked in any case: the answer is used up by the question, so that it holds for one start of the page only)
    void Promise.resolve(api.fetchApi('/reopen')).then((answer) => {
      if (wasOpen || answer?.open) open()
    })
  }
}
