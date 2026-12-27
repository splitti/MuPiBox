// The covers of the server, kept in the data folder (so the display does not fetch every picture from the server each time a
// tab is opened). A file per item and version of its cover; at most MAX_FILES, the oldest go first. At most PARALLEL fetches
// from the server at a time (the box is a small computer, the display asks for a whole page of covers at once).
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const MAX_FILES = 1000
const PARALLEL = 3
const SAFE = /^[A-Za-z0-9_-]{1,80}$/

function createCovers(dir, { maxFiles = MAX_FILES, parallel = PARALLEL } = {}) {
  let active = 0
  const waiting = []
  const inFlight = new Map()

  const slot = () =>
    new Promise((resolve) => {
      if (active < parallel) {
        active += 1
        resolve()
      } else waiting.push(resolve)
    })
  const release = () => {
    const next = waiting.shift()
    if (next) next()
    else active -= 1
  }

  const fileOf = (id, v) => path.join(dir, `${id}.${v}.jpg`)

  const prune = () => {
    try {
      const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg'))
      if (files.length <= maxFiles) return
      const dated = files.map((f) => ({ f, t: fs.statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => a.t - b.t)
      for (const { f } of dated.slice(0, files.length - maxFiles)) fs.rmSync(path.join(dir, f), { force: true })
    } catch {
      // (a folder that cannot be read: the next save tries again)
    }
  }

  return {
    /**
     * The picture of item `id` in version `v`: from the folder, or `fetch()` ({ bytes } | null) from the server and kept.
     * Returns the bytes, or null when the item has no cover.
     */
    get(id, v, fetch) {
      if (!SAFE.test(id) || !SAFE.test(v)) return Promise.resolve(null)
      const file = fileOf(id, v)
      const key = `${id}.${v}`
      // (the same cover asked for again while it is read or fetched: the same answer - entered before anything is awaited)
      if (!inFlight.has(key)) {
        const work = (async () => {
          try {
            return await fs.promises.readFile(file)
          } catch {
            // (not kept yet)
          }
          await slot()
          try {
            const got = await fetch()
            if (!got?.bytes?.length) return null
            fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
            // (an older version of the same cover goes)
            for (const f of fs.readdirSync(dir))
              if (f.startsWith(`${id}.`) && f !== path.basename(file)) fs.rmSync(path.join(dir, f), { force: true })
            const tmp = `${file}.tmp`
            fs.writeFileSync(tmp, got.bytes, { mode: 0o600 })
            fs.renameSync(tmp, file)
            prune()
            return got.bytes
          } finally {
            release()
          }
        })().finally(() => inFlight.delete(key))
        inFlight.set(key, work)
      }
      return inFlight.get(key)
    },

    /** Forgets every kept cover (signed out). */
    clear() {
      fs.rmSync(dir, { recursive: true, force: true })
    },

    /**
     * The covers belong to `owner` (server and account; a fingerprint of them is kept in the folder): those of another one are
     * forgotten. A restart of the box keeps them.
     */
    ownedBy(owner) {
      const mark = path.join(dir, 'owner')
      const want = crypto.createHash('sha256').update(String(owner)).digest('hex')
      let have = ''
      try {
        have = fs.readFileSync(mark, 'utf8').trim()
      } catch {
        // (none yet)
      }
      if (have === want) return
      fs.rmSync(dir, { recursive: true, force: true })
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
      fs.writeFileSync(mark, want, { mode: 0o600 })
    },

    get dir() {
      return dir
    },
  }
}

module.exports = { createCovers }
