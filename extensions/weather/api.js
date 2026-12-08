// The weather, API part: fetches the values of the chosen place from the chosen weather server and gives the display one plain answer
// (the same fields from every server), and searches places by name. The servers are free and need no key.
//   GET /api/ext/weather/data           -> { configured, provider, place, timeText, lastText, nextText, rhythm, temperature, humidity, windSpeed, windGust, windDir,
//                                            windDirAvg, pressure, rainPast24, rainNext24 (the rain of the last and of the next 24 hours; null when not known), tempMin, tempMax, humMin, humMax, pressMin,
//                                            pressMax, trend: { temp, hum, press } (-1, 0, 1) }
//   GET /api/ext/weather/places?q=name  -> [{ label, values: { placeName, lat, lon } }]
//   GET /api/ext/weather/radarframes    -> { frames: [ms, ...] }  the moments of the radar pictures of the last three hours, oldest first (SMHI's, every five minutes)
//   GET /api/ext/weather/radar?t=ms     -> the radar picture (PNG) of one of those moments
//   GET /api/ext/weather/precipgrid     -> { available, frames: [ms, ...], cols, rows, west, south, dLon, dLat, values, frozen, low, mid, high }
//                                            the forecast for the map on a grid of points around the place, for the next day and a half (SMHI only):
//                                            per frame and point the rain (mm an hour), the frozen part of it (%), the clouds (oktas) in three heights;
//   GET /api/ext/weather/tile?z=&x=&y=  -> a tile (PNG) of the map of OpenStreetMap, kept on the box for a week
//   GET /api/ext/weather/forecast       -> { available, zone, hours: [{ t, from, temp, wind, gust, dir, hum, press, rain, rainMin, rainMax, pop, symbol, cloud }] } (SMHI only: the
//                                            steps of the next ten days for the detail page of the display; the wind in km/h, `available: false` for the others)

const fs = require('node:fs')
const path = require('node:path')

// (the weather servers give new values in steps of their own - MET Norway says when in its `Expires` header, Open-Meteo has a value
// every 15 minutes - so the box asks again only when a new answer is due, and then at most once a minute while it is not there yet)
const MIN_CACHE_MS = 60 * 1000
const QUARTER_HOUR_MS = 15 * 60 * 1000
const HALF_HOUR_MS = 30 * 60 * 1000
const HOUR_MS = 60 * 60 * 1000
const TEN_MINUTES_MS = 10 * 60 * 1000
const TIMEOUT_MS = 15000
// (met.no asks every program to name itself: https://api.met.no/doc/TermsOfService)
const USER_AGENT = 'MuPiBox-weather-extension/1.0 github.com/Lippsson/MuPiBox'

// The map and the radar: the pictures the box fetches for the display (it asks the box, which keeps them; the OpenStreetMap tile servers
// want a name for the program, a few requests at a time and a cache - https://operations.osmfoundation.org/policies/tiles/)
const OSM_TILES = 'https://tile.openstreetmap.org'
const SMHI_RADAR = 'https://opendata-download-radar.smhi.se/api/version/latest/area/sweden/product/comp'
const TILE_MAX_AGE_MS = 7 * 24 * HOUR_MS
const RADAR_STEP_MS = 5 * 60 * 1000
const RADAR_FRAMES = 36 // the last three hours
// The forecast for the map: the point forecast of SMHI asked for a grid of places over Scandinavia (the open data of SMHI have no picture of the
// forecast; the page of SMHI has its own service), every hour of the next day and a half. A grid of 15 x 21 points, 54 - 69 N and 5 - 26 E, about
// 85 km apart, once an hour (one answer of the model holds for an hour); a point outside of the area of the model has no value. (The grid does not
// depend on the place: the fronts of the north show on the map of a box in the south, and one answer serves every place.)
const GRID = { cols: 15, rows: 21, dLat: 0.75, dLon: 1.5, west: 5, south: 54, hours: 36 }
const GRID_PARALLEL = 6
const GRID_KEEP_MS = 20 * 60 * 1000
const GRID_GIVE_UP = 12
const GRID_PARAMETERS = 'precipitation_amount_mean,precipitation_frozen_part,predominant_precipitation_type_at_surface,low_type_cloud_area_fraction,medium_type_cloud_area_fraction,high_type_cloud_area_fraction'
// (the frozen part of the precipitation by the category of the model, when the model gives no part)
const FROZEN_BY_TYPE = { 1: 0, 2: 0, 3: 0, 11: 0, 12: 0, 4: 50, 5: 100, 6: 60, 7: 50, 8: 100, 9: 100, 10: 0 }
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47])

async function getBuffer(url) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  const buffer = Buffer.from(await response.arrayBuffer())
  if (!buffer.subarray(0, 4).equals(PNG_MAGIC)) throw new Error('not a picture')
  return buffer
}

// (at most two requests to the tile server at a time; the others wait their turn)
let tilesBusy = 0
const tilesWaiting = []
async function inTurn(job) {
  if (tilesBusy >= 2) await new Promise((resolve) => tilesWaiting.push(resolve))
  tilesBusy++
  try {
    return await job()
  } finally {
    tilesBusy--
    tilesWaiting.shift()?.()
  }
}

/** `fn` for every item, `limit` at a time; the answers in the order of the items. */
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++
        out[i] = await fn(items[i], i)
      }
    }),
  )
  return out
}

/**
 * The grid for the map: `answers` are the point forecasts of SMHI, row by row from the south (null where there is none). Every hour that
 * ends between half an hour ago and `GRID.hours` ahead is a frame; for each of them the numbers at each point (null: none): `values` the
 * mm of that hour, `frozen` the frozen part of it in percent (snow 100, rain 0), `low`, `mid` and `high` the clouds of the three heights in oktas.
 */
