// "Alle Daten löschen" (NFA-008): before the extension is removed, everything of it goes - the core keeps the data folder and the
// settings of a removed extension for a new install, and an extension is not told when it is removed. The API part signs out,
// forgets what it holds and empties the data folder; the settings only the player part can write (host.settings.set). It is asked
// over the player's port, which a page of the network reaches too (the core passes /api/player on): so the API part leaves a key
// in the data folder - nobody else can read it - and the player part takes it once.
const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const TOKEN_FILE = 'wipe.token'
// a key older than this is not taken (the API part asks at once)
const TOKEN_MS = 30 * 1000

/** A new key for the player part, kept in the data folder (mode 600). */
function issueToken(dataDir) {
  const token = crypto.randomBytes(24).toString('hex')
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 })
  fs.writeFileSync(path.join(dataDir, TOKEN_FILE), JSON.stringify({ token, at: Date.now() }), { mode: 0o600 })
  return token
}

/** Is `given` the key the API part left (and not old)? It is taken: asked again, the answer is no. */
function takeToken(dataDir, given) {
  const file = path.join(dataDir, TOKEN_FILE)
  let kept
  try {
    kept = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return false
  }
  fs.rmSync(file, { force: true })
  const want = Buffer.from(String(kept?.token ?? ''))
  const have = Buffer.from(String(given ?? ''))
  if (!want.length || want.length !== have.length || Date.now() - Number(kept.at) > TOKEN_MS) return false
  return crypto.timingSafeEqual(want, have)
}

/** Everything in the data folder goes (the folder stays: the core made it). */
function emptyDataDir(dataDir) {
  let names = []
  try {
    names = fs.readdirSync(dataDir)
  } catch {
    return
  }
  for (const name of names) fs.rmSync(path.join(dataDir, name), { recursive: true, force: true })
}

module.exports = { issueToken, takeToken, emptyDataDir, TOKEN_FILE }
