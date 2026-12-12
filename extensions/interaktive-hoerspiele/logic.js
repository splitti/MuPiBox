// Interactive audio plays, the pure parts of the API side: the addresses of the ARD's content server (the extension talks to no other),
// what a scene or a play looks like for the display, who may change something and what a saved position may hold.
// Nothing here touches the box or the network, so the tests run anywhere.
'use strict'

/** The content server of the ARD's "Hörspiel Abenteuer": the only host this extension contacts. */
const ORIGIN = 'https://abenteuer.ard.de'
const STRAPI = `${ORIGIN}/api/strapi`

const SCENE_QUERY =
  'populate[visual][populate]=image&populate[audio_scene]=true&populate[audio_host]=true&populate[decisions][populate]=audio_decision' +
  '&populate[set_variables]=true&populate[auto_jumps][populate]=target_scene&publicationState=live'

const PLAYS_QUERY =
  'populate[cover_image][fields][0]=url&populate[cover_image_end][fields][0]=url&populate[title_image][fields][0]=url&populate[host_image][fields][0]=url' +
  '&populate[badge_icon][fields][0]=url&populate[end_scenes][fields][0]=id&populate[start_scene][fields][0]=id&populate[play_variables]=true' +
  '&populate[end_actions][populate][target_scene][fields][0]=id&filters[hidden][$ne]=true&sort=createdAt:desc'

const MEDIA_TYPES = { wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', m4a: 'audio/mp4', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

const sceneUrl = (id) => `${STRAPI}/api/scenes?filters[id][$eq]=${encodeURIComponent(String(id))}&${SCENE_QUERY}`
const playsUrl = () => `${STRAPI}/api/plays?${PLAYS_QUERY}`
const mediaUrl = (file) => `${STRAPI}/uploads/${encodeURIComponent(file)}`

/** A whole number from a query value or a scene id; null when it is none (ids are small positive numbers). */
function idOf(value) {
  const n = typeof value === 'object' && value !== null ? Number(value.id) : Number(value)
  return Number.isInteger(n) && n > 0 && n < 1e9 ? n : null
}

/** The file name of a media address ("/uploads/x.wav" or "x.wav"); null unless it is a plain name of a type this extension plays or shows. */
function mediaName(value) {
  if (typeof value !== 'string') return null
  const name = value.startsWith('/uploads/') ? value.slice('/uploads/'.length) : value
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/.test(name) || name.includes('..')) return null
  const ext = name.split('.').pop().toLowerCase()
  return Object.hasOwn(MEDIA_TYPES, ext) ? name : null
}

const mediaOf = (file) => (file && typeof file === 'object' ? mediaName(file.url) : null)
const text = (value) => (typeof value === 'string' ? value : null)
const seconds = (value) => (Number.isFinite(Number(value)) && value !== null && value !== '' ? Number(value) : null)

/** Subtitle lines [{ speaker, start, end, text }], the ones that make sense. */
function lines(list) {
  return (Array.isArray(list) ? list : [])
    .map((l) => ({ speaker: text(l?.speaker) ?? '', start: seconds(l?.start), end: seconds(l?.end), text: text(l?.text) ?? '' }))
    .filter((l) => l.start !== null && l.end !== null && l.end > l.start && l.text !== '')
    .slice(0, 400)
}

/** The scene as the display needs it (file names, not addresses). */
function normalizeScene(raw) {
  const id = idOf(raw?.id)
  if (id === null) return null
  const decisions = (Array.isArray(raw.decisions) ? raw.decisions : [])
    .map((d) => ({ id: idOf(d), label: (text(d?.decision) ?? text(d?.title) ?? '').trim(), audio: mediaOf(d?.audio_decision) }))
    .filter((d) => d.id !== null)
  return {
    id,
    title: text(raw.title) ?? '',
    question: text(raw.question),
    delay: seconds(raw.delay_decisions) ?? 10,
    audioScene: mediaOf(raw.audio_scene),
    audioHost: mediaOf(raw.audio_host),
    visuals: (Array.isArray(raw.visual) ? raw.visual : [])
      .map((v) => ({
        file: mediaOf(Array.isArray(v?.image) ? v.image[0] : v?.image),
        x: seconds(v?.center_x) ?? 0,
        y: seconds(v?.center_y) ?? 0,
        burns: v?.burns === true,
        invert: v?.invert_burns === true,
        factor: seconds(v?.burns_factor) ?? 1,
        timecode: seconds(v?.timecode),
      }))
      .filter((v) => v.file),
    subtitles: lines(raw.subtitles),
    subtitlesHost: lines(raw.subtitles_host),
    decisions,
    bell: { enabled: raw.bell_enabled === true, at: seconds(raw.bell_timecode) ?? 0 },
    setVariables: (Array.isArray(raw.set_variables) ? raw.set_variables : [])
      .filter((v) => typeof v?.key === 'string' && v.key !== '')
      .map((v) => ({ key: v.key, value: String(v.value ?? '') })),
    autoJumps: (Array.isArray(raw.auto_jumps) ? raw.auto_jumps : [])
      .map((j) => ({ variable: text(j?.variable) ?? '', operator: text(j?.operator) ?? '', value: String(j?.value ?? ''), target: idOf(j?.target_scene) }))
      .filter((j) => j.variable && j.target !== null),
  }
}

