// node --test extensions/weather/test/weather.test.js
const test = require('node:test')
const assert = require('node:assert/strict')
const { _test } = require('../api.js')

test('the mean of directions goes around the north', () => {
  assert.equal(_test.circularMean([350, 10]), 0)
  assert.equal(_test.circularMean([90, 90, 90]), 90)
  assert.equal(_test.circularMean([]), null)
  assert.equal(_test.circularMean([0, 180]), null)
})

test('reads an answer of Open-Meteo', () => {
  const hours = Array.from({ length: 25 }, (_, i) => `2026-11-07T${String(i % 24).padStart(2, '0')}:00`)
  // 24 hours back from 01:00 and the hour ahead: here simply 25 hourly entries, the last two of them after "now"
  const body = {
    current: { time: '2026-11-07T01:45', temperature_2m: -11.6, relative_humidity_2m: 56, pressure_msl: 1012.4, wind_speed_10m: 5.6, wind_direction_10m: 11, wind_gusts_10m: 12.2 },
    hourly: {
      time: ['2026-11-06T23:00', '2026-11-07T00:00', '2026-11-07T01:00', '2026-11-07T02:00'],
      temperature_2m: [-10, -11, -11.5, -12],
      relative_humidity_2m: [50, 52, 54, 56],
      pressure_msl: [1010, 1011, 1012, 1013],
      precipitation: [0.5, 0.25, 0, 3],
      wind_direction_10m: [350, 10, 20, 90],
    },
  }
  assert.equal(hours.length, 25)
  const r = _test.parseOpenMeteo(body)
  assert.equal(r.timeText, '01:45')
  assert.equal(r.temperature, -11.6)
  assert.equal(r.humidity, 56)
  assert.equal(r.windSpeed, 5.6)
  assert.equal(r.windGust, 12.2)
  assert.equal(r.pressure, 1012.4)
  // (the hour after 01:xx is not counted in the last 24 hours, it is the first of the next ones)
  assert.equal(r.rainPast24, 0.8)
  assert.equal(r.rainNext24, 3)
  assert.equal(r.tempMin, -11.6)
  assert.equal(r.tempMax, -10)
  assert.equal(r.windDirAvg, 7)
  assert.equal(r.humMin, 50)
  assert.equal(r.humMax, 56)
  assert.equal(r.pressMin, 1010)
  assert.equal(r.pressMax, 1012.4)
  // (three hours ago: only three hours are in the answer before now, so the trend is against the first)
  assert.deepEqual(r.trend, { temp: -1, hum: 1, press: 1 })
})

test('tells a trend from a small change', () => {
  assert.equal(_test.trendOf(1012.4, 1011, 1), 1)
  assert.equal(_test.trendOf(1011.4, 1012, 1), 0)
  assert.equal(_test.trendOf(5, 7, 1), -1)
  assert.equal(_test.trendOf(5, undefined, 1), 0)
})

test('reads an answer of MET Norway (m/s become km/h, the rain is the forecast)', () => {
  const entry = (hour, t, rain) => ({
    time: `2026-11-07T${String(hour).padStart(2, '0')}:00:00Z`,
    data: { instant: { details: { air_temperature: t, relative_humidity: 80, wind_speed: 5, wind_speed_of_gust: 10, wind_from_direction: 270, air_pressure_at_sea_level: 1000 } }, next_1_hours: { details: { precipitation_amount: rain } } },
  })
  const r = _test.parseMetNo({ properties: { timeseries: [entry(0, 4, 0.5), entry(1, 3, 0.25), entry(2, 2, 0)] } }, Date.parse('2026-11-07T00:00:00Z'))
  assert.equal(r.temperature, 4)
  assert.equal(r.windSpeed, 18)
  assert.equal(r.windGust, 36)
  assert.equal(r.windDir, 270)
  assert.equal(r.rainNext24, 0.8)
  assert.equal(r.rainPast24, null)
  assert.equal(_test.parseMetNo({ properties: { timeseries: [entry(0, 4, 0.5)] } }, 0, 7.25).rainPast24, 7.3)
  assert.equal(r.tempMin, 2)
  assert.equal(r.tempMax, 4)
})

test('refuses an answer without values', () => {
  assert.throws(() => _test.parseOpenMeteo({}))
  assert.throws(() => _test.parseMetNo({ properties: { timeseries: [] } }))
})

test('lists a place with its name and position', () => {
  const p = _test.placeOf({ name: 'Wien', admin1: 'Wien', country: 'Österreich', latitude: 48.20849, longitude: 16.37208 })
  assert.deepEqual(p.values, { placeName: 'Wien, Österreich', lat: 48.2085, lon: 16.3721 })
  assert.match(p.label, /Wien, Österreich/)
})

