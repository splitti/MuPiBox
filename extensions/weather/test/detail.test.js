// node --test extensions/weather/test/detail.test.js
const test = require('node:test')
const assert = require('node:assert/strict')

const load = () => import('../detail.js')
const HOUR = 3600 * 1000

test('a scale with round steps holds the values', async () => {
  const { niceScale } = await load()
  assert.deepEqual(niceScale(-3.2, 7.9, 5), { min: -4, max: 8, ticks: [-4, -2, 0, 2, 4, 6, 8] })
  assert.deepEqual(niceScale(0, 2, 4), { min: 0, max: 2, ticks: [0, 0.5, 1, 1.5, 2] })
  assert.equal(niceScale(5, 5, 5).min, 5, 'a flat line still gets a range')
  assert.ok(niceScale(5, 5, 5).max > 5)
  assert.deepEqual(niceScale(NaN, 1), { min: 0, max: 1, ticks: [0, 1] })
  const s = niceScale(0.04, 37, 4)
  assert.ok(s.min <= 0.04 && s.max >= 37)
})

test('the dial a tap lands on decides the tab: temperature, rain and wind have a chart, the others the table', async () => {
  const { tabForDial, TABS } = await load()
  assert.equal(tabForDial('temp'), 'temp')
  assert.equal(tabForDial('rain'), 'rain')
  assert.equal(tabForDial('wind'), 'wind')
  assert.equal(tabForDial('dir'), 'wind')
  assert.equal(tabForDial('hum'), 'table')
  assert.equal(tabForDial('baro'), 'table')
  assert.deepEqual(TABS, ['table', 'temp', 'rain', 'wind', 'radar'])
})

test('the days of a place: where they begin and which steps fall in them, in the time zone of the place', async () => {
  const { dayStarts, groupByDay, localParts } = await load()
  // 2026-12-02 22:00 UTC is 23:00 in Stockholm (UTC+1), the next hour is already the 3rd
  const t = Date.parse('2026-12-02T22:00:00Z')
  assert.deepEqual(localParts(t, 'Europe/Stockholm'), { hour: 23, day: 2, month: 12 })
  assert.deepEqual(localParts(t + HOUR, 'Europe/Stockholm'), { hour: 0, day: 3, month: 12 })
  const hours = [0, 1, 2, 25].map((h) => ({ t: t + h * HOUR }))
  const days = groupByDay(hours, 'Europe/Stockholm')
  assert.deepEqual(days.map((d) => d.items.length), [1, 2, 1])
  const starts = dayStarts(t, t + 30 * HOUR, 'Europe/Stockholm')
  assert.equal(starts[0], t + HOUR - 24 * HOUR, 'the day the first step lies in began before it')
  assert.equal(starts[1], t + HOUR)
  assert.equal(starts[2], t + 25 * HOUR)
  // (an unknown zone is the zone of the box, not an error)
  assert.doesNotThrow(() => localParts(t, 'Nowhere/Land'))
})

test('the weather symbols: one picture for each code of SMHI, none for an unknown one', async () => {
  const { symbolSvg } = await load()
  for (let code = 1; code <= 27; code++) {
    const svg = symbolSvg(code)
    assert.match(svg, /^<svg /, String(code))
    assert.ok(svg.length > 140, `symbol ${code} is drawn`)
  }
  assert.ok(symbolSvg(1).includes('#f5c431'), 'sun')
  assert.ok(symbolSvg(11).includes('polygon'), 'thunder')
  assert.ok(symbolSvg(7).includes('<line'), 'fog')
  assert.equal(symbolSvg(20).split('stroke="#3b9cff"').length - 1, 3, 'heavy rain: three drops')
  assert.equal(symbolSvg(18).split('stroke="#3b9cff"').length - 1, 1, 'light rain: one')
  assert.equal(symbolSvg(27).split('<circle').length - 1, 3, 'heavy snow: three flakes')
  assert.ok(!symbolSvg(99).includes('<path') && !symbolSvg(99).includes('<circle'))
})

