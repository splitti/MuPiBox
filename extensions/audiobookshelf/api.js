const { request } = require('./lib/http.js')
const { createClient, normalizeServer } = require('./lib/abs.js')
const { createStore } = require('./lib/store.js')
const { createAccount } = require('./lib/account.js')
const { precondition, createReporter } = require('./lib/connection.js')
const { pkce, createPending, parseReturn } = require('./lib/oidc.js')
const library = require('./lib/library.js')
const { createCovers } = require('./lib/covers.js')
const { issueToken, emptyDataDir } = require('./lib/wipe.js')
const { createSelection, MAX_TAGS } = require('./lib/selection.js')
const { createAwake } = require('./lib/awake.js')
const { createListening, fromBox } = require('./lib/listen.js')
const { createCopies } = require('./lib/copies.js')
const { createDownloads, sizeText, DL, HINT } = require('./lib/download.js')
const { localNames, nameKey, CATEGORY } = require('./lib/local.js')
const fs = require('node:fs')
const path = require('node:path')

const ID = 'audiobookshelf'
const CHECK_EVERY_MS = 60 * 1000
// the server went away while the WiFi is there: checked this often for QUICK_FOR_MS, so the tabs come back soon after it
// (with no WiFi, or away from home, nothing is asked at the server: the box stays at CHECK_EVERY_MS - the battery)
const QUICK_EVERY_MS = 15 * 1000
const QUICK_FOR_MS = 10 * 60 * 1000
const QUICK_TIMEOUT_MS = 5000
const WHO_EVERY_MS = 10 * 60 * 1000
// the libraries are loaded anew this often, and when the display opens one that is older than LIBRARY_FRESH_MS
const LIBRARY_EVERY_MS = 5 * 60 * 1000
const LIBRARY_FRESH_MS = 60 * 1000
const ITEM_ID = /^[A-Za-z0-9_-]{1,80}$/
const METHODS = ['local', 'apikey', 'oidc']
const METHOD_TEXT = { local: 'Benutzername und Passwort', apikey: 'API-Key', oidc: 'OpenID Connect (OIDC)' }
// the list of the app shows at most this many books (checklist)
const MAX_ROWS = 300
// which titles lie on the box: looked for again after this long (or at once after a download or a delete)
const LOCAL_FRESH_MS = 20 * 1000
// a failed start of an OIDC sign-in is said again for this long without asking the server (the app asks the form every 4 s)
const OIDC_FAIL_MS = 30 * 1000
// (the user name of the first step of a sign-in is kept this long - U-07)
const LOCAL_USER_MS = 10 * 60 * 1000

const MSG = {
  noServer: 'Bitte zuerst die Adresse des Servers eintragen und speichern.',
  unreachable: 'Server nicht erreichbar',
  cert: 'Zertifikat ungültig',
  notAbs: 'Unter dieser Adresse antwortet kein Audiobookshelf-Server.',
  serverError: 'Der Server hat einen Fehler gemeldet.',
  loginFailed: 'Anmeldung fehlgeschlagen',
  apiKeyInvalid: 'API-Key ungültig',
  rate: 'Zu viele Versuche. Bitte später erneut versuchen.',
  again: 'Bitte erneut anmelden',
  notDone: 'Die Anmeldung ist noch nicht abgeschlossen. Bitte zuerst beim Anbieter anmelden.',
  oidcOff: 'OIDC ist am Audiobookshelf-Server nicht eingeschaltet.',
  redirect:
    'Diese Rücksprungadresse am Audiobookshelf-Server eintragen (Einstellungen › Authentifizierung › Erlaubte Mobile-Redirect-URIs): {}',
  signedIn: 'Angemeldet als {}',
  signedOut: 'Abgemeldet',
  wiped: 'Alle Daten der Erweiterung gelöscht',
  wipedNotSettings: 'Daten gelöscht, die Einstellungen konnten nicht zurückgesetzt werden',
  missing: 'Bitte alle Felder ausfüllen.',
}

// The lines of the status block: fixed sentences, so the app can translate them (i18n/en.json)
const CONN = {
  unconfigured: { value: 'Keine Adresse eingetragen', tone: 'warn' },
  away: { value: 'Nicht im Heimnetz' },
  offline: { value: 'Box ist offline', tone: 'warn' },
  unreachable: { value: 'Server nicht erreichbar', tone: 'error' },
  cert: { value: 'Zertifikat ungültig', tone: 'error' },
  connected: { value: 'Verbunden', tone: 'ok' },
  checking: { value: 'Wird geprüft' },
}
// The line with the version of the server: "Audiobookshelf 3.0.1" (a name, not translated)
const VERSION = 'Audiobookshelf'
const ROW = {
  server: 'Server',
  notSet: 'Nicht eingetragen',
  connection: 'Verbindung',
  signIn: 'Anmeldung',
  notSignedIn: 'Nicht angemeldet',
  relogin: 'Neu anmelden',
  method: 'Anmeldeweg',
  download: 'Herunterladen',
  noDownload: 'Das Recht zum Herunterladen fehlt',
  home: 'Heimnetz',
  wifi: 'WLAN der Box',
  noWifi: 'Kein WLAN',
  signOut: 'Abmelden',
  signOutAsk: 'Die Box meldet sich vom Audiobookshelf-Server ab.',
  books: 'Hörbücher',
  libraries: 'Bibliotheken',
  noBooks: 'Keine Hörbücher gefunden',
  noBooksHint: 'Kontorechte am Server und gewählte Schlagwörter prüfen',
  loading: 'Wird geladen',
  pending: 'Fortschritt',
  pendingValue: 'Wartet auf den Server: {}',
  version: 'Version',
}
// The card "Herunterladen" of the app
// The lists of tags on the page (FA-041)
const TAGROW = {
  gone: 'Am Server nicht mehr vergeben',
}