function precipGridOf(answers, grid, lat, lon, now = Date.now()) {
  const { west, south } = originOf(grid, lat, lon)
  const num = (v, lo, hi) => (Number.isFinite(v) && v >= lo && v <= hi ? v : null)
  const maps = answers.map((body) => {
    const m = new Map()
    for (const entry of Array.isArray(body?.timeSeries) ? body.timeSeries : []) {
      const t = Date.parse(entry?.time)
      const from = Date.parse(entry?.intervalParametersStartTime)
      const d = entry?.data ?? {}
      const mm = d.precipitation_amount_mean
      if (!(Number.isFinite(t) && t - from === HOUR_MS && Number.isFinite(mm) && Math.abs(mm) < 9000)) continue
      const frozen = num(d.precipitation_frozen_part, 0, 100) ?? FROZEN_BY_TYPE[d.predominant_precipitation_type_at_surface] ?? null
      m.set(t, { mm, frozen, low: num(d.low_type_cloud_area_fraction, 0, 8), mid: num(d.medium_type_cloud_area_fraction, 0, 8), high: num(d.high_type_cloud_area_fraction, 0, 8) })
    }
    return m
  })
  const times = [...new Set(maps.flatMap((m) => [...m.keys()]))].filter((t) => t > now - HALF_HOUR_MS && t <= now + grid.hours * HOUR_MS).sort((a, b) => a - b)
  if (times.length === 0 || maps.filter((m) => m.size > 0).length < answers.length * 0.3) throw new Error('no grid')
  const layer = (key) => times.map((t) => maps.map((m) => (m.get(t)?.[key] ?? null)))
  return {
    frames: times,
    cols: grid.cols,
    rows: grid.rows,
    west: round(west, 4),
    south: round(south, 4),
    dLon: grid.dLon,
    dLat: grid.dLat,
    values: times.map((t) => maps.map((m) => (m.has(t) ? round(m.get(t).mm, 2) : null))),
    frozen: layer('frozen'),
    low: layer('low'),
    mid: layer('mid'),
    high: layer('high'),
  }
}

/** The south west corner of a grid: its own, or (a grid without one) centred on the place. */
function originOf(grid, lat, lon) {
  return { west: grid.west ?? lon - ((grid.cols - 1) / 2) * grid.dLon, south: grid.south ?? lat - ((grid.rows - 1) / 2) * grid.dLat }
}

/** The name of the picture of SMHI's radar for a moment (ms): `2026/12/01/radar_2612012330.png`, in UTC. */
function radarFileOf(ms) {
  const d = new Date(ms)
  const p = (n) => String(n).padStart(2, '0')
  const yy = String(d.getUTCFullYear())
  return `${yy}/${p(d.getUTCMonth() + 1)}/${p(d.getUTCDate())}/radar_${yy.slice(2)}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}.png`
}

const round = (value, digits = 1) => (Number.isFinite(value) ? Math.round(value * 10 ** digits) / 10 ** digits : null)

/** A value between two others (`f` from 0 to 1); the one that is there when the other is missing. */
function lerp(a, b, f) {
  if (Number.isFinite(a) && Number.isFinite(b)) return a + (b - a) * f
  return Number.isFinite(a) ? a : b
}

/** The same for a direction in degrees: the short way round (350° and 10° meet at 0°). */
function lerpDir(a, b, f) {
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.isFinite(a) ? a : b
  const turn = ((((b - a) % 360) + 540) % 360) - 180
  return (a + turn * f + 360) % 360
}

/** The time of day of a moment in the time zone of the place ("HH:MM"); the box's own zone when the place's is not known. */
function clock(ms, timeZone) {
  const options = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }
  try {
    return new Intl.DateTimeFormat('de-DE', timeZone ? { ...options, timeZone } : options).format(ms)
  } catch {
    return new Intl.DateTimeFormat('de-DE', options).format(ms)
  }
}

