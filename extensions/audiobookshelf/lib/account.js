const RENEW_BEFORE_S = 60

/** The expiry (seconds since 1970) of a JWT, without checking it (the server does that); 0 if it has none. */
function expiryOf(token) {
  try {
    const part = String(token).split('.')[1]
    const payload = JSON.parse(Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8'))
    return Number.isFinite(payload?.exp) ? payload.exp : 0
  } catch {
    return 0
  }
}

function createAccount({ store, log, now = () => Date.now() }) {
  let account = store.load()
  let renewing = null

  if (account === null && store.unreadable())
    log.warn('[audiobookshelf] the saved sign-in cannot be read on this box - sign in again in the app')

  const save = (next) => {
    account = next
    store.save(next)
  }

  const markInvalid = () => {
    if (account && !account.invalid) save({ ...account, invalid: true })
  }

  const renew = (client) => {
    if (!renewing) {
      const before = account
      renewing = client
        .refresh(before.refreshToken)
        .then((r) => {
          // (the account may have been replaced meanwhile: then this result belongs to nobody)
          if (account === before)
            save({
              ...before,
              accessToken: r.accessToken,
              refreshToken: r.refreshToken,
              user: { ...before.user, ...r.user },
              invalid: false,
            })
          return account.accessToken
        })
        .catch((error) => {
          if (error.kind === 'auth' && account === before) markInvalid()
          throw error
        })
        .finally(() => {
          renewing = null
        })
    }
    return renewing
  }

  return {
    /** The account for this server address, or null (none, or one of another server). */
    current(server) {
      return account && account.server === server ? account : null
    },

    /** A token to use now; renews it when it is about to end. Throws (kind 'auth' when the account is no longer accepted). */
    async token(client) {
      const a = this.current(client.base)
      if (!a) throw Object.assign(new Error('not signed in'), { kind: 'none' })
      if (a.invalid) throw Object.assign(new Error('sign in again'), { kind: 'auth' })
      if (a.method === 'apikey') return a.apiKey
      const exp = expiryOf(a.accessToken)
      if (exp && exp - now() / 1000 > RENEW_BEFORE_S) return a.accessToken
      return renew(client)
    },

    /** Runs fn(token); on a refused token it renews once and tries again. A refused key or refresh token marks the account. */
    async authorized(client, fn) {
      const first = await this.token(client)
      try {
        return await fn(first)
      } catch (error) {
        if (error.kind !== 'auth') throw error
        const a = this.current(client.base)
        if (!a || a.method === 'apikey') {
          markInvalid()
          throw error
        }
        const second = await renew(client)
        try {
          return await fn(second)
        } catch (again) {
          if (again.kind === 'auth') markInvalid()
          throw again
        }
      }
    },

    /** A new sign-in replaces the account before (FA-020); the session of the one before is ended at its server, if it can be. */
    async replace(next, client) {
      const before = account
      save({ ...next, invalid: false })
      if (before?.refreshToken && before.server === next.server && before.refreshToken !== next.refreshToken) {
        await client.logout(before.refreshToken).catch(() => false)
      }
    },

    /** What the server says of the user now (the check every 10 minutes): kept when it changed, e.g. the right to download (FA-043). */
    updateUser(server, user) {
      const a = this.current(server)
      if (!a || !user || String(user.id) !== String(a.user?.id)) return false
      const next = { ...a.user, ...user }
      if (Object.keys(next).every((k) => next[k] === a.user[k])) return false
      save({ ...a, user: next })
      return true
    },

    /** Signs out: ends the session at the server (if it answers) and forgets the account. */
    async clear(client) {
      const before = account
      account = null
      store.clear()
      if (before?.refreshToken && client && before.server === client.base)
        await client.logout(before.refreshToken).catch(() => false)
    },

    get raw() {
      return account
    },
  }
}

module.exports = { createAccount, expiryOf }