test('MET Norway: the values are counted over to the minute between two hours', () => {
  const entry = (hour, t, dir) => ({
    time: `2026-11-07T${String(hour).padStart(2, '0')}:00:00Z`,
    data: { instant: { details: { air_temperature: t, relative_humidity: 80, wind_speed: 5, wind_speed_of_gust: 10, wind_from_direction: dir, air_pressure_at_sea_level: 1000 } }, next_1_hours: { details: { precipitation_amount: 0 } } },
  })
  const body = { properties: { timeseries: [entry(0, 4, 350), entry(1, 2, 10), entry(2, 0, 10)] } }
  // (half way between 00:00 and 01:00)
  const half = _test.parseMetNo(body, Date.parse('2026-11-07T00:30:00Z'))
  assert.equal(half.temperature, 3)
  assert.equal(half.windDir, 0)
  // (a quarter of the way)
  assert.equal(_test.parseMetNo(body, Date.parse('2026-11-07T00:15:00Z')).temperature, 3.5)
  // (on the hour, and before the first and after the last hour)
  assert.equal(_test.parseMetNo(body, Date.parse('2026-11-07T01:00:00Z')).temperature, 2)
  assert.equal(_test.parseMetNo(body, Date.parse('2026-11-06T22:00:00Z')).temperature, 4)
  assert.equal(_test.parseMetNo(body, Date.parse('2026-11-07T05:00:00Z')).temperature, 0)
})

test('values and directions between two others', () => {
  assert.equal(_test.lerp(0, 10, 0.25), 2.5)
  assert.equal(_test.lerp(NaN, 10, 0.5), 10)
  assert.equal(_test.lerp(4, undefined, 0.5), 4)
  assert.equal(_test.lerpDir(350, 10, 0.5), 0)
  assert.equal(_test.lerpDir(10, 350, 0.5), 0)
  assert.equal(_test.lerpDir(90, 180, 0.5), 135)
})

test('the time of day is shown in the time zone of the place', () => {
  const moment = Date.UTC(2026, 10, 26, 21, 0)
  assert.equal(_test.clock(moment, 'Europe/Stockholm'), '22:00')
  assert.equal(_test.clock(moment, 'UTC'), '21:00')
  assert.equal(_test.clock(moment, 'Asia/Kolkata'), '02:30')
  // (a zone nobody knows does not break the answer)
  assert.match(_test.clock(moment, 'Not/AZone'), /^\d\d:\d\d$/)
})

test('asks the weather server again only when its answer has run out, and answers with the times of it', async (t) => {
  const entry = (hour, temp) => ({
    time: `2026-11-07T${String(hour).padStart(2, '0')}:00:00Z`,
    data: { instant: { details: { air_temperature: temp, relative_humidity: 80, wind_speed: 5, wind_speed_of_gust: 10, wind_from_direction: 270, air_pressure_at_sea_level: 1000 } }, next_1_hours: { details: { precipitation_amount: 0 } } },
  })
  const body = { properties: { timeseries: [entry(10, 4), entry(11, 2), entry(12, 0)] } }
  let clockNow = Date.parse('2026-11-07T10:00:00Z')
  t.mock.method(Date, 'now', () => clockNow)
  let met = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).includes('open-meteo')) return new Response(JSON.stringify({ timezone: 'Europe/Stockholm', current: { time: '2026-11-07T10:00' }, hourly: { time: ['2026-11-07T10:00'], precipitation: [0] } }), { status: 200 })
    met++
    const headers = { 'Last-Modified': new Date(clockNow).toUTCString(), Expires: new Date(clockNow + 30 * 60 * 1000).toUTCString() }
    return new Response(JSON.stringify(body), { status: 200, headers })
  })
  const routes = {}
  require('../api.js').activate({ route: (_method, path, handler) => (routes[path] = handler), settings: async () => ({ provider: 'metno', lat: 58.2, lon: 14.6, placeName: 'X' }), log: { warn() {} } })
  const ask = async (path = '/data') => {
    let out
    await routes[path]({}, { set() { return this }, status() { return this }, json: (v) => (out = v) })
    return out
  }
  let r = await ask()
  assert.equal(met, 1)
  assert.equal(r.temperature, 4)
  // (in Sweden it is an hour later than in UTC)
  assert.equal(r.lastText, '11:00')
  assert.equal(r.nextText, '11:30')
  assert.equal(r.rhythm, 'half')
  // (ten minutes later: no new request, the values are counted over to the minute)
  clockNow += 30 * 60 * 1000 - 1000
  r = await ask()
  assert.equal(met, 1)
  assert.equal(r.temperature, 3)
  // (the answer has run out: a new one)
  clockNow += 2000
  r = await ask()
  assert.equal(met, 2)
  assert.equal(r.lastText, '11:30')
  // (the lines of the settings page)
  const state = await ask('/state')
  assert.deepEqual(state.rows.map((row) => [row.label, row.value]), [['Neue Werte', 'Etwa alle 30 Minuten'], ['Letzte Aktualisierung', '11:30'], ['Nächste Aktualisierung', '12:00']])
  assert.equal(met, 2)
})