/** The mean of directions in degrees (359° and 1° give 0°, not 180°); null for none. */
function circularMean(degrees) {
  const list = degrees.filter((d) => Number.isFinite(d))
  if (list.length === 0) return null
  const x = list.reduce((sum, d) => sum + Math.cos((d * Math.PI) / 180), 0)
  const y = list.reduce((sum, d) => sum + Math.sin((d * Math.PI) / 180), 0)
  if (Math.abs(x) < 1e-9 && Math.abs(y) < 1e-9) return null
  return (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360
}

/** -1, 0 or 1: the value fell, stayed or rose by at least `step` (the dials show it as an arrow); 0 when one of the values is missing. */
function trendOf(now, before, step) {
  if (!Number.isFinite(now) || !Number.isFinite(before)) return 0
  return now - before >= step ? 1 : before - now >= step ? -1 : 0
}

const minOf = (values) => round(Math.min(...values.filter((v) => Number.isFinite(v))))
const maxOf = (values) => round(Math.max(...values.filter((v) => Number.isFinite(v))))

/** Open-Meteo: measured values of now and the hours before (hourly, 24 h back). */
function parseOpenMeteo(body) {
  const c = body?.current
  if (!c || !Number.isFinite(c.temperature_2m)) throw new Error('no current values')
  const h = body.hourly ?? {}
  const times = Array.isArray(h.time) ? h.time : []
  // (the hours up to now; the last hour of the answer may lie ahead)
  const past = times.map((t, i) => i).filter((i) => String(times[i]).slice(0, 13) <= String(c.time).slice(0, 13))
  const series = (key, now) => [...past.map((i) => h[key]?.[i]), now].filter((v) => Number.isFinite(v))
  const temps = series('temperature_2m', c.temperature_2m)
  const hums = series('relative_humidity_2m', c.relative_humidity_2m)
  const press = series('pressure_msl', c.pressure_msl)
  // (the trend: now against three hours ago)
  const ago = (key) => h[key]?.[past[Math.max(0, past.length - 4)]]
  return {
    timeText: String(c.time).slice(11, 16),
    temperature: round(c.temperature_2m),
    humidity: round(c.relative_humidity_2m, 0),
    windSpeed: round(c.wind_speed_10m),
    windGust: round(c.wind_gusts_10m),
    windDir: round(c.wind_direction_10m, 0),
    windDirAvg: circularMean(past.slice(-3).map((i) => h.wind_direction_10m?.[i])) ?? round(c.wind_direction_10m, 0),
    pressure: round(c.pressure_msl),
    rainPast24: round(past.slice(-24).reduce((sum, i) => sum + (Number(h.precipitation?.[i]) || 0), 0)),
    // (the hours after the current one, as far as the answer has them: the forecast of the next 24 hours)
    rainNext24: round(times.map((t, i) => i).filter((i) => !past.includes(i)).slice(0, 24).reduce((sum, i) => sum + (Number(h.precipitation?.[i]) || 0), 0)),
    tempMin: minOf(temps),
    tempMax: maxOf(temps),
    humMin: minOf(hums),
    humMax: maxOf(hums),
    pressMin: minOf(press),
    pressMax: maxOf(press),
    trend: { temp: trendOf(c.temperature_2m, ago('temperature_2m'), 1), hum: trendOf(c.relative_humidity_2m, ago('relative_humidity_2m'), 5), press: trendOf(c.pressure_msl, ago('pressure_msl'), 1) },
  }
}

/**
 * MET Norway: the model's values (one set per hour), counted over to the minute `now` between the hour before and the hour after
 * it; the rain is the forecast of the next 24 hours (there are no values of the hours before).
 */
function parseMetNo(body, now = Date.now(), rainPast24 = null) {
  const series = body?.properties?.timeseries
  if (!Array.isArray(series) || !series[0]?.data?.instant?.details || !Number.isFinite(series[0].data.instant.details.air_temperature)) throw new Error('no current values')
  // (the last hour that has begun, and the fraction of the way to the next one)
  let i = 0
  while (i + 1 < series.length && Date.parse(series[i + 1].time) <= now) i++
  const j = Math.min(i + 1, series.length - 1)
  const span = Date.parse(series[j].time) - Date.parse(series[i].time)
  const f = i === j || !(span > 0) ? 0 : Math.min(1, Math.max(0, (now - Date.parse(series[i].time)) / span))
  const at = (index, key) => series[index]?.data?.instant?.details?.[key]
  const mix = (key) => lerp(at(i, key), at(j, key), f)
  const day = series.slice(i, i + 24)
  const temps = day.map((e) => e?.data?.instant?.details?.air_temperature).filter((v) => Number.isFinite(v))
  const dirs = day.slice(0, 3).map((e) => e?.data?.instant?.details?.wind_from_direction)
  const all = (key) => day.map((e) => e?.data?.instant?.details?.[key])
  const kmh = (ms) => (Number.isFinite(ms) ? ms * 3.6 : NaN)
  const temperature = mix('air_temperature')
  const humidity = mix('relative_humidity')
  const pressure = mix('air_pressure_at_sea_level')
  const windDir = lerpDir(at(i, 'wind_from_direction'), at(j, 'wind_from_direction'), f)
  return {
    timeText: new Date(now).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }),
    temperature: round(temperature),
    humidity: round(humidity, 0),
    windSpeed: round(kmh(mix('wind_speed'))),
    windGust: round(kmh(mix('wind_speed_of_gust'))),
    windDir: round(windDir, 0),
    windDirAvg: circularMean(dirs) ?? round(windDir, 0),
    pressure: round(pressure),
    // (what fell in the last 24 hours is not in this answer: the caller gives it when it has it)
    rainPast24: round(rainPast24),
    rainNext24: round(day.reduce((sum, e) => sum + (Number(e?.data?.next_1_hours?.details?.precipitation_amount) || 0), 0)),
    tempMin: minOf(temps),
    tempMax: maxOf(temps),
    humMin: minOf(all('relative_humidity')),
    humMax: maxOf(all('relative_humidity')),
    pressMin: minOf(all('air_pressure_at_sea_level')),
    pressMax: maxOf(all('air_pressure_at_sea_level')),
    // (the model has no hours before: the trend is where the next three hours go)
    trend: { temp: trendOf(at(i + 3, 'air_temperature'), temperature, 1), hum: trendOf(at(i + 3, 'relative_humidity'), humidity, 5), press: trendOf(at(i + 3, 'air_pressure_at_sea_level'), pressure, 1) },
  }
}

// The weather servers the settings can name: Open-Meteo (the default), MET Norway, SMHI (Sweden) and the DWD (Germany, by Bright Sky)
const PROVIDERS = ['openmeteo', 'metno', 'smhi', 'dwd']
const providerOf = (settings) => (PROVIDERS.includes(settings?.provider) ? settings.provider : 'openmeteo')

/**
 * SMHI (snow1g): the forecast model of the Nordic countries, one set of values per hour, as flat `data` objects. The answer is turned into
 * the shape of MET Norway's, so that one reading counts both over to the minute: the same fields, and the rain of the next 24 hours.
 * What SMHI gives for the rain is the amount of the hour that ENDS at `time`; MET Norway names the amount of the hour that begins there -
 * so each hour gets the amount of the one after it (only where that is a whole hour: further ahead the steps are longer).
 */
function smhiAsMet(body) {
  const series = body?.timeSeries
  if (!Array.isArray(series) || series.length === 0) throw new Error('no current values')
  // (a value that is missing is 9999, or a small negative marker)
  const value = (v) => (Number.isFinite(v) && Math.abs(v) < 9000 ? v : undefined)
  const wholeHour = (entry) => Date.parse(entry?.time) - Date.parse(entry?.intervalParametersStartTime) === HOUR_MS
  return {
    properties: {
      timeseries: series.map((entry, i) => {
        const d = entry?.data ?? {}
        const next = series[i + 1]
        const rain = next && wholeHour(next) ? value(next.data?.precipitation_amount_mean) : undefined
        return {
          time: entry?.time,
          data: {
            instant: {
              details: {
                air_temperature: value(d.air_temperature),
                relative_humidity: value(d.relative_humidity),
                air_pressure_at_sea_level: value(d.air_pressure_at_mean_sea_level),
                wind_speed: value(d.wind_speed),
                wind_speed_of_gust: value(d.wind_speed_of_gust),
                wind_from_direction: value(d.wind_from_direction),
              },
            },
            ...(rain !== undefined ? { next_1_hours: { details: { precipitation_amount: rain } } } : {}),
          },
        }
      }),
    },
  }
}