const conv = { temp: (v) => v, rain: (v) => v, wind: (v) => v, press: (v) => v, units: { temp: '°C', rain: 'mm', wind: 'km/h', press: 'hPa' }, decimals: { temp: 1, rain: 1, wind: 0, press: 1 }, decimal: ',' }
const steps = Array.from({ length: 6 }, (_, i) => ({ t: Date.parse('2026-12-02T10:00:00Z') + i * HOUR, from: Date.parse('2026-12-02T10:00:00Z') + (i - 1) * HOUR, temp: i - 2, wind: 10 + i, gust: i === 3 ? null : 20 + i, rain: i === 2 ? 3.4 : 0 }))

test('what a chart shows: the values in the chosen unit and a scale that holds them', async () => {
  const { chartOf } = await load()
  const temp = chartOf('temp', steps, { ...conv, temp: (v) => (v * 9) / 5 + 32, units: { ...conv.units, temp: '°F' } })
  assert.equal(temp.unit, '°F')
  assert.equal(temp.series.temp[0], 28.4)
  assert.ok(temp.scale.min <= 28.4 && temp.scale.max >= 37.4)
  const rain = chartOf('rain', steps, conv)
  assert.equal(rain.scale.min, 0)
  assert.ok(rain.scale.max >= 3.4)
  // (a drizzle is not scaled up to a storm: at least two millimetres)
  assert.ok(chartOf('rain', steps.map((s) => ({ ...s, rain: 0.1 })), conv).scale.max >= 2)
  const wind = chartOf('wind', steps, conv)
  assert.equal(wind.series.gust[3], null, 'a gust that is missing is a gap')
  assert.equal(wind.scale.min, 0)
  assert.ok(wind.scale.max >= 25)
})

test('numbers as text with the decimal sign of the language', async () => {
  const { formatNumber } = await load()
  assert.equal(formatNumber(3.14159, 1, ','), '3,1')
  assert.equal(formatNumber(3, 0, ','), '3')
  assert.equal(formatNumber(NaN), '–')
  assert.equal(formatNumber(null), '–')
})

test('the detail texts are in every language', async () => {
  const { TEXTS } = await import('../texts.js')
  for (const [lang, t] of Object.entries(TEXTS)) for (const key of ['table', 'precip', 'windChart', 'gusts', 'noForecast', 'radar', 'noRadar', 'dayCol', 'lowHigh', 'sunTimes', 'openAll', 'closeAll']) assert.ok(typeof t[key] === 'string' && t[key].length > 0, `${lang}.${key}`)
})

test('the units of the detail page follow the settings', async () => {
  const { convFor } = await import('../display.js')
  const c = convFor({ tempUnit: 'f', windUnit: 'ms', rainUnit: 'inch', pressUnit: 'inhg' })
  assert.equal(c.units.temp, '°F')
  assert.equal(c.units.wind, 'm/s')
  assert.equal(Math.round(c.wind(36)), 10)
  assert.equal(c.temp(0), 32)
  assert.equal(c.decimal, ',')
  assert.equal(convFor({}).units.rain, 'mm')
})

test('sunrise and sunset: within two minutes of the times SMHI shows; no sun in the polar night', async () => {
  const { sunTimes } = await load()
  const zone = 'Europe/Stockholm'
  const clock = (ms) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: zone, hourCycle: 'h23' }).format(ms)
  const minutes = (text) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3))
  // (Örebro, from the page of SMHI)
  for (const [d, rise, set] of [[2, '08:30', '15:07'], [11, '08:45', '15:00']]) {
    const s = sunTimes(2026, 12, d, 59.27, 15.21)
    assert.ok(Math.abs(minutes(clock(s.rise)) - minutes(rise)) <= 2, `${d}: ${clock(s.rise)}`)
    assert.ok(Math.abs(minutes(clock(s.set)) - minutes(set)) <= 2, `${d}: ${clock(s.set)}`)
    assert.ok(s.rise < s.set)
  }
  // (summer: long days, the moments on the day of the place)
  const june = sunTimes(2026, 6, 21, 59.27, 15.21)
  assert.ok((june.set - june.rise) / 3600000 > 17 && (june.set - june.rise) / 3600000 < 19)
  // (far in the east and the west the moment stays on the right day)
  const east = sunTimes(2026, 12, 2, 43.2, 142.8)
  assert.ok(east.rise < east.set && east.set - east.rise < 12 * 3600000)
  assert.deepEqual(sunTimes(2026, 12, 2, 69.65, 18.96), { rise: null, set: null })
  assert.deepEqual(Object.keys(sunTimes(2026, 6, 21, 69.65, 18.96)).sort(), ['rise', 'set'])
})

