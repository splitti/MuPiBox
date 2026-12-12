import { exec, execFile, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import dns from 'node:dns'
import fs from 'node:fs'
import https from 'node:https'
import { mkdir, readdir, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
import cors from 'cors'
import express from 'express'
import type {
  NextFunction as ExpressNextFunction,
  Request as ExpressRequest,
  Response as ExpressResponse,
} from 'express'
import jsonfile from 'jsonfile'
import ky from 'ky'
import xmlparser from 'xml-js'
import { LogRequest, LogResponse } from './models/log.model'
import type { MupiboxConfig, NasBoxCategory, NasConfig, NasProfile } from './models/mupibox-config.model'
import type { PlaytimeStatus } from './models/playtime.model'
import { ServerConfig } from './models/server.model'
import type { SpotifyValidationRequest, SpotifyValidationResponse } from './models/spotify-api.model'
import { CoverCacheService } from './services/cover-cache.service'
import { SpotifyApiService } from './services/spotify-api.service'
import { SpotifyMediaInfo } from './services/spotify-media-info.service'
import { fetchFullPlaylistTracks } from './services/spotify-playlist-full'
import { getValidAccessToken } from './spotify-sync/auth'
import { SpotifyApiException } from './spotify-sync/playlists'
import { loadSpotifyTokenStore } from './spotify-sync/config-loader'
import { createSpotifySyncRouter } from './spotify-sync/routes'
import { isSyncRunning, startScheduler } from './spotify-sync/scheduler'
import { acquireSyncLock, releaseSyncLock } from './spotify-sync/sync-lock'
import type { RunSyncDeps } from './spotify-sync/state-machine'
import { appTimeDisplayExtensions, mountExtensions, notifyUserChanged, noteExtensionCrash, reloadDisplay, setExtensionUsers, takenForUsers } from './app-api/extensions'
import { AppTimeBudget, parseAppTimeAction } from './app-time'
import { ClassicHAMedia } from './ha/ha-media'
import { AppTimeActivity, appTimePolicy, defaultAppTimeSettings, parseActivityRequest, parseAppTimeSettings } from './app-time-activity'
import { setUserButtonPins } from './app-api/extension-resources'
import { createUserButtons } from './user-buttons'
import { buildElternLandingHandler, createElternApiRouter, registerDisplayNetworkRoutes, runSettingUpdate, setOnSpotifyCacheCleared } from './app-api/routes'
import { isRestoreRunning } from './app-api/admin'
import { updateRunning } from './app-api/updates'
import { registerUserRoutes } from './app-api/users-routes'
import { CUSTOM_THEME_CSS, customThemeCss, customThemeOf } from './app-api/custom-theme'
import { UserFiles, userLibraryLock, Users } from './users'
import { startSpotifyLoginWatch } from './app-api/spotify-auth-age'
import { startTlsWatch } from './app-api/tls'
import { startWeeklySummary } from './app-api/weekly-summary'
import { startInstallationStatistics } from './app-api/telemetry'
import { registerPhotoDisplayRoutes } from './app-api/photos/albums'
import type { PhotoNasAccess } from './app-api/photos/nas'
import { NasAccess, type NasConnectResult } from './nas/access'
import { NasApiError, type NasFileEntry, type NasProvider, NasSessionExpiredError } from './nas/provider'
import { parseSmbAddress, smbConnect, smbDisconnect, smbDisplayAddress, smbErrorText, smbSystem, smbWaiting } from './nas/smb'
import { nasResolveBase, webdavLogin } from './nas/webdav'
import { applyPhotoTimeAction } from './app-api/photos/settings'
import { applyTileTimeAction } from './app-api/tile-limits'
import { startNightDim } from './app-api/night-dim'
import { bootConfigPath } from './app-api/boot-paths'
import { startSpeech } from './speech'
import { startBucketCleanup, parseCookie, requireCsrf, requireSession } from './app-api/middleware'
import { registerHaAppRoutes, registerHaDisplayRoute, startHaApi } from './ha/ha-api'
import { isLoginRequired, SESSION_COOKIE, validateSession } from './app-api/auth'
import http, { type IncomingMessage, request as httpRequest } from 'node:http'
import type { Duplex } from 'node:stream'
import { SUDO_BACKUP_SNIPPET, backupBeforeWrite } from './file-backup'
import { readEmbeddedPicture } from './embedded-cover'
import { acquireLock, DATA_LOCK, RESUME_LOCK, releaseLock, staleReason } from './file-lock'
import { sweepTempFiles, writeFileWhole } from './json-file'
import { type AlbumFillDeps, fillSpotifyAlbums, isBareAlbum, startSpotifyAlbumFill } from './spotify-album-fill'
import { coverHidden, forgetHiddenCovers, hiddenCoversWritten } from './hidden-covers'
import { OnlineCovers } from './online-covers'
import { ardFeed, isArdFeed } from './ard-sounds'
import { isEpisodePick } from './episode-pick'
import { feedHostKey, feedHostsOf, isPrivateHost, neverFetched } from './lan-feeds'
import { decodeWpaSsid, parseWpaCliScanResults, type WifiScanEntry, wifiBandOf, wifiConfigPrivate, wifiSetPassword, wifiSyncOthers } from './wpa-ssid'
import { registerAudioOutputRoutes, startAudioWatch } from './audio-output'
import { episodeKey, MAX_KEEP, type OfflineEpisode, PodcastOffline } from './podcast-offline'
import { setFeedHeadReader } from './podcast-search'
import { EpisodeState, episodeStateSettings } from './episode-state'
import { FeedPoller } from './feed-poll'
import { checkFeedsAtStart, feedCheck } from './feed-start-check'
import { HEARD_KEY, HeardStore, heardSettings } from './heard'
import { feedItems, listOf, locateIn, neighbourOf, type Located, type PodcastEntry } from './episode-neighbour'
import { tileKeyOfRow } from './app-api/tile-key'
import { uiScale } from './ui-scale'
import { confirmDisplayTest, displayTestState } from './app-api/display-profile'
import { browserGuard, corsOptionsFor, isAllowedHost, isLoopback, localOnly, localOrElternSession, logValue, PROXY_PORT, setConfiguredHosts, viaProxy } from './request-guard'
import { CACHE_DIR, COVERS_DIR, DATA_DIR, LIBRARY_DIR, LOGS_DIR, SERVER_CONFIG_DIR, WWW_DIR } from './paths'
import { jellyfinSession } from './app-api/jellyfin'
import { registerJellyfinMedia } from './jellyfin/media'
import { jellyfinSettings, signedIn } from './jellyfin/settings'
import { registerAudibleMedia } from './audible/media'
import { audibleSession, audibleSettings } from './audible/settings'

// Force IPv4 for DNS lookups to avoid EAI_AGAIN errors on Raspberry Pi
// This fixes issues where IPv6 is misconfigured or not supported
dns.setDefaultResultOrder('ipv4first')

const execFileAsync = promisify(execFile)

const testServe = process.env.NODE_ENV === 'test'
const devServe = process.env.NODE_ENV === 'development'
const productionServe = !(testServe || devServe)

// Configuration files: what the box writes for the server (config.json, monitor.json, network.json, wlan.json) in
// server/config, the library and what belongs to it in data/library (paths.ts; in development both config/ below the
// package.json path as pwd)
const configBasePath = SERVER_CONFIG_DIR

// "Clear cache" in the app: the lookups' memory too
setOnSpotifyCacheCleared(() => spotifyApiService?.clearMemory())

// Another Spotify app entered in the app (setting_update.sh writes config.json): the display's Spotify lookups use it
// at once - they went on with the old one (still blocked) until a restart of the server
function watchSpotifyCredentials(): void {
  fs.watchFile(`${configBasePath}/config.json`, { interval: 10_000 }, () => {
    readJsonFile(`${configBasePath}/config.json`)
      .then((fresh: ServerConfig) => {
        const before = config?.spotify
        const now = fresh?.spotify
        if (!now || (now.clientId === before?.clientId && now.clientSecret === before?.clientSecret)) return
        config = fresh
        spotifyApiService = new SpotifyApiService(fresh)
        console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Spotify app changed - the lookups use the new one`)
      })
      .catch(() => undefined)
  }).unref?.()
}

async function readJsonFile(path: string) {
  const file = await readFile(path, 'utf8')
  return JSON.parse(file)
}

let config: ServerConfig | undefined
readJsonFile(`${configBasePath}/config.json`).then((configFile) => {
  config = configFile
  watchSpotifyCredentials()

  // Initialize Spotify API service once config is loaded
  if (config?.spotify) {
    try {
      spotifyApiService = new SpotifyApiService(config)
      console.info('Spotify API service initialized')
    } catch (error) {
      console.error('Failed to initialize Spotify API service:', error)
    }
  } else {
    console.warn('No Spotify configuration found, Spotify API service will not be available')
  }
}).catch((error) => {
  // a missing or broken config.json was an unhandled rejection
  console.error(`${new Date().toLocaleString()}: [mupibox-backend-api] could not read ${configBasePath}/config.json: ${error}`)
})
// Phase-X: SD-backed LRU cache for Spotify cover images. Frontend rewrites
// i.scdn.co URLs to /api/spotify/cover/:imageId so the box serves covers
// from its own SD+RAM after the first miss -- caps Chromium's parallel
// connection limit to one host and saves repeat CDN round-trips.
const coverCacheService = new CoverCacheService(CACHE_DIR)
// Covers from iTunes/Deezer for NAS and local albums without a picture (see online-covers.ts). Off unless
// mupibox.onlineCovers is switched on in the admin interface (Cover page).
const onlineCovers = new OnlineCovers(
  path.join(CACHE_DIR, 'online-covers'),
  () => (getMupiboxConfigSync()?.mupibox as { onlineCovers?: boolean } | undefined)?.onlineCovers === true,
  (key) => saveOnlineCoverToFolder(key),
)
// mupibox.onlineCoversSave: a found cover is also stored as cover.jpg in the album folder (NAS: needs write permission)
const onlineCoversSaveEnabled = () =>
  (getMupiboxConfigSync()?.mupibox as { onlineCoversSave?: boolean } | undefined)?.onlineCoversSave === true
const ONLINE_COVER_FILE_NAME = 'cover.jpg'
const ONLINE_COVER_NEXT_TO_SCAN = 'cover-online.jpg'

// Stores a found online cover as cover.jpg in its album folder - only when the folder has no picture of its own, never
// over an existing file (NAS: overwrite off, local "wx"). Then the album has its cover on the NAS / on disk for
// every player, not just in this box's cache. A NAS account without write permission is noted ('denied').
async function saveOnlineCoverToFolder(key: string, evenIfDenied = false): Promise<void> {
  if (!onlineCoversSaveEnabled()) return
  const entry = onlineCovers.get(key)
  if (entry?.status !== 'found' || !entry.file) return
  if (entry.savedTo === 'nas' || entry.savedTo === 'local' || (entry.savedTo === 'denied' && !evenIfDenied)) return
  const source = onlineCovers.filePath(entry.file)
  if (!source) return
  const data = await readFile(source)
  const type = key.slice(0, key.indexOf(':'))
  const folder = key.slice(key.indexOf(':') + 1)
  // next to a picture of the folder's own that is not square: as cover-online.jpg (the scan stays)
  const name = entry.reason === 'notSquare' ? ONLINE_COVER_NEXT_TO_SCAN : ONLINE_COVER_FILE_NAME
  const mayWrite = (files: NasFileEntry[]) =>
    entry.reason === 'notSquare' ? !files.some((f) => f.name.toLowerCase() === name) : !pickCoverImage(files)

  if (type === 'nas') {
    if (!(await nasPathSelected(folder))) return
    const session = await nasAccess.active()
    if (!session) return
    const files = await nasAccess.withSession((s) => s.list(folder))
    if (!files || !mayWrite(files)) return // not readable now, or it has a picture meanwhile
    const written = await session.write(`${normalizeNasPath(folder)}/${name}`, data, { contentType: 'image/jpeg', overwrite: false })
    if (written === 'ok') {
      onlineCovers.update(key, { savedTo: 'nas', savedName: name })
      nasListCache.delete(normalizeNasPath(folder))
      console.log(`${new Date().toLocaleString()}: [OnlineCovers] saved ${folder}/${name} on the NAS`)
    } else if (written === 'denied') {
      onlineCovers.update(key, { savedTo: 'denied' })
      console.log(`${new Date().toLocaleString()}: [OnlineCovers] no write permission on the NAS for ${folder}`)
    } else {
      console.warn(`${new Date().toLocaleString()}: [OnlineCovers] saving ${folder}/${ONLINE_COVER_FILE_NAME} failed: ${written}`)
    }
    return
  }

  if (type === 'local') {
    const rel = libraryRel(folder)
    if (!rel || !mayWrite(await libraryListFiles(rel))) return
    try {
      await writeFile(path.join(libraryRoot, rel, name), data, { flag: 'wx' })
      onlineCovers.update(key, { savedTo: 'local', savedName: name })
      console.log(`${new Date().toLocaleString()}: [OnlineCovers] saved ${rel}/${name}`)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EACCES') onlineCovers.update(key, { savedTo: 'denied' })
      else console.warn(`${new Date().toLocaleString()}: [OnlineCovers] saving ${rel}/${ONLINE_COVER_FILE_NAME} failed: ${error}`)
    }
  }
}

// Discarding a cover that was stored in its album folder removes that file again - only our own: same size as the
// cover we stored (a picture put there by hand meanwhile stays).
async function removeSavedOnlineCover(key: string): Promise<void> {
  const entry = onlineCovers.get(key)
  if (!entry?.file || (entry.savedTo !== 'nas' && entry.savedTo !== 'local')) return
  const source = onlineCovers.filePath(entry.file)
  const size = source ? (await stat(source).catch(() => undefined))?.size : undefined
  if (size === undefined) return
  const folder = key.slice(key.indexOf(':') + 1)
  if (entry.savedTo === 'nas') {
    const session = await nasAccess.active()
    if (!session) return
    const files = await nasAccess.withSession((s) => s.list(folder))
    const ours = files?.find((f) => f.name === (entry.savedName ?? ONLINE_COVER_FILE_NAME) && f.additional?.size === size)
    if (!ours) return
    await session.remove(ours.path, AbortSignal.timeout(15000))
    nasListCache.delete(normalizeNasPath(folder))
    return
  }
  const rel = libraryRel(folder)
  if (!rel) return
  const localFile = path.join(libraryRoot, rel, entry.savedName ?? ONLINE_COVER_FILE_NAME)
  if ((await stat(localFile).catch(() => undefined))?.size === size) await rm(localFile, { force: true })
}

// In development (and the tests) the box config lies next to the other config files (configBasePath, a copy of
// config/templates/mupiboxconfig.json): /etc/mupibox exists on a box only, and without the config the display does
// not know its theme (no km layout: the player's icons shrank, the scroll bar sat on the name cards) and most pages
// of the app answer 503.
const mupiboxConfigPath = productionServe ? '/etc/mupibox/mupiboxconfig.json' : path.resolve(configBasePath, 'mupiboxconfig.json')
const mupiboxConfigDir = path.dirname(mupiboxConfigPath)
const mupiboxConfigFile = path.basename(mupiboxConfigPath)
const dataFile = `${LIBRARY_DIR}/data.json`
const resumeFile = `${LIBRARY_DIR}/resume.json`
const activedataFile = `${LIBRARY_DIR}/active_data.json`
const activeresumeFile = `${LIBRARY_DIR}/active_resume.json`
// The display reads the library and the resume list through the active files, links a box's network check
// (check_network.sh) points at the online or the offline lists. In development no such check runs: the links to the
// online lists are made here once, when they are missing - else a library put into config/ (README, Contributing)
// stayed empty on the display. A list not there yet is written empty first (never over one that is): the link then
// stands from the start, and a library copied in later or a resume point saved later shows at once. Only in
// development; on the box nothing changes.
if (devServe) {
  for (const [active, target] of [
    [activedataFile, dataFile],
    [activeresumeFile, resumeFile],
  ]) {
    try {
      if (!fs.existsSync(target)) fs.writeFileSync(target, '[]', { flag: 'wx' })
      if (!fs.existsSync(active)) fs.symlinkSync(path.basename(target), active)
    } catch (err) {
      console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] ${path.basename(active)} could not be linked to ${path.basename(target)}: ${(err as Error).message}`)
    }
  }
}
// The users of the box (5.1, users.ts): their things exchanged in place at a switch. One cut off (a power cut) is
// finished here, before anything reads the library - the configuration's part when the server runs (see listen).
const userFiles = new UserFiles({ usersDir: path.join(DATA_DIR, 'users'), libraryDir: LIBRARY_DIR, dataDir: DATA_DIR, logsDir: LOGS_DIR })
// (the trash's 30 days: counted only with the clock set by the time server - not known (no timesyncd): taken as right)
userFiles.clockSure = () => clockSynced() !== false
let userSwitchCutOff: { from: string; to: string } | null = null
// (a restore cut off and put back at the start: the settings of the user in place in the config again, see listen)
let userRestoreUndone = false
let userSwitchRunning = false
try {
  // (a restore of a backup cut off: the users of before back first - admin.ts, users.ts prepareRestore)
  if (userFiles.recoverRestore()) {
    userRestoreUndone = true
    console.warn(`${new Date().toLocaleString()}: [users] a restore was cut off - the users of before are back`)
  }
  userSwitchCutOff = userFiles.recover()
  if (userSwitchCutOff) {
    console.warn(`${new Date().toLocaleString()}: [users] a switch from ${userSwitchCutOff.from} to ${userSwitchCutOff.to} was cut off - finished`)
  }
} catch (err) {
  console.error(`${new Date().toLocaleString()}: [users] a switch cut off could not be finished: ${(err as Error).message}`)
}
const networkFile = `${configBasePath}/network.json`
const wlanFile = `${configBasePath}/wlan.json`
const monitorFile = `${configBasePath}/monitor.json`
const albumstopFile = `${LIBRARY_DIR}/albumstop.json`
const mupihat = '/tmp/mupihat.json'
const playtimeFile = '/tmp/playtime.json'
const dataLock = DATA_LOCK
const resumeLock = RESUME_LOCK

// RSS feed cache: persisted on disk (not /tmp) so cached podcast covers and feed
// data survive a reboot - in cache/, which an update leaves alone (a missing picture is fetched again, see
// rssCoverFileMissing)
const rssCacheDataDir = path.join(CACHE_DIR, 'rss-cache')
const podcastOfflineDir = '/home/dietpi/MuPiBox/podcasts'
// The folder of this file: __dirname in the bundle (esbuild, CommonJS); run directly as an ES module (the tests, via
// tsx) there is no __dirname, and the tests failed before the first one ran.
const serverDir = typeof __dirname !== 'undefined' ? __dirname : path.dirname(fileURLToPath(import.meta.url))
const rssCoverDir = path.join(CACHE_DIR, 'rss-covers')
const rssCoverPublicBase = '/rss-covers'

// AR5-6: proactively clear any lock file left behind by a previous pm2 crash.
// Without this, a mid-write crash leaves /tmp/.data.lock or /tmp/.resume.lock
// on disk forever, and every subsequent /api/add|edit|delete|addresume|
// deleteresume hits the `locked` branch until the box reboots. The
// acquireLock helper below also handles stale locks at acquisition time, but
// this start-up pass keeps the file system tidy and surfaces the cleanup in
// the boot logs.
;[dataLock, resumeLock].forEach((lockPath) => {
  const reason = staleReason(lockPath)
  if (!reason || reason === 'gone') return
  try {
    fs.unlinkSync(lockPath)
    console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] startup: removed stale lock ${lockPath} (${reason})`)
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] startup: error removing ${lockPath}:`, err)
    }
  }
})

// Phase 14a — Smart-Sync data-layer migration.
// Pre-14 library entries have no `source` field. Smart-Sync needs to
// distinguish manual entries (untouchable) from sync-managed ones, so a
// missing field is ambiguous. One-shot migration on startup: read
// data.json, add `source: 'manual'` to every entry that doesn't carry it
// yet, then atomically write back. Idempotent: subsequent boots no-op
// when every entry already has the field. Safe to run pre-14 (before
// any sync runs) because the only possible legacy value IS 'manual'.
;(() => {
  try {
    if (!fs.existsSync(dataFile)) return
    const raw = fs.readFileSync(dataFile, 'utf8')
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      console.warn(
        `${new Date().toLocaleString()}: [MuPiBox-Server] startup: data.json parse failed, skipping source-field migration`,
      )
      return
    }
    if (!Array.isArray(parsed)) return
    let migrated = 0
    for (const item of parsed as Array<Record<string, unknown>>) {
      if (item && typeof item === 'object' && item.source === undefined) {
        item.source = 'manual'
        migrated++
      }
    }
    if (migrated === 0) return
    // Atomic write — same tmp+rename pattern as acquireLock/save flows.
    const tmpPath = `${dataFile}.tmp.${process.pid}`
    fs.writeFileSync(tmpPath, `${JSON.stringify(parsed, null, 2)}\n`, 'utf8')
    fs.renameSync(tmpPath, dataFile)
    console.log(
      `${new Date().toLocaleString()}: [MuPiBox-Server] startup: source-field migration touched ${migrated} entries in data.json`,
    )
  } catch (err) {
    console.error(
      `${new Date().toLocaleString()}: [MuPiBox-Server] startup: source-field migration failed (non-fatal, will retry next boot):`,
      err,
    )
  }
})()

let mupiboxConfigCache: MupiboxConfig | undefined
let mupiboxConfigLoadPromise: Promise<MupiboxConfig | undefined> | null = null

const setupMupiboxConfigWatch = () => {
  try {
    // Watch the directory so atomic replace (write+rename) still triggers.
    fs.watch(mupiboxConfigDir, { persistent: false }, (_event, filename) => {
      if (!filename || filename.toString() === mupiboxConfigFile) {
        mupiboxConfigCache = undefined
      }
    })
  } catch (error) {
    console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to watch mupibox config for changes:`, error)
  }
}

setupMupiboxConfigWatch()

// Initialize Spotify services
const spotifyMediaInfo = new SpotifyMediaInfo()
// The embed page a playlist is read from lists 100 tracks at most: the rest comes from the Web API with the Spotify login
spotifyMediaInfo.fullPlaylistTracks = async (playlistId, kept) => {
  const store = loadSpotifyTokenStore(await getMupiboxConfig())
  if (!store) return undefined
  const token = await getValidAccessToken(store, updateMupiboxConfig)
  if (!token.ok) {
    // (a login Spotify refused counts as none; a block or the network as a failure that may pass - asked again in an
    // hour, the refresh itself waits for Spotify's Retry-After, see getValidAccessToken)
    const f = token.failure
    if (f.kind === 'auth') return undefined
    throw new SpotifyApiException(
      f.kind === 'rate-limit'
        ? { kind: 'rate-limit', reason: `token refresh: ${f.reason}`, retryAfterSeconds: f.retryAfterSeconds ?? 60 }
        : { kind: f.kind, reason: `token refresh: ${f.reason}` },
    )
  }
  return fetchFullPlaylistTracks(playlistId, token.token, kept)
}
let spotifyApiService: SpotifyApiService | undefined

// We export the app so we can use it in testing.
export const app = express()
// req.ip from X-Forwarded-For only when the request came from the box itself: the web server of port 80 passing the
// app on (see PROXY_PORT). From anywhere else the header is ignored, a client on the network cannot forge its address.
app.set('trust proxy', 'loopback')
// Spotify's way back after the login (the Redirect URI in the parents' Spotify app, see app-api/oauth.ts
// buildRedirectUri): https://<box>/app/spotify-callback is handled as /api/app/spotify-oauth/callback; the addresses
// of before (/api/eltern/…) stay for Spotify apps that still name them
app.use((req, _res, next) => {
  if (req.path === '/app/spotify-callback') {
    const query = req.url.indexOf('?')
    req.url = `/api/app/spotify-oauth/callback${query >= 0 ? req.url.slice(query) : ''}`
  }
  next()
})
// Refuse requests a foreign web page makes through a visitor's browser, then CORS for the box
// itself only (was: cors() for every origin). See request-guard.ts.
app.use(browserGuard)
app.use(cors(corsOptionsFor))

// The box's own display page and its API were open to everyone in the network (port 8200): the children's interface to
// look at and operate, the library to change. With "Anmeldung verlangen" on (interfacelogin.state) they are for the box
// itself (its display, the scripts, the Telegram bot, the admin interface's PHP - all on 127.0.0.1) or a parent signed
// in to the app (its session cookie, the one of the admin interface's login too). The app itself (/app) and its own
// API (/api/app, before /api/eltern: login, magic links, …) check for themselves. Without the login switch the box stays open, as chosen.
// (fail-closed: a config that cannot be read counts as the last readable one, without any as login required)
const loginRequired = () => isLoginRequired()
app.use((req, res, next) => {
  const p = req.path
  if (isLoopback(req) || p === '/app' || p.startsWith('/app/') || p === '/manual' || p.startsWith('/manual/') || p.startsWith('/api/app/') || p.startsWith('/api/eltern/') || p === '/parents' || p === '/eltern' || !loginRequired()) {
    next()
    return
  }
  if (validateSession(parseCookie(req, SESSION_COOKIE))) {
    next()
    return
  }
  if (p.startsWith('/api/')) {
    res.status(401).json({ error: 'unauthenticated' })
    return
  }
  // the display page from another device: to the app's login
  res.redirect(302, '/app/?portal')
})

// The player (port 5005) listens on the box itself only. The display page opened from another device (the admin
// interface's "Display content", a browser in the network) reaches it through here - behind the check above. Only
// requests of the box's pages (they send X-Requested-With, which a foreign page cannot without a CORS preflight that
// is refused) are passed on; the body is passed through as it came.
app.use('/api/player', (req, res) => {
  if (!req.headers['x-requested-with']) {
    res.status(403).send('forbidden')
    return
  }
  const headers = { ...req.headers, host: '127.0.0.1:5005' }
  delete headers.cookie
  delete headers.origin
  delete headers.referer
  const upstream = httpRequest({ host: '127.0.0.1', port: 5005, method: req.method, path: req.url, headers, timeout: 60000 }, (answer) => {
    res.status(answer.statusCode ?? 502)
    for (const name of ['content-type', 'content-length', 'cache-control']) {
      const value = answer.headers[name]
      if (value !== undefined) res.setHeader(name, value)
    }
    answer.pipe(res)
  })
  upstream.on('timeout', () => upstream.destroy(new Error('timeout')))
  upstream.on('error', () => {
    if (!res.headersSent) res.status(502).json({ error: 'player not reachable' })
    else res.end()
  })
  req.pipe(upstream)
})

// --- Lists of the home page, kept for the display ---------------------------
//
// Switching a category on the display waited for the whole list to be made again: every data.json entry of the
// category looked up (Spotify artists with all their album pages, podcasts, playlists). The display now keeps the
// resolved entries of each category (with the data.json version they belong to) and shows them at once; it makes
// them again in the background when data.json changed or they are old. They are kept here as well, so a display
// that starts (or is reloaded) has them from the first tap. Only the display writes them; one file on the SD,
// written when a list was made again (not on every switch).
// In cache/, which an update leaves alone (before 5.1 the update replaced the cache, and a big library - many Spotify
// entries - was made from scratch at the first tap: minutes of loading dots).
const homeCacheFile = path.join(CACHE_DIR, 'home-lists.json')
const homeCacheCategories = ['audiobook', 'music', 'other']
let homeCache: Record<string, { version: string; at: number; media: unknown[] }> = {}
try {
  homeCache = JSON.parse(fs.readFileSync(homeCacheFile, 'utf8'))
} catch {
  // none yet
}
let homeCacheWrite: Promise<void> = Promise.resolve()

app.get('/api/home-lists', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  res.json(homeCache)
})

app.put('/api/home-lists/:category', express.json({ limit: '20mb' }), (req, res) => {
  const category = String(req.params.category)
  const body = req.body as { version?: unknown; media?: unknown }
  if (!homeCacheCategories.includes(category) || typeof body?.version !== 'string' || !Array.isArray(body.media)) {
    res.status(400).json({ error: 'category, version and media are needed' })
    return
  }
  homeCache[category] = { version: body.version, at: Date.now(), media: body.media }
  // one write after the other, each to a new file that then replaces the old one (never half a file)
  homeCacheWrite = homeCacheWrite.then(async () => {
    try {
      await mkdir(path.dirname(homeCacheFile), { recursive: true })
      await writeFile(`${homeCacheFile}.tmp`, JSON.stringify(homeCache))
      await rename(`${homeCacheFile}.tmp`, homeCacheFile)
    } catch (error) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Could not keep the home lists: ${error}`)
    }
  })
  res.json({ ok: true })
})

// (the default of 100 kB, also for what is reached without a login; the routes of the extensions under /api/ext/ read their bodies
// themselves - up to 1 MB behind the session, see mountExtensions)
const jsonBody = express.json()
app.use((req, res, next) => (req.path.startsWith('/api/ext/') ? next() : jsonBody(req, res, next)))
app.use(express.urlencoded({ extended: false }))

// We only want to serve the Angular app as static files in production so that we can start
// the Angular development server during development to be able to hot-reload and debug.
// We explicitely check for !== 'development' for now so we do not need to set this env in
// production.
if (productionServe) {
  // the covers of the local albums (m3u_generator.sh copies them from the media folders) and the podcasts' pictures:
  // at the addresses of before, from data/ and cache/ (before 5.1 they lay in www/ - an update had to save them)
  app.use('/cover', express.static(COVERS_DIR))
  app.use(rssCoverPublicBase, express.static(rssCoverDir))
  // Static path to compiled Angular app
  app.use(express.static(path.join(serverDir, 'www')))
}

// MED-2: harden /api/rssfeed against SSRF.
//
// The endpoint takes a user-supplied URL and ky-fetches it server-side,
// so a caller can pivot the box into reaching anything routable from
// the box's network — most notably the LAN's internal services
// (router admin pages, NAS shares, other boxes' admin UIs). The
// endpoint itself is auth-protected (frontend only), but treating
// an authenticated frontend as fully trusted means any XSS or admin-
// CSRF leak gives the attacker LAN-pivot for free. Defence in depth:
//
//   1. Schema allowlist: http: and https: only. Strips file:, ftp:,
//      gopher:, data:, javascript: etc. that ky would otherwise honour.
//   2. Host-resolve allowlist: reject private IPv4 ranges (RFC1918,
//      loopback, link-local, IPv4-mapped IPv6). Done by a synchronous
//      check on the parsed hostname; we don't resolve DNS to keep the
//      check fast and simple, but we DO block raw IP literals.
//   3. Hard timeout (10s) + max-content-length (5 MB) — RSS feeds are
//      small text, anything bigger is either misconfigured or hostile.
// (the private addresses: lan-feeds.ts isPrivateHost - with the servers of the home network the parents allowed)

// Single guard for EVERY server-side fetch of a caller-supplied URL. The rules
// used to live inline in /api/rssfeed only, and the RSS episode-image proxy
// added later fetched whatever URL it was handed — which reopened the exact
// LAN-pivot the inline checks were written to close. Keeping the policy in one
// place means the next endpoint that proxies a URL cannot silently miss it.
type RemoteUrlCheck = { url: URL } | { error: string; status: number }
const checkRemoteUrl = (raw: string): RemoteUrlCheck => {
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    return { error: 'Invalid URL', status: 400 }
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { error: 'Only http(s) URLs are allowed', status: 400 }
  }
  if (isPrivateHost(parsed.hostname) && !lanFeedAllowed(parsed)) {
    return { error: 'Private / loopback hosts are not allowed', status: 403 }
  }
  return { url: parsed }
}

// A server of the home network the parents allowed for feeds (lan-feeds.ts) - never the box itself or loopback
function lanFeedAllowed(url: URL): boolean {
  return !neverFetched(url.hostname) && feedHostsOf(getMupiboxConfigSync()).includes(feedHostKey(url))
}

// Episode artwork is a few hundred KB; anything past this is either broken or
// hostile. Without a cap the whole body was read into memory before anything
// looked at its size — enough to OOM a Pi from a single request.
const RSS_IMAGE_MAX_BYTES = 8_000_000

// Reads a response body but aborts as soon as the cap is exceeded, so an
// oversized (or endless) body never fully lands in memory. Falls back to
// arrayBuffer() when the runtime gives us no readable stream.
async function readBodyCapped(response: Response, maxBytes: number): Promise<Buffer> {
  const reader = response.body?.getReader()
  if (!reader) {
    const whole = Buffer.from(await response.arrayBuffer())
    if (whole.length > maxBytes) throw new Error(`response exceeds ${maxBytes} bytes`)
    return whole
  }
  const chunks: Buffer[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.length
    if (total > maxBytes) {
      await reader.cancel()
      throw new Error(`response exceeds ${maxBytes} bytes`)
    }
    chunks.push(Buffer.from(value))
  }
  return Buffer.concat(chunks)
}

/** What a feed's server said about the copy it sent (ETag, Last-Modified): sent back, it answers "not modified" */
interface FeedValidators {
  etag?: string
  lastModified?: string
}

class RemoteFetchError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
  }
}

// The address a connection really goes to is checked as well: fetch() looked the name up once more after the check
// above, so a DNS answer that changed in between (rebinding) could still lead to 127.0.0.1 or the LAN.
// (an allowed server of the home network: its private addresses are fine, the box's own and loopback never)
const guardedLookupFor = (lanAllowed: boolean): net.LookupFunction => (hostname, options, callback) => {
  dns.lookup(hostname, { ...options, all: true, verbatim: true }, (err, addresses) => {
    const list = (addresses ?? []) as dns.LookupAddress[]
    const refused = (a: dns.LookupAddress) => (lanAllowed ? neverFetched(a.address) : isPrivateHost(a.address))
    if (!err && (list.length === 0 || list.some(refused))) {
      err = new Error(`${hostname} resolves to a private / loopback address`) as NodeJS.ErrnoException
    }
    if (err) return callback(err, '', 0)
    if (options.all) return (callback as unknown as (e: null, a: dns.LookupAddress[]) => void)(null, list)
    callback(null, list[0].address, list[0].family)
  })
}

// A GET as fetch() does it, but over a connection made with guardedLookupFor; redirects are not followed (the caller
// checks every hop). No Accept-Encoding: the body comes as it is.
function fetchPinned(url: URL, signal: AbortSignal, lanAllowed = false, extraHeaders: Record<string, string> = {}): Promise<Response> {
  return new Promise((resolve, reject) => {
    // (taken from the module when called, as https.request: the tests' stand-in for a feed server (nock) is seen)
    const request = url.protocol === 'https:' ? https.request : http.request
    const req = request(url, { method: 'GET', lookup: guardedLookupFor(lanAllowed), signal, headers: { 'user-agent': 'MuPiBox', accept: '*/*', ...extraHeaders } }, (res) => {
      const headers = new Headers()
      for (const [name, value] of Object.entries(res.headers)) {
        if (value !== undefined) headers.set(name, Array.isArray(value) ? value.join(', ') : value)
      }
      const status = res.statusCode ?? 502
      // (no body allowed with these - a stream for them made the Response constructor throw here, in a callback
      // nothing caught: the whole process ended. Any other surprise is a failed fetch, not a crash either.)
      const empty = status === 204 || status === 205 || status === 304
      try {
        if (status < 200 || status > 599) throw new Error(`unexpected status ${status}`)
        if (empty) res.resume()
        resolve(new Response(empty ? null : (Readable.toWeb(res) as ReadableStream<Uint8Array>), { status, headers }))
      } catch (err) {
        res.destroy()
        reject(err)
      }
    })
    req.on('error', reject)
    req.end()
  })
}

// The one way to fetch a URL the box did not choose (RSS feeds, podcast covers, episode images).
// checkRemoteUrl() alone looked at the host name as written: a DNS name pointing at 127.0.0.1 or
// a LAN device, or a redirect to one, still reached it - the cached feed path did not even call
// it, and could hit the player's GET commands on 127.0.0.1:5005. And .text()/.arrayBuffer()
// read whole bodies before any size check. Here every hop (redirects are followed by hand) is
// checked after DNS resolution, and the body is capped while it streams in.
async function fetchRemote(
  raw: string,
  opts: { maxBytes: number; timeoutMs: number; contentType?: RegExp; validators?: FeedValidators },
): Promise<{ body: Buffer; contentType: string; notModified?: boolean; validators?: FeedValidators }> {
  // (a conditional request: the server answers 304 without the body when nothing changed - a podcast feed is up to
  // several MB and changes every few days)
  const conditional: Record<string, string> = {}
  if (opts.validators?.etag) conditional['if-none-match'] = opts.validators.etag
  if (opts.validators?.lastModified) conditional['if-modified-since'] = opts.validators.lastModified
  const response = await openRemote(raw, AbortSignal.timeout(opts.timeoutMs), conditional)
  if (response.status === 304) return { body: Buffer.alloc(0), contentType: '', notModified: true }
  const validators: FeedValidators = {}
  const etag = response.headers.get('etag')
  const lastModified = response.headers.get('last-modified')
  if (etag) validators.etag = etag
  if (lastModified) validators.lastModified = lastModified
  const contentType = response.headers.get('content-type') ?? ''
  if (opts.contentType && contentType && !opts.contentType.test(contentType)) {
    await response.body?.cancel()
    throw new RemoteFetchError(`unsupported content-type: ${contentType}`, 415)
  }
  const advertised = Number.parseInt(response.headers.get('content-length') ?? '0', 10)
  if (advertised > opts.maxBytes) {
    await response.body?.cancel()
    throw new RemoteFetchError(`response advertises ${advertised} bytes, cap is ${opts.maxBytes}`, 413)
  }
  try {
    return { body: await readBodyCapped(response, opts.maxBytes), contentType, validators }
  } catch (error) {
    throw new RemoteFetchError(String(error), 413)
  }
}

// The checked GET of fetchRemote without reading the body: the answer (2xx) of the last hop, for a caller that
// streams it (the podcast downloads, see podcast-offline.ts)
async function openRemote(raw: string, signal: AbortSignal, extraHeaders: Record<string, string> = {}): Promise<Response> {
  let current = raw
  for (let hop = 0; hop <= 5; hop++) {
    const checked = checkRemoteUrl(current)
    if ('error' in checked) {
      throw new RemoteFetchError(checked.error, checked.status)
    }
    const hostname = checked.url.hostname.replace(/^\[|\]$/g, '')
    const addresses = await dns.promises.lookup(hostname, { all: true, verbatim: true })
    const lanAllowed = lanFeedAllowed(checked.url)
    if (addresses.length === 0 || addresses.some((a) => (lanAllowed ? neverFetched(a.address) : isPrivateHost(a.address)))) {
      throw new RemoteFetchError(`${hostname} resolves to a private / loopback address`, 403)
    }
    const response = await fetchPinned(checked.url, signal, lanAllowed, extraHeaders)
    // (only when asked conditionally: "not modified" is the answer then, not a redirect)
    if (response.status === 304 && Object.keys(extraHeaders).length > 0) return response
    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      await response.body?.cancel()
      if (!location) {
        throw new RemoteFetchError(`redirect ${response.status} without location`, 502)
      }
      current = new URL(location, checked.url).toString()
      continue
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new RemoteFetchError(`remote answered ${response.status}`, 502)
    }
    return response
  }
  throw new RemoteFetchError('too many redirects', 502)
}

// File extension from the image's first bytes - not from the URL. A "cover" whose URL ended
// in .html was stored and served as .html from the box's own origin.
function imageExtensionOf(buffer: Buffer): string | undefined {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return '.jpg'
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return '.png'
  }
  if (buffer.length >= 6 && /^GIF8[79]a$/.test(buffer.subarray(0, 6).toString('latin1'))) return '.gif'
  if (buffer.length >= 12 && buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') {
    return '.webp'
  }
  return undefined
}

// Routes
app.get('/api/rssfeed', async (req, res) => {
  const rssUrl = req.query.url
  if (typeof rssUrl !== 'string') {
    res.status(500).send('Given url is not a string.')
    return
  }
  // fetchRemote() checks every hop after DNS resolution, rejects non-feed content types before
  // reading the body and caps it at 5 MB while it streams in. The former HEAD probe followed
  // redirects unchecked (and Express answers HEAD like GET - one redirect to 127.0.0.1:5005 ran
  // a player command).
  try {
    const { body } = await fetchRemote(rssUrl, {
      maxBytes: RSS_MAX_BYTES,
      timeoutMs: 10000,
      contentType: /xml|rss|atom|text\/plain|octet-stream/i,
    })
    res.send(xmlparser.xml2json(body.toString('utf8'), { compact: true, nativeType: true }))
  } catch (error) {
    const status = error instanceof RemoteFetchError ? error.status : 500
    res.status(status).send(status === 500 ? 'External url responded with error code.' : String((error as Error).message))
  }
})

// --------------------------------------------
// RSS feed cache (podcast covers + feed data)
// --------------------------------------------
// Cached on disk (not /tmp) so covers and the feed survive a reboot. Cached data is
// served immediately if present; a fresh copy is fetched in the background and only
// written back to disk (and re-downloads the cover) if the newest episode changed.

function rssCacheKeyFor(url: string): string {
  return crypto.createHash('md5').update(url).digest('hex')
}

function rssCacheFilePath(cacheKey: string): string {
  return path.join(rssCacheDataDir, `${cacheKey}.json`)
}

// A cached feed can reference a local cover file that no longer exists on disk
// (e.g. lost during a deploy) even though the JSON cache itself survived - that
// silently breaks the cover forever, since the cover is otherwise only
// re-checked when a new episode appears. Detect that case so it can self-heal.
function rssCoverFileMissing(localUrl?: string): boolean {
  if (!localUrl || !localUrl.startsWith(`${rssCoverPublicBase}/`)) {
    return false
  }
  const fileName = localUrl.slice(rssCoverPublicBase.length + 1)
  return !fs.existsSync(path.join(rssCoverDir, fileName))
}

function extractRssText(node: unknown): string | undefined {
  if (node === undefined || node === null) {
    return undefined
  }
  if (typeof node === 'string') {
    return node
  }
  if (typeof node === 'object') {
    if ('_text' in (node as Record<string, unknown>)) {
      return String((node as Record<string, unknown>)._text)
    }
    if ('_cdata' in (node as Record<string, unknown>)) {
      return String((node as Record<string, unknown>)._cdata)
    }
  }
  return undefined
}

function decodeXmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|amp|lt|gt|quot|apos);/g, (_m, entity: string) => {
    if (entity.startsWith('#x')) {
      return String.fromCodePoint(Number.parseInt(entity.slice(2), 16))
    }
    if (entity.startsWith('#')) {
      return String.fromCodePoint(Number.parseInt(entity.slice(1), 10))
    }
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[entity] ?? _m
  })
}

// Text of the first <name>...</name> in `block`, in the shape xml-js gives it (_text / _cdata).
function rssTagText(block: string, name: string): { _text: string } | { _cdata: string } | undefined {
  const match = block.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`))
  if (!match) {
    return undefined
  }
  const inner = match[1].trim()
  const cdata = inner.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/)
  return cdata ? { _cdata: cdata[1] } : { _text: decodeXmlEntities(inner) }
}

// Value of an attribute of the first <tag ...> in `block`.
function rssTagAttribute(block: string, tag: string, attribute: string): string | undefined {
  const match = block.match(new RegExp(`<${tag}\\s[^>]*?\\b${attribute}\\s*=\\s*("([^"]*)"|'([^']*)')`))
  const value = match ? (match[2] ?? match[3]) : undefined
  return value === undefined ? undefined : decodeXmlEntities(value)
}

// Reads the channel and its episodes in the same shape as xml-js (compact) would, but with
// only the fields the kiosk uses. Returns undefined if the text does not look like a feed.
function parseRssFeedFast(xml: string): any | undefined {
  const firstItem = xml.search(/<item[\s>]/)
  if (firstItem < 0) {
    return undefined
  }
  const head = xml.slice(0, firstItem)
  const items = (xml.slice(firstItem).match(/<item[\s>][\s\S]*?<\/item>/g) ?? []).map((block) => {
    const item: Record<string, unknown> = {}
    const title = rssTagText(block, 'title')
    const pubDate = rssTagText(block, 'pubDate')
    const guid = rssTagText(block, 'guid')
    const enclosureUrl = rssTagAttribute(block, 'enclosure', 'url')
    const imageUrl = rssTagAttribute(block, 'itunes:image', 'href')
    const duration = rssTagText(block, 'itunes:duration')
    if (title) item.title = title
    if (pubDate) item.pubDate = pubDate
    if (guid) item.guid = guid
    if (enclosureUrl) item.enclosure = { _attributes: { url: enclosureUrl } }
    if (imageUrl) item['itunes:image'] = { _attributes: { href: imageUrl } }
    if (duration) item['itunes:duration'] = duration
    return item
  })
  if (items.length === 0) {
    return undefined
  }
  const imageBlock = head.match(/<image>[\s\S]*?<\/image>/)?.[0] ?? ''
  const channelImage = (imageBlock && rssTagText(imageBlock, 'url')) || undefined
  const coverUrl = channelImage ? extractRssText(channelImage) : rssTagAttribute(head, 'itunes:image', 'href')
  const title = rssTagText(head.replace(/<image>[\s\S]*?<\/image>/, ''), 'title')
  return {
    _slim: RSS_SLIM_VERSION,
    rss: { channel: { title: title ?? { _text: '' }, image: { url: { _text: coverUrl ?? '' } }, item: items } },
  }
}

function latestEpisodeFingerprint(feed: any): string | undefined {
  const items = feed?.rss?.channel?.item
  const firstItem = Array.isArray(items) ? items[0] : items
  if (!firstItem) {
    return undefined
  }
  const guid = extractRssText(firstItem.guid)
  const pubDate = extractRssText(firstItem.pubDate)
  const title = extractRssText(firstItem.title)
  return guid ?? `${pubDate ?? ''}|${title ?? ''}`
}

async function downloadRssCover(coverUrl: string, cacheKey: string): Promise<string | undefined> {
  try {
    // Checked fetch, capped like the episode images, and the extension comes from the image
    // bytes: taking it from the URL stored whatever the server sent (e.g. an .html page) under
    // that name in the statically served cover folder.
    const { body: buffer } = await fetchRemote(coverUrl, { maxBytes: RSS_IMAGE_MAX_BYTES, timeoutMs: 15000 })
    const extension = imageExtensionOf(buffer)
    if (!extension) {
      throw new Error('not a JPEG/PNG/GIF/WebP image')
    }
    const coverFileName = `${cacheKey}${extension}`
    await mkdir(rssCoverDir, { recursive: true })
    await writeFile(path.join(rssCoverDir, coverFileName), buffer)
    return `${rssCoverPublicBase}/${coverFileName}`
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to cache RSS cover ${coverUrl}: ${error}`)
    return undefined
  }
}

// Some feeds (looking at you, Kylskåpsradion) are several MB and their server can
// take 4-6+ seconds to respond. Cap the fetch at 5s as requested: on a slow day this
// specific feed may occasionally miss the window and fall back to the empty feed
// below (self-healing - nothing bad gets cached, so the next visit tries again),
// but no single feed can ever stall a response past this.
const rssFetchTimeoutMs = 5000
// Long-running podcasts with thousands of episodes and long show notes are more than the 5 MB this was (their list
// stayed empty); the text is only read for a few tags (parseRssFeedFast), so a large one costs little. Such a feed may
// need longer than rssFetchTimeoutMs: the fetch goes on in the background then (see /api/rssfeed/cached).
const RSS_MAX_BYTES = 25_000_000
const rssRefreshTimeoutMs = 30_000
// Version of the cached shape: a cache written by an older one is rewritten at the next refresh (2: with durations)
// (3: ARD episodes carry their download release and end date - older caches are written again)
const RSS_SLIM_VERSION = 3

// Long podcasts are several MB of XML, and parsing that completely (xml-js) blocks the whole
// backend for many seconds on the Pi. The kiosk only needs the <title>, <enclosure>,
// <pubDate> and <itunes:image> of every episode (plus the channel title and cover), so
// those are read straight out of the text - about a hundred times faster - and only they
// are kept in the cache. A feed is refreshed at most every rssRefreshIntervalMs and never
// twice at once. The full parser is only a fallback for feeds that do not look as expected.
const rssRefreshIntervalMs = 15 * 60 * 1000
// How long a request waits for the refresh that is due (a copy older than rssRefreshIntervalMs): the display makes the
// list of its home page from what this answers and keeps that list for hours - answered from the old copy, a podcast's
// newest episode was missing until the list was made again (seen on a box: an episode of 12:41 was not shown at 17:23, the
// refresh that brought it ended five seconds after the list was made). A feed that is slower than this is served from the
// copy as before, and its refresh goes on in the background.
const rssDueWaitMs = 3000
const rssLastRefresh = new Map<string, number>()
const rssRefreshing = new Set<string>()
// What the server of a feed said about the copy kept (by cache key): sent with the next fetch, see fetchRemote. Kept
// in memory only - the first fetch after a start is a whole one.
const rssValidators = new Map<string, FeedValidators>()

/** A minimal, well-formed empty feed, used as a last-resort fallback so a single
 * unreachable podcast never breaks the whole category listing (the frontend
 * merges all podcasts' feeds into one Observable with no per-item error handling). */
function emptyRssFeed(failure?: FeedFailure): any {
  return { rss: { channel: { title: { _text: '' }, image: { url: { _text: '' } }, item: [] }, ...(failure ? { _error: failure } : {}) } }
}

/** Why a feed could not be read - for the app's message instead of "no episodes" (the display ignores it): its server's
 * name is not known, the server is not reached, a server of the home network that is not allowed (lan-feeds.ts), an
 * error answer, no feed in the answer, or still loading (slower than rssFetchTimeoutMs, it goes on in the background).
 * ipv6_only: the name has only an IPv6 address and the box none of its own - the system does not even give that
 * address out then (getaddrinfo: "not found"), so a server reached only over IPv6 looked like a wrong address. */
type FeedFailure = 'not_found' | 'ipv6_only' | 'unreachable' | 'blocked' | 'http' | 'invalid' | 'slow'

// The last failure of a feed without a cache (by its cache key), until it is fetched once
const rssLastFailure = new Map<string, FeedFailure>()

async function feedFailureFor(error: unknown, rssUrl: string): Promise<FeedFailure> {
  const failure = feedFailureOf(error)
  if (failure !== 'not_found') return failure
  try {
    const host = new URL(rssUrl).hostname.replace(/^\[|\]$/g, '')
    const v6 = await Promise.race([dns.promises.resolve6(host), new Promise<string[]>((resolve) => setTimeout(() => resolve([]), 3000))])
    return v6.length ? 'ipv6_only' : failure
  } catch {
    return failure
  }
}
function feedFailureOf(error: unknown): FeedFailure {
  // (fetch() - the ARD's shows - has the system's code in its cause)
  const e = error as { code?: unknown; cause?: { code?: unknown } } | null
  const code = String(e?.code ?? e?.cause?.code ?? '')
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN' || code === 'EAI_NONAME') return 'not_found'
  if (/^(ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH|EHOSTDOWN|ETIMEDOUT|EADDRNOTAVAIL)$/.test(code)) return 'unreachable'
  if ((error as Error | null)?.name === 'TimeoutError' || (error as Error | null)?.name === 'AbortError') return 'unreachable'
  if (error instanceof RemoteFetchError) return error.status === 403 ? 'blocked' : error.status === 502 ? 'http' : 'invalid'
  return 'invalid'
}

/**
 * Fetches the given RSS feed and, if the newest episode differs from what's cached
 * (or nothing is cached yet), writes the feed to disk right away (keeping whatever
 * cover URL is already cached, if any) and kicks off the cover re-download in the
 * background - the caller is never blocked on an image download.
 * Returns the feed that should be served (freshly fetched one, or the untouched
 * previous cache if nothing changed).
 */
// One fetch per feed at a time: the display, the app, the offline sync and the warm-up asking for the same feed
// (with no cache yet) share it instead of each downloading and writing it
const rssRefreshRuns = new Map<string, Promise<any>>()
// (a feed whose answer was older than the copy kept: since when - after six hours the newest episode counts as taken down)
const rssRejectedSince = new Map<string, number>()
const rssStaleAcceptMs = 6 * 60 * 60 * 1000
function refreshRssCache(rssUrl: string, cacheKey: string): Promise<any> {
  let running = rssRefreshRuns.get(cacheKey)
  if (!running) {
    running = refreshRssCacheNow(rssUrl, cacheKey).finally(() => rssRefreshRuns.delete(cacheKey))
    rssRefreshRuns.set(cacheKey, running)
  }
  return running
}

// (a file of its own first, then renamed: the feed's file was written in place - by the refresh and, a moment later,
// by the cover download - and a power cut left half a file, an empty podcast until the next refresh)
let rssCacheWriteSeq = 0
async function writeRssCacheFile(cacheFile: string, feed: unknown): Promise<void> {
  const tmp = `${cacheFile}.${process.pid}.${++rssCacheWriteSeq}.tmp`
  await writeFile(tmp, JSON.stringify(feed), 'utf8')
  await rename(tmp, cacheFile)
}

// The full parser only for a feed the fast one does not understand (no <item>) - and only for a small one: xml-js on
// a text of many MB blocked the whole backend for a long time and took hundreds of MB on a Pi 3
const RSS_FULL_PARSE_MAX_BYTES = 2_000_000
function parseRssFull(xml: string): any {
  if (xml.length > RSS_FULL_PARSE_MAX_BYTES) throw new Error(`feed too large for the full parser (${xml.length} bytes)`)
  return JSON.parse(
    xmlparser.xml2json(
      xml.replace(/<(description|content:encoded|itunes:summary|itunes:subtitle)(\s[^>]*)?>[\s\S]*?<\/\1>/g, ''),
      {
        compact: true,
        nativeType: true,
      },
    ),
  )
}

async function refreshRssCacheNow(rssUrl: string, cacheKey: string): Promise<any> {
  const cacheFile = rssCacheFilePath(cacheKey)
  let previousFeed: any = null
  if (fs.existsSync(cacheFile)) {
    try {
      previousFeed = JSON.parse(await readFile(cacheFile, 'utf8'))
    } catch {
      previousFeed = null
    }
  }

  // A show of ARD Sounds ("ard:<id>", see ard-sounds.ts): its episodes from the ARD, in the shape of a feed
  let feed: any
  let fetchedValidators: FeedValidators | undefined
  if (isArdFeed(rssUrl)) {
    feed = await ardFeed(rssUrl)
  } else {
    // Checked on every hop and capped while streaming (this path had no URL check at all, see fetchRemote).
    // Asked conditionally (ETag / Last-Modified of the last answer) when the copy kept is whole: "not modified" costs
    // next to nothing, the feed is up to several MB.
    const keptWhole = previousFeed?._slim === RSS_SLIM_VERSION && !rssCoverFileMissing(extractRssText(previousFeed?.rss?.channel?.image?.url))
    const got = await fetchRemote(rssUrl, { maxBytes: RSS_MAX_BYTES, timeoutMs: rssRefreshTimeoutMs, validators: keptWhole ? rssValidators.get(cacheKey) : undefined })
    if (got.notModified && previousFeed) return previousFeed
    fetchedValidators = got.validators
    const xml = got.body.toString('utf8')
    feed = parseRssFeedFast(xml) ?? parseRssFull(xml)
  }
  // (an answer without episodes - a login page of a hotspot, a server in trouble - or one older than the copy kept - a stale
  // cache in front of the server - does not replace the copy: it is a failed fetch, the copy is shown on and the start check
  // and the regular fetch try again; a podcast whose newest episode was really taken down is taken after rssStaleAcceptMs)
  if (previousFeed) {
    const verdict = feedCheck(previousFeed, feed)
    if (!verdict.ok) {
      const since = rssRejectedSince.get(cacheKey) ?? Date.now()
      rssRejectedSince.set(cacheKey, since)
      if (verdict.why.startsWith('no episodes') || Date.now() - since < rssStaleAcceptMs) throw new Error(`feed answer not taken: ${verdict.why}`)
    }
  }
  rssRejectedSince.delete(cacheKey)
  const keepValidators = () => {
    if (fetchedValidators?.etag || fetchedValidators?.lastModified) rssValidators.set(cacheKey, fetchedValidators)
    else rssValidators.delete(cacheKey)
  }

  const hasNewEpisode = latestEpisodeFingerprint(feed) !== latestEpisodeFingerprint(previousFeed)
  const previousCoverUrl = extractRssText(previousFeed?.rss?.channel?.image?.url)
  const coverMissing = rssCoverFileMissing(previousCoverUrl)
  // A cache written by an older version holds every tag of the feed; rewrite it slim.
  const previousIsSlim = previousFeed?._slim === RSS_SLIM_VERSION

  // (the episodes themselves compared as well: the ARD takes a download release back or sets another end date, a
  // feed moves an episode's file - the first episode stays the same, and the old data was served for good)
  const itemsChanged = previousFeed ? JSON.stringify(feed?.rss?.channel?.item ?? null) !== JSON.stringify(previousFeed?.rss?.channel?.item ?? null) : true
  if (previousFeed && !hasNewEpisode && !coverMissing && previousIsSlim && !itemsChanged) {
    // Nothing changed and the cached cover file is still there - keep serving as-is.
    keepValidators()
    return previousFeed
  }

  // Keep showing the previously cached cover (if any, and if it still actually exists
  // on disk) immediately; the fresh cover is downloaded below without holding up this
  // response. If the cached cover file is missing, fall back to the live remote URL
  // instead so the image still shows while the local copy is re-downloaded.
  const remoteCoverUrl = extractRssText(feed?.rss?.channel?.image?.url)
  if (feed?.rss?.channel?.image) {
    feed.rss.channel.image.url = { _text: (coverMissing ? undefined : previousCoverUrl) ?? remoteCoverUrl }
  }

  await mkdir(rssCacheDataDir, { recursive: true })
  await writeRssCacheFile(cacheFile, feed)
  keepValidators()
  void warmRssEpisodeCovers(feed, 12)

  if (remoteCoverUrl) {
    downloadRssCover(remoteCoverUrl, cacheKey)
      .then(async (localCoverUrl) => {
        if (!localCoverUrl) {
          return
        }
        feed.rss.channel.image.url = { _text: localCoverUrl }
        await writeRssCacheFile(cacheFile, feed)
      })
      .catch((error) => {
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to refresh RSS cover in background: ${error}`)
      })
  }

  return feed
}

// A minute after start: every podcast of the library (all users) is fetched anew and checked - it has episodes and its
// newest one is not older than the copy kept; one that fails is tried again, five attempts within three minutes
// (feed-start-check.ts). So the list and the pictures of the newest episodes are ready before somebody opens a podcast,
// also when the first fetch right after the start fails (the network is often not stable yet).
// The podcasts of every user's library
async function libraryFeeds(): Promise<string[]> {
  const libraries = (await allLibraries().catch(() => null)) ?? [await readFile(dataFile, 'utf8').then((d) => JSON.parse(d) as unknown[], () => [])]
  return (libraries.flat() as { type?: string; id?: unknown }[]).filter((e) => e?.type === 'rss' && typeof e.id === 'string').map((e) => e.id as string)
}
const cachedFeedOf = async (feed: string): Promise<unknown> => JSON.parse(await readFile(rssCacheFilePath(rssCacheKeyFor(feed)), 'utf8'))
const refreshFeedNow = async (feed: string): Promise<unknown> => {
  // (no network: not asked - a hanging name lookup costs every feed the whole timeout; and a podcast taken out of the library
  // while a round runs is not fetched again: its copy and cover would come back after they were removed)
  if (boxOffline()) throw new Error('the box is offline')
  if (!(await libraryFeeds()).includes(feed)) throw new Error('no longer in the library')
  const key = rssCacheKeyFor(feed)
  rssLastRefresh.set(key, Date.now())
  return refreshRssCache(feed, key)
}

async function warmConfiguredPodcasts(): Promise<void> {
  await checkFeedsAtStart({
    feeds: libraryFeeds,
    cached: cachedFeedOf,
    refresh: refreshFeedNow,
    current: (_feed, now) => void warmRssEpisodeCovers(now, 12),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    now: () => performance.now(),
    log: (line) => console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${line}`),
    error: (line) => console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] ${line}`),
  }).catch((error) => console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] podcast check at start: ${error}`))
}
setTimeout(() => void warmConfiguredPodcasts(), 60 * 1000).unref()

// While the box runs: every podcast of the library is fetched again every 15 minutes (feed-poll.ts), so that a new episode is
// on the box - in the lists of the display and, for a podcast kept on the SD card, downloaded - a few minutes after it came
// out. The turn of each feed is kept there; the timer only looks every five minutes who is due.
const feedPoller = new FeedPoller({
  feeds: libraryFeeds,
  offline: boxOffline,
  fetchedWithin: (feed, ms) => Date.now() - (rssLastRefresh.get(rssCacheKeyFor(feed)) ?? 0) < ms,
  // (an ARD show is asked at the ARD's interface, no validators: every fetch is a whole one)
  cheap: (feed) => !isArdFeed(feed) && rssValidators.has(rssCacheKeyFor(feed)),
  cached: cachedFeedOf,
  refresh: refreshFeedNow,
  changed: (feeds) => {
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] podcast fetch: something new at ${feeds.length} podcast(s)`)
    // (the episodes kept on the SD card: the new one is fetched now, not at the next hourly round)
    setTimeout(() => void podcastOffline.syncAll().catch(() => undefined), 20_000).unref()
  },
  now: () => performance.now(),
  error: (line) => console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] ${line}`),
})
setInterval(() => void feedPoller.round().catch(() => undefined), 5 * 60 * 1000).unref()

// --------------------------------------------
// Podcast episodes on the SD card (podcast-offline.ts)
// --------------------------------------------

// The episodes of a podcast, newest first, from its cached feed (fetched when there is none yet)
async function feedEpisodes(feed: string): Promise<OfflineEpisode[] | null> {
  const key = rssCacheKeyFor(feed)
  let parsed: any
  try {
    parsed = JSON.parse(await readFile(rssCacheFilePath(key), 'utf8'))
  } catch {
    parsed = await refreshRssCache(feed, key).catch(() => null)
  }
  const raw = parsed?.rss?.channel?.item
  if (!raw) return null
  const items = (Array.isArray(raw) ? raw : [raw]) as any[]
  const ard = isArdFeed(feed)
  return items
    .map((it, i) => {
      const when = Date.parse(extractRssText(it.pubDate) ?? '')
      const until = typeof it._until === 'string' ? Date.parse(it._until) : Number.NaN
      return {
        url: it.enclosure?._attributes?.url,
        title: extractRssText(it.title) ?? 'Episode',
        // An ARD episode: only with the ARD's own download release (ard-sounds.ts ardFeed) - none, also in a cache of
        // before it was noted, is streaming only. A podcast feed's episode: its own address (undefined).
        ...(ard ? { download: typeof it._download === 'string' ? it._download : null } : {}),
        ...(Number.isFinite(until) ? { until } : {}),
        at: Number.isFinite(when) ? when : -i,
      }
    })
    .filter((e): e is typeof e & { url: string } => typeof e.url === 'string' && /^https?:\/\//.test(e.url))
    .sort((a, b) => b.at - a.at)
    .map(({ at: _at, ...e }) => e)
}

// The first 16 KB of a feed (its <language> stands at the top), for the podcast search's language filter
setFeedHeadReader(async (url) => {
  const response = await openRemote(url, AbortSignal.timeout(5000))
  const reader = response.body?.getReader()
  if (!reader) return ''
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (size < 16_384) {
      const { done, value } = await reader.read()
      if (done || !value) break
      chunks.push(value)
      size += value.length
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
  return Buffer.concat(chunks).toString('utf8')
})

const podcastOffline = new PodcastOffline({
  dir: podcastOfflineDir,
  openRemote,
  episodes: feedEpisodes,
  // (the podcasts of every user's library: the files on the SD card are the box's - one kept by a user who is not in place
  // now stays. A library not readable right now - being written, broken, a switch under way: the sync leaves the files alone)
  feeds: async () => {
    const libraries = await allLibraries()
    if (!libraries) return null
    return (libraries.flat() as { type?: string; id?: unknown; offline?: unknown; episodePick?: unknown }[])
      .filter((e) => e?.type === 'rss' && typeof e.id === 'string')
      .map((e) => ({
        feed: e.id as string,
        keep: Math.max(0, Math.min(MAX_KEEP, Number(e.offline) || 0)),
        ...(isEpisodePick(e.episodePick) ? { pick: e.episodePick } : {}),
      }))
  },
  changed: () => undefined,
})
podcastOffline.start()

// Where the box plays: speaker or Bluetooth ("Hören mit" on the display, the web app's output row; audio-output.ts)
registerAudioOutputRoutes(app, { guard: localOrElternSession, getMupiboxConfig: () => getMupiboxConfigSync(), updateMupiboxConfig })
startAudioWatch()

// The Home Assistant API v1 (ha/ha-api.ts): its own HTTPS port 8443, switched on in the app (Einstellungen › Home
// Assistant); here the app's routes, the display's view of a pairing and the refusal on the plain port
// An explicitly selected extension's full-screen app, not the listening or photo time.
// This account is box-wide: switching a Classic user does not replenish the app quota.
function appTimeSettings() {
  const cfg = getMupiboxConfigSync()
  if (!cfg) throw new Error('App time configuration unavailable')
  if (cfg.appTimeLimit === undefined) return defaultAppTimeSettings()
  const settings = parseAppTimeSettings(cfg.appTimeLimit)
  if (!settings) throw new Error('Invalid app time configuration')
  return settings
}
async function appTimeQuietBlocked(): Promise<boolean> {
  const cfg = getMupiboxConfigSync()
  if (!cfg) return true
  const now = Date.now()
  if (Number(cfg.playbackOverride?.forceBlockUntil ?? 0) > now) return true
  if (Number(cfg.playbackOverride?.allowUntil ?? 0) > now) return false
  // (the display off - by its timer or the screen saver - while a game is open: the child has gone, the game's time
  // stops; the app is closed and asks again when it is opened)
  if (await appTimeDisplayOff()) return true
  if (!cfg.quietHours?.enabled) return false
  // (the player writes playtime.json anew every second, without a rename: a read in that moment finds it empty or cut
  // off - the answer of the last good read holds for a few seconds then, instead of closing the game)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const value = JSON.parse(await fs.promises.readFile(playtimeFile, 'utf8')) as { quiet?: { inWindow?: unknown; state?: string } }
      if (typeof value.quiet?.inWindow !== 'boolean') return true
      appTimeQuietSeen = { blocked: value.quiet.inWindow || value.quiet.state === 'blocked', at: Date.now() }
      return appTimeQuietSeen.blocked
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  return appTimeQuietSeen && Date.now() - appTimeQuietSeen.at < 10000 ? appTimeQuietSeen.blocked : true
}
let appTimeQuietSeen: { blocked: boolean; at: number } | null = null
async function appTimeDisplayOff(): Promise<boolean> {
  try {
    return (JSON.parse(await fs.promises.readFile(monitorFile, 'utf8')) as { monitor?: unknown }).monitor === 'Off'
  } catch {
    return false
  }
}
const appTimeBudget = new AppTimeBudget(path.join(DATA_DIR, 'app-time-checkpoint.json'), () => appTimePolicy(appTimeSettings(), new Date()))
const appTimeActivity = new AppTimeActivity(appTimeBudget, appTimeSettings, appTimeQuietBlocked)
app.post('/api/app-time/activity', async (req, res) => {
  const request = parseActivityRequest(req.body)
  if (!request) { res.status(400).json({ allowed: false, reason: 'invalid_request' }); return }
  try {
    res.setHeader('Cache-Control', 'no-store')
    res.json(await appTimeActivity.activity(request, isLoopback(req)))
  } catch {
    res.status(503).json({ allowed: false, reason: 'temporarily_unavailable' })
  }
})
const haMedia = new ClassicHAMedia('/home/dietpi/MuPiBox/media', activedataFile, () => getMupiboxConfigSync() as Record<string, unknown> | undefined)
const haDeps = {
  getMupiboxConfig: () => getMupiboxConfigSync() as unknown as Record<string, unknown> | undefined,
  updateMupiboxConfig,
  covers: {
    playingAlbumCover,
    playingTrackCover: async (file: string) => ((await trackCover(file).catch(() => undefined)) ? `/api/track-cover?file=${encodeURIComponent(file)}` : null),
  },
  resumeFile: activeresumeFile,
  monitorFile,
  appTime: appTimeActivity,
  media: haMedia,
  refreshLibrary: async () => {await users.hold(()=>haMedia.refreshLocal());localLibraryVersion=Date.now()},
  restartUI: () => new Promise<void>((resolve,reject)=>execFile('sudo',['-n','-i','-u','dietpi','/usr/local/bin/mupibox/restart_kiosk.sh'],{timeout:30000},err=>err?reject(err):resolve())),
  withMediaLock: <T>(work: () => Promise<T>) => users.hold(work),
  appTimeLimits: () => appTimeSettings().limitsMinutes,
  setAppTimeLimit: async (weekday: keyof ReturnType<typeof appTimeSettings>['limitsMinutes'], minutes: number) => {
    await updateMupiboxConfig((cfg) => {
      const current = cfg.appTimeLimit === undefined ? defaultAppTimeSettings() : parseAppTimeSettings(cfg.appTimeLimit)
      if (!current) throw new Error('Invalid app time configuration')
      if (current.limitsMinutes[weekday] === minutes) return false
      current.limitsMinutes[weekday] = minutes
      cfg.appTimeLimit = current
    })
  },
}
registerHaDisplayRoute(app)
const haRouter = express.Router()
registerHaAppRoutes(haRouter, haDeps, { session: requireSession, csrf: requireCsrf })
haRouter.get('/app-time', requireSession, async (_req, res) => {
  try {
    res.setHeader('Cache-Control', 'no-store')
    res.json({ settings: appTimeSettings(), state: await appTimeActivity.state(), apps: await appTimeDisplayExtensions() })
  } catch {
    res.status(503).json({ error: 'temporarily_unavailable' })
  }
})
haRouter.post('/app-time', requireSession, requireCsrf, async (req, res) => {
  const next = parseAppTimeSettings(req.body)
  if (!next || (next.enabled && !next.apps.length)) { res.status(400).json({ error: 'invalid_value' }); return }
  // (the days the page loaded: a day the parent did not touch keeps what Home Assistant may have set meanwhile)
  const base = parseAppTimeSettings({ enabled: false, apps: [], limitsMinutes: (req.body as { baseLimits?: unknown })?.baseLimits })?.limitsMinutes
  try {
    // (a section that cannot be read any more is overwritten by the page instead of blocking it for good)
    const stored = () => { try { return appTimeSettings() } catch { return defaultAppTimeSettings() } }
    const previous = stored()
    const known = new Set((await appTimeDisplayExtensions()).map((a) => a.id))
    if (next.apps.some((id) => !known.has(id) && !previous.apps.includes(id))) { res.status(400).json({ error: 'unknown_app' }); return }
    let saved = next
    await updateMupiboxConfig((cfg) => {
      const current = (cfg.appTimeLimit === undefined ? null : parseAppTimeSettings(cfg.appTimeLimit)) ?? defaultAppTimeSettings()
      const limitsMinutes = { ...next.limitsMinutes }
      if (base) for (const day of Object.keys(limitsMinutes) as (keyof typeof limitsMinutes)[]) if (limitsMinutes[day] === base[day]) limitsMinutes[day] = current.limitsMinutes[day]
      saved = { ...next, limitsMinutes }
      // (nothing changed: the config is not written - a save is a write to the SD card with its copies)
      if (cfg.appTimeLimit !== undefined && JSON.stringify(parseAppTimeSettings(cfg.appTimeLimit)) === JSON.stringify(saved)) return false
      cfg.appTimeLimit = saved
    })
    if (previous.enabled !== saved.enabled || JSON.stringify(previous.apps) !== JSON.stringify(saved.apps)) reloadDisplay()
    res.json({ settings: saved, state: await appTimeActivity.state(), apps: await appTimeDisplayExtensions() })
  } catch {
    res.status(503).json({ error: 'temporarily_unavailable' })
  }
})
haRouter.post('/app-time/action', requireSession, requireCsrf, async (req, res) => {
  const action = parseAppTimeAction(req.body)
  if (!action) { res.status(400).json({ error: 'invalid_value' }); return }
  try {
    res.json(await appTimeActivity.apply(action))
  } catch {
    res.status(503).json({ error: 'temporarily_unavailable' })
  }
})
app.use('/api/app', haRouter)

// The users of the box (5.1, users.ts): what the server does around a switch
// The Smart-Sync's state file of the user in place (/tmp/.spotify_sync_state.json, state-file.ts) and those of the
// others (.<id>.json): exchanged at a switch - whose it holds is kept here, so a switch finished twice (cut off) swaps
// nothing back
const SYNC_STATE = '/tmp/.spotify_sync_state.json'
let syncStateOwner = userFiles.read().current
function swapSyncState(to: string): void {
  if (to === syncStateOwner) return
  try {
    if (fs.existsSync(SYNC_STATE)) fs.renameSync(SYNC_STATE, `/tmp/.spotify_sync_state.${syncStateOwner}.json`)
    const theirs = `/tmp/.spotify_sync_state.${to}.json`
    if (fs.existsSync(theirs)) fs.renameSync(theirs, SYNC_STATE)
  } catch (err) {
    console.warn(`${new Date().toLocaleString()}: [users] Smart-Sync state: ${(err as Error).message}`)
  }
  syncStateOwner = to
}
const PLAYER_BASE = 'http://127.0.0.1:5005'
const users = new Users(userFiles, {
  busy: async () => {
    if (isRestoreRunning()) return 'a backup is being restored'
    if (isSyncRunning()) return 'the Spotify sync runs'
    if (await updateRunning().catch(() => false)) return 'an update runs'
    return null
  },
  // The library's locks and the Spotify sync's: a run of the sync that began after the check of busy() read the going
  // user's subscriptions and wrote them into the coming user's library
  // (and the locks of both users' libraries: the app may edit the library of the one who comes - its file moves now)
  lock: async (waitMs, ids) => {
    const until = Date.now() + waitMs
    const locks = [dataLock, resumeLock, ...ids.map(userLibraryLock)]
    for (;;) {
      if (acquireSyncLock(10 * 60 * 1000) === 'acquired') {
        const held: string[] = []
        for (const l of locks) {
          if (acquireLock(l, 'users switch') !== 'acquired') break
          held.push(l)
        }
        if (held.length === locks.length) {
          return () => {
            for (const l of held.reverse()) releaseLock(l, 'users switch')
            releaseSyncLock()
          }
        }
        for (const l of held.reverse()) releaseLock(l, 'users switch')
        releaseSyncLock()
      }
      if (Date.now() >= until) return null
      await new Promise((r) => setTimeout(r, 300))
    }
  },
  playerHold: async () => {
    // the going user's track in his history, his first sightings of podcasts and hidden covers on the card
    userSwitchRunning = true
    closePlayLogEntry(false, true)
    episodeState.flush()
    await hiddenCoversWritten()
    // (a player that does not run - the connection refused - writes nothing; one that answers with an error or not in
    // time may write later, into the coming user's files: the switch does not go on)
    const ask = async (pathName: string, init?: RequestInit) => {
      try {
        return await fetch(`${PLAYER_BASE}${pathName}`, { ...init, signal: AbortSignal.timeout(8000) })
      } catch (err) {
        const code = ((err as { cause?: { code?: string } }).cause ?? {}).code
        if (code === 'ECONNREFUSED') return null
        throw err
      }
    }
    try {
      await ask('/stop?src=users')
      const r = await ask('/user/hold', { method: 'POST' })
      if (r && !r.ok) throw new Error(`the player did not hold (${r.status})`)
    } catch (err) {
      userSwitchRunning = false
      throw err
    }
  },
  playerChanged: async (force) => {
    userSwitchRunning = false
    await fetch(`${PLAYER_BASE}/user/changed${force ? '?force=1' : ''}`, { method: 'POST', signal: AbortSignal.timeout(8000) }).catch(() => undefined)
  },
  readConfig: async () => (await readJsonFile(mupiboxConfigPath)) as Record<string, unknown>,
  updateConfig: (mutate) => updateMupiboxConfig((cfg) => mutate(cfg)),
  forgetCaches: () => {
    // (the Smart-Sync's state of the user in place - its last run, its conflicts: under its own name, the box's file is
    // read by the app, the bot and the reminders - the going user's under his, the coming user's in its place)
    const s = userFiles.read().switching
    if (s) swapSyncState(s.to)
    heardStore.forget()
    episodeState.forget()
    forgetHiddenCovers()
    homeCache = {}
    jellyfinMedia.forgetTicks()
    audibleMedia.forgetTicks()
  },
  reload: async () => {
    await fs.promises.rm(homeCacheFile, { force: true }).catch(() => undefined)
    await applyThemeOfConfig().catch((err) => console.warn(`${new Date().toLocaleString()}: [users] theme: ${(err as Error).message}`))
    // (the own theme's settings are the user's, its stylesheet the box's one file: written for the coming user)
    const mb = (getMupiboxConfigSync()?.mupibox ?? {}) as Record<string, unknown>
    if (mb.theme === 'custom') await fs.promises.writeFile(CUSTOM_THEME_CSS, customThemeCss(customThemeOf(mb.customTheme))).catch(() => undefined)
    // (volumes and the rest the system and the player take from the config)
    runSettingUpdate()
    await fetch(`${PLAYER_BASE}/display/reload-page`, { method: 'POST', signal: AbortSignal.timeout(8000) }).catch(() => undefined)
    // (the extensions with settings per user: their API parts hear the coming user's)
    await notifyUserChanged().catch(() => undefined)
  },
})
// (the settings of the extensions that every user has for himself, hostApi 13)
setExtensionUsers({ current: () => userFiles.read().current, exists: (id) => userFiles.read().users.some((u) => u.id === id) })
// The buttons of the users (a pin of the header each: pressing it switches to him, user-buttons.ts). They are watched after every change
// of the users and now and then (a restore changes the users behind the routes' back); what holds their pins is known to the extensions
// and the rotary encoder's choice of pins (setUserButtonPins)
const userButtons = createUserButtons({ users })
setUserButtonPins(() => users.gpioPins().map((g) => ({ pin: g.pin, by: `MuPiBox (button of user ${g.name})` })))
registerUserRoutes(
  app,
  users,
  { session: requireSession, csrf: requireCsrf, local: localOnly },
  {
    taken: async () => {
      const own = users.state().users.flatMap((u) => (u.gpio ? [u.gpio] : []))
      const t = await takenForUsers(getMupiboxConfigSync() as unknown as Record<string, unknown> | undefined, own)
      return { pins: t.gpio, blind: t.blind }
    },
    changed: () => void userButtons.sync(),
  },
)
void userButtons.sync()
setInterval(() => void userButtons.sync(), 30_000).unref()
process.once('exit', () => userButtons.kill())

// The library a request is for (the app edits the library of a user who is not in place - users.ts): ?user=<id>, none
// or the one in place = data.json in place under the library's lock; another = his data.json under a lock of his own
// (a switch of the user takes it too). null: no such user.
interface LibraryTarget {
  dataFile: string
  lock: string
  current: boolean
}
function libraryOf(req: express.Request): LibraryTarget | null {
  // (named twice - ?user=a&user=b: no user)
  if (req.query?.user !== undefined && typeof req.query.user !== 'string') return null
  const raw = typeof req.query?.user === 'string' ? req.query.user : ''
  const f = userFiles.read()
  // (a switch not finished - cut off, or its end failed: whose files are where is not sure; no change of a library now,
  // one into the coming user's empty folder was put over his library when it ended)
  if (raw && f.switching) return null
  if (!raw || raw === f.current) return { dataFile, lock: dataLock, current: true }
  if (!f.users.some((u) => u.id === raw)) return null
  return { dataFile: path.join(userFiles.userDir(raw), 'library', 'data.json'), lock: userLibraryLock(raw), current: false }
}
// Several users on and at least two: what the app tells apart per user (its chooser, the albums each one sees) - with
// one user left the box is as one without users, nothing hidden for him alone stays hidden
function usersShownApart(): boolean {
  const f = userFiles.read()
  return f.enabled && f.users.length >= 2
}

// (another user's library may have no data.json yet - a new user: an empty one)
function readLibraryFile(lib: LibraryTarget, done: (error: Error | null, data: unknown) => void): void {
  jsonfile.readFile(lib.dataFile, (error, data) => {
    if (error && !lib.current && (error as NodeJS.ErrnoException).code === 'ENOENT') {
      fs.mkdirSync(path.dirname(lib.dataFile), { recursive: true })
      done(null, [])
      return
    }
    done(error, data)
  })
}

// The theme the config names, as the display's link (after a switch of the user - his theme; see /api/app/theme)
async function applyThemeOfConfig(): Promise<void> {
  const cfg = (await readJsonFile(mupiboxConfigPath)) as { mupibox?: { theme?: unknown } }
  const theme = typeof cfg.mupibox?.theme === 'string' ? cfg.mupibox.theme : ''
  const target = `/home/dietpi/MuPiBox/themes/${theme}.css`
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(theme) || !fs.existsSync(target)) return
  const link = `${WWW_DIR}/active_theme.css`
  if ((await fs.promises.readlink(link).catch(() => '')) === target) return
  await fs.promises.rm(`${link}.new`, { force: true })
  await fs.promises.symlink(target, `${link}.new`)
  await fs.promises.rename(`${link}.new`, link)
}

// Whether the box has no internet right now (network.json, written every minute by get_network.sh)
let offlineCheck = { at: 0, offline: false }
function boxOffline(): boolean {
  if (Date.now() - offlineCheck.at < 10_000) return offlineCheck.offline
  let offline = false
  try {
    offline = (JSON.parse(fs.readFileSync(networkFile, 'utf8')) as { onlinestate?: string }).onlinestate === 'offline'
  } catch {
    offline = false
  }
  offlineCheck = { at: Date.now(), offline }
  return offline
}

// Without internet a podcast with episodes on the card shows those only (the others cannot play); null: as it is
async function offlineFeedView(feed: string, cached: Buffer): Promise<unknown | null> {
  if (!boxOffline()) return null
  const files = await podcastOffline.list(feed)
  if (Object.keys(files).length === 0) return null
  const parsed = JSON.parse(cached.toString('utf8'))
  const raw = parsed?.rss?.channel?.item
  const items = (Array.isArray(raw) ? raw : raw ? [raw] : []) as any[]
  parsed.rss.channel.item = items.filter((it) => files[episodeKey(String(it?.enclosure?._attributes?.url ?? ''))])
  // (only the episodes on the card - the chosen ones already: readers do not apply a choice of episodes again)
  parsed.rss._offline = true
  return parsed
}

// The length of an episode as its feed gives it (itunes:duration), for the player: mplayer only estimates the length
// of an MP3 with a changing bitrate, and an episode counted as heard too early, or a broken connection was not seen as
// one. From the cached feeds, looked through at most every 10 minutes.
let feedDurations: { at: number; byKey: Map<string, number> } | null = null
function durationSeconds(text: string | undefined): number {
  if (!text) return 0
  const parts = text.trim().split(':').map(Number)
  if (parts.some((n) => !Number.isFinite(n))) return 0
  return parts.reduce((sum, n) => sum * 60 + n, 0)
}
app.get('/api/rssfeed/episode-duration', async (req, res) => {
  const url = typeof req.query.url === 'string' ? req.query.url : ''
  if (!url) {
    res.status(400).json({ error: 'url missing' })
    return
  }
  if (!feedDurations || Date.now() - feedDurations.at > 10 * 60 * 1000) {
    const byKey = new Map<string, number>()
    for (const name of await readdir(rssCacheDataDir).catch(() => [] as string[])) {
      if (!name.endsWith('.json')) continue
      try {
        const raw = JSON.parse(await readFile(path.join(rssCacheDataDir, name), 'utf8'))?.rss?.channel?.item
        for (const it of (Array.isArray(raw) ? raw : raw ? [raw] : []) as any[]) {
          const u = it?.enclosure?._attributes?.url
          const seconds = durationSeconds(extractRssText(it?.['itunes:duration']))
          if (typeof u === 'string' && seconds > 0) byKey.set(episodeKey(u), seconds)
        }
      } catch {
        // a cache file being written: next time
      }
    }
    feedDurations = { at: Date.now(), byKey }
  }
  res.json({ seconds: feedDurations.byKey.get(episodeKey(url)) ?? 0 })
})

// A cached feed read and parsed - one read at a time per file as it is now (the list in the player, its counter and a skip
// ask at once). (By its size and time too: a read begun before the refresh replaced the file gave the old episodes, kept
// under the new file's stat until the next refresh.)
const feedReads = new Map<string, Promise<unknown | undefined>>()
function readFeedFile(file: string, info: { mtimeMs: number; size: number }): Promise<unknown | undefined> {
  const key = `${info.mtimeMs}|${info.size}|${file}`
  const running = feedReads.get(key)
  if (running) return running
  const read = readFile(file, 'utf8')
    .then((text) => JSON.parse(text) as unknown)
    .catch(() => undefined) // (being written: the next time)
    .finally(() => feedReads.delete(key))
  feedReads.set(key, read)
  return read
}

// A cached feed, parsed once while its file stays the same: a skip, the list in the player and its counter ask often,
// and a feed of thousands of episodes takes a while to parse on a Pi. Only the last few are kept - a parsed feed of
// thousands of episodes is many MB, too much to keep dozens of on a Pi 3 (the search for an episode's feed uses the small
// index below).
const parsedFeeds = new Map<string, { mtimeMs: number; size: number; feed: unknown }>()
async function parsedFeed(file: string): Promise<unknown | undefined> {
  const info = await stat(file).catch(() => undefined)
  if (!info) return undefined
  const hit = parsedFeeds.get(file)
  if (hit && hit.mtimeMs === info.mtimeMs && hit.size === info.size) return hit.feed
  const feed = await readFeedFile(file, info)
  if (feed === undefined) return undefined
  parsedFeeds.delete(file)
  parsedFeeds.set(file, { mtimeMs: info.mtimeMs, size: info.size, feed })
  while (parsedFeeds.size > 3) parsedFeeds.delete(parsedFeeds.keys().next().value as string)
  return feed
}

// Which episodes a cached feed has, and its title: small, kept for every feed while its file stays the same - the search
// for the feed of an episode goes through all podcasts of the library (more than the parsed feeds kept above)
const feedIndex = new Map<string, { mtimeMs: number; size: number; keys: Set<string>; title?: string }>()
async function feedIndexOf(file: string): Promise<{ keys: Set<string>; title?: string } | undefined> {
  const info = await stat(file).catch(() => undefined)
  if (!info) {
    feedIndex.delete(file)
    return undefined
  }
  const hit = feedIndex.get(file)
  if (hit && hit.mtimeMs === info.mtimeMs && hit.size === info.size) return hit
  // (read for its index only - not kept parsed: the search goes through every podcast of the library)
  const kept = parsedFeeds.get(file)
  const feed = kept && kept.mtimeMs === info.mtimeMs && kept.size === info.size ? kept.feed : await readFeedFile(file, info)
  if (!feed) return undefined
  const { channel, items } = feedItems(feed)
  const url = (item: Record<string, unknown>) => String((item.enclosure as { _attributes?: { url?: unknown } } | undefined)?._attributes?.url ?? '')
  const index = { mtimeMs: info.mtimeMs, size: info.size, keys: new Set(items.map((item) => episodeKey(url(item)))), title: extractRssText(channel?.title) || undefined }
  feedIndex.set(file, index)
  return index
}

/**
 * The episodes of the podcast tile an episode belongs to, in the order of its list on the display (episode-neighbour.ts):
 * the library entry whose cached feed has the episode - with several (the same feed on two tiles) the one of `tile`
 * (the key the start named). Without internet only the episodes on the SD card, as the display lists them then. Not in
 * the library (started from the app's search): all of its feed, the newest first.
 */
async function podcastTileEpisodes(url: string, tile: string): Promise<Located | null> {
  let entries: (PodcastEntry & Record<string, unknown>)[] = []
  try {
    const data = JSON.parse(await readFile(dataFile, 'utf8')) as unknown
    if (Array.isArray(data)) entries = data.filter((e) => e?.type === 'rss' && typeof e.id === 'string' && e.id !== '')
  } catch {
    // (being written: as if not in the library)
  }
  const wanted = episodeKey(url)
  // (the entries that can be the tile first - its key without the feed's title, or one that needs it: after a restart of
  // the box every feed looked at is read once, a long while on a Pi 3 with many podcasts)
  if (tile) {
    const maybeMine = (e: Record<string, unknown>) => {
      const key = tileKeyOfRow(e)
      return key === null || key === tile
    }
    entries = [...entries.filter(maybeMine), ...entries.filter((e) => !maybeMine(e))]
  }
  let chosen: { entry: PodcastEntry & Record<string, unknown>; file: string } | undefined
  for (const entry of entries) {
    const file = rssCacheFilePath(rssCacheKeyFor(entry.id as string))
    const index = await feedIndexOf(file)
    if (!index?.keys.has(wanted)) continue
    const mine = tile !== '' && tileKeyOfRow(entry, index.title) === tile
    if (!chosen || mine) chosen = { entry, file }
    if (!tile || mine) break
  }
  const feed = chosen ? await parsedFeed(chosen.file) : undefined
  if (chosen && feed) {
    let onCard: Set<string> | undefined
    if (boxOffline()) {
      const files = await podcastOffline.list(chosen.entry.id as string)
      if (Object.keys(files).length > 0) onCard = new Set(Object.keys(files))
    }
    return locateIn(feed, url, chosen.entry, onCard)
  }
  for (const name of await readdir(rssCacheDataDir).catch(() => [] as string[])) {
    if (!name.endsWith('.json')) continue
    const file = path.join(rssCacheDataDir, name)
    if (!(await feedIndexOf(file))?.keys.has(wanted)) continue
    const other = await parsedFeed(file)
    const found = other ? locateIn(other, url) : null
    if (found) return found
  }
  return null
}

const queryText = (value: unknown, max = 2000): string => (typeof value === 'string' && value.length <= max ? value : '')

// The episode next to the one that plays - for "next" (dir=next, steps places further) and "previous" at a podcast,
// asked by the player. { found: false } when no feed has it. (older/newer: the first names, the list being newest first)
app.get('/api/rssfeed/neighbour', async (req, res) => {
  const url = queryText(req.query.url)
  const dir = req.query.dir === 'next' || req.query.dir === 'older' ? 1 : req.query.dir === 'previous' || req.query.dir === 'newer' ? -1 : 0
  const steps = Math.max(1, Math.min(50, Math.floor(Number(req.query.steps) || 1)))
  if (!url || !dir) {
    res.status(400).json({ error: 'url or dir missing' })
    return
  }
  const located = await podcastTileEpisodes(url, queryText(req.query.tile, 400))
  const found = located ? neighbourOf(located, dir * steps) : null
  res.json(found ? { found: true, ...found } : { found: false })
})

// The episodes of the podcast tile the episode belongs to (as its list on the display), for the list in the display's
// player and its counter - at most 300 around the one that plays
app.get('/api/rssfeed/episodes', async (req, res) => {
  const url = queryText(req.query.url)
  if (!url) {
    res.status(400).json({ error: 'url missing' })
    return
  }
  const located = await podcastTileEpisodes(url, queryText(req.query.tile, 400))
  res.json(located ? { found: true, ...listOf(located) } : { found: false })
})

// "New" and how far heard at a podcast's episodes (episode-state.ts)
const episodeState = new EpisodeState(LIBRARY_DIR, () =>
  episodeStateSettings(getMupiboxConfigSync()?.mupibox as Record<string, unknown> | undefined),
)

// What of the library was started or heard to its end (heard.ts, 5.1): the player tells it, the display shows ticks at
// the covers of the list. The first time, what "Weiterhören" holds counts as started.
const heardStore = new HeardStore(LIBRARY_DIR, () => {
  try {
    const list = JSON.parse(fs.readFileSync(resumeFile, 'utf8'))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
})

// the display: every tick (none when the parents switched them off)
app.get('/api/heard', (_req, res) => {
  res.setHeader('Cache-Control', 'no-store')
  const { enabled } = heardSettings(getMupiboxConfigSync()?.mupibox as Record<string, unknown> | undefined)
  // ("played" in Jellyfin as ticks too - at most every 10 minutes, see jellyfin/media.ts syncTicks)
  if (enabled)
    jellyfinMedia.syncTicks(() => {
      try {
        const rows = JSON.parse(fs.readFileSync(dataFile, 'utf8')) as Record<string, unknown>[]
        return rows.filter((r) => r?.type === 'jellyfin' && !r.isResume).map((r) => ({ kind: String(r.jellyfinKind ?? 'album'), id: String(r.id ?? '') }))
      } catch {
        return []
      }
    })
  // ("heard through" in Audible the same - see audible/media.ts syncTicks)
  if (enabled)
    audibleMedia.syncTicks(() => {
      try {
        const rows = JSON.parse(fs.readFileSync(dataFile, 'utf8')) as Record<string, unknown>[]
        return rows.filter((r) => r?.type === 'audible' && !r.isResume).map((r) => ({ kind: r.audibleKind === 'series' ? 'series' : 'book', id: String(r.id ?? '') }))
      } catch {
        return []
      }
    })
  res.json({ enabled, items: enabled ? heardStore.all() : {} })
})

// the player: {key, state: started|finished} - a minute of it played, its end reached
app.post('/api/heard/note', (req, res) => {
  const key = typeof req.body?.key === 'string' ? req.body.key : ''
  const state = req.body?.state
  if (!HEARD_KEY.test(key) || (state !== 'started' && state !== 'finished')) {
    res.status(400).json({ error: 'invalid' })
    return
  }
  res.json({ changed: heardStore.note(key, state) })
})

app.get('/api/rssfeed/cached', async (req, res) => {
  const rssUrl = req.query.url
  if (typeof rssUrl !== 'string') {
    res.status(400).send('Given url is not a string.')
    return
  }

  const cacheKey = rssCacheKeyFor(rssUrl)
  const cacheFile = rssCacheFilePath(cacheKey)

  if (fs.existsSync(cacheFile)) {
    try {
      // (with each episode's state for the display: new, how far heard - see episode-state.ts)
      let cached = await readFile(cacheFile)
      // A refresh that is due: waited for a moment (rssDueWaitMs), so that what is answered is the feed as it is now.
      // Slower than that: the copy is answered and the refresh goes on in the background for next time.
      const due = Date.now() - (rssLastRefresh.get(cacheKey) ?? 0) > rssRefreshIntervalMs
      if (due && !rssRefreshing.has(cacheKey)) {
        rssRefreshing.add(cacheKey)
        rssLastRefresh.set(cacheKey, Date.now())
        const refresh = refreshRssCache(rssUrl, cacheKey)
        refresh
          .catch((error) => {
            console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Background RSS refresh failed: ${error}`)
          })
          .finally(() => rssRefreshing.delete(cacheKey))
        const fresh = await Promise.race([refresh.catch(() => null), new Promise<null>((resolve) => setTimeout(() => resolve(null), rssDueWaitMs))])
        if (fresh) cached = Buffer.from(JSON.stringify(fresh), 'utf8')
      }
      // (with each episode's state for the display: new, how far heard - see episode-state.ts)
      const offlineView = await offlineFeedView(rssUrl, cached)
      res.json(episodeState.annotateFeed(rssUrl, offlineView ?? JSON.parse(cached.toString('utf8'))))
      return
    } catch (error) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to read cached RSS feed: ${error}`)
      // Fall through to a synchronous fetch below.
    }
  }

  // No usable cache yet - fetch synchronously so there is something to show. A large or slow feed that takes
  // longer than rssFetchTimeoutMs goes on in the background and is there at the next visit (it never came before:
  // every visit gave up after the same 5 s).
  try {
    const refresh = refreshRssCache(rssUrl, cacheKey)
    refresh.then(
      () => rssLastFailure.delete(cacheKey),
      async (error) => {
        const failure = await feedFailureFor(error, rssUrl)
        // (a few hundred at most - the oldest goes first)
        if (rssLastFailure.size >= 200 && !rssLastFailure.has(cacheKey)) rssLastFailure.delete(rssLastFailure.keys().next().value as string)
        rssLastFailure.set(cacheKey, failure)
      },
    )
    const feed = await Promise.race([refresh, new Promise((resolve) => setTimeout(() => resolve(null), rssFetchTimeoutMs))])
    // (a copy: the feed object is the cache's, written again when its cover arrives)
    // (not there yet: why it failed the last time - a server that never answers was "still loading" at every visit)
    res.json(feed ? episodeState.annotateFeed(rssUrl, JSON.parse(JSON.stringify(feed))) : emptyRssFeed(rssLastFailure.get(cacheKey) ?? 'slow'))
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] RSS fetch failed: ${error}`)
    // Respond with a valid-but-empty feed rather than an HTTP error: the frontend
    // merges every podcast's feed into one Observable with no per-item error
    // handling, so a single unreachable/slow feed would otherwise blank the whole
    // category listing instead of just this one tile. (_error: why, for the app)
    res.json(emptyRssFeed(await feedFailureFor(error, rssUrl)))
  }
})

const imageContentTypes: Record<string, string> = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.png': 'image/png',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
}

// On-demand image cache/proxy for per-episode podcast covers. Podcasts can have a
// distinct cover per episode (hundreds of them for long-running shows), so we don't
// pre-download all of them - each is fetched and cached the first time it's actually
// requested (i.e. when the episode scrolls into view on the frontend, thanks to lazy
// loading there), and served straight from disk on every request after that.
// Served as a plain buffer (not res.sendFile) since sendFile's internal file
// resolution intermittently reported a freshly-written, verified-to-exist file as
// not found on this device.
// Episode pictures come from slow CDNs and are often 2 MB each. They are fetched at most
// rssImageParallel at a time (a list of 150 episodes must not open 150 downloads at once),
// fetched only once per picture, and handed to the kiosk as small thumbnails (see above).
const rssImageParallel = 3
const rssImageTimeoutMs = 45000

// Downloads wait in line. Whoever is looking at the list is served first: a picture that
// somebody is waiting for goes before the ones prepared in the background, and among those the
// newest request goes first (that is where the user has just scrolled to - the older requests
// are for covers that were scrolled past). Requests whose browser has already given up are dropped.
interface RssImageJob {
  url: string
  file: string
  priority: number // 1 = a browser is waiting, 0 = background preparation
  seq: number
  watchers: (() => boolean)[] // still interested? (one per waiting browser)
  started: boolean
  promise: Promise<string | undefined>
  start: () => void
}
let rssImageRunning = 0
let rssImageSeq = 0
const rssImageQueue: RssImageJob[] = []
const rssImageJobs = new Map<string, RssImageJob>()

function rssImageLocalFile(imageUrl: string): { file: string; extension: string } | undefined {
  try {
    const key = rssCacheKeyFor(imageUrl)
    // Only image extensions: the folder is served statically, and the URL's extension (.html,
    // .svg, ...) decided how the stored file was delivered.
    const urlExtension = path.extname(new URL(imageUrl).pathname).split('?')[0].toLowerCase()
    const extension = ['.jpg', '.jpeg', '.png', '.gif', '.webp'].includes(urlExtension) ? urlExtension : '.jpg'
    return { file: path.join(rssCoverDir, `${key}${extension}`), extension }
  } catch {
    return undefined
  }
}

function rssImageJobWanted(job: RssImageJob): boolean {
  return job.priority === 0 || job.watchers.some((stillWaiting) => stillWaiting())
}

function runNextRssImage(): void {
  while (rssImageRunning < rssImageParallel && rssImageQueue.length > 0) {
    // Highest priority first, then the newest request.
    let best = 0
    for (let i = 1; i < rssImageQueue.length; i++) {
      const a = rssImageQueue[i]
      const b = rssImageQueue[best]
      if (a.priority > b.priority || (a.priority === b.priority && a.seq > b.seq)) {
        best = i
      }
    }
    const [job] = rssImageQueue.splice(best, 1)
    if (rssImageJobWanted(job)) {
      rssImageRunning++
      job.started = true
      job.start()
    } else {
      rssImageJobs.delete(job.file)
      job.start = () => undefined
      cancelRssImageJob(job)
    }
  }
}

const cancelledRssImages = new WeakSet<RssImageJob>()
function cancelRssImageJob(job: RssImageJob): void {
  cancelledRssImages.add(job)
  ;(job as RssImageJob & { cancel?: () => void }).cancel?.()
}

// Returns the local copy of a remote picture, downloading it first if needed.
// `stillWaiting` tells whether the requesting browser is still there; without it the
// request is a background preparation.
function ensureRssImage(imageUrl: string, stillWaiting?: () => boolean): Promise<string | undefined> {
  // Same guard as /api/rssfeed. Both entry points reach here with a URL the
  // box did not choose: the /api/rssfeed/image query parameter, and the
  // itunes:image hrefs out of a podcast feed (warmRssEpisodeCovers) — so a
  // prepared feed could drive internal requests with no user interaction at
  // all. Rejecting here covers both callers.
  const checked = checkRemoteUrl(imageUrl)
  if ('error' in checked) {
    console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] refused RSS image URL (${checked.error}): ${imageUrl}`)
    return Promise.resolve(undefined)
  }

  const local = rssImageLocalFile(imageUrl)
  if (!local) {
    return Promise.resolve(undefined)
  }
  if (fs.existsSync(local.file)) {
    return Promise.resolve(local.file)
  }
  const existing = rssImageJobs.get(local.file)
  if (existing) {
    if (stillWaiting) {
      existing.watchers.push(stillWaiting)
      if (!existing.started) {
        existing.priority = 1
        existing.seq = ++rssImageSeq
      }
    }
    return existing.promise
  }

  const job = {
    url: imageUrl,
    file: local.file,
    priority: stillWaiting ? 1 : 0,
    seq: ++rssImageSeq,
    watchers: stillWaiting ? [stillWaiting] : [],
    started: false,
  } as RssImageJob
  job.promise = new Promise<string | undefined>((resolve) => {
    ;(job as RssImageJob & { cancel?: () => void }).cancel = () => resolve(undefined)
    job.start = () => {
      void (async () => {
        try {
          // Checked on every redirect hop after DNS resolution, capped while streaming (the
          // advertised size is rejected first), and only real images are stored.
          const { body: buffer } = await fetchRemote(imageUrl, {
            maxBytes: RSS_IMAGE_MAX_BYTES,
            timeoutMs: rssImageTimeoutMs,
          })
          if (!imageExtensionOf(buffer)) {
            throw new Error('not a JPEG/PNG/GIF/WebP image')
          }
          await mkdir(rssCoverDir, { recursive: true })
          const temp = `${local.file}.${process.pid}.tmp`
          await writeFile(temp, buffer)
          await rename(temp, local.file)
          resolve(local.file)
        } catch (error) {
          console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to proxy/cache RSS episode image ${imageUrl}: ${error}`)
          resolve(undefined)
        } finally {
          rssImageRunning--
          rssImageJobs.delete(local.file)
          runNextRssImage()
        }
      })()
    }
  })
  rssImageJobs.set(local.file, job)
  rssImageQueue.push(job)
  runNextRssImage()
  return job.promise
}

async function sendRssImage(res: express.Response, file: string, thumbSize: number | undefined): Promise<void> {
  if (thumbSize && isThumbnailable(file)) {
    const info = await stat(file)
    const thumb = await getThumbnail(file, thumbSize, `rss|${file}|${info.size}`)
    if (thumb) {
      await sendThumbnail(res, thumb)
      return
    }
  }
  const contentType = imageContentTypes[path.extname(file).toLowerCase()] ?? 'image/jpeg'
  res.set('Cache-Control', 'public, max-age=604800').type(contentType).send(await readFile(file))
}

// `url`: a remote picture (fetched and cached on first use); `local`: a picture that already
// is in the cover cache (channel covers). `w`: ask for a thumbnail of at most that size.
// A picture uploaded in the app (Bibliothek > Cover: http://<box>/cover/<name>) given as the cover of a radio station:
// its address is the box itself, which the box never fetches (checkRemoteUrl) - the display showed the default picture
// (reported by boing86). It is taken from the cover folder instead; only that folder, only a plain file name.
const customCoverDir = '/home/dietpi/MuPiBox/media/cover'
function ownCoverFile(raw: string): string | undefined {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return undefined
  }
  const m = url.pathname.match(/^\/cover\/([^/]+)$/)
  if (!m) return undefined
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  const configured = String((getMupiboxConfigSync()?.mupibox as { host?: string } | undefined)?.host ?? '').toLowerCase()
  const names = new Set(['localhost', '127.0.0.1', '::1', os.hostname().toLowerCase(), `${os.hostname().toLowerCase()}.local`])
  if (configured) {
    names.add(configured)
    names.add(configured.endsWith('.local') ? configured.slice(0, -6) : `${configured}.local`)
  }
  for (const list of Object.values(os.networkInterfaces())) for (const a of list ?? []) names.add(a.address.toLowerCase())
  if (!names.has(host)) return undefined
  let name: string
  try {
    name = decodeURIComponent(m[1])
  } catch {
    return undefined
  }
  if (name !== path.basename(name) || name.startsWith('.')) return undefined
  const file = path.join(customCoverDir, name)
  return fs.existsSync(file) ? file : undefined
}

app.get('/api/rssfeed/image', async (req, res) => {
  // A picture is an <img> of the app, never a page of its own. When the browser asks for it as a page (a cover that was
  // dragged and dropped on the display's page, seen on a box) the display would show only the picture, without any button,
  // until the kiosk was restarted: send it back to the start page instead.
  if (req.get('sec-fetch-dest') === 'document') {
    res.redirect(302, '/')
    return
  }
  const thumbSize = parseThumbSize(req.query.w)
  let file: string | undefined
  const own = typeof req.query.url === 'string' ? ownCoverFile(req.query.url) : undefined

  if (own) {
    file = own
  } else if (typeof req.query.local === 'string') {
    const name = path.basename(req.query.local)
    file = path.join(rssCoverDir, name)
    if (!fs.existsSync(file)) {
      res.status(404).send('Not found')
      return
    }
  } else if (typeof req.query.url === 'string') {
    let clientGone = false
    res.on('close', () => {
      clientGone = !res.writableEnded
    })
    file = await ensureRssImage(req.query.url, () => !clientGone)
    if (!file) {
      res.status(502).send('Failed to fetch image.')
      return
    }
  } else {
    res.status(400).send('Given url is not a string.')
    return
  }

  try {
    await sendRssImage(res, file, thumbSize)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to send RSS image ${file}: ${error}`)
    res.status(500).send('Failed to read image.')
  }
})

// A podcast's own picture (the channel cover the box shows on its tile), for the app's library: from the feed as
// the box has cached it - no feed is fetched here, a podcast the box never opened has none yet (404).
app.get('/api/rssfeed/cover', async (req, res) => {
  if (typeof req.query.url !== 'string') {
    res.status(400).send('Given url is not a string.')
    return
  }
  let address: string | undefined
  try {
    const feed = JSON.parse(await readFile(rssCacheFilePath(rssCacheKeyFor(req.query.url)), 'utf8'))
    address = extractRssText(feed?.rss?.channel?.image?.url)
  } catch {
    // not cached (yet)
  }
  let file: string | undefined
  if (address?.startsWith(`${rssCoverPublicBase}/`)) {
    const local = path.join(rssCoverDir, path.basename(address))
    if (fs.existsSync(local)) file = local
  } else if (address && /^https?:\/\//i.test(address)) {
    file = await ensureRssImage(address)
  }
  if (!file) {
    res.status(404).send('Not found')
    return
  }
  try {
    await sendRssImage(res, file, parseThumbSize(req.query.w))
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to send RSS cover ${file}: ${error}`)
    res.status(500).send('Failed to read image.')
  }
})

// The newest episodes are what gets opened first: fetch their pictures ahead of time.
async function warmRssEpisodeCovers(feed: any, count: number): Promise<void> {
  const items = feed?.rss?.channel?.item
  if (!Array.isArray(items)) {
    return
  }
  for (const item of items.slice(0, count)) {
    const href = item?.['itunes:image']?._attributes?.href
    if (typeof href !== 'string') {
      continue
    }
    const file = await ensureRssImage(href)
    if (file && isThumbnailable(file)) {
      try {
        const info = await stat(file)
        await getThumbnail(file, 400, `rss|${file}|${info.size}`)
      } catch {
        // Nothing to warm.
      }
    }
  }
}

// The pictures of a podcast on the box: its channel cover (a file named by the feed's key, see downloadRssCover) and the
// pictures of its episodes (named by their address, see rssImageLocalFile) - the episodes found in the feed as the box
// has cached it.
async function rssPictureFiles(feedUrl: string): Promise<string[]> {
  const cacheKey = rssCacheKeyFor(feedUrl)
  const files = new Set<string>()
  try {
    for (const name of await readdir(rssCoverDir)) {
      if (name.startsWith(`${cacheKey}.`)) files.add(path.join(rssCoverDir, name))
    }
  } catch {
    // no cover folder yet
  }
  try {
    const feed = JSON.parse(await readFile(rssCacheFilePath(cacheKey), 'utf8'))
    const items = feed?.rss?.channel?.item
    for (const item of Array.isArray(items) ? items : items ? [items] : []) {
      const href = item?.['itunes:image']?._attributes?.href
      const local = typeof href === 'string' ? rssImageLocalFile(href) : undefined
      if (local) files.add(local.file)
    }
  } catch {
    // the feed was never cached: only the channel cover (found above) is there
  }
  return [...files]
}

/**
 * Every user's library (several users, users.ts): the one in place and those of the others in their folders, read while
 * no switch moves them (a user without a library yet: an empty one). null: one is not readable now - being written,
 * broken, a switch cut off: whatever would be deleted on that basis stays.
 */
async function allLibraries(): Promise<unknown[][] | null> {
  return users.hold(async () => {
    const f = userFiles.read()
    // (a restore under way: the libraries of before are aside, the backup's not whole yet - a library made empty by a
    // script meanwhile took every kept podcast episode with it)
    if (f.switching || isRestoreRunning() || userFiles.restoreHeld()) return null
    const others = f.users.filter((u) => u.id !== f.current).map((u) => path.join(userFiles.userDir(u.id), 'library', 'data.json'))
    const out: unknown[][] = []
    for (const file of [dataFile, ...others]) {
      try {
        const data = JSON.parse(await readFile(file, 'utf8')) as unknown
        if (!Array.isArray(data)) return null
        out.push(data)
      } catch (error) {
        if (file !== dataFile && (error as NodeJS.ErrnoException).code === 'ENOENT') out.push([])
        else return null
      }
    }
    return out
  })
}

// A podcast was taken out of a library: its pictures go with it - the cover folder kept one file for every picture
// ever shown, for ever, and so did the small copies of them (thumbs). The same podcast twice in a library, or in the
// library of another user, keeps them. (The feed itself stays in the cache; episodes kept on the SD card are not touched.)
async function removeRssPictures(removed: unknown): Promise<void> {
  const entry = removed as { type?: unknown; id?: unknown } | undefined
  if (entry?.type !== 'rss' || typeof entry.id !== 'string' || !entry.id) return
  // (read after the library was written: without the podcast taken out)
  const libraries = await allLibraries()
  if (!libraries) return
  const otherFeeds = libraries
    .flat()
    .filter((e) => (e as { type?: unknown } | undefined)?.type === 'rss')
    .map((e) => (e as { id?: unknown }).id)
    .filter((id): id is string => typeof id === 'string' && id !== '')
  if (otherFeeds.includes(entry.id)) return
  // (the episodes' pictures are named by their address, not by their podcast: one another podcast still shows - the
  // same feed under http and https, two podcasts of one maker - stays)
  const stillUsed = new Set<string>()
  for (const other of otherFeeds) for (const file of await rssPictureFiles(other)) stillUsed.add(file)
  // (added again right away, its feed is fetched anew at the next request: the cover comes back at once, not after the
  // refresh interval - the kept feed still points at the pictures deleted here)
  const cacheKey = rssCacheKeyFor(entry.id)
  rssLastRefresh.delete(cacheKey)
  rssValidators.delete(cacheKey)
  let gone = 0
  let thumbNames: Set<string> | undefined
  for (const file of await rssPictureFiles(entry.id)) {
    if (stillUsed.has(file)) continue
    let size: number
    try {
      size = (await stat(file)).size
    } catch {
      continue // not there (any more)
    }
    await rm(file, { force: true })
    gone++
    // The small copies are named by a hash with the size asked for in it (see getThumbnail / sendRssImage): all sizes
    // the box hands out (64 to 800 px) are tried.
    thumbNames ??= new Set(await readdir(thumbDir).catch(() => [] as string[]))
    for (let px = 64; px <= 800; px++) {
      const name = `${crypto.createHash('sha1').update(`rss|${file}|${size}|${px}`).digest('hex')}.jpg`
      if (thumbNames.has(name)) await rm(path.join(thumbDir, name), { force: true })
    }
  }
  // (not the feed's address: a private feed has its key in it)
  if (gone) console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Podcast removed: ${gone} cover file(s) deleted (feed ${cacheKey})`)
}

app.get('/api/data', (req, res) => {
  // (?user=: the library of another user than the one in place, as it is - users.ts)
  const lib = libraryOf(req)
  if (!lib) {
    res.status(404).json({ error: 'no such user' })
    return
  }
  if (!lib.current) {
    readLibraryFile(lib, (error, data) => (error ? res.status(503).json({ error: 'library_not_readable' }) : res.json(data)))
    return
  }
  // Mirror /api/resume: when active_data.json is missing the frontend would
  // otherwise hang on its loading spinner, because the previous code's missing
  // else-branch never sent a response. Only a box without a library is an empty list: a library that cannot be read
  // answered [] too, and the display took that for an emptied library (see homeListIsCurrent there).
  if (!fs.existsSync(activedataFile) && !fs.existsSync(dataFile)) {
    res.json([])
    return
  }
  jsonfile.readFile(activedataFile, (error, data) => {
    if (error) {
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error /api/data read active_data.json`)
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${error}`)
      res.status(503).json({ error: 'library_not_readable' })
    } else {
      res.json(data)
    }
  })
})

// The boot screen of this start (bootscreen_update.sh / splash_screen.sh, with the box name): the display shows it
// until its start page is ready (index.html), so there is no black and white between boot screen and display.
app.get('/api/bootscreen/current-splash', (_req, res) => {
  const dir = '/home/dietpi/MuPiBox/sysmedia/images/bootscreen'
  let scene = ''
  try {
    scene = fs.readFileSync(`${dir}/current`, 'utf8').trim()
  } catch {
    // none yet
  }
  const file = /^[a-z0-9-]+$/.test(scene) ? `${dir}/splash-${scene}.png` : '/home/dietpi/MuPiBox/sysmedia/bootscreens/prerendered/en/splash-karte.png'
  res.setHeader('Cache-Control', 'no-store')
  res.sendFile(file, (err) => {
    if (err && !res.headersSent) res.status(404).end()
  })
})

// Changes whenever files were added to the local media folders from the web app (upload): the display then reads
// its lists again. Apart from data.json's version, which also stands for the kept lists of the home page (their
// Spotify part would be looked up again for nothing).
let localLibraryVersion = Date.now()

// The newest write of any podcast feed cache (a refresh that found a new episode or changed one writes the file). Part of the
// data version: the display keeps the resolved entries of a category - the episodes of every podcast among them - for hours,
// and without this a new episode stayed missing until that list was made again (it is made when the version changes).
// From the files' times, not a counter: the same after a restart of the server.
function rssCacheStamp(): number {
  let newest = 0
  try {
    for (const name of fs.readdirSync(rssCacheDataDir)) {
      if (!name.endsWith('.json')) continue
      try {
        newest = Math.max(newest, Math.floor(fs.statSync(path.join(rssCacheDataDir, name)).mtimeMs))
      } catch {
        // gone meanwhile
      }
    }
  } catch {
    // no cache yet
  }
  return newest
}

app.get('/api/data-version', (req, res) => {
  // Cheap change-token for the box frontend's library-change poll (Phase 17g).
  // activedataFile is a symlink to data.json (or offline_data.json) reconciled
  // by check_network.sh; statSync follows it. mtime+size flips whenever the
  // Smart-Sync rewrites the library, so the frontend can re-fetch /api/data
  // only when something actually changed — no full-list polling.
  // (tidal: TIDAL switched on in the app - off, the box leaves its entries out; part of the version, so the lists are
  // made again when it is switched)
  const cfg = getMupiboxConfigSync() as (Record<string, unknown> & { tidal?: { enabled?: unknown } }) | undefined
  const tidal = cfg?.tidal?.enabled === true
  // (Jellyfin the same: switched on and signed in - see jellyfin/settings.ts)
  const jf = jellyfinSettings(cfg)
  // (and its server answers: off or asleep, the display leaves the entries out until it is back - see jellyfin/media.ts)
  const jellyfin = jf.enabled && signedIn(jf) && jellyfinNow() !== null && jellyfinMedia.reachable()
  // (Audible: switched on, signed in and its server answers - no internet, the display leaves its entries out)
  const ab = audibleSettings(cfg)
  const audible = ab.enabled && audibleNow() !== null && audibleMedia.reachable()
  const flags = `${tidal ? 't' : 'n'}${jellyfin ? 'j' : 'n'}${audible ? 'a' : 'n'}`
  const nasTab = nasTabWanted(nasSettings(getMupiboxConfigSync()))
  // (?user=: the version of another user's library - the app's list of it)
  const lib = libraryOf(req)
  if (!lib) {
    res.status(404).json({ error: 'no such user' })
    return
  }
  try {
    const st = fs.statSync(lib && !lib.current ? lib.dataFile : activedataFile)
    res.json({ version: `${Math.floor(st.mtimeMs)}-${st.size}-${flags}-${rssCacheStamp()}`, local: String(localLibraryVersion), nasTab, tidal, jellyfin, audible })
  } catch {
    res.json({ version: `0-${flags}-${rssCacheStamp()}`, local: String(localLibraryVersion), nasTab, tidal, jellyfin, audible })
  }
})

app.get('/api/resume', (_req, res) => {
  // Mirror /api/data and /api/activeresume: callers always expect an array.
  // Until the first save resume.json doesn't exist (created on demand by
  // check_network.sh or by the first /api/addresume), and the previous 404
  // crashed callers that did `.length` / `.findIndex` on the response.
  if (!fs.existsSync(resumeFile)) {
    res.json([])
    return
  }
  tryReadFile(resumeFile)
    .then((data) => {
      if (Array.isArray(data)) backfillLastPlayedAt(data, Date.now())
      res.json(data)
    })
    .catch((error) => {
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error /api/resume read resume.json`)
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${error}`)
      res.json([])
    })
})

// Phase-X cover proxy. Frontend converts every i.scdn.co/image/<id> URL to
// /api/spotify/cover/<id>; we serve from the SD+RAM cache after first miss.
// imageId is validated as alphanumeric inside CoverCacheService -- any
// crafted path traversal attempt returns 400.
app.get('/api/spotify/cover/:imageId', async (req, res) => {
  const buf = await coverCacheService.get(req.params.imageId)
  if (!buf) {
    res.status(404).type('text/plain').send('cover not available')
    return
  }
  // Long max-age + immutable since Spotify image IDs are content-addressed:
  // a given imageId always resolves to the same bytes, so the browser can
  // cache aggressively. ETag echoes the imageId for conditional requests.
  res.set('Content-Type', 'image/jpeg')
  res.set('Cache-Control', 'public, max-age=31536000, immutable')
  res.set('ETag', `"${req.params.imageId}"`)
  res.send(buf)
})

// Online covers of NAS and local albums (online-covers.ts). The file names are sha1 hashes, checked in filePath().
app.get('/api/online-cover/:file', (req, res) => {
  const file = onlineCovers.filePath(req.params.file)
  if (!file) {
    res.status(400).type('text/plain').send('invalid name')
    return
  }
  // dotfiles: the cache lies below /home/dietpi/.mupibox, which sendFile refuses by default (404). Only a picture
  // may be kept by the browser: a cached "not found" would hide the cover for a day.
  res.sendFile(file, { dotfiles: 'allow', headers: { 'Cache-Control': 'public, max-age=86400' } }, (err) => {
    if (err && !res.headersSent) res.status(404).set('Cache-Control', 'no-store').type('text/plain').send('cover not available')
  })
})

// For the admin interface (Cover page): what was found, throw away a wrong one, look up the misses again.
//
// The library walk goes through every selected NAS folder (and, for online covers, the local library):
//  - NAS: it renews the folder index (see nasFolderFacts) bottom-up from the listings it reads anyway, makes the
//    thumbnail of every album's own cover (so a list of 200 albums shows its covers at once, from the SD), and
//  - asks for an online cover for albums without a picture (when switched on) - not only the albums shown.
// A few minutes after every start of the box and every 6 hours while it runs (the box is usually off at night).
// Reading ~3700 folders takes a few minutes; thumbnails and online lookups are only made for what is new or changed.
const onlineCoverScan = { running: false, folders: 0, finishedAt: 0 }

// A listing for the walk: one failed request (WiFi hiccup) marks the NAS offline for 30 s, and every folder after it
// failed at once - the first scan stopped after 164 of about 2100 folders. So: wait for that to pass, try 3 times.
async function listForWalk(
  folder: string,
  listFiles: (f: string) => Promise<NasFileEntry[]>,
): Promise<NasFileEntry[] | undefined> {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await listFiles(folder)
    } catch (error) {
      if (attempt === 3) {
        console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] library walk: cannot read ${folder}: ${error}`)
        return undefined
      }
      await new Promise((resolve) => setTimeout(resolve, Math.max(0, nasAccess.awayUntilMs - Date.now()) + 5000))
    }
  }
  return undefined
}

// One NAS folder and everything below it; returns the folder's facts (stored in the index).
async function nasIndexWalk(folder: string, version: string | undefined, depth: number, hidden: string[]): Promise<NasFolderFacts | undefined> {
  if (depth > 8 || nasIsHidden(normalizeNasPath(folder), hidden)) return undefined
  const files = await listForWalk(folder, nasListFiles)
  if (!files) return undefined
  onlineCoverScan.folders++
  const subfolders = nasRealSubfolders(files)
  const childFacts = new Map<string, NasFolderFacts>()
  for (const sub of subfolders) {
    const facts = await nasIndexWalk(sub.path, sub.version, depth + 1, hidden)
    if (facts) childFacts.set(sub.path, facts)
  }
  const audio = nasHasAudio(files)
  // as folderIsContainer(): with titles of its own only when a subfolder holds audio (or albums) itself
  const container =
    subfolders.length > 0 && (!audio || [...childFacts.values()].some((f) => f.audio || f.container))
  const own = pickCoverImage(files)
  let below: string | undefined
  if (!own) {
    // as nasFindCoverBelow(): the first picture in one of the first five subfolders (a "Scans" folder too)
    for (const sub of files.filter((f) => f.isdir).slice(0, 5)) {
      const known = childFacts.get(sub.path)
      below = known ? known.own : pickCoverImage((await listForWalk(sub.path, nasListFiles)) ?? [])?.path
      if (below) break
    }
  }
  const facts: NasFolderFacts = {
    f: NAS_FACTS_FORMAT,
    v: version,
    audio,
    container,
    own: own?.path,
    ownV: own?.version,
    below,
    ...(own ? {} : coverTrackFacts(files)),
    at: Date.now(),
  }
  nasFolderIndexStore(normalizeNasPath(folder), facts)
  if (own) {
    const thumb = await nasCoverThumbnail(own.path, NAS_COVER_THUMB_SIZE, own.version).catch(() => undefined)
    await measureCoverShape(`nas:${own.path}`, thumb)
    // an album whose picture is far from square (scanned cassette inlay): its online cover is shown instead
    if (audio && !container && coverIsNotSquare(`nas:${own.path}`)) onlineAlbumCover('nas', folder, 'notSquare')
  }
  // an album (or a folder with titles of its own next to subfolders) without a picture: the one in its first audio file
  // (looked at now, once per file), else from the internet
  if (audio && !own && !(container || below ? false : await embeddedCoverCheck('nas', facts.track, facts.trackV))) {
    onlineAlbumCover('nas', folder)
  }
  return facts
}

async function scanAlbumsForOnlineCovers(): Promise<void> {
  if (onlineCoverScan.running) return
  onlineCoverScan.running = true
  onlineCoverScan.folders = 0
  try {
    const nas = nasSettings(await getMupiboxConfig())
    const hidden = (nas?.hiddenFolders ?? []).map(normalizeNasPath)
    if ((nas?.artistFolders ?? []).length > 0 && (await nasAccess.active())) {
      for (const folder of nas?.artistFolders ?? []) {
        await nasIndexWalk(normalizeNasPath(folder), undefined, 0, hidden)
      }
    }
    if (onlineCovers.isOn()) {
      const visitLocal = async (folder: string, depth: number): Promise<void> => {
        if (depth > 8) return
        const files = await listForWalk(folder, libraryListFiles)
        if (!files) return
        onlineCoverScan.folders++
        const own = pickCoverImage(files)
        if (nasHasAudio(files) && !own) {
          const track = coverTrackFacts(files).track
          const embedded = track ? await embeddedCoverCheck('local', track, await localTrackVersion(track)) : false
          if (!embedded) onlineAlbumCover('local', folder)
        }
        if (own && nasHasAudio(files)) {
          // measured on its thumbnail (the one the lists show); not square: its online cover is shown instead
          const absolute = path.join(libraryRoot, own.path)
          const info = await stat(absolute).catch(() => undefined)
          const thumb = info
            ? await getThumbnail(absolute, NAS_COVER_THUMB_SIZE, `lib|${absolute}|${info.mtimeMs}|${info.size}`)
            : undefined
          await measureCoverShape(`local:${own.path}`, thumb)
          if (coverIsNotSquare(`local:${own.path}`)) onlineAlbumCover('local', folder, 'notSquare')
        }
        for (const sub of nasRealSubfolders(files)) await visitLocal(sub.path, depth + 1)
      }
      for (const category of libraryCategories) await visitLocal(category, 0)
    }
  } catch (error) {
    console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] library walk failed: ${error}`)
  } finally {
    onlineCoverScan.running = false
    onlineCoverScan.finishedAt = Date.now()
    console.log(
      `${new Date().toLocaleString()}: [MuPiBox-Server] library walk: ${onlineCoverScan.folders} folders, ${onlineCovers.pending()} albums waiting for an online cover`,
    )
  }
}
setTimeout(() => void scanAlbumsForOnlineCovers(), 3 * 60 * 1000).unref()
setInterval(() => void scanAlbumsForOnlineCovers(), 6 * 3600 * 1000).unref()

app.get('/api/online-covers', localOrElternSession, (_req, res) => {
  res.json({
    success: true,
    entries: onlineCovers.list(),
    pending: onlineCovers.pending(),
    scanning: onlineCoverScan.running,
  })
})
app.post('/api/online-covers/scan', localOrElternSession, (_req, res) => {
  void scanAlbumsForOnlineCovers()
  res.json({ success: true })
})
app.post('/api/online-covers/reject', localOrElternSession, async (req, res) => {
  const key = typeof req.body?.key === 'string' ? req.body.key : ''
  await removeSavedOnlineCover(key).catch((error) =>
    console.warn(`${new Date().toLocaleString()}: [OnlineCovers] removing the stored cover of ${key} failed: ${error}`),
  )
  res.json({ success: onlineCovers.reject(key) })
})
// Stores every found cover not stored yet (e.g. after switching the option on, or after write permission was given
// on the NAS) - in the background, one after the other.
let onlineCoversSaving = false
app.post('/api/online-covers/save-all', localOrElternSession, (_req, res) => {
  if (!onlineCoversSaveEnabled()) {
    res.json({ success: false, error: 'Saving covers into the album folders is switched off.' })
    return
  }
  const keys = onlineCovers
    .list()
    .filter((e) => e.status === 'found' && e.savedTo !== 'nas' && e.savedTo !== 'local')
    .map((e) => e.key)
  res.json({ success: true, queued: onlineCoversSaving ? 0 : keys.length })
  if (onlineCoversSaving) return
  onlineCoversSaving = true
  void (async () => {
    for (const key of keys) {
      await saveOnlineCoverToFolder(key, true).catch((error) =>
        console.warn(`${new Date().toLocaleString()}: [OnlineCovers] storing ${key}: ${error}`),
      )
    }
  })().finally(() => {
    onlineCoversSaving = false
  })
})
// Single albums looked up afresh (e.g. after the matching got stricter): a cover the box stored in the album folder
// is removed first.
app.post('/api/online-covers/forget', localOrElternSession, async (req, res) => {
  const keys = Array.isArray(req.body?.keys) ? (req.body.keys as unknown[]).filter((k): k is string => typeof k === 'string') : []
  for (const key of keys) {
    await removeSavedOnlineCover(key).catch(() => undefined)
  }
  res.json({ success: true, forgotten: onlineCovers.forget(keys) })
})
app.post('/api/online-covers/retry', localOrElternSession, (req, res) => {
  res.json({ success: true, cleared: onlineCovers.retry(req.body?.alsoRejected === true) })
})

// Cover of a Spotify entry that has none stored in data.json (added by hand: just an album or artist id), for the
// parents' web app. The lookup goes through the cached Spotify API calls, then the browser is sent to the cover
// proxy above, so every image is fetched from Spotify once.
const SPOTIFY_COVER_KINDS = new Set(['album', 'artist', 'playlist', 'show', 'audiobook'])
app.get('/api/spotify/cover-for/:kind/:id', async (req, res) => {
  const { kind, id } = req.params
  if (!SPOTIFY_COVER_KINDS.has(kind) || !/^[A-Za-z0-9]{10,40}$/.test(id)) {
    res.status(400).type('text/plain').send('bad request')
    return
  }
  if (!spotifyApiService) {
    res.status(503).type('text/plain').send('Spotify not available')
    return
  }
  try {
    const api = spotifyApiService
    const item =
      kind === 'album'
        ? await api.getAlbum(id)
        : kind === 'artist'
          ? await api.getArtist(id)
          : kind === 'playlist'
            ? await api.getPlaylist(id)
            : kind === 'show'
              ? await api.getShow(id)
              : await api.getAudiobook(id)
    // the smallest image that is still sharp in a list (>= 300 px, on a larger display that much more), else the biggest
    const images = [...(item?.images ?? [])].sort((a, b) => (a.width ?? 0) - (b.width ?? 0))
    const need = 300 * uiScale(getMupiboxConfigSync())
    const image = images.find((i) => (i.width ?? 0) >= need) ?? images[images.length - 1]
    const imageId = image?.url?.match(/^https:\/\/i\.scdn\.co\/image\/([A-Za-z0-9]+)$/)?.[1]
    if (!imageId) {
      res.status(404).type('text/plain').send('no cover')
      return
    }
    res.set('Cache-Control', 'public, max-age=86400')
    res.redirect(302, `/api/spotify/cover/${imageId}`)
  } catch {
    res.status(404).type('text/plain').send('no cover')
  }
})

app.get('/api/mupihat', (_req, res) => {
  // Same hang-without-file as /api/data: a box without a MuPiHAT board
  // simply has no /tmp/mupihat.json — return an empty object rather than
  // letting the request stall.
  if (!fs.existsSync(mupihat)) {
    res.json({})
    return
  }
  jsonfile.readFile(mupihat, (error, data) => {
    if (error) {
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error /api/mupihat read mupihat.json`)
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${error}`)
      res.json({})
    } else {
      // (the battery does not charge although the power supply is plugged in, see checkCharging; the values do not
      // change any more, see checkHatFresh)
      res.json({
        ...data,
        ...(chargeProblemSince === null ? {} : { ChargeProblemSince: new Date(chargeProblemSince).toISOString() }),
        ...(hatStaleWarned && hatStaleSince !== null ? { BatteryStaleSince: new Date(hatStaleSince).toISOString() } : {}),
      })
    }
  })
})

// Playback time tracking written by backend-player to /tmp/playtime.json (tmpfs).
// Missing/unreadable file means the player hasn't ticked yet or the feature is off —
// either way, surfaces as "disabled" so the frontend can hide the UI safely.
// The player writes playtime.json on its own tick: right after "Ruhe sofort" / "Ruhe beenden" it still told the state
// before. The parents' override is taken from the config here (what they just set), the rest as the player wrote it.
function withLiveOverride(data: Record<string, unknown>): Record<string, unknown> {
  const ov = (getMupiboxConfigSync() as { playbackOverride?: { forceBlockUntil?: unknown; allowUntil?: unknown } } | undefined)?.playbackOverride
  if (!ov || typeof ov !== 'object') return data
  const current = (data.override as Record<string, unknown> | undefined) ?? {}
  return { ...data, override: { ...current, forceBlockUntil: Number(ov.forceBlockUntil) || 0, allowUntil: Number(ov.allowUntil) || 0 } }
}

// Has the box had the time from the network since it was switched on? The Pi has no clock of its own: switched on
// without a network it goes on from the time it was switched off (fake-hwclock) - a quiet time or the day's limit of
// then may still hold. systemd-timesyncd leaves this file once it has set the time (/run is emptied at every start);
// without timesyncd (no such folder) it is not known - the lock screen then says nothing about it.
const TIMESYNC_DIR = '/run/systemd/timesync'
function clockSynced(): boolean | undefined {
  if (fs.existsSync(`${TIMESYNC_DIR}/synchronized`)) return true
  return fs.existsSync(TIMESYNC_DIR) ? false : undefined
}

// Today's play time of a user who is not in place (several users - the app's page Spielzeit for him): from his
// settings and his counts as he left them (users/<id>/data/playtime-checkpoint.json) - read only, nothing counts for him now
function otherUserPlaytime(id: string): Record<string, unknown> {
  const part = userFiles.readConfigPart(id)
  const pl = ((part?.sections.playtimeLimit as Record<string, unknown> | undefined) ?? {}) as Record<string, unknown>
  const resetHour = Number.isInteger(pl.resetHour) ? (pl.resetHour as number) : 0
  const today = computeLogicalDate(new Date(), resetHour)
  const dayKey = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][new Date(`${today}T12:00:00`).getDay()]
  let cp: Record<string, unknown> = {}
  try {
    cp = JSON.parse(fs.readFileSync(path.join(userFiles.userDir(id), 'data', 'playtime-checkpoint.json'), 'utf8')) as Record<string, unknown>
  } catch {
    // none yet: nothing heard
  }
  const used = cp.date === today ? Number(cp.usedSeconds) || 0 : 0
  const bonus = (pl.todayBonus as { date?: string; minutes?: number } | undefined)?.date === today ? Number((pl.todayBonus as { minutes?: number }).minutes) || 0 : 0
  const base = Number((pl.limitsMinutes as Record<string, unknown> | undefined)?.[dayKey] ?? 60)
  const limit = (Number.isFinite(base) ? base : 60) + bonus
  const enabled = pl.enabled === true
  const tileUsed = cp.tileDate === today && cp.tileUsed && typeof cp.tileUsed === 'object' ? (cp.tileUsed as Record<string, number>) : {}
  const tileToday = (pl.tileToday as { date?: string; bonus?: Record<string, number>; free?: string[] } | undefined) ?? {}
  const tilesToday = tileToday.date === today ? tileToday : {}
  const tiles = (Array.isArray(pl.tileLimits) ? (pl.tileLimits as { key?: string; name?: string; minutes?: number }[]) : [])
    .filter((t) => typeof t?.key === 'string')
    .map((t) => {
      const key = t.key as string
      const usedSeconds = Number(tileUsed[key]) || 0
      const bonusMinutes = Number(tilesToday.bonus?.[key]) || 0
      const limitMinutes = (Number(t.minutes) || 0) + bonusMinutes
      const free = (tilesToday.free ?? []).includes(key)
      return { key, ...(typeof t.name === 'string' ? { name: t.name } : {}), usedSeconds, limitMinutes, bonusMinutes, free, remainingSeconds: Math.max(0, limitMinutes * 60 - usedSeconds), blocked: !free && usedSeconds >= limitMinutes * 60 }
    })
  // (his photo time, as the player says it for the user in place - photoTimeStatus there: the box's switch of the photos,
  // his own limit)
  const livePhotos = ((getMupiboxConfigSync() as Record<string, unknown> | undefined)?.photos ?? {}) as Record<string, unknown>
  const ph = (part?.photos ?? {}) as Record<string, unknown>
  let photos: Record<string, unknown> | undefined
  if (livePhotos.enabled === true) {
    const t = ((ph.today as Record<string, unknown> | undefined) ?? {}) as Record<string, unknown>
    const isToday = t.date === today
    const free = isToday && t.free === true
    const photoBonus = isToday && Number(t.bonusMinutes) > 0 ? Math.min(1440, Number(t.bonusMinutes)) : 0
    const dayMinutes = Number((ph.dailyMinutes as Record<string, unknown> | undefined)?.[dayKey])
    const photoLimit = (Number.isInteger(dayMinutes) && dayMinutes >= 0 ? dayMinutes : 20) + photoBonus
    const mode = ph.limitMode === 'shared' ? 'shared' : 'separate'
    const limited = mode === 'separate' && ph.limitEnabled !== false && !free
    const photoUsed = cp.photoDate === today ? Number(cp.photoUsedSeconds) || 0 : 0
    const remaining = limited ? Math.max(0, photoLimit * 60 - photoUsed) : null
    photos = {
      enabled: true,
      mode,
      limitEnabled: ph.limitEnabled !== false,
      free,
      limited,
      limitMinutes: photoLimit,
      bonusMinutes: photoBonus,
      usedSeconds: photoUsed,
      remainingSeconds: remaining,
      state: limited && remaining !== null && remaining <= 0 ? 'blocked' : 'normal',
      counting: false,
    }
  }
  const quietOn = (part?.sections.quietHours as { enabled?: unknown } | undefined)?.enabled === true
  return {
    // (quiet hours alone are a limit too - Telegram /status said "not set up")
    enabled: enabled || quietOn,
    otherUser: true,
    playtime: {
      enabled,
      date: today,
      // (the player counts only with a limit on - without one, the app takes the minutes from his history)
      ...(enabled ? { usedSeconds: used } : {}),
      limitMinutes: limit,
      remainingSeconds: Math.max(0, limit * 60 - used),
      state: enabled && used >= limit * 60 ? 'blocked' : 'normal',
      bonusMinutes: bonus,
    },
    quiet: { enabled: (part?.sections.quietHours as { enabled?: unknown } | undefined)?.enabled === true },
    tiles: { list: tiles },
    ...(photos ? { photos } : {}),
  }
}

app.get('/api/playtime', (req, res) => {
  // (?user=: another user than the one in place - his day as he left it; the one in place: the player's live state)
  if (req.query?.user !== undefined) {
    const lib = libraryOf(req)
    if (!lib) {
      res.status(404).json({ error: 'no such user' })
      return
    }
    if (!lib.current) {
      res.setHeader('Cache-Control', 'no-store')
      res.json(otherUserPlaytime(String(req.query.user)))
      return
    }
  }
  const disabled: PlaytimeStatus = { enabled: false }
  if (!fs.existsSync(playtimeFile)) {
    res.json(disabled)
    return
  }
  jsonfile.readFile(playtimeFile, (error, data) => {
    if (error) {
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error /api/playtime read playtime.json`)
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${error}`)
      res.json(disabled)
    } else {
      res.json(data && typeof data === 'object' ? { ...withLiveOverride(data as Record<string, unknown>), clockSynced: clockSynced() } : data)
    }
  })
})

// Atomically apply a mutation to /etc/mupibox/mupiboxconfig.json.
// Used by the parent-control endpoints below (extend / release / quietnow).
// The player picks up the change ~50 ms later via fs.watch (see spotify-control.js).
// All config writes of this process run one after the other: two overlapping read-modify-write
// cycles (e.g. the sync scheduler's token refresh and a caps save from the parents' app) used to
// share one fixed tmp file - one could copy the other's half-written file into place, or delete
// it under the other's feet, and one change was lost either way.
let mupiboxConfigWriteChain: Promise<unknown> = Promise.resolve()
// Same lock file as the admin interface's save_mupiboxconfig() (includes/save_config.php).
const MUPIBOX_CONFIG_LOCK = '/tmp/.mupiboxconfig.lock'

// Holds the shared config lock (flock on MUPIBOX_CONFIG_LOCK, the same one the admin interface's
// save_mupiboxconfig() takes) for as long as the returned release function is not called. Node
// has no flock of its own, so a small `flock ... sh` child holds it: it prints once it has the
// lock and exits (dropping it) when its stdin is closed.
function acquireMupiboxConfigLock(): Promise<() => void> {
  // (in development nothing else writes the file, and macOS has no flock)
  if (!productionServe) return Promise.resolve(() => undefined)
  return new Promise((resolve, reject) => {
    // The PHP side opens the lock file for writing: if this process creates it, make it writable
    // for everyone. If PHP created it (not writable for us), flock still works on a read-only fd.
    if (!fs.existsSync(MUPIBOX_CONFIG_LOCK)) {
      try {
        fs.writeFileSync(MUPIBOX_CONFIG_LOCK, '', { flag: 'a', mode: 0o666 })
        fs.chmodSync(MUPIBOX_CONFIG_LOCK, 0o666)
      } catch {
        // flock below creates it if needed
      }
    }
    // The lock file is opened read-only by the shell (exec 9<) and flock works on that fd. Letting flock
    // open it itself uses O_CREAT, which the kernel refuses in /tmp for a file owned by another user
    // (fs.protected_regular) - the file is www-data's once the admin interface has created it, even
    // though it is world-writable - and the holder would exit at once.
    const holder = spawn('sh', ['-c', 'exec 9<"$1" && flock 9 && echo locked && read _', 'config-lock', MUPIBOX_CONFIG_LOCK], {
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    let settled = false
    const fail = (error: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      holder.kill()
      reject(error)
    }
    const timer = setTimeout(() => fail(new Error('timed out waiting for the config lock')), 15000)
    holder.on('error', fail)
    holder.on('exit', () => fail(new Error('config lock holder exited early')))
    holder.stdout.once('data', () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(() => holder.stdin.end())
    })
  })
}

async function replaceMupiboxConfigFile(content: Record<string, unknown>): Promise<void> {
  const tmpPath = `/tmp/.mupiboxconfig.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.json`
  if (!productionServe) {
    // (the file is our own: written next to it, then renamed into place)
    await writeFile(`${mupiboxConfigPath}.new`, `${JSON.stringify(content, null, 2)}\n`, { mode: 0o644 })
    await rename(`${mupiboxConfigPath}.new`, mupiboxConfigPath)
    return
  }
  await writeFile(tmpPath, `${JSON.stringify(content, null, 2)}\n`, { mode: 0o644 })
  try {
    // /tmp is a RAM disk and /etc is on the SD card, so a plain mv would copy into the target in
    // place. Copy next to it first, then rename on the same filesystem: a reader never sees half a
    // file. The caller holds the config lock.
    // The version replaced here is kept as .bak and as a daily copy in backup/ (see file-backup.ts).
    await execFileAsync('sh', ['-c', `${SUDO_BACKUP_SNIPPET}; sudo cp "$1" "$2.new" && sudo mv -f "$2.new" "$2"`, 'replace-config', tmpPath, mupiboxConfigPath])
  } finally {
    await fs.promises.rm(tmpPath, { force: true })
  }
}

// `mutate` changes the freshly read config in place; returning false skips the write (nothing changed).
function updateMupiboxConfig(mutate: (cfg: Record<string, unknown>) => void | false): Promise<void> {
  const run = mupiboxConfigWriteChain.then(async () => {
    // Read, change and replace all under the shared lock: with only the replace locked, the admin
    // interface could save between our read and our write, and its change was overwritten.
    const release = await acquireMupiboxConfigLock()
    try {
      const current = (await readJsonFile(mupiboxConfigPath)) as Record<string, unknown>
      if (mutate(current) === false) {
        return
      }
      await replaceMupiboxConfigFile(current)
    } finally {
      release()
    }
    // Local cache invalidation (server's own mupiboxConfigCache) — fs.watch on the
    // dir already does this, but be explicit so /api/config returns the new value
    // immediately on the next call.
    mupiboxConfigCache = undefined
  })
  // the chain continues after a failed write too
  mupiboxConfigWriteChain = run.catch(() => {})
  return run
}

// === Phase 18 Item 4: Play-Log poller =========================================
// Records what's playing on the box by polling the player's own HTTP API on
// localhost:5005 every 10 s. State machine emits "start" when something new
// begins playing and "stop" (with duration) when it ends or changes. We
// deliberately do NOT modify spotify-control.js — that runs the audio and
// must stay rock-solid.

const PLAY_LOG_PATH = path.join(LOGS_DIR, 'play_log.jsonl')
const PLAY_LOG_POLL_MS = 10_000
const PLAYER_HOST = 'http://127.0.0.1:5005'

let lastPlayFingerprint: string | null = null
let lastPlayStartTs: number | null = null
// The same moments on the clock that only counts up (performance.now): a Raspberry Pi has no clock of its own - after
// a start it runs from the time it last saved (often the evening before) until the network sets it. A track that
// began before that got the whole time the box was off as its length (25 hours of radio on one day), and its start
// the day it was last switched off. Lengths come from this clock; the stop's time is then right, the start is the
// stop minus the length (see eltern/playlog.ts).
let lastPlayStartMono: number | null = null
let lastPlaySeenMono: number | null = null
let lastPlayMeta: { source: string; title: string; artist: string; album: string } | null = null

async function fetchCurrentPlayerState(): Promise<
  { fingerprint: string | null; meta: typeof lastPlayMeta; player?: string } | null
> {
  try {
    const localRes = await fetch(`${PLAYER_HOST}/local`, { signal: AbortSignal.timeout(4000) })
    if (!localRes.ok) return null
    const local = (await localRes.json()) as Record<string, unknown>
    // Player playing if mplayer says so (playing:true) OR spotify says it's
    // not paused. currentTrackname empty means nothing real to log.
    const player = String(local.currentPlayer ?? '')
    const playing =
      (player === 'mplayer' && local.playing === true) ||
      (player === 'spotify' && local.pause === false)
    if (!playing) return { fingerprint: null, meta: null }

    const source = String(local.currentType ?? 'unknown')
    let title = String(local.currentTrackname ?? '')
    let artist = ''
    const album = String(local.album ?? '')

    if (player === 'spotify') {
      try {
        const stateRes = await fetch(`${PLAYER_HOST}/state`, { signal: AbortSignal.timeout(4000) })
        if (stateRes.ok) {
          const state = (await stateRes.json()) as {
            item?: { name?: string; artists?: Array<{ name?: string }>; show?: { name?: string } }
          }
          if (state.item?.name) title = String(state.item.name)
          if (state.item?.show?.name) artist = String(state.item.show.name)
          else if (Array.isArray(state.item?.artists) && state.item.artists[0]?.name) {
            artist = String(state.item.artists[0].name)
          }
        }
      } catch {
        // keep currentMeta-derived values
      }
    }
    if (!title) return { fingerprint: null, meta: null }
    const fingerprint = `${source}|${artist}|${album}|${title}`
    return { fingerprint, meta: { source, title, artist, album }, player }
  } catch {
    return null
  }
}

function appendPlayLogLine(entry: Record<string, unknown>): void {
  fs.appendFile(PLAY_LOG_PATH, `${JSON.stringify(entry)}\n`, (err) => {
    if (err) console.warn(`${new Date().toLocaleString()}: [play-log] append failed: ${err.message}`)
  })
}

// Der Hör-Verlauf wuchs bis hierher unbegrenzt -- anders als battery_log,
// das seit Phase 18 Item 6 auf 8 Tage getrimmt wird. Nach gut drei Monaten
// standen 2,1 MB auf der SD-Karte, und /api/app/playlog liest die Datei
// bei JEDEM Aufruf komplett ein. Unbegrenztes Wachstum heisst also nicht nur
// SD-Wear, sondern auch stetig steigende Latenz der Hör-Verlauf-Seite.
// 90 Tage lassen Raum für längere Auswertungen (der Endpoint selbst braucht
// höchstens 7) und deckeln die Datei bei rund 2 MB.
const PLAY_LOG_KEEP_DAYS = 90
const PLAY_LOG_TRIM_EVERY_TICKS = 360 // bei 10s-Takt ≈ einmal pro Stunde
let playLogTickCount = 0

function trimPlayLog(): void {
  try {
    if (!fs.existsSync(PLAY_LOG_PATH)) return
    const cutoffMs = Date.now() - PLAY_LOG_KEEP_DAYS * 24 * 3600 * 1000
    const raw = fs.readFileSync(PLAY_LOG_PATH, 'utf8')
    const kept: string[] = []
    for (const ln of raw.split('\n')) {
      if (!ln) continue
      try {
        const e = JSON.parse(ln) as { ts?: string }
        if (e.ts && Date.parse(e.ts) >= cutoffMs) kept.push(ln)
      } catch {
        /* skip malformed */
      }
    }
    if (kept.length === raw.split('\n').filter(Boolean).length) return // nichts zu tun
    const tmp = `${PLAY_LOG_PATH}.tmp.${process.pid}`
    fs.writeFileSync(tmp, kept.length ? `${kept.join('\n')}\n` : '', 'utf8')
    fs.renameSync(tmp, PLAY_LOG_PATH)
  } catch (err) {
    console.warn(`${new Date().toLocaleString()}: [play-log] trim failed: ${(err as Error).message}`)
  }
}

// When the player stops answering, the last track is closed at the moment it was last seen playing.
// Skipping those ticks forever kept the old track "playing": a player that hung for two hours put
// two hours on the history although nothing was heard.
const PLAY_LOG_STALE_MS = 60_000
let lastPlaySeenTs: number | null = null

/** Closes the running track - at the moment it was last seen playing (atLastSeen), else now. */
function closePlayLogEntry(atLastSeen: boolean, sync = false): void {
  if (lastPlayFingerprint !== null && lastPlayStartMono !== null && lastPlayMeta !== null) {
    const nowMono = performance.now()
    const endMono = atLastSeen && lastPlaySeenMono !== null ? lastPlaySeenMono : nowMono
    const line = {
      ts: new Date(Date.now() - (nowMono - endMono)).toISOString(),
      event: 'stop',
      duration_seconds: Math.max(0, Math.round((endMono - lastPlayStartMono) / 1000)),
      ...lastPlayMeta,
    }
    if (sync) {
      try {
        fs.appendFileSync(PLAY_LOG_PATH, `${JSON.stringify(line)}\n`)
      } catch {
        /* shutting down, nothing else to do */
      }
    } else {
      appendPlayLogLine(line)
    }
  }
  lastPlayFingerprint = null
  lastPlayStartTs = null
  lastPlayStartMono = null
  lastPlayMeta = null
  lastPlaySeenTs = null
  lastPlaySeenMono = null
}

/** Start of the track the history is timing right now (null when nothing plays) - by the clock as it is now: one that
 *  was set by the network meanwhile moves it to when it really began. */
function currentPlayLogStart(): number | null {
  return lastPlayStartMono === null ? null : Date.now() - (performance.now() - lastPlayStartMono)
}

async function tickPlayLog(): Promise<void> {
  // (a switch of the user moves the file - users.ts; the going user's track was closed before it)
  if (userSwitchRunning) return
  const state = await fetchCurrentPlayerState()
  // (a switch began while the player was asked: what it said is the going user's)
  if (userSwitchRunning) return
  const now = Date.now()
  if (state === null) {
    // transient — skip this tick, unless the player has been gone for a while
    if (lastPlaySeenMono !== null && performance.now() - lastPlaySeenMono > PLAY_LOG_STALE_MS) closePlayLogEntry(true)
    return
  }
  if (state.fingerprint === lastPlayFingerprint) {
    if (lastPlayFingerprint !== null) {
      lastPlaySeenTs = now
      lastPlaySeenMono = performance.now()
    }
    return // no change
  }

  closePlayLogEntry(false)
  if (state.fingerprint !== null && state.meta !== null) {
    appendPlayLogLine({
      ts: new Date(now).toISOString(),
      event: 'start',
      ...state.meta,
    })
    lastPlayFingerprint = state.fingerprint
    lastPlayStartTs = now
    lastPlayStartMono = performance.now()
    lastPlayMeta = state.meta
    lastPlaySeenTs = now
    lastPlaySeenMono = lastPlayStartMono
    if (state.player === 'spotify') notifySpotifyTrack()
  }
}

// A new Spotify track in Telegram ("Wiedergabe melden"): the display's player (Web Playback SDK) plays Spotify and
// sends no events of its own - the message came from librespot's onevent hook before, i.e. only for playback
// through librespot. Sent from here now, where the history notices the track; the script checks the setting too.
function notifySpotifyTrack(): void {
  const tg = (getMupiboxConfigSync()?.telegram as Record<string, unknown> | undefined) ?? {}
  if (tg.active !== true || tg.notifyPlayback !== true) return
  execFile(
    '/usr/bin/python3',
    ['/usr/local/bin/mupibox/telegram_Track_Spotify.py'],
    { env: { ...process.env, PLAYER_EVENT: 'playing', POSITION_MS: '0' }, timeout: 60_000 },
    () => undefined,
  )
}

function startPlayLogPoller(): void {
  const timer = setInterval(() => {
    // .catch statt void: tickPlayLog() macht einen HTTP-Call zum Player,
    // und eine abgelehnte Promise ohne Handler beendet unter Node >= 15
    // den ganzen Prozess.
    tickPlayLog().catch((err) => {
      console.warn(`${new Date().toLocaleString()}: [play-log] tick failed: ${(err as Error).message}`)
    })
    if (++playLogTickCount >= PLAY_LOG_TRIM_EVERY_TICKS) {
      playLogTickCount = 0
      trimPlayLog()
    }
  }, PLAY_LOG_POLL_MS)
  if (typeof timer.unref === 'function') timer.unref()
  // pm2 restart / shutdown: close the running track, otherwise the history counts it until the next start.
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      closePlayLogEntry(true, true)
      process.exit(0)
    })
  }
}

// === End Phase 18 Item 4 =======================================================

// === Phase 18 Item 6: Battery-Log poller =======================================
// /tmp/.rrd only tracks CPU/RAM/temp, NOT the battery. So we sample
// /api/mupihat ourselves once a minute and write a jsonl. Trim to keep
// roughly the last 8 days (more than enough for a 24h chart; cap stops
// the file growing without bound).

const BATTERY_LOG_PATH = path.join(LOGS_DIR, 'battery_log.jsonl')
const BATTERY_LOG_POLL_MS = 60_000
const BATTERY_LOG_KEEP_DAYS = 8
const BATTERY_LOG_TRIM_EVERY_TICKS = 60 // ≈ every hour
let batteryLogTickCount = 0

function readMupihatSnapshot(): Record<string, unknown> | null {
  try {
    if (!fs.existsSync(mupihat)) return null
    const raw = fs.readFileSync(mupihat, 'utf8')
    return JSON.parse(raw) as Record<string, unknown>
  } catch {
    return null
  }
}

function trimBatteryLog(): void {
  try {
    if (!fs.existsSync(BATTERY_LOG_PATH)) return
    const cutoffMs = Date.now() - BATTERY_LOG_KEEP_DAYS * 24 * 3600 * 1000
    const raw = fs.readFileSync(BATTERY_LOG_PATH, 'utf8')
    const kept: string[] = []
    for (const ln of raw.split('\n')) {
      if (!ln) continue
      try {
        const e = JSON.parse(ln) as { ts?: string }
        if (e.ts && Date.parse(e.ts) >= cutoffMs) kept.push(ln)
      } catch {
        /* skip malformed */
      }
    }
    // (nothing expired: nothing written - the whole file of ~2 MB went to the card every hour before)
    if (kept.length === raw.split('\n').filter(Boolean).length) return
    const tmp = `${BATTERY_LOG_PATH}.tmp.${process.pid}`
    fs.writeFileSync(tmp, kept.length ? `${kept.join('\n')}\n` : '', 'utf8')
    fs.renameSync(tmp, BATTERY_LOG_PATH)
  } catch (err) {
    console.warn(`${new Date().toLocaleString()}: [battery-log] trim failed: ${(err as Error).message}`)
  }
}

function tickBatteryLog(): void {
  const snap = readMupihatSnapshot()
  if (!snap) return
  // (values the MuPiHAT service no longer updates are not logged: they drew a flat line for hours)
  if (!checkHatFresh()) return
  const entry = {
    ts: new Date().toISOString(),
    vbat: typeof snap.Vbat === 'number' ? snap.Vbat : null,
    vbus: typeof snap.Vbus === 'number' ? snap.Vbus : null,
    ibat: typeof snap.Ibat === 'number' ? snap.Ibat : null,
    percent: typeof snap.Bat_Percent === 'number' ? snap.Bat_Percent : null,
    charger_status: typeof snap.Charger_Status === 'string' ? snap.Charger_Status : null,
    temp: typeof snap.Temp === 'number' ? snap.Temp : null,
  }
  fs.appendFile(BATTERY_LOG_PATH, `${JSON.stringify(entry)}\n`, (err) => {
    if (err) console.warn(`${new Date().toLocaleString()}: [battery-log] append failed: ${err.message}`)
  })
  batteryLogTickCount++
  if (batteryLogTickCount >= BATTERY_LOG_TRIM_EVERY_TICKS) {
    batteryLogTickCount = 0
    trimBatteryLog()
  }
  checkCharging(snap)
}

// === The battery values do not change any more ===
// The MuPiHAT service can hang without ending (systemd's restart does not help then): /tmp/mupihat.json stays as it
// was - on 28.09. for hours, the battery log drew a flat line and the charging check had nothing to go by. After
// 5 minutes the service is restarted once; if that does not help, after 10 minutes a notice in the app (/api/mupihat
// BatteryStaleSince) and one Telegram message. Only with the MuPiHAT switched on.
const HAT_FRESH_MS = 3 * 60_000
const HAT_RESTART_AFTER_MS = 5 * 60_000
const HAT_WARN_AFTER_MS = 10 * 60_000
let hatStaleSince: number | null = null
let hatRestarted = false
let hatStaleWarned = false

/** false: the values are older than 3 minutes (and the service is restarted / the parents told, see above) */
function checkHatFresh(): boolean {
  let written: number
  try {
    written = fs.statSync(mupihat).mtimeMs
  } catch {
    return false
  }
  const age = Date.now() - written
  if (age < HAT_FRESH_MS) {
    hatStaleSince = null
    hatRestarted = false
    hatStaleWarned = false
    return true
  }
  const hat = (getMupiboxConfigSync()?.mupihat as { hat_active?: unknown } | undefined) ?? {}
  if (hat.hat_active !== true) return false
  hatStaleSince = written
  if (!hatRestarted && age >= HAT_RESTART_AFTER_MS) {
    hatRestarted = true
    console.warn(`${new Date().toLocaleString()}: [battery] MuPiHAT values ${Math.round(age / 60_000)} min old - restarting mupi_hat`)
    execFile('sudo', ['systemctl', 'restart', 'mupi_hat'], { timeout: 60_000 }, () => undefined)
  }
  if (!hatStaleWarned && age >= HAT_WARN_AFTER_MS) {
    hatStaleWarned = true
    console.warn(`${new Date().toLocaleString()}: [battery] MuPiHAT values still ${Math.round(age / 60_000)} min old after the restart`)
    execFile('/usr/bin/python3', ['/usr/local/bin/mupibox/telegram_send_message.py', '--key', 'n_battery_stale', `mins=${Math.round(age / 60_000)}`], { timeout: 60_000 }, () => undefined)
  }
  return false
}

// === The battery does not charge although the power supply is plugged in ===
// The charger chip of the MuPiHAT can get stuck with the power supply plugged in: its converter stops (VINDPM at 22 V,
// input limit 500 mA), the box runs on the battery all night. Nothing in the chip's registers brings it back - only
// unplugging the power supply for a moment does. So: after 10 minutes like this, a notice in the app (/api/mupihat
// ChargeProblemSince) and one Telegram message per case.
const CHARGE_PROBLEM_AFTER_MS = 10 * 60_000
let notChargingSince: number | null = null
let chargeProblemSince: number | null = null
let chargingAgainTicks = 0

function checkCharging(snap: Record<string, unknown>): void {
  // (values older than 3 minutes: the MuPiHAT service does not read the chip - nothing to judge by)
  const fresh = (() => {
    try {
      return Date.now() - fs.statSync(mupihat).mtimeMs < 3 * 60_000
    } catch {
      return false
    }
  })()
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  const vbus = num(snap.Vbus)
  const ibat = num(snap.Ibat)
  const percent = num(snap.Bat_Percent)
  const status = typeof snap.Charger_Status === 'string' ? snap.Charger_Status : ''
  if (!fresh || snap.BatteryConnected !== 1 || vbus === null || percent === null) return
  const plugged = vbus >= 4500
  const full = percent >= 95 || /termination|done|top-?off/i.test(status)
  const stuck = plugged && !full && /not charging/i.test(status) && (ibat ?? 0) <= 50
  if (stuck) {
    chargingAgainTicks = 0
    notChargingSince ??= Date.now()
    if (chargeProblemSince === null && Date.now() - notChargingSince >= CHARGE_PROBLEM_AFTER_MS) {
      chargeProblemSince = notChargingSince
      console.warn(`${new Date().toLocaleString()}: [battery] not charging with the power supply plugged in (${vbus} mV, ${ibat} mA)`)
      execFile('/usr/bin/python3', ['/usr/local/bin/mupibox/telegram_send_message.py', '--key', 'n_battery_not_charging', `soc=${percent} %`], { timeout: 60_000 }, () => undefined)
    }
    return
  }
  // (over again after two good readings in a row: one reading of a changing charger is no proof)
  if (++chargingAgainTicks >= 2) {
    notChargingSince = null
    chargeProblemSince = null
  }
}

function startBatteryLogPoller(): void {
  // First tick after 5 s so we have a starting datapoint without waiting a full minute.
  setTimeout(() => {
    tickBatteryLog()
    const timer = setInterval(tickBatteryLog, BATTERY_LOG_POLL_MS)
    if (typeof timer.unref === 'function') timer.unref()
  }, 5000).unref?.()
}

// === End Phase 18 Item 6 =======================================================

// Logical-day computation must match the player's `getLogicalDay` so `todayBonus`
// works consistently across processes (resetHour shifts when "today" begins).
function computeLogicalDate(now: Date, resetHour: number): string {
  const shifted = new Date(now.getTime() - resetHour * 3600 * 1000)
  const y = shifted.getFullYear()
  const m = String(shifted.getMonth() + 1).padStart(2, '0')
  const d = String(shifted.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

// POST /api/playtime/extend  body: { minutes: number }
// Adds bonus minutes to today's playtime cap. If the day rolls over at the
// configured resetHour, the bonus auto-clears (player checks the date field).
// Calling extend repeatedly accumulates: existing bonus for today is kept and
// added to. Always uses the *current* day at the time of call, so e.g. an
// /extend at 23:30 with resetHour=4 still applies to "today" until 04:00.
// The configuration a change of the play time is for: ?user= names a user (the Telegram bot: "/extend 30 Leni") - one
// not in place in his kept part, which counts when he is (users.ts); none or the one in place: in place. null: no such user.
function playtimeConfigOf(req: express.Request): ((mutate: (cfg: Record<string, unknown>) => void) => Promise<void>) | null {
  if (req.query?.user === undefined) return updateMupiboxConfig
  if (!libraryOf(req)) return null
  // (also for the one in place through the users: in the order of a switch - one meanwhile does not get his change)
  const id = String(req.query.user)
  return (mutate) => users.updateUserConfig(id, mutate)
}

app.post('/api/playtime/extend', localOrElternSession, async (req, res) => {
  const minutes = Number(req.body?.minutes)
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440) {
    res.status(400).json({ error: 'minutes must be a positive number <= 1440' })
    return
  }
  // (?user=: today's bonus of the user the app named - also one who is not in place: it counts when he is, today)
  const named = req.query?.user !== undefined ? libraryOf(req) : null
  if (req.query?.user !== undefined && !named) {
    res.status(404).json({ error: 'no such user' })
    return
  }
  const change = (mutate: (cfg: Record<string, unknown>) => void) =>
    named ? users.updateUserConfig(String(req.query.user), mutate) : updateMupiboxConfig(mutate)
  try {
    await change((cfg) => {
      let pl = cfg.playtimeLimit as Record<string, unknown> | undefined
      if (!pl || typeof pl !== 'object') {
        pl = {}
        cfg.playtimeLimit = pl
      }
      const resetHour = Number.isInteger(pl.resetHour) ? (pl.resetHour as number) : 0
      const today = computeLogicalDate(new Date(), resetHour)
      const existing = (pl.todayBonus as { date?: string; minutes?: number } | undefined) || {}
      const existingMinutes =
        existing.date === today && Number.isFinite(existing.minutes) ? Number(existing.minutes) : 0
      pl.todayBonus = { date: today, minutes: Math.min(1440, existingMinutes + minutes) }
    })
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/playtime/extend +${minutes} min`)
    res.status(200).json({ ok: true, addedMinutes: minutes })
  } catch (err) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/playtime/extend failed:`, err)
    res.status(500).json({ error: 'internal error' })
  }
})

// POST /api/playtime/release  body: { minutes?: number }
// Sets `playbackOverride.allowUntil = now + minutes*60_000`. While that timestamp
// is in the future, all blocks are bypassed. Default 60 min if not specified.
app.post('/api/playtime/release', localOrElternSession, async (req, res) => {
  const minutes = req.body?.minutes !== undefined ? Number(req.body.minutes) : 60
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440) {
    res.status(400).json({ error: 'minutes must be a positive number <= 1440' })
    return
  }
  const until = Date.now() + minutes * 60_000
  try {
    await updateMupiboxConfig((cfg) => {
      let ov = cfg.playbackOverride as Record<string, unknown> | undefined
      if (!ov || typeof ov !== 'object') {
        ov = {}
        cfg.playbackOverride = ov
      }
      ov.allowUntil = until
      // The last parent action wins: releasing also ends a running "quiet now". The player lets a force block
      // win over a release, so without this the box stayed blocked although the app said "override active".
      ov.forceBlockUntil = 0
    })
    console.log(
      `${new Date().toLocaleString()}: [MuPiBox-Server] /api/playtime/release for ${minutes} min (until ${new Date(until).toLocaleString()})`,
    )
    res.status(200).json({ ok: true, minutes, until })
  } catch (err) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/playtime/release failed:`, err)
    res.status(500).json({ error: 'internal error' })
  }
})

// POST /api/playtime/limit  body: { day: 'mon'|...|'sun', minutes: number }
// Sets the daily playtime cap for one weekday in mupiboxconfig.json. Used by
// the Telegram /limit set bot command so parents can adjust a single day
// without opening the admin UI. Live-reload in the player picks the change up
// within ~50 ms; no restart needed.
const PLAYTIME_DAY_KEYS = new Set(['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])
app.post('/api/playtime/limit', localOrElternSession, async (req, res) => {
  const day = String(req.body?.day || '').toLowerCase()
  const minutes = Number(req.body?.minutes)
  if (!PLAYTIME_DAY_KEYS.has(day)) {
    res.status(400).json({ error: 'day must be one of mon|tue|wed|thu|fri|sat|sun' })
    return
  }
  if (!Number.isFinite(minutes) || minutes < 0 || minutes > 1440) {
    res.status(400).json({ error: 'minutes must be in [0, 1440]' })
    return
  }
  const change = playtimeConfigOf(req)
  if (!change) {
    res.status(404).json({ error: 'no such user' })
    return
  }
  try {
    await change((cfg) => {
      let pl = cfg.playtimeLimit as Record<string, unknown> | undefined
      if (!pl || typeof pl !== 'object') {
        pl = {}
        cfg.playtimeLimit = pl
      }
      let limits = pl.limitsMinutes as Record<string, unknown> | undefined
      if (!limits || typeof limits !== 'object') {
        limits = {}
        pl.limitsMinutes = limits
      }
      limits[day] = minutes
    })
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/playtime/limit ${day}=${minutes} min`)
    res.status(200).json({ ok: true, day, minutes })
  } catch (err) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/playtime/limit failed:`, err)
    res.status(500).json({ error: 'internal error' })
  }
})

// POST /api/phototime  body: { action: 'extend' | 'free', minutes?: number }
// Today's photo time (5.1, Spielzeit › Bildzeit) for the Telegram bot: as the app's /api/app/photos/time, from the box
// itself (the bot) or with the parents' sign-in. "extend" adds minutes for today, "free" lifts the limit for today;
// the player takes it within a second.
app.post('/api/phototime', localOrElternSession, async (req, res) => {
  const action = req.body?.action
  if (action !== 'extend' && action !== 'free') {
    res.status(400).json({ error: 'action must be extend or free' })
    return
  }
  const change = playtimeConfigOf(req)
  if (!change) {
    res.status(404).json({ error: 'no such user' })
    return
  }
  let error: string | null = null
  try {
    await change((cfg) => {
      error = applyPhotoTimeAction(cfg as Record<string, unknown>, action, req.body?.minutes)
    })
  } catch (err) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/phototime failed:`, err)
    res.status(500).json({ error: 'internal error' })
    return
  }
  if (error) {
    res.status(400).json({ error })
    return
  }
  console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/phototime ${action}${action === 'extend' ? ` +${req.body?.minutes} min` : ''}`)
  res.status(200).json({ ok: true })
})

// POST /api/tiletime  body: { key, action: 'extend' | 'free', minutes?: number }
// Today's time of a tile with a day's limit (5.1, "Kachel-Limit") for the Telegram bot: as the app's
// /api/app/tiles/time, from the box itself (the bot) or with the parents' sign-in.
app.post('/api/tiletime', localOrElternSession, async (req, res) => {
  const action = req.body?.action
  const change = playtimeConfigOf(req)
  if (!change) {
    res.status(404).json({ error: 'no such user' })
    return
  }
  let error: string | null = null
  try {
    await change((cfg) => {
      error = applyTileTimeAction(cfg as Record<string, unknown>, req.body?.key, action, req.body?.minutes)
    })
  } catch (err) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/tiletime failed:`, err)
    res.status(500).json({ error: 'internal error' })
    return
  }
  if (error) {
    res.status(400).json({ error })
    return
  }
  console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/tiletime ${action}${action === 'extend' ? ` +${req.body?.minutes} min` : ''}`)
  res.status(200).json({ ok: true })
})

// POST /api/quiethours/now  body: { minutes?: number }
// Sets `playbackOverride.forceBlockUntil = now + minutes*60_000`. Forces playback
// off immediately (kid sees the override overlay). Default 60 min.
app.post('/api/quiethours/now', localOrElternSession, async (req, res) => {
  const minutes = req.body?.minutes !== undefined ? Number(req.body.minutes) : 60
  if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 1440) {
    res.status(400).json({ error: 'minutes must be a positive number <= 1440' })
    return
  }
  const until = Date.now() + minutes * 60_000
  try {
    await updateMupiboxConfig((cfg) => {
      let ov = cfg.playbackOverride as Record<string, unknown> | undefined
      if (!ov || typeof ov !== 'object') {
        ov = {}
        cfg.playbackOverride = ov
      }
      ov.forceBlockUntil = until
      // ... and "quiet now" ends a running release (see /api/playtime/release)
      ov.allowUntil = 0
    })
    console.log(
      `${new Date().toLocaleString()}: [MuPiBox-Server] /api/quiethours/now for ${minutes} min (until ${new Date(until).toLocaleString()})`,
    )
    res.status(200).json({ ok: true, minutes, until })
  } catch (err) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/quiethours/now failed:`, err)
    res.status(500).json({ error: 'internal error' })
  }
})

// POST /api/playtime/override/clear - ends a parent's "quiet now" or "release" early: the planned times and the daily
// limit count again at once (before, the only way out of "quiet now" was a release, which also lifted the limit)
app.post('/api/playtime/override/clear', localOrElternSession, async (_req, res) => {
  try {
    await updateMupiboxConfig((cfg) => {
      const ov = cfg.playbackOverride as Record<string, unknown> | undefined
      if (ov && typeof ov === 'object') {
        ov.forceBlockUntil = 0
        ov.allowUntil = 0
      }
    })
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/playtime/override/clear`)
    res.status(200).json({ ok: true })
  } catch (err) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/playtime/override/clear failed:`, err)
    res.status(500).json({ error: 'internal error' })
  }
})

app.get('/api/activeresume', (_req, res) => {
  // active_resume.json is a symlink that scripts/mupibox/check_network.sh
  // creates the first time the network state is determined. Until that runs
  // (briefly after boot) the symlink is missing — without an explicit empty
  // response the request hung silently and the resume page stuck on Loading.
  if (!fs.existsSync(activeresumeFile)) {
    res.json([])
    return
  }
  jsonfile.readFile(activeresumeFile, (error, data) => {
    if (error) {
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error /api/activeresume read active_resume.json`)
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${error}`)
      res.json([])
    } else {
      // Lazy back-fill in-memory: legacy entries written before the
      // lastPlayedAt field gain synthetic stamps so frontend's DESC sort
      // produces the same visible order as the old blind .reverse() until
      // a real save persists a fresh stamp. No write here — file gets the
      // back-fill on the next /api/addresume call.
      if (Array.isArray(data)) backfillLastPlayedAt(data, Date.now())
      res.json(data)
    }
  })
})

/** The IPv6 addresses of an adapter that other devices can reach (global and ULA - not fe80:: link-local) */
function ipv6AddressesOf(name: string): string[] {
  return (os.networkInterfaces()[name] ?? []).filter((a) => a.family === 'IPv6' && !a.internal && !/^fe[89ab]/i.test(a.address)).map((a) => a.address)
}

app.get('/api/network', (_req, res) => {
  if (fs.existsSync(networkFile)) {
    tryReadFile(networkFile)
      .then((data) => {
        // (plus the adapter's IPv6 addresses as they are now - not the link-local fe80:: ones, which every adapter has)
        const n = data as { interface?: unknown } | null
        const ipv6 = typeof n?.interface === 'string' ? ipv6AddressesOf(n.interface) : []
        res.json(n && typeof n === 'object' && ipv6.length ? { ...n, ipv6 } : data)
      })
      .catch((error) => {
        console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error /api/network read network.json`)
        console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${error}`)
        res.status(500).send('Internal Server Error')
      })
  } else {
    res.status(404).send(`File Not Found: ${networkFile}`)
  }
})

// The test of a new display model (app: Display-Modell): the display asks whether one runs and confirms it - from the
// box itself only (its kiosk)
app.get('/api/display-test', localOnly, async (_req, res) => {
  res.json(await displayTestState())
})
app.post('/api/display-test/confirm', localOnly, async (_req, res) => {
  res.json({ ok: await confirmDisplayTest() })
})

app.get('/api/monitor', (req, res) => {
  const isLocalhost = isLoopback(req) || (!viaProxy(req) && req.hostname.indexOf('localhost') !== -1)

  if (fs.existsSync(monitorFile) && isLocalhost) {
    jsonfile.readFile(monitorFile, (error, data) => {
      if (error) {
        console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error /api/monitor read monitor.json`)
        console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${error}`)
        res.json({ monitor: 'On' })
      } else {
        res.json(data)
      }
    })
  } else {
    res.json({ monitor: 'On' })
  }
})

app.get('/api/albumstop', (_req, res) => {
  if (fs.existsSync(albumstopFile)) {
    jsonfile.readFile(albumstopFile, (error, data) => {
      if (error) {
        console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error /api/albumstop read albumstop.json`)
        console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${error}`)
        res.json({})
      } else {
        res.json(data)
      }
    })
  } else {
    res.json({})
  }
})

app.get('/api/wlan', (_req, res) => {
  // Same shape as /api/data and /api/mupihat — empty array when the file
  // hasn't been written yet, instead of an open connection that never closes.
  if (!fs.existsSync(wlanFile)) {
    res.json([])
    return
  }
  jsonfile.readFile(wlanFile, (error, data) => {
    if (error) {
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error /api/wlan read wlan.json`)
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${error}`)
      res.json([])
    } else {
      // Queued entries carry the WiFi password in plain text; nobody reading this needs it.
      res.json(redactSecrets(data))
    }
  })
})

app.post('/api/addwlan', (req, res) => {
  // Same rule as add_wifi.sh (and WPA itself): no password = open network, else 8..63 characters.
  const pw = req.body?.pw
  if (pw !== undefined && pw !== '' && (typeof pw !== 'string' || pw.length < 8 || pw.length > 63)) {
    res.status(400).send('WiFi password must be 8 to 63 characters')
    return
  }
  jsonfile.readFile(wlanFile, (error, data) => {
    let out = data

    if (error) out = []
    out.push(req.body)

    writeJsonAtomic(wlanFile, out, (writeError) => {
      // The previous code did `if (writeError) throw error` — async-throw
      // inside a node-style callback isn't catchable by Express, so it
      // crashed the entire backend-api process. Send a 500 instead.
      if (writeError) {
        console.error(
          `${new Date().toLocaleString()}: [MuPiBox-Server] /api/addwlan write failed:`,
          writeError,
        )
        res.status(500).send('Failed to persist WLAN entry')
        return
      }
      res.status(200).send('ok')
    })
  })
})

// --------------------------------------------
// WiFi: already configured networks (wpa_supplicant)
// --------------------------------------------

interface WifiConfiguredNetwork {
  id: number
  ssid: string
  current: boolean
}

function parseWpaCliNetworks(stdout: string): WifiConfiguredNetwork[] {
  return stdout
    .split('\n')
    .slice(1) // header line: "network id / ssid / bssid / flags"
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const parts = line.split('\t')
      return {
        id: Number.parseInt(parts[0], 10),
        ssid: parts[1] ?? '',
        current: (parts[3] ?? '').includes('[CURRENT]'),
      }
    })
    .filter((network) => !Number.isNaN(network.id))
}

// The WiFi adapter in use: a USB adapter if there is one, else the onboard one (mupi_wifi_iface.sh).
// The name is asked for at most every few seconds, an adapter can be plugged in or removed at any time.
let wifiInterfaceCache: { name: string; at: number } | undefined
async function wifiInterface(): Promise<string> {
  if (wifiInterfaceCache && Date.now() - wifiInterfaceCache.at < 3000) {
    return wifiInterfaceCache.name
  }
  let name = 'wlan0'
  try {
    const { stdout } = await execFileAsync('/usr/local/bin/mupibox/mupi_wifi_iface.sh', [])
    if (/^wl[\w.-]+$/.test(stdout.trim())) {
      name = stdout.trim()
    }
  } catch {
    // Without the script the onboard adapter is used, as before.
  }
  wifiInterfaceCache = { name, at: Date.now() }
  return name
}

// Which link carries the default route right now: WiFi, ethernet (a network cable), or none. The WiFi
// settings page uses this to switch itself into a LAN view when the box is connected by cable.
async function activeLink(): Promise<{ type: 'wifi' | 'ethernet' | 'none'; interface?: string }> {
  try {
    const { stdout } = await execFileAsync('ip', ['-4', 'route', 'show', 'default'])
    const routed = /\bdev (\S+)/.exec(stdout)?.[1]
    if (!routed) {
      return { type: 'none' }
    }
    const isWireless = fs.existsSync(`/sys/class/net/${routed}/wireless`)
    return { type: isWireless ? 'wifi' : 'ethernet', interface: routed }
  } catch {
    return { type: 'none' }
  }
}

app.get('/api/network/link', async (_req, res) => {
  try {
    res.json(await activeLink())
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error reading the active link: ${error}`)
    res.status(500).send('error')
  }
})

// Turns the onboard WiFi radio on or off via rfkill (mupi_onboard_wifi.sh), independent of a USB WiFi
// adapter that may also be plugged in. Immediate, no reboot needed.
const ONBOARD_WIFI_SCRIPT = '/usr/local/bin/mupibox/mupi_onboard_wifi.sh'

// The app's switch (app-api/network.ts) also switches the chip off at the start (dtoverlay=disable-wifi): after a restart
// the box had no onboard adapter, the display hid its button - and without LAN or a USB adapter nothing could switch it
// on again. Such a chip counts as there and off; on takes the line out, and the radio comes after a restart.
const onboardWifiBootDisabled = async () => /^dtoverlay=disable-wifi\s*$/m.test(await readFile(await bootConfigPath(), 'utf8').catch(() => ''))

app.get('/api/network/onboard-wifi', async (_req, res) => {
  try {
    const { stdout } = await execFileAsync(ONBOARD_WIFI_SCRIPT, ['status'])
    const status = stdout.trim()
    const bootDisabled = await onboardWifiBootDisabled()
    res.json({ available: status !== 'unavailable' || bootDisabled, enabled: status === 'on' && !bootDisabled, bootDisabled })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error reading onboard WiFi state: ${error}`)
    res.status(500).send('error')
  }
})

/** POST {enabled}: 'ok', or 'reboot' when the chip was off at the start (on after a restart) */
app.post('/api/network/onboard-wifi', localOrElternSession, async (req, res) => {
  try {
    const enabled = Boolean(req.body?.enabled)
    if (enabled && (await onboardWifiBootDisabled())) {
      await execFileAsync('sudo', ['/usr/local/bin/mupibox/set_onboard_wifi.sh', 'on'])
      const { stdout } = await execFileAsync(ONBOARD_WIFI_SCRIPT, ['status'])
      if (stdout.trim() === 'unavailable') return void res.send('reboot')
    }
    await execFileAsync('sudo', [ONBOARD_WIFI_SCRIPT, enabled ? 'on' : 'off'])
    res.send('ok')
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error toggling onboard WiFi: ${error}`)
    res.status(500).send('error')
  }
})

app.get('/api/wifi/configured', async (_req, res) => {
  try {
    const { stdout } = await execFileAsync('sudo', ['wpa_cli', '-i', await wifiInterface(), 'list_networks'])
    res.json(parseWpaCliNetworks(stdout))
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error listing wifi networks: ${error}`)
    res.status(500).send('error')
  }
})

// Every WiFi adapter as it is now, for the WiFi page: the names wlan0 and wlan1 change between starts, so an adapter is
// told by its bus. (Its own wpa_cli answers; one switched off has none.)
async function wifiAdapters() {
  const names = fs.existsSync('/sys/class/net') ? fs.readdirSync('/sys/class/net').filter((n) => /^wlan\d+$/.test(n)).sort() : []
  return Promise.all(
    names.map(async (name) => {
      const base = `/sys/class/net/${name}`
      let usb: boolean | null = null
      let mac: string | undefined
      try {
        usb = fs.realpathSync(`${base}/device`).includes('/usb')
        mac = fs.readFileSync(`${base}/address`, 'utf8').trim()
      } catch {
        // gone again
      }
      // (1 s each: an adapter that hangs must not hold up the status of the one in use - the display asks every 3 s)
      let status = ''
      let hanging = false
      try {
        status = (await execFileAsync('sudo', ['wpa_cli', '-i', name, 'status'], { timeout: 1000 })).stdout
      } catch (error) {
        // no wpa_supplicant on it, or no answer
        hanging = (error as { killed?: boolean }).killed === true
      }
      const field = (key: string) => new RegExp('^' + key + '=(.*)$', 'm').exec(status)?.[1]
      const state = field('wpa_state') ?? (hanging ? 'UNKNOWN' : 'INTERFACE_DISABLED')
      const connected = state === 'COMPLETED'
      let signalDbm: number | undefined
      let gateway: string | undefined
      if (connected) {
        try {
          const rssi = /^RSSI=(-?\d+)/m.exec((await execFileAsync('sudo', ['wpa_cli', '-i', name, 'signal_poll'], { timeout: 1000 })).stdout)?.[1]
          signalDbm = rssi === undefined ? undefined : Number.parseInt(rssi, 10)
        } catch {
          // no signal value right now
        }
        try {
          gateway = /via (\S+)/.exec((await execFileAsync('ip', ['-4', 'route', 'show', 'default', 'dev', name], { timeout: 1000 })).stdout)?.[1]
        } catch {
          // no default route on this adapter
        }
      }
      const frequency = field('freq')
      return {
        interface: name,
        usb,
        mac,
        state,
        ssid: connected ? decodeWpaSsid(field('ssid') ?? '') : undefined,
        band: connected && frequency ? wifiBandOf(Number.parseInt(frequency, 10)) : undefined,
        ip: connected ? field('ip_address') : undefined,
        gateway,
        signalDbm,
        signal: signalDbm === undefined ? undefined : wifiSignalPercent(signalDbm),
      }
    }),
  )
}

// The WiFi link as it is right now, for the WiFi page: network.json is only rewritten by a cron job every
// 30 seconds, so a network change would show up there with a delay - and it names the adapter that is not
// necessarily the one in use.
app.get('/api/wifi/status', async (_req, res) => {
  try {
    const wifi = await wifiInterface()
    const { stdout } = await execFileAsync('sudo', ['wpa_cli', '-i', wifi, 'status'])
    const field = (name: string) => new RegExp('^' + name + '=(.*)$', 'm').exec(stdout)?.[1]
    const state = field('wpa_state') ?? 'UNKNOWN'
    const connected = state === 'COMPLETED'
    let signalDbm: number | undefined
    if (connected) {
      try {
        const { stdout: poll } = await execFileAsync('sudo', ['wpa_cli', '-i', wifi, 'signal_poll'])
        const rssi = /^RSSI=(-?\d+)/m.exec(poll)?.[1]
        signalDbm = rssi === undefined ? undefined : Number.parseInt(rssi, 10)
      } catch {
        // no signal value right now
      }
    }
    let gateway: string | undefined
    try {
      const { stdout: route } = await execFileAsync('ip', ['-4', 'route', 'show', 'default', 'dev', wifi])
      gateway = /via (\S+)/.exec(route)?.[1]
    } catch {
      // no default route on this adapter
    }
    const frequency = field('freq')
    res.json({
      interface: wifi,
      state,
      // (wpa_cli prints a name with an umlaut as \xNN per byte)
      ssid: connected ? decodeWpaSsid(field('ssid') ?? '') : undefined,
      band: connected && frequency ? wifiBandOf(Number.parseInt(frequency, 10)) : undefined,
      ip: connected ? field('ip_address') : undefined,
      gateway: connected ? gateway : undefined,
      signalDbm,
      signal: signalDbm === undefined ? undefined : wifiSignalPercent(signalDbm),
      adapters: await wifiAdapters(),
    })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error reading wifi status: ${error}`)
    res.status(500).send('error')
  }
})

// Rough dBm -> percent (-100 dBm = 0 %, -50 dBm and better = 100 %).
function wifiSignalPercent(signalDbm: number): number {
  return Math.min(100, Math.max(0, 2 * (signalDbm + 100)))
}

// Which band the box may use for a saved network: both (auto) or only one of them. Kept in the network's
// freq_list in wpa_supplicant.conf.
type WifiBandChoice = 'auto' | '2.4' | '5'
const WIFI_BAND_FREQUENCIES: Record<'2.4' | '5', number[]> = {
  '2.4': [2412, 2417, 2422, 2427, 2432, 2437, 2442, 2447, 2452, 2457, 2462, 2467, 2472],
  '5': [
    5180, 5200, 5220, 5240, 5260, 5280, 5300, 5320, 5500, 5520, 5540, 5560, 5580, 5600, 5620, 5640, 5660, 5680, 5700, 5720,
    5745, 5765, 5785, 5805, 5825, 5845, 5865, 5885, // incl. U-NII-4 (channels 169-177): a router there was cut off with "5 GHz"
  ],
}

// This wpa_supplicant takes a network's freq_list from wpa_cli and reads it from the config file, but does not
// write it back: every save_config drops it. The band choice is therefore kept in the file by MuPiBox itself,
// as one entry per network block (in file order = the order of wpa_cli list_networks), and put back after each
// save_config (wifiSaveConfig). It is only read from the file when wpa_supplicant starts.
const WPA_CONF = '/etc/wpa_supplicant/wpa_supplicant.conf'
interface WifiBandEntry {
  ssid: string | undefined
  frequencies: string // "2412 2417 ..." or '' for both bands
}

function wifiBlocks(text: string): { ssid: string | undefined; body: string }[] {
  return [...text.matchAll(/network\s*=\s*\{([\s\S]*?)\n\s*\}/g)].map((m) => ({
    ssid: /^\s*ssid="(.*)"\s*$/m.exec(m[1])?.[1],
    body: m[1],
  }))
}

function wifiFrequenciesOf(body: string): string {
  const list = /^\s*freq_list=(?:"([^"]*)"|(.*))\s*$/m.exec(body)
  return (list?.[1] ?? list?.[2] ?? '').trim()
}

// The file is often root:root 600 (add_wifi.sh sets that), so it is read through sudo.
async function readWpaConf(): Promise<string> {
  const { stdout } = await execFileAsync('sudo', ['cat', WPA_CONF])
  return stdout
}

async function wifiBandEntries(): Promise<WifiBandEntry[]> {
  try {
    return wifiBlocks(await readWpaConf()).map((b) => ({ ssid: b.ssid, frequencies: wifiFrequenciesOf(b.body) }))
  } catch {
    return []
  }
}

// Writes the entries' freq_list lines into the config file (block by block, only where the SSID still matches).
async function wifiWriteBandEntries(entries: WifiBandEntry[]): Promise<void> {
  const text = await readWpaConf()
  // Nothing to put back and nothing to remove: leave the file alone.
  if (!entries.some((e) => e.frequencies) && !/^s*freq_list=/m.test(text)) return
  let index = 0
  const updated = text.replace(/(network\s*=\s*\{)([\s\S]*?)(\n\s*\})/g, (whole, open: string, body: string, close: string) => {
    const entry = entries[index++]
    const ssid = /^\s*ssid="(.*)"\s*$/m.exec(body)?.[1]
    if (!entry || entry.ssid !== ssid) return whole
    const without = body.replace(/\n[ \t]*freq_list=.*/g, '')
    return `${open}${without}${entry.frequencies ? `\n\tfreq_list=${entry.frequencies}` : ''}${close}`
  })
  if (updated === text) return
  const tmpPath = `/tmp/.wpa_supplicant.${process.pid}.${Date.now()}.conf`
  const nextPath = `${WPA_CONF}.mupibox-new`
  await writeFile(tmpPath, updated, { mode: 0o600 })
  try {
    // Replaced atomically (new file next to it, same owner and mode, then rename): a cp truncated the file
    // first, and a power cut in that moment (box on battery) left the box without any WLAN after reboot.
    await execFileAsync('sudo', ['cp', tmpPath, nextPath])
    await execFileAsync('sudo', ['chown', '--reference', WPA_CONF, nextPath])
    await execFileAsync('sudo', ['chmod', '--reference', WPA_CONF, nextPath])
    await execFileAsync('sudo', ['mv', '-f', nextPath, WPA_CONF])
  } finally {
    await fs.promises.rm(tmpPath, { force: true })
  }
}

// wpa_cli save_config, keeping the band choices. adjust() changes the entries first (a network removed, a band set).
// One save at a time: two requests at once (a double tap, delete + band) read and wrote the file over each other.
let wifiSaveChain: Promise<unknown> = Promise.resolve()
// Returns false if the network change was saved but the band choices could not be put back into the file: the
// save itself worked, so deleting a network or changing a password must not fail because of that.
function wifiSaveConfig(wifi: string, adjust?: (entries: WifiBandEntry[]) => void): Promise<boolean> {
  const run = wifiSaveChain.then(async () => {
    const entries = await wifiBandEntries()
    adjust?.(entries)
    await execFileAsync('sudo', ['wpa_cli', '-i', wifi, 'save_config'])
    await wifiConfigPrivate()
    try {
      await wifiWriteBandEntries(entries)
      return true
    } catch (error) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Could not keep the WLAN band choices: ${error}`)
      return false
    } finally {
      await wifiSyncOthers(wifi)
    }
  })
  wifiSaveChain = run.catch(() => undefined)
  return run
}

// The band choice of every saved network, in the order of wpa_cli list_networks. A position whose SSID does not
// match its block counts as 'auto'.
async function wifiBandChoices(ssidsInOrder: string[]): Promise<WifiBandChoice[]> {
  const entries = await wifiBandEntries()
  return ssidsInOrder.map((ssid, index) => {
    const entry = entries[index]
    if (!entry || (entry.ssid !== undefined && entry.ssid !== ssid) || !entry.frequencies) return 'auto'
    const bands = new Set(
      entry.frequencies
        .split(/\s+/)
        .map((f) => wifiBandOf(Number.parseInt(f, 10)))
        .filter((b) => b !== undefined),
    )
    return bands.size === 1 && bands.has('2.4') ? '2.4' : bands.size === 1 && bands.has('5') ? '5' : 'auto'
  })
}

// The ethernet stanza of /etc/network/interfaces (DietPi's ifupdown config), for the LAN view of the WiFi
// settings page. address/netmask/gateway are kept even in dhcp mode (ifupdown ignores them there) so DietPi's
// own dietpi-config screen and MuPiBox's admin UI recall the same values when switching back to static.
const INTERFACES_FILE = '/etc/network/interfaces'
interface EthernetConfig {
  iface: string
  dhcp: boolean
  ip: string
  mask: string
  gateway: string
  dns: string
}

// DietPi 10 (Debian 13) keeps each adapter in a file of its own (interfaces.d/eth0.conf, read by "source
// interfaces.d/*"): the LAN view answered "no ethernet interface configured" there, and its switch did nothing
const INTERFACES_D = '/etc/network/interfaces.d'

async function catFile(file: string): Promise<string> {
  const { stdout } = await execFileAsync('sudo', ['cat', file])
  return stdout
}

// The file with the ethernet stanza: /etc/network/interfaces, else interfaces.d/eth*.conf
async function ethernetInterfacesPath(): Promise<string> {
  if (parseEthernetStanza(await catFile(INTERFACES_FILE))) return INTERFACES_FILE
  let names: string[] = []
  try {
    names = (await fs.promises.readdir(INTERFACES_D)).filter((n) => /^eth\w*\.conf$/.test(n)).sort()
  } catch {
    // no interfaces.d
  }
  for (const name of names) {
    const file = path.join(INTERFACES_D, name)
    if (parseEthernetStanza(await catFile(file).catch(() => ''))) return file
  }
  return INTERFACES_FILE
}

async function readInterfacesFile(): Promise<string> {
  return catFile(await ethernetInterfacesPath())
}

// Finds the "iface ethN inet dhcp|static" line and the address/netmask/gateway/dns-nameservers lines that
// follow it (dns-nameservers may be commented out, DietPi's way of disabling it without losing the value).
function parseEthernetStanza(text: string): (EthernetConfig & { blockStart: number; blockEnd: number }) | null {
  const ifaceMatch = /^iface[ \t]+(eth\w*)[ \t]+inet[ \t]+(dhcp|static)[ \t]*$/m.exec(text)
  if (!ifaceMatch || ifaceMatch.index === undefined) {
    return null
  }
  const blockStart = ifaceMatch.index
  const rest = text.slice(blockStart + ifaceMatch[0].length)
  // (the resolver line of a static stanza belongs to it too - else it stayed behind as a stray line at every save)
  const bodyMatch = /^((?:\n[ \t]*#?[ \t]*(?:(?:address|netmask|gateway|dns-nameservers)[ \t]+\S+|up printf 'nameserver %s\\n' \S+(?:[ \t]+\S+)* > \/etc\/resolv\.conf))*)/.exec(rest)
  const body = bodyMatch?.[0] ?? ''
  // (dns-nameservers may name several servers - all of them kept, as written)
  const field = (name: string) => new RegExp(`^[ \t]*#?[ \t]*${name}[ \t]+(\\S+(?:[ \t]+\\S+)*)`, 'm').exec(body)?.[1]?.trim() ?? ''
  return {
    iface: ifaceMatch[1],
    dhcp: ifaceMatch[2] === 'dhcp',
    ip: field('address'),
    mask: field('netmask'),
    gateway: field('gateway'),
    dns: field('dns-nameservers'),
    blockStart,
    blockEnd: blockStart + ifaceMatch[0].length + body.length,
  }
}

function renderEthernetStanza(cfg: EthernetConfig): string {
  const lines = [`iface ${cfg.iface} inet ${cfg.dhcp ? 'dhcp' : 'static'}`]
  if (cfg.ip) lines.push(`address ${cfg.ip}`)
  if (cfg.mask) lines.push(`netmask ${cfg.mask}`)
  if (cfg.gateway) lines.push(`gateway ${cfg.gateway}`)
  // Kept but commented out under dhcp, same as DietPi does, so a later switch to static recalls it.
  if (cfg.dns) lines.push(`${cfg.dhcp ? '#' : ''}dns-nameservers ${cfg.dns}`)
  // (dns-nameservers alone does nothing on the box - there is no resolvconf; the resolver is written when the cable
  // comes up, as the WiFi does it for a fixed address. cfg.dns is one to three checked IPv4 addresses - printf
  // repeats its format for each of them, a line per server.)
  if (!cfg.dhcp && cfg.dns) lines.push(`up printf 'nameserver %s\\n' ${cfg.dns} > /etc/resolv.conf`)
  return lines.join('\n')
}

async function writeEthernetConfig(next: EthernetConfig): Promise<void> {
  const file = await ethernetInterfacesPath()
  const text = await catFile(file)
  const parsed = parseEthernetStanza(text)
  if (!parsed) {
    throw new Error('no ethernet interface configured in /etc/network/interfaces')
  }
  const updated = text.slice(0, parsed.blockStart) + renderEthernetStanza({ ...next, iface: parsed.iface }) + text.slice(parsed.blockEnd)
  if (updated === text) {
    return
  }
  const tmpPath = `/tmp/.interfaces.${process.pid}.${Date.now()}`
  // (in /etc/network, not next to a file in interfaces.d: everything in there is read as a definition - a new version
  // left there by a power cut would have been one)
  const nextPath = path.join(path.dirname(INTERFACES_FILE), `.${path.basename(file)}.mupibox-new`)
  await writeFile(tmpPath, updated, { mode: 0o644 })
  try {
    // Same atomic replace as the WPA config (new file next to it, same owner and mode, then rename) so a
    // power cut mid-write cannot leave the box without a valid interfaces file.
    await execFileAsync('sudo', ['cp', tmpPath, nextPath])
    await execFileAsync('sudo', ['chown', '--reference', file, nextPath])
    await execFileAsync('sudo', ['chmod', '--reference', file, nextPath])
    await execFileAsync('sudo', ['mv', '-f', nextPath, file])
  } finally {
    await fs.promises.rm(tmpPath, { force: true })
  }
}

// One save at a time, same reasoning as wifiSaveConfig: two requests at once could read and write the file
// over each other.
let ethernetSaveChain: Promise<unknown> = Promise.resolve()
function saveEthernetConfig(next: EthernetConfig): Promise<void> {
  const run = ethernetSaveChain.then(() => writeEthernetConfig(next))
  ethernetSaveChain = run.catch(() => undefined)
  return run
}

const IPV4_PATTERN = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/

app.get('/api/network/ethernet', async (_req, res) => {
  try {
    const parsed = parseEthernetStanza(await readInterfacesFile())
    if (!parsed) {
      res.status(404).send('no ethernet interface configured')
      return
    }
    let currentIp: string | undefined
    let currentGateway: string | undefined
    try {
      const { stdout } = await execFileAsync('ip', ['-4', 'addr', 'show', parsed.iface])
      currentIp = /inet (\S+)\//.exec(stdout)?.[1]
    } catch {
      // interface down or unknown
    }
    try {
      const { stdout } = await execFileAsync('ip', ['-4', 'route', 'show', 'default', 'dev', parsed.iface])
      currentGateway = /via (\S+)/.exec(stdout)?.[1]
    } catch {
      // no default route on this interface
    }
    let linkUp = false
    let carrier: boolean | null = null
    try {
      const { stdout } = await execFileAsync('ip', ['link', 'show', parsed.iface])
      linkUp = /<[^>]*\bUP\b[^>]*>/.test(stdout)
      // (a cable with a link: LOWER_UP - only told while the port is up; a port switched off sees no cable)
      if (linkUp) carrier = /<[^>]*\bLOWER_UP\b[^>]*>/.test(stdout)
    } catch {
      // interface unknown
    }
    res.json({
      interface: parsed.iface,
      dhcp: parsed.dhcp,
      ip: parsed.ip,
      mask: parsed.mask,
      gateway: parsed.gateway,
      dns: parsed.dns,
      currentIp,
      currentIpv6: ipv6AddressesOf(parsed.iface),
      currentGateway,
      mac: fs.existsSync(`/sys/class/net/${parsed.iface}/address`) ? fs.readFileSync(`/sys/class/net/${parsed.iface}/address`, 'utf8').trim() : undefined,
      linkUp,
      // a cable plugged in (null: not known - the port is down)
      carrier,
      // switched off (POST /power): stays down, also after a restart
      off: fs.existsSync(LAN_OFF_FILE),
    })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error reading ethernet config: ${error}`)
    res.status(500).send('error')
  }
})

app.post('/api/network/ethernet', localOrElternSession, async (req, res) => {
  try {
    // (the string 'false' is DHCP off, not on)
    const dhcp = req.body?.dhcp === true || req.body?.dhcp === 'true' || req.body?.dhcp === 1 || req.body?.dhcp === '1'
    const ip = String(req.body?.ip ?? '').trim()
    const mask = String(req.body?.mask ?? '').trim()
    const gateway = String(req.body?.gateway ?? '').trim()
    // (several DNS servers, separated by spaces - as dietpi-config writes them - are kept as they are)
    const dns = String(req.body?.dns ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 3)
      .join(' ')
    // Every field given is checked - under DHCP too: the stanza keeps the static values (DietPi's way, a later switch
    // to static recalls them), and one not checked there could carry a line break, which made a line of its own in
    // /etc/network/interfaces - run as root at the next ifup. The router is optional: a PC plugged straight into the
    // box is none - without it the box sets no default route over the cable, and the internet stays with the WiFi.
    const given: [string, string][] = [
      ['Static IP', ip],
      ['Static mask', mask],
      ['Static gateway', gateway],
      ['Static DNS', dns],
    ]
    for (const [label, value] of given) {
      if (value && !value.split(' ').every((v) => IPV4_PATTERN.test(v))) {
        res.status(400).send(`${label} is not a valid IPv4 address`)
        return
      }
    }
    if (!dhcp && (!ip || !mask)) {
      res.status(400).send('Static IP and mask are needed')
      return
    }
    const parsed = parseEthernetStanza(await readInterfacesFile())
    if (!parsed) {
      res.status(404).send('no ethernet interface configured')
      return
    }
    await saveEthernetConfig({ iface: parsed.iface, dhcp, ip, mask, gateway, dns })
    res.send('ok')
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error saving ethernet config: ${error}`)
    res.status(500).send('error')
  }
})

const LAN_OFF_FILE = '/etc/mupibox/lan.off'

// Brings the ethernet port itself up or down (administratively), independent of its DHCP/STATIC config.
// Immediate - unlike /restart above, this can cut a connection that is currently going over this same
// interface (e.g. the admin page reached through the LAN cable) with no way to undo it remotely.
app.post('/api/network/ethernet/power', localOrElternSession, async (req, res) => {
  try {
    const enabled = Boolean(req.body?.enabled)
    const parsed = parseEthernetStanza(await readInterfacesFile())
    if (!parsed) {
      res.status(404).send('no ethernet interface configured')
      return
    }
    // (the switch is kept in LAN_OFF_FILE: mupi_ethernet.sh leaves the port down while it exists, also after a
    // restart - a port only set down was taken for a pulled cable and set up again at once)
    if (enabled) {
      await execFileAsync('sudo', ['rm', '-f', LAN_OFF_FILE])
      await execFileAsync('sudo', ['ip', 'link', 'set', parsed.iface, 'up'])
    } else {
      await execFileAsync('sudo', ['touch', LAN_OFF_FILE])
      await execFileAsync('sudo', ['ip', 'link', 'set', parsed.iface, 'down'])
    }
    res.send('ok')
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error powering ethernet ${req.body?.enabled ? 'up' : 'down'}: ${error}`)
    res.status(500).send('error')
  }
})

// The display's WiFi page: a fixed address per WiFi network (/api/wifi/static*), fetching the address anew
// (/api/network/dhcp/renew) - see app-api/wifi-static.ts and app-api/network.ts
registerDisplayNetworkRoutes(app, localOrElternSession)

// Restarts the ethernet interface so a saved config takes effect, mirroring the WiFi "Restart" button.
app.post('/api/network/ethernet/restart', localOrElternSession, async (_req, res) => {
  try {
    const parsed = parseEthernetStanza(await readInterfacesFile())
    if (!parsed) {
      res.status(404).send('no ethernet interface configured')
      return
    }
    // (ifup@eth0.service starts nothing any more, see config/services/ifup@eth0.service.d/mupibox.conf: the new
    // config is applied by taking the interface down and up here; a port switched off stays off)
    if (!fs.existsSync(LAN_OFF_FILE)) {
      await execFileAsync('sudo', ['ifdown', '--force', parsed.iface]).catch(() => undefined)
      await execFileAsync('sudo', ['ip', 'link', 'set', parsed.iface, 'up'])
      // (not --allow=hotplug: DietPi 10 writes eth0 without allow-hotplug when it was set up over WiFi - ifup then did
      // nothing; LAN on/off is the box's own switch, lan.off)
      await execFileAsync('sudo', ['ifup', parsed.iface], { timeout: 30000 }).catch(() => undefined)
      execFile('sudo', ['/usr/local/bin/mupibox/mupi_wifi_select.sh'], { timeout: 300000 }, () => undefined)
    }
    res.send('ok')
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error restarting ethernet: ${error}`)
    res.status(500).send('error')
  }
})

interface WifiNetworkInfo {
  ssid: string
  id?: number
  current: boolean
  available: boolean
  signalDbm?: number
  signal?: number
  secured?: boolean
  bands?: string[] // bands the network is available on ("2.4", "5", "6")
  connectedBand?: string // the band in use, for the connected network only
  band?: WifiBandChoice // saved networks: which band the box may use for it
}

// Networks in range (strongest first) merged with the saved ones; saved networks
// that are not in range are listed last and marked as not available.
app.get('/api/wifi/networks', async (req, res) => {
  try {
    if (req.query.refresh !== '0') {
      try {
        await execFileAsync('sudo', ['wpa_cli', '-i', await wifiInterface(), 'scan'])
        await new Promise((resolve) => setTimeout(resolve, 3500))
      } catch {
        // A scan may already be running or the adapter busy - the last results are still usable.
      }
    }

    const { stdout: configuredOutput } = await execFileAsync('sudo', ['wpa_cli', '-i', await wifiInterface(), 'list_networks'])
    let scanned = new Map<string, WifiScanEntry>()
    try {
      const { stdout: scanOutput } = await execFileAsync('sudo', ['wpa_cli', '-i', await wifiInterface(), 'scan_results'])
      scanned = parseWpaCliScanResults(scanOutput)
    } catch (error) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error reading wifi scan results: ${error}`)
    }

    // The band the box is connected on right now.
    let connectedBand: string | undefined
    try {
      const { stdout: statusOutput } = await execFileAsync('sudo', ['wpa_cli', '-i', await wifiInterface(), 'status'])
      const frequency = /^freq=(\d+)/m.exec(statusOutput)?.[1]
      connectedBand = frequency ? wifiBandOf(Number.parseInt(frequency, 10)) : undefined
    } catch {
      // Not connected or wpa_cli busy: no band to show.
    }

    const networks: WifiNetworkInfo[] = []
    const configuredNetworks = parseWpaCliNetworks(configuredOutput)
    const bandChoices = await wifiBandChoices(configuredNetworks.map((n) => n.ssid))
    for (const [position, configured] of configuredNetworks.entries()) {
      const ssid = decodeWpaSsid(configured.ssid)
      const found = scanned.get(ssid)
      scanned.delete(ssid)
      networks.push({
        ssid,
        id: configured.id,
        current: configured.current,
        // The connected network is in range by definition, even if the scan missed it.
        available: found !== undefined || configured.current,
        signalDbm: found?.signalDbm,
        signal: found ? wifiSignalPercent(found.signalDbm) : undefined,
        secured: found?.secured,
        bands: found?.bands,
        connectedBand: configured.current ? connectedBand : undefined,
        band: bandChoices[position],
      })
    }
    for (const [ssid, found] of scanned) {
      networks.push({
        ssid,
        current: false,
        available: true,
        signalDbm: found.signalDbm,
        signal: wifiSignalPercent(found.signalDbm),
        secured: found.secured,
        bands: found.bands,
      })
    }

    networks.sort((a, b) => {
      if (a.available !== b.available) {
        return a.available ? -1 : 1
      }
      return (b.signalDbm ?? -200) - (a.signalDbm ?? -200) || a.ssid.localeCompare(b.ssid)
    })
    res.json(networks)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error listing wifi networks: ${error}`)
    res.status(500).send('error')
  }
})

app.delete('/api/wifi/configured/:id', async (req, res) => {
  const id = Number.parseInt(req.params.id, 10)
  if (Number.isNaN(id)) {
    res.status(400).send('invalid id')
    return
  }

  try {
    const wifi = await wifiInterface()
    const { stdout } = await execFileAsync('sudo', ['wpa_cli', '-i', wifi, 'list_networks'])
    const position = parseWpaCliNetworks(stdout).findIndex((n) => n.id === id)
    await execFileAsync('sudo', ['wpa_cli', '-i', wifi, 'remove_network', String(id)])
    await wifiSaveConfig(wifi, (entries) => {
      if (position >= 0) entries.splice(position, 1)
    })
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Removed wifi network ${id}`)
    res.status(200).send('ok')
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error removing wifi network ${id}: ${error}`)
    res.status(500).send('error')
  }
})

// Lets the box use only the 2.4 or only the 5 GHz band for a saved network, or both again ('auto').
// Only makes sense for a network that is broadcast on both bands; the page offers it only then.
app.post('/api/wifi/configured/:id/band', async (req, res) => {
  const id = Number.parseInt(req.params.id, 10)
  const band: unknown = req.body?.band
  if (Number.isNaN(id) || (band !== 'auto' && band !== '2.4' && band !== '5')) {
    res.status(400).send('invalid request')
    return
  }

  try {
    const wifi = await wifiInterface()
    const { stdout } = await execFileAsync('sudo', ['wpa_cli', '-i', wifi, 'list_networks'])
    const saved = parseWpaCliNetworks(stdout)
    const position = saved.findIndex((n) => n.id === id)
    if (position < 0) {
      res.status(404).send('unknown network')
      return
    }
    const frequencies = band === 'auto' ? [] : WIFI_BAND_FREQUENCIES[band]
    // The choice belongs to the network, not to one profile: a network saved twice under the same name (added
    // again) would otherwise stay usable on the other band through the profile that was not changed -
    // wpa_supplicant simply connects with the better one. (Only the exact same name counts.)
    const sameNetwork = saved.map((network, index) => ({ network, index })).filter(({ network }) => network.ssid === saved[position].ssid)
    for (const { network } of sameNetwork) {
      // In effect at once (an empty value lifts the limit) ...
      await execFileAsync('sudo', ['wpa_cli', '-i', wifi, 'set_network', String(network.id), 'freq_list', frequencies.join(' ')])
    }
    // ... and kept in the file for the next start of wpa_supplicant
    await wifiSaveConfig(wifi, (entries) => {
      for (const { index } of sameNetwork) {
        if (entries[index]) entries[index].frequencies = frequencies.join(' ')
      }
    })
    // Connected right now: connect again so the choice takes effect (a few seconds without network).
    if (sameNetwork.some(({ network }) => network.current)) {
      await execFileAsync('sudo', ['wpa_cli', '-i', wifi, 'reassociate'])
    }
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Wifi network ${id}: band ${band}`)
    res.status(200).send('ok')
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error setting band of wifi network ${id}: ${error}`)
    res.status(500).send('error')
  }
})

app.post('/api/wifi/configured/:id/password', async (req, res) => {
  const id = Number.parseInt(req.params.id, 10)
  const password: string = typeof req.body?.password === 'string' ? req.body.password : ''
  if (Number.isNaN(id) || password.length < 8 || password.length > 63) {
    res.status(400).send('invalid request')
    return
  }

  try {
    // The key for what the network asks for (WPA2, WPA3 or both, see wifiSetPassword): no character of the password can
    // break the command (a quote in it ended the quoted value before)
    const rawSsid = (await execFileAsync('sudo', ['wpa_cli', '-i', await wifiInterface(), 'get_network', String(id), 'ssid'])).stdout.trim()
    const ssid = rawSsid.startsWith('"') ? Buffer.from(decodeWpaSsid(rawSsid.slice(1, -1)), 'utf8') : Buffer.from(rawSsid, 'hex')
    if (ssid.length === 0 || ssid.length > 32) throw new Error(`network ${id}: ssid not readable (${rawSsid})`)
    if (!(await wifiSetPassword(await wifiInterface(), String(id), ssid, password))) throw new Error(`network ${id}: key not set`)
    await execFileAsync('sudo', ['wpa_cli', '-i', await wifiInterface(), 'enable_network', String(id)])
    await wifiSaveConfig(await wifiInterface())
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Updated password for wifi network ${id}`)
    res.status(200).send('ok')
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error updating wifi network ${id}: ${error}`)
    res.status(500).send('error')
  }
})

app.post('/api/add', (req, res) => {
  // (?user=: another user than the one in place - his library, under its own lock; users.ts)
  const lib = libraryOf(req)
  if (!lib) {
    res.status(404).send('no such user')
    return
  }
  const lockResult = acquireLock(lib.lock, '/api/add')
  if (lockResult === 'locked') {
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/add data.json is locked`)
    res.status(200).send('locked')
    return
  }
  if (lockResult === 'error') {
    res.status(200).send('error')
    return
  }
  readLibraryFile(lib, (error, data) => {
    if (error) {
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error /api/add read data.json`)
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${error}`)
      releaseLock(lib.lock, '/api/add')
      res.status(200).send('error')
      return
    }
    // (a data.json that is not a list: said, not thrown - a throw in this callback ended the server, pm2 started it
    // again, and the next attempt did the same)
    if (!Array.isArray(data)) {
      releaseLock(lib.lock, '/api/add')
      res.status(500).send('data.json is not a list')
      return
    }
    // Phase 14a: stamp every Add-Page / Telegram / Admin entry with
    // source='manual'. Smart-Sync uses this discriminator to leave manual
    // entries untouched. The Spotify-sync service (Phase 14b) sets
    // source='spotify-sync' on its own writes and bypasses /api/add.
    const newEntry = { source: 'manual', ...req.body }
    // (a podcast's choice of episodes only in its form - see episode-pick.ts)
    if ('episodePick' in newEntry && !isEpisodePick(newEntry.episodePick)) delete newEntry.episodePick
    if (newEntry.source !== 'manual' && newEntry.source !== 'spotify-sync') {
      newEntry.source = 'manual'
    }
    data.push(newEntry)
    renumberLibrary(data)
    writeJsonAtomic(lib.dataFile, data, (writeError) => {
      releaseLock(lib.lock, '/api/add')
      if (writeError) {
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/add write failed:`, writeError)
        res.status(500).send('error')
        return
      }
      res.status(200).send('ok')
      // a Spotify album added by its link: its name and cover right away (see spotify-album-fill.ts)
      if (isBareAlbum(newEntry)) {
        const fill = lib.current ? albumFillDeps : albumFillDepsOf(lib.dataFile, lib.lock)
        setTimeout(() => void fillSpotifyAlbums(fill, 'added'), 1000)
      }
    })
  })
})

const albumFillDeps: AlbumFillDeps = {
  dataFile,
  dataLock,
  spotify: () => spotifyApiService,
  // (a switch of the user not finished: the library in place is not yet whose the box thinks - see spotifySyncDeps)
  write: (data) =>
    userFiles.read().switching
      ? Promise.reject(new Error('a switch of the user is not finished'))
      : new Promise((resolve, reject) => writeJsonAtomic(dataFile, data, (error) => (error ? reject(error) : resolve()))),
}
// (the library of a user who is not in place: under his own lock - a switch takes it too; gone meanwhile, the fill ends)
const albumFillDepsOf = (file: string, lock: string): AlbumFillDeps => ({
  dataFile: file,
  dataLock: lock,
  spotify: () => spotifyApiService,
  write: (data) => new Promise((resolve, reject) => writeJsonAtomic(file, data, (error) => (error ? reject(error) : resolve()))),
})

// data.json, resume.json and wlan.json were written straight into the target file: a power cut
// or a crash mid-write left a cut-off JSON (the library or the resume list unreadable). Written
// next to the target and renamed over it instead, so a reader sees the old or the new file.
// (json-file.ts: onto the card with fsync, and not at all when the file holds the same already. Two spaces as Smart Sync
// (spotify-sync/apply.ts) and jq in the scripts write it: with 4 here, each of them wrote the same library again)
function writeJsonAtomic(file: string, data: unknown, callback: (error: Error | null) => void): void {
  const text = `${JSON.stringify(data, null, 2)}\n`
  fs.readFile(file, 'utf8', (_readError, before) => {
    if (before === text) {
      callback(null)
      return
    }
    // The library: keep the version this write replaces (a bad edit once wiped an entry and there was nothing to go back to).
    // (another user's library too - the app edits it without a switch; the copies move with his folder)
    if (path.basename(file) === 'data.json') backupBeforeWrite(file)
    writeFileWhole(file, text, { ifChanged: false }).then(
      () => callback(null),
      (error: Error) => callback(error),
    )
  })
}

// Stable composite key for resume entries. Plain `id` matching is unreliable
// because Library/RSS items often don't carry an `id`; without a stable key
// every id-less save would either overwrite the first id-less entry or pile
// up duplicates. Mirror the resolution order frontend uses to dispatch
// playback (playlistid/showid/audiobookid/id), and fall back to artist::title
// as a last resort.
// (a podcast episode by its key: an address that changes with every fetch of the feed gave a second tile for it)
// whether an entry has what it takes to be found again (see /api/addresume)
function resumeEntryKeyed(m: { type?: string; id?: string; playlistid?: string; showid?: string; audiobookid?: string; artist?: string; title?: string; nasPath?: string; libraryPath?: string }): boolean {
  const has = (v: unknown) => typeof v === 'string' && v.length > 0
  switch (m?.type) {
    case 'rss':
      return has(m.id)
    case 'nas':
      return has(m.nasPath) || has(m.id)
    case 'library':
      return has(m.libraryPath) || (has(m.artist) && has(m.title))
    case 'spotify':
      return has(m.id) || has(m.playlistid) || has(m.showid) || has(m.audiobookid)
    default:
      return has(m?.id) || (has(m?.artist) && has(m?.title))
  }
}

const resumeKeyOf = (m: { type?: string; id?: string; playlistid?: string; showid?: string; audiobookid?: string; artist?: string; title?: string }) =>
  [
    m?.type || '',
    m?.playlistid || m?.showid || m?.audiobookid || (m?.type === 'rss' && m?.id ? episodeKey(m.id) : m?.id) || `${m?.artist || ''}::${m?.title || ''}`,
  ].join('|')

// AR5-18: when mplayer fires playlist-finish, backend-player POSTs
// /api/deleteresume to remove the now-completed album from the resume list.
// At the same instant the frontend's player page notices the playback ended
// and POSTs /api/addresume to save "where we last were". The file lock here
// serialises the two writes, but the order is non-deterministic: if
// addresume wins after deleteresume, the resume entry gets resurrected and
// the kid is offered "weiterhören" at the very last second of an album that
// just finished — defeating the whole point of deleteresume on playlist-end.
//
// Mitigation: track recently-deleted composite keys for a short rejection
// window. While a key is in this map, an addresume for that key is silently
// skipped (still 200 ok). 2.5s comfortably covers the worst case: mplayer
// playlist-finish → backend-player HTTP → /api/deleteresume → frontend
// observes paused state → /api/addresume, with SD-induced delays.
const RESUME_REJECT_AFTER_DELETE_MS = 2500
const recentResumeDeletes = new Map<string, number>()
const noteResumeDeleted = (key: string) => {
  recentResumeDeletes.set(key, Date.now())
}
const wasResumeJustDeleted = (key: string): boolean => {
  const stamp = recentResumeDeletes.get(key)
  if (stamp === undefined) return false
  if (Date.now() - stamp > RESUME_REJECT_AFTER_DELETE_MS) {
    recentResumeDeletes.delete(key)
    return false
  }
  return true
}
// Tidy the map every minute so a long-running backend doesn't accumulate
// keys forever. Lookups already self-expire, but stale entries hold memory
// until they're looked up — a periodic sweep bounds the worst case.
setInterval(() => {
  const cutoff = Date.now() - RESUME_REJECT_AFTER_DELETE_MS
  for (const [k, t] of recentResumeDeletes) {
    if (t < cutoff) recentResumeDeletes.delete(k)
  }
}, 60_000).unref?.()

// Back-fill lastPlayedAt for legacy resume entries that pre-date the field.
// Reasoning: the previous addresume implementation did update-in-place when
// an entry already existed, so an item the user was actively replaying
// stayed at its original index — and idx 0 typically holds the item that
// was last replayed in-place. Set synthetic stamps so idx 0 gets the
// LARGEST stamp (most-recently-updated) and idx N the smallest. After
// frontend's DESC sort that places the user's last-replayed item at
// position 1 (left). Real saves use Date.now(), which is always larger
// than these synthetic stamps, so a fresh playback always wins.
// Idempotent: no-ops once every entry has a numeric stamp.
function backfillLastPlayedAt(data: any[], now: number): void {
  const baseTime = now - data.length * 1000 - 60000
  const lastIdx = data.length - 1
  data.forEach((entry: any, idx: number) => {
    if (typeof entry.lastPlayedAt !== 'number') {
      // Invert: idx 0 → largest stamp (lastIdx ms), idx N → smallest.
      entry.lastPlayedAt = baseTime + (lastIdx - idx)
    }
  })
}

// Resilient resume.json reader. ENOENT (fresh box, file not yet created) and
// JSON parse errors both used to leave the endpoint stuck — every save would
// 200 "error" until somebody manually fixed the file. Now: missing file is
// treated as "[]"; corrupt file is moved aside to resume.json.bak.<epoch>
// (so it can still be inspected) and the live save proceeds against an empty
// array. The contract is "next save lands no matter what" — losing one
// session of accumulated resume entries on rare corruption beats wedging the
// feature for the rest of the box's lifetime.
const readResumeOrRecover = (context: string, cb: (data: any[]) => void) => {
  jsonfile.readFile(resumeFile, (error, data) => {
    if (!error) {
      cb(Array.isArray(data) ? data : [])
      return
    }
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT') {
      cb([])
      return
    }
    const backupPath = `${resumeFile}.bak.${Date.now()}`
    fs.rename(resumeFile, backupPath, (renameErr) => {
      if (renameErr) {
        console.error(
          `${new Date().toLocaleString()}: [MuPiBox-Server] ${context} - resume.json unreadable and archive failed (${renameErr.message}); starting fresh.`,
        )
      } else {
        console.warn(
          `${new Date().toLocaleString()}: [MuPiBox-Server] ${context} - resume.json was unreadable, archived to ${backupPath} and starting fresh. Original error: ${error.message}`,
        )
      }
      cb([])
    })
  })
}

app.post('/api/addresume', (req, res) => {
  const lockResult = acquireLock(resumeLock, '/api/addresume')
  if (lockResult === 'locked') {
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/addresume resume.json is locked`)
    res.status(200).send('locked')
    return
  }
  if (lockResult === 'error') {
    res.status(200).send('error')
    return
  }
  readResumeOrRecover('/api/addresume', (data) => {
    const now = Date.now()
    const incomingKey = resumeKeyOf(req.body)
    // An entry nothing can be found by again (a podcast without its feed, a NAS album without its path, a Spotify
    // entry without any id) is not kept: it could never be played from the list, and one such rss entry ended the
    // display's whole resume list
    if (!resumeEntryKeyed(req.body)) {
      releaseLock(resumeLock, '/api/addresume')
      console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/addresume refused: entry without a key (${incomingKey})`)
      res.status(400).send('resume entry without a key')
      return
    }
    // AR5-18: if backend-player just told us this album finished naturally
    // (POST /api/deleteresume within the last RESUME_REJECT_AFTER_DELETE_MS),
    // refuse to recreate the entry that the frontend's paused-state observer
    // is now racing to save. Respond ok so the frontend doesn't treat the
    // skip as a failure.
    if (wasResumeJustDeleted(incomingKey)) {
      releaseLock(resumeLock, '/api/addresume')
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/addresume skipped (key=${incomingKey} was just deleted on playlist-finish).`)
      res.status(200).send('ok')
      return
    }
    backfillLastPlayedAt(data, now)
    // Always stamp the incoming entry — it was just played now, so it
    // should sort to position 1 on the resume page after frontend's
    // DESC sort by lastPlayedAt.
    const incoming = { ...req.body, lastPlayedAt: now }
    const index = data.findIndex((item: any) => resumeKeyOf(item) === incomingKey)
    if (index !== -1) {
      data[index] = incoming
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Resume entry replaced (key=${incomingKey}).`)
    } else {
      data.push(incoming)
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Resume entry added (key=${incomingKey}).`)
    }
    writeJsonAtomic(resumeFile, data, (writeError) => {
      releaseLock(resumeLock, '/api/addresume')
      if (writeError) {
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/addresume write failed:`, writeError)
        res.status(500).send('error')
        return
      }
      res.status(200).send('ok')
    })
  })
})

// Drop a single resume entry by composite key. Used by the backend-player
// when a library playlist finishes naturally (mplayer playlist-finish) so
// "weiterhören" doesn't keep offering the position of an album the kid has
// listened all the way through. Body shape mirrors a Media (only the key
// fields matter — type + one of playlistid/showid/audiobookid/id, or
// artist::title as a fallback). Idempotent: if no entry matches, 200 ok.
app.post('/api/deleteresume', (req, res) => {
  const lockResult = acquireLock(resumeLock, '/api/deleteresume')
  if (lockResult === 'locked') {
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/deleteresume resume.json is locked`)
    res.status(200).send('locked')
    return
  }
  if (lockResult === 'error') {
    res.status(200).send('error')
    return
  }
  readResumeOrRecover('/api/deleteresume', (data) => {
    const targetKey = resumeKeyOf(req.body)
    // AR5-18: even if no entry matched (idempotent path), still mark the
    // key as recently-deleted. The race window covers the frontend's
    // pending addresume regardless of whether anything was on disk yet.
    noteResumeDeleted(targetKey)
    const remaining = data.filter((item: any) => resumeKeyOf(item) !== targetKey)
    if (remaining.length === data.length) {
      releaseLock(resumeLock, '/api/deleteresume')
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/deleteresume no entry matched (key=${targetKey}).`)
      res.status(200).send('ok')
      return
    }
    writeJsonAtomic(resumeFile, remaining, (writeError) => {
      releaseLock(resumeLock, '/api/deleteresume')
      if (writeError) {
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/deleteresume write failed:`, writeError)
        res.status(500).send('error')
        return
      }
      console.log(
        `${new Date().toLocaleString()}: [MuPiBox-Server] Resume entry removed (key=${targetKey}, ${data.length - remaining.length} match(es)).`,
      )
      res.status(200).send('ok')
    })
  })
})

// Checks for /api/edit and /api/delete. The parents' web app sends the entry as it knew it
// ("original"); if the library changed in between (Smart-Sync, another edit), the index may point to a
// different entry by now, and editing or deleting it would hit the wrong one.
const LIBRARY_ID_KEYS = ['type', 'id', 'artistid', 'playlistid', 'showid', 'audiobookid', 'title', 'artist', 'category']
function sameLibraryEntry(a: unknown, b: unknown): boolean {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const x = a as Record<string, unknown>
  const y = b as Record<string, unknown>
  return LIBRARY_ID_KEYS.every((k) => (x[k] ?? null) === (y[k] ?? null))
}
// Every entry of data.json carries its place as "index" (add_index.sh, the Smart-Sync): edit and delete find an entry by
// it. After an entry was added or deleted here the places moved - they are counted again, else every later edit or
// delete in the app met "library changed" (the display sends the player's INDEX for the same reason).
function renumberLibrary(data: unknown[]): void {
  data.forEach((entry, i) => {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) (entry as Record<string, unknown>).index = i
  })
}

function libraryIndexProblem(data: unknown, index: unknown, original: unknown): string | null {
  if (!Array.isArray(data)) return 'library unreadable'
  if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= data.length) return 'bad index'
  if (original !== undefined && !sameLibraryEntry(data[index], original)) return 'library changed'
  return null
}

app.post('/api/delete', (req, res) => {
  // (?user=: another user than the one in place - his library, under its own lock; users.ts)
  const lib = libraryOf(req)
  if (!lib) {
    res.status(404).send('no such user')
    return
  }
  const lockResult = acquireLock(lib.lock, '/api/delete')
  if (lockResult === 'locked') {
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/delete data.json is locked`)
    res.status(200).send('locked')
    return
  }
  if (lockResult === 'error') {
    res.status(200).send('error')
    return
  }
  readLibraryFile(lib, (error, data) => {
    if (error) {
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error /api/delete read data.json`)
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${error}`)
      releaseLock(lib.lock, '/api/delete')
      res.status(200).send('error')
      return
    }
    if (!Array.isArray(data)) {
      releaseLock(lib.lock, '/api/delete')
      res.status(500).send('data.json is not a list')
      return
    }
    const problem = libraryIndexProblem(data, req.body?.index, req.body?.original)
    if (problem) {
      releaseLock(lib.lock, '/api/delete')
      res.status(problem === 'library changed' ? 409 : 400).send(problem)
      return
    }
    const [removed] = data.splice(req.body.index, 1)
    renumberLibrary(data)
    writeJsonAtomic(lib.dataFile, data, (writeError) => {
      releaseLock(lib.lock, '/api/delete')
      if (writeError) {
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/delete write failed:`, writeError)
        res.status(500).send('error')
        return
      }
      // a podcast: its pictures go as well (in the background - the answer does not wait for them)
      removeRssPictures(removed).catch((error) => {
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Could not remove the pictures of a podcast: ${error}`)
      })
      res.status(200).send('ok')
    })
  })
})

// Several entries at once ({ entries: [{ index, original }] }): a whole group of the app ("Alle entfernen", "Abo beenden")
// - checked all first, and the library written once (one by one, a subscription of 250 albums wrote it 250 times and
// took minutes). Nothing is deleted when one of them does not match any more (409, as /api/delete).
app.post('/api/delete-many', (req, res) => {
  // (?user=: another user than the one in place - his library, under its own lock; users.ts)
  const lib = libraryOf(req)
  if (!lib) {
    res.status(404).send('no such user')
    return
  }
  const list = req.body?.entries
  if (!Array.isArray(list) || list.length === 0 || list.length > 2000) {
    res.status(400).send('entries missing')
    return
  }
  const lockResult = acquireLock(lib.lock, '/api/delete-many')
  if (lockResult === 'locked') {
    res.status(200).send('locked')
    return
  }
  if (lockResult === 'error') {
    res.status(200).send('error')
    return
  }
  readLibraryFile(lib, (error, data) => {
    if (error || !Array.isArray(data)) {
      releaseLock(lib.lock, '/api/delete-many')
      res.status(error ? 200 : 500).send(error ? 'error' : 'data.json is not a list')
      return
    }
    const places = new Set<number>()
    for (const e of list) {
      const problem = libraryIndexProblem(data, e?.index, e?.original)
      if (problem || places.has(e.index)) {
        releaseLock(lib.lock, '/api/delete-many')
        res.status(problem === 'library changed' ? 409 : 400).send(problem ?? 'twice')
        return
      }
      places.add(e.index)
    }
    // (from the last place to the first: the places before stay where they were)
    const removed: unknown[] = []
    for (const i of [...places].sort((a, b) => b - a)) removed.push(...data.splice(i, 1))
    renumberLibrary(data)
    writeJsonAtomic(lib.dataFile, data, (writeError) => {
      releaseLock(lib.lock, '/api/delete-many')
      if (writeError) {
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/delete-many write failed:`, writeError)
        res.status(500).send('error')
        return
      }
      for (const entry of removed) {
        removeRssPictures(entry).catch((e) => {
          console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Could not remove the pictures of a podcast: ${e}`)
        })
      }
      res.status(200).send('ok')
    })
  })
})

app.post('/api/edit', (req, res) => {
  // (?user=: another user than the one in place - his library, under its own lock; users.ts)
  const lib = libraryOf(req)
  if (!lib) {
    res.status(404).send('no such user')
    return
  }
  // The new entry comes as { index, data }. Without data (the web app used to send the fields next to
  // index) splice() put null into the library, and that entry was gone.
  const entry = req.body?.data
  if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
    res.status(400).send('data missing')
    return
  }
  // (a podcast's choice of episodes only in its form - see episode-pick.ts)
  if ('episodePick' in entry && !isEpisodePick(entry.episodePick)) delete entry.episodePick
  const lockResult = acquireLock(lib.lock, '/api/edit')
  if (lockResult === 'locked') {
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/edit data.json is locked`)
    res.status(200).send('locked')
    return
  }
  if (lockResult === 'error') {
    res.status(200).send('error')
    return
  }
  readLibraryFile(lib, (error, data) => {
    if (error) {
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error /api/edit read data.json`)
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] ${error}`)
      releaseLock(lib.lock, '/api/edit')
      res.status(200).send('error')
      return
    }
    if (!Array.isArray(data)) {
      releaseLock(lib.lock, '/api/edit')
      res.status(500).send('data.json is not a list')
      return
    }
    const problem = libraryIndexProblem(data, req.body.index, req.body.original)
    if (problem) {
      releaseLock(lib.lock, '/api/edit')
      res.status(problem === 'library changed' ? 409 : 400).send(problem)
      return
    }
    data.splice(req.body.index, 1, entry)
    renumberLibrary(data)
    writeJsonAtomic(lib.dataFile, data, (writeError) => {
      releaseLock(lib.lock, '/api/edit')
      if (writeError) {
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] /api/edit write failed:`, writeError)
        res.status(500).send('error')
        return
      }
      res.status(200).send('ok')
    })
  })
})

// The display's shuffle switch for a Spotify album or playlist of its own row (music / other tabs): kept in that row,
// found by its Spotify id - nothing else of the row changes. The display sent the whole entry to /api/edit with the
// index it carried, and an album of an artist entry (the artist's index) or a resume entry (its place in resume.json)
// replaced another row: an artist entry became one album.
app.post('/api/library/shuffle', (req, res) => {
  const { id, playlistid, shuffle } = (req.body ?? {}) as { id?: unknown; playlistid?: unknown; shuffle?: unknown }
  const spotifyId = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9]{10,64}$/.test(v)
  if (typeof shuffle !== 'boolean' || (spotifyId(id) === spotifyId(playlistid))) {
    res.status(400).send('id or playlistid, and shuffle')
    return
  }
  const lockResult = acquireLock(dataLock, '/api/library/shuffle')
  if (lockResult !== 'acquired') {
    res.status(200).send(lockResult)
    return
  }
  jsonfile.readFile(dataFile, (error, data) => {
    if (error || !Array.isArray(data)) {
      releaseLock(dataLock, '/api/library/shuffle')
      res.status(500).send('error')
      return
    }
    const rows = data.filter((r: Record<string, unknown>) => {
      if (!r || r.type !== 'spotify') return false
      if (spotifyId(playlistid)) return r.playlistid === playlistid
      return r.id === id && !r.artistid && !r.query && !r.playlistid && !r.showid && !r.audiobookid
    }) as Record<string, unknown>[]
    const changed = rows.filter((r) => (r.shuffle === true) !== shuffle)
    if (changed.length === 0) {
      releaseLock(dataLock, '/api/library/shuffle')
      res.status(200).send(rows.length ? 'ok' : 'none')
      return
    }
    for (const r of changed) r.shuffle = shuffle
    writeJsonAtomic(dataFile, data, (writeError) => {
      releaseLock(dataLock, '/api/library/shuffle')
      res.status(writeError ? 500 : 200).send(writeError ? 'error' : 'ok')
    })
  })
})

// A Spotify id in the path of the /api/spotify/* routes: letters and digits only. They went unchecked into file names
// (the playlist scraper's cache: an id "<playlist>#/../../../server/config/data" wrote over the library) and into
// the paths asked at Spotify.
const SPOTIFY_ID = /^[A-Za-z0-9]{10,64}$/
for (const name of ['playlistId', 'artistId', 'showId', 'albumId', 'audiobookId', 'episodeId']) {
  app.param(name, (_req, res, next, value) => {
    if (typeof value === 'string' && SPOTIFY_ID.test(value)) return next()
    res.status(400).json({ error: `invalid ${name}` })
  })
}

app.get('/api/spotify/config', (_req, res) => {
  if (config?.spotify === undefined) {
    res.status(500).send('Could load spotify config.')
    return
  }
  // Only what the box frontend uses. `...config.spotify` sent the client secret (and whatever
  // else is in that block) to anyone in the LAN - this endpoint has no login.
  res.status(200).send({
    clientId: config.spotify.clientId,
    deviceName: config['node-sonos-http-api'].server,
  })
})

// Unified playlist endpoint with API + Scraper fallback and optimized caching
app.get('/api/spotify/playlist/:playlistId', async (req, res) => {
  const playlistId = req.params.playlistId
  const forceRefresh = req.query.refresh === 'true'

  if (!playlistId) {
    res.status(400).json({ error: 'Playlist ID is required' })
    return
  }

  if (!spotifyApiService) {
    res.status(503).json({ error: 'Spotify API service not available' })
    return
  }

  const mupiboxConfig = await getMupiboxConfig()
  const disableScraperForPlaylists = Boolean(mupiboxConfig?.spotify?.disableScraperForPlaylists)

  if (disableScraperForPlaylists) {
    try {
      console.log(
        `${new Date().toLocaleString()}: [MuPiBox-Server] Scraper disabled for playlists, using API only: ${playlistId}`,
      )
      const apiData = await spotifyApiService.getPlaylist(playlistId, forceRefresh)
      res.status(200).json(apiData)
    } catch (apiError) {
      console.error(
        `${new Date().toLocaleString()}: [MuPiBox-Server] API failed for playlist ${playlistId} (scraper disabled):`,
        apiError,
      )
      res.status(500).json({
        error: 'Failed to fetch playlist data',
        message: apiError instanceof Error ? apiError.message : 'Unknown error',
      })
    }
    return
  }

  // Step 1: Check scraper cache first (fastest - no API call needed)
  const cachedScraperData = await spotifyMediaInfo.getCachedPlaylistData(playlistId)

  if (cachedScraperData) {
    // Return cached data immediately for best performance
    console.log(
      `${new Date().toLocaleString()}: [MuPiBox-Server] ⚡ Returning cached scraper data for playlist: ${cachedScraperData.playlist.name}`,
    )
    res.status(200).json(cachedScraperData)

    // Trigger background update (fire-and-forget) to keep cache fresh
    // This runs async after response is sent
    setImmediate(async () => {
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] API failed in background, updating via scraper`)
      await spotifyMediaInfo.fetchPlaylistData(playlistId)
    })

    return
  }

  // Step 2: No cache exists - fetch synchronously (try API first, then scraper)
  try {
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Fetching playlist via API: ${playlistId}`)

    // Try API first (fast for public/accessible playlists)
    const apiData = await spotifyApiService.getPlaylist(playlistId, forceRefresh)
    res.status(200).json(apiData)

    console.log(
      `${new Date().toLocaleString()}: [MuPiBox-Server] Successfully fetched playlist via API: ${apiData.name}`,
    )

    // Always try to fetch playlist via scraper (in the background: the answer is sent - its failure went into the catch
    // below, which scraped a second time and answered once more after the headers were sent)
    spotifyMediaInfo.fetchPlaylistData(playlistId).catch(() => undefined)
    return
  } catch (_apiError) {
    if (res.headersSent) return
    console.log(
      `${new Date().toLocaleString()}: [MuPiBox-Server] API failed for playlist ${playlistId}, trying scraper fallback...`,
    )

    // API failed - use scraper immediately
    try {
      const scraperData = await spotifyMediaInfo.fetchPlaylistData(playlistId)
      res.status(200).json(scraperData)

      console.log(
        `${new Date().toLocaleString()}: [MuPiBox-Server] Successfully fetched playlist via scraper: ${scraperData.playlist.name}`,
      )
    } catch (scraperError) {
      console.error(
        `${new Date().toLocaleString()}: [MuPiBox-Server] Both API and scraper failed for playlist ${playlistId}:`,
        scraperError,
      )
      res.status(500).json({
        error: 'Failed to fetch playlist data',
        message: scraperError instanceof Error ? scraperError.message : 'Unknown error',
      })
    }
  }
})

// Search albums
app.get('/api/spotify/search/albums', async (req, res) => {
  if (!spotifyApiService) {
    res.status(503).json({ error: 'Spotify API service not available' })
    return
  }

  const query = req.query.query as string
  const limit = Number.parseInt(req.query.limit as string, 10) || 50
  const offset = Number.parseInt(req.query.offset as string, 10) || 0

  if (!query) {
    res.status(400).json({ error: 'Query parameter is required' })
    return
  }

  try {
    const results = await spotifyApiService.searchAlbums(query, limit, offset)
    res.status(200).json(results)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error searching albums:`, error)
    res.status(500).json({
      error: 'Failed to search albums',
      message: error instanceof Error ? error.message : 'Unknown error',
    })
  }
})

// Phase 17a — combined artist/album/track catalog search for the Eltern-WebApp
// "Bibliothek erweitern" browse screen. Read-only; reuses the box Spotify token.
app.get('/api/spotify/search', async (req, res) => {
  if (!spotifyApiService) {
    res.status(503).json({ error: 'Spotify API service not available' })
    return
  }
  const query = typeof req.query.q === 'string' ? req.query.q : (req.query.query as string)
  if (!query || query.trim().length < 2) {
    res.status(400).json({ error: 'query (q) of at least 2 characters required' })
    return
  }
  const allowed = ['artist', 'album', 'track', 'playlist']
  const rawTypes = typeof req.query.types === 'string' ? req.query.types : 'artist,album,track'
  const types = rawTypes
    .split(',')
    .map((t) => t.trim())
    .filter((t) => allowed.includes(t))
  const limit = Number.parseInt(req.query.limit as string, 10) || 8
  try {
    // biome-ignore lint/suspicious/noExplicitAny: types narrowed to the allow-list above
    const results = await spotifyApiService.searchAll(query.trim(), (types.length ? types : allowed) as any, limit)
    res.status(200).json(results)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error searching Spotify:`, error)
    res.status(500).json({ error: 'Failed to search', message: error instanceof Error ? error.message : 'Unknown error' })
  }
})

// Get artist albums
app.get('/api/spotify/artist/:artistId/albums', async (req, res) => {
  if (!spotifyApiService) {
    res.status(503).json({ error: 'Spotify API service not available' })
    return
  }

  const artistId = req.params.artistId
  // (only Spotify's own groups, in one order: any other text made a list of its own on the SD card, asked whole)
  const allowedTypes = ['album', 'single', 'compilation', 'appears_on']
  const requestedTypes = String(req.query.album_type ?? '').split(',').filter((t) => allowedTypes.includes(t))
  const albumTypes = requestedTypes.length ? allowedTypes.filter((t) => requestedTypes.includes(t)).join(',') : 'album,single,compilation'
  const limit = Number.parseInt(req.query.limit as string, 10) || 5
  const offset = Number.parseInt(req.query.offset as string, 10) || 0

  if (!artistId) {
    res.status(400).json({ error: 'Artist ID is required' })
    return
  }

  try {
    // ?all=1: the whole list at once (the display's artist entries), kept and checked with one page - see
    // getAllArtistAlbums
    if (req.query.all === '1') {
      const items = await spotifyApiService.getAllArtistAlbums(artistId, albumTypes)
      res.status(200).json({ items, total: items.length, limit: items.length, offset: 0 })
      return
    }
    const results = await spotifyApiService.getArtistAlbums(artistId, albumTypes, limit, offset)
    res.status(200).json(results)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error getting artist albums:`, error)
    res.status(500).json({
      error: 'Failed to get artist albums',
      message: error instanceof Error ? error.message : 'Unknown error',
    })
  }
})

// Get show episodes
app.get('/api/spotify/show/:showId/episodes', async (req, res) => {
  if (!spotifyApiService) {
    res.status(503).json({ error: 'Spotify API service not available' })
    return
  }

  const showId = req.params.showId
  const limit = Number.parseInt(req.query.limit as string, 10) || 50
  const offset = Number.parseInt(req.query.offset as string, 10) || 0

  if (!showId) {
    res.status(400).json({ error: 'Show ID is required' })
    return
  }

  try {
    const results = await spotifyApiService.getShowEpisodes(showId, limit, offset)
    res.status(200).json(results)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error getting show episodes:`, error)
    res.status(500).json({
      error: 'Failed to get show episodes',
      message: error instanceof Error ? error.message : 'Unknown error',
    })
  }
})

// Get album details
app.get('/api/spotify/album/:albumId', async (req, res) => {
  if (!spotifyApiService) {
    res.status(503).json({ error: 'Spotify API service not available' })
    return
  }

  const albumId = req.params.albumId

  if (!albumId) {
    res.status(400).json({ error: 'Album ID is required' })
    return
  }

  try {
    const album = await spotifyApiService.getAlbum(albumId)
    res.status(200).json(album)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error getting album:`, error)
    res.status(500).json({
      error: 'Failed to get album',
      message: error instanceof Error ? error.message : 'Unknown error',
    })
  }
})

// Get playlist tracks
app.get('/api/spotify/playlist/:playlistId/tracks', async (req, res) => {
  if (!spotifyApiService) {
    res.status(503).json({ error: 'Spotify API service not available' })
    return
  }

  const playlistId = req.params.playlistId
  const limit = Number.parseInt(req.query.limit as string, 10) || 50
  const offset = Number.parseInt(req.query.offset as string, 10) || 0
  const forceRefresh = req.query.refresh === 'true'

  if (!playlistId) {
    res.status(400).json({ error: 'Playlist ID is required' })
    return
  }

  try {
    const tracks = await spotifyApiService.getPlaylistTracks(playlistId, limit, offset, forceRefresh)
    res.status(200).json(tracks)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error getting playlist tracks:`, error)
    res.status(500).json({
      error: 'Failed to get playlist tracks',
      message: error instanceof Error ? error.message : 'Unknown error',
    })
  }
})

// Get show details
app.get('/api/spotify/show/:showId', async (req, res) => {
  if (!spotifyApiService) {
    res.status(503).json({ error: 'Spotify API service not available' })
    return
  }

  const showId = req.params.showId

  if (!showId) {
    res.status(400).json({ error: 'Show ID is required' })
    return
  }

  try {
    const show = await spotifyApiService.getShow(showId)
    res.status(200).json(show)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error getting show:`, error)
    res.status(500).json({
      error: 'Failed to get show',
      message: error instanceof Error ? error.message : 'Unknown error',
    })
  }
})

// Get audiobook details
app.get('/api/spotify/audiobook/:audiobookId', async (req, res) => {
  if (!spotifyApiService) {
    res.status(503).json({ error: 'Spotify API service not available' })
    return
  }

  const audiobookId = req.params.audiobookId

  if (!audiobookId) {
    res.status(400).json({ error: 'Audiobook ID is required' })
    return
  }

  try {
    const audiobook = await spotifyApiService.getAudiobook(audiobookId)
    res.status(200).json(audiobook)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error getting audiobook:`, error)
    res.status(500).json({
      error: 'Failed to get audiobook',
      message: error instanceof Error ? error.message : 'Unknown error',
    })
  }
})

// Get episode details
app.get('/api/spotify/episode/:episodeId', async (req, res) => {
  if (!spotifyApiService) {
    res.status(503).json({ error: 'Spotify API service not available' })
    return
  }

  const episodeId = req.params.episodeId

  if (!episodeId) {
    res.status(400).json({ error: 'Episode ID is required' })
    return
  }

  try {
    const episode = await spotifyApiService.getEpisode(episodeId)
    res.status(200).json(episode)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error getting episode:`, error)
    res.status(500).json({
      error: 'Failed to get episode',
      message: error instanceof Error ? error.message : 'Unknown error',
    })
  }
})

// Get artist details
app.get('/api/spotify/artist/:artistId', async (req, res) => {
  if (!spotifyApiService) {
    res.status(503).json({ error: 'Spotify API service not available' })
    return
  }

  const artistId = req.params.artistId

  if (!artistId) {
    res.status(400).json({ error: 'Artist ID is required' })
    return
  }

  try {
    const artist = await spotifyApiService.getArtist(artistId)
    res.status(200).json(artist)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error getting artist:`, error)
    res.status(500).json({
      error: 'Failed to get artist',
      message: error instanceof Error ? error.message : 'Unknown error',
    })
  }
})

// Validate Spotify resource
// The stream a radio playlist file (.m3u / .pls) names: its first address - the player wants the stream itself. Read
// by the box (a browser may not read another site's file); an HLS list (#EXT-X-, .m3u8) is played as it is.
app.get('/api/stream/resolve', localOrElternSession, async (req, res) => {
  const url = typeof req.query.url === 'string' ? req.query.url.trim() : ''
  if (!/^https?:\/\//i.test(url)) {
    res.status(400).json({ error: 'bad_url' })
    return
  }
  try {
    const { body } = await fetchRemote(url, { maxBytes: 256 * 1024, timeoutMs: 8000 })
    const text = body.toString('utf8')
    const found = /^\s*\[playlist\]/im.test(text)
      ? /^\s*File\d+\s*=\s*(https?:\/\/\S+)/im.exec(text)?.[1]
      : /#EXT-X-/i.test(text)
        ? undefined
        : /(?:^|\r?\n)(?:\s*#.*\r?\n)*\s*(https?:\/\/\S+)/i.exec(text)?.[1]
    res.json({ url: found ?? url, resolved: !!found })
  } catch (error) {
    console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] stream playlist ${url}: ${(error as Error).message}`)
    res.json({ url, resolved: false })
  }
})

app.post('/api/spotify/validate', async (req, res) => {
  if (!spotifyApiService) {
    res.status(503).json({ error: 'Spotify API service not available' })
    return
  }

  const { id, type } = req.body as SpotifyValidationRequest

  if (!id || !type) {
    res.status(400).json({ error: 'ID and type are required' })
    return
  }
  if (typeof id !== 'string' || !SPOTIFY_ID.test(id)) {
    res.status(400).json({ error: 'invalid id' })
    return
  }

  try {
    // First try the Spotify API validation
    const valid = await spotifyApiService.validateSpotifyResource(id, type)

    if (valid) {
      const response: SpotifyValidationResponse = { valid: true, id, type }
      res.status(200).json(response)
      return
    }

    // If API validation failed and it's a playlist, try fallback
    if (type === 'playlist') {
      console.log(
        `${new Date().toLocaleString()}: [MuPiBox-Server] Spotify API validation failed for playlist ${id}, trying fallback...`,
      )

      try {
        const playlistData = await spotifyMediaInfo.fetchPlaylistData(id)
        if (playlistData.playlist?.name) {
          console.log(
            `${new Date().toLocaleString()}: [MuPiBox-Server] Scraper validation successful for playlist ${id}`,
          )
          const response: SpotifyValidationResponse = { valid: true, id, type }
          res.status(200).json(response)
          return
        }
      } catch (scraperError) {
        console.log(
          `${new Date().toLocaleString()}: [MuPiBox-Server] Scraper validation also failed for playlist ${id}:`,
          scraperError instanceof Error ? scraperError.message : String(scraperError),
        )
      }
    }

    // All validation methods failed
    const response: SpotifyValidationResponse = { valid: false, id, type }
    res.status(200).json(response)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error validating Spotify resource:`, error)
    res.status(500).json({
      error: 'Failed to validate resource',
      message: error instanceof Error ? error.message : 'Unknown error',
    })
  }
})

app.get('/api/sonos', (_req, res) => {
  if (config === undefined) {
    res.status(500).send('Could not load server config.')
    return
  }
  // Send server address and port of the node-sonos-http-api instance to the client
  res.status(200).send(config['node-sonos-http-api'])
})

// Keys whose values are secrets. The endpoint is unauthenticated and was readable by any web page
// (cors *), and it returned the whole file: Spotify client secret and tokens, Telegram bot token,
// MQTT and Synology passwords, the admin password hash and the parents' password hash + salt.
// The box frontend only needs display settings, so these keys are dropped at any depth.
// (device_proof, pending_delete_tokens: the voluntary statistics' own - see eltern/telemetry.ts)
const SECRET_CONFIG_KEYS =
  /^(password|pass|pwd|pw|psk|secret|clientsecret|token|accesstoken|refreshtoken|hash|salt|sid|apikey|api_key|username|user|cookie|device_proof|pending_delete_tokens)$/i

function redactSecrets(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSecrets)
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value)) {
      if (!SECRET_CONFIG_KEYS.test(key)) {
        out[key] = redactSecrets(child)
      }
    }
    return out
  }
  return value
}

app.get('/api/config', (_req, res) => {
  fs.readFile(mupiboxConfigPath, 'utf8', (err, data) => {
    if (err) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error reading mupibox config: ${err.message}`)
      res.status(500).send('Error reading mupibox configuration')
      return
    }

    try {
      const mupiboxConfig = JSON.parse(data)
      res.json(redactSecrets(mupiboxConfig))
    } catch (parseError) {
      const errorMessage = parseError instanceof Error ? parseError.message : String(parseError)
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error parsing mupibox config: ${errorMessage}`)
      res.status(500).send('Error parsing mupibox configuration')
    }
  })
})

app.post('/api/logs', (req, res) => {
  try {
    const logRequest = req.body as LogRequest

    if (!logRequest.entries || !Array.isArray(logRequest.entries)) {
      res.status(400).json({
        success: false,
        message: 'Invalid log request format. Expected entries array.',
        entriesReceived: 0,
      } as LogResponse)
      return
    }

    // Process each log entry
    for (const entry of logRequest.entries) {
      const timestamp = entry.timestamp || new Date().toISOString()
      const source = entry.source || 'Frontend'
      const level = entry.level || 'log'

      // Format the message similar to existing server logs
      const sourceWithUrl = entry.url ? `${source}|${entry.url}` : source
      const logMessage = `${timestamp}: [MuPiBox-${sourceWithUrl}] ${entry.message}`

      // Output to appropriate console method
      switch (level) {
        case 'error':
          console.error(logMessage, ...(entry.args || []))
          break
        case 'warn':
          console.warn(logMessage, ...(entry.args || []))
          break
        case 'debug':
          console.debug(logMessage, ...(entry.args || []))
          break
        default:
          console.log(logMessage, ...(entry.args || []))
          break
      }
    }

    res.status(200).json({
      success: true,
      message: 'Logs received successfully',
      entriesReceived: logRequest.entries.length,
    } as LogResponse)
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error'
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error processing logs: ${errorMessage}`)

    res.status(500).json({
      success: false,
      message: 'Error processing logs',
      entriesReceived: 0,
    } as LogResponse)
  }
})

app.post('/api/screen/off', (_req, res) => {
  exec('DISPLAY=:0 xset dpms force off', (error, _stdout, stderr) => {
    if (error) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error turning off screen: ${error.message}`)
      res.status(500).send('error')
      return
    }
    if (stderr) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Stderr turning off screen: ${stderr}`)
      res.status(500).send('error')
      return
    }
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Screen turned off`)
    res.status(200).send('ok')
  })
})

app.post('/api/shutdown', (_req, res) => {
  exec('sudo su - -c "/usr/local/bin/mupibox/./shutdown.sh &"', (error, _stdout, stderr) => {
    if (error) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error executing shutdown: ${error.message}`)
      res.status(500).send('error')
      return
    }
    if (stderr) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Stderr executing shutdown: ${stderr}`)
      res.status(500).send('error')
      return
    }
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] System shutdown initiated`)
    res.status(200).send('ok')
  })
})

app.post('/api/reboot', (_req, res) => {
  exec('sudo su - -c "/usr/local/bin/mupibox/./restart.sh &"', (error, _stdout, stderr) => {
    if (error) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error executing restart: ${error.message}`)
      res.status(500).send('error')
      return
    }
    if (stderr) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Stderr executing restart: ${stderr}`)
      res.status(500).send('error')
      return
    }
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] System restart initiated`)
    res.status(200).send('ok')
  })
})

// --------------------------------------------
// Bluetooth
// --------------------------------------------

const macAddressPattern = /^[0-9A-Fa-f]{2}(:[0-9A-Fa-f]{2}){5}$/

function isValidMac(mac: unknown): mac is string {
  return typeof mac === 'string' && macAddressPattern.test(mac)
}

interface BluetoothDevice {
  mac: string
  name: string
}

app.get('/api/bluetooth/status', async (_req, res) => {
  try {
    const { stdout: showOutput } = await execFileAsync('bluetoothctl', ['show'])
    const powered = /Powered:\s*yes/.test(showOutput)

    if (!powered) {
      res.json({ powered: false, paired: [] })
      return
    }

    // Note: "paired-devices" is only available in newer bluez releases; "devices Paired" works from bluez 5.65+.
    const { stdout: pairedOutput } = await execFileAsync('bluetoothctl', ['devices', 'Paired'])
    const devices: BluetoothDevice[] = pairedOutput
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('Device '))
      .map((line) => {
        const [, mac, ...nameParts] = line.split(' ')
        return { mac, name: nameParts.join(' ') || mac }
      })

    const paired = await Promise.all(
      devices.map(async (device) => {
        try {
          const { stdout: infoOutput } = await execFileAsync('bluetoothctl', ['info', device.mac])
          return { ...device, connected: /Connected:\s*yes/.test(infoOutput) }
        } catch {
          return { ...device, connected: false }
        }
      }),
    )

    res.json({ powered: true, paired })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error reading bluetooth status: ${error}`)
    res.status(500).send('error')
  }
})

app.post('/api/bluetooth/power', async (req, res) => {
  const script = req.body?.on === true ? 'start_bt.sh' : 'stop_bt.sh'

  try {
    await execFileAsync(`/usr/local/bin/mupibox/${script}`, [])
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Bluetooth power: ran ${script}`)
    res.status(200).send('ok')
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error running ${script}: ${error}`)
    res.status(500).send('error')
  }
})

app.post('/api/bluetooth/scan', async (_req, res) => {
  try {
    const { stdout } = await execFileAsync('/usr/local/bin/mupibox/scan_bt.sh', [], { timeout: 20000 })

    const devices: BluetoothDevice[] = stdout
      .split('\n')
      .slice(1) // first line is "Scanning ..."
      .map((line) => line.split('\t'))
      .filter((parts) => isValidMac(parts[1]))
      .map((parts) => ({ mac: parts[1], name: parts[2]?.trim() || parts[1] }))

    res.json(devices)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error scanning for bluetooth devices: ${error}`)
    res.status(500).send('error')
  }
})

app.post('/api/bluetooth/pair', async (req, res) => {
  const mac = req.body?.mac
  if (!isValidMac(mac)) {
    res.status(400).send('invalid mac address')
    return
  }

  try {
    await execFileAsync('/usr/local/bin/mupibox/pair_bt.sh', [mac], { timeout: 25000 })
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Paired bluetooth device ${mac}`)
    res.status(200).send('ok')
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error pairing bluetooth device ${mac}: ${error}`)
    res.status(500).send('error')
  }
})

app.post('/api/bluetooth/remove', async (req, res) => {
  const mac = req.body?.mac
  if (!isValidMac(mac)) {
    res.status(400).send('invalid mac address')
    return
  }

  try {
    await execFileAsync('/usr/local/bin/mupibox/remove_bt.sh', [mac], { timeout: 15000 })
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Removed bluetooth device ${mac}`)
    res.status(200).send('ok')
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error removing bluetooth device ${mac}: ${error}`)
    res.status(500).send('error')
  }
})

// --------------------------------------------
// NAS integration
// --------------------------------------------
// Browses and streams media from a NAS live - no data.json caching. Every read hits
// the NAS directly, so changes made on the NAS show up the next time a
// category/page is opened, with no manual "update media" step required.
// The NAS itself is reached through the provider layer in nas/ (provider.ts: what a
// NAS can do, webdav.ts: WebDAV, access.ts: the shared login and "away").

// Runs fn over items with at most `limit` calls in flight at once. An artist folder with two
// dozen albums used to fire one WebDAV request per album (plus one more for each album's cover)
// all at the same instant - fine on a LAN, but over the internet (a QuickConnect/DDNS address,
// not a local NAS) that burst blew past the server's concurrent-connection handling and most
// requests timed out, so covers (and sometimes whole albums) silently failed to load.
async function mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length)
  let next = 0
  async function worker() {
    for (let i = next++; i < items.length; i = next++) {
      results[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

// The NAS settings. Configs written before the rename still have them under "synology"; a "nas" section
// that only holds the template defaults (no address) must not hide those.
function nasSettings(config: MupiboxConfig | undefined): NasConfig | undefined {
  if (config?.nas?.address) {
    return config.nas
  }
  return config?.synology ?? config?.nas
}

// Local copies of NAS folders ("Download local") live here, mirroring the NAS
// path (e.g. /music/Artist/Album -> <root>/music/Artist/Album), so they stay
// playable when the NAS or the network is not available.
const nasLocalRoot = '/home/dietpi/MuPiBox/media/NAS'
const nasDownloadMarker = '.mupibox-nas-download'

const nasAudioExtensions = ['.mp3', '.flac', '.wav', '.wma', '.ogg', '.opus', '.m4a']

// The share of an SMB NAS is mounted by nas_smb.sh and read by a helper process next to server.js (nas/smb.ts).
const nasSmb = smbSystem(path.join(serverDir, 'nas-smb-helper.js'))
let nasSmbLogged: string | undefined // (the reason logged last: not every 30 s again)

// Signs in with the login remembered in the config. Shared by all requests and marked away after a failure, see
// nas/access.ts.
async function nasConnectRemembered(): Promise<NasConnectResult> {
  // (a login made in the app is not signed in here: NasAccess keeps using it until signed off or restarted)
  const config = await getMupiboxConfig()
  const syn = nasSettings(config)
  if (!syn?.rememberMe || !syn.address || !syn.account || !syn.password) {
    return {}
  }
  const password = nasDecrypt(syn.password)
  if (password === undefined) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] The stored NAS password can not be decrypted on this box - please sign in to the NAS again.`)
    return {}
  }
  if (syn.protocol === 'smb') {
    if (!syn.share) return {}
    const result = await smbConnect({ host: syn.address, share: syn.share, account: syn.account, password, domain: syn.domain || undefined }, nasSmb)
    if (!result.provider) {
      if (nasSmbLogged !== result.error) {
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS (SMB): ${smbErrorText(result.error ?? 'other')}`)
        nasSmbLogged = result.error
      }
      // (a refused login waits 10 minutes - the connection itself does too; else away for the usual 30 s)
      return result.error === 'auth' || result.error === 'notfound' ? { refused: true } : { unreachable: true }
    }
    nasSmbLogged = undefined
    return { provider: result.provider }
  }
  // (no smbDisconnect here: a login in the app over SMB may be under way, or one made without "merken" - a share is
  // unmounted by a WebDAV login in the app and by signing off)
  const base = nasResolveBase(syn.address, Boolean(syn.https))
  // A NAS that is switched off answers at once (no route / refused); one whose disks sleep needs 10-20 s to wake
  // up. 4 s marked such a NAS offline for 30 s, and every tap in that time failed.
  const result = await webdavLogin(base, syn.account, password, 15000, syn.certFingerprint)
  if (!result.success || !result.provider) {
    return { unreachable: result.unreachable, refused: result.refused }
  }
  if (!syn.password.startsWith(nasSecretPrefix)) {
    // A clear-text password from an older config: store it encrypted from now on.
    updateNasConfig({ password: nasEncrypt(password) }).catch(() => undefined)
  }
  return { provider: result.provider }
}

const nasAccess = new NasAccess(nasConnectRemembered)

/** The box has a login while the NAS is away: one that worked before (also without "merken"), or a remembered one. */
function nasHasLogin(syn: NasConfig | undefined): boolean {
  return nasAccess.last !== undefined || Boolean(syn?.address && syn.account && syn.password && syn.rememberMe)
}

// --- Local copies ("Download local") --------------------------------------

function nasPathParts(nasPath: string): string[] | undefined {
  const parts = nasPath.split('/').filter(Boolean)
  return parts.some((part) => part === '..' || part === '.') ? undefined : parts
}

function normalizeNasPath(nasPath: string): string {
  return `/${(nasPathParts(nasPath) ?? []).join('/')}`
}

// The box plays and lists only what the parents selected in the admin interface ("Show in
// MuPiBox" / "Download local"). These routes proxied ANY path with the box's NAS login - with an
// account that can read more than music, anyone in the LAN could fetch e.g. /Privat/Steuern.pdf.
async function nasPathSelected(raw: string): Promise<boolean> {
  const parts = nasPathParts(raw)
  if (!parts) return false
  const settings = nasSettings(await getMupiboxConfig())
  const selected = [...(settings?.artistFolders ?? []), ...(settings?.downloadFolders ?? [])].map(normalizeNasPath)
  const hidden = (settings?.hiddenFolders ?? []).map(normalizeNasPath)
  const wanted = normalizeNasPath(raw)
  // A folder marked "Hide in MuPiBox" is left out together with everything below it (as in the NAS tab).
  return selected.some((folder) => wanted === folder || wanted.startsWith(`${folder}/`)) && !nasIsHidden(wanted, hidden)
}

// A cover chosen in the app for a folder of the NAS (the cover picker, see app-api/covers.ts): written as cover.jpg
// (cover.png) into that folder with the box's NAS login - only in the folders the parents selected. A cover there
// before is kept as cover-previous.*, the box's own cover-online.jpg goes (it would come first); when the upload fails
// the cover before comes back. An account without write permission: 'denied'.
// The NAS for the photo display's NAS folders (5.1, app-api/photos/nas.ts): the same access as the audio folders, its
// own choice of folders. A listing (undefined: no NAS signed in, or away), a file into a local one, whether one is set up.
const photoNas: PhotoNasAccess = {
  async list(folder) {
    let files: NasFileEntry[] | undefined
    try {
      files = await nasAccess.withSession((s) => s.list(folder))
    } catch (err) {
      // (the NAS answered with an error for this folder: thrown on; no answer at all - it is away)
      if (err instanceof NasApiError) throw err
      return undefined
    }
    return files?.map((f) => ({ name: f.name, path: f.path, isdir: f.isdir, size: f.additional?.size, version: f.version }))
  },
  async download(file, dest, maxBytes, signal) {
    const session = await nasAccess.active()
    if (!session) return false
    let response: Response
    try {
      response = await session.read(file, { signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]) })
    } catch {
      return false
    }
    const size = Number(response.headers.get('content-length'))
    if (response.status !== 200 || !response.body || (Number.isFinite(size) && size > maxBytes)) {
      await response.body?.cancel().catch(() => undefined)
      return false
    }
    const out = await fs.promises.open(dest, 'wx')
    let written = 0
    try {
      for await (const chunk of Readable.fromWeb(response.body as import('node:stream/web').ReadableStream)) {
        const piece = chunk as Buffer
        written += piece.length
        if (written > maxBytes) throw new Error('too big')
        await out.write(piece)
      }
      return true
    } catch {
      return false
    } finally {
      await out.close().catch(() => undefined)
    }
  },
  info() {
    const c = nasSettings(getMupiboxConfigSync())
    // (signed in now - also a login without "merken" -, or one remembered)
    return { connected: Boolean(c?.address && c.account && (nasAccess.signedIn || (c.password && c.rememberMe))), name: c?.address ?? null }
  },
}

async function writeNasCover(folder: string, bytes: Buffer, ext: '.jpg' | '.png'): Promise<'ok' | 'not_selected' | 'offline' | 'denied' | 'failed'> {
  if (!(await nasPathSelected(folder))) return 'not_selected'
  const session = await nasAccess.active()
  if (!session) return 'offline'
  const files = await nasAccess.withSession((s) => s.list(folder))
  if (!files) return 'offline'
  const dir = normalizeNasPath(folder)
  const moved: Array<{ from: string; to: string }> = []
  try {
    for (const f of files) {
      if (f.isdir) continue
      const e = path.extname(f.name).toLowerCase()
      if (!['.jpg', '.jpeg', '.jfif', '.png', '.webp'].includes(e)) continue
      const from = `${dir}/${f.name}`
      if (f.name.slice(0, -e.length).toLowerCase() === 'cover') {
        const to = `${dir}/cover-previous${e}`
        const result = await session.move(from, to, { overwrite: true })
        if (result === 'denied') return 'denied'
        if (result !== 'ok') return 'failed'
        moved.push({ from, to })
      } else if (f.name.toLowerCase() === 'cover-online.jpg') {
        await session.remove(from)
      }
    }
    const result = await session.write(`${dir}/cover${ext}`, bytes, { contentType: ext === '.png' ? 'image/png' : 'image/jpeg', overwrite: true })
    if (result !== 'ok') {
      // (the cover before back in its place)
      for (const m of moved) await session.move(m.to, m.from, { overwrite: true }).catch(() => undefined)
      return result === 'denied' ? 'denied' : 'failed'
    }
  } catch (error) {
    console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS cover ${folder}: ${(error as Error).message}`)
    return 'failed'
  }
  // (the folder and the one above list their picture anew: the library shows the new one)
  nasListCache.delete(normalizeNasPath(folder))
  nasListCache.delete(normalizeNasPath(path.posix.dirname(normalizeNasPath(folder))))
  console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS cover ${folder}/cover${ext}`)
  return 'ok'
}

const nasPathWithinSelection: express.RequestHandler = async (req, res, next) => {
  const raw = typeof req.query.path === 'string' ? req.query.path : ''
  if (await nasPathSelected(raw)) {
    next()
    return
  }
  res.status(403).send('path outside the selected NAS folders')
}

function nasLocalPath(nasPath: string): string | undefined {
  const parts = nasPathParts(nasPath)
  return parts ? path.join(nasLocalRoot, ...parts) : undefined
}

// True if this NAS folder (or one of its parents) was completely downloaded.
function nasIsDownloaded(nasPath: string): boolean {
  const parts = nasPathParts(nasPath)
  const target = nasLocalPath(nasPath)
  if (!parts || !target || !fs.existsSync(target)) {
    return false
  }
  for (let length = parts.length; length >= 1; length--) {
    const dir = path.join(nasLocalRoot, ...parts.slice(0, length))
    if (fs.existsSync(path.join(dir, nasDownloadMarker))) {
      return true
    }
  }
  return false
}

async function nasLocalListFiles(nasPath: string): Promise<NasFileEntry[] | undefined> {
  const dir = nasLocalPath(nasPath)
  if (!dir || !fs.existsSync(dir)) {
    return undefined
  }
  const normalized = normalizeNasPath(nasPath)
  const entries = await readdir(dir, { withFileTypes: true })
  return entries
    .filter((entry) => !entry.name.startsWith('.') && !entry.name.endsWith('.part'))
    .map((entry) => ({ name: entry.name, path: `${normalized}/${entry.name}`, isdir: entry.isDirectory() }))
}

// Live listings are kept for a minute: opening a folder lists every subfolder (and looks below them for covers
// and albums), and going back from the player opened it all again - "Christliche" (161 folders) took 2 s every
// time. Requests for the same folder at the same time share one PROPFIND. Changes on the NAS show up after at
// most a minute; a new NAS login or "Reload covers" empties the cache.
const NAS_LIST_CACHE_MS = 60 * 1000
const NAS_LIST_CACHE_MAX = 600
const nasListCache = new Map<string, { at: number; files: Promise<NasFileEntry[] | undefined> }>()

function nasListCacheClear(): void {
  nasListCache.clear()
}

function nasListFilesLiveCached(folderPath: string): Promise<NasFileEntry[] | undefined> {
  const key = normalizeNasPath(folderPath)
  const hit = nasListCache.get(key)
  if (hit && Date.now() - hit.at < NAS_LIST_CACHE_MS) {
    return hit.files
  }
  const entry = { at: Date.now(), files: nasAccess.withSession((session) => session.list(folderPath)) }
  nasListCache.delete(key) // re-insert: the map's order is the age order for the eviction below
  nasListCache.set(key, entry)
  const forget = () => {
    if (nasListCache.get(key) === entry) nasListCache.delete(key)
  }
  // a failed or session-less listing is not kept
  entry.files.then((files) => files === undefined && forget(), forget)
  while (nasListCache.size > NAS_LIST_CACHE_MAX) {
    nasListCache.delete(nasListCache.keys().next().value as string)
  }
  return entry.files
}

// Lists a NAS folder: live from the NAS, and from whatever is stored locally if the NAS is unreachable.
// A downloaded folder is listed live too while the NAS is known to answer (a session is active), so episodes added
// on the NAS after the download show up (and play from the NAS; the downloaded files still play from here, see
// /api/nas/stream). Without an active session it is listed from the copy straight away - no waiting on a NAS that
// is off.
async function nasListFiles(folderPath: string): Promise<NasFileEntry[]> {
  if (nasIsDownloaded(folderPath) && (!nasAccess.signedIn || nasAccess.isAway())) {
    const local = await nasLocalListFiles(folderPath)
    if (local) {
      return local
    }
  }
  try {
    const live = await nasListFilesLiveCached(folderPath)
    if (live !== undefined) {
      return live
    }
  } catch (error) {
    if (!(error instanceof NasApiError || error instanceof NasSessionExpiredError)) {
      nasAccess.markAway()
    }
  }
  const local = await nasLocalListFiles(folderPath)
  if (local) {
    return local
  }
  throw new Error(`NAS folder not available: ${folderPath}`)
}

// The folder's picture: "cover", "folder", "front" or "albumart" first, then any other picture except an obvious
// back side / booklet page - the first image in the NAS's order was often "back.jpg".
function pickCoverImage(files: NasFileEntry[]): NasFileEntry | undefined {
  const images = files.filter((f) => !f.isdir && /\.(jpe?g|jfif|png|webp)$/i.test(f.name))
  const base = (f: NasFileEntry) => f.name.replace(/\.[^.]+$/, '').toLowerCase()
  return (
    // stored by the box next to a picture that is not square (see saveOnlineCoverToFolder)
    images.find((f) => base(f) === 'cover-online') ??
    // a cover chosen in the app (cover-apply) before folder.jpg / AlbumArt*.jpg of a ripping program
    images.find((f) => base(f) === 'cover') ??
    images.find((f) => /^(cover|folder|front|albumart\w*)$/.test(base(f))) ??
    images.find((f) => /cover|front/.test(base(f)) && !/back/.test(base(f))) ??
    images.find((f) => !/back|rueck|rück|inlay|booklet|cd\d?$|disc/.test(base(f))) ??
    images[0]
  )
}

function nasFindCoverImage(files: NasFileEntry[]): string | undefined {
  return pickCoverImage(files)?.path
}

// A folder without a picture of its own (e.g. an artist folder holding only album subfolders)
// gets the first cover found one level below it, in listing order - checked one subfolder at a
// time (not in parallel) and stops at the first hit, so this stays cheap even for a folder with
// many subfolders. Only one level deep, unlike the local library's multi-level version.
async function nasFindCoverBelow(files: NasFileEntry[]): Promise<string | undefined> {
  for (const sub of files.filter((f) => f.isdir).slice(0, 5)) {
    try {
      const subFiles = await nasListFiles(sub.path)
      const cover = nasFindCoverImage(subFiles)
      if (cover) {
        return cover
      }
    } catch {
      // Unreadable folder - try the next one.
    }
  }
  return undefined
}

// Changes when the covers are reloaded (and at every start of the backend). It is part of the cover
// address, so a browser that still holds an older picture of the same address (from the time covers were
// cached for a day) asks for the picture again instead of showing the old one.
let nasCoverVersion = Date.now()

// Only used for covers, which are asked for as small thumbnails.
function nasStreamUrl(filePath: string): string {
  return `/api/nas/stream?path=${encodeURIComponent(filePath)}&w=400&v=${nasCoverVersion}`
}

// Subfolders that hold no album: DSM's "@eaDir", recycle bin and snapshots, and picture folders next to the audio.
const nasPictureFolder = /^(covers?|scans?|artworks?|booklet|bilder|images?|pictures?)$/i
function nasHasAudio(files: NasFileEntry[]): boolean {
  return files.some((f) => !f.isdir && nasAudioExtensions.some((ext) => f.name.toLowerCase().endsWith(ext)))
}

// A folder with subfolders is a "container": the kids' UI drills into it like an artist level instead of trying to
// play it. This allows any number of nesting levels. Audio files lying next to the subfolders are not lost: the
// folder's listing starts with an entry that plays just them (see ownFilesOnly below). Before, such a folder counted
// as an album, and its subfolders could not be reached.
// With audio files of its own, a folder is a container only when one of its subfolders holds audio, in it or one
// level below ("Staffel 1/Folge 1"): an "eBook" folder next to an audiobook's files leaves it an album. Checked for
// such mixed folders only; it stops at the first audio found and looks at no more than 10 × 6 folders.
function nasRealSubfolders(files: NasFileEntry[]): NasFileEntry[] {
  return files.filter((f) => f.isdir && !nasIndexSkip(f.name) && !nasPictureFolder.test(f.name))
}

async function folderIsContainer(
  files: NasFileEntry[],
  listFiles: (folder: string) => Promise<NasFileEntry[]>,
): Promise<boolean> {
  const subfolders = nasRealSubfolders(files)
  if (subfolders.length === 0) return false
  if (!nasHasAudio(files)) return true
  const list = async (folder: string) => {
    try {
      return await listFiles(folder)
    } catch {
      return [] // unreadable: look at the next one
    }
  }
  for (const sub of subfolders.slice(0, 10)) {
    const inner = await list(sub.path)
    if (nasHasAudio(inner)) return true
    for (const deeper of nasRealSubfolders(inner).slice(0, 5)) {
      if (nasHasAudio(await list(deeper.path))) return true
    }
  }
  return false
}

// --- Folder index ------------------------------------------------------------------------------------------------
// What a folder list needs of each subfolder - does it hold audio, is it a folder of albums, which picture - is kept
// here together with the subfolder's ETag/date on the NAS, on the SD card (survives a restart). Opening a folder then
// reads just that one folder live (so new or removed folders show at once) and takes every unchanged subfolder from
// the index; only new or changed ones are read. Before, every subfolder was read (and below it looked for covers
// and albums): an artist with 200 albums needed 200+ requests and several seconds. The library walk (see
// scanAlbumsForOnlineCovers) renews the index in the background.
interface NasFolderFacts {
  v?: string // the folder's ETag/date on the NAS when these facts were read
  audio: boolean
  container: boolean // see folderIsContainer()
  own?: string // its own picture
  ownV?: string // that picture's ETag/date (thumbnail cache key)
  below?: string // without an own picture: one found in a subfolder (see nasFindCoverBelow)
  track?: string | null // without an own picture: its first MP3 / FLAC, whose embedded picture can be the cover (null: none)
  trackV?: string // that file's ETag/date
  at: number
  f?: number // the format of these facts (NAS_FACTS_FORMAT): older ones are read again once
}
// (2: .opus counts as audio - a folder of Opus files was kept as "no audio", and an .ogg album without a track for its cover)
const NAS_FACTS_FORMAT = 2
const nasFolderIndexFile = path.join(CACHE_DIR, 'nas-folders.json')
let nasFolderIndex: Record<string, NasFolderFacts> = (() => {
  try {
    return JSON.parse(fs.readFileSync(nasFolderIndexFile, 'utf8')) as Record<string, NasFolderFacts>
  } catch {
    return {}
  }
})()
let nasFolderIndexTimer: NodeJS.Timeout | undefined

function nasFolderIndexStore(key: string, facts: NasFolderFacts): void {
  nasFolderIndex[key] = facts
  nasFolderIndexSaveSoon()
}

function nasFolderIndexClear(): void {
  nasFolderIndex = {}
  nasFolderIndexSaveSoon()
}

// Written at most once a minute (SD card), atomically.
function nasFolderIndexSaveSoon(): void {
  if (nasFolderIndexTimer) return
  nasFolderIndexTimer = setTimeout(() => {
    nasFolderIndexTimer = undefined
    void (async () => {
      try {
        await mkdir(path.dirname(nasFolderIndexFile), { recursive: true })
        const tmp = `${nasFolderIndexFile}.tmp`
        await writeFile(tmp, JSON.stringify(nasFolderIndex))
        await rename(tmp, nasFolderIndexFile)
      } catch (error) {
        console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] saving the NAS folder index failed: ${error}`)
      }
    })()
  }, 60 * 1000)
}

// The facts of one folder: from the index when its ETag/date (from the listing of the folder above) is unchanged,
// else read now. Without a version (the marked top folders) always read now.
async function nasFolderFacts(folderPath: string, version?: string): Promise<NasFolderFacts> {
  const key = normalizeNasPath(folderPath)
  const known = nasFolderIndex[key]
  // (an album without a picture read before the box looked at the first audio file: read again once)
  if (known && version !== undefined && known.v === version && known.f === NAS_FACTS_FORMAT && (known.own || !known.audio || known.track !== undefined)) return known
  const files = await nasListFiles(folderPath)
  const own = pickCoverImage(files)
  const facts: NasFolderFacts = {
    f: NAS_FACTS_FORMAT,
    v: version,
    audio: nasHasAudio(files),
    container: await folderIsContainer(files, nasListFiles),
    own: own?.path,
    ownV: own?.version,
    below: own ? undefined : await nasFindCoverBelow(files),
    ...(own ? {} : coverTrackFacts(files)),
    at: Date.now(),
  }
  nasFolderIndexStore(key, facts)
  return facts
}

// Builds the ready-to-use Media entry for one NAS folder. ownFilesOnly: the entry that plays the audio files of a
// container folder itself (first in its listing).
async function nasBuildMediaEntry(
  folderPath: string,
  artistName: string,
  title: string,
  fallbackCoverPath?: string,
  ownFilesOnly = false,
  version?: string,
): Promise<Record<string, unknown>> {
  return nasEntryFromFacts(folderPath, artistName, title, await nasFolderFacts(folderPath, version), fallbackCoverPath, ownFilesOnly)
}

function nasEntryFromFacts(
  folderPath: string,
  artistName: string,
  title: string,
  facts: NasFolderFacts,
  fallbackCoverPath?: string,
  ownFilesOnly = false,
): Record<string, unknown> {
  const ownCoverPath = facts.own ?? (ownFilesOnly ? undefined : facts.below)
  const isContainer = !ownFilesOnly && facts.container
  // (the parents chose "no cover" for this folder in the app: none, whatever pictures it has)
  const hidden = coverHidden('nas', folderPath)
  // An album without a picture: the one embedded in its first audio file, else its own cover from the internet - both
  // beat the series' picture from the folder above.
  // An album whose picture is not square (scanned cassette inlay): its online cover, if one was found.
  const cover = hidden
    ? undefined
    : ((facts.own && !isContainer ? onlineInsteadOfOwn('nas', folderPath, facts.own) : undefined) ??
      (ownCoverPath ? nasStreamUrl(ownCoverPath) : undefined) ??
      (isContainer ? undefined : embeddedAlbumCover('nas', facts.track, facts.trackV)) ??
      (isContainer ? undefined : onlineAlbumCover('nas', folderPath)) ??
      (fallbackCoverPath ? nasStreamUrl(fallbackCoverPath) : undefined))
  return {
    type: 'nas',
    category: 'nas',
    artist: artistName,
    title,
    nasPath: folderPath,
    nasIsContainer: isContainer,
    ...(ownFilesOnly ? { ownFiles: true } : {}),
    ...(hidden ? { coverHidden: true } : {}),
    cover,
    artistcover: cover,
  }
}

// Online cover of an album folder (NAS path or library path), see online-covers.ts; asks for a lookup when there is
// none yet. The folder above names the series ("Pumuckl/029 Originalmusik").
function onlineAlbumCover(
  type: 'nas' | 'local',
  folderPath: string,
  reason: 'missing' | 'notSquare' = 'missing',
): string | undefined {
  const parts = folderPath.split('/').filter(Boolean)
  const album = parts.at(-1)
  // (a folder the parents want without a cover: not looked up either)
  if (!album || coverHidden(type, folderPath)) return undefined
  return onlineCovers.coverFor(type, folderPath, parts.at(-2) ?? '', album, reason)
}

// --- Cover shapes -------------------------------------------------------------------------------------------------
// Width / height of the albums' own pictures, measured on their thumbnails (made by the library walk). A picture far
// from square - mostly a scanned cassette inlay - gets the album's online cover in its place (when one is found and
// not discarded); the picture on the NAS / on disk stays as it is. Keys: nas:<NAS path> / local:<library path>.
const coverShapesFile = path.join(CACHE_DIR, 'cover-shapes.json')
let coverShapes: Record<string, number> = (() => {
  try {
    return JSON.parse(fs.readFileSync(coverShapesFile, 'utf8')) as Record<string, number>
  } catch {
    return {}
  }
})()
let coverShapesTimer: NodeJS.Timeout | undefined

function coverShapeStore(key: string, ratio: number): void {
  if (coverShapes[key] === ratio) return
  coverShapes[key] = ratio
  if (coverShapesTimer) return
  coverShapesTimer = setTimeout(() => {
    coverShapesTimer = undefined
    void (async () => {
      try {
        const tmp = `${coverShapesFile}.tmp`
        await writeFile(tmp, JSON.stringify(coverShapes))
        await rename(tmp, coverShapesFile)
      } catch (error) {
        console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] saving the cover shapes failed: ${error}`)
      }
    })()
  }, 60 * 1000)
}

function coverIsNotSquare(key: string): boolean {
  const ratio = coverShapes[key]
  return ratio !== undefined && (ratio < 0.85 || ratio > 1.18)
}

// Width / height of a JPEG (the thumbnails are JPEGs): from its SOF marker.
function jpegRatio(b: Buffer): number | undefined {
  if (b[0] !== 0xff || b[1] !== 0xd8) return undefined
  let p = 2
  while (p + 9 < b.length) {
    if (b[p] !== 0xff) return undefined
    const marker = b[p + 1]
    const length = b.readUInt16BE(p + 2)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = b.readUInt16BE(p + 5)
      const width = b.readUInt16BE(p + 7)
      return height > 0 ? Math.round((width / height) * 1000) / 1000 : undefined
    }
    p += 2 + length
  }
  return undefined
}

async function measureCoverShape(key: string, thumb: string | undefined): Promise<void> {
  if (!thumb) return
  const ratio = jpegRatio(await readFileRange(thumb, 0, 65535).catch(() => Buffer.alloc(0)))
  if (ratio !== undefined) coverShapeStore(key, ratio)
}

// The online cover shown instead of an album's own picture that is not square (asks for it when not known yet).
function onlineInsteadOfOwn(type: 'nas' | 'local', folderPath: string, ownPicture: string): string | undefined {
  return coverIsNotSquare(`${type}:${ownPicture}`) ? onlineAlbumCover(type, folderPath, 'notSquare') : undefined
}

// The NAS login password is kept in the config file encrypted (AES-256-GCM), so the configuration
// backup does not carry it in clear text. The key is derived from this box's hardware serial: a backup
// restored on the same box keeps working, on another box the password can not be read and the NAS
// login has to be entered again. A clear-text password from an older config is still accepted and is
// encrypted the next time the login is saved.
const nasSecretPrefix = 'enc:v1:'
let nasKeyCache: Buffer | undefined

function nasKey(): Buffer {
  if (!nasKeyCache) {
    let seed = ''
    try {
      seed = fs.readFileSync('/proc/cpuinfo', 'utf8').match(/^Serial\s*:\s*(\S+)/m)?.[1] ?? ''
    } catch {
      // not a Raspberry Pi
    }
    if (!seed) {
      try {
        seed = fs.readFileSync('/etc/machine-id', 'utf8').trim()
      } catch {
        // no machine id either
      }
    }
    nasKeyCache = crypto.scryptSync(`mupibox-nas:${seed}`, 'mupibox-nas-login-v1', 32)
  }
  return nasKeyCache
}

function nasEncrypt(plain: string): string {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', nasKey(), iv)
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  return nasSecretPrefix + Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64')
}

// Returns the clear text, or undefined if the value can not be decrypted (e.g. config from another box).
function nasDecrypt(value: string): string | undefined {
  if (!value.startsWith(nasSecretPrefix)) {
    return value
  }
  try {
    const raw = Buffer.from(value.slice(nasSecretPrefix.length), 'base64')
    const decipher = crypto.createDecipheriv('aes-256-gcm', nasKey(), raw.subarray(0, 12))
    decipher.setAuthTag(raw.subarray(12, 28))
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8')
  } catch {
    return undefined
  }
}

// Changes go through the shared config writer (updateMupiboxConfig): it serialises them with every
// other config write of this server and holds the flock the admin interface uses, so neither several
// requests at once (e.g. one per folder when "Save selection" is pressed) nor a save in the admin
// interface overwrite each other. `change` is either the values to set or a function that computes them
// from the current settings (returning undefined = no write).
function updateNasConfig(
  change: Record<string, unknown> | ((settings: NasConfig | undefined) => Record<string, unknown> | undefined),
): Promise<void> {
  return updateMupiboxConfig((cfg) => {
    const current = cfg as MupiboxConfig
    const partial = typeof change === 'function' ? change(nasSettings(current)) : change
    if (!partial) {
      return false
    }
    // Old config files call this section "synology": carry its values over to "nas" and drop the old key.
    const merged = { ...(nasSettings(current) ?? {}), ...partial }
    delete cfg.synology
    cfg.nas = merged
  })
}

// --- Profiles: named selections of the NAS tab ---------------------------------------------------
// Every profile remembers the "Show", "Hide" and "Download local" folders and the NAS login (address +
// account, never the password) it was made with. Exactly one profile is active; saving the selection
// updates it. A profile can only be loaded while the same NAS/account is connected. They live in the
// config file, so the configuration backup contains them.

const nasDefaultProfile = 'standard'
const nasProfileNamePattern = /^[\p{L}\p{N}][\p{L}\p{N} .()-]{0,39}$/u

// The NAS of an address: "nas:5005" (WebDAV) and "nas" (SMB) are the same NAS - its shares are the top folders both
// ways, so a profile made over WebDAV fits the SMB login too.
function nasAddressKey(address: string | undefined): string {
  const text = (address ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '').toLowerCase()
  const slash = text.indexOf('/')
  const host = slash < 0 ? text : text.slice(0, slash)
  const rest = slash < 0 ? '' : text.slice(slash)
  return host.replace(/^\[(.*)\](?::\d+)?$/, '$1').replace(/^([^:]*):\d+$/, '$1') + rest
}

// A profile created before any login (no address/account yet) is not bound to a NAS and fits any login.
function nasProfileMatchesLogin(profile: NasProfile, settings: NasConfig | undefined): boolean {
  if (!profile.address && !profile.account) {
    return true
  }
  return (
    nasAddressKey(profile.address) === nasAddressKey(settings?.address) &&
    profile.account.trim().toLowerCase() === (settings?.account ?? '').trim().toLowerCase()
  )
}

function nasGetProfile(profiles: Record<string, NasProfile>, name: string): NasProfile | undefined {
  return Object.hasOwn(profiles, name) ? profiles[name] : undefined
}

function nasProfileSnapshot(settings: NasConfig | undefined, created = Date.now()): NasProfile {
  return {
    created,
    address: settings?.address ?? '',
    account: settings?.account ?? '',
    artistFolders: [...(settings?.artistFolders ?? [])],
    hiddenFolders: [...(settings?.hiddenFolders ?? [])],
    downloadFolders: [...(settings?.downloadFolders ?? [])],
    folderCategories: { ...(settings?.folderCategories ?? {}) },
    folderSplit: [...(settings?.folderSplit ?? [])],
  }
}

// The profiles of the config; "standard" always exists (made from the current selection if it is missing).
function nasProfilesOf(settings: NasConfig | undefined): { profiles: Record<string, NasProfile>; active: string } {
  const profiles = { ...(settings?.profiles ?? {}) }
  if (!nasGetProfile(profiles, nasDefaultProfile)) {
    profiles[nasDefaultProfile] = nasProfileSnapshot(settings)
  }
  const active = settings?.activeProfile && nasGetProfile(profiles, settings.activeProfile) ? settings.activeProfile : nasDefaultProfile
  return { profiles, active }
}

// Keeps the active profile in step with a change of the selection (used by /mark). Also stores the
// profile list the first time, so "standard" is part of the config from then on.
function nasTrackActiveProfile(settings: NasConfig | undefined, changes: Record<string, unknown>): Record<string, unknown> {
  const { profiles, active } = nasProfilesOf(settings)
  const profile = nasGetProfile(profiles, active)
  if (!profile || !nasProfileMatchesLogin(profile, settings)) {
    return { profiles, activeProfile: active } // other NAS/login than the profile: leave the profile as it is
  }
  const pick = (key: 'artistFolders' | 'hiddenFolders' | 'downloadFolders'): string[] =>
    (changes[key] as string[] | undefined) ?? settings?.[key] ?? []
  return {
    profiles: {
      ...profiles,
      [active]: {
        ...profile,
        address: profile.address || (settings?.address ?? ''),
        account: profile.account || (settings?.account ?? ''),
        artistFolders: pick('artistFolders'),
        hiddenFolders: pick('hiddenFolders'),
        downloadFolders: pick('downloadFolders'),
        folderCategories: (changes.folderCategories as NasConfig['folderCategories']) ?? settings?.folderCategories ?? {},
        folderSplit: (changes.folderSplit as string[] | undefined) ?? settings?.folderSplit ?? [],
      },
    },
    activeProfile: active,
  }
}

app.get('/api/nas/profiles', localOrElternSession, async (_req, res) => {
  try {
    // Store the profile list once, so "standard" exists in the config (and thus in the backup).
    await updateNasConfig((settings) => {
      const { profiles, active } = nasProfilesOf(settings)
      return settings?.profiles && nasGetProfile(settings.profiles, nasDefaultProfile) ? undefined : { profiles, activeProfile: active }
    })
    const settings = nasSettings(await getMupiboxConfig())
    const { profiles, active } = nasProfilesOf(settings)
    const list = Object.keys(profiles)
      .sort((x, y) => (x === nasDefaultProfile ? -1 : y === nasDefaultProfile ? 1 : x.localeCompare(y)))
      .map((name) => ({
        name,
        active: name === active,
        created: profiles[name].created,
        address: profiles[name].address,
        account: profiles[name].account,
        matchesLogin: nasProfileMatchesLogin(profiles[name], settings),
        shown: profiles[name].artistFolders.length,
        hidden: profiles[name].hiddenFolders.length,
        download: profiles[name].downloadFolders.length,
      }))
    res.json({ success: true, active, profiles: list })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to list NAS profiles: ${error}`)
    res.status(500).json({ success: false })
  }
})

// Stores the current (saved) selection under `name` and makes it the active profile. An existing name is
// only replaced with overwrite: true.
app.post('/api/nas/profiles/create', localOrElternSession, async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
  if (!nasProfileNamePattern.test(name)) {
    res.status(400).json({ success: false, error: 'invalid_name' })
    return
  }
  if (!(await nasAccess.active())) {
    res.status(401).json({ success: false, error: 'not_logged_in' })
    return
  }
  try {
    let exists = false
    await updateNasConfig((settings) => {
      const { profiles } = nasProfilesOf(settings)
      const old = nasGetProfile(profiles, name)
      if (old && req.body?.overwrite !== true) {
        exists = true
        return undefined
      }
      return { profiles: { ...profiles, [name]: nasProfileSnapshot(settings, old?.created) }, activeProfile: name }
    })
    res.json(exists ? { success: false, error: 'exists' } : { success: true })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to create NAS profile: ${error}`)
    res.status(500).json({ success: false })
  }
})

// Makes a profile the active selection. Refused if another NAS/account is connected than the one the
// profile was made with. Folders that no longer exist on the NAS are reported (`missing`), not removed.
app.post('/api/nas/profiles/load', localOrElternSession, async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name : ''
  const session = await nasAccess.active()
  if (!session) {
    res.status(401).json({ success: false, error: 'not_logged_in' })
    return
  }
  try {
    const before = nasSettings(await getMupiboxConfig())
    const profile = nasGetProfile(nasProfilesOf(before).profiles, name)
    if (!profile) {
      res.status(404).json({ success: false, error: 'unknown_profile' })
      return
    }
    if (!nasProfileMatchesLogin(profile, before)) {
      res.json({ success: false, error: 'different_login' })
      return
    }
    await updateNasConfig((settings) => {
      const { profiles } = nasProfilesOf(settings)
      const bound = { ...profile, address: profile.address || (settings?.address ?? ''), account: profile.account || (settings?.account ?? '') }
      return {
        artistFolders: [...bound.artistFolders],
        hiddenFolders: [...bound.hiddenFolders],
        downloadFolders: [...bound.downloadFolders],
        folderCategories: { ...(bound.folderCategories ?? {}) },
        folderSplit: [...(bound.folderSplit ?? [])],
        profiles: { ...profiles, [name]: bound },
        activeProfile: name,
      }
    })
    localLibraryVersion = Date.now()
    const paths = Array.from(new Set([...profile.artistFolders, ...profile.hiddenFolders, ...profile.downloadFolders]))
    let unverified = 0
    const exists = await mapWithConcurrency(paths, 4, async (folderPath) => {
      try {
        return await session.folderExists(folderPath)
      } catch {
        unverified++ // could not be checked (network) - not reported as missing
        return true
      }
    })
    res.json({ success: true, missing: paths.filter((_, index) => !exists[index]), unverified })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to load NAS profile: ${error}`)
    res.status(500).json({ success: false })
  }
})

// Takes folders that no longer exist out of a profile (and out of the selection if it is the active one).
app.post('/api/nas/profiles/remove-missing', localOrElternSession, async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name : ''
  const drop = new Set(Array.isArray(req.body?.paths) ? req.body.paths.filter((p: unknown) => typeof p === 'string') : [])
  try {
    let found = false
    await updateNasConfig((settings) => {
      const { profiles, active } = nasProfilesOf(settings)
      const profile = nasGetProfile(profiles, name)
      if (!profile) {
        return undefined
      }
      found = true
      const strip = (list: string[] | undefined): string[] => (list ?? []).filter((p) => !drop.has(p))
      const change: Record<string, unknown> = {
        profiles: {
          ...profiles,
          [name]: {
            ...profile,
            artistFolders: strip(profile.artistFolders),
            hiddenFolders: strip(profile.hiddenFolders),
            downloadFolders: strip(profile.downloadFolders),
            folderCategories: nasKeepCategories(profile.folderCategories, strip(profile.artistFolders)),
            folderSplit: strip(profile.folderSplit),
          },
        },
      }
      if (name === active) {
        change.artistFolders = strip(settings?.artistFolders)
        change.hiddenFolders = strip(settings?.hiddenFolders)
        change.downloadFolders = strip(settings?.downloadFolders)
        change.folderCategories = nasKeepCategories(settings?.folderCategories, change.artistFolders as string[])
        change.folderSplit = strip(settings?.folderSplit)
      }
      return change
    })
    res.json({ success: found })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to clean NAS profile: ${error}`)
    res.status(500).json({ success: false })
  }
})

app.post('/api/nas/profiles/delete', localOrElternSession, async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name : ''
  if (name === nasDefaultProfile) {
    res.json({ success: false, error: 'standard' })
    return
  }
  try {
    let error: string | undefined
    await updateNasConfig((settings) => {
      const { profiles, active } = nasProfilesOf(settings)
      if (!nasGetProfile(profiles, name)) {
        error = 'unknown_profile'
        return undefined
      }
      if (name === active) {
        error = 'active'
        return undefined
      }
      const { [name]: _removed, ...others } = profiles
      return { profiles: others, activeProfile: active }
    })
    res.json(error ? { success: false, error } : { success: true })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to delete NAS profile: ${error}`)
    res.status(500).json({ success: false })
  }
})

// NAS administration (login, browsing the whole NAS, profiles, index, selecting folders, downloads): the admin
// interface calls these routes server-side through localhost (nas.php), the new app with its parents' session and
// CSRF token (localOrElternSession). Open to the LAN they exposed the box's NAS login and the whole NAS to anyone.
app.post('/api/nas/login', localOrElternSession, async (req, res) => {
  const { address, https: useHttps, account, password, rememberMe, certFingerprint, protocol, domain } = req.body ?? {}
  if (typeof address !== 'string' || !address || typeof account !== 'string' || !account || typeof password !== 'string' || !password) {
    res.status(400).json({ success: false, error: 'address, account and password are required.' })
    return
  }
  if (protocol === 'smb') {
    await nasLoginSmb(res, { address, account, password, rememberMe: rememberMe === true, domain: typeof domain === 'string' ? domain.trim() : '' })
    return
  }

  const base = nasResolveBase(address, Boolean(useHttps))
  // (the box itself is no NAS: its own services got the requests with the NAS's login otherwise)
  let nasHost = ''
  try {
    nasHost = new URL(base).hostname.replace(/^\[|\]$/g, '')
  } catch {
    nasHost = ''
  }
  if (!nasHost || neverFetched(nasHost)) {
    res.status(400).json({ success: false, error: 'address is not a NAS address.' })
    return
  }
  // A certificate fingerprint the parents confirmed in the admin interface (SHA-256, "AB:CD:..."): only for https.
  const fingerprint =
    base.startsWith('https:') && typeof certFingerprint === 'string' && /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/i.test(certFingerprint)
      ? certFingerprint.toUpperCase()
      : undefined
  // A wrong password may be answered slowly by some NAS models: be generous here.
  const result = await webdavLogin(base, account, password, 25000, fingerprint)
  if (!result.success || !result.provider) {
    res.json({ success: false, error: result.error, certificate: result.certificate })
    return
  }

  // (without "merken": kept in memory until signed off or restarted - its password is in no config)
  nasAccess.use(result.provider, rememberMe !== true)
  nasListCacheClear() // another NAS or account: its folders
  smbDisconnect(nasSmb).catch(() => undefined) // (a share mounted before is not needed any more)

  // The config holds the latest login in any case (the NAS page, profiles, photos and the backup read it there) - its
  // password only with "merken".
  try {
    await updateNasConfig({
      protocol: 'webdav',
      address,
      https: Boolean(useHttps),
      account,
      password: rememberMe === true ? nasEncrypt(password) : '',
      rememberMe: rememberMe === true,
      certFingerprint: fingerprint ?? '',
      share: '',
      domain: '',
    })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to save NAS login: ${error}`)
  }

  res.json({ success: true })
})

// The login to a share (\\nas\Musik): mounted anew with this login - cifs-utils installed first when the box has none
// (a minute or two, once). The reason of a failure goes to the app as `reason`.
async function nasLoginSmb(
  res: express.Response,
  login: { address: string; account: string; password: string; rememberMe: boolean; domain: string },
): Promise<void> {
  const target = parseSmbAddress(login.address)
  if (!target || neverFetched(target.host)) {
    res.status(400).json({ success: false, reason: 'address', error: 'address is not a share address (\\\\NAS\\share).' })
    return
  }
  if (login.domain.length > 64 || /[\r\n]/.test(login.domain) || /[\r\n]/.test(login.account) || /[\r\n]/.test(login.password)) {
    res.status(400).json({ success: false, reason: 'auth', error: 'account, password or domain not usable.' })
    return
  }
  // (SMB does not care about upper and lower case, the box's paths do: the share as the folders chosen before spell
  // it - "\\nas\Music" for a share whose folders were chosen over WebDAV as "/music/...")
  const chosen = nasSettings(await getMupiboxConfig())
  const spelled = [...(chosen?.artistFolders ?? []), ...(chosen?.hiddenFolders ?? []), ...(chosen?.downloadFolders ?? [])]
    .map((p) => p.split('/').filter(Boolean)[0])
    .find((first) => first && first !== target.share && first.toLowerCase() === target.share.toLowerCase())
  if (spelled) target.share = spelled
  const result = await smbConnect(
    { host: target.host, share: target.share, account: login.account, password: login.password, domain: login.domain || undefined },
    nasSmb,
    true,
  )
  if (!result.provider) {
    const reason = result.error ?? 'other'
    res.json({ success: false, reason, error: smbErrorText(reason) })
    return
  }
  nasAccess.use(result.provider, !login.rememberMe)
  nasListCacheClear()
  // (the latest login in the config in any case, its password only with "merken" - see the WebDAV login)
  try {
    await updateNasConfig({
      protocol: 'smb',
      address: target.host,
      share: target.share,
      domain: login.domain,
      https: false,
      account: login.account,
      password: login.rememberMe ? nasEncrypt(login.password) : '',
      rememberMe: login.rememberMe,
      certFingerprint: '',
    })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to save NAS login: ${error}`)
  }
  // (the folder given below the share: the app opens the tree there)
  res.json({ success: true, folder: `/${[target.share, ...target.folder.split('/').filter(Boolean)].join('/')}` })
}

// --- Folder index for the admin page's "Filter folders" ----------------------
// Walking a big NAS folder by folder takes minutes, so the admin page filters against an index
// (folder paths only, no files) that the backend builds in the background and keeps on disk.
// It is only used for that filter - the tree and the kids' NAS tab always list the NAS live.
// Rebuilt on demand ("Refresh index") and automatically once it is older than a day.

const nasIndexPath = path.join(DATA_DIR, 'nas-folder-index.json')
const nasIndexMaxAgeMs = 24 * 60 * 60 * 1000
const nasIndexRetryMs = 10 * 60 * 1000
const nasIndexMaxDepth = 12
const nasIndexMaxFolders = 200000

interface NasFolderIndex {
  updated: number
  folders: string[]
  // the folders it was made below (the shown ones)
  roots?: string[]
  // 2: made below the shown folders (before: the whole NAS, also with roots [])
  v?: number
}

// What the search of the app's NAS page looks through: the shown folders and all below them - the box needs no index
// for showing them (it lists them live), the search is for picking subfolders there. Nothing shown: nothing to
// search, the NAS is not walked at all (the tree of the page shows its folders). NAS paths, none inside another.
function nasIndexRoots(settings: NasConfig | undefined): string[] {
  const paths = nasShownFolders(settings)
    .filter((v) => typeof v === 'string')
    .map((v) => v.split('/').filter(Boolean))
    .filter((parts) => parts.length > 0 && !parts.some((p) => p === '.' || p === '..'))
    .map((parts) => `/${parts.join('/')}`)
  const unique = [...new Set(paths)].sort()
  return unique.filter((p) => !unique.some((q) => q !== p && p.startsWith(`${q}/`)))
}

const sameRoots = (a: string[] | undefined, b: string[]) => (a ?? []).length === b.length && (a ?? []).every((p, i) => p === b[i])

let nasIndexCache: NasFolderIndex | undefined
let nasIndexLoaded = false
let nasIndexLastAttempt = 0
let nasIndexLastRoots: string[] | undefined // the shown folders the last run was for
const nasIndexJob = { running: false, folders: 0, error: '' }

async function loadNasIndex(): Promise<NasFolderIndex | undefined> {
  if (!nasIndexLoaded) {
    nasIndexLoaded = true
    try {
      const parsed = JSON.parse(await readFile(nasIndexPath, 'utf8'))
      if (Array.isArray(parsed?.folders) && typeof parsed.updated === 'number') {
        nasIndexCache = parsed
      }
    } catch {
      // No index yet.
    }
  }
  return nasIndexCache
}

// Recycle bins, snapshots and DSM's "@eaDir" thumbnail folders are noise for the filter.
function nasIndexSkip(name: string): boolean {
  return name.startsWith('@') || name === '#recycle' || name === '#snapshot'
}

async function buildNasIndex(): Promise<void> {
  if (nasIndexJob.running) {
    return
  }
  nasIndexJob.running = true
  nasIndexJob.folders = 0
  nasIndexJob.error = ''
  nasIndexLastAttempt = Date.now()
  let again = false
  try {
    const settings = nasSettings(await getMupiboxConfig())
    const roots = nasIndexRoots(settings)
    const hiddenFolders = settings?.hiddenFolders ?? []
    nasIndexLastRoots = roots
    // (the shown folders themselves are found too - the search finds "Hörspiele" as well)
    const found: string[] = [...roots]
    let skipped = 0
    let unanswered = 0 // of those: the NAS did not answer at all (not "gone" or "no permission")
    let level = roots // (none shown: an empty index at once)
    // Level by level, at most 4 requests in flight (same limit as elsewhere: a big NAS behind a
    // DDNS address does not cope with bursts). Over SMB too: with 8 the kernel's requests to the NAS piled up until
    // a listing ran into its time limit and the NAS counted as away.
    for (let depth = 0; level.length > 0 && depth < nasIndexMaxDepth && found.length < nasIndexMaxFolders; depth++) {
      const listings = await mapWithConcurrency(level, 4, async (folder) => {
        try {
          const list = () => nasAccess.withSession((session) => session.list(folder, undefined, { foldersOnly: true }))
          // (a shown folder on a disk that wakes up: once more after a moment before the run fails)
          const files = depth === 0 ? await list().catch(async () => (await new Promise((r) => setTimeout(r, 3000)), list())) : await list()
          if (files === undefined) {
            throw new Error('Not logged in to the NAS')
          }
          return files
        } catch (error) {
          if (folder === '/' || (depth === 0 && !(error instanceof NasApiError || error instanceof NasSessionExpiredError))) {
            throw error // (a shown folder the NAS did not answer for: no index of the start folders only)
          }
          skipped++ // one unreadable folder must not fail the whole run
          if (!(error instanceof NasApiError || error instanceof NasSessionExpiredError)) unanswered++
          return []
        }
      })
      const next: string[] = []
      for (const files of listings) {
        for (const file of files) {
          if (file.isdir && !nasIndexSkip(file.name) && !nasIsHidden(file.path, hiddenFolders)) {
            found.push(file.path)
            next.push(file.path)
          }
        }
      }
      nasIndexJob.folders = found.length
      level = next
      // (other folders shown in the meantime: started again for them)
      if (!sameRoots(roots, nasIndexRoots(nasSettings(await getMupiboxConfig())))) {
        again = true
        throw new Error('The shown folders changed - started again')
      }
    }
    // The NAS went away during the run: the folders skipped are not unreadable, they were not asked - the index
    // before is kept, the run is tried again later (one in such a gap saved 13 of 44,000 folders).
    if (unanswered > 0 && (nasAccess.isAway() || unanswered >= 10)) {
      throw new Error(`The NAS stopped answering during the index (${unanswered} folders not read)`)
    }
    const index: NasFolderIndex = { updated: Date.now(), folders: found, roots, v: 2 }
    await mkdir(path.dirname(nasIndexPath), { recursive: true })
    const tmp = `${nasIndexPath}.tmp`
    await writeFile(tmp, JSON.stringify(index), 'utf8')
    await rename(tmp, nasIndexPath)
    nasIndexCache = index
    nasIndexLoaded = true
    console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS folder index built: ${found.length} folders (${skipped} unreadable skipped)`)
  } catch (error) {
    nasIndexJob.error = again ? '' : error instanceof Error ? error.message : String(error)
    if (!again) console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS folder index failed: ${nasIndexJob.error}`)
  } finally {
    nasIndexJob.running = false
  }
  if (again) void buildNasIndex()
}

// The NAS login as it is stored (never the password) and whether the box is signed in, plus the saved selection,
// for the NAS page of the app. A remembered login is tried here if there is no session yet (at most 8 s).
app.get('/api/nas/state', localOrElternSession, async (_req, res) => {
  const syn = nasSettings(await getMupiboxConfig())
  const session = nasAccess.signedIn ?? (await Promise.race([nasAccess.active(), new Promise<undefined>((r) => setTimeout(() => r(undefined), 8000))]))
  const protocol = syn?.protocol === 'smb' ? 'smb' : 'webdav'
  const address = syn?.address ?? ''
  const share = syn?.share ?? ''
  // why the box is not signed in although it has a login: refused (WebDAV and SMB), SMB being set up or not installable
  const smbWhy = protocol === 'smb' ? smbWaiting() : undefined
  const why = smbWhy && smbWhy !== 'unreachable' && smbWhy !== 'resolve' && smbWhy !== 'other' ? smbWhy : nasAccess.refused ? 'auth' : ''
  res.json({
    success: true,
    address,
    https: syn?.https === true,
    protocol,
    share,
    domain: syn?.domain ?? '',
    unc: protocol === 'smb' && address && share ? smbDisplayAddress(address, share) : '',
    account: syn?.account ?? '',
    rememberMe: syn?.rememberMe === true,
    hasPassword: Boolean(syn?.password),
    // (a login the NAS refuses is no login: the app shows the form with the reason; while the NAS is away the login
    // the box keeps still is one - the app shows "not reachable", not the form)
    loggedIn: (Boolean(session) || (nasAccess.isAway() && nasHasLogin(syn))) && !why,
    offline: nasAccess.isAway() && !why,
    loginError: why,
    artistFolders: syn?.artistFolders ?? [],
    hiddenFolders: syn?.hiddenFolders ?? [],
    downloadFolders: syn?.downloadFolders ?? [],
    folderCategories: syn?.folderCategories ?? {},
    folderSplit: syn?.folderSplit ?? [],
  })
})

// Signs the box off the NAS: the session is dropped and the remembered password deleted (with it kept, the next
// request would just sign in again). Address and account stay for the next login; the NAS tab of the box is empty
// until then, the downloaded folders stay playable.
app.post('/api/nas/logout', localOrElternSession, async (_req, res) => {
  // (the remembered password first: a request between dropping the session and deleting it signed in again with it)
  try {
    await updateNasConfig({ password: '', rememberMe: false })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS logout: ${error}`)
    res.status(500).json({ success: false })
    return
  }
  nasAccess.clear()
  nasListCacheClear()
  await smbDisconnect(nasSmb).catch(() => undefined)
  console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS: signed out, remembered password deleted`)
  res.json({ success: true })
})

app.get('/api/nas/index/status', localOrElternSession, async (_req, res) => {
  const index = await loadNasIndex()
  const roots = nasIndexRoots(nasSettings(await getMupiboxConfig()))
  // (made for other shown folders than now: made anew at once)
  const changed = Boolean(index) && (index?.v !== 2 || !sameRoots(index?.roots, roots))
  const stale = !index || Date.now() - index.updated > nasIndexMaxAgeMs || changed
  const firstForThese = changed && !sameRoots(nasIndexLastRoots, roots)
  if (stale && !nasIndexJob.running && (firstForThese || Date.now() - nasIndexLastAttempt > nasIndexRetryMs) && (await nasAccess.active())) {
    void buildNasIndex()
  }
  res.json({
    success: true,
    exists: Boolean(index),
    updated: index?.updated ?? 0,
    count: index?.folders.length ?? 0,
    running: nasIndexJob.running,
    folders: nasIndexJob.folders,
    // below how many shown folders the search looks (0: the whole NAS - nothing shown yet)
    roots: roots.length,
    error: nasIndexJob.running ? '' : nasIndexJob.error,
  })
})

app.post('/api/nas/index/refresh', localOrElternSession, async (_req, res) => {
  if (!(await nasAccess.active())) {
    res.status(401).json({ success: false, error: 'not_logged_in' })
    return
  }
  void buildNasIndex()
  res.json({ success: true, running: true })
})

// Folders whose own name contains q (case-insensitive), as full paths.
app.get('/api/nas/index/search', localOrElternSession, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''
  const index = await loadNasIndex()
  if (!index || q === '') {
    res.json({ success: Boolean(index), paths: [], truncated: false })
    return
  }
  const limit = 3000
  const paths: string[] = []
  let truncated = false
  const roots = nasIndexRoots(nasSettings(await getMupiboxConfig()))
  const below = (folder: string) => roots.some((r) => folder === r || folder.startsWith(`${r}/`))
  for (const folder of index.folders) {
    if (below(folder) && folder.slice(folder.lastIndexOf('/') + 1).toLowerCase().includes(q)) {
      if (paths.length >= limit) {
        truncated = true
        break
      }
      paths.push(folder)
    }
  }
  res.json({ success: true, paths, truncated })
})

// A folder marked "Hide in MuPiBox" is left out of the NAS tab together with everything below it.
function nasIsHidden(folderPath: string, hidden: string[]): boolean {
  return hidden.some((h) => folderPath === h || folderPath.startsWith(`${h}/`))
}

// --- NAS folders in the box's categories ---------------------------------------------------------------------
// A shown folder can be put into a category tab (Hörspiele, Musik, Sonstiges) next to Spotify and the SD card, instead
// of the NAS tab (settings.folderCategories). A collection of series ("Hörspiele" with "Benjamin Blümchen", …) can show
// its subfolders one by one (settings.folderSplit): each series a tile of its own with its episodes inside, as an
// artist of the SD card. The NAS tab keeps the shown folders without a category; with none left it is not shown.
const nasBoxCategories: readonly NasBoxCategory[] = ['audiobook', 'music', 'other']
const isNasBoxCategory = (value: unknown): value is NasBoxCategory => nasBoxCategories.includes(value as NasBoxCategory)

function nasCategoryOf(settings: NasConfig | undefined, folder: string): NasBoxCategory | undefined {
  const category = settings?.folderCategories?.[folder]
  return isNasBoxCategory(category) ? category : undefined
}

// The shown folders (not hidden)
function nasShownFolders(settings: NasConfig | undefined): string[] {
  const hidden = settings?.hiddenFolders ?? []
  return (settings?.artistFolders ?? []).filter((p) => !nasIsHidden(p, hidden))
}

// The categories of the folders that are still shown (a folder no longer shown takes its category with it)
function nasKeepCategories(categories: Record<string, unknown> | undefined, shown: string[]): Record<string, NasBoxCategory> {
  const keep: Record<string, NasBoxCategory> = {}
  for (const folder of shown) {
    const category = categories?.[folder]
    if (isNasBoxCategory(category)) keep[folder] = category
  }
  return keep
}

/** Whether the box shows its NAS tab: shown folders without a category are left for it. */
function nasTabWanted(settings: NasConfig | undefined): boolean {
  return nasShownFolders(settings).some((p) => !nasCategoryOf(settings, p))
}

app.get('/api/nas/browse', localOrElternSession, async (req, res) => {
  const folderPath = typeof req.query.path === 'string' ? req.query.path : ''

  try {
    const result = await nasAccess.withSession(async (session) => {
      const config = await getMupiboxConfig()
      const markedFolders = new Set(nasSettings(config)?.artistFolders ?? [])
      const downloadFolders = new Set(nasSettings(config)?.downloadFolders ?? [])
      const hiddenFolders = new Set(nasSettings(config)?.hiddenFolders ?? [])

      const files = await session.list(folderPath || '/')
      // alphabetically, as people look for a folder ("Folge 2" before "Folge 10", upper and lower case alike) - the NAS
      // hands them out in its own order (reported by Andreas)
      const entries = files
        .filter((f) => f.isdir)
        .map((f) => ({ name: f.name, path: f.path, isDirectory: true }))
        .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))

      return entries.map((e) => ({
        ...e,
        isMarked: markedFolders.has(e.path),
        isHidden: hiddenFolders.has(e.path),
        isDownload: downloadFolders.has(e.path),
        isDownloaded: nasIsDownloaded(e.path),
      }))
    })

    if (result === undefined) {
      // (the NAS is away with a login the box keeps: not answering, not signed off)
      if (nasAccess.isAway() && !nasAccess.refused && nasHasLogin(nasSettings(await getMupiboxConfig()))) {
        res.status(502).json({ success: false, error: 'nas_unreachable' })
        return
      }
      res.status(401).json({ success: false, error: 'not_logged_in' })
      return
    }
    res.json({ success: true, path: folderPath, entries: result })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to browse NAS path ${folderPath}: ${error}`)
    // the NAS did not answer (not: it answered with an error): away for a while, as for the box's own listings - the
    // app shows "not reachable", the kids' screens use the copies on the SD card at once
    if (!(error instanceof NasApiError || error instanceof NasSessionExpiredError)) nasAccess.markAway()
    res.status(502).json({ success: false, error: 'nas_unreachable' })
  }
})

// `list` selects which selection is changed: "artist" (Show in MuPiBox, default),
// "hidden" (Hide in MuPiBox) or "download" (Download local). A folder is either shown or
// hidden, never both: setting one removes the other.
// Saves the whole selection of the admin page in ONE config write. The page used to send three /mark
// requests per folder shown in the tree (Show, Hide, Download), each rewriting the config file: with a few
// dozen folders in the tree that took a long time on a Pi, whatever was ticked.
//   shown: the folders that were on the page; show / hide / download: which of them are ticked.
// Folders that were not on the page keep their state. A folder is either shown or hidden (hidden wins).
app.post('/api/nas/selection', localOrElternSession, async (req, res) => {
  const list = (value: unknown): string[] | undefined =>
    Array.isArray(value) && value.every((entry) => typeof entry === 'string') ? (value as string[]) : undefined
  const shown = list(req.body?.shown)
  const show = list(req.body?.show)
  const hide = list(req.body?.hide)
  const download = list(req.body?.download)
  if (!shown || !show || !hide || !download) {
    res.status(400).json({ success: false, error: 'shown, show, hide and download must be lists of paths.' })
    return
  }
  // (optional: the category of the shown folders on the page - a folder not named here goes back to the NAS tab - and
  // which of them show their subfolders one by one)
  const categoriesBody = req.body?.categories as unknown
  const categories =
    categoriesBody && typeof categoriesBody === 'object' && !Array.isArray(categoriesBody)
      ? Object.fromEntries(Object.entries(categoriesBody as Record<string, unknown>).filter(([, c]) => isNasBoxCategory(c)))
      : undefined
  const split = list(req.body?.split)
  if (categoriesBody !== undefined && categories === undefined) {
    res.status(400).json({ success: false, error: 'categories must map paths to audiobook, music or other.' })
    return
  }

  try {
    const shownSet = new Set(shown)
    const hideSet = new Set(hide)
    // what was not on the page stays as it is; what was on the page becomes what is ticked
    const merge = (existing: string[] | undefined, ticked: string[]): string[] =>
      Array.from(new Set([...(existing ?? []).filter((p) => !shownSet.has(p)), ...ticked.filter((p) => shownSet.has(p))]))
    await updateNasConfig((settings) => {
      const artistFolders = merge(settings?.artistFolders, show.filter((p) => !hideSet.has(p)))
      // the page's folders get the categories sent (none: the NAS tab), the others keep theirs
      const withCategories = categories
        ? { ...Object.fromEntries(Object.entries(settings?.folderCategories ?? {}).filter(([p]) => !shownSet.has(p))), ...Object.fromEntries(Object.entries(categories).filter(([p]) => shownSet.has(p))) }
        : settings?.folderCategories
      const update: Record<string, unknown> = {
        artistFolders,
        hiddenFolders: merge(settings?.hiddenFolders, hide),
        downloadFolders: merge(settings?.downloadFolders, download),
        folderCategories: nasKeepCategories(withCategories, artistFolders),
        folderSplit: (split ? merge(settings?.folderSplit, split) : settings?.folderSplit ?? []).filter((p) => artistFolders.includes(p)),
      }
      // nothing changed: no config write (and no backup copy) for a "Save selection" without changes
      const same = (a: unknown, b: unknown) => JSON.stringify([...((a as string[]) ?? [])].sort()) === JSON.stringify([...((b as string[]) ?? [])].sort())
      const sameMap = (a: unknown, b: unknown) =>
        JSON.stringify(Object.entries((a as Record<string, string>) ?? {}).sort()) === JSON.stringify(Object.entries((b as Record<string, string>) ?? {}).sort())
      if (
        same(update.artistFolders, settings?.artistFolders) &&
        same(update.hiddenFolders, settings?.hiddenFolders) &&
        same(update.downloadFolders, settings?.downloadFolders) &&
        sameMap(update.folderCategories, settings?.folderCategories) &&
        same(update.folderSplit, settings?.folderSplit)
      ) {
        return undefined
      }
      return { ...update, ...nasTrackActiveProfile(settings, update) }
    })
    // (the box reads its lists and tabs again, see /api/data-version)
    localLibraryVersion = Date.now()
    res.json({ success: true })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to save NAS selection: ${error}`)
    res.status(500).json({ success: false })
  }
})

app.post('/api/nas/mark', localOrElternSession, async (req, res) => {
  const { path: folderPath, marked, list } = req.body ?? {}
  if (typeof folderPath !== 'string' || typeof marked !== 'boolean') {
    res.status(400).json({ success: false, error: 'path and marked are required.' })
    return
  }
  const key = list === 'download' ? 'downloadFolders' : list === 'hidden' ? 'hiddenFolders' : 'artistFolders'
  const opposite = key === 'artistFolders' ? 'hiddenFolders' : key === 'hiddenFolders' ? 'artistFolders' : undefined

  try {
    let next: string[] = []
    await updateNasConfig((settings) => {
      const existing = (settings?.[key] as string[] | undefined) ?? []
      next = marked ? Array.from(new Set([...existing, folderPath])) : existing.filter((p) => p !== folderPath)
      const update: Record<string, unknown> = { [key]: next }
      if (marked && opposite) {
        const other = (settings?.[opposite] as string[] | undefined) ?? []
        if (other.includes(folderPath)) {
          update[opposite] = other.filter((p) => p !== folderPath)
        }
      }
      const shownNow = (update.artistFolders as string[] | undefined) ?? settings?.artistFolders ?? []
      update.folderCategories = nasKeepCategories(settings?.folderCategories, shownNow)
      update.folderSplit = (settings?.folderSplit ?? []).filter((p) => shownNow.includes(p))
      return { ...update, ...nasTrackActiveProfile(settings, update) }
    })
    localLibraryVersion = Date.now()
    res.json({ success: true, [key]: next })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to save NAS selection: ${error}`)
    res.status(500).json({ success: false })
  }
})

// The subfolders of one NAS folder as ready-to-use Media entries (one level deeper), live from the NAS or from the
// local copy. asTiles: each subfolder a tile of its own (a collection shown one by one in a category of the box,
// see folderSplit) - its own name as the artist, not the folder above. offline: some failed because the NAS dropped
// out meanwhile (the list would miss albums without saying so).
async function nasFolderEntries(folderPath: string, asTiles = false): Promise<{ entries: Record<string, unknown>[]; offline: boolean }> {
  const files = await nasListFiles(folderPath)
  const hiddenFolders = nasSettings(await getMupiboxConfig())?.hiddenFolders ?? []
  const parentName = folderPath.split('/').filter(Boolean).pop() ?? folderPath
  const parentCoverPath = nasFindCoverImage(files)

  const subfolders = files.filter((f) => f.isdir && !nasIsHidden(f.path, hiddenFolders))
  const factsOf = new Map<string, NasFolderFacts>()
  const entries = await mapWithConcurrency(subfolders, 4, async (sub) => {
    try {
      // from the folder index when the subfolder is unchanged (its ETag/date in this listing)
      const facts = await nasFolderFacts(sub.path, sub.version)
      factsOf.set(sub.path, facts)
      // A folder with nothing to play (only pictures, an eBook, ...) is no tile.
      if (!facts.audio && !facts.container) {
        return null
      }
      // (a tile of its own: its own name and picture, not the collection's)
      return asTiles ? nasEntryFromFacts(sub.path, sub.name, sub.name, facts) : nasEntryFromFacts(sub.path, parentName, sub.name, facts, parentCoverPath)
    } catch (error) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Skipping unreadable NAS folder ${sub.path}: ${error}`)
      return undefined
    }
  })
  const offline = entries.some((entry) => entry === undefined) && nasAccess.isAway()
  // Audio files next to subfolders with albums: first comes an entry that plays them.
  if (nasHasAudio(files) && subfolders.some((sub) => factsOf.get(sub.path)?.audio || factsOf.get(sub.path)?.container)) {
    const own = pickCoverImage(files)
    const ownFacts: NasFolderFacts = {
      f: NAS_FACTS_FORMAT,
      audio: true,
      container: false,
      own: own?.path,
      ownV: own?.version,
      ...(own ? {} : coverTrackFacts(files)),
      at: Date.now(),
    }
    entries.unshift(nasEntryFromFacts(folderPath, parentName, parentName, ownFacts, undefined, true))
  }
  return { entries: entries.filter((entry): entry is Record<string, unknown> => !!entry), offline }
}

// The shown NAS folders as tiles of the box.
//   ?category=nas                       the NAS tab: folders without a category
//   ?category=audiobook|music|other     that category tab: its folders, a collection split into its subfolders
//   (none)                              all shown folders, one entry each (the app's library); ?expand=1 splits the
//                                       collections as in the tabs (the app's "Hören")
// Every entry says where it is shown: nasCategory ('nas' or the category); a collection shown one by one: nasSplit.
app.get('/api/nas/artists', async (req, res) => {
  try {
    const settings = nasSettings(await getMupiboxConfig())
    const wanted = typeof req.query.category === 'string' ? req.query.category : ''
    const shown = nasShownFolders(settings)
    const folders =
      wanted === 'nas'
        ? shown.filter((p) => !nasCategoryOf(settings, p))
        : isNasBoxCategory(wanted)
          ? shown.filter((p) => nasCategoryOf(settings, p) === wanted)
          : shown
    const expand = isNasBoxCategory(wanted) || req.query.expand === '1'
    const split = new Set(settings?.folderSplit ?? [])

    // One entry per shown folder (a split collection: its subfolders). Deeper levels are loaded on demand via
    // /api/nas/children as the user navigates, so this stays cheap.
    const lists = await mapWithConcurrency(folders, 4, async (folderPath) => {
      const category = nasCategoryOf(settings, folderPath)
      const where = { nasCategory: category ?? 'nas', ...(category && split.has(folderPath) ? { nasSplit: true } : {}) }
      try {
        if (expand && category && split.has(folderPath)) {
          const { entries } = await nasFolderEntries(folderPath, true)
          return entries.map((entry) => ({ ...entry, ...where }))
        }
        const name = folderPath.split('/').filter(Boolean).pop() ?? folderPath
        return [{ ...(await nasBuildMediaEntry(folderPath, name, name)), ...where }]
      } catch (error) {
        // Skip just this one folder (deleted on the NAS since it was marked, or
        // NAS offline and never downloaded) instead of failing the whole category.
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Skipping unavailable NAS folder ${folderPath}: ${error}`)
        return undefined
      }
    })
    const found = lists.filter((list) => list !== undefined).flat()
    // Folders are marked but none could be read: the NAS (or its login) is not reachable right now. Say so
    // instead of returning an empty list that looks like "nothing marked", so the UI can try again.
    if (folders.length > 0 && lists.every((list) => list === undefined)) {
      res.status(503).json([])
      return
    }
    res.json(found)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to list NAS artists: ${error}`)
    res.json([])
  }
})

// Lists the subfolders of one NAS folder as ready-to-use Media entries (one
// level deeper). Live from the NAS, or from the local copy when downloaded /
// when the NAS is not reachable. Used by the kids' UI to drill down.
app.get('/api/nas/children', nasPathWithinSelection, async (req, res) => {
  const folderPath = typeof req.query.path === 'string' ? req.query.path : ''
  if (!folderPath) {
    res.status(400).json([])
    return
  }
  try {
    const { entries, offline } = await nasFolderEntries(folderPath)
    // Folders that failed because the NAS dropped out meanwhile (not: a folder without permission): the list would
    // be missing albums without telling. 503 lets the box and the web app try again, as for /api/nas/artists.
    if (offline) {
      res.status(503).json([])
      return
    }
    res.json(entries)
  } catch (error) {
    // The folder itself could not be read (NAS not reachable): not an empty folder.
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to list NAS children of ${folderPath}: ${error}`)
    res.status(503).json([])
  }
})

// --- CUE sheets --------------------------------------------------------------------------------------
// A ripped album is often ONE audio file (e.g. "Album.flac", the whole CD) with a "Album.cue" next to it that
// lists the tracks by start time. Without reading the cue the folder has one "track" named like the file.

interface NasCueTrack {
  title: string
  startSeconds: number
}

// Cue files are UTF-8 (often with a BOM) or an old single-byte code page.
function nasDecodeText(buffer: Buffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer).replace(/^\uFEFF/, '')
  } catch {
    return new TextDecoder('windows-1252').decode(buffer)
  }
}

// Returns the tracks of a cue sheet that describes ONE audio file, or undefined (several FILE entries,
// fewer than two tracks, start times that do not increase: not a layout this can play by seeking).
function nasParseCue(text: string): NasCueTrack[] | undefined {
  const tracks: NasCueTrack[] = []
  let files = 0
  let current: NasCueTrack | undefined
  let hasIndex = false
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    const quoted = (): string => line.match(/"([^"]*)"/)?.[1] ?? line.replace(/^\S+\s+/, '').trim()
    if (/^FILE\s/i.test(line)) {
      files++
    } else if (/^TRACK\s+\d+\s+AUDIO/i.test(line)) {
      current = { title: '', startSeconds: 0 }
      hasIndex = false
      tracks.push(current)
    } else if (/^TITLE\s/i.test(line) && current) {
      current.title = quoted()
    } else if (/^INDEX\s+01\s/i.test(line) && current && !hasIndex) {
      const m = line.match(/(\d+):(\d+):(\d+)\s*$/)
      if (!m) {
        return undefined
      }
      current.startSeconds = Number(m[1]) * 60 + Number(m[2]) + Number(m[3]) / 75 // 75 frames per second
      hasIndex = true
    }
  }
  if (files !== 1 || tracks.length < 2) {
    return undefined
  }
  for (let i = 1; i < tracks.length; i++) {
    if (!(tracks[i].startSeconds > tracks[i - 1].startSeconds)) {
      return undefined
    }
  }
  return tracks
}

// The text of a NAS file: from the local copy if the folder was downloaded, otherwise live from the NAS.
// A cue sheet is a few KB: anything much bigger (a mis-named file) is not read into memory.
const NAS_TEXT_MAX_BYTES = 1024 * 1024

async function nasReadTextFile(nasPath: string): Promise<string | undefined> {
  const local = nasLocalPath(nasPath)
  const localSize = local ? await stat(local).then((s) => s.size, () => undefined) : undefined
  if (local && localSize !== undefined) {
    return localSize > NAS_TEXT_MAX_BYTES ? undefined : nasDecodeText(await readFile(local))
  }
  const buffer = await nasAccess.withSession(async (session) => {
    const response = await session.read(nasPath, { signal: AbortSignal.timeout(8000) })
    if (!response.ok) {
      throw new NasApiError(`NAS error ${response.status}`)
    }
    if (Number(response.headers.get('content-length') ?? 0) > NAS_TEXT_MAX_BYTES) {
      await response.body?.cancel().catch(() => {})
      return undefined
    }
    return Buffer.from(await response.arrayBuffer())
  })
  return buffer ? nasDecodeText(buffer) : undefined
}

// The audio files of a NAS folder in the order they are played (the track list, and the next track to load ahead).
function nasFolderTracks(files: NasFileEntry[]): NasFileEntry[] {
  return files
    .filter((f) => !f.isdir && nasAudioExtensions.some((ext) => f.name.toLowerCase().endsWith(ext)))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
}

app.get('/api/nas/tracklist', nasPathWithinSelection, async (req, res) => {
  const folderPath = typeof req.query.path === 'string' ? req.query.path : ''
  if (!folderPath) {
    res.status(400).json({ error: 'path is required' })
    return
  }

  try {
    const files = await nasListFiles(folderPath)
    const audio = nasFolderTracks(files)

    // One audio file plus a cue sheet: the tracks come from the cue (played by seeking in the file).
    const cues = files.filter((f) => !f.isdir && f.name.toLowerCase().endsWith('.cue'))
    if (audio.length === 1 && cues.length > 0) {
      const audioBase = audio[0].name.replace(/\.[^.]+$/, '').toLowerCase()
      const cue = cues.find((c) => c.name.replace(/\.[^.]+$/, '').toLowerCase() === audioBase) ?? cues[0]
      try {
        const text = await nasReadTextFile(cue.path)
        const cueTracks = text ? nasParseCue(text) : undefined
        if (cueTracks) {
          res.json(
            cueTracks.map((track, index) => ({
              position: index + 1,
              name: track.title || `Track ${index + 1}`,
              path: audio[0].path,
              startSeconds: track.startSeconds,
              cue: true,
            })),
          )
          return
        }
      } catch (error) {
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Could not read the cue sheet ${cue.path}: ${error}`)
      }
    }

    res.json(audio.map((f, index) => ({ position: index + 1, name: f.name, path: f.path })))
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to list NAS tracklist for ${folderPath}: ${error}`)
    res.status(502).json([])
  }
})

const nasContentTypes: Record<string, string> = {
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.wav': 'audio/wav',
  '.wma': 'audio/x-ms-wma',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.jfif': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
}

// The headers of an answer with HTTP Range support (seeking) for a file of this size: the bytes to send, or
// undefined when the range cannot be served (416 is sent then).
function nasAnswerRange(req: express.Request, res: express.Response, file: string, size: number): { start: number; end: number } | undefined {
  res.setHeader('Content-Type', nasContentTypes[path.extname(file).toLowerCase()] ?? 'application/octet-stream')
  res.setHeader('Accept-Ranges', 'bytes')

  let start = 0
  let end = size - 1
  const match = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '')
  if (match && (match[1] !== '' || match[2] !== '')) {
    if (match[1] === '') {
      start = Math.max(0, size - Number(match[2]))
    } else {
      start = Number(match[1])
      if (match[2] !== '') {
        end = Math.min(end, Number(match[2]))
      }
    }
    if (start > end) {
      res.status(416).setHeader('Content-Range', `bytes */${size}`)
      res.end()
      return undefined
    }
    res.status(206)
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
  }

  res.setHeader('Content-Length', String(end - start + 1))
  return { start, end }
}

// Serves a downloaded file from disk, including HTTP Range support (seeking).
function nasServeLocalFile(req: express.Request, res: express.Response, file: string, size: number): void {
  const range = nasAnswerRange(req, res, file, size)
  if (!range) return
  // pipeline: a read error (file deleted meanwhile, SD error) must not become an uncaught exception that ends the
  // backend, and the file is closed when the player drops the connection (every seek).
  pipeline(fs.createReadStream(file, range), res).catch(() => undefined)
}

// --- The next NAS track in memory ---------------------------------------
//
// Between two NAS tracks there was 1-3 s of silence: to open a track, mplayer asks for the file three times (start,
// end for the ID3 tag, start again), each one a round trip to the NAS, and then fills its buffer in small steps.
// While a track plays, the next one of its folder is therefore loaded into memory, and the player's requests for it
// are answered from there at once - as fast as a local file. Only the track playing and the next one are kept
// (nothing is written to the SD), a track bigger than NAS_PREFETCH_MAX_BYTES or one that would leave the box short
// of memory is streamed from the NAS as before.
const NAS_PREFETCH_MAX_BYTES = 100 * 1024 * 1024
const NAS_PREFETCH_KEEP_FREE_BYTES = 400 * 1024 * 1024
const NAS_PREFETCH_IDLE_MS = 30 * 60 * 1000

type NasPrefetch = { path: string; data?: Buffer; loading?: AbortController }
let nasPrefetched: NasPrefetch[] = []
let nasPrefetchIdle: NodeJS.Timeout | undefined

// Memory still available to programs (MemAvailable: free plus what the page cache would give back).
function availableMemoryBytes(): number {
  try {
    const kb = /^MemAvailable:\s+(\d+)\s+kB/m.exec(fs.readFileSync('/proc/meminfo', 'utf8'))?.[1]
    if (kb) return Number(kb) * 1024
  } catch {
    // not Linux
  }
  return os.freemem()
}

// Everything loaded is given back once no NAS track was asked for a while (playback stopped).
function nasPrefetchTouch(): void {
  clearTimeout(nasPrefetchIdle)
  nasPrefetchIdle = setTimeout(() => {
    for (const entry of nasPrefetched) entry.loading?.abort()
    nasPrefetched = []
  }, NAS_PREFETCH_IDLE_MS)
  nasPrefetchIdle.unref()
}

// The track from memory, when it is loaded completely.
function nasPrefetchedData(filePath: string): Buffer | undefined {
  const normalized = normalizeNasPath(filePath)
  return nasPrefetched.find((entry) => entry.path === normalized && entry.data)?.data
}

// The player asked for filePath: keep it (if it is in memory) and load the track after it.
async function nasPrefetchNext(filePath: string): Promise<void> {
  nasPrefetchTouch()
  const current = normalizeNasPath(filePath)
  const folder = current.split('/').slice(0, -1).join('/') || '/'
  let next: NasFileEntry | undefined
  try {
    const tracks = nasFolderTracks(await nasListFiles(folder))
    const index = tracks.findIndex((f) => normalizeNasPath(f.path) === current)
    next = index >= 0 ? tracks[index + 1] : undefined
  } catch {
    return
  }
  const nextPath = next ? normalizeNasPath(next.path) : undefined
  // only the track playing and the next one stay (a jump to another track or folder drops the rest)
  for (const entry of nasPrefetched) {
    if (entry.path !== current && entry.path !== nextPath) entry.loading?.abort()
  }
  nasPrefetched = nasPrefetched.filter((entry) => entry.path === current || entry.path === nextPath)
  // a downloaded copy is read from the SD anyway
  const nextLocal = nextPath ? nasLocalPath(nextPath) : undefined
  if (!nextPath || nasPrefetched.some((entry) => entry.path === nextPath) || (nextLocal && fs.existsSync(nextLocal))) return

  const session = (await nasAccess.active()) ?? nasAccess.last
  if (!session) return
  const entry: NasPrefetch = { path: nextPath, loading: new AbortController() }
  nasPrefetched.push(entry)
  const abort = entry.loading as AbortController
  let stall: NodeJS.Timeout | undefined
  const armStall = () => {
    clearTimeout(stall)
    stall = setTimeout(() => abort.abort(), NAS_STALL_MS)
  }
  try {
    armStall()
    const response = await session.read(nextPath, { signal: abort.signal })
    const size = Number(response.headers.get('content-length'))
    if (response.status !== 200 || !response.body || !Number.isFinite(size) || size <= 0 || size > NAS_PREFETCH_MAX_BYTES || availableMemoryBytes() - size < NAS_PREFETCH_KEEP_FREE_BYTES) {
      abort.abort()
      throw new Error(`not loaded ahead (answer ${response.status}, ${size} bytes)`)
    }
    const data = Buffer.allocUnsafe(size)
    let filled = 0
    for await (const chunk of Readable.fromWeb(response.body as import('node:stream/web').ReadableStream)) {
      armStall()
      const piece = chunk as Buffer
      if (filled + piece.length > size) throw new Error('longer than announced')
      piece.copy(data, filled)
      filled += piece.length
    }
    if (filled !== size) throw new Error(`only ${filled} of ${size} bytes`)
    entry.data = data
    entry.loading = undefined
  } catch (error) {
    nasPrefetched = nasPrefetched.filter((e) => e !== entry)
    if (!abort.signal.aborted) {
      console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Could not load the next NAS track ${nextPath} ahead: ${error}`)
    }
  } finally {
    clearTimeout(stall)
  }
}

// Streams a NAS file to the player and carries on where it left off when the connection to the NAS breaks.
//
// The player (mplayer) reads the file from this box over HTTP. Passed through 1:1, a NAS connection that
// dies (WiFi drop, NAS busy) ended the answer early, and mplayer took that for the end of the song and jumped
// to the next one. Here the connection to the NAS is taken up again with a Range request from the byte that
// was sent last; the player's own connection to this box never breaks, so it just waits (its buffer runs
// dry, it pauses) and plays on where it stopped.
//
// There is no total time limit for the transfer (a long song over a slow link would have been cut off), only
// a stall limit: no data for NAS_STALL_MS counts as a broken connection.
const NAS_STALL_MS = 15000
const NAS_OUTAGE_GIVE_UP_MS = 5 * 60 * 1000

async function nasStreamWithResume(req: express.Request, res: express.Response, firstSession: NasProvider, filePath: string): Promise<void> {
  let session = firstSession
  let clientGone = false
  let controller: AbortController | undefined
  res.once('close', () => {
    clientGone = true
    controller?.abort()
  })

  let started = false // headers sent
  let next = 0 // next byte to send
  let last: number | undefined // last byte of the wanted range (unknown for an answer without length)
  let range = typeof req.headers.range === 'string' ? req.headers.range : undefined
  let outageSince = 0
  let attempt = 0

  while (!clientGone) {
    controller = new AbortController()
    const abort = controller
    let stall: NodeJS.Timeout | undefined
    const armStall = () => {
      clearTimeout(stall)
      stall = setTimeout(() => abort.abort(), NAS_STALL_MS)
    }
    try {
      armStall()
      const upstream = await session.read(filePath, { range, signal: abort.signal })

      if (!started) {
        if (upstream.status === 404 || upstream.status === 401 || upstream.status === 403) {
          res.status(upstream.status === 404 ? 404 : 502).send('Failed to fetch file from NAS.')
          return
        }
        res.status(upstream.status)
        for (const header of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
          const value = upstream.headers.get(header)
          if (value) {
            res.setHeader(header, value)
          }
        }
        const contentRange = /^bytes (\d+)-(\d+)\//.exec(upstream.headers.get('content-range') ?? '')
        const contentLength = Number(upstream.headers.get('content-length'))
        if (upstream.status === 206 && contentRange) {
          next = Number(contentRange[1])
          last = Number(contentRange[2])
        } else if (upstream.status === 200 && Number.isFinite(contentLength) && contentLength > 0) {
          next = 0
          last = contentLength - 1
        }
        started = true
        res.flushHeaders()
      } else if (upstream.status !== 206) {
        // Anything but a partial answer would start the file from the beginning again: try once more.
        throw new Error(`NAS answered ${upstream.status} to the resume request`)
      }

      if (!upstream.body) {
        res.end()
        return
      }
      for await (const chunk of Readable.fromWeb(upstream.body as import('node:stream/web').ReadableStream)) {
        armStall()
        if (clientGone) {
          return
        }
        outageSince = 0
        attempt = 0
        next += (chunk as Buffer).length
        if (!res.write(chunk)) {
          // Waiting for the player (paused, full buffer) is no NAS stall: without this, every pause longer
          // than NAS_STALL_MS dropped the NAS connection and reconnected it again every 15 s.
          clearTimeout(stall)
          await new Promise<void>((resolve) => {
            const done = () => {
              res.off('drain', done)
              res.off('close', done)
              resolve()
            }
            res.on('drain', done)
            res.on('close', done)
          })
          // the next chunk comes from the NAS again: watch it
          armStall()
        }
      }
      clearTimeout(stall)
      if (last === undefined || next > last) {
        res.end() // complete
        return
      }
      throw new Error(`connection closed after ${next} of ${last + 1} bytes`)
    } catch (error) {
      clearTimeout(stall)
      if (clientGone) {
        return
      }
      if (!started) {
        // Nothing sent yet: a few tries to connect before the player is told it failed.
        attempt++
        if (attempt >= 3) {
          console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to stream NAS file ${filePath}: ${error}`)
          res.status(502).send('Failed to fetch file from NAS.')
          return
        }
        await new Promise((resolve) => setTimeout(resolve, 1500))
        session = (await nasAccess.active()) ?? session
        continue
      }
      if (last === undefined) {
        // An answer without a length cannot be taken up again.
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS stream of ${filePath} broke off and cannot be resumed: ${error}`)
        res.destroy()
        return
      }
      outageSince ||= Date.now()
      if (Date.now() - outageSince > NAS_OUTAGE_GIVE_UP_MS) {
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS unreachable for ${NAS_OUTAGE_GIVE_UP_MS / 1000} s, giving up on ${filePath} at byte ${next}`)
        res.destroy()
        return
      }
      attempt++
      if (attempt === 1) {
        console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Lost the NAS connection at byte ${next} of ${last + 1} (${filePath}): ${error}. Resuming ...`)
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(5000, 1000 * attempt)))
      session = (await nasAccess.active()) ?? session
      range = `bytes=${next}-${last}`
    }
  }
}

app.get('/api/nas/stream', nasPathWithinSelection, async (req, res) => {
  const filePath = typeof req.query.path === 'string' ? req.query.path : ''
  if (!filePath) {
    res.status(400).send('path is required')
    return
  }
  // This route needs no login (the box's own UI and the remote control use it): only what the box plays or shows -
  // audio, covers, cue sheets - not any other file (PDF, documents) lying in a selected folder.
  if (!nasDownloadExtensions.some((ext) => filePath.toLowerCase().endsWith(ext))) {
    res.status(403).send('not a media file')
    return
  }

  // A downloaded copy always wins: no network needed, and it works offline.
  const localFile = nasLocalPath(filePath)
  const thumbSize = parseThumbSize(req.query.w)
  if (localFile) {
    try {
      const info = await stat(localFile)
      if (info.isFile()) {
        if (thumbSize && isThumbnailable(localFile)) {
          const thumb = await getThumbnail(localFile, thumbSize, `lib|${localFile}|${info.mtimeMs}|${info.size}`)
          if (thumb) {
            await sendThumbnail(res, thumb)
            return
          }
        }
        nasServeLocalFile(req, res, localFile, info.size)
        return
      }
    } catch {
      // Not downloaded - fall through to the NAS.
    }
  }

  // A track the player plays: from memory when it was loaded ahead, and the one after it is loaded now.
  const isTrack = !thumbSize && nasAudioExtensions.some((ext) => filePath.toLowerCase().endsWith(ext))
  if (isTrack) {
    void nasPrefetchNext(filePath)
    const data = nasPrefetchedData(filePath)
    if (data) {
      const range = nasAnswerRange(req, res, filePath, data.length)
      if (range) res.end(data.subarray(range.start, range.end + 1))
      return
    }
  }

  // While the NAS is marked offline (after another request failed), a stream still tries with the last session
  // that worked: the album that is playing must not skip every track for 30 s.
  const session = (await nasAccess.active()) ?? nasAccess.last
  if (!session) {
    res.status(401).send('Not logged in to the NAS, or the NAS is not reachable.')
    return
  }

  try {
    if (thumbSize && isThumbnailable(filePath) && !req.headers.range) {
      const thumb = await nasCoverThumbnail(filePath, thumbSize, await nasPictureVersion(filePath), session)
      if (thumb) {
        await sendThumbnail(res, thumb)
        return
      }
    }

    await nasStreamWithResume(req, res, session, filePath)
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to stream NAS file ${filePath}: ${error}`)
    res.status(502).send('Failed to fetch file from NAS.')
  }
})

// The size the lists ask their covers in (nasStreamUrl: &w=400) - the library walk makes these in advance.
const NAS_COVER_THUMB_SIZE = 400

// A picture's ETag/date: from the folder index (its folder's own cover), else from the (cached) listing of its
// folder. The thumbnail is made again only when the picture changed (the day as key made every shown cover again each
// day, as a new file on the SD).
async function nasPictureVersion(filePath: string): Promise<string | undefined> {
  const normalized = normalizeNasPath(filePath)
  const folder = normalized.split('/').slice(0, -1).join('/') || '/'
  const facts = nasFolderIndex[folder]
  if (facts?.own === normalized && facts.ownV) return facts.ownV
  const files = await nasListFiles(folder).catch(() => [] as NasFileEntry[])
  return files.find((f) => f.path === normalized)?.version
}

// The thumbnail of a NAS picture (made once, kept on the SD, see getThumbnail).
async function nasCoverThumbnail(
  filePath: string,
  size: number,
  version: string | undefined,
  session?: NasProvider,
): Promise<string | undefined> {
  const seed = `nas|${filePath}|${version ?? Math.floor(Date.now() / 86400000)}`
  return await getThumbnail(`nas:${filePath}`, size, seed, async () => {
    const active = session ?? (await nasAccess.active()) ?? nasAccess.last
    if (!active) return undefined
    const full = await active.read(filePath, { signal: AbortSignal.timeout(20000) })
    if (!full.ok) {
      return undefined
    }
    const tmp = path.join('/tmp', `.nasthumb-${crypto.randomBytes(6).toString('hex')}${path.extname(filePath)}`)
    await writeFile(tmp, Buffer.from(await full.arrayBuffer()))
    return tmp
  })
}

// --- Download local ("Download selected") ---------------------------------

const nasDownloadExtensions = [...nasAudioExtensions, '.cue', '.jpg', '.jpeg', '.jfif', '.png', '.webp']

interface NasDownloadStatus {
  running: boolean
  message: string
  filesDone: number
  filesTotal: number
  // Data that still has to be copied (files already present in full are not counted) and what was copied so far.
  bytesDone: number
  bytesTotal: number
  cancelRequested: boolean
  cancelled: boolean
  // Set when the download was not started because the selection does not fit on this MuPiBox.
  spaceError?: { needed: number; free: number; reserve: number }
  error?: string
}

const nasDownloadStatus: NasDownloadStatus = {
  running: false,
  message: 'Idle',
  filesDone: 0,
  filesTotal: 0,
  bytesDone: 0,
  bytesTotal: 0,
  cancelRequested: false,
  cancelled: false,
}
let nasDownloadAbort: AbortController | undefined

// This much stays free for the system (logs, caches, updates): the download only starts if the
// selection fits in the free space minus this reserve.
const nasDownloadReserveBytes = 512 * 1024 * 1024

async function nasFreeBytes(): Promise<number> {
  const info = await statfs(nasLocalRoot)
  return Number(info.bavail) * Number(info.bsize)
}

// How much data would really be copied: files that already exist locally in full are skipped.
async function nasBytesNeeded(files: NasFileToDownload[]): Promise<number> {
  let needed = 0
  for (const file of files) {
    if (file.size < 0) {
      continue // size not known: can not be counted
    }
    const target = nasLocalPath(file.nasPath)
    try {
      if (target && (await stat(target)).size === file.size) {
        continue
      }
    } catch {
      // not downloaded yet
    }
    needed += file.size
  }
  return needed
}

function nasFormatBytes(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${value.toFixed(unit === 0 ? 0 : 1)} ${units[unit]}`
}

interface NasFileToDownload {
  nasPath: string
  size: number
}

// A subfolder that cannot be read is noted in `failed` (its folder then gets no marker and nothing is removed
// locally) instead of ending the whole download.
async function nasCollectFiles(
  session: NasProvider,
  folderPath: string,
  out: NasFileToDownload[],
  failed: string[],
): Promise<void> {
  const files = await session.list(folderPath)
  for (const file of files) {
    if (file.isdir) {
      try {
        await nasCollectFiles(session, file.path, out, failed)
      } catch (error) {
        if (error instanceof NasSessionExpiredError) throw error
        failed.push(file.path)
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS download: cannot read ${file.path}: ${error}`)
      }
    } else if (nasDownloadExtensions.some((ext) => file.name.toLowerCase().endsWith(ext))) {
      out.push({ nasPath: file.path, size: file.additional?.size ?? -1 })
    }
  }
}

// `signal` is for a download outside "Download selected" (e.g. "Reload covers"): it gets its own time limit and its
// bytes are not counted in the download progress.
async function nasDownloadFile(nasPath: string, size: number, force = false, signal?: AbortSignal): Promise<void> {
  const target = nasLocalPath(nasPath)
  if (!target) {
    return
  }
  if (!force) {
    try {
      const existing = await stat(target)
      if (size < 0 || existing.size === size) {
        return
      }
    } catch {
      // Not downloaded yet.
    }
  }
  await mkdir(path.dirname(target), { recursive: true })

  const done = await nasAccess.withSession(async (session) => {
    // No data for NAS_STALL_MS = a dead connection (WiFi gone without a reset): without this the download hung for
    // ever, "running" stayed set, and every later download was refused.
    const stall = new AbortController()
    let stallTimer: NodeJS.Timeout | undefined
    const armStall = () => {
      clearTimeout(stallTimer)
      stallTimer = setTimeout(() => stall.abort(new Error('NAS download stalled')), NAS_STALL_MS)
    }
    const outer = signal ?? nasDownloadAbort?.signal
    armStall()
    const response = await session.read(nasPath, { signal: outer ? AbortSignal.any([outer, stall.signal]) : stall.signal }).catch((error) => {
      clearTimeout(stallTimer)
      throw error
    })
    if (!response.ok || !response.body) {
      clearTimeout(stallTimer)
      throw new NasApiError(`NAS download error ${response.status}`)
    }
    // Write to a temp name first so a half-finished file is never mistaken for a
    // complete one (and never gets played).
    const partFile = `${target}.part`
    const counter = new Transform({
      transform(chunk, _encoding, callback) {
        armStall()
        if (!signal) nasDownloadStatus.bytesDone += chunk.length
        callback(null, chunk)
      },
    })
    try {
      await pipeline(
        Readable.fromWeb(response.body as import('node:stream/web').ReadableStream),
        counter,
        fs.createWriteStream(partFile),
      )
    } catch (error) {
      await rm(partFile, { force: true }) // cancelled or failed: no half file is left behind
      throw error
    } finally {
      clearTimeout(stallTimer)
    }
    await rename(partFile, target)
    return true
  })
  if (!done) {
    throw new Error('NAS not reachable')
  }
}

// Deletes everything under the local NAS folder that is not inside (or on the
// way to) one of the folders in `keep`. Never touches anything outside nasLocalRoot.
async function nasPruneExcept(nasDir: string, keep: string[]): Promise<void> {
  const dir = nasLocalPath(nasDir)
  if (!dir) {
    return
  }
  let entries: fs.Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  const base = nasDir === '/' ? '' : nasDir
  for (const entry of entries) {
    const child = `${base}/${entry.name}`
    if (keep.includes(child)) {
      continue
    }
    // Cover images of parent folders belong to the folders below them.
    if (!entry.isDirectory() && /\.(jpe?g|jfif|png|webp)$/i.test(entry.name)) {
      continue
    }
    if (entry.isDirectory() && keep.some((k) => k.startsWith(`${child}/`))) {
      await nasPruneExcept(child, keep)
      continue
    }
    await rm(path.join(dir, entry.name), { recursive: true, force: true })
  }
}

async function nasLocalHasImage(dir: string): Promise<boolean> {
  try {
    const entries = await readdir(dir, { withFileTypes: true })
    return entries.some((entry) => entry.isFile() && /\.(jpe?g|jfif|png|webp)$/i.test(entry.name))
  } catch {
    return false
  }
}

// A downloaded folder is often shown under an artist whose cover lives in a parent
// folder (e.g. /music/Artist/cover.jpg). Fetch those covers too, so the artist
// still has its picture when the NAS is not reachable.
async function nasDownloadParentCovers(folder: string, checked: Set<string>): Promise<void> {
  const parts = nasPathParts(folder) ?? []
  for (let length = 1; length < parts.length; length++) {
    const ancestor = `/${parts.slice(0, length).join('/')}`
    if (checked.has(ancestor)) {
      continue
    }
    checked.add(ancestor)

    const dir = nasLocalPath(ancestor)
    if (dir && (await nasLocalHasImage(dir))) {
      continue
    }
    const files = await nasAccess.withSession((session) => session.list(ancestor))
    const cover = files ? pickCoverImage(files) : undefined
    if (cover) {
      await nasDownloadFile(cover.path, cover.additional?.size ?? -1)
    }
  }
}

// Files in the local copy of a downloaded folder that are no longer on the NAS (deleted or renamed there) - only
// the kinds of files the download makes, only below this folder, and only called for a folder that was read
// completely.
async function nasRemoveDeletedFiles(folder: string, onNas: Set<string>): Promise<void> {
  const walk = async (nasDir: string): Promise<void> => {
    const dir = nasLocalPath(nasDir)
    if (!dir) return
    let entries: fs.Dirent[]
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const child = `${normalizeNasPath(nasDir)}/${entry.name}`.replace(/^\/\//, '/')
      if (entry.isDirectory()) {
        await walk(child)
      } else if (
        nasDownloadExtensions.some((ext) => entry.name.toLowerCase().endsWith(ext)) &&
        !onNas.has(normalizeNasPath(child))
      ) {
        await rm(path.join(dir, entry.name), { force: true })
        console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS download: removed ${child} (no longer on the NAS)`)
      }
    }
  }
  await walk(folder)
}

async function runNasSync(): Promise<void> {
  const status = nasDownloadStatus
  Object.assign(status, {
    running: true,
    message: 'Checking selection...',
    filesDone: 0,
    filesTotal: 0,
    bytesDone: 0,
    bytesTotal: 0,
    cancelRequested: false,
    cancelled: false,
    spaceError: undefined,
    error: undefined,
  })
  nasDownloadAbort = new AbortController()

  try {
    const config = await getMupiboxConfig()
    if (!config) {
      // Without the selection we cannot tell what to keep - never delete blindly.
      throw new Error('Could not read the MuPiBox configuration.')
    }
    const desired = Array.from(new Set((nasSettings(config)?.downloadFolders ?? []).map(normalizeNasPath))).filter(
      (folder) => folder !== '/',
    )
    await mkdir(nasLocalRoot, { recursive: true })

    status.message = 'Removing local copies that are no longer selected...'
    await nasPruneExcept('/', desired)

    // The (small) covers of the parent folders are fetched after the space check below, so a
    // download that does not fit really leaves nothing behind.
    const downloadParentCovers = async (): Promise<void> => {
      if (desired.length === 0 || !(await nasAccess.active())) {
        return
      }
      status.message = 'Downloading covers of parent folders...'
      const checkedParents = new Set<string>()
      for (const folder of desired) {
        try {
          await nasDownloadParentCovers(folder, checkedParents)
        } catch (error) {
          console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS parent cover download failed for ${folder}: ${error}`)
        }
      }
    }

    if (desired.length === 0) {
      status.message = 'Nothing is selected for download.'
      return
    }

    if (!(await nasAccess.active())) {
      throw new Error('The NAS is not reachable - nothing was downloaded.')
    }

    // Every selected folder is read again, the downloaded ones too: new episodes are fetched, changed files
    // replaced, and files deleted on the NAS removed here (files already there in full are skipped, see
    // nasDownloadFile). Before, a downloaded folder was never looked at again.
    status.message = 'Reading folders on the NAS...'
    const plan: { folder: string; files: NasFileToDownload[]; complete: boolean }[] = []
    for (const folder of desired) {
      if (status.cancelRequested) {
        break
      }
      const files: NasFileToDownload[] = []
      const failedFolders: string[] = []
      let collected: boolean | undefined
      try {
        collected = await nasAccess.withSession(async (session) => {
          files.length = 0
          failedFolders.length = 0
          await nasCollectFiles(session, folder, files, failedFolders)
          return true
        })
      } catch (error) {
        if (!(error instanceof NasApiError)) throw error
        // this folder is gone or not readable: the others go on
        console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS download: cannot read ${folder}: ${error}`)
        plan.push({ folder, files: [], complete: false })
        continue
      }
      if (!collected) {
        // The NAS dropped out while reading: an empty plan would mark the folder "done" with nothing in it.
        throw new Error('The NAS stopped answering while the folders were read - nothing was downloaded.')
      }
      plan.push({ folder, files, complete: failedFolders.length === 0 })
      status.filesTotal += files.length
    }

    if (status.cancelRequested) {
      status.cancelled = true
      status.message = 'Cancelled - nothing was downloaded.'
      return
    }

    // Does the selection fit? Nothing is downloaded if it does not.
    const needed = await nasBytesNeeded(plan.flatMap((entry) => entry.files))
    const free = await nasFreeBytes()
    status.bytesTotal = needed
    if (needed > free - nasDownloadReserveBytes) {
      status.spaceError = { needed, free, reserve: nasDownloadReserveBytes }
      status.message = `Not enough free space: the selection needs ${nasFormatBytes(needed)}, only ${nasFormatBytes(free)} are free (${nasFormatBytes(nasDownloadReserveBytes)} stay reserved for the system). Nothing was downloaded.`
      status.error = status.message
      return
    }

    await downloadParentCovers()

    let failed = plan.filter((entry) => !entry.complete).length
    for (const { folder, files, complete } of plan) {
      let folderFailed = 0
      for (const file of files) {
        if (status.cancelRequested) {
          break
        }
        status.message = `Downloading ${file.nasPath}`
        try {
          await nasDownloadFile(file.nasPath, file.size)
        } catch (error) {
          if (status.cancelRequested) {
            break
          }
          folderFailed++
          failed++
          console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS download failed for ${file.nasPath}: ${error}`)
        }
        status.filesDone++
      }
      if (status.cancelRequested) {
        break // this folder is incomplete: no marker
      }

      // The marker is only written once the whole folder is complete (every subfolder read, every file there):
      // a folder with the marker plays from here when the NAS is not reachable. Never for a folder without
      // files - its empty copy would stand for the folder.
      const localDir = nasLocalPath(folder)
      if (folderFailed === 0 && complete && files.length > 0 && localDir) {
        await mkdir(localDir, { recursive: true })
        await nasRemoveDeletedFiles(folder, new Set(files.map((file) => normalizeNasPath(file.nasPath))))
        await writeFile(
          path.join(localDir, nasDownloadMarker),
          JSON.stringify({ nasPath: folder, completedAt: new Date().toISOString() }),
        )
      }
    }

    if (status.cancelRequested) {
      status.cancelled = true
      status.message = `Cancelled - ${status.filesDone} of ${status.filesTotal} files were downloaded (${nasFormatBytes(status.bytesDone)}). Run "Download selected" again to continue.`
      return
    }
    status.message =
      failed === 0
        ? `Done - ${status.filesDone} files downloaded.`
        : `Finished with ${failed} failed files or folders - run "Download selected" again to retry.`
  } catch (error) {
    status.error = error instanceof Error ? error.message : String(error)
    status.message = `Failed: ${status.error}`
  } finally {
    status.running = false
    nasDownloadAbort = undefined
  }
}

app.post('/api/nas/download/cancel', localOrElternSession, (_req, res) => {
  if (!nasDownloadStatus.running) {
    res.json({ success: false, error: 'No download is running.' })
    return
  }
  nasDownloadStatus.cancelRequested = true
  nasDownloadStatus.message = 'Cancelling...'
  nasDownloadAbort?.abort()
  res.json({ success: true })
})

app.post('/api/nas/download/sync', localOrElternSession, (_req, res) => {
  // both write into the same .part files, so not at the same time as "Reload covers" either
  if (nasDownloadStatus.running || nasCoverRefreshRunning) {
    res.status(409).json({ success: false, error: 'A download or a cover reload is already running.' })
    return
  }
  runNasSync().catch((error) => {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] NAS sync crashed: ${error}`)
  })
  res.json({ success: true })
})

// "Reload covers": a cover that was swapped on the NAS under the same file name shows up again.
// 1. The thumbnails made from covers are dropped (they are made again the next time they are shown).
// 2. The cover pictures inside the downloaded NAS folders are fetched again (a folder that is downloaded
//    completely is not checked again by "Download selected", so a changed cover would stay old).
let nasCoverRefreshRunning = false

async function clearThumbnails(): Promise<number> {
  let removed = 0
  try {
    for (const name of await readdir(thumbDir)) {
      // a thumbnail being written right now: its rename would fail and switch thumbnails off for a while
      if (name.endsWith('.tmp')) continue
      await rm(path.join(thumbDir, name), { force: true })
      removed++
    }
  } catch {
    // No cache folder yet.
  }
  return removed
}

async function nasRefreshLocalCovers(): Promise<{ updated: number; reachable: boolean }> {
  if (!(await nasAccess.active())) {
    return { updated: 0, reachable: false }
  }
  let updated = 0
  const walk = async (nasDir: string, localDir: string, depth: number): Promise<void> => {
    let entries: fs.Dirent[]
    try {
      entries = await readdir(localDir, { withFileTypes: true })
    } catch {
      return
    }
    // Only folders that exist on the NAS and here; a listing that fails (folder gone) is skipped.
    const files = await nasAccess.withSession((session) => session.list(nasDir === '' ? '/' : nasDir)).catch(() => undefined)
    for (const file of files ?? []) {
      if (!file.isdir && /\.(jpe?g|jfif|png|webp)$/i.test(file.name)) {
        // only pictures that are here already: the walk also lists folders above downloaded ones (and the NAS root),
        // whose other pictures were never fetched
        const target = nasLocalPath(file.path)
        if (!target || !(await stat(target).then(() => true, () => false))) continue
        try {
          await nasDownloadFile(file.path, file.additional?.size ?? -1, true, AbortSignal.timeout(30_000))
          updated++
        } catch (error) {
          console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Cover reload failed for ${file.path}: ${error}`)
        }
      }
    }
    if (depth >= 12) {
      return
    }
    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith('.')) {
        await walk(`${nasDir}/${entry.name}`, path.join(localDir, entry.name), depth + 1)
      }
    }
  }
  await walk('', nasLocalRoot, 0)
  return { updated, reachable: true }
}

app.post('/api/nas/covers/refresh', localOrElternSession, async (_req, res) => {
  if (nasCoverRefreshRunning || nasDownloadStatus.running) {
    res.status(409).json({ success: false, error: 'A download or a cover reload is already running.' })
    return
  }
  nasCoverRefreshRunning = true
  try {
    nasCoverVersion = Date.now()
    nasListCacheClear()
    nasFolderIndexClear()
    const thumbnails = await clearThumbnails()
    const local = await nasRefreshLocalCovers()
    res.json({ success: true, thumbnails, covers: local.updated, nasReachable: local.reachable })
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Cover reload failed: ${error}`)
    res.status(500).json({ success: false, error: 'The covers could not be reloaded.' })
  } finally {
    nasCoverRefreshRunning = false
  }
})

app.get('/api/nas/download/status', localOrElternSession, (_req, res) => {
  res.json(nasDownloadStatus)
})

// --------------------------------------------
// Local library (~/MuPiBox/media/<category>/...)
// --------------------------------------------
// The local audiobook/music/other folders are read live from disk on every
// request, in any folder depth - the same idea as the NAS tab. Changes made in
// the file explorer (Samba share) therefore show up the next time a tab is
// opened, with no "reload media database" step. Spotify, podcast and radio
// entries are not touched here; they still come from data.json.

const libraryRoot = '/home/dietpi/MuPiBox/media'
const libraryCategories = ['audiobook', 'music', 'other']

// Normalizes a relative library path like "audiobook/Artist/Album"; undefined if
// it is not inside one of the library categories (also blocks "..").
function libraryRel(relPath: string): string | undefined {
  const parts = nasPathParts(relPath)
  if (!parts || parts.length === 0 || !libraryCategories.includes(parts[0])) {
    return undefined
  }
  return parts.join('/')
}

async function libraryListFiles(relPath: string): Promise<NasFileEntry[]> {
  const rel = libraryRel(relPath)
  if (!rel) {
    throw new Error(`Invalid library path: ${relPath}`)
  }
  const entries = await readdir(path.join(libraryRoot, rel), { withFileTypes: true })
  return entries
    .filter((entry) => !entry.name.startsWith('.'))
    .map((entry) => ({ name: entry.name, path: `${rel}/${entry.name}`, isdir: entry.isDirectory() }))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
}

// Same choice as on the NAS (pickCoverImage).
function libraryFindCover(files: NasFileEntry[]): string | undefined {
  return pickCoverImage(files)?.path
}

// An artist folder without a picture of its own gets the cover of the first album
// below it (as the old media database did) - looked up a couple of levels deep.
async function libraryFindCoverBelow(files: NasFileEntry[], depth: number): Promise<string | undefined> {
  if (depth <= 0) {
    return undefined
  }
  for (const sub of files.filter((f) => f.isdir).slice(0, 5)) {
    try {
      const subFiles = await libraryListFiles(sub.path)
      const cover = libraryFindCover(subFiles) ?? (await libraryFindCoverBelow(subFiles, depth - 1))
      if (cover) {
        return cover
      }
    } catch {
      // Unreadable folder - try the next one.
    }
  }
  return undefined
}

// --------------------------------------------
// Cover thumbnails
// --------------------------------------------
// Covers are often 1000-1400 px large, but the kiosk shows them at 300 px. Decoding and
// uploading that many big images makes a list with many albums load slowly on the Pi.
// Covers are therefore requested with a maximum size (&w=400) and served as small JPEGs
// that are made once with Python's PIL (package python3-pil) and kept in a cache folder.
// If PIL is missing or a picture cannot be converted, the original file is sent instead.

// (in cache/; in development below cwd, see paths.ts: /home/dietpi does not exist there, and the mkdir below failed
// every picture request of the display - radio logos showed the name card)
const thumbDir = path.join(CACHE_DIR, 'thumbs')
const thumbMaxParallel = 2
let thumbsUnavailableUntil = 0
let thumbRunning = 0
const thumbWaiting: (() => void)[] = []
const thumbJobs = new Map<string, Promise<string | undefined>>()

const thumbScript = `
import sys
from PIL import Image
src, dst, size = sys.argv[1], sys.argv[2], int(sys.argv[3])
im = Image.open(src)
try:
    im.draft('RGB', (size * 2, size * 2))
except Exception:
    pass
if im.mode in ('RGBA', 'LA', 'P'):
    im = im.convert('RGBA')
    background = Image.new('RGB', im.size, (255, 255, 255))
    background.paste(im, mask=im.split()[-1])
    im = background
else:
    im = im.convert('RGB')
im.thumbnail((size, size), Image.LANCZOS)
im.save(dst, 'JPEG', quality=82, optimize=True)
`

async function withThumbSlot<T>(work: () => Promise<T>): Promise<T> {
  if (thumbRunning >= thumbMaxParallel) {
    await new Promise<void>((resolve) => thumbWaiting.push(resolve))
  }
  thumbRunning++
  try {
    return await work()
  } finally {
    thumbRunning--
    thumbWaiting.shift()?.()
  }
}

// Returns the path of the thumbnail (created if needed), or undefined if none can be made.
// `seed` must change whenever the source picture changes.
function getThumbnail(
  src: string,
  size: number,
  seed: string,
  fetchSource?: () => Promise<string | undefined>,
): Promise<string | undefined> {
  if (Date.now() < thumbsUnavailableUntil) {
    return Promise.resolve(undefined)
  }
  const key = crypto.createHash('sha1').update(`${seed}|${size}`).digest('hex')
  const target = path.join(thumbDir, `${key}.jpg`)
  const running = thumbJobs.get(key)
  if (running) {
    return running
  }
  const job = (async () => {
    try {
      const info = await stat(target)
      // In use: moved up once a month (one small metadata write), so pruneThumbnails() keeps it.
      if (Date.now() - info.mtimeMs > 30 * 24 * 3600 * 1000) {
        const now = new Date()
        await fs.promises.utimes(target, now, now).catch(() => undefined)
      }
      return target
    } catch {
      // not made yet
    }
    await mkdir(thumbDir, { recursive: true })
    const temp = `${target}.${process.pid}.tmp`
    let source = src
    let fetched: string | undefined
    try {
      if (fetchSource) {
        fetched = await fetchSource()
        if (!fetched) {
          return undefined
        }
        source = fetched
      }
      await withThumbSlot(() =>
        execFileAsync('nice', ['-n', '10', 'python3', '-c', thumbScript, source, temp, String(size)], { timeout: 30000 }),
      )
      await rename(temp, target)
      return target
    } catch (error) {
      await rm(temp, { force: true })
      if (/No module named|ModuleNotFoundError|ENOENT/.test(String(error))) {
        // PIL (or python3) is not installed - do not try again for a while.
        thumbsUnavailableUntil = Date.now() + 10 * 60 * 1000
      }
      return undefined
    } finally {
      if (fetched) {
        await rm(fetched, { force: true })
      }
    }
  })().finally(() => thumbJobs.delete(key))
  thumbJobs.set(key, job)
  return job
}

// Thumbnails of covers that were changed or removed stay in the cache folder; drop the ones not used for two
// months (a used one is moved up monthly, see getThumbnail). At the start and then once a day - the backend runs
// for weeks.
async function pruneThumbnails(): Promise<void> {
  try {
    const limit = Date.now() - 60 * 24 * 3600 * 1000
    for (const name of await readdir(thumbDir)) {
      const file = path.join(thumbDir, name)
      if ((await stat(file)).mtimeMs < limit) {
        await rm(file, { force: true })
      }
    }
  } catch {
    // No cache folder yet.
  }
}
void pruneThumbnails()
setInterval(() => void pruneThumbnails(), 24 * 3600 * 1000).unref()

// Makes the thumbnails of all local covers in the background a while after start, so that
// the first look at a folder does not have to wait for them.
async function warmLibraryThumbnails(dir: string, depth: number): Promise<void> {
  let entries: fs.Dirent[]
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory() && depth < 6 && !entry.name.startsWith('.')) {
      await warmLibraryThumbnails(full, depth + 1)
    } else if (entry.isFile() && isThumbnailable(entry.name)) {
      try {
        const info = await stat(full)
        await getThumbnail(full, 400, `lib|${full}|${info.mtimeMs}|${info.size}`)
      } catch {
        // Skip unreadable files.
      }
    }
  }
}
setTimeout(() => void warmLibraryThumbnails(libraryRoot, 0), 90 * 1000).unref()

// (a display larger than 800 x 480 draws its page larger: the covers too, so they stay sharp - see ui-scale.ts)
function parseThumbSize(value: unknown): number | undefined {
  const size = Number(value) * uiScale(getMupiboxConfigSync())
  return Number.isFinite(size) && size > 0 ? Math.min(Math.max(Math.round(size), 64), 800) : undefined
}

function isThumbnailable(file: string): boolean {
  return /\.(jpe?g|jfif|png|webp)$/i.test(file)
}

// --- Track covers -------------------------------------------------------------------------------------------------
// The picture embedded in the audio file that plays (ID3 / FLAC, see embedded-cover.ts): like Spotify, a playlist of
// different stories shows each one's own cover. "file" is nas:<NAS path> or local:<library path> (the player sets it
// as trackFile). The picture is read once (only the head of the file) and kept as a thumbnail on the SD; files
// without one are remembered for a while.
const trackCoverMissing = new Map<string, number>()
const TRACK_COVER_MISSING_MS = 6 * 3600 * 1000

// seen.none: the file was read and holds no picture (not: it could not be read now - the NAS away, a timeout)
async function trackCover(file: string, seen?: { none?: boolean }): Promise<string | undefined> {
  const colon = file.indexOf(':')
  const type = file.slice(0, colon)
  const filePath = file.slice(colon + 1)
  if (!/\.(mp3|flac|opus|ogg)$/i.test(filePath)) return undefined // the formats embedded-cover.ts reads
  let seed: string
  let read: (start: number, end: number) => Promise<Buffer>
  if (type === 'nas') {
    if (!(await nasPathSelected(filePath))) return undefined
    const normalized = normalizeNasPath(filePath)
    const folder = normalized.split('/').slice(0, -1).join('/') || '/'
    const entry = (await nasListFiles(folder).catch(() => [] as NasFileEntry[])).find((f) => f.path === normalized)
    if (!entry) return undefined
    seed = `track|${normalized}|${entry.version ?? entry.additional?.size ?? ''}`
    const local = nasLocalPath(normalized)
    const localCopy = local && fs.existsSync(local) ? local : undefined
    read = async (start, end) => {
      if (localCopy) return await readFileRange(localCopy, start, end)
      const session = (await nasAccess.active()) ?? nasAccess.last
      if (!session) throw new Error('NAS not reachable')
      const response = await session.read(normalized, { range: `bytes=${start}-${end}`, signal: AbortSignal.timeout(15000) })
      if (response.status !== 206 && response.status !== 200) throw new Error(`HTTP ${response.status}`)
      const data = Buffer.from(await response.arrayBuffer())
      // a server that ignores the range sends the whole file from the start
      return response.status === 200 ? data.subarray(start, end + 1) : data
    }
  } else if (type === 'local') {
    const rel = libraryRel(filePath)
    if (!rel) return undefined
    const absolute = path.join(libraryRoot, rel)
    const info = await stat(absolute).catch(() => undefined)
    if (!info?.isFile()) return undefined
    seed = `track|local|${rel}|${info.mtimeMs}|${info.size}`
    read = (start, end) => readFileRange(absolute, start, end)
  } else {
    return undefined
  }
  const missingSince = trackCoverMissing.get(seed)
  if (missingSince && Date.now() - missingSince < TRACK_COVER_MISSING_MS) return undefined
  const thumb = await getThumbnail(`track:${file}`, NAS_COVER_THUMB_SIZE, seed, async () => {
    let failed = false
    const picture = await readEmbeddedPicture(read).catch(() => {
      failed = true
      return undefined
    })
    if (!picture) {
      if (!failed && seen) seen.none = true
      return undefined
    }
    const tmp = path.join('/tmp', `.trackcover-${crypto.randomBytes(6).toString('hex')}${picture.mime === 'image/png' ? '.png' : '.jpg'}`)
    await writeFile(tmp, picture.data)
    return tmp
  })
  if (!thumb) {
    if (trackCoverMissing.size > 5000) trackCoverMissing.clear()
    trackCoverMissing.set(seed, Date.now())
  }
  return thumb
}

// --- Album covers from the audio files ------------------------------------------------------------------------------
// An album folder without a picture of its own (no cover.jpg, none in a "Scans" folder below it) shows the picture embedded
// in its first MP3 / FLAC - many rippers put the cover only there. Whether that file has one is known per file and version
// (kept on the SD, so it is read once): looked at by the library walk, and in the background, one at a time, for an album
// a list shows before the walk got to it (the list shows the picture from its next opening on). Until then, and without
// one, the album's online cover as before.
const embeddedCoversFile = path.join(CACHE_DIR, 'embedded-covers.json')
let embeddedCovers: Record<string, 0 | 1> = (() => {
  try {
    const known = JSON.parse(fs.readFileSync(embeddedCoversFile, 'utf8'))
    return known && typeof known === 'object' && !Array.isArray(known) ? (known as Record<string, 0 | 1>) : {}
  } catch {
    return {}
  }
})()
let embeddedCoversTimer: NodeJS.Timeout | undefined
const embeddedCoverWaiting: { type: 'nas' | 'local'; track: string; version?: string }[] = []
const embeddedCoverQueued = new Set<string>()
let embeddedCoverRunning = false

// The first MP3 / FLAC of a folder (the order the player plays it in), for its picture: { track: null } when there is none.
function coverTrackFacts(files: NasFileEntry[]): { track: string | null; trackV?: string } {
  const first = files
    .filter((f) => !f.isdir && /\.(mp3|flac|opus|ogg)$/i.test(f.name))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))[0]
  if (!first) return { track: null }
  const version = first.version ?? (first.additional?.size !== undefined ? String(first.additional.size) : undefined)
  return { track: first.path, ...(version ? { trackV: version } : {}) }
}

// (a file of the SD card: its date and size)
async function localTrackVersion(track: string): Promise<string | undefined> {
  const rel = libraryRel(track)
  const info = rel ? await stat(path.join(libraryRoot, rel)).catch(() => undefined) : undefined
  return info ? `${info.mtimeMs}|${info.size}` : undefined
}

const embeddedCoverKey = (type: string, track: string, version?: string) => `${type}:${track}|${version ?? ''}`

function embeddedCoversSaveSoon(): void {
  if (embeddedCoversTimer) return
  embeddedCoversTimer = setTimeout(() => {
    embeddedCoversTimer = undefined
    void (async () => {
      try {
        await mkdir(path.dirname(embeddedCoversFile), { recursive: true })
        const tmp = `${embeddedCoversFile}.tmp`
        await writeFile(tmp, JSON.stringify(embeddedCovers))
        await rename(tmp, embeddedCoversFile)
      } catch (error) {
        console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] saving the embedded covers failed: ${error}`)
      }
    })()
  }, 60 * 1000)
}

// Does the file hold a picture? Read now when not known; true / false - false too when it could not be read now (then
// not noted: asked again later).
async function embeddedCoverCheck(type: 'nas' | 'local', track: string | null | undefined, version?: string): Promise<boolean> {
  if (!track) return false
  const key = embeddedCoverKey(type, track, version)
  const known = embeddedCovers[key]
  if (known !== undefined) return known === 1
  const seen: { none?: boolean } = {}
  const thumb = await trackCover(`${type}:${track}`, seen).catch(() => undefined)
  if (!thumb && !seen.none) return false
  // (a library that was renamed leaves its old names behind: started anew at some point)
  if (Object.keys(embeddedCovers).length >= 20000) embeddedCovers = {}
  embeddedCovers[key] = thumb ? 1 : 0
  embeddedCoversSaveSoon()
  return !!thumb
}

// The cover address of an album from its first audio file - when that is known to hold a picture. Not known yet: it is
// looked at in the background (one at a time) and the list goes on without it.
function embeddedAlbumCover(type: 'nas' | 'local', track: string | null | undefined, version?: string): string | undefined {
  if (!track) return undefined
  const key = embeddedCoverKey(type, track, version)
  const known = embeddedCovers[key]
  if (known === 1) return `/api/track-cover?file=${encodeURIComponent(`${type}:${track}`)}`
  if (known === undefined && !embeddedCoverQueued.has(key) && embeddedCoverQueued.size < 500) {
    embeddedCoverQueued.add(key)
    embeddedCoverWaiting.push({ type, track, version })
    if (!embeddedCoverRunning) {
      embeddedCoverRunning = true
      void (async () => {
        try {
          for (let next = embeddedCoverWaiting.shift(); next; next = embeddedCoverWaiting.shift()) {
            await embeddedCoverCheck(next.type, next.track, next.version).catch(() => false)
            embeddedCoverQueued.delete(embeddedCoverKey(next.type, next.track, next.version))
          }
        } finally {
          embeddedCoverRunning = false
        }
      })()
    }
  }
  return undefined
}

async function readFileRange(file: string, start: number, end: number): Promise<Buffer> {
  const handle = await fs.promises.open(file, 'r')
  try {
    const buffer = Buffer.alloc(Math.max(0, end - start + 1))
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, start)
    return buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
}

app.get('/api/track-cover', async (req, res) => {
  const file = typeof req.query.file === 'string' ? req.query.file : ''
  const thumb = file ? await trackCover(file).catch(() => undefined) : undefined
  if (!thumb) {
    res.status(404).set('Cache-Control', 'no-store').send('no track cover')
    return
  }
  await sendThumbnail(res, thumb)
})


function sendThumbnail(res: express.Response, thumb: string): Promise<void> {
  return stat(thumb).then((info) => {
    // Revalidated on every use (a cheap 304 on the box itself) instead of cached blindly for a day, so a
    // reloaded cover (thumbnail made again, newer time) is shown at once.
    res.setHeader('Content-Type', 'image/jpeg')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Last-Modified', info.mtime.toUTCString())
    const since = Date.parse(String(res.req?.headers?.['if-modified-since'] ?? ''))
    if (Number.isFinite(since) && Math.floor(info.mtimeMs / 1000) * 1000 <= since) {
      res.status(304).end()
      return
    }
    res.setHeader('Content-Length', String(info.size))
    pipeline(fs.createReadStream(thumb), res).catch(() => undefined)
  })
}

// Covers are asked for as small thumbnails (see above).
// Cover of the NAS or local album mplayer plays (the parents' web app shows it in "now playing"): the album
// folder's picture, else its online cover, else its parent's picture - as the NAS tab and the library show them.
// The folder pictures are kept 10 minutes per folder, as the web app asks every few seconds and a NAS listing is a
// network round trip.
const playingCoverCache = new Map<
  string,
  {
    album?: { type: 'nas' | 'local'; path: string }
    own: string | null
    ownPicture?: string
    parent: string | null
    at: number
  }
>()
async function playingAlbumCover(type: string, folder: string): Promise<string | null> {
  const key = `${type}|${folder}`
  let cached = playingCoverCache.get(key)
  if (!cached || Date.now() - cached.at >= 10 * 60 * 1000) {
    let album: { type: 'nas' | 'local'; path: string } | undefined
    let own: string | null = null
    let ownPicture: string | undefined
    let parentCover: string | null = null
    try {
      const parent = folder.split('/').slice(0, -1).join('/')
      if (type === 'nas' && (await nasPathSelected(folder))) {
        album = { type: 'nas', path: folder }
        const image = nasFindCoverImage(await nasListFiles(folder))
        const parentImage =
          !image && (await nasPathSelected(parent)) ? nasFindCoverImage(await nasListFiles(parent)) : undefined
        own = image ? nasStreamUrl(image) : null
        ownPicture = image
        parentCover = parentImage ? nasStreamUrl(parentImage) : null
      } else if (type === 'local' && libraryRel(folder)) {
        album = { type: 'local', path: libraryRel(folder) ?? folder }
        const image = libraryFindCover(await libraryListFiles(folder))
        const parentImage = !image && libraryRel(parent) ? libraryFindCover(await libraryListFiles(parent)) : undefined
        own = image ? libraryFileUrl(image) : null
        ownPicture = image
        parentCover = parentImage ? libraryFileUrl(parentImage) : null
      }
    } catch {
      own = null
      parentCover = null
    }
    if (playingCoverCache.size > 50) playingCoverCache.clear()
    cached = { album, own, ownPicture, parent: parentCover, at: Date.now() }
    playingCoverCache.set(key, cached)
  }
  // (an album the parents want without a cover, see hidden-covers.ts)
  if (cached.album && coverHidden(cached.album.type, cached.album.path)) return null
  if (cached.own) {
    // a picture far from square: the album's online cover, as in the lists
    const replaced =
      cached.album && cached.ownPicture
        ? onlineInsteadOfOwn(cached.album.type, cached.album.path, cached.ownPicture)
        : undefined
    return replaced ?? cached.own
  }
  const online = cached.album ? onlineAlbumCover(cached.album.type, cached.album.path) : undefined
  return online ?? cached.parent
}

function libraryFileUrl(relPath: string): string {
  return `/api/library/file?path=${encodeURIComponent(relPath)}&w=400`
}

async function libraryBuildEntry(
  relPath: string,
  artistName: string,
  title: string,
  fallbackCoverPath?: string,
  ownFilesOnly = false, // as in nasBuildMediaEntry
): Promise<Record<string, unknown>> {
  const files = await libraryListFiles(relPath)
  const isContainer = !ownFilesOnly && (await folderIsContainer(files, libraryListFiles))
  // (the parents chose "no cover" for this folder in the app, see hidden-covers.ts)
  const hidden = coverHidden('local', relPath)
  const ownPicture = hidden ? undefined : libraryFindCover(files)
  const ownCoverPath = hidden ? undefined : (ownPicture ?? (isContainer ? await libraryFindCoverBelow(files, 2) : undefined))
  // (an album without a picture: the one embedded in its first audio file, as on the NAS)
  const track = hidden || ownCoverPath || isContainer ? undefined : coverTrackFacts(files).track
  const cover = hidden
    ? undefined
    : ((ownPicture && !isContainer ? onlineInsteadOfOwn('local', relPath, ownPicture) : undefined) ??
      (ownCoverPath ? libraryFileUrl(ownCoverPath) : undefined) ??
      (track ? embeddedAlbumCover('local', track, await localTrackVersion(track)) : undefined) ??
      (isContainer ? undefined : onlineAlbumCover('local', relPath)) ??
      (fallbackCoverPath ? libraryFileUrl(fallbackCoverPath) : undefined))
  return {
    type: 'library',
    category: relPath.split('/')[0],
    artist: artistName,
    title,
    libraryPath: relPath,
    // A folder with only subfolders (no audio files) opens the next level instead of playing.
    libraryIsContainer: isContainer,
    ...(ownFilesOnly ? { ownFiles: true } : {}),
    ...(hidden ? { coverHidden: true } : {}),
    cover,
    artistcover: cover,
  }
}

// Top-level folders of one category = the "artists" shown in that tab.
app.get('/api/library/artists', async (req, res) => {
  const category = typeof req.query.category === 'string' ? req.query.category : ''
  if (!libraryCategories.includes(category)) {
    res.json([])
    return
  }

  try {
    const top = await libraryListFiles(category)
    const entries = await Promise.all(
      top
        .filter((f) => f.isdir)
        .map(async (folder) => {
          try {
            return await libraryBuildEntry(folder.path, folder.name, folder.name)
          } catch (error) {
            console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Skipping unreadable folder ${folder.path}: ${error}`)
            return undefined
          }
        }),
    )
    res.json(entries.filter((entry) => entry !== undefined))
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to list library category ${category}: ${error}`)
    res.json([])
  }
})

// Subfolders of one library folder, one level deeper.
app.get('/api/library/children', async (req, res) => {
  const folderPath = typeof req.query.path === 'string' ? req.query.path : ''
  if (!libraryRel(folderPath)) {
    res.status(400).json([])
    return
  }

  try {
    const files = await libraryListFiles(folderPath)
    const parentName = folderPath.split('/').filter(Boolean).pop() ?? folderPath
    const parentCoverPath = libraryFindCover(files)

    const entries = await Promise.all(
      files
        .filter((f) => f.isdir)
        .map(async (sub) => {
          try {
            // a folder with nothing to play is no tile (as on the NAS)
            const subFiles = await libraryListFiles(sub.path)
            if (!nasHasAudio(subFiles) && !(await folderIsContainer(subFiles, libraryListFiles))) {
              return null
            }
            return await libraryBuildEntry(sub.path, parentName, sub.name, parentCoverPath)
          } catch (error) {
            console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Skipping unreadable folder ${sub.path}: ${error}`)
            return undefined
          }
        }),
    )
    // Audio files next to the subfolders: first comes an entry that plays them.
    if (nasHasAudio(files) && (await folderIsContainer(files, libraryListFiles))) {
      entries.unshift(await libraryBuildEntry(libraryRel(folderPath) ?? folderPath, parentName, parentName, undefined, true))
    }
    res.json(entries.filter((entry) => entry))
  } catch (error) {
    console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to list library folder ${folderPath}: ${error}`)
    res.json([])
  }
})

// Cover images (and audio) of library folders, with Range support.
// The photo display's albums for the box's display (only with the display switched on - app-api/photos/albums.ts)
registerPhotoDisplayRoutes(app, { getMupiboxConfig: () => getMupiboxConfigSync(), usersOn: usersShownApart })

app.get('/api/library/file', async (req, res) => {
  const rel = libraryRel(typeof req.query.path === 'string' ? req.query.path : '')
  const contentType = rel ? nasContentTypes[path.extname(rel).toLowerCase()] : undefined
  if (!rel || !contentType) {
    res.status(400).send('Invalid path')
    return
  }

  const file = path.join(libraryRoot, rel)
  try {
    const info = await stat(file)
    if (!info.isFile()) {
      res.status(404).send('Not found')
      return
    }
    const thumbSize = parseThumbSize(req.query.w)
    if (thumbSize && isThumbnailable(file)) {
      const thumb = await getThumbnail(file, thumbSize, `lib|${file}|${info.mtimeMs}|${info.size}`)
      if (thumb) {
        await sendThumbnail(res, thumb)
        return
      }
    }
    nasServeLocalFile(req, res, file, info.size)
  } catch {
    res.status(404).send('Not found')
  }
})

app.post('/api/telegram/screen', (req, res) => {
  fs.readFile(mupiboxConfigPath, 'utf8', (err, data) => {
    if (err) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error reading config: ${err.message}`)
      res.status(500).send('error')
      return
    }

    try {
      const mupiboxConfig = JSON.parse(data)
      if (
        !mupiboxConfig.telegram?.active ||
        !mupiboxConfig.telegram?.token?.length ||
        !mupiboxConfig.telegram?.chatId?.length
      ) {
        console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Telegram notification disabled.`)
        res.status(400).send('telegram_not_configured')
        return
      }
      // every track with a screenshot only when the parents asked for playback messages (see the player's
      // telegramPlaybackNotices)
      if (mupiboxConfig.telegram.notifyPlayback !== true) {
        res.status(204).end()
        return
      }

      // One argument per line, passed without a shell: the old code wrapped each line in "..." and
      // ran it through exec(), where $(...) and backticks inside double quotes are still executed.
      const message = typeof req.body?.message === 'string' ? req.body.message : ''
      const args = message ? message.split('\n') : []

      // pm2 starts this process without TERM: a tool below the script then printed "'unknown': unknown terminal
      // type" to stderr on every call, which counted as a failure although the message had been sent.
      const childEnv = { ...process.env, TERM: process.env.TERM || 'dumb' }
      execFile('/usr/bin/python3', ['/usr/local/bin/mupibox/telegram_notify_screen.py', ...args], { env: childEnv }, (error, _stdout, stderr) => {
        if (error) {
          console.error(
            `${new Date().toLocaleString()}: [MuPiBox-Server] Error sending telegram notification: ${error.message}`,
          )
          res.status(500).send('error')
          return
        }
        if (stderr) {
          // exit code 0: sent. Whatever came on stderr is a warning, not a failure.
          console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] Telegram notification warning: ${stderr.trim()}`)
        }
        res.status(200).send('ok')
      })
    } catch (parseError) {
      console.error(`${new Date().toLocaleString()}: [MuPiBox-Server] Error parsing config: ${parseError}`)
      res.status(500).send('error')
    }
  })
})

const tryReadFile = (filePath: string, retries = 3, delayMs = 1000) => {
  return new Promise((resolve, reject) => {
    const attempt = (remainingRetries: number) => {
      jsonfile.readFile(filePath, (error, data) => {
        if (error) {
          if (remainingRetries > 0) {
            console.log(`${new Date().toLocaleString()}: [MuPiBox-Server] Error reading ${filePath}, retrying...`)
            setTimeout(() => attempt(remainingRetries - 1), delayMs)
          } else {
            reject(error)
          }
        } else {
          resolve(data)
        }
      })
    }
    attempt(retries)
  })
}

const getMupiboxConfig = async (): Promise<MupiboxConfig | undefined> => {
  if (mupiboxConfigCache !== undefined) {
    return mupiboxConfigCache
  }

  if (mupiboxConfigLoadPromise) {
    return await mupiboxConfigLoadPromise
  }

  mupiboxConfigLoadPromise = (async () => {
    try {
      const configData = (await readJsonFile(mupiboxConfigPath)) as MupiboxConfig
      mupiboxConfigCache = configData
      return configData
    } catch (error) {
      console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] Failed to read mupibox config:`, error)
      return undefined
    } finally {
      mupiboxConfigLoadPromise = null
    }
  })()

  return await mupiboxConfigLoadPromise
}

// Synchronous config accessor for the Smart-Sync + Eltern deps, which read
// config from synchronous code paths. Reading the raw mupiboxConfigCache
// variable directly was a bug: it is undefined on a cold boot (nothing awaits
// the async getMupiboxConfig() at startup) AND right after every
// updateMupiboxConfig() call (which invalidates the cache, see ~line 423).
// In both windows Smart-Sync/Eltern saw `undefined` and fell back to
// DEFAULT_SPOTIFY_SYNC_CONFIG (prefix "MuPiBox", token "not configured") even
// though /etc/mupibox/mupiboxconfig.json was fully set up. Lazily (re)warm the
// cache with a synchronous read — the config is small and changes rarely.
const getMupiboxConfigSync = (): MupiboxConfig | undefined => {
  if (mupiboxConfigCache !== undefined) return mupiboxConfigCache
  try {
    mupiboxConfigCache = JSON.parse(fs.readFileSync(mupiboxConfigPath, 'utf8')) as MupiboxConfig
    return mupiboxConfigCache
  } catch (error) {
    console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] getMupiboxConfigSync read failed:`, error)
    return undefined
  }
}

// Phase 14b — Spotify Smart-Sync wiring.
// Dependency-bundle gives the sync module access to box-level helpers
// (data-lock, config update, config getter) without making it import
// server.ts internals directly.
const spotifySyncDeps: RunSyncDeps = {
  dataFile,
  getMupiboxConfig: getMupiboxConfigSync,
  updateMupiboxConfig,
  // (a switch of the user not finished - its end failed twice: the library in place is the coming user's, the config
  // still the going one's; his subscriptions put into the other's library otherwise. Again at the next run.)
  acquireDataLock: () => (userFiles.read().switching ? 'locked' : acquireLock(dataLock, '/api/spotify-sync')),
  releaseDataLock: () => releaseLock(dataLock, '/api/spotify-sync'),
}
app.use('/api/spotify-sync', createSpotifySyncRouter(spotifySyncDeps))

// The sync for a user who is not in place: his library under his own lock (a switch takes it too), the box's config with
// his subscriptions in it (read anew at every look), the box's sign-in at Spotify (a new token is the box's: written
// in place), and a state of his own (what the app and /syncstatus show stays that of the one in place)
function spotifySyncDepsOf(id: string): RunSyncDeps {
  const lock = userLibraryLock(id)
  return {
    dataFile: path.join(userFiles.userDir(id), 'library', 'data.json'),
    getMupiboxConfig: () => {
      const cfg = getMupiboxConfigSync()
      if (!cfg) return cfg
      const mine = userFiles.readConfigPart(id)?.sections.spotify_sync
      const out = { ...cfg } as Record<string, unknown>
      if (mine === undefined) delete out.spotify_sync
      else out.spotify_sync = mine
      return out as MupiboxConfig
    },
    updateMupiboxConfig,
    acquireDataLock: () => acquireLock(lock, '/api/spotify-sync user'),
    releaseDataLock: () => releaseLock(lock, '/api/spotify-sync user'),
    stateFilePath: `/tmp/.spotify_sync_state.${id}.json`,
  }
}

// Phase 14c — the routes of the app (JSON API under /api/app/*; /api/eltern/* the address of before, for links and
// scripts still using it). The magic-link landing handler at /app redeems
// ?token=... into a session cookie and redirects to /app (without the query) so the app loads cleanly.
app.use(
  ['/api/app', '/api/eltern'],
  createElternApiRouter({
    getMupiboxConfig: getMupiboxConfigSync,
    updateMupiboxConfig,
    activeDataPath: activedataFile,
    currentPlayLogStart,
    nasPathSelected,
    playingAlbumCover,
    playingTrackCover: async (file: string) =>
      (await trackCover(file).catch(() => undefined)) ? `/api/track-cover?file=${encodeURIComponent(file)}` : null,
    nasCover: writeNasCover,
    nasSelected: nasPathSelected,
    podcastOffline,
    photoNas,
    // (the Immich key kept as the NAS password: encrypted with this box's own key)
    photoSecret: { encrypt: nasEncrypt, decrypt: nasDecrypt },
    heard: heardStore,
    // (several users: the app's library of another user than the one in place - users.ts)
    otherUser: (req) => {
      const lib = libraryOf(req)
      if (!lib) return undefined
      return lib.current ? null : String(req.query.user)
    },
    userConfig: (id) => users.userConfig(id),
    updateUserConfig: (id, mutate) => users.updateUserConfig(id, mutate),
    userPlayLog: (id) => path.join(userFiles.userDir(id), 'logs', 'play_log.jsonl'),
    usersOn: usersShownApart,
    userIds: () => userFiles.read().users.map((u) => u.id),
    requestedUser: (req) => {
      if (req.query?.user === undefined) return null
      const lib = libraryOf(req)
      if (!lib) return undefined
      return { id: String(req.query.user), current: lib.current }
    },
    userLibraryDir: (id) => path.join(userFiles.userDir(id), 'library'),
    heardOf: (id) => new HeardStore(path.join(userFiles.userDir(id), 'library')),
    backupUsers: {
      hold: (work) => users.hold(work),
      read: () => userFiles.read(),
      prepareRestore: () => userFiles.prepareRestore(getMupiboxConfigSync() as Record<string, unknown> | undefined),
      finishRestore: (held, before) => userFiles.finishRestore(held, before),
      undoRestore: (held, before) => {
        userFiles.undoRestore(held, before)
        void users.reapplyKept().catch((err) => console.error(`${new Date().toLocaleString()}: [users] settings after a failed restore: ${(err as Error).message}`))
      },
    },
    withUserLock: (id, work) => {
      const lock = userLibraryLock(id)
      if (acquireLock(lock, 'user library') !== 'acquired') return 'locked'
      try {
        fs.mkdirSync(path.join(userFiles.userDir(id), 'library'), { recursive: true })
        return work()
      } finally {
        releaseLock(lock, 'user library')
      }
    },
    localLibrary: {
      root: libraryRoot,
      categories: libraryCategories,
      changed: () => {
        localLibraryVersion = Date.now()
      },
    },
  }),
)
// Jellyfin (docs/jellyfin-5.1.md): its pictures, its tracks and their audio for the display, the app and the player - with
// the box's token, which never leaves the box. Switched off in the app: nothing of Jellyfin is served.
const jellyfinNow = () => {
  const cfg = getMupiboxConfigSync()
  return jellyfinSettings(cfg as Record<string, unknown> | undefined).enabled ? jellyfinSession(cfg, nasDecrypt) : null
}
const jellyfinMedia = registerJellyfinMedia(app, {
  session: jellyfinNow,
  transcode: () => jellyfinSettings(getMupiboxConfigSync() as Record<string, unknown> | undefined).transcode,
  shareProgress: () => jellyfinSettings(getMupiboxConfigSync() as Record<string, unknown> | undefined).shareProgress,
  // (only with the ticks switched on, as the player's own notes - and never back from finished)
  heardFinished: (key) => {
    if (heardSettings(getMupiboxConfigSync()?.mupibox as Record<string, unknown> | undefined).enabled && heardStore.stateOf(key) !== 'finished') heardStore.note(key, 'finished')
  },
  cacheDir: CACHE_DIR,
})
// Audible (docs/audible-5.1.md): its covers for the display and the app - switched off or signed out: nothing of Audible
const audibleNow = () => {
  const cfg = getMupiboxConfigSync() as Record<string, unknown> | undefined
  return audibleSettings(cfg).enabled ? audibleSession(cfg, nasDecrypt) : null
}
const audibleMedia = registerAudibleMedia(app, {
  session: audibleNow,
  deviceKey: () => audibleSettings(getMupiboxConfigSync() as Record<string, unknown> | undefined).serial,
  shareProgress: () => audibleSettings(getMupiboxConfigSync() as Record<string, unknown> | undefined).shareProgress,
  // (only with the ticks switched on, as the player's own notes - and never back from finished)
  heardFinished: (key) => {
    if (heardSettings(getMupiboxConfigSync()?.mupibox as Record<string, unknown> | undefined).enabled && heardStore.stateOf(key) !== 'finished') heardStore.note(key, 'finished')
  },
  cacheDir: CACHE_DIR,
})
// Extensions (docs/extensions.md): their files for the display and the app (/ext/<id>/...), the list of the ones that are on
// (/api/ext/active) and the API parts they bring along (/api/ext/<id>/...). Installing and removing is in the app's routes.
mountExtensions(app, {
  getMupiboxConfig: getMupiboxConfigSync,
  updateMupiboxConfig,
  libraryChanged: () => {
    localLibraryVersion = Date.now()
  },
})
// The parents' web app (/parents, first /eltern) is replaced by the app: its addresses lead there, with a login link's
// token (bookmarks, home-screen icons, Telegram messages sent before)
app.use(['/parents', '/eltern'], (req, res) => {
  const query = req.originalUrl.indexOf('?')
  res.redirect(302, `/app${query >= 0 ? req.originalUrl.slice(query) : ''}`)
})

// The MuPiBox app (one app for everything, see docs/eine-app/). Login: session cookie, password, or a magic link from
// the QR code on the display or Telegram (redeemed by the landing handler).
app.get('/app', buildElternLandingHandler())
// The app on a phone's home screen: its name is the box's (as on the display), its addresses stay under /app on
// whichever port it was added from (relative to this file)
app.get('/app/manifest.webmanifest', (_req, res) => {
  const mb = getMupiboxConfigSync()?.mupibox as { boxName?: unknown } | undefined
  const name = typeof mb?.boxName === 'string' && mb.boxName.trim() ? mb.boxName.trim() : 'MuPiBox'
  res.setHeader('Cache-Control', 'no-cache')
  res.type('application/manifest+json').send(
    JSON.stringify({
      id: '/app/',
      name,
      short_name: name,
      description: 'MuPiBox',
      start_url: './',
      scope: './',
      display: 'standalone',
      orientation: 'any',
      background_color: '#0F1522',
      theme_color: '#0F1522',
      icons: [
        { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
        { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
        { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    }),
  )
})
// The remote control of the display (VNC): noVNC's page comes from here, its connection goes through the app (see
// proxyVncUpgrade) - x11vnc and websockify listen on the box itself only, no longer in the whole Wi-Fi without a password
const noVncDir = '/usr/share/novnc'
app.use('/app/vnc', express.static(noVncDir, { index: false, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }))

// The websocket of noVNC (/app/vnc/websockify): for a parent signed in to the app (its session cookie - no second
// password), from a page of the box itself (a foreign page's websocket carries its own Origin), passed on to websockify
function proxyVncUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): void {
  const refuse = (status: string) => {
    console.warn(`${new Date().toLocaleString()}: [MuPiBox-Server] VNC connection refused (${status}): ${logValue(req.url)} host=${logValue(req.headers.host)} origin=${logValue(req.headers.origin)}`)
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`)
  }
  if (!(req.url ?? '').startsWith('/app/vnc/websockify')) return refuse('404 Not Found')
  const host = req.headers.host
  let sameBox = isAllowedHost(host)
  if (sameBox && req.headers.origin) {
    try {
      sameBox = new URL(req.headers.origin).host.toLowerCase() === String(host).toLowerCase()
    } catch {
      sameBox = false
    }
  }
  if (!sameBox) return refuse('403 Forbidden')
  if (!validateSession(parseCookie(req as express.Request, SESSION_COOKIE))) return refuse('401 Unauthorized')
  const upstream = net.connect(6080, '127.0.0.1', () => {
    const lines = [`GET /websockify HTTP/${req.httpVersion}`]
    for (let i = 0; i < req.rawHeaders.length; i += 2) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`)
    upstream.write(`${lines.join('\r\n')}\r\n\r\n`)
    if (head.length) upstream.write(head)
    socket.pipe(upstream).pipe(socket)
  })
  upstream.on('error', () => refuse('502 Bad Gateway'))
  socket.on('error', () => upstream.destroy())
  socket.on('close', () => upstream.destroy())
}

// The manual (built from src/manual): open for everyone who reaches the box, like the app's own pages - there is
// nothing in it that is not in the repository, and it should help before anyone has logged in.
app.use(
  '/manual',
  express.static(path.join(serverDir, 'manual'), {
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-cache')
    },
  }),
)

app.use(
  '/app',
  express.static(path.join(serverDir, 'mupi-app'), {
    // (no browser cache period: new versions of the page arrive at once, revalidated by ETag)
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'no-cache')
    },
  }),
)

// Catch-all handler: send back Angular's index.html file for any non-API routes
// This must be placed after all API routes but before starting the server
if (productionServe) {
  app.get(/.*/, (_req, res) => {
    res.sendFile('index.html', { root: path.join(serverDir, 'www') })
  })
}

// Zentraler Fehler-Handler. Muss nach allen Routen stehen und zwingend vier
// Parameter haben -- daran erkennt Express eine Error-Middleware. Express 5
// leitet auch abgelehnte Promises aus async-Handlern hierher, so dass ein
// Fehler in einer der ~98 Routen als sauberes JSON-500 endet statt als
// unbehandelte Rejection.
app.use((err: Error, _req: ExpressRequest, res: ExpressResponse, _next: ExpressNextFunction) => {
  console.error(
    `${new Date().toLocaleString()}: [mupibox-backend-api] unhandled route error: ${err?.message}`,
    err?.stack,
  )
  if (res.headersSent) return
  res.status(500).json({ error: 'internal error' })
})

// Prozessweites Sicherheitsnetz für alles ausserhalb des Request-Pfads:
// Timer, Poller, Scheduler. Node beendet sich seit v15 bei einer
// unbehandelten Rejection -- für ein Gerät im Kinderzimmer ist ein
// protokollierter Fehler die bessere Wahl als ein Neustart mitten im
// Hörspiel. uncaughtException bleibt dagegen fatal: Danach kann der
// Prozesszustand inkonsistent sein, da ist ein sauberer pm2-Neustart
// ehrlicher als Weiterlaufen.
process.on('unhandledRejection', (reason) => {
  console.error(
    `${new Date().toLocaleString()}: [mupibox-backend-api] unhandled promise rejection:`,
    reason instanceof Error ? `${reason.message}\n${reason.stack}` : reason,
  )
})
process.on('uncaughtException', (err) => {
  console.error(`${new Date().toLocaleString()}: [mupibox-backend-api] uncaught exception: ${err.message}`, err.stack)
  // (an error that went through the files of an extension is written down: one that keeps ending the server is switched off at the
  // next start - extension-health.ts)
  noteExtensionCrash(err)
  process.exit(1)
})

if (!testServe) {
  const server = app.listen(8200)
  server.on('upgrade', proxyVncUpgrade)
  // A request may take up to 5 minutes by default: too short for a large file uploaded from the web app over WiFi
  server.requestTimeout = 60 * 60 * 1000
  console.log(`${new Date().toLocaleString()}: [mupibox-backend-api] Server started at http://localhost:8200`)
  // (what a power cut left of its writes - json-file.ts)
  for (const dir of [LIBRARY_DIR, DATA_DIR]) void sweepTempFiles(dir)
  // (a switch of the user cut off: its files were finished at the start - the configuration's part now; the users'
  // trash of more than 30 days emptied, then once a day)
  if (userRestoreUndone) users.reapplyKept().catch((err) => console.error(`${new Date().toLocaleString()}: [users] settings after a restore: ${(err as Error).message}`))
  if (userSwitchCutOff) {
    users.finishCutOff().catch((err) => console.error(`${new Date().toLocaleString()}: [users] finishing the switch: ${(err as Error).message}`))
  }
  const purgeUserTrash = () => {
    try {
      userFiles.purgeTrash()
    } catch (err) {
      console.warn(`${new Date().toLocaleString()}: [users] trash: ${(err as Error).message}`)
    }
  }
  purgeUserTrash()
  setInterval(purgeUserTrash, 24 * 60 * 60 * 1000).unref()
  // the same app for the web server of port 80/443 (lighttpd proxies /app, /api, ... here; see request-guard.ts)
  const proxied = app.listen(PROXY_PORT, '127.0.0.1')
  proxied.on('upgrade', proxyVncUpgrade)
  proxied.requestTimeout = 60 * 60 * 1000
  proxied.on('error', (err) => console.error(`${new Date().toLocaleString()}: [mupibox-backend-api] port ${PROXY_PORT}: ${err.message}`))
  // Spotify-sync scheduler — only in production / dev, not under tests.
  // Boot-after-60s lead-in inside startScheduler so initial config load
  // has time to finish before the first sync attempt.
  // (several users on: the subscriptions of those not in place too, each in his own library - users.ts; switched off,
  // the others rest: their files stay, nothing is fetched for them)
  startScheduler(spotifySyncDeps, {
    others: () => {
      const f = userFiles.read()
      if (f.switching || !f.enabled) return []
      return f.users.filter((u) => u.id !== f.current).map((u) => ({ id: u.id, deps: spotifySyncDepsOf(u.id) }))
    },
  })
  // Spotify albums kept as their id only: name and cover into data.json (spotify-album-fill.ts)
  startSpotifyAlbumFill(albumFillDeps, () => {
    const f = userFiles.read()
    if (f.switching || !f.enabled) return []
    return f.users.filter((u) => u.id !== f.current).map((u) => albumFillDepsOf(path.join(userFiles.userDir(u.id), 'library', 'data.json'), userLibraryLock(u.id)))
  })
  // The Spotify login's 6 months: reminders before the end, a message when Spotify refused it (app-api/spotify-auth-age.ts)
  startSpotifyLoginWatch({ getMupiboxConfig: getMupiboxConfigSync, updateMupiboxConfig })
  startTlsWatch({ getMupiboxConfig: getMupiboxConfigSync, updateMupiboxConfig })
  // the Home Assistant API, when it is switched on (ha/ha-api.ts)
  startHaApi(haDeps)
  startWeeklySummary({
    getMupiboxConfig: getMupiboxConfigSync,
    updateMupiboxConfig,
    currentPlayLogStart,
    hold: (work) => users.hold(work),
    users: () => {
      if (!usersShownApart()) return null
      const f = userFiles.read()
      return f.users.map((u) =>
        u.id === f.current ? { name: u.name, current: true } : { name: u.name, file: path.join(userFiles.userDir(u.id), 'logs', 'play_log.jsonl'), current: false },
      )
    },
  })
  startInstallationStatistics({ getMupiboxConfig: getMupiboxConfigSync, updateMupiboxConfig })
  // "Abends dunkler": the display's brightness in the evening (app-api/night-dim.ts)
  startNightDim(getMupiboxConfigSync)
  // the automatic announcements (speech.ts)
  startSpeech(getMupiboxConfigSync)
  setConfiguredHosts(() => {
    const linkHost = (getMupiboxConfigSync()?.tls as { linkHost?: unknown } | undefined)?.linkHost
    return typeof linkHost === 'string' && linkHost !== '' ? [linkHost.toLowerCase()] : []
  })
  // Eltern-WebApp rate-limit map cleanup tick.
  startBucketCleanup()
  // Phase 18 Item 4: Play-Log poller — sniffs localhost:5005 (the player's
  // own HTTP API) every 10 s and writes a jsonl log of track-starts/-stops
  // so the Eltern-WebApp can show what was played today / this week. No
  // player change needed — zero risk to audio.
  startPlayLogPoller()
  // Phase 18 Item 6: Battery-Log poller — writes /api/mupihat snapshots
  // every 60 s into a jsonl so the WebApp can plot a 24h chart. No RRD —
  // the existing /tmp/.rrd only tracks CPU/RAM. Forward-looking: chart
  // fills up over the next few hours.
  startBatteryLogPoller()
  // Phase 18 Item 1: apply mupibox.startupVolume on backend-api start so the
  // box doesn't pick up wherever the last session left off (which can be loud
  // — especially after a charge cycle when the kid had cranked it up). The
  // 1.5 s delay lets the audio subsystem settle on a cold boot.
  setTimeout(() => {
    try {
      const v = (getMupiboxConfigSync()?.mupibox as { startupVolume?: number } | undefined)?.startupVolume
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 100) {
        execFile('/usr/bin/amixer', ['sset', 'Master', `${Math.floor(v)}%`], { timeout: 3000 }, (err) => {
          if (err) {
            console.warn(`${new Date().toLocaleString()}: [startup-volume] amixer failed: ${err.message}`)
          } else {
            console.log(`${new Date().toLocaleString()}: [startup-volume] applied ${Math.floor(v)}%`)
          }
        })
      }
    } catch (err) {
      console.warn(`${new Date().toLocaleString()}: [startup-volume] error: ${(err as Error).message}`)
    }
  }, 1500).unref?.()
}