/**
 * The whole forecast of SMHI for the detail page of the display (the table and the charts): the steps of the model for the next ten days -
 * one an hour for the first days, later one every 3, 6 and 12 hours. Each step is `{ t, from, temp, wind, gust, dir, hum, press, rain, pop,
 * rainMin, rainMax, symbol, cloud }`: `t` the moment it holds for and `from` where the interval of its rain begins (ms); the wind in km/h, the
 * rain in mm that fell in the interval (`rainMin` and `rainMax`: the lowest and the highest the model expects), `pop` the chance of rain in percent, `symbol` the weather symbol (1 - 27), `cloud` the cover in oktas. Missing values
 * are null.
 */
function smhiForecast(body) {
  const series = body?.timeSeries
  if (!Array.isArray(series) || series.length === 0) throw new Error('no forecast')
  const num = (v) => (Number.isFinite(v) && Math.abs(v) < 9000 ? v : null)
  const kmh = (v) => (num(v) === null ? null : round(v * 3.6))
  return series
    .map((entry) => {
      const d = entry?.data ?? {}
      const t = Date.parse(entry?.time)
      const from = Date.parse(entry?.intervalParametersStartTime)
      return {
        t,
        from: Number.isFinite(from) && from < t ? from : t - HOUR_MS,
        temp: num(d.air_temperature),
        wind: kmh(d.wind_speed),
        gust: kmh(d.wind_speed_of_gust),
        dir: num(d.wind_from_direction),
        hum: num(d.relative_humidity),
        press: num(d.air_pressure_at_mean_sea_level),
        rain: num(d.precipitation_amount_mean),
        rainMin: num(d.precipitation_amount_min),
        rainMax: num(d.precipitation_amount_max),
        pop: num(d.probability_of_precipitation),
        symbol: num(d.symbol_code),
        cloud: num(d.cloud_area_fraction),
      }
    })
    .filter((h) => Number.isFinite(h.t))
}

