#!/usr/bin/env node
'use strict'
// Try the cover search of the Handy-Stream extension on this computer, without a box or a phone.
// Full explanation: the manual page "Handy-Stream: Coversuche" (src/backend-api/src/manual/content/de/erweiterungen/handy-stream-cover.md)
//
//   node tools/phone-cover-try.js find  --artist "Hubert von Goisern" --album "Eswaramoi" --title "Koa Hiatamadl" [--sources itunes,sr,ard]
//       Asks the real sources in the given order exactly as the box does and prints every step and the picture that wins.
//       --custom rows.json  also tries your own source: the card "Eigene Quelle" as a JSON list with one entry
//                           ([{"name":"BR","url":"https://…{title}","image":"items.0.cover.url","host":"img.example.de"}]);
//                           it is the source custom1 (the same checks as on the box: what is wrong is named)
//
//   node tools/phone-cover-try.js probe "<address with {artist} {album} {title}>" --artist ... [--title ...] \
//        [--items results] [--image artworkUrl100] [--allow "^https://is1-ssl\.mzstatic\.com/"] \
//        [--name title --names artist,album,title --match equal|either|part] \
//        [--method POST --body '{"query":"...","variables":{"q":"{artist|album|title}"}}']
//       For a new source: asks one address, shows what the answer looks like (where the pictures are), and - when you say where
//       (--image, --items) - what the extension would take from it. Nothing is stored; change the options until the picture is right.

const covers = require('../extensions/phone/covers.js')

const args = process.argv.slice(2)
const mode = args.shift()
const options = {}
const rest = []
while (args.length) {
  const arg = args.shift()
  if (arg.startsWith('--')) options[arg.slice(2)] = args.shift()
  else rest.push(arg)
}
const track = { artist: options.artist ?? '', album: options.album ?? '', title: options.title ?? '' }

/** Every place in the JSON answer that holds something that looks like a picture's address: "results.0.artworkUrl100 = https://..." */
function pictureLike(json) {
  const found = []
  const walk = (value, path) => {
    if (found.length >= 25) return
    if (typeof value === 'string') {
      if (/^https?:\/\//i.test(value) && (/\.(?:jpe?g|png|webp|gif)(?:[?#]|$)/i.test(value) || /image|img|cover|artwork|picture|thumb/i.test(`${path} ${value}`))) found.push([path, value])
    } else if (Array.isArray(value)) {
      // (the first entries are enough to see the shape)
      value.slice(0, 2).forEach((item, index) => walk(item, path ? `${path}.${index}` : String(index)))
    } else if (value && typeof value === 'object') {
      for (const [key, item] of Object.entries(value)) walk(item, path ? `${path}.${key}` : key)
    }
  }
  walk(json, '')
  return found
}

/** The shape of an answer in a few lines: the keys, the lists and how long they are. */
function shape(value, path = '', depth = 0, lines = []) {
  if (lines.length > 40 || depth > 4) return lines
  if (Array.isArray(value)) {
    lines.push(`${path || '(answer)'}: list of ${value.length}`)
    if (value[0] && typeof value[0] === 'object') shape(value[0], `${path ? `${path}.` : ''}0`, depth + 1, lines)
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      const here = path ? `${path}.${key}` : key
      if (Array.isArray(item) || (item && typeof item === 'object')) shape(item, here, depth + 1, lines)
      else lines.push(`${here} = ${JSON.stringify(item)?.slice(0, 70)}`)
    }
  }
  return lines
}

async function find() {
  let custom = { sources: [], problems: [] }
  if (options.custom) {
    custom = covers.buildAllCustom(JSON.parse(require('node:fs').readFileSync(options.custom, 'utf8')))
    for (const problem of custom.problems) console.log(`row ${problem.row}: the field "${problem.error}" is wrong (see the manual page Handy-Stream: Coversuche, section 4)`)
  }
  const order = options.sources ? options.sources.split(',') : [...covers.DEFAULT_ORDER.split(','), ...custom.sources.map((source) => source.id)]
  const dns = require('node:dns').promises
  console.log(`track: ${JSON.stringify(track)}\nsources: ${order.join(', ')}\n`)
  const finder = covers.createCoverFinder({
    request: fetch,
    trace: (line) => console.log(`  ${line}`),
    extra: () => custom.sources,
    resolve: async (name) => (await dns.lookup(name, { all: true }).catch(() => [])).map((found) => found.address),
  })
  const picture = await finder.find(track, order)
  console.log(picture === null ? '\nNo source could be reached.' : picture ? `\nCover: ${picture}` : '\nNo source has a cover for this track.')
}

async function probe() {
  const template = rest[0]
  if (!template) throw new Error('give the address as the first argument (see the top of this file)')
  const step = {
    url: template,
    method: options.method ?? 'GET',
    headers: options.body ? { 'content-type': 'application/json' } : undefined,
    body: options.body ? JSON.parse(options.body) : undefined,
    items: options.items ?? '',
    image: options.image,
    allow: new RegExp(options.allow ?? '^https?://', 'i'),
    name: options.name,
    names: options.names ? options.names.split(',') : undefined,
    match: options.match,
  }
  const url = covers.fill(step.url, track, true)
  if (!url) throw new Error('the address needs a field that is empty: give --artist, --album or --title')
  const body = step.body ? covers.fillBody(step.body, track) : undefined
  console.log(`${step.method} ${url}${body ? `\nbody: ${JSON.stringify(body.variables ?? body)}` : ''}\n`)
  const response = await fetch(url, { method: step.method, headers: { 'user-agent': 'MuPiBox', ...(step.headers ?? {}) }, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(8000) })
  console.log(`answer: HTTP ${response.status}`)
  const json = await response.json().catch(() => null)
  if (!json) throw new Error('the answer is not JSON (the extension only reads JSON)')
  console.log('\nthe shape of the answer:')
  for (const line of shape(json)) console.log(`  ${line}`)
  console.log('\nplaces that look like a picture (use one as --image; the part before the list number is --items):')
  for (const [path, value] of pictureLike(json)) console.log(`  ${path} = ${value.slice(0, 100)}`)
  if (step.image) {
    const picture = covers.pickCover(step, json, track)
    console.log(`\nwith --items "${step.items}" --image "${step.image}"${step.name ? ` --name "${step.name}" --match ${step.match}` : ''} the extension takes:\n  ${picture || '(nothing: wrong path, no entry that fits the track, or the address is not allowed)'}`)
    if (!picture && step.items) {
      const list = covers.getPath(json, step.items)
      console.log(`  (--items points at ${Array.isArray(list) ? `a list of ${list.length}` : 'something that is not a list'})`)
    }
  } else {
    console.log('\nGive --image (and --items for a list) to see what the extension would take.')
  }
}

;(mode === 'find' ? find() : mode === 'probe' ? probe() : Promise.reject(new Error('say "find" or "probe" (see the top of this file)'))).catch((err) => {
  console.error(`\n${err.message ?? err}`)
  process.exitCode = 1
})