test('Open-Meteo: the values come in quarters of an hour', async (t) => {
  const body = {
    timezone: 'Europe/Stockholm',
    utc_offset_seconds: 3600,
    current: { time: '2026-11-07T11:15', interval: 900, temperature_2m: 1, relative_humidity_2m: 50, pressure_msl: 1000, wind_speed_10m: 1, wind_direction_10m: 10, wind_gusts_10m: 2 },
    hourly: { time: ['2026-11-07T10:00', '2026-11-07T11:00'], temperature_2m: [1, 1], relative_humidity_2m: [50, 50], pressure_msl: [1000, 1000], precipitation: [0, 0], wind_direction_10m: [10, 10] },
  }
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(body), { status: 200 }))
  const src = await _test.SOURCES.openmeteo(58.2, 14.6)
  assert.equal(new Date(src.last).toISOString(), '2026-11-07T10:15:00.000Z')
  assert.equal(new Date(src.next).toISOString(), '2026-11-07T10:30:00.000Z')
  assert.equal(src.zone, 'Europe/Stockholm')
  assert.equal(src.rhythm, 'quarter')
  assert.equal(_test.clock(src.last, src.zone), '11:15')
})

test('MET Norway has no past: the rain of the last 24 hours and the time zone come from Open-Meteo, and the answer still works without it', async (t) => {
  const entry = (hour, temp) => ({
    time: `2026-11-07T${String(hour).padStart(2, '0')}:00:00Z`,
    data: { instant: { details: { air_temperature: temp, relative_humidity: 80, wind_speed: 5, wind_speed_of_gust: 10, wind_from_direction: 270, air_pressure_at_sea_level: 1000 } }, next_1_hours: { details: { precipitation_amount: 0.5 } } },
  })
  const met = { properties: { timeseries: [entry(10, 4), entry(11, 2)] } }
  const openMeteo = { timezone: 'Europe/Stockholm', current: { time: '2026-11-07T11:00' }, hourly: { time: ['2026-11-07T09:00', '2026-11-07T10:00', '2026-11-07T11:00', '2026-11-07T12:00'], precipitation: [1, 0.5, 0.25, 9] } }
  let openMeteoUp = true
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (!String(url).includes('open-meteo')) return new Response(JSON.stringify(met), { status: 200 })
    if (!openMeteoUp) throw new Error('down')
    return new Response(JSON.stringify(openMeteo), { status: 200 })
  })
  let src = await _test.SOURCES.metno(58.2, 14.6)
  let r = src.build(Date.parse('2026-11-07T10:00:00Z'))
  // (the hour after "now" is not part of the past)
  assert.equal(r.rainPast24, 1.8)
  assert.equal(r.rainNext24, 1)
  assert.equal(src.zone, 'Europe/Stockholm')
  openMeteoUp = false
  src = await _test.SOURCES.metno(58.2, 14.6)
  r = src.build(Date.parse('2026-11-07T10:00:00Z'))
  assert.equal(r.rainPast24, null)
  assert.equal(r.rainNext24, 1)
  // (the zone is kept from the time before)
  assert.equal(src.zone, 'Europe/Stockholm')
})

test('when Open-Meteo did not answer, the zone and the past rain are asked again in two minutes, the weather server is not', async (t) => {
  const entry = (hour, temp) => ({ time: `2026-11-07T${String(hour).padStart(2, '0')}:00:00Z`, data: { instant: { details: { air_temperature: temp } }, next_1_hours: { details: { precipitation_amount: 0 } } } })
  const met = { properties: { timeseries: [entry(10, 4), entry(11, 2)] } }
  let clockNow = Date.parse('2026-11-07T10:00:00Z')
  t.mock.method(Date, 'now', () => clockNow)
  let metCalls = 0
  let openMeteoCalls = 0
  t.mock.method(globalThis, 'fetch', async (url) => {
    if (String(url).includes('open-meteo')) {
      openMeteoCalls++
      throw new Error('down')
    }
    metCalls++
    return new Response(JSON.stringify(met), { status: 200, headers: { Expires: new Date(clockNow + 30 * 60 * 1000).toUTCString() } })
  })
  const routes = {}
  require('../api.js').activate({ route: (_m, path, handler) => (routes[path] = handler), settings: async () => ({ provider: 'metno', lat: 1, lon: 2 }), log: { warn() {} } })
  const ask = () => routes['/data']({}, { set() { return this }, status() { return this }, json() {} })
  await ask()
  clockNow += 30 * 1000
  await ask()
  assert.deepEqual([metCalls, openMeteoCalls], [1, 1])
  clockNow += 2 * 60 * 1000
  await ask()
  assert.deepEqual([metCalls, openMeteoCalls], [1, 2])
})

// An answer of SMHI (snow1g) as the server sends it: the values of the hour that ENDS at `time`, flat in `data`
const smhiAnswer = (rains, extra = {}) => ({
  createdTime: '2026-11-07T09:46:00Z',
  referenceTime: '2026-11-07T09:30:00Z',
  geometry: { type: 'Point', coordinates: [14.6, 58.2] },
  timeSeries: rains.map((rain, i) => ({
    time: `2026-11-07T${String(10 + i).padStart(2, '0')}:00:00Z`,
    intervalParametersStartTime: `2026-11-07T${String(9 + i).padStart(2, '0')}:00:00Z`,
    data: { air_temperature: 4 - i, relative_humidity: 80, air_pressure_at_mean_sea_level: 1000, wind_speed: 5, wind_speed_of_gust: 10, wind_from_direction: 270, precipitation_amount_mean: rain, ...extra },
  })),
})