test('the symbol of a day: the most common one by day, but rain, snow or thunder wins over a dry sky', async () => {
  const { symbolOfDay } = await load()
  assert.equal(symbolOfDay([1, 1, 3, 4]), 1)
  assert.equal(symbolOfDay([1, 1, 1, 18]), 18, 'one rainy step is the symbol of the day')
  assert.equal(symbolOfDay([1, 18, 18, 25]), 18)
  assert.equal(symbolOfDay([null, NaN]), null)
  assert.equal(symbolOfDay([]), null)
})

test('a line for each day: the lowest and highest temperature, the wind of the day with its gust, the rain from the sums of the steps, the sun', async () => {
  const { summaryOf, rainRange } = await load()
  const zone = 'Europe/Stockholm'
  const step = (iso, o) => ({ t: Date.parse(iso), from: Date.parse(iso) - HOUR, temp: 0, wind: 10, gust: 20, dir: 270, hum: 80, press: 1010, rain: 0, rainMin: 0, rainMax: 0, pop: 0, symbol: 1, cloud: 0, ...o })
  const hours = [
    step('2026-12-02T09:00:00Z', { temp: 1, wind: 8, gust: 14, dir: 350, symbol: 3, rain: 0.4, rainMin: 0.2, rainMax: 1, pop: 40 }),
    step('2026-12-02T12:00:00Z', { temp: 6, wind: 12, gust: 30, dir: 10, symbol: 1, rain: 0.6, rainMin: 0.3, rainMax: 1.5, pop: 60 }),
    step('2026-12-02T21:00:00Z', { temp: -2, wind: 4, gust: 9, dir: 20, symbol: 1 }),
    step('2026-12-03T09:00:00Z', { temp: 3, symbol: 18, rain: 2, rainMin: 1, rainMax: 3, pop: 90, wind: null, gust: null, dir: null }),
  ]
  const days = summaryOf(hours, zone, 58.13, 14.58)
  assert.equal(days.length, 2, 'a day each, in the time zone of the place')
  const [a, b] = days
  assert.equal(a.items.length, 3)
  assert.equal(a.low, -2)
  assert.equal(a.high, 6)
  assert.equal(a.symbol, 3, 'by day (nine to six): the 22:00 step does not count')
  assert.ok(Math.abs(a.wind - 8) < 1e-9, 'the mean of the day')
  assert.equal(a.gust, 30)
  assert.ok(a.dir < 20 || a.dir > 340, `north: ${a.dir}`)
  assert.ok(Math.abs(a.rain - 1) < 1e-9)
  // (the middle of the lowest and the highest sum 1.5, as wide as the steps are together: sqrt(0.4^2 + 0.6^2) = 0.72)
  assert.ok(Math.abs(a.rainMin - (1.5 - Math.sqrt(0.52))) < 1e-9, a.rainMin)
  assert.ok(Math.abs(a.rainMax - (1.5 + Math.sqrt(0.52))) < 1e-9, a.rainMax)
  assert.equal(a.pop, 60)
  assert.ok(a.rise > Date.parse('2026-12-02T06:00:00Z') && a.rise < Date.parse('2026-12-02T08:00:00Z'))
  assert.ok(a.set > Date.parse('2026-12-02T14:00:00Z') && a.set < Date.parse('2026-12-02T15:30:00Z'))
  assert.equal(b.symbol, 18)
  assert.equal(b.wind, null)
  assert.equal(b.dir, null)
  // (the rain as SMHI writes it: whole millimetres, a range, "0" for next to nothing)
  const { convFor } = await import('../display.js')
  const conv = convFor({})
  assert.equal(rainRange({ rainMin: 1.2, rainMax: 2.4 }, conv), '1 – 2')
  assert.equal(rainRange({ rainMin: 2.1, rainMax: 2.4 }, conv), '2')
  assert.equal(rainRange({ rainMin: 0, rainMax: 0.3 }, conv), '0')
  assert.equal(rainRange({ rainMin: 2, rainMax: 6.4 }, conv), '2 – 6')
})
