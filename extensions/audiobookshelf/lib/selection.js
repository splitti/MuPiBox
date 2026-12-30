// What the parents choose on the page of the extension, kept in one file of its data folder (decision 2026-12-29): the tags
// of the tabs (FA-041), the tags of the auto-download (FA-044) and the books deleted in the app that the auto-download does
// not load again (F-045). Not in the settings: only the player part can write those, the page talks to the API part. The
// file survives an update of the extension; "Alle Daten löschen" takes it with the data folder. It is not in the backup
// of the box (like the sign-in).
const fs = require('node:fs')
const path = require('node:path')
const { normalizeTag } = require('./library.js')

const MAX_TAGS = 300
const MAX_DELETED = 5000
const KINDS = ['filter', 'auto']

function createSelection(file, { log } = {}) {
  const empty = () => ({ filter: [], auto: [], deleted: [] })
  const clean = (list, max) => {
    const seen = new Set()
    const out = []
    for (const t of Array.isArray(list) ? list : []) {
      const form = String(t ?? '')
        .trim()
        .slice(0, 100)
      const key = normalizeTag(form)
      if (!key || seen.has(key)) continue
      seen.add(key)
      out.push(form)
      if (out.length >= max) break
    }
    return out
  }
  const read = () => {
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
      return {
        filter: clean(raw.filter, MAX_TAGS),
        auto: clean(raw.auto, MAX_TAGS),
        deleted: [...new Set((Array.isArray(raw.deleted) ? raw.deleted : []).map(String))].slice(-MAX_DELETED),
      }
    } catch (error) {
      if (error.code !== 'ENOENT') log?.warn?.(`[audiobookshelf] ${path.basename(file)} not readable, starting empty`)
      return null
    }
  }
  let data = read()
  const save = () => {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
    const tmp = `${file}.${process.pid}.tmp`
    fs.writeFileSync(tmp, `${JSON.stringify(data)}\n`, { mode: 0o600 })
    fs.renameSync(tmp, file)
  }
  const now = () => data ?? empty()

  return {
    /** Is there a file yet (else the tag filter of 1.4.0 is taken over once - adopt). */
    get exists() {
      return data !== null
    },
    /** The tags chosen: kind 'filter' (the tabs) or 'auto' (the auto-download); as written at the server when chosen. */
    tags(kind) {
      return [...now()[kind]]
    },
    /** One tag ticked or unticked (case does not matter); true when something changed. */
    set(kind, tag, on) {
      if (!KINDS.includes(kind)) return false
      const key = normalizeTag(tag)
      if (!key) return false
      const d = now()
      const has = d[kind].some((t) => normalizeTag(t) === key)
      if (has === on) return false
      const list = on ? clean([...d[kind], String(tag)], MAX_TAGS) : d[kind].filter((t) => normalizeTag(t) !== key)
      data = { ...d, [kind]: list }
      save()
      return true
    },
    /** The tag filter of the settings before 1.5.0 (one text field) as the first choice: once, when there is no file yet. */
    adopt(tagFilter) {
      if (data !== null) return false
      const tag = String(tagFilter ?? '').trim()
      if (!tag) return false
      data = { ...empty(), filter: clean([tag], MAX_TAGS) }
      save()
      return true
    },
    /** A book deleted in the app: the auto-download leaves it (F-045); a download by hand takes it off the list. */
    isDeleted(id) {
      return now().deleted.includes(String(id))
    },
    markDeleted(id, on) {
      const d = now()
      const has = d.deleted.includes(String(id))
      if (has === on) return
      data = {
        ...d,
        deleted: on ? [...d.deleted, String(id)].slice(-MAX_DELETED) : d.deleted.filter((x) => x !== String(id)),
      }
      save()
    },
    /** "Alle Daten löschen": forgotten (the file goes with the data folder). */
    clear() {
      data = null
    },
  }
}

module.exports = { createSelection, MAX_TAGS }