test('reads an answer of SMHI: m/s become km/h, the rain of the hour that ends at a time belongs to the hour before it', () => {
  const body = _test.smhiAsMet(smhiAnswer([0.1, 0.5, 0.2, 0]))
  assert.equal(body.properties.timeseries.length, 4)
  // (the hour that begins at 10:00 is the one that ends at 11:00)
  assert.equal(body.properties.timeseries[0].data.next_1_hours.details.precipitation_amount, 0.5)
  assert.equal(body.properties.timeseries[2].data.next_1_hours.details.precipitation_amount, 0)
  // (nothing after the last one)
  assert.equal(body.properties.timeseries[3].data.next_1_hours, undefined)
  const r = _test.parseMetNo(body, Date.parse('2026-11-07T10:00:00Z'))
  assert.equal(r.temperature, 4)
  assert.equal(r.windSpeed, 18)
  assert.equal(r.windGust, 36)
  assert.equal(r.humidity, 80)
  assert.equal(r.pressure, 1000)
  assert.equal(r.windDir, 270)
  // (the next hours: 0.5 + 0.2 + 0)
  assert.equal(r.rainNext24, 0.7)
})

test('SMHI: a value that is missing (9999) is no value, and a step longer than an hour is no rain of that hour', () => {
  const answer = smhiAnswer([0, 0, 0], { air_pressure_at_mean_sea_level: 9999 })
  answer.timeSeries[2].intervalParametersStartTime = '2026-11-07T06:00:00Z'
  const body = _test.smhiAsMet(answer)
  assert.equal(body.properties.timeseries[0].data.instant.details.air_pressure_at_sea_level, undefined)
  assert.equal(body.properties.timeseries[1].data.next_1_hours, undefined)
  assert.throws(() => _test.smhiAsMet({ timeSeries: [] }), /no current values/)
  assert.throws(() => _test.parseMetNo(_test.smhiAsMet({ timeSeries: [{ time: '2026-11-07T10:00:00Z', data: { air_temperature: 9999 } }] })), /no current values/)
})

test('SMHI: one request asks only for what the dials need, a new answer is due an hour after the last one was made, and the rain of the past comes from Open-Meteo', async (t) => {
  let clockNow = Date.parse('2026-11-07T10:00:00Z')
  t.mock.method(Date, 'now', () => clockNow)
  const urls = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(String(url))
    if (String(url).includes('open-meteo')) return new Response(JSON.stringify({ timezone: 'Europe/Stockholm', current: { time: '2026-11-07T11:00' }, hourly: { time: ['2026-11-07T10:00', '2026-11-07T11:00'], precipitation: [1.5, 0.5] } }), { status: 200 })
    return new Response(JSON.stringify(smhiAnswer([0, 0.2, 0.1])), { status: 200 })
  })
  const src = await _test.SOURCES.smhi(58.2, 14.6)
  const smhiUrl = urls.find((u) => u.includes('smhi.se'))
  assert.match(smhiUrl, /snow1g\/version\/1\/geotype\/point\/lon\/14\.6000\/lat\/58\.2000\/data\.json\?timeseries=30&parameters=air_temperature,/)
  assert.equal(src.rhythm, 'hour')
  // (made 09:46, so the next one is due at 10:46)
  assert.equal(src.last, Date.parse('2026-11-07T09:46:00Z'))
  assert.equal(src.next, Date.parse('2026-11-07T10:46:00Z'))
  assert.equal(src.zone, 'Europe/Stockholm')
  const r = src.build(Date.parse('2026-11-07T10:00:00Z'))
  assert.equal(r.temperature, 4)
  assert.equal(r.rainPast24, 2)
  assert.equal(r.rainNext24, 0.3)
  // (the answer is older than an hour and the server has no new one: asked again at the next question, at most once a minute)
  clockNow = Date.parse('2026-11-07T11:30:00Z')
  const late = await _test.SOURCES.smhi(58.2, 14.6)
  assert.equal(late.next, clockNow + 60 * 1000)
})

test('SMHI is one of the servers the settings can name; anything else is Open-Meteo', async (t) => {
  const routes = {}
  t.mock.method(globalThis, 'fetch', async (url) => new Response(JSON.stringify(String(url).includes('smhi.se') ? smhiAnswer([0, 0, 0]) : { timezone: 'Europe/Stockholm', current: { time: '2026-11-07T10:00', temperature_2m: 1, interval: 900 }, utc_offset_seconds: 3600, hourly: { time: [] } }), { status: 200 }))
  for (const provider of ['smhi', 'nonsense']) {
    require('../api.js').activate({ route: (_m, path, handler) => (routes[path] = handler), settings: async () => ({ provider, lat: 58.2, lon: 14.6, placeName: 'X' }), log: { warn() {} } })
    let out
    await routes['/data']({}, { set() { return this }, status() { return this }, json: (v) => (out = v) })
    assert.equal(out.provider, provider === 'smhi' ? 'smhi' : 'openmeteo')
    assert.equal(out.rhythm, provider === 'smhi' ? 'hour' : 'quarter')
  }
  const state = {}
  await routes['/state']({}, { set() { return this }, json: (v) => Object.assign(state, v) })
  assert.equal(state.rows[0].value, 'Alle 15 Minuten')
})