const DLROW = {
  free: 'Speicher frei',
  loading: 'Lädt',
  waiting: 'Wartet',
  last: 'Zuletzt',
  cancel: 'Abbrechen',
  cancelAsk: 'Der Download wird abgebrochen, die halb geladenen Dateien werden gelöscht.',
  cancelAll: 'Alle abbrechen',
  cancelAllAsk: 'Die wartenden Downloads werden abgebrochen.',
  idle: 'Kein Download',
  notConnected: 'Erst mit dem Server verbinden und anmelden.',
  downloaded: 'Heruntergeladen',
  remove: 'Löschen',
  removeAsk: 'Die Kopie auf der Box wird gelöscht. Am Server bleibt das Hörbuch.',
  removed: 'Gelöscht',
  notThere: 'Nicht mehr auf der Box',
  removeFailed: 'Löschen nicht möglich',
  keep: 'Löschen geht unten unter „Auf der Box“.',
  searchTitle: 'Hörbücher suchen',
  searchText: 'Titel oder Autor eingeben. Leer zeigt alle (höchstens 300).',
  searchField: 'Suche',
  searchSubmit: 'Suchen',
  found: 'Treffer: {}',
  cancelled: 'Abgebrochen',
  nothing: 'Es wird nichts geladen.',
}
// The forms of the card "Anmeldung", one per way (they lie in the card, FA-032; each field has an example)
const FORM = {
  localText:
    'Das Passwort wird nur für die Anmeldung verwendet und nicht gespeichert. Eine neue Anmeldung ersetzt die bisherige.',
  username: 'Benutzername',
  usernameHelp: 'Beispiel: mupibox',
  password: 'Passwort',
  passwordHelp: 'Hinweis: Das Passwort ist beim Tippen sichtbar.',
  submit: 'Anmelden',
  // (two steps, one field each: two fields side by side stand apart in the app - U-07)
  next: 'Weiter',
  passwordStep: 'Anmeldung als {}. Das Passwort wird nur für die Anmeldung verwendet und nicht gespeichert.',
  passwordNow: 'Jetzt das Passwort eingeben',
  otherUser: 'Anderer Benutzername',
  nameFirst: 'Bitte zuerst den Benutzernamen eingeben',
  keyText:
    'Den API-Key legt ein Admin des Audiobookshelf-Servers an (Einstellungen › API-Keys). Eine neue Anmeldung ersetzt die bisherige.',
  key: 'API-Key',
  keyHelp: 'Beispiel: beginnt mit eyJ…, legt ein Audiobookshelf-Admin an',
  // (OIDC is not tried on a real server yet: marked as experimental in its tab and its form)
  oidcText:
    'Experimentell: Diese Anmeldung ist noch nicht getestet. 1. Die Adresse unter „Anmeldeseite“ kopieren und im Browser öffnen. 2. Dort anmelden. 3. „Anmeldung abschließen“ tippen. Kommt der Browser nicht von selbst zur Box zurück, stattdessen „Adresse aus dem Browser einfügen“ tippen.',
  pasteText:
    'Nach der Anmeldung die Adresse aus der Adresszeile des Browsers hier einfügen, dann „Anmeldung abschließen“ tippen.',
  pasteLink: 'Adresse aus dem Browser einfügen',
  backLink: 'Zurück zur Anmeldeseite',
  link: 'Anmeldeseite',
  linkHelp: 'Die Adresse gilt 10 Minuten. Danach „Zurücksetzen“ tippen, dann steht hier eine neue.',
  returned: 'Adresse nach der Anmeldung',
  returnedHelp: 'Beispiel: audiobookshelf://oauth?code=…&state=…',
  oidcSubmit: 'Anmeldung abschließen',
  chooseOidc: 'Als Anmeldeweg OIDC wählen.',
}

/** The settings as the extension uses them (defaults, trimmed, the address normalized). */
function readSettings(raw = {}) {
  return {
    server: normalizeServer(raw.server),
    homeWifi: String(raw.homeWifi ?? '').trim(),
    authMethod: METHODS.includes(raw.authMethod) ? raw.authMethod : 'local',
    allowSelfSigned: raw.allowSelfSigned === true,
    oidcRedirect: String(raw.oidcRedirect ?? '').trim(),
    // (the text field of the tag filter before 1.5.0: only taken over once into the tags chosen - lib/selection.js)
    tagFilter: String(raw.tagFilter ?? '').trim(),
  }
}