/** The station a report of Bright Sky comes from: `{ station, stationKm }` (the name as a name, not in capitals); nothing when it is not named. */
function stationOf(current) {
  const id = current?.weather?.source_id
  const source = (Array.isArray(current?.sources) ? current.sources : []).find((s) => s?.id === id)
  if (typeof source?.station_name !== 'string' || source.station_name.trim() === '') return {}
  let name = source.station_name.trim().slice(0, 40)
  // (the stations of the current reports are named in capitals: BERLIN-TEMPELHOF)
  if (name === name.toUpperCase()) name = name.toLowerCase().replace(/(^|[\s\-/(])(\p{L})/gu, (_all, before, letter) => before + letter.toUpperCase())
  return { station: name, ...(Number.isFinite(source.distance) ? { stationKm: round(source.distance / 1000) } : {}) }
}

/**
 * The DWD by Bright Sky (https://brightsky.dev, free): what the nearest stations of the German weather service measured. `current` is
 * /current_weather (the last report, every ten minutes: values of the last 10, 30 and 60 minutes), `hourly` is /weather (the hours before,
 * measured, and the forecast after them, in km/h, hPa and mm). The measured past gives the rain of the last 24 hours, the lowest and
 * highest values and the trend; the forecast the rain of the next 24 hours.
 */
function parseBrightSky(current, hourly, now = Date.now()) {
  const c = current?.weather
  if (!c || !Number.isFinite(c.temperature)) throw new Error('no current values')
  const list = Array.isArray(hourly?.weather) ? hourly.weather : []
  const at = (entry) => Date.parse(entry?.timestamp)
  const past = list.filter((e) => at(e) <= now).sort((a, b) => at(a) - at(b))
  const ahead = list.filter((e) => at(e) > now).sort((a, b) => at(a) - at(b))
  const day = past.slice(-24)
  // (the value of the last ten minutes, else of the last half hour, else of the last hour: a station does not report everything every time)
  const first = (...values) => values.find((v) => Number.isFinite(v))
  const lastHour = (key) => first(...[...past].reverse().map((e) => e?.[key]))
  const series = (key, now_) => [...day.map((e) => e?.[key]), now_].filter((v) => Number.isFinite(v))
  const humidity = first(c.relative_humidity, lastHour('relative_humidity'))
  const windDir = first(c.wind_direction_10, c.wind_direction_30, c.wind_direction_60, lastHour('wind_direction'))
  const ago = (key) => past[Math.max(0, past.length - 4)]?.[key]
  const sum = (entries) => entries.reduce((total, e) => total + (Number(e?.precipitation) || 0), 0)
  const temps = series('temperature', c.temperature)
  const hums = series('relative_humidity', humidity)
  const press = series('pressure_msl', c.pressure_msl)
  return {
    timeText: clock(Date.parse(c.timestamp), 'Europe/Berlin'),
    // (where the values come from: the station of the report and how far it is from the place - not there when Bright Sky does not say)
    ...stationOf(current),
    temperature: round(c.temperature),
    humidity: round(humidity, 0),
    windSpeed: round(first(c.wind_speed_10, c.wind_speed_30, c.wind_speed_60, lastHour('wind_speed'))),
    windGust: round(first(c.wind_gust_speed_10, c.wind_gust_speed_30, c.wind_gust_speed_60, lastHour('wind_gust_speed'))),
    windDir: round(windDir, 0),
    windDirAvg: circularMean(past.slice(-3).map((e) => e?.wind_direction)) ?? round(windDir, 0),
    pressure: round(c.pressure_msl),
    rainPast24: day.length > 0 ? round(sum(day)) : null,
    rainNext24: ahead.length > 0 ? round(sum(ahead.slice(0, 24))) : null,
    tempMin: minOf(temps),
    tempMax: maxOf(temps),
    humMin: minOf(hums),
    humMax: maxOf(hums),
    pressMin: minOf(press),
    pressMax: maxOf(press),
    trend: { temp: trendOf(c.temperature, ago('temperature'), 1), hum: trendOf(humidity, ago('relative_humidity'), 5), press: trendOf(c.pressure_msl, ago('pressure_msl'), 1) },
  }
}

/** A place from the geocoding answer of Open-Meteo, as the app lists it. */
function placeOf(r) {
  const label = [r.name, r.admin1, r.country].filter((p, i, all) => p && all.indexOf(p) === i).join(', ').slice(0, 120)
  return { label: `${label} (${round(r.latitude, 2)}, ${round(r.longitude, 2)})`, values: { placeName: label, lat: round(r.latitude, 4), lon: round(r.longitude, 4) } }
}

/** The answer of a weather server with what it says about itself: `{ body, modified, expires }` (moments in ms, NaN when not said). */
async function getJsonMeta(url, headers = {}) {
  const response = await fetch(url, { headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return { body: await response.json(), modified: Date.parse(response.headers.get('last-modified') ?? ''), expires: Date.parse(response.headers.get('expires') ?? '') }
}

async function getJson(url, headers = {}) {
  return (await getJsonMeta(url, headers)).body
}

// What MET Norway does not say, from Open-Meteo: the time zone of the place and the rain of the last 24 hours (MET Norway has only the
// forecast). The zone is kept for as long as the box runs; when Open-Meteo does not answer, the times are shown in the box's own zone and
// the rain of the last 24 hours is not shown.
const zones = new Map()
async function extrasOf(lat, lon) {
  const key = `${lat}:${lon}`
  try {
    const body = await getJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m&hourly=precipitation&past_hours=24&forecast_hours=1&timezone=auto`)
    if (typeof body?.timezone === 'string') zones.set(key, body.timezone)
    const times = Array.isArray(body?.hourly?.time) ? body.hourly.time : []
    const upTo = String(body?.current?.time ?? '').slice(0, 13)
    const sums = times.map((t, i) => (String(t).slice(0, 13) <= upTo ? Number(body.hourly.precipitation?.[i]) : NaN)).filter((v) => Number.isFinite(v))
    return { zone: zones.get(key) ?? null, rainPast24: sums.length > 0 ? sums.slice(-24).reduce((sum, v) => sum + v, 0) : null }
  } catch {
    return { zone: zones.get(key) ?? null, rainPast24: null }
  }
}

// What a source gives: `{ build(now) -> the values of the minute, last, next, zone, rhythm }` - `last` and `next` are the moments of the last
// answer of the server and of the next one that is due (ms); `rhythm` is how often the server gives one: "quarter" or "half".
const SOURCES = {
  openmeteo: async (lat, lon) => {
    const { body } = await getJsonMeta(
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,relative_humidity_2m,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m&hourly=temperature_2m,relative_humidity_2m,pressure_msl,precipitation,wind_direction_10m&past_hours=24&forecast_hours=25&wind_speed_unit=kmh&timezone=auto`,
    )
    const data = parseOpenMeteo(body)
    // (the values are those of a quarter of an hour: `current.time` is local time, `utc_offset_seconds` the offset)
    const step = Number(body.current?.interval) > 0 ? Number(body.current.interval) * 1000 : QUARTER_HOUR_MS
    const last = Date.parse(`${body.current.time}Z`) - (Number(body.utc_offset_seconds) || 0) * 1000
    return { build: () => data, last: Number.isFinite(last) ? last : Date.now(), next: (Number.isFinite(last) ? last : Date.now()) + step, zone: body.timezone, rhythm: 'quarter' }
  },
  metno: (lat, lon) =>
    modelSource(lat, lon, async () => {
      const { body, modified, expires } = await getJsonMeta(`https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`)
      return {
        body,
        last: (now) => (Number.isFinite(modified) && modified <= now ? modified : now),
        // (the server says when it will have a new answer; the box does not ask before)
        // (at most two hours ahead: a clock of the box that is still behind after the start must not hold the values for days)
        next: (now) => (Number.isFinite(expires) && expires > now ? Math.min(expires, now + 4 * HALF_HOUR_MS) : now + HALF_HOUR_MS),
        rhythm: 'half',
      }
    }),
  dwd: async (lat, lon) => {
    const now = Date.now()
    // (the hours of the last day and the next one; the times in UTC, as the box counts them)
    const from = new Date(now - 25 * HOUR_MS).toISOString().slice(0, 16)
    const to = new Date(now + 25 * HOUR_MS).toISOString().slice(0, 16)
    const where = `lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`
    const [current, hourly] = await Promise.all([
      getJson(`https://api.brightsky.dev/current_weather?${where}`),
      getJson(`https://api.brightsky.dev/weather?${where}&date=${from}&last_date=${to}&tz=UTC`).catch(() => null),
    ])
    const data = parseBrightSky(current, hourly, now)
    // (the station reports every ten minutes, and the report reaches Bright Sky some time later: after this one the box waits at least five
    // minutes, and until the next one is due)
    const reported = Date.parse(current.weather.timestamp)
    return {
      build: () => data,
      last: Number.isFinite(reported) && reported <= now ? reported : now,
      next: Math.max((Number.isFinite(reported) ? reported : now) + TEN_MINUTES_MS, now + 5 * 60 * 1000),
      zone: 'Europe/Berlin',
      rhythm: 'tenmin',
    }
  },
  smhi: (lat, lon) =>
    modelSource(lat, lon, async () => {
      // (only what the dials use, and the first 30 hours: the answer is small. The point is the nearest one of the model's grid; a place
      // outside of its area is a 404.)
      const parameters = 'air_temperature,relative_humidity,air_pressure_at_mean_sea_level,wind_speed,wind_speed_of_gust,wind_from_direction,precipitation_amount_mean'
      const { body } = await getJsonMeta(`https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/${lon.toFixed(4)}/lat/${lat.toFixed(4)}/data.json?timeseries=30&parameters=${parameters}`)
      // (the server does not say when the next answer comes: a new one every hour, made at `createdTime`)
      const created = Date.parse(body?.createdTime ?? '')
      return {
        body: smhiAsMet(body),
        last: (now) => (Number.isFinite(created) && created <= now ? created : now),
        next: (now) => (Number.isFinite(created) && created + HOUR_MS > now ? created + HOUR_MS : now + MIN_CACHE_MS),
        rhythm: 'hour',
      }
    }),
}

// A forecast model (MET Norway, SMHI): the values of the model in one answer, counted over to the minute; the zone of the place and the
// rain of the last 24 hours come from Open-Meteo (the models have only the forecast). `answer` asks the server: `{ body (in MET Norway's
// shape), last(now), next(now), rhythm }`.
async function modelSource(lat, lon, answer) {
  const [{ body, last, next, rhythm }, extras] = await Promise.all([answer(), extrasOf(lat, lon)])
  parseMetNo(body) // (an answer without values is an error now, not at the first look)
  const now = Date.now()
  const complete = () => Boolean(src.zone) && src.rainPast24 !== null
  const src = {
    build: (at) => parseMetNo(body, at, src.rainPast24),
    last: last(now),
    next: next(now),
    zone: extras.zone,
    rainPast24: extras.rainPast24,
    rhythm,
    // (Open-Meteo did not answer: the zone and the rain of the last 24 hours are asked again soon - not the weather server)
    retryAt: undefined,
    retry: async () => {
      const again = await extrasOf(lat, lon)
      src.zone = again.zone ?? src.zone
      src.rainPast24 = again.rainPast24 ?? src.rainPast24
      src.retryAt = complete() ? undefined : Date.now() + 2 * MIN_CACHE_MS
    },
  }
  src.retryAt = complete() ? undefined : now + 2 * MIN_CACHE_MS
  return src
}

exports.activate = (host) => {
  const cache = new Map() // provider:lat:lon -> { at (the last try), src, pending }

  async function current(provider, lat, lon) {
    const key = `${provider}:${lat}:${lon}`
    const entry = cache.get(key)
    const now = Date.now()
    // (the last answer holds until the server has a new one; when it is due and not there yet, one try a minute)
    if (entry?.src && (now < entry.src.next || now - entry.at < MIN_CACHE_MS)) {
      // (a part that was missing is asked for again, once, without a new question to the weather server)
      if (entry.src.retry && now >= entry.src.retryAt && !entry.src.retrying) {
        entry.src.retrying = true
        await entry.src.retry().finally(() => (entry.src.retrying = false))
      }
      // (the last try failed: the values stay marked as old ones until the server answers again)
      return entry.stale ? { ...entry.src, stale: true } : entry.src
    }
    // (several displays or a quick second tap: one request)
    if (entry?.pending) return entry.pending
    const pending = SOURCES[provider](lat, lon).then(
      (src) => {
        // (only the place and server of now are kept: another place or server before is not asked for again)
        for (const k of cache.keys()) if (k !== key) cache.delete(k)
        cache.set(key, { at: Date.now(), src })
        return src
      },
      (error) => {
        // (the server does not answer: the last values are better than none)
        if (entry?.src) {
          cache.set(key, { at: Date.now(), src: entry.src, stale: true })
          return { ...entry.src, stale: true }
        }
        cache.delete(key)
        throw error
      },
    )
    cache.set(key, { at: entry?.at ?? 0, src: entry?.src, pending })
    return pending
  }

  /** The texts about the times of an answer: when it came, and when the next one is due (not before now). */
  const timesOf = (src, now) => ({ lastText: clock(src.last, src.zone), nextText: clock(Math.max(src.next, now), src.zone), rhythm: src.rhythm })

  host.route('get', '/data', async (_req, res) => {
    const s = await host.settings()
    const provider = providerOf(s)
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) {
      res.set('Cache-Control', 'no-store').json({ configured: false })
      return
    }
    try {
      const src = await current(provider, s.lat, s.lon)
      const now = Date.now()
      const times = timesOf(src, now)
      res.set('Cache-Control', 'no-store').json({ configured: true, provider, place: s.placeName || '', stale: src.stale, ...src.build(now), timeText: times.lastText, ...times })
    } catch (error) {
      host.log.warn(`[Extension weather] ${provider}: ${error}`)
      res.status(502).set('Cache-Control', 'no-store').json({ configured: true, error: 'no answer from the weather server' })
    }
  })

  // The forecast of the next days for the detail page of the display (SMHI only: the other servers give the dials, not this). One answer
  // of the model holds for an hour; the box asks again when it is due (at most once a minute), and keeps the last one when SMHI is away.
  const forecasts = new Map() // lat:lon -> { at, created, hours, pending }
  async function forecastOf(lat, lon) {
    const key = `${lat}:${lon}`
    const entry = forecasts.get(key)
    const now = Date.now()
    if (entry?.hours && (now < entry.created + HOUR_MS || now - entry.at < MIN_CACHE_MS)) return entry
    if (entry?.pending) return entry.pending
    const pending = getJson(`https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/${lon.toFixed(4)}/lat/${lat.toFixed(4)}/data.json`).then(
      (body) => {
        const created = Date.parse(body?.createdTime ?? '')
        const fresh = { at: Date.now(), created: Number.isFinite(created) ? created : Date.now(), hours: smhiForecast(body) }
        for (const k of forecasts.keys()) if (k !== key) forecasts.delete(k)
        forecasts.set(key, fresh)
        return fresh
      },
      (error) => {
        if (entry?.hours) {
          forecasts.set(key, { ...entry, at: Date.now(), pending: undefined })
          return entry
        }
        forecasts.delete(key)
        throw error
      },
    )
    forecasts.set(key, { ...entry, pending })
    return pending
  }

  host.route('get', '/forecast', async (_req, res) => {
    const s = await host.settings()
    res.set('Cache-Control', 'no-store')
    if (providerOf(s) !== 'smhi' || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) {
      res.json({ available: false })
      return
    }
    try {
      const { hours } = await forecastOf(s.lat, s.lon)
      const now = Date.now()
      // (the steps that are over do not matter: the one that holds for the hour that is running is the first)
      res.json({ available: true, provider: 'smhi', lat: s.lat, lon: s.lon, zone: zones.get(`${s.lat}:${s.lon}`) ?? 'Europe/Stockholm', hours: hours.filter((h) => h.t > now - HALF_HOUR_MS) })
    } catch (error) {
      host.log.warn(`[Extension weather] forecast: ${error}`)
      res.status(502).json({ available: false, error: 'no answer from the weather server' })
    }
  })

  // The forecast of the rain for the map (SMHI only): asked for from the box once an hour - one question to SMHI for each point of the grid
  // (GRID: 15 x 21), six at a time, so the first answer takes a while; the last one is kept when SMHI does not answer. Never asked again
  // sooner than GRID_KEEP_MS after the last time (SMHI's next run can come late: the map opened again and again meanwhile is not a full
  // grid of questions each time), and given up after GRID_GIVE_UP questions without any answer (SMHI down: not each point waiting for its
  // time-out)
  let gridCache = null // { key, at, created, data }
  let gridPending = null // { key, promise }
  async function precipGrid(lat, lon) {
    const key = GRID.west === undefined ? `${lat}:${lon}` : 'fixed'
    const now = Date.now()
    if (gridCache?.key === key && (now < gridCache.created + HOUR_MS || now - gridCache.at < GRID_KEEP_MS)) return gridCache.data
    if (gridPending?.key === key) return gridPending.promise
    const { west, south } = originOf(GRID, lat, lon)
    const points = []
    for (let r = 0; r < GRID.rows; r++) for (let c = 0; c < GRID.cols; c++) points.push([south + r * GRID.dLat, west + c * GRID.dLon])
    let created = 0
    let answered = 0
    let failed = 0
    const promise = mapLimit(points, GRID_PARALLEL, async ([la, lo]) => {
      if (answered === 0 && failed >= GRID_GIVE_UP) return null
      try {
        const body = await getJson(`https://opendata-download-metfcst.smhi.se/api/category/snow1g/version/1/geotype/point/lon/${lo.toFixed(4)}/lat/${la.toFixed(4)}/data.json?timeseries=${GRID.hours + 4}&parameters=${GRID_PARAMETERS}`)
        const made = Date.parse(body?.createdTime ?? '')
        if (Number.isFinite(made)) created = Math.max(created, made)
        answered++
        return body
      } catch (error) {
        // (outside of the area of the model - SMHI says so with a 4xx -, or no answer: no value there; only the latter counts for giving up)
        if (/^HTTP 4\d\d$/.test(String(error?.message))) answered++
        else failed++
        return null
      }
    })
      .then((answers) => {
        if (answered === 0) throw new Error('SMHI did not answer')
        const data = precipGridOf(answers, GRID, lat, lon)
        gridCache = { key, at: Date.now(), created: created || Date.now(), data }
        return data
      })
      .catch((error) => {
        if (gridCache?.key === key) {
          gridCache = { ...gridCache, at: Date.now() }
          return gridCache.data
        }
        throw error
      })
      .finally(() => {
        if (gridPending?.promise === promise) gridPending = null
      })
    gridPending = { key, promise }
    return promise
  }
  host.route('get', '/precipgrid', async (_req, res) => {
    const s = await host.settings()
    res.set('Cache-Control', 'no-store')
    if (providerOf(s) !== 'smhi' || !Number.isFinite(s.lat) || !Number.isFinite(s.lon)) {
      res.json({ available: false })
      return
    }
    try {
      res.json({ available: true, ...(await precipGrid(s.lat, s.lon)) })
    } catch (error) {
      host.log.warn(`[Extension weather] rain forecast: ${error}`)
      res.json({ available: false })
    }
  })

  // The tiles of the map: from the memory, else from the disk (a week), else from OpenStreetMap - then the disk and the memory keep them
  const tileDir = typeof host.dataDir === 'string' && host.dataDir !== '' ? path.join(host.dataDir, 'tiles') : null
  const tileMemory = new Map()
  if (tileDir) {
    // (what is older than a week goes)
    fs.promises
      .readdir(tileDir)
      .then((names) =>
        Promise.all(
          names.map(async (name) => {
            const file = path.join(tileDir, name)
            const stat = await fs.promises.stat(file)
            if (Date.now() - stat.mtimeMs > TILE_MAX_AGE_MS) await fs.promises.unlink(file)
          }),
        ),
      )
      .catch(() => {})
  }
  host.route('get', '/tile', async (req, res) => {
    const z = Number(req.query.z)
    const x = Number(req.query.x)
    const y = Number(req.query.y)
    const n = 2 ** z
    if (!Number.isInteger(z) || z < 3 || z > 10 || !Number.isInteger(x) || x < 0 || x >= n || !Number.isInteger(y) || y < 0 || y >= n) {
      res.status(400).end()
      return
    }
    const key = `${z}-${x}-${y}`
    let buffer = tileMemory.get(key)
    if (!buffer && tileDir) {
      try {
        const file = path.join(tileDir, `${key}.png`)
        const stat = await fs.promises.stat(file)
        if (Date.now() - stat.mtimeMs < TILE_MAX_AGE_MS) buffer = await fs.promises.readFile(file)
      } catch {
        // (not on the disk)
      }
    }
    if (!buffer) {
      try {
        buffer = await inTurn(() => getBuffer(`${OSM_TILES}/${z}/${x}/${y}.png`))
        if (tileDir) {
          await fs.promises.mkdir(tileDir, { recursive: true })
          await fs.promises.writeFile(path.join(tileDir, `${key}.png`), buffer)
        }
      } catch (error) {
        if (!buffer) {
          host.log.warn(`[Extension weather] tile ${key}: ${error}`)
          res.status(502).end()
          return
        }
      }
    }
    if (tileMemory.size >= 150) tileMemory.delete(tileMemory.keys().next().value)
    tileMemory.set(key, buffer)
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' }).send(buffer)
  })

  // The radar of SMHI: which pictures there are (the newest from SMHI's own list; every five minutes before it) and each picture
  let radarLatest = { at: 0, ms: 0 }
  async function newestRadar() {
    if (radarLatest.ms && Date.now() - radarLatest.at < 2 * MIN_CACHE_MS) return radarLatest.ms
    const body = await getJson(`${SMHI_RADAR}.json`)
    const times = (Array.isArray(body?.lastFiles) ? body.lastFiles : [])
      .filter((f) => Array.isArray(f?.formats) && f.formats.some((format) => format?.key === 'png'))
      .map((f) => Date.parse(`${String(f.valid).replace(' ', 'T')}:00Z`))
      .filter((t) => Number.isFinite(t))
    if (times.length === 0) throw new Error('no radar picture')
    radarLatest = { at: Date.now(), ms: Math.max(...times) }
    return radarLatest.ms
  }
  host.route('get', '/radarframes', async (_req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const latest = await newestRadar()
      res.json({ frames: Array.from({ length: RADAR_FRAMES }, (_, i) => latest - (RADAR_FRAMES - 1 - i) * RADAR_STEP_MS) })
    } catch (error) {
      host.log.warn(`[Extension weather] radar: ${error}`)
      res.status(502).json({ frames: [] })
    }
  })
  // (a picture of the past does not change: the box keeps the last ones)
  const radarMemory = new Map()
  host.route('get', '/radar', async (req, res) => {
    const t = Number(req.query.t)
    const now = Date.now()
    if (!Number.isInteger(t) || t % RADAR_STEP_MS !== 0 || t < now - 4 * HOUR_MS || t > now + 15 * 60 * 1000) {
      res.status(400).end()
      return
    }
    let buffer = radarMemory.get(t)
    if (!buffer) {
      try {
        buffer = await getBuffer(`${SMHI_RADAR}/${radarFileOf(t)}`)
      } catch (error) {
        res.status(/HTTP 404/.test(String(error)) ? 404 : 502).end()
        return
      }
      if (radarMemory.size >= 48) radarMemory.delete(radarMemory.keys().next().value)
      radarMemory.set(t, buffer)
    }
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=3600' }).send(buffer)
  })

  // The button "Änderungen übernehmen" of the settings page: the settings of the look are saved without a reload of the display (they are
  // `quiet`), so that several can be changed one after the other; this loads the display's page again - and the display opens the
  // weather page again when it has loaded (it asks /reopen for that).
  let reopenUntil = 0
  host.route('post', '/apply', async (_req, res) => {
    reopenUntil = Date.now() + 2 * 60 * 1000
    try {
      const answer = await fetch('http://127.0.0.1:5005/display/reload-page', { method: 'POST', signal: AbortSignal.timeout(5000) })
      if (!answer.ok) reopenUntil = 0
      res.json(answer.ok ? { ok: true, message: 'Das Display lädt neu' } : { ok: false, message: 'Das Display ist nicht erreichbar' })
    } catch {
      reopenUntil = 0
      res.json({ ok: false, message: 'Das Display ist nicht erreichbar' })
    }
  })
  host.route('get', '/reopen', (_req, res) => {
    const open = Date.now() < reopenUntil
    reopenUntil = 0
    res.set('Cache-Control', 'no-store').json({ open })
  })

  // The lines of the settings page: how the server delivers and when (the status block of the page asks for them)
  host.route('get', '/state', async (_req, res) => {
    const s = await host.settings()
    const provider = providerOf(s)
    res.set('Cache-Control', 'no-store')
    if (!Number.isFinite(s.lat) || !Number.isFinite(s.lon)) {
      res.json({ rows: [{ label: 'Ort', value: 'Kein Ort gewählt', tone: 'warn' }] })
      return
    }
    const rows = [{ label: 'Neue Werte', value: provider === 'metno' ? 'Etwa alle 30 Minuten' : provider === 'smhi' ? 'Etwa jede Stunde' : provider === 'dwd' ? 'Alle 10 Minuten' : 'Alle 15 Minuten' }]
    try {
      const src = await current(provider, s.lat, s.lon)
      const times = timesOf(src, Date.now())
      // (the DWD: the station the values come from)
      const { station, stationKm } = provider === 'dwd' ? src.build(Date.now()) : {}
      if (station) rows.unshift({ label: 'Wetterstation', value: Number.isFinite(stationKm) ? `${station} (${String(stationKm).replace('.', ',')} km)` : station })
      rows.push({ label: 'Letzte Aktualisierung', value: times.lastText, tone: 'ok' }, { label: 'Nächste Aktualisierung', value: times.nextText })
    } catch (error) {
      host.log.warn(`[Extension weather] ${provider}: ${error}`)
      rows.push({ label: 'Wetterserver', value: 'Keine Antwort', tone: 'warn' })
    }
    res.json({ rows })
  })

  host.route('get', '/places', async (req, res) => {
    const q = String(req.query.q ?? '').trim().slice(0, 80)
    if (q.length < 2) {
      res.json([])
      return
    }
    try {
      const body = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=10&language=de&format=json`)
      res.json((Array.isArray(body?.results) ? body.results : []).filter((r) => Number.isFinite(r?.latitude) && Number.isFinite(r?.longitude)).map(placeOf))
    } catch (error) {
      host.log.warn(`[Extension weather] place search: ${error}`)
      res.status(502).json({ error: 'search failed' })
    }
  })
}

exports._test = { GRID, parseOpenMeteo, parseMetNo, smhiAsMet, smhiForecast, radarFileOf, precipGridOf, parseBrightSky, circularMean, placeOf, trendOf, lerp, lerpDir, clock, SOURCES }