// Bright Sky (the DWD): the report of the station, and the hours before and after it
const brightSky = () => {
  const hour = (h, extra = {}) => ({ timestamp: `2026-11-07T${String(h).padStart(2, '0')}:00:00+00:00`, temperature: 10 - (11 - h) * 0.5, precipitation: 0.1, pressure_msl: 1000 + h, relative_humidity: 70, wind_direction: 90, wind_speed: 10, wind_gust_speed: 20, ...extra })
  const past = Array.from({ length: 30 }, (_, i) => i).map((i) => ({ ...hour(0), timestamp: new Date(Date.parse('2026-11-06T05:00:00Z') + i * 3600 * 1000).toISOString(), temperature: 5 + i * 0.1, precipitation: 0.2, pressure_msl: 1000 + i, relative_humidity: 60 + i, wind_direction: 350 }))
  // (30 hours up to 10:00 on the 7th; then the forecast, which has no humidity)
  const ahead = Array.from({ length: 30 }, (_, i) => ({ ...hour(0), timestamp: new Date(Date.parse('2026-11-07T11:00:00Z') + i * 3600 * 1000).toISOString(), precipitation: 0.5, relative_humidity: null }))
  const current = { sources: [{ id: 6150, station_name: 'FRANKFURT/MAIN-WESTEND', distance: 5566 }, { id: 1, station_name: 'Other', distance: 9 }], weather: { source_id: 6150, timestamp: '2026-11-07T10:30:00+00:00', temperature: 9.5, pressure_msl: 1040, relative_humidity: null, wind_speed_10: null, wind_speed_30: 12, wind_direction_10: 10, wind_gust_speed_10: 30.4, precipitation_10: 0 } }
  return { current, hourly: { weather: [...ahead, ...past] } }
}

test('reads an answer of Bright Sky (DWD): the last report, the rain of the past and of the next 24 hours, a value that is missing from the half hour before', () => {
  const { current, hourly } = brightSky()
  const r = _test.parseBrightSky(current, hourly, Date.parse('2026-11-07T10:40:00Z'))
  assert.equal(r.temperature, 9.5)
  assert.equal(r.pressure, 1040)
  // (the report has no humidity: the one of the last hour before it, 60 + 29)
  assert.equal(r.humidity, 89)
  // (no wind of the last ten minutes: the one of the last half hour)
  assert.equal(r.windSpeed, 12)
  assert.equal(r.windGust, 30.4)
  assert.equal(r.windDir, 10)
  // (350° in the hours before, 10° now: the mean of the last three hours is the north)
  assert.equal(r.windDirAvg, 350)
  assert.equal(r.rainPast24, 4.8)
  assert.equal(r.rainNext24, 12)
  // (lowest and highest of the last 24 hours and now)
  assert.equal(r.tempMax, 9.5)
  assert.equal(r.tempMin, 5.6)
  // (rising: 1040 now, 1026 three hours before)
  assert.equal(r.trend.press, 1)
  assert.equal(r.timeText, '11:30')
  // (the station of the report: its name as a name, not in capitals, and how far away it is)
  assert.equal(r.station, 'Frankfurt/Main-Westend')
  assert.equal(r.stationKm, 5.6)
  // (the station of the report: its name as a name, and how far away it is)
  assert.equal(r.station, 'Frankfurt/Main-Westend')
  assert.equal(r.stationKm, 5.6)
})

test('Bright Sky: a report without temperature is an error; without the hours the dials still have the report, and no rain', () => {
  assert.throws(() => _test.parseBrightSky({ weather: { timestamp: '2026-11-07T10:30:00+00:00' } }, null), /no current values/)
  assert.throws(() => _test.parseBrightSky({}, null), /no current values/)
  const r = _test.parseBrightSky(brightSky().current, null, Date.parse('2026-11-07T10:40:00Z'))
  assert.equal(r.temperature, 9.5)
  assert.equal(r.rainPast24, null)
  assert.equal(r.rainNext24, null)
  assert.equal(r.humidity, null)
})

test('DWD: two requests (the report and the hours), a new report is looked for in ten minutes but not within five, and the times are those of Germany', async (t) => {
  let clockNow = Date.parse('2026-11-07T10:40:00Z')
  t.mock.method(Date, 'now', () => clockNow)
  const urls = []
  const { current, hourly } = brightSky()
  t.mock.method(globalThis, 'fetch', async (url) => {
    urls.push(String(url))
    return new Response(JSON.stringify(String(url).includes('current_weather') ? current : hourly), { status: 200 })
  })
  const src = await _test.SOURCES.dwd(52.52, 13.4)
  assert.equal(urls.length, 2)
  assert.match(urls.find((u) => u.includes('current_weather')), /api\.brightsky\.dev\/current_weather\?lat=52\.5200&lon=13\.4000$/)
  assert.match(urls.find((u) => u.includes('/weather?')), /date=2026-11-06T09:40&last_date=2026-11-08T11:40&tz=UTC/)
  assert.equal(src.rhythm, 'tenmin')
  assert.equal(src.zone, 'Europe/Berlin')
  assert.equal(src.last, Date.parse('2026-11-07T10:30:00Z'))
  // (10:40 is the next report by the clock of the station, but not before five minutes from now: it reached Bright Sky late)
  assert.equal(src.next, Date.parse('2026-11-07T10:45:00Z'))
  // (the hours did not come: the report alone is enough)
  t.mock.method(globalThis, 'fetch', async (url) => (String(url).includes('current_weather') ? new Response(JSON.stringify(current), { status: 200 }) : new Response('x', { status: 500 })))
  const alone = await _test.SOURCES.dwd(52.52, 13.4)
  assert.equal(alone.build().temperature, 9.5)
})