const fill = (text, value) => text.replace('{}', value)
const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** The address the app was opened with (to build addresses of the box for the parents' browser); null if it looks wrong. */
function originOf(req) {
  const host = String(req.headers?.host ?? '')
  if (!/^[A-Za-z0-9.\-[\]:]{1,255}$/.test(host)) return null
  const proto = req.protocol === 'https' ? 'https' : 'http'
  return `${proto}://${host}`
}

/** A small page for the parents' browser at the end of an OIDC sign-in (in German and English: the box does not know the browser's language). */
function page(ok, de, en) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Audiobookshelf</title>
<style>body{font-family:system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem;line-height:1.5}h1{font-size:1.3rem;color:${ok ? '#1a7f37' : '#b42318'}}</style></head>
<body><h1>${esc(de)}</h1><p>${esc(en)}</p><p>Du kannst dieses Fenster schließen. / You can close this window.</p></body></html>`
}

exports.activate = (host, deps = {}) => {
  const log = host.log ?? console
  const requestFn = deps.request ?? request
  const now = deps.now ?? (() => Date.now())
  const store = deps.store ?? createStore(host.dataDir)
  const account = createAccount({ store, log, now })
  const reporter = createReporter(log)
  const pending = createPending(now)

  let settings = readSettings({})
  let conn = 'checking' // unconfigured | away | offline | unreachable | cert | connected | checking
  let version = ''
  let wifi = ''
  let wifiOn = false
  // when the server stopped answering (0: it answers): the quick checks after it (QUICK_FOR_MS)
  let lostAt = 0
  /** Checked often now: the server does not answer, the WiFi is there, and it went away a short while ago. */
  const quick = () => conn === 'unreachable' && wifiOn && lostAt > 0 && now() - lostAt < QUICK_FOR_MS
  let whoAt = 0
  let running = null
  // The libraries as last loaded, for whom: server and account (`key`); `at` = when; `seen` = book and podcast libraries the
  // account sees (0 books with seen > 0 is V-09); `raw` = what was loaded, `list` = the tabs from it with the tags chosen
  const NO_LIBS = { key: '', at: 0, list: [], seen: 0, raw: null }
  let libs = NO_LIBS
  const selection = createSelection(path.join(host.dataDir, 'selection.json'), { log })
  let libStale = true
  let libNote = ''
  const covers = deps.covers ?? createCovers(path.join(host.dataDir, 'covers'))
  const copies = createCopies(path.join(host.dataDir, 'copies.json'))

  const clientFor = (s = settings) =>
    createClient({
      server: s.server,
      allowSelfSigned: s.allowSelfSigned,
      requestFn,
      ...(deps.open ? { openFn: deps.open } : {}),
    })
  /** For whom the libraries are: another server or account shows other books (the tags chosen only pick from them). */
  const libKey = (s = settings) => {
    const a = account.current(s.server)
    return a ? `${s.server}|${a.user.id}` : ''
  }
  /** The libraries the display may show now: none when the box is away, offline, the server gone or the sign-in not accepted (FA-022, V-01 to V-03). */
  const shown = () =>
    conn === 'connected' && authState() === 'ok' && libs.key && libs.key === libKey() ? libs.list : []

  /** Loads the libraries anew (after a check found the server). A refused account is marked by account.authorized. */
  const loadLibraries = async (client, s) => {
    const key = libKey(s)
    const run = (fn) => account.authorized(client, fn)
    const { raw, seen } = await library.load({ client, run })
    // (the settings or the account changed meanwhile: this result is for nobody)
    if (key !== libKey()) return
    // (the covers of another server or account go; other tags chosen keep them)
    covers.ownedBy?.(`${s.server}|${account.current(s.server)?.user.id ?? ''}`)
    libs = { key, at: now(), raw, seen, list: [] }
    libStale = false
    reshape()
    // (FA-044: what the load brought is looked at for the auto-download - no request of its own at the server)
    void autoRun()
  }

  /** The tabs from what was loaded, with the tags chosen now (FA-041: a tick in the app shows at once, the server is not asked). */
  const reshape = () => {
    if (!libs.raw) return
    const libraries = library.shape(libs.raw, selection.tags('filter'))
    libs = { ...libs, list: libraries }
    const count = libraries.reduce((n, l) => n + l.count, 0)
    const note = libraries.length === 0 ? 'none' : `${count}/${libraries.length}`
    if (note !== libNote) {
      libNote = note
      const filtered = selection.tags('filter').length > 0
      if (libraries.length === 0)
        log.warn(
          `[audiobookshelf] no audiobooks found (${libs.seen} libraries seen${filtered ? ', with tags chosen' : ''}) - check the account's permissions and the tags chosen`,
        )
      else log.info(`[audiobookshelf] ${count} audiobooks in ${libraries.length} libraries`)
    }
  }

  /** The tabs show a new place of a book at once (the next load of the libraries brings the server's). */
  const changed = (itemId, share, done) => {
    // (also in what was loaded: the tabs built again from it - another tag ticked - keep it)
    libs.raw?.progress.set(String(itemId), { progress: share, finished: done })
    for (const lib of libs.list) {
      let hit = false
      for (const e of lib.entries) {
        for (const b of e.type === 'series' ? e.books : [e]) {
          if (b.id !== itemId) continue
          hit = true
          b.done = done
          b.progress = done ? 100 : share > 0 ? Math.max(1, Math.min(99, Math.round(share * 100))) : 0
        }
      }
      if (hit) lib.v = library.versionOf(lib.entries)
    }
  }

  const listening = createListening({
    ...(deps.retryMs ? { retryMs: deps.retryMs } : {}),
    host,
    log,
    now,
    account,
    clientFor: () => clientFor(),
    shown: () => shown(),
    connected: () => conn === 'connected' && authState() === 'ok',
    changed,
    copies,
  })

  // ---- downloads (lib/download.js) and the copies on the box ----

  /** Every book on a tab (once each). */
  const allBooks = () => {
    const seen = new Map()
    for (const lib of shown())
      for (const e of lib.entries)
        for (const b of e.type === 'series' ? e.books : [e]) if (!seen.has(b.id)) seen.set(b.id, b)
    return [...seen.values()]
  }
  /** Every book loaded (FA-044: also those the tags chosen hide from the tabs), once each; built again only after a load. */
  let loadedFor = null
  let loaded = new Map()
  const loadedBooks = () => {
    if (loadedFor !== libs.raw) {
      loadedFor = libs.raw
      loaded = new Map()
      for (const lib of library.shape(libs.raw, []))
        for (const e of lib.entries) for (const b of e.type === 'series' ? e.books : [e]) loaded.set(b.id, b)
    }
    return loaded
  }
  /** A book that can be downloaded now: of the server and account the libraries were loaded for, while it is connected. */
  const bookOn = (id) =>
    conn === 'connected' && authState() === 'ok' && libs.key && libs.key === libKey()
      ? (loadedBooks().get(id) ?? null)
      : null

  // which titles lie on the box (nameKey of the folders): looked for at most every LOCAL_FRESH_MS
  // (`n` counts the changes: a look that began before one does not count as fresh after it)
  let local = { at: 0, n: 0, names: new Set(), running: null }
  const localNow = () => {
    if (now() - local.at < LOCAL_FRESH_MS) return Promise.resolve(local.names)
    if (!local.running) {
      const n = local.n
      local.running = localNames(host.paths?.media)
        .then((names) => {
          local = { ...local, at: n === local.n ? now() : 0, names, running: null }
          return names
        })
        .catch(() => {
          local.running = null
          return local.names
        })
    }
    return local.running
  }
  const localChanged = () => {
    local = { ...local, at: 0, n: local.n + 1, running: null }
    host.libraryChanged?.()
  }

  const downloads =
    deps.downloads ??
    createDownloads({
      host,
      log,
      now,
      account,
      clientFor: () => clientFor(),
      connected: () => conn === 'connected' && authState() === 'ok',
      bookOn,
      copies,
      note: (kind) => listening.note(kind === 'lost' ? 'dlLost' : kind),
      changedLibrary: localChanged,
      reload: () => {
        libStale = true
        void check()
      },
      onStart: () => awake.poke(),
      onEnd: (entry, kind) => autoEnded(entry, kind),
      ...(deps.downloadDeps ?? {}),
    })
  // ---- FA-044: the auto-download - every book with one of the tags chosen for it that is not on the box ----

  // (left out until the box starts again or the tags of the auto-download change: a book that failed or was cancelled; all of
  // it while the card is full - one message in the app, no new try every few minutes)
  let autoSkip = new Set()
  let autoFull = false
  let autoRunning = false
  const autoReset = () => {
    autoSkip = new Set()
    autoFull = false
  }
  const autoEnded = (entry, kind) => {
    if (entry.from !== 'auto' || kind === 'done') return
    if (kind === 'space' || kind === 'full') {
      if (!autoFull) log.warn('[audiobookshelf] auto-download paused: the card is full')
      autoFull = true
      downloads.dropAuto?.()
    } else autoSkip.add(entry.id)
  }
  const autoRun = async () => {
    const tags = selection.tags('auto')
    if (autoRunning || tags.length === 0 || autoFull || !libs.raw) return
    if (account.current(settings.server)?.user?.canDownload === false) return
    autoRunning = true
    try {
      const waiting = new Set([downloads.job?.id, ...downloads.queue.map((e) => e.id)])
      let added = 0
      for (const id of library.idsWithTags(libs.raw, tags)) {
        if (autoSkip.has(id) || waiting.has(id) || selection.isDeleted(id)) continue
        const answer = await downloads.add(id, 'auto')
        if (answer.ok) added++
        else if (answer.kind === 'space') {
          autoEnded({ id, from: 'auto' }, 'space')
          break
        } else if (answer.kind === 'unreachable' || answer.kind === 'forbidden') break
        // (on the box already - D-06 - or gone: nothing to say; the next load looks again)
        else if (answer.kind !== 'exists') autoSkip.add(id)
      }
      if (added) log.info(`[audiobookshelf] auto-download: ${added} audiobooks in the row`)
    } finally {
      autoRunning = false
    }
  }

  // (FA-040: the box stays on while a download loads or waits - the transitional way of lib/awake.js, NFA-009)
  const awake = createAwake({
    busy: () => downloads.job !== null || downloads.queue.length > 0,
    log,
    ...(deps.awake ?? {}),
  })

  const network = async () => {
    try {
      const res = await requestFn(`${host.apiUrl ?? 'http://127.0.0.1:8200'}/api/network`, { timeoutMs: 3000 })
      return res.status === 200 ? res.json() : null
    } catch {
      return null
    }
  }

  /** The state of the sign-in for the status block and the later parts: none | ok | relogin. */
  const authState = () => {
    const a = account.current(settings.server)
    if (!a) return 'none'
    return a.invalid ? 'relogin' : 'ok'
  }

  /** One check: may it connect, does the server answer, is the account still accepted. Writes the log only on a change.
   *  `fresh`: the settings changed - a check that is running now uses the old ones, so another one follows it. */
  const check = (fresh = false) => {
    if (running && fresh) return running.then(() => check())
    if (!running) {
      running = (async () => {
        const s = settings
        const net = await network()
        wifi = String(net?.wifi ?? '').trim()
        wifiOn = wifi !== ''
        const pre = precondition(s, net)
        if (pre !== 'check') {
          conn = pre
          reporter.report(pre, pre === 'away' ? `home network "${s.homeWifi}", WiFi now "${wifi || '-'}"` : '')
          return
        }
        const client = clientFor(s)
        let serverDate
        try {
          const status = await client.status(quick() ? QUICK_TIMEOUT_MS : undefined)
          serverDate = status.date
          version = status.version ?? ''
        } catch (error) {
          conn = error.kind === 'cert' ? 'cert' : 'unreachable'
          if (conn === 'unreachable' && !lostAt) lostAt = now()
          reporter.report(
            conn,
            error.kind === 'server' ? 'no Audiobookshelf server at this address' : (error.code ?? error.message),
          )
          return
        }
        conn = 'connected'
        lostAt = 0
        const a = account.current(s.server)
        if (a && !a.invalid && now() - whoAt > WHO_EVERY_MS) {
          try {
            const user = await account.authorized(client, (token) => client.me(token))
            const could = a.user.canDownload
            // (the right to download may change at the server: the arrows at the display follow - FA-043)
            if (account.updateUser(s.server, user) && could !== user.canDownload)
              log.info(`[audiobookshelf] the account may ${user.canDownload ? 'now' : 'no longer'} download`)
            whoAt = now()
          } catch (error) {
            if (error.kind === 'cert' || error.kind === 'unreachable') {
              conn = error.kind
              reporter.report(conn, error.code ?? error.message)
              return
            }
          }
        }
        if (authState() === 'ok' && (libStale || libs.key !== libKey(s) || now() - libs.at > LIBRARY_EVERY_MS)) {
          try {
            await loadLibraries(client, s)
          } catch (error) {
            if (error.kind === 'cert' || error.kind === 'unreachable') {
              conn = error.kind
              reporter.report(conn, error.code ?? error.message)
              return
            }
            // (a refused account is marked already; anything else: the old list stays, the next check tries again)
            const note = `failed ${error.kind ?? 'error'} ${error.status ?? ''}`.trim()
            if (error.kind !== 'auth' && note !== libNote) {
              libNote = note
              log.warn(`[audiobookshelf] the libraries could not be loaded: ${note.slice(7)}`)
            }
          }
        }
        reporter.report(authState() === 'relogin' ? 'relogin' : 'connected')
        // (progress heard while the server was not reachable: W-03)
        if (authState() === 'ok' && listening.pending) await listening.flush(serverDate).catch(() => undefined)
      })()
        .catch((error) => log.warn(`[audiobookshelf] check failed: ${error?.message ?? error}`))
        .finally(() => {
          running = null
          // (after every check, also one the settings or the app started: the next one, soon or in a minute)
          schedule()
        })
    }
    return running
  }

  const apply = (raw) => {
    const before = settings
    settings = readSettings(raw)
    whoAt = 0
    libStale = true
    // (the libraries of the server before are not shown any more; the covers go when the new one is loaded)
    // (what the check says is about the address before: until the new check is done, the page says "Wird geprüft" - FA-033)
    if (['server', 'allowSelfSigned', 'homeWifi'].some((k) => before[k] !== settings[k])) {
      conn = 'checking'
      version = ''
    }
    if (before.server !== settings.server) {
      libs = NO_LIBS
      // (what plays for the server before is not reported to another one; its downloads stop. The places kept wait for a
      // sign-in: the same account at the same server sends them, another one drops them - FA-035)
      if (before.server) {
        listening.stop()
        downloads.stopAll()
      }
    }
    return check(true)
  }

  // (the next check: soon while the server is away and the WiFi is there - for QUICK_FOR_MS after it went - else every minute)
  let timer
  let stopped = false
  const schedule = () => {
    if (stopped) return
    clearTimeout(timer)
    timer = setTimeout(
      () => void check(),
      quick() ? (deps.quickEveryMs ?? QUICK_EVERY_MS) : (deps.checkEveryMs ?? CHECK_EVERY_MS),
    )
    timer.unref?.()
  }
  schedule()
  if (typeof host.onSettings === 'function') host.onSettings(apply)
  const ready = Promise.resolve(host.settings()).then((raw) => {
    // (an update from 1.4.0: the tag of the text field is the first tag chosen - FA-041)
    if (selection.adopt(raw?.tagFilter)) log.info('[audiobookshelf] the tag filter of before is now the tag chosen')
    return apply(raw)
  })

  // ---- the answers for the app ----

  /** A failure of the server as a sentence for the app (and one line in the log, without secrets). */
  const say = (error, what) => {
    const kind = error?.kind
    if (kind === 'bad-url') return MSG.noServer
    if (kind === 'cert') return MSG.cert
    if (kind === 'unreachable') return MSG.unreachable
    if (kind === 'rate') return MSG.rate
    if (kind === 'expired') return MSG.again
    if (kind === 'server' && /not an Audiobookshelf/.test(String(error?.message))) return MSG.notAbs
    if (kind === 'auth') return what === 'apikey' ? MSG.apiKeyInvalid : MSG.loginFailed
    return MSG.serverError
  }
  const logFailure = (what, error) =>
    (log.error ?? log.warn)(
      `[audiobookshelf] sign-in (${what}) failed: ${error?.kind ?? 'error'}${error?.status ? ` ${error.status}` : ''}`,
    )

  const signedIn = async (result, method, extra = {}) => {
    const client = clientFor()
    await account.replace(
      {
        server: client.base,
        method,
        user: result.user,
        accessToken: result.accessToken ?? '',
        refreshToken: result.refreshToken ?? '',
        ...extra,
      },
      client,
    )
    log.info(`[audiobookshelf] signed in as ${result.user.username} (${method})`)
    // (FA-035: the places kept for this account at this server go to it now, those of another account or server are dropped)
    const dropped = listening.adopt(client.base, String(result.user.id ?? ''))
    if (dropped)
      log.info(`[audiobookshelf] ${dropped} progress of another account or server is dropped, nothing of it is sent`)
    whoAt = now()
    libStale = true
    void check()
    return fill(MSG.signedIn, result.user.username)
  }

  const finishOidc = async (state, code) => {
    const entry = pending.get(state)
    if (!entry) throw Object.assign(new Error('unknown or old sign-in'), { kind: 'expired' })
    if (entry.done) return entry.message
    const client = createClient({ server: entry.server, allowSelfSigned: entry.allowSelfSigned, requestFn })
    const result = await client.oidcFinish({ cookies: entry.cookies, state, code, codeVerifier: entry.codeVerifier })
    if (client.base !== settings.server)
      throw Object.assign(new Error('the server address changed meanwhile'), { kind: 'expired' })
    entry.done = true
    entry.message = await signedIn(result, 'oidc')
    return entry.message
  }

  // ---- the page in the app: the check of the address (FA-033), the sign-in (FA-032, FA-034) and its state ----

  /** The result of the check, right under the address of the server (asked every few seconds by the app). */
  host.route(
    'get',
    '/check',
    (_req, res) => {
      const rows = [
        { label: ROW.server, value: settings.server || ROW.notSet, ...(settings.server ? {} : { tone: 'warn' }) },
        { label: ROW.connection, ...CONN[conn] },
      ]
      if (conn === 'connected' && version) rows.push({ label: ROW.version, value: `${VERSION} ${version}` })
      if (settings.homeWifi) {
        rows.push({ label: ROW.home, value: settings.homeWifi })
        rows.push({ label: ROW.wifi, value: wifi || ROW.noWifi })
      }
      res.json({ rows })
    },
    { session: true },
  )

  /** The state of the sign-in and of what the box shows, under the forms of the sign-in. */
  host.route(
    'get',
    '/state',
    (_req, res) => {
      const a = account.current(settings.server)
      const auth = authState()
      const rows = []
      if (auth === 'none') rows.push({ label: ROW.signIn, value: ROW.notSignedIn, tone: 'warn' })
      else {
        const button = { label: ROW.signOut, post: `/api/ext/${ID}/logout`, confirm: ROW.signOutAsk }
        if (auth === 'relogin') rows.push({ label: ROW.signIn, value: ROW.relogin, tone: 'error', button })
        else
          rows.push({
            label: ROW.signIn,
            value: fill(MSG.signedIn, a.user.username),
            ...(conn === 'connected' ? { tone: 'ok' } : {}),
            button,
          })
        rows.push({ label: ROW.method, value: METHOD_TEXT[a.method] ?? a.method })
        // (FA-042: signed in all the same - streaming and progress work without the right; only downloads need it)
        if (auth === 'ok' && a.user.canDownload === false)
          rows.push({ label: ROW.download, value: ROW.noDownload, tone: 'warn' })
        if (auth === 'ok' && conn === 'connected') {
          if (libs.key !== libKey()) rows.push({ label: ROW.books, value: ROW.loading })
          else if (libs.list.length === 0)
            // V-09: the account sees no library with books, or the tag matches none
            rows.push({ label: ROW.books, value: `${ROW.noBooks} · ${ROW.noBooksHint}`, tone: 'warn' })
          else {
            rows.push({ label: ROW.books, value: String(libs.list.reduce((n, l) => n + l.count, 0)) })
            rows.push({ label: ROW.libraries, value: libs.list.map((l) => l.name).join(' · ') })
          }
        }
      }
      // (also while nobody is signed in: the places wait for a new sign-in of the same account - FA-035)
      if (listening.pending) rows.push({ label: ROW.pending, value: fill(ROW.pendingValue, String(listening.pending)) })
      res.json({ rows })
    },
    { session: true },
  )

  // One form per way of the sign-in; the page shows the one of the way chosen (showIf). Each is filled in when the page opens.
  // The sign-in with a user name in two steps, one field each (U-07): the name first, then the password. The name is kept
  // here for LOCAL_USER_MS only (never the password); "Anderer Benutzername" goes back to the first step.
  let localUser = { name: '', at: 0 }
  const userNow = () => (localUser.name && now() - localUser.at < LOCAL_USER_MS ? localUser.name : '')
  const forgetUser = () => {
    localUser = { name: '', at: 0 }
  }
  const nameForm = () => ({
    ok: true,
    message: FORM.localText,
    fields: [
      {
        key: 'username',
        label: FORM.username,
        type: 'text',
        value: '',
        required: true,
        maxLength: 200,
        help: FORM.usernameHelp,
      },
    ],
    submit: FORM.next,
    enter: true,
  })
  const FORMS = {
    local: () => {
      const name = userNow()
      if (!name) return nameForm()
      return {
        ok: true,
        message: fill(FORM.passwordStep, name),
        fields: [
          {
            key: 'password',
            label: FORM.password,
            type: 'text',
            value: '',
            required: true,
            maxLength: 500,
            help: FORM.passwordHelp,
          },
        ],
        links: [{ label: FORM.otherUser, get: `/api/ext/${ID}/loginname` }],
        submit: FORM.submit,
        enter: true,
      }
    },
    apikey: () => ({
      ok: true,
      message: FORM.keyText,
      fields: [
        {
          key: 'apiKey',
          label: FORM.key,
          type: 'text',
          value: '',
          required: true,
          maxLength: 4000,
          help: FORM.keyHelp,
        },
      ],
      submit: FORM.submit,
      enter: true,
    }),
  }

  // (a failed start: said again for OIDC_FAIL_MS without asking the server - the app asks a form that cannot be filled every 4 s)
  let oidcFailed = { key: '', at: 0, message: '' }
  /** OIDC: started here, so the page can give the address of the provider's login page (FA-034). */
  const oidcForm = async (req) => {
    // (another way is chosen: the server is not asked; the form is hidden and asks again until OIDC is chosen)
    if (settings.authMethod !== 'oidc') return { ok: false, message: FORM.chooseOidc }
    const origin = originOf(req)
    if (!origin) return { ok: false, message: MSG.serverError }
    const redirectUri = settings.oidcRedirect || `${origin}/api/ext/${ID}/oidc`
    const key = `${settings.server}|${redirectUri}|${settings.allowSelfSigned}`
    if (oidcFailed.key === key && now() - oidcFailed.at < OIDC_FAIL_MS)
      return { ok: false, message: oidcFailed.message }
    const { codeVerifier, codeChallenge } = pkce()
    const entry = { server: settings.server, allowSelfSigned: settings.allowSelfSigned, codeVerifier, redirectUri }
    const state = pending.add(entry)
    try {
      const started = await clientFor().oidcStart({ redirectUri, codeChallenge, state })
      Object.assign(pending.get(state), started)
    } catch (error) {
      pending.take(state)
      logFailure('oidc', error)
      const message =
        error.kind === 'redirect'
          ? fill(MSG.redirect, redirectUri)
          : error.kind === 'oidc'
            ? MSG.oidcOff
            : say(error, 'oidc')
      oidcFailed = { key, at: now(), message }
      return { ok: false, message }
    }
    oidcFailed = { key: '', at: 0, message: '' }
    // (one field per step, U-07: the address pasted - way 2 - is a step of its own; it names its sign-in itself, `state`)
    return {
      ok: true,
      message: FORM.oidcText,
      fields: [
        {
          key: 'link',
          label: FORM.link,
          type: 'text',
          value: `${origin}/api/ext/${ID}/oidcgo?s=${state}`,
          maxLength: 500,
          help: FORM.linkHelp,
        },
      ],
      links: [{ label: FORM.pasteLink, get: `/api/ext/${ID}/oidcpaste` }],
      submit: FORM.oidcSubmit,
    }
  }
  const pasteForm = () => ({
    ok: true,
    message: FORM.pasteText,
    fields: [
      { key: 'returned', label: FORM.returned, type: 'text', value: '', maxLength: 4000, help: FORM.returnedHelp },
    ],
    links: [{ label: FORM.backLink, get: `/api/ext/${ID}/loginoidc` }],
    submit: FORM.oidcSubmit,
  })
  host.route('get', '/oidcpaste', (_req, res) => res.json(pasteForm()), { session: true })
  host.route(
    'get',
    '/loginname',
    (_req, res) => {
      forgetUser()
      res.json(nameForm())
    },
    { session: true },
  )

  /** The sign-in of one way, with what its form sent. */
  const login = async (method, values) => {
    if (method === 'local') {
      const typed = String(values.username ?? '').trim()
      const password = String(values.password ?? '')
      // (the first step: the name is kept, the form asks for the password next)
      if (typed && !password) {
        localUser = { name: typed, at: now() }
        return { ok: true, message: FORM.passwordNow }
      }
      const username = typed || userNow()
      if (!password) return { ok: false, message: MSG.missing }
      if (!username) return { ok: false, message: FORM.nameFirst }
      try {
        const result = await clientFor().loginLocal(username, password)
        forgetUser()
        return { ok: true, message: await signedIn(result, 'local') }
      } catch (error) {
        logFailure('local', error)
        return { ok: false, message: say(error, 'local') }
      }
    }
    if (method === 'apikey') {
      const apiKey = String(values.apiKey ?? '').trim()
      if (!apiKey) return { ok: false, message: MSG.missing }
      try {
        const user = await clientFor().me(apiKey)
        return { ok: true, message: await signedIn({ user }, 'apikey', { apiKey }) }
      } catch (error) {
        logFailure('apikey', error)
        return { ok: false, message: say(error, 'apikey') }
      }
    }
    // OIDC: finished by the box's own route already (way 1), or by the address the parents pasted (way 2)
    const ownState = (() => {
      try {
        return new URL(String(values.link ?? '')).searchParams.get('s')
      } catch {
        return null
      }
    })()
    const back = parseReturn(values.returned)
    const state = back?.state ?? ownState
    const entry = pending.get(state)
    if (!entry) {
      log.info('[audiobookshelf] OIDC sign-in unknown or too old')
      return { ok: false, message: MSG.again }
    }
    if (entry.done) {
      pending.take(state)
      return { ok: true, message: entry.message }
    }
    if (!back) return { ok: false, message: MSG.notDone }
    try {
      const message = await finishOidc(back.state, back.code)
      pending.take(back.state)
      return { ok: true, message }
    } catch (error) {
      logFailure('oidc', error)
      if (error.kind === 'expired') pending.take(back.state)
      return { ok: false, message: say(error, 'oidc') }
    }
  }

  for (const [sub, method] of [
    ['/loginlocal', 'local'],
    ['/loginkey', 'apikey'],
    ['/loginoidc', 'oidc'],
  ]) {
    host.route(
      'get',
      sub,
      async (req, res) => {
        await ready
        if (!settings.server) return res.json({ ok: false, message: MSG.noServer })
        res.json(method === 'oidc' ? await oidcForm(req) : FORMS[method]())
      },
      { session: true },
    )
    host.route(
      'post',
      sub,
      async (req, res) => {
        await ready
        if (!settings.server) return res.json({ ok: false, message: MSG.noServer })
        res.json(await login(method, req.body?.values ?? {}))
      },
      { session: true },
    )
  }

  /**
   * "Alle Daten löschen" (NFA-008): signed out, everything the extension keeps on the box forgotten - the data folder and the
   * settings (by the player part, lib/wipe.js). The books downloaded stay: they are audiobooks of the box (FA-011).
   */
  host.route(
    'post',
    '/wipe',
    async (_req, res) => {
      await ready
      try {
        await account.clear(clientFor())
      } catch {
        // (the server not there: the sign-in on the box goes all the same)
      }
      store.clear()
      libs = NO_LIBS
      selection.clear()
      autoReset()
      forgetUser()
      libNote = ''
      downloads.forget()
      listening.forget()
      copies.clear()
      covers.clear?.()
      let reset = false
      try {
        const token = issueToken(host.dataDir)
        const answer = await requestFn(`${host.playerUrl ?? 'http://127.0.0.1:5005'}/ext/${ID}/wipe`, {
          method: 'POST',
          headers: { 'x-abs-wipe': token },
          timeoutMs: 5000,
        })
        reset = answer.status === 200
      } catch {
        // (the player not there: said in the answer)
      }
      emptyDataDir(host.dataDir)
      await apply(await host.settings())
      log.info(`[audiobookshelf] all data of the extension deleted${reset ? '' : ' - the settings could not be reset'}`)
      res.json({ ok: reset, message: reset ? MSG.wiped : MSG.wipedNotSettings })
    },
    { session: true },
  )

  host.route(
    'post',
    '/logout',
    async (_req, res) => {
      await account.clear(clientFor())
      libs = NO_LIBS
      libNote = ''
      covers.clear?.()
      listening.stop()
      // (FA-035: the places kept wait - a new sign-in of the same account sends them, another one drops them)
      if (listening.pending)
        log.info(`[audiobookshelf] ${listening.pending} progress kept until the same account signs in again`)
      downloads.stopAll()
      log.info('[audiobookshelf] signed out')
      void check()
      res.json({ ok: true, message: MSG.signedOut })
    },
    { session: true },
  )

  // ---- the display of the box (no parents' login there; with "Anmeldung verlangen" on, the core lets only the box itself and
  // the parents through, server.ts). Only what the tabs show is given out: no address, no token, no other item of the server.

  /** Loads the libraries again in the background if they are older than LIBRARY_FRESH_MS (a tab is opened: begun titles up to date). */
  const freshen = () => {
    if (conn === 'connected' && authState() === 'ok' && now() - libs.at > LIBRARY_FRESH_MS && !running) {
      libStale = true
      void check()
    }
  }

  host.route('get', '/tabs', (_req, res) => {
    // (`soon`: the server is checked often now - the display asks often too, the tabs come back quickly)
    res.json({ tabs: shown().map((l) => ({ id: l.id, name: l.name, letter: l.letter, v: l.v })), soon: quick() })
  })

  host.route('get', '/library', (req, res) => {
    const lib = shown().find((l) => l.id === String(req.query?.id ?? ''))
    if (!lib) return res.status(404).json({ error: 'not shown' })
    freshen()
    res.json({ id: lib.id, name: lib.name, v: lib.v, entries: lib.entries })
  })

  /** Is item `id` (with cover version `v`) on a tab now? Then its cover may be given out. */
  const coverShown = (id, v) =>
    shown().some((l) =>
      l.entries.some((e) =>
        e.type === 'book' ? e.id === id && e.cover === v : e.books.some((b) => b.id === id && b.cover === v),
      ),
    )

  host.route('get', '/cover', async (req, res) => {
    const id = String(req.query?.id ?? '')
    const v = String(req.query?.v ?? '')
    if (!ITEM_ID.test(id) || !ITEM_ID.test(v) || !coverShown(id, v)) return res.status(404).json({ error: 'no cover' })
    const client = clientFor()
    try {
      const bytes = await covers.get(id, v, () => account.authorized(client, (t) => client.cover(t, id)))
      if (!bytes) return res.status(404).json({ error: 'no cover' })
      // (the version is in the address: a changed cover has another one)
      res.set?.('Cache-Control', 'private, max-age=604800')
      res.type('image/jpeg').send(bytes)
    } catch (error) {
      res.status(502).json({ error: error.kind ?? 'error' })
    }
  })

  // ---- listening (lib/listen.js): the tap of the display, and the player part with mpv (the box itself only) ----

  host.route('get', '/play', async (req, res) => {
    await ready
    res.json(await listening.choose(String(req.query?.id ?? '')))
  })

  host.route('get', '/notice', (_req, res) => res.json(listening.notice()))

  const boxOnly = (handler) => (req, res) =>
    fromBox(req) ? handler(req, res) : res.status(403).json({ error: 'box only' })

  host.route(
    'get',
    '/now',
    boxOnly(async (_req, res) => {
      await ready
      res.json(await listening.start())
    }),
  )

  host.route(
    'post',
    '/sync',
    boxOnly(async (req, res) => res.json(await listening.report(req.body ?? {}))),
  )

  host.route(
    'get',
    '/broken',
    boxOnly((req, res) => res.json({ broken: listening.broke(String(req.query?.sid ?? '')) })),
  )

  // ---- downloads at the display (FA-010): the box itself only - no parents' login there ----

  /** Which books of library `lib` lie on the box, and which download now or wait: for the tiles. */
  host.route('get', '/downloads', async (req, res) => {
    const lib = shown().find((l) => l.id === String(req.query?.lib ?? ''))
    if (!lib) return res.json({ local: [], jobs: {} })
    const names = await localNow()
    const books = lib.entries.flatMap((e) => (e.type === 'series' ? e.books : [e]))
    const states = downloads.states()
    const jobs = {}
    for (const b of books) if (states[b.id]) jobs[b.id] = states[b.id]
    // (FA-043: without the right to download no arrow at the display; a download already running still shows how far it is)
    const can = account.current(settings.server)?.user?.canDownload !== false
    res.json({ local: books.filter((b) => names.has(nameKey(b.title))).map((b) => b.id), jobs, can })
  })

  host.route(
    'get',
    '/download',
    boxOnly(async (req, res) => {
      await ready
      const id = String(req.query?.id ?? '')
      const answer = await downloads.add(id, 'box')
      // (F-045: loaded by hand again - a normal book once more)
      if (answer.ok) selection.markDeleted(id, false)
      res.json(answer)
    }),
  )

  // ---- the copies on the box, as the player part sees them (player.js): their progress goes to the server ----

  host.route(
    'get',
    '/copy',
    boxOnly(async (req, res) => {
      await ready
      res.json(await listening.copyStart(String(req.query?.path ?? '')))
    }),
  )

  host.route(
    'post',
    '/copysync',
    boxOnly((req, res) => res.json(listening.copyReport(req.body ?? {}))),
  )

  // ---- downloads in the app: a search, the books of the server to tick, the ones on the box to delete ----

  let search = ''
  const dlMessage = (kind) => DL[kind] ?? DL.server

  /** The status block of the card "Herunterladen": the free room, what loads, what waits, how the last one ended. */
  host.route(
    'get',
    '/dlstate',
    (_req, res) => {
      const rows = []
      try {
        const st = fs.statfsSync(host.paths?.media)
        rows.push({ label: DLROW.free, value: sizeText(Number(st.bavail) * Number(st.bsize)) })
      } catch {
        // (not known)
      }
      const job = downloads.job
      if (job) {
        const percent = job.total ? Math.min(99, Math.floor((job.done / job.total) * 100)) : 0
        rows.push({
          label: DLROW.loading,
          value: `${job.title} · ${percent} % · ${sizeText(job.done)} / ${sizeText(job.total)}`,
          button: { label: DLROW.cancel, post: `/api/ext/${ID}/dlcancel`, confirm: DLROW.cancelAsk },
        })
      } else rows.push({ label: DLROW.loading, value: DLROW.idle })
      const waiting = downloads.queue
      if (waiting.length)
        rows.push({
          label: DLROW.waiting,
          value: waiting.map((e) => e.title).join(' · '),
          button: { label: DLROW.cancelAll, post: `/api/ext/${ID}/dlcancelall`, confirm: DLROW.cancelAllAsk },
        })
      const last = downloads.last
      if (last) {
        const parts = [last.title, dlMessage(last.kind)]
        if (last.kind === 'forbidden') parts.push(HINT.forbidden)
        if (last.kind === 'space' && last.need) {
          parts.push(fill(HINT.need, sizeText(last.need)))
          parts.push(fill(HINT.free, sizeText(last.free ?? 0)))
        }
        const tone =
          last.kind === 'done' ? 'ok' : last.kind === 'cancelled' || last.kind === 'interrupted' ? 'warn' : 'error'
        rows.push({ label: DLROW.last, value: parts.join(' · '), tone })
      }
      res.json({ rows })
    },
    { session: true },
  )

  host.route(
    'post',
    '/dlcancel',
    (_req, res) => {
      const job = downloads.job
      if (!job) return res.json({ ok: false, message: DLROW.nothing })
      downloads.cancel(job.id)
      res.json({ ok: true, message: DLROW.cancelled })
    },
    { session: true },
  )

  host.route(
    'post',
    '/dlcancelall',
    (_req, res) => {
      for (const e of downloads.queue) downloads.cancel(e.id)
      res.json({ ok: true, message: DLROW.cancelled })
    },
    { session: true },
  )

  /** The search above the list (a dialog in the card). */
  host.route(
    'get',
    '/dlsearchform',
    (_req, res) =>
      res.json({
        ok: true,
        title: DLROW.searchTitle,
        message: DLROW.searchText,
        fields: [{ key: 'q', label: DLROW.searchField, type: 'text', value: search, maxLength: 100 }],
        submit: DLROW.searchSubmit,
        enter: true,
      }),
    { session: true },
  )

  const matching = () => {
    const q = search.trim().toLocaleLowerCase('de')
    return allBooks()
      .filter((b) => !q || `${b.title} ${b.author}`.toLocaleLowerCase('de').includes(q))
      .sort((a, b) => a.title.localeCompare(b.title, 'de', { numeric: true, sensitivity: 'base' }))
  }

  host.route(
    'post',
    '/dlsearch',
    (req, res) => {
      search = String(req.body?.values?.q ?? '').slice(0, 100)
      res.json({ ok: true, message: fill(DLROW.found, String(matching().length)) })
    },
    { session: true },
  )

  // ---- the tags chosen (FA-041): a list to tick, made of the tags of the books the account sees ----

  /**
   * The lines of a list of tags (kind 'filter' or 'auto'): every tag of the books the account sees (RB-037), also those the
   * tags chosen hide, and a tag chosen the server no longer has (it can be taken off). The ones chosen always fit in the list.
   */
  const tagRows = (kind) => {
    const known = libs.raw && libs.key === libKey() ? library.tagsOf(libs.raw) : []
    const chosen = selection.tags(kind)
    const chosenKeys = new Set(chosen.map(library.normalizeTag))
    const rows = known.map((t) => ({ id: t.key, label: t.name, checked: chosenKeys.has(t.key) }))
    const knownKeys = new Set(known.map((t) => t.key))
    for (const tag of chosen) {
      const key = library.normalizeTag(tag)
      if (!knownKeys.has(key)) rows.push({ id: key, label: tag, sub: TAGROW.gone, checked: true })
    }
    rows.sort((a, b) => a.label.localeCompare(b.label, 'de', { numeric: true, sensitivity: 'base' }))
    if (rows.length <= MAX_TAGS) return { rows }
    // (more than the app shows: the ones chosen first, then the others in their order)
    const kept = [...rows.filter((r) => r.checked), ...rows.filter((r) => !r.checked)].slice(0, MAX_TAGS)
    const keep = new Set(kept.map((r) => r.id))
    return { title: `${MAX_TAGS} / ${rows.length}`, rows: rows.filter((r) => keep.has(r.id)) }
  }
  /** A tick or an untick: the tag as the line shows it (ids are the tag in lower case). */
  const tagPick = (kind, body) => {
    const id = String(body?.id ?? '')
    const line = tagRows(kind).rows.find((r) => r.id === id)
    if (!line) return { changed: false, ok: false }
    return { changed: selection.set(kind, line.label, body?.checked === true), ok: true }
  }

  host.route('get', '/filtertags', (_req, res) => res.json(tagRows('filter')), { session: true })

  host.route(
    'post',
    '/filterpick',
    async (req, res) => {
      await ready
      const { changed, ok } = tagPick('filter', req.body)
      if (changed) {
        log.info(`[audiobookshelf] tags chosen: ${selection.tags('filter').length}`)
        reshape()
      }
      res.json({ ok })
    },
    { session: true },
  )

  host.route('get', '/autotags', (_req, res) => res.json(tagRows('auto')), { session: true })

  host.route(
    'post',
    '/autopick',
    async (req, res) => {
      await ready
      const { changed, ok } = tagPick('auto', req.body)
      if (changed) {
        const n = selection.tags('auto').length
        log.info(`[audiobookshelf] auto-download: ${n ? `${n} tags chosen` : 'off'}`)
        // (another choice: what failed before may be tried again, once)
        autoReset()
        if (n === 0) downloads.dropAuto?.()
        void autoRun()
      }
      res.json({ ok })
    },
    { session: true },
  )

  /** The books of the server, ticked when they are on the box or load (a tick downloads; the sub line has no words: the app does not translate it). */
  host.route(
    'get',
    '/dlchoices',
    async (_req, res) => {
      if (!(conn === 'connected' && authState() === 'ok')) return res.json({ rows: [] })
      const names = await localNow()
      const states = downloads.states()
      const all = matching()
      const rows = all.slice(0, MAX_ROWS).map((b) => {
        const st = states[b.id]
        const sub = [b.author, b.size ? sizeText(b.size) : '']
        if (st?.state === 'loading') sub.push(`${st.percent} %`)
        if (st?.state === 'queued') sub.push('…')
        return {
          id: b.id,
          label: b.title,
          sub: sub.filter(Boolean).join(' · '),
          checked: !!st || names.has(nameKey(b.title)),
        }
      })
      res.json({ ...(all.length > MAX_ROWS ? { title: `${MAX_ROWS} / ${all.length}` } : {}), rows })
    },
    { session: true },
  )

  host.route(
    'post',
    '/dlpick',
    async (req, res) => {
      await ready
      const id = String(req.body?.id ?? '')
      // (taking the tick off deletes nothing: that is a step of its own, with a question)
      if (req.body?.checked !== true) return res.json({ ok: false, message: DLROW.keep })
      const answer = await downloads.add(id, 'app')
      if (answer.ok) selection.markDeleted(id, false)
      res.json({ ok: answer.ok, message: dlMessage(answer.kind) })
    },
    { session: true },
  )

  /** A downloaded copy, by its folder: the entry and its place on the card (checked: below the audiobooks, no link). */
  const downloadedAt = (rel) => {
    const entry = copies.get(rel)
    const root = host.paths?.media
    if (!entry?.downloaded || !root || !rel.startsWith(`${CATEGORY}/`)) return null
    if (rel.split('/').some((p) => !p || p === '.' || p === '..')) return null
    const dir = path.join(root, rel)
    try {
      const real = fs.realpathSync(dir)
      const top = fs.realpathSync(path.join(root, CATEGORY))
      if (!real.startsWith(`${top}${path.sep}`) || fs.lstatSync(dir).isSymbolicLink()) return null
    } catch {
      return { entry, dir: null }
    }
    return { entry, dir }
  }

  /** The books downloaded to the box (FA-012: deleted here only, never at the server). */
  host.route(
    'get',
    '/dllist',
    (_req, res) => {
      const items = copies
        .list()
        .filter((c) => c.downloaded)
        .sort((a, b) => String(a.title).localeCompare(String(b.title), 'de', { numeric: true, sensitivity: 'base' }))
        .map((c) => {
          const at = downloadedAt(c.rel)
          return {
            id: c.rel,
            title: c.title,
            text: [c.author, sizeText(c.size), at?.dir ? DLROW.downloaded : DLROW.notThere].filter(Boolean),
            image:
              at?.dir && fs.existsSync(path.join(at.dir, 'cover.jpg'))
                ? `/api/ext/${ID}/dlcover?rel=${encodeURIComponent(c.rel)}`
                : '',
            actions: [
              { label: DLROW.remove, post: `/api/ext/${ID}/dldelete`, confirm: DLROW.removeAsk, icon: 'trash' },
            ],
          }
        })
      res.json({ items })
    },
    { session: true },
  )

  host.route(
    'get',
    '/dlcover',
    (req, res) => {
      const at = downloadedAt(String(req.query?.rel ?? ''))
      if (!at?.dir) return res.status(404).json({ error: 'no cover' })
      try {
        const bytes = fs.readFileSync(path.join(at.dir, 'cover.jpg'))
        res.set?.('Cache-Control', 'private, max-age=3600')
        res.type('image/jpeg').send(bytes)
      } catch {
        res.status(404).json({ error: 'no cover' })
      }
    },
    { session: true },
  )

  host.route(
    'post',
    '/dldelete',
    (req, res) => {
      const rel = String(req.body?.id ?? '')
      const at = downloadedAt(rel)
      if (!at) return res.json({ ok: false, message: DLROW.removeFailed })
      if (at.dir) {
        try {
          fs.rmSync(at.dir, { recursive: true, force: true })
          // (the folder of the author goes with its last book)
          const parent = path.dirname(at.dir)
          if (path.basename(path.dirname(parent)) === CATEGORY && fs.readdirSync(parent).length === 0)
            fs.rmdirSync(parent)
        } catch (error) {
          log.warn(`[audiobookshelf] the copy "${rel}" could not be deleted: ${error.code ?? error.message}`)
          return res.json({ ok: false, message: DLROW.removeFailed })
        }
      }
      // (F-045: the auto-download does not load it again; a download by hand does)
      const itemId = copies.get(rel)?.itemId
      if (itemId) selection.markDeleted(itemId, true)
      copies.remove(rel)
      log.info(`[audiobookshelf] the copy "${rel}" was deleted on the box (the book stays on the server)`)
      localChanged()
      res.json({ ok: true, message: DLROW.removed })
    },
    { session: true },
  )

  // ---- OIDC in the parents' browser (no login of the box here: the unguessable state is the key, and it is good for 10 minutes) ----

  host.route('get', '/oidcgo', (req, res) => {
    const entry = pending.get(String(req.query?.s ?? ''))
    if (!entry?.authUrl)
      return res
        .status(410)
        .type('html')
        .send(page(false, 'Bitte erneut anmelden', 'Please sign in again.'))
    res.redirect(302, entry.authUrl)
  })

  host.route('get', '/oidc', async (req, res) => {
    const state = String(req.query?.state ?? '')
    const code = String(req.query?.code ?? '')
    const entry = pending.get(state)
    if (!entry || !code || code === 'undefined' || req.query?.error) {
      log.info('[audiobookshelf] OIDC sign-in cancelled or too old')
      if (entry && !entry.done) pending.take(state)
      return res
        .status(400)
        .type('html')
        .send(page(false, 'Bitte erneut anmelden', 'The sign-in was cancelled or took too long. Please sign in again.'))
    }
    try {
      const message = await finishOidc(state, code)
      res.type('html').send(page(true, message, 'Signed in to Audiobookshelf.'))
    } catch (error) {
      logFailure('oidc', error)
      if (error.kind === 'expired') pending.take(state)
      res
        .status(400)
        .type('html')
        .send(page(false, say(error, 'oidc'), 'The sign-in did not work. Please sign in again in the app.'))
    }
  })

  return {
    ready,
    check,
    apply,
    stop: () => {
      stopped = true
      clearTimeout(timer)
      listening.close()
      downloads.stopAll()
      awake.stop()
    },
    /** For the parts of the next milestones: the state, the client and requests with the account's token. */
    state: () => ({ conn, auth: authState() }),
    client: () => clientFor(),
    authorized: (fn) => account.authorized(clientFor(), fn),
    listening,
    downloads,
    copies,
    _pending: pending,
    _account: account,
  }
}

/** Every text the API part sends to the app (for the test that each has a translation). */
const TEXTS = [
  ...Object.values(MSG),
  ...Object.values(CONN).map((c) => c.value),
  ...Object.values(ROW),
  ...Object.values(FORM),
  ...Object.values(METHOD_TEXT),
  ...Object.values(DLROW),
  ...Object.values(DL),
  ...Object.values(HINT),
]

exports._forTests = { readSettings, originOf, TEXTS }
