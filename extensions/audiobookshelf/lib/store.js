const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const AAD = Buffer.from('mupibox-audiobookshelf-account-v1')

function createStore(dir) {
  const keyFile = path.join(dir, 'key.bin')
  const file = path.join(dir, 'account.enc')

  const ensureDir = () => fs.mkdirSync(dir, { recursive: true, mode: 0o700 })

  const writeAtomic = (target, data) => {
    ensureDir()
    const tmp = `${target}.${process.pid}.tmp`
    fs.writeFileSync(tmp, data, { mode: 0o600 })
    fs.chmodSync(tmp, 0o600)
    fs.renameSync(tmp, target)
  }

  const key = (create) => {
    try {
      const k = fs.readFileSync(keyFile)
      if (k.length === 32) return k
    } catch {}
    if (!create) return null
    const k = crypto.randomBytes(32)
    writeAtomic(keyFile, k)
    return k
  }

  return {
    file,
    /** The account, or null (none, or not readable). */
    load() {
      let raw
      try {
        raw = JSON.parse(fs.readFileSync(file, 'utf8'))
      } catch {
        return null
      }
      const k = key(false)
      if (!k || raw?.v !== 1) return null
      try {
        const decipher = crypto.createDecipheriv('aes-256-gcm', k, Buffer.from(raw.iv, 'base64'))
        decipher.setAAD(AAD)
        decipher.setAuthTag(Buffer.from(raw.tag, 'base64'))
        const text = Buffer.concat([decipher.update(Buffer.from(raw.data, 'base64')), decipher.final()]).toString(
          'utf8',
        )
        return JSON.parse(text)
      } catch {
        return null
      }
    },
    /** Saves the account (replaces the one before). */
    save(account) {
      const k = key(true)
      const iv = crypto.randomBytes(12)
      const cipher = crypto.createCipheriv('aes-256-gcm', k, iv)
      cipher.setAAD(AAD)
      const data = Buffer.concat([
        cipher.update(JSON.stringify({ ...account, savedAt: new Date().toISOString() }), 'utf8'),
        cipher.final(),
      ])
      writeAtomic(
        file,
        JSON.stringify({
          v: 1,
          iv: iv.toString('base64'),
          tag: cipher.getAuthTag().toString('base64'),
          data: data.toString('base64'),
        }),
      )
    },
    /** Forgets the account (the key stays). */
    clear() {
      try {
        fs.unlinkSync(file)
      } catch {}
    },
    /** Whether a file is there that cannot be read (for one note in the log). */
    unreadable() {
      return fs.existsSync(file) && this.load() === null
    },
  }
}

module.exports = { createStore }