/** A rich text (a list of blocks with children) as paragraphs of plain text. */
function paragraphs(blocks) {
  return (Array.isArray(blocks) ? blocks : [])
    .map((b) => (Array.isArray(b?.children) ? b.children.map((c) => text(c?.text) ?? '').join('') : ''))
    .map((p) => p.trim())
    .filter((p) => p !== '')
}

const KINDS = new Set(['restart', 'retry_checkpoint', 'choose_play'])

/** The play as the display needs it. */
function normalizePlay(raw) {
  const id = idOf(raw?.id)
  const slug = text(raw?.slug)
  const start = idOf(raw?.start_scene)
  if (id === null || !slug || !/^[A-Za-z0-9_-]{1,120}$/.test(slug) || start === null) return null
  const variables = {}
  for (const v of Array.isArray(raw.play_variables) ? raw.play_variables : []) {
    if (typeof v?.key === 'string' && v.key !== '' && v.key !== 'bells' && !['__proto__', 'constructor', 'prototype'].includes(v.key)) variables[v.key] = String(v.value ?? '')
  }
  const ends = [...(Array.isArray(raw.end_scenes) ? raw.end_scenes : []), raw.end_scene].map(idOf).filter((n) => n !== null)
  return {
    id,
    slug,
    title: text(raw.title) ?? slug,
    subline: text(raw.subline) ?? '',
    sublineEnd: text(raw.subline_end) ?? '',
    description: paragraphs(raw.description),
    copyEnd: paragraphs(raw.copy_end),
    author: text(raw.author),
    duration: text(raw.duration),
    age: text(raw.recommended_age),
    language: text(raw.language),
    badge: text(raw.badge_text),
    hasBells: raw.has_bells === true,
    cover: mediaOf(raw.cover_image),
    coverEnd: mediaOf(raw.cover_image_end),
    titleImage: mediaOf(raw.title_image),
    hostImage: mediaOf(raw.host_image),
    startScene: start,
    endScenes: [...new Set(ends)],
    variables,
    endActions: (Array.isArray(raw.end_actions) ? raw.end_actions : [])
      .filter((a) => KINDS.has(a?.kind))
      .map((a) => ({
        label: text(a.label) ?? '',
        kind: a.kind,
        variable: text(a.condition_variable) || null,
        value: a.condition_value === null || a.condition_value === undefined ? null : String(a.condition_value),
        target: idOf(a.target_scene),
      })),
  }
}

/**
 * True when a request comes from the box itself: its own display (loopback, or one of the box's own addresses when the display reaches
 * the server by that), not a phone in the network (and not through a proxy).
 */
function fromBox(request, own = []) {
  if (request?.headers?.['x-forwarded-for']) return false
  const address = String(request?.socket?.remoteAddress ?? request?.ip ?? '').replace(/^::ffff:/, '')
  return address === '127.0.0.1' || address === '::1' || (address !== '' && own.includes(address))
}

/** The ids of a list in a query ("3,17,x,17"): whole numbers once each, at most `max`. */
function idList(value, max = 12) {
  return [...new Set(String(value ?? '').split(',').map(idOf).filter((n) => n !== null))].slice(0, max)
}

/** A saved position from a query: only what the player can use, cut to sane sizes; null when it is not one. */
function cleanSave(query, knownSlug) {
  const slug = text(query?.play)
  const scene = idOf(query?.scene)
  if (!slug || slug !== knownSlug || scene === null) return null
  const t = Number(query.t)
  let vars = {}
  try {
    const parsed = JSON.parse(String(query.vars ?? '{}'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      for (const [key, value] of Object.entries(parsed).slice(0, 40)) {
        if (/^[A-Za-z0-9_-]{1,40}$/.test(key) && !['__proto__', 'constructor', 'prototype', 'bells'].includes(key) && ['string', 'number', 'boolean'].includes(typeof value)) vars[key] = String(value).slice(0, 60)
      }
    }
  } catch {
    vars = {}
  }
  return {
    scene,
    phase: query.phase === 'host' ? 'host' : 'scene',
    t: Number.isFinite(t) && t > 0 && t < 36000 ? Math.round(t * 10) / 10 : 0,
    bells: idList(query.bells, 200),
    vars,
    title: String(query.title ?? '').slice(0, 120),
  }
}

/** A play's title as a folder name of the media (no path characters, no dots at the ends); null when nothing is left. */
function folderName(title) {
  const name = String(title ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 80)
    .trim()
  return name || null
}

module.exports = { folderName, ORIGIN, STRAPI, MEDIA_TYPES, sceneUrl, playsUrl, mediaUrl, idOf, mediaName, normalizeScene, normalizePlay, paragraphs, fromBox, idList, cleanSave }