test('the status lines of the settings page name the station of the DWD, and the footer on the display shows it', async (t) => {
  const { current, hourly } = brightSky()
  t.mock.method(Date, 'now', () => Date.parse('2026-11-07T10:40:00Z'))
  t.mock.method(globalThis, 'fetch', async (url) => new Response(JSON.stringify(String(url).includes('current_weather') ? current : hourly), { status: 200 }))
  const routes = {}
  require('../api.js').activate({ route: (_m, path, handler) => (routes[path] = handler), settings: async () => ({ provider: 'dwd', lat: 50.1, lon: 8.6 }), log: { warn() {} } })
  const state = {}
  await routes['/state']({}, { set() { return this }, json: (v) => Object.assign(state, v) })
  assert.deepEqual(state.rows.map((row) => [row.label, row.value]).slice(0, 2), [['Wetterstation', 'Frankfurt/Main-Westend (5,6 km)'], ['Neue Werte', 'Alle 10 Minuten']])
  let out
  await routes['/data']({}, { set() { return this }, status() { return this }, json: (v) => (out = v) })
  assert.equal(out.station, 'Frankfurt/Main-Westend')
  assert.equal(out.stationKm, 5.6)
})

test('the forecast of SMHI for the detail page: km/h, the interval of the rain, missing values are null', () => {
  const body = {
    createdTime: '2026-12-01T23:18:03Z',
    timeSeries: [
      { time: '2026-12-02T00:00:00Z', intervalParametersStartTime: '2026-12-01T23:00:00Z', data: { air_temperature: 4.5, wind_speed: 5, wind_speed_of_gust: 12.5, wind_from_direction: 202, relative_humidity: 89, air_pressure_at_mean_sea_level: 1019.2, precipitation_amount_mean: 0.3, precipitation_amount_min: 0.1, precipitation_amount_max: 0.6, probability_of_precipitation: 20, symbol_code: 4, cloud_area_fraction: 8 } },
      { time: '2026-12-08T12:00:00Z', intervalParametersStartTime: '2026-12-08T00:00:00Z', data: { air_temperature: 9999, wind_speed: 9999, precipitation_amount_mean: 1.2, symbol_code: 6 } },
      { time: 'nonsense', data: {} },
    ],
  }
  const hours = _test.smhiForecast(body)
  assert.equal(hours.length, 2, 'a step without a time is dropped')
  assert.deepEqual(hours[0], { t: Date.parse('2026-12-02T00:00:00Z'), from: Date.parse('2026-12-01T23:00:00Z'), temp: 4.5, wind: 18, gust: 45, dir: 202, hum: 89, press: 1019.2, rain: 0.3, rainMin: 0.1, rainMax: 0.6, pop: 20, symbol: 4, cloud: 8 })
  // (a step of twelve hours: its rain fell over the twelve hours before it; what 9999 says is not there)
  assert.equal(hours[1].t - hours[1].from, 12 * 3600 * 1000)
  assert.equal(hours[1].temp, null)
  assert.equal(hours[1].wind, null)
  assert.equal(hours[1].rain, 1.2)
  assert.throws(() => _test.smhiForecast({ timeSeries: [] }), /no forecast/)
})

test('/forecast: only with SMHI and a place; the steps that are over are left out; the answer is kept for an hour', async () => {
  const realFetch = global.fetch
  let calls = 0
  const now = Date.now()
  const at = (h) => new Date(Math.floor(now / 3600000) * 3600000 + h * 3600000).toISOString()
  global.fetch = async () => {
    calls++
    return {
      ok: true,
      headers: { get: () => null },
      json: async () => ({ createdTime: new Date().toISOString(), timeSeries: [-3, -1, 1, 2].map((h) => ({ time: at(h), intervalParametersStartTime: at(h - 1), data: { air_temperature: h, wind_speed: 2 } })) }),
    }
  }
  try {
    const routes = {}
    let provider = 'smhi'
    require('../api.js').activate({ route: (_m, path, handler) => (routes[path] = handler), settings: async () => ({ provider, lat: 58.2, lon: 14.6 }), log: { warn() {} } })
    const ask = async () => {
      let out
      await routes['/forecast']({}, { set() { return this }, status() { return this }, json: (v) => (out = v) })
      return out
    }
    provider = 'metno'
    assert.deepEqual(await ask(), { available: false })
    assert.equal(calls, 0)
    provider = 'smhi'
    const answer = await ask()
    assert.equal(answer.available, true)
    assert.equal(answer.zone, 'Europe/Stockholm')
    assert.deepEqual(answer.hours.map((h) => h.temp), [1, 2], 'what is more than half an hour over is not sent')
    await ask()
    assert.equal(calls, 1, 'one question an hour')
  } finally {
    global.fetch = realFetch
  }
})

const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
function radarHost(extra = {}) {
  const routes = {}
  require('../api.js').activate({ route: (_m, path, handler) => (routes[path] = handler), settings: async () => ({ provider: 'smhi', lat: 58.1, lon: 14.5 }), log: { warn() {} }, ...extra })
  const call = async (path, query = {}) => {
    const out = { status: 200, headers: {}, body: undefined }
    const res = {
      set(a, b) {
        Object.assign(out.headers, typeof a === 'string' ? { [a]: b } : a)
        return this
      },
      status(code) {
        out.status = code
        return this
      },
      json(v) {
        out.body = v
      },
      send(v) {
        out.body = v
      },
      end() {},
    }
    await routes[path]({ query }, res)
    return out
  }
  return { call }
}

test('the radar picture file of a moment is named by its UTC time', () => {
  assert.equal(_test.radarFileOf(Date.parse('2026-12-01T23:30:00Z')), '2026/12/01/radar_2612012330.png')
  assert.equal(_test.radarFileOf(Date.parse('2027-01-02T00:05:00Z')), '2027/01/02/radar_2701020005.png')
})

test('/radarframes: 36 moments (three hours), five minutes apart, the newest is the one SMHI lists; /radar serves them and keeps what it fetched', async () => {
  const realFetch = global.fetch
  const asked = []
  const latest = Math.floor(Date.now() / 300000) * 300000 - 10 * 60 * 1000
  const valid = new Date(latest).toISOString().slice(0, 16).replace('T', ' ')
  global.fetch = async (url) => {
    asked.push(String(url))
    if (String(url).endsWith('comp.json')) return { ok: true, headers: { get: () => null }, json: async () => ({ lastFiles: [{ valid, formats: [{ key: 'png' }] }, { valid: '2099-01-01 00:00', formats: [{ key: 'h5' }] }] }) }
    if (String(url).includes('radar_') && String(url).includes('9999')) return { ok: false, status: 404 }
    return { ok: true, arrayBuffer: async () => png }
  }
  try {
    const { call } = radarHost()
    const list = await call('/radarframes')
    assert.equal(list.body.frames.length, 36)
    assert.equal(list.body.frames.at(-1), latest, 'a list without a PNG (only h5) does not count')
    assert.equal(list.body.frames[1] - list.body.frames[0], 300000)
    const first = await call('/radar', { t: String(latest) })
    assert.equal(first.status, 200)
    assert.equal(first.headers['Content-Type'], 'image/png')
    assert.deepEqual(first.body, png)
    const before = asked.length
    await call('/radar', { t: String(latest) })
    assert.equal(asked.length, before, 'a picture of the past is kept')
    // (not a moment of the grid, too old, too far ahead, not a number)
    for (const t of [String(latest + 1000), String(latest - 5 * 3600 * 1000), String(latest + 3600 * 1000), 'x', '']) assert.equal((await call('/radar', { t })).status, 400, t)
  } finally {
    global.fetch = realFetch
  }
})

test('/tile: only real tiles, from OpenStreetMap once, then from the memory; no picture is no tile', async () => {
  const realFetch = global.fetch
  const asked = []
  let ok = true
  global.fetch = async (url, options) => {
    asked.push({ url: String(url), agent: options?.headers?.['User-Agent'] })
    return ok ? { ok: true, arrayBuffer: async () => png } : { ok: true, arrayBuffer: async () => Buffer.from('<html>') }
  }
  try {
    const { call } = radarHost()
    for (const q of [{ z: '2', x: '0', y: '0' }, { z: '11', x: '0', y: '0' }, { z: '5', x: '32', y: '0' }, { z: '5', x: '-1', y: '0' }, { z: '5', x: '1.5', y: '0' }, {}]) assert.equal((await call('/tile', q)).status, 400, JSON.stringify(q))
    assert.equal(asked.length, 0)
    const tile = await call('/tile', { z: '7', x: '71', y: '37' })
    assert.equal(tile.status, 200)
    assert.deepEqual(tile.body, png)
    assert.equal(asked[0].url, 'https://tile.openstreetmap.org/7/71/37.png')
    assert.match(asked[0].agent, /MuPiBox/, 'the program is named')
    await call('/tile', { z: '7', x: '71', y: '37' })
    assert.equal(asked.length, 1)
    ok = false
    assert.equal((await call('/tile', { z: '7', x: '72', y: '37' })).status, 502, 'an answer that is not a picture is not kept')
  } finally {
    global.fetch = realFetch
  }
})

test('the grid of the rain: the mm of each hour at each point, the hours from half an hour ago to a day and a half ahead, none where a point has no answer', () => {
  const now = Date.parse('2026-12-02T10:35:00Z')
  const at = (h) => new Date(Date.parse('2026-12-02T10:00:00Z') + h * 3600 * 1000).toISOString()
  const point = (rains, extra = {}) => ({ timeSeries: rains.map((mm, i) => ({ time: at(i), intervalParametersStartTime: at(i - 1), data: { precipitation_amount_mean: mm, ...extra } })) })
  const grid = { cols: 2, rows: 2, dLat: 1, dLon: 2, hours: 3 }
  // (hours at 10:00, 11:00, 12:00, 13:00, 14:00: the first ended before the half hour, the last is too far ahead)
  const answers = [point([0, 0.4, 1.2, 0, 9], { precipitation_frozen_part: 100, low_type_cloud_area_fraction: 3, medium_type_cloud_area_fraction: 9999, high_type_cloud_area_fraction: 8 }), null, point([0, 0.1, 0, 0.55, 0], { precipitation_frozen_part: -9, predominant_precipitation_type_at_surface: 7 }), point([0, 9999, 2, 0, 0])]
  const out = _test.precipGridOf(answers, grid, 58, 14, now)
  // (the frozen part: from the model, else by the category of the precipitation, else none; the clouds in oktas, 9999 is none)
  assert.deepEqual(out.frozen[0], [100, null, 50, null])
  assert.deepEqual(out.low[0], [3, null, null, null])
  assert.deepEqual(out.mid[0], [null, null, null, null])
  assert.deepEqual(out.high[0], [8, null, null, null])
  assert.deepEqual(out.frames, [Date.parse(at(1)), Date.parse(at(2)), Date.parse(at(3))])
  assert.deepEqual(out.values[0], [0.4, null, 0.1, null], 'a value of 9999 is none')
  assert.deepEqual(out.values[1], [1.2, null, 0, 2])
  assert.equal(out.cols, 2)
  assert.equal(out.west, 13, 'the grid is centred on the place')
  assert.equal(out.south, 57.5)
  assert.equal(out.dLon, 2)
  // (a step that is not a whole hour - the forecast further ahead is in steps of three hours - is not a frame)
  const coarse = { timeSeries: [{ time: at(1), intervalParametersStartTime: at(-2), data: { precipitation_amount_mean: 1 } }] }
  assert.throws(() => _test.precipGridOf([coarse, coarse, coarse, coarse], grid, 58, 14, now), /no grid/)
  // (too few points answered)
  assert.throws(() => _test.precipGridOf([point([1, 1, 1, 1]), null, null, null], { ...grid, hours: 3 }, 58, 14, now), /no grid/)
})

test('/precipgrid: only with SMHI; the grid of points is asked for once an hour, six at a time; the last answer is kept when SMHI is away', async () => {
  const realFetch = global.fetch
  const asked = []
  let running = 0
  let most = 0
  let away = false
  const now = Date.now()
  const hour = (h) => new Date(Math.floor(now / 3600000) * 3600000 + h * 3600000).toISOString()
  global.fetch = async (url) => {
    asked.push(String(url))
    running++
    most = Math.max(most, running)
    await new Promise((resolve) => setTimeout(resolve, 2))
    running--
    if (away) return { ok: false, status: 503 }
    // (the north of the grid is outside of the area of the model)
    if (Number(/lat\/([\d.]+)/.exec(String(url))[1]) > 60.5) return { ok: false, status: 404 }
    return { ok: true, headers: { get: () => null }, json: async () => ({ createdTime: new Date().toISOString(), timeSeries: [1, 2].map((h) => ({ time: hour(h), intervalParametersStartTime: hour(h - 1), data: { precipitation_amount_mean: h / 10, precipitation_frozen_part: 100, high_type_cloud_area_fraction: h } })) }) }
  }
  try {
    const routes = {}
    let provider = 'metno'
    require('../api.js').activate({ route: (_m, path, handler) => (routes[path] = handler), settings: async () => ({ provider, lat: 58.1333, lon: 14.5833 }), log: { warn() {} } })
    const ask = async () => {
      let out
      await routes['/precipgrid']({}, { set() { return this }, status() { return this }, json: (v) => (out = v) })
      return out
    }
    assert.deepEqual(await ask(), { available: false })
    assert.equal(asked.length, 0)
    provider = 'smhi'
    const first = await ask()
    assert.equal(first.available, true)
    assert.equal(asked.length, 15 * 21, '15 x 21 points')
    assert.equal(first.frozen[0][0], 100)
    assert.equal(first.high[1][0], 2)
    assert.ok(most <= 6, `at most six at a time (${most})`)
    assert.equal(first.cols, 15)
    assert.equal(first.rows, 21)
    assert.equal(first.frames.length, 2)
    assert.equal(first.values[0].length, 15 * 21)
    assert.equal(first.values[0][0], 0.1)
    assert.equal(first.values[0][15 * 21 - 1], null, 'the top row is outside of the area')
    assert.equal(first.west, 5, 'the grid is the same for every place')
    assert.equal(first.south, 54)
    assert.ok(!('places' in first), 'no cities on the map')
    await ask()
    assert.equal(asked.length, 15 * 21, 'kept for an hour')
  } finally {
    global.fetch = realFetch
  }
})
