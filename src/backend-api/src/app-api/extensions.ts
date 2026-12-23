// Extensions of the box (docs/extensions.md): one file (.mpx, a zip) per extension, installed from a catalog on GitHub, kept in
// ~/.mupibox/data/extensions/<id>/. This file is the API's part of it:
//  - the app's routes (/api/app/extensions...: the catalog, install, switch on and off, remove; /api/app/ext/<id>/settings)
//  - what the display and the app read (/api/ext/active, the files of an extension under /ext/<id>/...)
//  - the extensions' own API parts (api.js, loaded at the start, routes under /api/ext/<id>/...)
// An extension is a program of the user dietpi without any protection: it comes from the catalog only, its file is checked
// against the catalog's checksum, and what it asks to have set up as root is limited to a few checked kinds (udev rules, systemd units,
// groups, packages).

import { execFile, spawn } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdirSync, promises as fsp, readFileSync, renameSync } from 'node:fs'
import path from 'node:path'
import express, { type NextFunction, type Request, type RequestHandler, type Response, type Router } from 'express'
import { acquireLock, DATA_LOCK, RESUME_LOCK, releaseLock } from '../file-lock'
import type { MupiboxConfig } from '../models/mupibox-config.model'
import { DATA_DIR, EXTENSIONS_DIR, EXTENSIONS_DIR_BEFORE, LIBRARY_DIR } from '../paths'
import { clearCrashes, crashingExtensions, makeProblem, noteCrash, type PinSetting, planPinFix, type Problem, type ProblemCode, readProblem } from './extension-health'
import { checkResources, type Conflict, describeResources, findConflicts, idleCoreGpio, type GpioUse, gatherTaken, realProbe, type Resources, rotaryExtras, rotaryPins, sameResources } from './extension-resources'
import { localNetworkOnly, requireCsrf, requireSession } from './middleware'
import { nightDimOf, nightShare, quietNow, restNow } from './night-dim'
import { announce } from '../speech'
import { checkHeadlessAtStart } from './headless'
import { readZip } from './winamp-skin'

export const EXT_DIR = process.env.MUPIBOX_EXT_DIR ?? EXTENSIONS_DIR

// A box that came over from before 5.1 has them in ~/.mupibox/extensions: moved to data/extensions once (a rename: one
// filesystem; the player does the same at its start, whoever is first wins and the other finds it done).
if (!process.env.MUPIBOX_EXT_DIR && process.env.NODE_ENV !== 'test' && process.env.NODE_ENV !== 'development') {
  try {
    if (existsSync(EXTENSIONS_DIR_BEFORE) && !existsSync(EXTENSIONS_DIR)) {
      mkdirSync(path.dirname(EXTENSIONS_DIR), { recursive: true })
      renameSync(EXTENSIONS_DIR_BEFORE, EXTENSIONS_DIR)
    }
  } catch {
    // (the other process was faster, or it is not possible: then they stay where they are and are not found - logged by the load)
  }
}
// (14: the start without the DSI display is a switch of the core - app-api/headless.ts; OLED-Display 0.4.0 needs it, an older core
// would leave a box that started without the kiosk with no switch to come back; 15: a search, lookup, may show what was chosen
// as chips with a ✕ - its route `list` - Fußball 0.2.0 has its clubs there, an older core would leave no way to stop following one;
// 16: an upload action of a row may say the row `has` a picture - `view` shows it, `remove` takes it away - and asks for its exact
// size (128 × 50): NFC 0.15.2 has the OLED picture of a tag there, an older app went straight to the file and named 128 × 64;
// 17: a `form` item - a button that opens a dialog the extension describes (fields, a table of rows, a picture) - and `host.libraryChanged()`,
// `host.paths.media`: the USB CD drive 1.1.0 rips a CD into a folder of the media, asking for the album's data first;
// 18: `api.player.controls` on the display - the buttons of the player page, in place of the normal ones: Media-Control 1.0.0;
// 19: a setting with `quiet: true` - saving it does not load the display again, the extension does it when it wants: Weather 1.10.0, whose
//     look is changed in several steps and then applied with a button);
// 20: a `preview` item - a page of the extension drawn in a frame beside the design fields, Weather 1.12.0;
// 21: the second choice beside a field (`extra`) may be a list of them, and one may take its choices from a route of the extension
//     (`from`): Buttons 1.8.0 has "Album" beside the action "Album abspielen", the albums the library gave a name)
// 22: a help text may link to a page of the manual of the box: `[name](/manual/?p=erweiterungen/seite.html)`, the name is translated
//     (Handy-Stream 0.11.0: the guide to the cover sources); a `form` may have a `dep` (shown only while that switch is on)
//     23: a `checklist` item - plain lines with a checkbox at the left, kept up to date while the card is open and sent back at every tick
//     (for example the entries of a list to choose from); a tap on a button of the page makes the lists draw themselves again;
//     24: a heading with `core: "bluetooth"` - the cards of Einstellungen > Audio > Bluetooth (switches, paired devices, search and pair,
//     the chip) on the page of the extension, without settings of its own: Bluetooth-Fernbedienung 1.1.0)
export const HOST_API = 24
// (the catalog of the MuPiBox, in its repository: what is in it is trusted - an extension can do everything on the box; while 5.1
// is not with splitti yet, the 5.1 branch of the fork that builds it)
const DEFAULT_CATALOG = 'https://raw.githubusercontent.com/wowa1990/MuPiBox/upstream-v5.1-pr/extensions/catalog.json'
// the largest package (the file as it is sent and downloaded; what is in it may be three times that, unpacked)
const MAX_MPX = 16 * 1024 * 1024
// the largest file of translations (i18n/<language>.json) an extension may bring
const MAX_TEXTS_FILE = 512 * 1024
const ID = /^[a-z][a-z0-9-]{1,30}$/
// (folders of EXT_DIR that are not an extension: an extension of that name replaced the settings or the data of all of them)
// (hostApi 17) the local media folders (media/<category>/<artist>/<album>), as the app's upload writes there
const MEDIA_DIR = '/home/dietpi/MuPiBox/media'
const RESERVED_IDS = new Set(['settings', 'data', 'state', 'backup', 'cache', 'tmp'])
const validId = (id: string) => ID.test(id) && !RESERVED_IDS.has(id)
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/
const FILE = /^[A-Za-z0-9_][A-Za-z0-9_./-]{0,100}$/
// what a package may hold (a file of another kind is a reason to refuse it)
const ALLOWED_FILES = /\.(js|mjs|json|svg|png|jpg|css|txt|md|rules|html)$/i
// (the cards of the box's own look that a heading may ask for (core), and the settings each needs: key and type)
const CORE_CARDS: Record<string, [string, string][]> = {
  brightness: [['contrast', 'number'], ['sleepAfter', 'number']],
  evening: [['nightDim', 'boolean'], ['nightContrast', 'number']],
  // (hostApi 24: the Bluetooth page of the box - no settings, the cards work on the box itself)
  bluetooth: [],
}
// (the picture of a choice: a file of the extension, shown above the button - no folder up, and a kind a browser shows)
const CHOICE_PICTURE = /^[A-Za-z0-9_][A-Za-z0-9_/-]{0,60}\.(png|jpg|svg)$/i
// ... and what a package may hold beyond that: the unit files of its systemd services (never served to a browser)
// (hostApi 6: also Python programs, which the API part starts itself - a driver that talks to a device needs more than Node has; never served either)
const PACKAGE_FILES = /\.(js|mjs|json|svg|png|jpg|css|txt|md|rules|html|service|timer|py)$/i
const GROUPS = new Set(['cdrom', 'audio', 'video', 'plugdev'])
// (a Debian package name; never one that ends in - : apt-get reads "name-" as "remove name" - "g++" is a real one)
const PACKAGE = /^[a-z0-9][a-z0-9+.-]{0,59}[a-z0-9+]$/
const SECRET_SETTING = 'secret'
// (hostApi 5) a setting that is a GPIO pin the user chooses in the app: 0 for none, else the BCM number of a header pin. The box
// offers only pins nothing else holds, and what is chosen counts as taken for everything else.
const GPIO_SETTING = 'gpio'
const MAX_GPIO_SETTINGS = 16
// (hostApi 5) pages of the core an extension's own page may take over while the extension is on (ui.adopt): the app shows their
// settings on the page of the extension and no longer where they were
const ADOPTABLE = new Set(['rotary'])

/** A second choice beside a field with choices (hostApi 5): `choices` are all the options of its setting; from hostApi 21 `from` is a route
 *  of the extension that answers { items: [{ value, label }] } instead - for a setting that is a plain text. */
type ExtraChoice = { key: string; label?: string; when: (string | number)[]; choices?: { value: string | number; label: string }[]; from?: string }

export interface Manifest {
  id: string
  name: string
  version: string
  description?: string
  hostApi: number
  player?: string
  api?: string
  display?: string
  icon?: string
  // the settings page of the extension in the app, declared (no code of the extension runs in the app): a card with these fields
  // (place, adopt - hostApi 5: the settings as a page of their own under Einstellungen > System, and pages of the core shown there)
  ui?: { title: string; heading?: string; help?: string; place?: 'system'; adopt?: string[]; items: { key: string; label: string; help?: string; dep?: string; showIf?: { key: string; is: string[] }; hideIf?: { key: string; is: string[] }; live?: string; choices?: { value: string | number; label: string; image?: string }[]; tip?: boolean; core?: string; type?: 'lookup' | 'order' | 'roster' | 'heading' | 'status' | 'action' | 'list' | 'form' | 'preview' | 'checklist'; state?: string; post?: string; form?: string; inline?: boolean; saveBeside?: boolean; confirm?: string; empty?: string; page?: boolean; card?: boolean; rename?: string; optional?: string; extra?: ExtraChoice | ExtraChoice[]; search?: string; list?: string; add?: string; remove?: string; select?: string; color?: string; restore?: string; addFrom?: boolean; slider?: boolean; adopt?: string[]; download?: string; upload?: string; file?: string; ext?: string; accept?: string; beside?: boolean; holder?: string; with?: number; keys?: string[] }[] }
  settings?: Record<string, { type: 'boolean' | 'string' | 'number' | 'secret' | 'gpio'; default?: unknown; pattern?: string; options?: (string | number)[]; min?: number; max?: number; legacy?: string; perUser?: boolean; quiet?: boolean }>
  system?: { udev?: { name: string; file: string }[]; units?: { name: string; file: string }[]; groups?: string[]; packages?: string[] }
  /** what it needs from the box: ports, GPIO pins, services (required; {} for nothing) - tested against the box before it is installed */
  resources?: Resources
}

export interface CatalogEntry {
  id: string
  name: string
  version: string
  description: string
  /** A small SVG as a data address: the page shows it before the extension is installed. */
  icon?: string
  hostApi: number
  url: string
  sha256: string
  size: number
  system?: { udev?: number; units?: string[]; groups?: string[]; packages?: string[] }
  resources?: Resources
}

export interface ExtensionDeps {
  getMupiboxConfig: () => MupiboxConfig | undefined
  /** (hostApi 17) An extension added files to the local media: the display reads its lists again. */
  libraryChanged?: () => void
  updateMupiboxConfig?: (mutate: (cfg: Record<string, unknown>) => void) => Promise<void>
}

// ---------- reading what is installed ----------

// (problem: why the box switched the extension off by itself - see extension-health.ts)
type State = Record<string, { version: string; enabled: boolean; problem?: Problem }>

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8')) as T
  } catch {
    return fallback
  }
}

const readState = () => readJson<State>(path.join(EXT_DIR, 'state.json'), {})

async function writeState(state: State): Promise<void> {
  await fsp.mkdir(EXT_DIR, { recursive: true })
  const tmp = path.join(EXT_DIR, 'state.json.new')
  await fsp.writeFile(tmp, JSON.stringify(state, null, 1))
  await fsp.rename(tmp, path.join(EXT_DIR, 'state.json'))
}

// (one change of state.json after the other: the start check, a switch, an install and a removal each read, change and write it -
// two at the same time lost the change of the first)
let stateChain: Promise<unknown> = Promise.resolve()

/** Reads state.json, changes it and writes it, after the changes before it. `mutate` returns false: nothing to write. Returns whether it was written. */
function changeState(mutate: (state: State) => boolean | void): Promise<boolean> {
  const done = stateChain.then(async () => {
    const state = await readState()
    if (mutate(state) === false) return false
    await writeState(state)
    return true
  })
  stateChain = done.catch(() => undefined)
  return done
}

// the names an extension may give what it sets up as root (checked at the install; the cleanup takes no other)
/** The input devices (/sys/class/input/event*) on Bluetooth (bus type 0005), to apply a new udev rule to one connected already. */
export async function bluetoothInputDevices(dir = '/sys/class/input'): Promise<string[]> {
  const names = await fsp.readdir(dir).catch(() => [] as string[])
  const out: string[] = []
  for (const name of names.filter((n) => /^event\d+$/.test(n))) {
    const bus = await fsp.readFile(path.join(dir, name, 'device', 'id', 'bustype'), 'utf8').catch(() => '')
    if (bus.trim() === '0005') out.push(path.join(dir, name))
  }
  return out
}

const ruleNameOf = (id: string) => new RegExp(`^99-mpx-${id}[a-z0-9-]*\\.rules$`)
const unitNameOf = (id: string) => new RegExp(`^mpx-${id}[a-z0-9-]*\\.(service|timer)$`)

/**
 * What an installed extension set up as root (its systemd units, its udev rules) and whether it has a part in the player, from its
 * manifest as it is: for the cleanup when it is switched off or removed - also one made for a newer box, which readManifest does not
 * return (its units and rules stayed).
 */
async function setUpBy(id: string): Promise<{ units: { name: string }[]; udev: { name: string }[]; player: boolean }> {
  const raw = validId(id) ? await readJson<Record<string, unknown> | null>(path.join(EXT_DIR, id, 'manifest.json'), null) : null
  if (!raw || typeof raw !== 'object' || raw.id !== id) return { units: [], udev: [], player: false }
  const system = (raw.system && typeof raw.system === 'object' ? raw.system : {}) as Record<string, unknown>
  const named = (list: unknown, pattern: RegExp) =>
    (Array.isArray(list) ? list : []).map((e) => String((e as { name?: unknown } | null)?.name)).filter((name) => pattern.test(name)).map((name) => ({ name }))
  return { units: named(system.units, unitNameOf(id)), udev: named(system.udev, ruleNameOf(id)), player: typeof raw.player === 'string' }
}

/** The manifest of an installed extension, or null when it is missing or not for this host. */
export async function readManifest(id: string): Promise<Manifest | null> {
  if (!validId(id)) return null
  const manifest = await readJson<Manifest | null>(path.join(EXT_DIR, id, 'manifest.json'), null)
  return manifest && manifest.id === id && Number.isInteger(manifest.hostApi) && manifest.hostApi >= 1 && manifest.hostApi <= HOST_API ? manifest : null
}

async function enabledManifests(): Promise<Manifest[]> {
  const state = await readState()
  const out: Manifest[] = []
  for (const [id, s] of Object.entries(state)) {
    if (s.enabled === false) continue
    const manifest = await readManifest(id)
    if (manifest) out.push(manifest)
  }
  return out
}

export async function appTimeDisplayExtensions(): Promise<{ id: string; name: string }[]> {
  return (await installedManifests()).filter((m) => !!m.display).map((m) => ({ id: m.id, name: m.name }))
}

async function installedManifests(): Promise<Manifest[]> {
  const out: Manifest[] = []
  for (const id of Object.keys(await readState())) {
    const manifest = await readManifest(id)
    if (manifest) out.push(manifest)
  }
  return out
}

/** What can be seen of an installed extension from its files alone: why it cannot run on this box, or null. */
export async function diagnoseFiles(id: string): Promise<{ code: ProblemCode; detail?: string } | null> {
  const dir = path.join(EXT_DIR, id)
  const raw = await readJson<Record<string, unknown> | null>(path.join(dir, 'manifest.json'), null)
  if (!raw || typeof raw !== 'object' || raw.id !== id) return { code: 'manifest_missing' }
  if (Number.isInteger(raw.hostApi) && (raw.hostApi as number) > HOST_API) return { code: 'newer_box', detail: `it needs hostApi ${raw.hostApi}, this box has ${HOST_API}` }
  const names = await fsp.readdir(dir, { recursive: true }).catch(() => [] as string[])
  const problem = checkManifest(raw, new Set(names.map((name) => String(name).replace(/\\/g, '/'))))
  if (!problem) return null
  return { code: problem.endsWith(' is named but not in the package') ? 'files_missing' : 'manifest_invalid', detail: problem }
}

/** Switches an extension off by itself and keeps why (state.json), for the app to say. */
async function switchOffWithProblem(id: string, problem: Problem): Promise<void> {
  const known = await changeState((state) => {
    if (!state[id]) return false
    state[id] = { ...state[id], enabled: false, problem }
  })
  if (!known) return
  console.warn(`${new Date().toLocaleString()}: [Extension ${id}] switched off: ${problem.code}${problem.detail ? ` (${problem.detail})` : ''}`)
  // (its systemd services run while it is on - also those of one made for a newer box)
  for (const u of (await setUpBy(id)).units) await run('sudo', ['systemctl', 'disable', '--now', u.name], 30000)
}

// (what the test of the resources at the start looks at: the declarations only, not the running box - that is for the install)
const declaredOnly = { run: async () => ({ ok: false, out: '' }), readFile: async (): Promise<string> => { throw new Error('not looked at') } }

/**
 * At every start of the server: the extensions that are on are checked, because the box they run on may be another one since the
 * last start (an update): a manifest the box does not accept any more, one made for a newer box, files that are gone, pins or ports
 * that the core or another extension holds now, an extension that crashed the server again and again. One that cannot run is
 * switched off, with the reason in state.json - the app shows it on the card of the extension (and a button to try again).
 * Returns the ids of those switched off.
 */
export async function checkInstalledExtensions(deps: ExtensionDeps): Promise<string[]> {
  const state = await readState()
  const crashing = new Set(crashingExtensions(EXT_DIR))
  const live: string[] = []
  const off: string[] = []
  for (const id of Object.keys(state).filter((i) => state[i].enabled !== false)) {
    const found = crashing.has(id) ? ({ code: 'crashing' } as const) : await diagnoseFiles(id)
    if (found) {
      await switchOffWithProblem(id, makeProblem(found.code, 'detail' in found ? found.detail : undefined))
      off.push(id)
    } else live.push(id)
  }
  // (the one that came last gives way when two want the same: the list is in the order of the installs)
  for (const id of [...live].reverse()) {
    const manifest = await readManifest(id)
    if (!manifest) continue
    const others: { id: string; resources: Resources }[] = []
    for (const other of live.filter((o) => o !== id)) {
      const m = await readManifest(other)
      if (m) others.push({ id: other, resources: await heldResources(m) })
    }
    const taken = await gatherTaken({ self: id, config: deps.getMupiboxConfig() as unknown as Record<string, unknown> | undefined, others, probe: declaredOnly })
    const errors = findConflicts(await heldResources(manifest), taken).filter((c) => c.severity === 'error')
    if (errors.length === 0) continue
    live.splice(live.indexOf(id), 1)
    await switchOffWithProblem(id, makeProblem('conflict', errors.map((c) => c.message).join(' ')))
    off.push(id)
  }
  return off
}

/**
 * The start without the DSI display (5.1: a switch of the core, app-api/headless.ts - before, the extension OLED-Display set it):
 * at every start of the server and after a restore it is left on a box that has a DSI display (it would stay dark), and a flag
 * without DietPi's autostart 0 is cleared. Returns whether something was done.
 */
export async function restoreKioskStart(deps: ExtensionDeps, io?: Parameters<typeof checkHeadlessAtStart>[1]): Promise<boolean> {
  return checkHeadlessAtStart(deps, io)
}

/** Called when the server ends because of an uncaught error: writes down whether it went through the files of an extension. */
export const noteExtensionCrash = (error: unknown): string | null => noteCrash(EXT_DIR, error)

/**
 * The test before an install (or before an extension is switched on): what the extension declares it needs, compared with what is
 * taken on the box - the core, the boot configuration, the other extensions, what runs now. Nothing is changed.
 */
async function testResources(manifest: Manifest, deps: ExtensionDeps): Promise<Conflict[]> {
  const taken = await takenByOthers(manifest.id, deps)
  // (the pins chosen in its settings are wanted too: something else may have taken one while the extension was off)
  return findConflicts(await heldResources(manifest), taken)
}

/** Everything on the box that is taken by something else than the extension `id` (see gatherTaken). */
async function takenByOthers(id: string, deps: ExtensionDeps) {
  const installed = await installedManifests()
  const self = installed.find((m) => m.id === id)
  return gatherTaken({
    self: id,
    selfDeclared: self ? await heldResources(self) : undefined,
    config: deps.getMupiboxConfig() as unknown as Record<string, unknown> | undefined,
    others: await Promise.all(installed.map(async (m) => ({ id: m.id, resources: await heldResources(m) }))),
    probe: realProbe((cmd, args) => run(cmd, args, 15000)),
  })
}

/**
 * Everything that is taken on the box, for the choice of the pins of the rotary encoder: its own pins are its own (also while it
 * runs and holds them), whatever else the core, the boot configuration, the extensions or a running program hold is not.
 */
export async function takenForRotary(config: Record<string, unknown> | undefined): Promise<Awaited<ReturnType<typeof gatherTaken>>> {
  const installed = await installedManifests()
  const own = rotaryPins(config)
  const rotary = config?.rotary && typeof config.rotary === 'object' ? (config.rotary as Record<string, unknown>) : {}
  // (the additional encoders' pins are the encoders' own as well; the page and the routes keep the encoders apart from each other)
  const extra = rotaryExtras(config).flatMap((k) => [k.a, k.b, k.button])
  return gatherTaken({
    selfDeclared: { gpio: [own.a, own.b, own.button, ...extra].filter((pin) => pin !== 0).map((pin) => ({ pin })) },
    // (switched off for the test: the pins it holds now are not "taken by others")
    config: { ...(config ?? {}), rotary: { ...rotary, active: false, extra: [] } },
    others: await Promise.all(installed.map(async (m) => ({ id: m.id, resources: await heldResources(m) }))),
    probe: realProbe((cmd, args) => run(cmd, args, 15000)),
  })
}

/**
 * Everything that is taken on the box, for the choice of the pins of the users' buttons (users.ts): the pins the users' buttons have now
 * are theirs (the server's gpiomon holds them), whatever else the core, the boot configuration, the extensions or a running program
 * hold is not.
 */
export async function takenForUsers(config: Record<string, unknown> | undefined, own: number[]): Promise<Awaited<ReturnType<typeof gatherTaken>>> {
  const installed = await installedManifests()
  return gatherTaken({
    selfDeclared: { gpio: own.map((pin) => ({ pin })) },
    config,
    withoutUserButtons: true,
    others: await Promise.all(installed.map(async (m) => ({ id: m.id, resources: await heldResources(m) }))),
    probe: realProbe((cmd, args) => run(cmd, args, 15000)),
  })
}

/** The GPIO pins chosen in the settings of an extension (its settings of the type "gpio"; 0 is "none"), each once. */
export function chosenGpio(manifest: Manifest, settings: Record<string, unknown>): GpioUse[] {
  const out: GpioUse[] = []
  for (const [key, spec] of Object.entries(manifest.settings ?? {})) {
    const pin = settings[key]
    if (spec?.type !== GPIO_SETTING || typeof pin !== 'number' || !Number.isInteger(pin) || pin < 2 || pin > 27 || out.some((g) => g.pin === pin)) continue
    out.push({ pin, purpose: String(manifest.ui?.items?.find((i) => i.key === key)?.label ?? key).slice(0, 100) })
  }
  return out
}

/** What an extension holds: what its manifest declares, and the pins chosen in its settings. */
async function heldResources(manifest: Manifest): Promise<Resources> {
  const chosen = chosenGpio(manifest, await readJson<Record<string, unknown>>(settingsFile(manifest.id), {}))
  if (chosen.length === 0) return manifest.resources ?? {}
  const declared = manifest.resources?.gpio ?? []
  return { ...manifest.resources, gpio: [...declared, ...chosen.filter((c) => !declared.some((d) => d.pin === c.pin))] }
}

/** The GPIO pins the installed extensions hold (declared or chosen), for the core's own pin choices: the fan, the LED, the rotary encoder. */
export async function extensionGpio(): Promise<{ pin: number; by: string }[]> {
  const out: { pin: number; by: string }[] = []
  for (const m of await installedManifests()) for (const g of (await heldResources(m)).gpio ?? []) out.push({ pin: g.pin, by: m.name })
  return out
}

/**
 * What is wrong with GPIO pins that are to be saved (null: nothing): a pin twice in the settings of the extension, or one that
 * something else holds. `merged`: the settings as they would be, `keys`: the ones that change, `taken`: pin -> who holds it.
 */
export function gpioSettingError(manifest: Manifest, merged: Record<string, unknown>, keys: string[], taken: Map<number, string[]>): { error: 'gpio_twice' | 'gpio_taken'; key: string; pin: number; holders?: string[] } | null {
  const gpioKeys = Object.entries(manifest.settings ?? {}).filter(([, spec]) => spec?.type === GPIO_SETTING).map(([k]) => k)
  for (const key of keys) {
    const pin = merged[key]
    if (!gpioKeys.includes(key) || typeof pin !== 'number' || pin === 0) continue
    if (gpioKeys.some((other) => other !== key && merged[other] === pin)) return { error: 'gpio_twice', key, pin }
    const holders = taken.get(pin)
    if (holders?.length) return { error: 'gpio_taken', key, pin, holders }
  }
  return null
}

const settingsFile = (id: string) => path.join(EXT_DIR, 'settings', `${id}.json`)
/** A settings file written whole or not at all (a reader in between - the server, the player - never sees half of it: it took
 *  {} then, and its next write lost the key and every user's values) */
async function writeSettingsFile(id: string, value: Record<string, unknown>): Promise<void> {
  const file = settingsFile(id)
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  await fsp.writeFile(tmp, JSON.stringify(value))
  await fsp.rename(tmp, file)
}

// (hostApi 13) The settings every user has for himself are in the same file, under this key - by the id of the user:
// { "@users": { "<user>": { "<key>": value } } }. A setting's key cannot be it (letters and digits only), and the backup
// takes the file as it is. What a user has not set himself is the value for the whole box, else the default.
export const PER_USER = '@users'
/** The users of the box, as far as the settings of the extensions need them (server.ts gives them, users.ts) */
export interface ExtensionUsers {
  /** the user in place */
  current(): string
  exists(id: string): boolean
}
let extUsers: ExtensionUsers | null = null
export function setExtensionUsers(users: ExtensionUsers | null): void {
  extUsers = users
}
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** The keys of the settings every user has for himself */
export const perUserKeys = (manifest: Manifest): string[] => Object.entries(manifest.settings ?? {}).filter(([, d]) => d?.perUser === true).map(([k]) => k)

/** An extension's settings with the defaults of its manifest behind them - those per user (hostApi 13) of `user`, without
 *  one of the user in place. */
export async function readSettings(manifest: Manifest, user?: string): Promise<Record<string, unknown>> {
  const defaults = Object.fromEntries(Object.entries(manifest.settings ?? {}).filter(([, d]) => d.default !== undefined).map(([k, d]) => [k, d.default]))
  const { [PER_USER]: byUser, ...shared } = await readJson<Record<string, unknown>>(settingsFile(manifest.id), {})
  const who = user ?? extUsers?.current()
  const keys = perUserKeys(manifest)
  const mine = who && keys.length > 0 && isObj(byUser) && isObj(byUser[who]) ? byUser[who] : {}
  return { ...defaults, ...shared, ...Object.fromEntries(keys.filter((k) => Object.hasOwn(mine, k)).map((k) => [k, mine[k]])) }
}

/** The settings files of the extensions there are (ids) */
async function settingsIds(): Promise<string[]> {
  const names = await fsp.readdir(path.join(EXT_DIR, 'settings')).catch(() => [] as string[])
  return names.filter((n) => /^[a-z][a-z0-9-]{1,30}\.json$/.test(n)).map((n) => n.slice(0, -5))
}
/** The values per user of every extension, before a restore: id -> { user -> values } */
export async function snapshotPerUser(): Promise<Map<string, Record<string, unknown>>> {
  const out = new Map<string, Record<string, unknown>>()
  for (const id of await settingsIds()) {
    const byUser = (await readJson<Record<string, unknown>>(settingsFile(id), {}))[PER_USER]
    if (isObj(byUser)) out.set(id, byUser)
  }
  return out
}
/** After a restore: the values of users the backup does not know put back (a user it put into the trash, a backup of a box
 *  without users) - the backup's own values win */
export async function mergePerUser(before: Map<string, Record<string, unknown>>): Promise<void> {
  for (const [id, byUser] of before) {
    const now = await readJson<Record<string, unknown>>(settingsFile(id), {})
    const restored = isObj(now[PER_USER]) ? now[PER_USER] : {}
    const missing = Object.keys(byUser).filter((u) => !Object.hasOwn(restored, u))
    if (missing.length === 0) continue
    await writeSettingsFile(id, { ...now, [PER_USER]: { ...restored, ...Object.fromEntries(missing.map((u) => [u, byUser[u]])) } }).catch(() => undefined)
  }
}
/** A new user as a copy of another: his values per user too */
export async function copyPerUser(from: string, to: string): Promise<void> {
  for (const id of await settingsIds()) {
    const have = await readJson<Record<string, unknown>>(settingsFile(id), {})
    const byUser = isObj(have[PER_USER]) ? have[PER_USER] : null
    if (!byUser || !isObj(byUser[from])) continue
    await writeSettingsFile(id, { ...have, [PER_USER]: { ...byUser, [to]: { ...byUser[from] } } }).catch(() => undefined)
  }
}

/** The settings as the display and the app may see them: a secret only as "<key>Set". */
export async function publicSettings(manifest: Manifest, user?: string): Promise<Record<string, unknown>> {
  const all = await readSettings(manifest, user)
  const out: Record<string, unknown> = {}
  for (const [key, spec] of Object.entries(manifest.settings ?? {})) {
    if (spec.type === SECRET_SETTING) out[`${key}Set`] = typeof all[key] === 'string' && all[key] !== ''
    else if (key in all) out[key] = all[key]
  }
  return out
}

// ---------- checking a manifest and what it asks for ----------

const SAFE_RULE_KEY = /^(KERNEL|SUBSYSTEM|SUBSYSTEMS|DRIVER|ACTION|ATTR\{[A-Za-z0-9_]+\}|ATTRS\{[A-Za-z0-9_]+\}|TAG|SYMLINK|MODE|GROUP|OWNER)$/
const RULE_TOKEN = /^\s*([A-Za-z]+(?:\{[A-Za-z0-9_]+\})?)\s*(==|!=|=|\+=)\s*"([^"\n]*)"\s*$/
// (what the kernel's input layer says of a device - ID_INPUT_KEYBOARD and the like: only to match by, never to set - an
// ENV{} set can start a program, SYSTEMD_WANTS)
const RULE_MATCH_ONLY = /^ENV\{ID_INPUT(?:_[A-Z]+)?\}$/

/** A udev rule file that holds only matches and the assignments of mode, group, owner, tag and symlink - nothing that runs a program. */
export function checkUdevRules(text: string): string | null {
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
  if (lines.length === 0) return 'the rule file is empty'
  for (const line of lines) {
    // (the tokens are separated by commas outside the quotes)
    const tokens = line.match(/(?:[^,"]|"[^"]*")+/g) ?? []
    for (const token of tokens) {
      const m = RULE_TOKEN.exec(token)
      if (!m) return `not a plain rule: ${token.trim().slice(0, 40)}`
      if (RULE_MATCH_ONLY.test(m[1])) {
        if (m[2] !== '==' && m[2] !== '!=') return `only to match by: ${m[1]}`
        continue
      }
      if (!SAFE_RULE_KEY.test(m[1])) return `not allowed in a rule: ${m[1]}`
    }
  }
  return null
}

// What a unit file of an extension may say: a few plain keys of the sections of a service or a timer. Nothing that changes who runs it
// (the box adds User=dietpi itself), what it may do as root, or what else it pulls in. The file is checked line by line.
const UNIT_KEYS: Record<string, Set<string>> = {
  Unit: new Set(['Description', 'After', 'Before', 'Wants', 'Requires']),
  Service: new Set(['Type', 'ExecStart', 'ExecStartPre', 'ExecStartPost', 'ExecStop', 'ExecReload', 'Restart', 'RestartSec', 'WorkingDirectory', 'Environment', 'TimeoutStartSec', 'TimeoutStopSec', 'RemainAfterExit', 'StandardOutput', 'StandardError', 'SyslogIdentifier', 'Nice', 'KillMode']),
  Timer: new Set(['OnCalendar', 'OnBootSec', 'OnStartupSec', 'OnActiveSec', 'OnUnitActiveSec', 'OnUnitInactiveSec', 'Persistent', 'AccuracySec', 'RandomizedDelaySec']),
  Install: new Set(['WantedBy']),
}
const UNIT_ENUMS: Record<string, string[]> = {
  Type: ['simple', 'exec', 'oneshot', 'notify', 'forking'],
  Restart: ['no', 'on-failure', 'on-abnormal', 'on-success', 'always'],
  RemainAfterExit: ['yes', 'no'],
  StandardOutput: ['journal', 'null', 'inherit'],
  StandardError: ['journal', 'null', 'inherit'],
  KillMode: ['control-group', 'mixed', 'process'],
  Persistent: ['yes', 'no'],
  WantedBy: ['multi-user.target', 'timers.target'],
}
const UNIT_REF = /^[A-Za-z0-9@:._-]{1,80}\.(target|service|socket|timer|mount)$/
const UNIT_TIME = /^[0-9A-Za-z:*,./ _-]{1,80}$/
// where a program of the unit may be: an absolute path, or in the folder of the extension (the box puts the folder in for @EXT_DIR@)
const UNIT_PATH = /^(@EXT_DIR@|\/)[A-Za-z0-9@_./:+=-]*$/

/**
 * A unit file (a systemd service or timer) of an extension: only the keys above, no line continuation, programs by absolute path and
 * without the prefixes that lift the restrictions ("+" and "!"), a service has an ExecStart, a timer a time.
 */
export function checkUnitFile(text: string, kind: 'service' | 'timer'): string | null {
  if (text.length > 4000 || text.includes('\0')) return 'the unit file is too large'
  let section = ''
  let hasExec = false
  let hasTime = false
  for (const raw of text.split('\n')) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || line.startsWith(';')) continue
    if (line.endsWith('\\')) return 'a line may not continue on the next one'
    const head = /^\[([A-Za-z]+)\]$/.exec(line)
    if (head) {
      if (!UNIT_KEYS[head[1]] || (kind === 'service' && head[1] === 'Timer') || (kind === 'timer' && head[1] === 'Service')) return `section not allowed: [${head[1]}]`
      section = head[1]
      continue
    }
    const kv = /^([A-Za-z]+)=(.*)$/.exec(line)
    if (!kv || !section) return `not a plain setting: ${line.slice(0, 40)}`
    const [, key, value] = kv
    if (!UNIT_KEYS[section].has(key)) return `not allowed in a unit: ${section}/${key}`
    if (value.length > 500) return `too long: ${key}`
    if (UNIT_ENUMS[key] && !UNIT_ENUMS[key].includes(value.trim())) return `${key}: not one of ${UNIT_ENUMS[key].join(', ')}`
    if (key.startsWith('Exec')) {
      if (/^[-@:]*[+!]/.test(value)) return `${key}: the prefixes + and ! are not allowed`
      const program = value.replace(/^[-@:]+/, '').split(/\s/)[0]
      if (!UNIT_PATH.test(program)) return `${key}: the program needs an absolute path`
      if (key === 'ExecStart') hasExec = true
    } else if (key === 'WorkingDirectory') {
      if (!UNIT_PATH.test(value.trim())) return 'WorkingDirectory: an absolute path'
    } else if (['After', 'Before', 'Wants', 'Requires'].includes(key)) {
      if (!value.trim().split(/\s+/).every((u) => UNIT_REF.test(u))) return `${key}: unit names only`
    } else if (['OnCalendar', 'OnBootSec', 'OnStartupSec', 'OnActiveSec', 'OnUnitActiveSec', 'OnUnitInactiveSec'].includes(key)) {
      if (!UNIT_TIME.test(value.trim())) return `${key}: not a time`
      hasTime = true
    } else if (['RestartSec', 'TimeoutStartSec', 'TimeoutStopSec', 'AccuracySec', 'RandomizedDelaySec'].includes(key)) {
      if (!/^[0-9a-z]{1,20}$/.test(value.trim())) return `${key}: not a time`
    } else if (key === 'Nice') {
      if (!/^\d{1,2}$/.test(value.trim()) || Number(value) > 19) return 'Nice: 0 to 19'
    } else if (key === 'SyslogIdentifier') {
      if (!/^[A-Za-z0-9._-]{1,40}$/.test(value.trim())) return 'SyslogIdentifier: a plain name'
    }
  }
  if (kind === 'service' && !hasExec) return 'a service needs an ExecStart'
  if (kind === 'timer' && !hasTime) return 'a timer needs a time (OnCalendar, OnBootSec ...)'
  return null
}

/**
 * Versions of an extension this box does not run any more, by id: OLED-Display before 0.4.0 switched the start without the DSI display
 * itself - since 5.1 that is a switch of the core (app-api/headless.ts), and the old one would turn it back at every start.
 */
const MIN_VERSION: Record<string, string> = { oled: '0.4.0' }
const versionParts = (v: string) => v.split('.').map((n) => Number.parseInt(n, 10) || 0)
export function tooOld(id: string, version: string): boolean {
  const min = MIN_VERSION[id]
  if (!min) return false
  const [a, b] = [versionParts(version), versionParts(min)]
  for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] < b[i]
  return false
}

/** What is wrong with a manifest (null: nothing). `files`: the names in the package. */
export function checkManifest(m: unknown, files: Set<string>): string | null {
  const x = m as Manifest
  if (!x || typeof x !== 'object') return 'no manifest'
  if (!validId(String(x.id))) return 'bad id'
  if (typeof x.name !== 'string' || x.name.length < 1 || x.name.length > 80) return 'bad name'
  if (!VERSION.test(String(x.version))) return 'bad version'
  if (!Number.isInteger(x.hostApi) || x.hostApi < 1) return 'bad hostApi'
  if (x.hostApi > HOST_API) return `made for a newer box (hostApi ${x.hostApi})`
  if (tooOld(String(x.id), String(x.version))) return `version ${x.version} is too old for this box (it needs ${MIN_VERSION[String(x.id)]} or newer)`
  for (const part of ['player', 'api', 'display', 'icon'] as const) {
    const file = x[part]
    if (file === undefined) continue
    if (typeof file !== 'string' || !FILE.test(file) || file.includes('..')) return `bad file name: ${part}`
    if (!files.has(file)) return `${part} is named but not in the package`
  }
  for (const [key, spec] of Object.entries(x.settings ?? {})) {
    if (!/^[A-Za-z][A-Za-z0-9]{0,40}$/.test(key) || !['boolean', 'string', 'number', 'secret', GPIO_SETTING].includes(spec?.type)) return `bad setting: ${key}`
    if (spec.type === GPIO_SETTING) {
      // a pin the user chooses (hostApi 5): nothing to choose from in the manifest, and it starts without a pin - a pin named
      // here could be one that is taken on the box
      if (x.hostApi < 5) return `a gpio setting needs hostApi 5: ${key}`
      if (spec.options !== undefined || spec.pattern !== undefined || spec.min !== undefined || spec.max !== undefined || spec.legacy !== undefined) return `bad gpio setting: ${key}`
      if (spec.default !== undefined && spec.default !== 0) return `a gpio setting starts without a pin (default 0): ${key}`
    }
    // (hostApi 13) a setting every user of the box has for himself (a favourite club, say): not a secret and not a pin - those
    // belong to the box
    if (spec.perUser !== undefined && (spec.perUser !== true || x.hostApi < 13 || spec.type === SECRET_SETTING || spec.type === GPIO_SETTING)) return `a setting per user needs hostApi 13 and is no secret and no pin: ${key}`
    // (hostApi 19) a setting that does not make the display load its page again when it is saved: the extension has a button for that
    if (spec.quiet !== undefined && (spec.quiet !== true || x.hostApi < 19 || x.display === undefined)) return `a quiet setting needs hostApi 19 and a display part: ${key}`
    if (spec.options !== undefined && (!Array.isArray(spec.options) || spec.options.length < 2 || spec.options.length > 20 || spec.type === 'boolean' || spec.options.some((o) => (spec.type === 'number' ? typeof o !== 'number' : typeof o !== 'string')))) return `bad options: ${key}`
    if ((spec.min !== undefined || spec.max !== undefined) && (spec.type !== 'number' || (spec.min !== undefined && !Number.isFinite(spec.min)) || (spec.max !== undefined && !Number.isFinite(spec.max)))) return `bad range: ${key}`
    if (spec.pattern !== undefined) {
      try {
        new RegExp(spec.pattern)
      } catch {
        return `bad pattern: ${key}`
      }
    }
  }
  if (Object.values(x.settings ?? {}).filter((spec) => spec.type === GPIO_SETTING).length > MAX_GPIO_SETTINGS) return 'too many gpio settings'
  if (x.ui !== undefined) {
    const ui = x.ui
    // (hostApi 5: more fields, in groups under headings - a card of twenty fields was the limit before)
    const maxItems = x.hostApi >= 5 ? 80 : 20
    if (typeof ui?.title !== 'string' || ui.title.length > 60 || (ui.help !== undefined && (typeof ui.help !== 'string' || ui.help.length > 800)) || !Array.isArray(ui.items) || ui.items.length > maxItems) return 'bad ui'
    // (hostApi 5) a page of its own under Einstellungen > System, and pages of the core that are shown on it while the extension is on
    if (ui.place !== undefined && (x.hostApi < 5 || ui.place !== 'system')) return 'ui: bad place'
    // (what stands over the card of the settings on that page - and in the list of the page's cards - when it is not the title)
    if (ui.heading !== undefined && (ui.place === undefined || typeof ui.heading !== 'string' || ui.heading.length < 1 || ui.heading.length > 60)) return 'ui: bad heading'
    if (ui.adopt !== undefined && (ui.place === undefined || !Array.isArray(ui.adopt) || ui.adopt.some((a) => !ADOPTABLE.has(a)) || new Set(ui.adopt).size !== ui.adopt.length)) return 'ui: bad adopt'
    const settings = x.settings ?? {}
    for (const [position, item] of ui.items.entries()) {
      // (a roster is a list of things the extension keeps itself - users, say - and needs no setting; a heading is only a line of text)
      if (item?.type !== 'roster' && item?.type !== 'heading' && item?.type !== 'status' && item?.type !== 'action' && item?.type !== 'list' && item?.type !== 'form' && item?.type !== 'preview' && item?.type !== 'checklist' && !Object.hasOwn(settings, String(item?.key))) return `ui: no such setting: ${item?.key}`
      if (typeof item.label !== 'string' || item.label.length > 100 || (item.help !== undefined && (typeof item.help !== 'string' || item.help.length > 800))) return `ui: bad text: ${item.key}`
      if (item.tip !== undefined && (item.tip !== true || item.help === undefined)) return `ui: tip needs a help text: ${item.key}`
      // (a text, number or secret field with its own "Speichern" button beside it; a box that does not know it has the button of the page)
      if (item.saveBeside !== undefined && (item.saveBeside !== true || !['string', 'secret', 'number'].includes(String(settings[item.key]?.type)))) return `ui: saveBeside is true, on a text, number or secret setting: ${item.key}`
      // (a field that is shown only while a choice has one of the values named: `showIf: { key, is: [...] }`, the key a setting with
      // `options` - the fields of one of several readers, say. A box that does not know it shows the field always.)
      if (item.showIf !== undefined) {
        const s = item.showIf
        const spec = typeof s?.key === 'string' && Object.hasOwn(settings, s.key) ? settings[s.key] : undefined
        if (!spec || spec.type !== 'string' || !Array.isArray(spec.options)) return `ui: showIf needs a setting with options: ${item.label}`
        if (!Array.isArray(s.is) || s.is.length < 1 || s.is.some((v) => !spec.options?.includes(v))) return `ui: showIf names a value the setting does not have: ${item.label}`
        if (item.type === 'heading' && item.page !== undefined) return `ui: a page cannot be shown or hidden: ${item.label}`
      }
      // (the opposite, for a field that is not needed for one choice of another field: `hideIf: { key, is: [...] }` hides it while the
      // field `key` is shown and has one of the values - the SPI pin of a reader is not needed while its PN532 is on I2C. A box that
      // does not know it shows the field always.)
      if (item.hideIf !== undefined) {
        const h = item.hideIf
        const spec = typeof h?.key === 'string' && Object.hasOwn(settings, h.key) ? settings[h.key] : undefined
        if (!spec || spec.type !== 'string' || !Array.isArray(spec.options)) return `ui: hideIf needs a setting with options: ${item.label}`
        if (!Array.isArray(h.is) || h.is.length < 1 || h.is.some((v) => !spec.options?.includes(v))) return `ui: hideIf names a value the setting does not have: ${item.label}`
        if (item.type === 'heading') return `ui: a heading cannot be hidden by hideIf: ${item.label}`
      }
      // (a field that depends on another: shown while a switch is on, or - hostApi 5 - while a pin is chosen)
      const depType = item.dep !== undefined && Object.hasOwn(settings, String(item.dep)) ? settings[item.dep].type : undefined
      if (item.dep !== undefined && depType !== 'boolean' && !(x.hostApi >= 5 && depType === GPIO_SETTING)) return `ui: dep must be a switch: ${item.key}`
      if (item.type === 'heading') {
        // a line that starts a group of fields (hostApi 5): text only
        if (x.hostApi < 5 || item.key !== undefined || item.choices !== undefined || item.extra !== undefined) return `ui: a heading needs hostApi 5 and has no setting: ${item.label}`
        // (a group the user names: `rename` is the text setting that holds the name, the label is what stands there without one.
        // A group that is added and removed: `optional` is the switch that says it is there - the app shows a group only then,
        // or while one of its pins is chosen)
        if (item.rename !== undefined && !(Object.hasOwn(settings, String(item.rename)) && settings[item.rename].type === 'string' && settings[item.rename].options === undefined)) return `ui: rename must be a text setting: ${item.label}`
        if (item.optional !== undefined && !(Object.hasOwn(settings, String(item.optional)) && settings[item.optional].type === 'boolean')) return `ui: optional must be a switch: ${item.label}`
        // (hostApi 7) a heading that starts a page of its own under the page of the extension (a category with sub categories)
        if (item.page !== undefined && (item.page !== true || x.hostApi < 7 || ui.place !== 'system' || item.optional !== undefined || item.rename !== undefined || item.dep !== undefined)) return `ui: a page needs hostApi 7, a page of its own for the extension, and no rename, optional or dep: ${item.label}`
        // (a page of its own may also show pages of the core - the rotary knob's pins on the page of the NFC extension's knob; the page of
        // the core stays where it is, and an extension that took it over by ui.adopt keeps it)
        if (item.adopt !== undefined && (item.page !== true || !Array.isArray(item.adopt) || item.adopt.length < 1 || item.adopt.some((a) => !ADOPTABLE.has(a)) || new Set(item.adopt).size !== item.adopt.length)) return `ui: bad adopt on a page: ${item.label}`
        // (a group of its own card on the page: the page shows each group of the page in a card of its own)
        if (item.card !== undefined && (item.card !== true || item.page !== undefined)) return `ui: card is true, on a heading that is no page: ${item.label}`
        // (a card the box draws in its own look - sliders with the value in a pill, "Abends dunkler" - for the settings it names; a box that does not
        // know it draws the fields of the group as usual)
        if (item.core !== undefined) {
          const need = CORE_CARDS[String(item.core)]
          if (item.core === 'bluetooth' && x.hostApi < 24) return `ui: a bluetooth card needs hostApi 24: ${item.label}`
          if (!need || item.card !== true || need.some(([key, kind]) => !Object.hasOwn(settings, key) || settings[key].type !== kind)) return `ui: bad core card: ${item.label}`
        }
        continue
      }
      if (item.type === 'status') {
        // (hostApi 6) a read-only block of lines the extension's own API part reports: the app asks the route now and then while the
        // card is open and shows what it answers ({ rows: [{ label, value, tone }] }) - whether a device is there, what it saw last
        if (x.hostApi < 6 || item.key !== undefined || item.choices !== undefined || item.extra !== undefined || item.dep !== undefined) return `ui: a status needs hostApi 6 and has no setting: ${item.label}`
        if (typeof item.state !== 'string' || !new RegExp(`^/api/ext/${x.id}/[a-z]{1,30}$`).test(item.state)) return `ui: bad status address: ${item.label}`
        continue
      }
      if (item.type === 'checklist') {
        // (hostApi 23) plain lines with a checkbox at the left: the route `state` answers { title?, rows: [{ id, label, sub?, checked }] } (asked now
        // and then while the card is open), a tick or an untick POSTs { id, checked } to the route `post`, which answers { ok, message? }
        if (x.hostApi < 23 || item.key !== undefined || item.choices !== undefined || item.extra !== undefined || item.dep !== undefined || item.list !== undefined) return `ui: a checklist needs hostApi 23 and has no setting: ${item.label}`
        if (typeof item.state !== 'string' || !new RegExp(`^/api/ext/${x.id}/[a-z]{1,30}$`).test(item.state)) return `ui: bad checklist address: ${item.label}`
        if (typeof item.post !== 'string' || !new RegExp(`^/api/ext/${x.id}/[a-z]{1,30}$`).test(item.post)) return `ui: bad checklist address: ${item.label}`
        if (item.empty !== undefined && (typeof item.empty !== 'string' || item.empty.length < 1 || item.empty.length > 160)) return `ui: bad checklist text: ${item.label}`
        continue
      }
      if (item.type === 'preview') {
        // (hostApi 20) a picture of what the fields above it set: an HTML page of the package (`file`) the app shows in a frame beside the
        // `with` fields before this item (a dial beside its design choices, say). The page gets the settings named in `keys` as they are now
        // (a message to the frame, again at every change in the app - before it is saved) and draws them. The display is not touched.
        if (x.hostApi < 20 || item.key !== undefined || item.choices !== undefined || item.extra !== undefined || item.state !== undefined || item.post !== undefined || item.dep !== undefined) return `ui: a preview needs hostApi 20 and has no setting: ${item.label}`
        if (typeof item.file !== 'string' || !/^[A-Za-z0-9_][A-Za-z0-9_-]{0,60}\.html$/.test(item.file) || !files.has(item.file)) return `ui: bad preview page: ${item.label}`
        const beside = Number(item.with)
        if (!Number.isInteger(beside) || beside < 1 || beside > Math.min(8, position) || ui.items.slice(position - beside, position).some((it) => typeof it?.key !== 'string' || !Array.isArray(it.choices))) return `ui: a preview stands beside the fields with choices before it: ${item.label}`
        if (!Array.isArray(item.keys) || item.keys.length < 1 || item.keys.length > 12 || item.keys.some((k) => typeof k !== 'string' || !Object.hasOwn(settings, k) || settings[k].type === SECRET_SETTING || settings[k].type === GPIO_SETTING)) return `ui: bad preview settings: ${item.label}`
        continue
      }
      if (item.type === 'action') {
        // (hostApi 7) a button: a tap makes the app ask a route of the extension's own API part (POST, with the login of the parents) and
        // show what it answers ({ ok, message }) - start a job, cancel one, forget something. Nothing is saved in the settings.
        if (x.hostApi < 7 || item.key !== undefined || item.choices !== undefined || item.extra !== undefined || item.state !== undefined) return `ui: an action needs hostApi 7 and has no setting: ${item.label}`
        // (hostApi 10) the button can also save a file the extension makes (`download`, with `file`: the start of the file name) or send
        // one the user chooses (`upload`: the file's JSON goes to the route as { file }) - one of the three: post, download or upload
        const ways = (['post', 'download', 'upload'] as const).filter((w) => item[w] !== undefined)
        if (ways.length === 0) return `ui: bad action address: ${item.label}`
        if (ways.length > 1) return `ui: an action has one of post, download and upload: ${item.label}`
        if (ways[0] !== 'post' && x.hostApi < 10) return `ui: download and upload need hostApi 10: ${item.label}`
        if (typeof item[ways[0]] !== 'string' || !new RegExp(`^/api/ext/${x.id}/[a-z]{1,30}$`).test(item[ways[0]] as string)) return `ui: bad action address: ${item.label}`
        if (item.download !== undefined && (typeof item.file !== 'string' || !/^[a-z0-9-]{1,40}$/.test(item.file))) return `ui: bad download file name: ${item.label}`
        if (item.download === undefined && item.file !== undefined) return `ui: file belongs to a download: ${item.label}`
        // (hostApi 11) a download can be a text file of another kind than JSON (`ext`: "csv" - the route answers { text }), an upload
        // says which files the user may choose (`accept`: ".csv,.json" - a file that is not JSON goes to the route as { text }), and a
        // button can stand beside the one before it (`beside`) instead of under it
        if (item.ext !== undefined && (item.download === undefined || x.hostApi < 11 || !/^[a-z]{2,5}$/.test(String(item.ext)))) return `ui: ext belongs to a download, from hostApi 11: ${item.label}`
        if (item.accept !== undefined && (item.upload === undefined || x.hostApi < 11 || !/^\.[a-z]{2,5}(,\.[a-z]{2,5}){0,3}$/.test(String(item.accept)))) return `ui: accept belongs to an upload, from hostApi 11: ${item.label}`
        if (item.beside !== undefined && (item.beside !== true || x.hostApi < 11 || ui.items[position - 1]?.type !== 'action')) return `ui: beside needs hostApi 11 and a button before it: ${item.label}`
        if (item.confirm !== undefined && (typeof item.confirm !== 'string' || item.confirm.length < 1 || item.confirm.length > 160)) return `ui: bad action question: ${item.label}`
        continue
      }
      if (item.type === 'form') {
        // (hostApi 17) a button that opens a dialog the extension describes: the app asks `form` (GET) for { title, message?, fields, rows?,
        // image?, links?, submit } and POSTs what the user entered to `post` ({ values, rows }); the route answers { ok, message }.
        // Nothing is saved in the settings.
        if (x.hostApi < 17 || item.key !== undefined || item.choices !== undefined || item.extra !== undefined || item.state !== undefined || (item.dep !== undefined && x.hostApi < 22) || item.list !== undefined) return `ui: a form needs hostApi 17 and has no setting: ${item.label}`
        // (`inline`: the dialog lies in the card of the page, filled in as soon as the page opens, not in a popup)
        if (item.inline !== undefined && item.inline !== true) return `ui: inline is true: ${item.label}`
        for (const part of ['form', 'post'] as const) if (typeof item[part] !== 'string' || !new RegExp(`^/api/ext/${x.id}/[a-z]{1,30}$`).test(item[part] as string)) return `ui: bad form address (${part}): ${item.label}`
        continue
      }
      if (item.type === 'list') {
        // (hostApi 8) a list the extension keeps itself, with a picture for each entry (the tags of an NFC reader, say): the route answers
        // { items: [{ id, title, text, image, coverPost, actions: [{ label, post, confirm }] }] }. Its buttons POST { id } to the routes
        // they name; `coverPost` takes { id, image } with the picture the user chose. Nothing is saved in the settings.
        if (x.hostApi < 8 || item.key !== undefined || item.choices !== undefined || item.extra !== undefined || item.state !== undefined || item.post !== undefined || item.dep !== undefined) return `ui: a list needs hostApi 8 and has no setting: ${item.label}`
        if (typeof item.list !== 'string' || !new RegExp(`^/api/ext/${x.id}/[a-z]{1,30}$`).test(item.list)) return `ui: bad list address: ${item.label}`
        if (item.empty !== undefined && (typeof item.empty !== 'string' || item.empty.length < 1 || item.empty.length > 160)) return `ui: bad list text: ${item.label}`
        continue
      }
      // (a pin is chosen from the pins of the box: the app draws the choice, the manifest has no say in it)
      if (item.rename !== undefined || item.optional !== undefined || item.card !== undefined) return `ui: only a heading is renamed, optional or a card: ${item.key}`
      if (item.type !== 'roster' && settings[item.key].type === GPIO_SETTING && (item.type !== undefined || item.choices !== undefined)) return `ui: a gpio setting is a plain field: ${item.key}`
      if (item.type === 'roster') {
        // a list to look at, to add to, to take from and to choose from (hostApi 4): four routes of the extension's own API part
        if (x.hostApi < 4 || item.choices !== undefined) return `ui: a roster needs hostApi 4: ${item.label}`
        // (`addFrom`: a new entry may be a copy of one there - the add route takes { name, from })
        if (item.addFrom !== undefined && typeof item.addFrom !== 'boolean') return `ui: bad roster addFrom: ${item.label}`
        for (const part of ['list', 'add', 'remove', 'select', 'color', 'restore'] as const) {
          // (`color` and `restore` may be left out: the entries have a colour the user can change; deleted ones are kept a while
          // and come back with { id } - the list names them as `trash`)
          if ((part === 'color' || part === 'restore') && item[part] === undefined) continue
          if (typeof item[part] !== 'string' || !new RegExp(`^/api/ext/${x.id}/[a-z]{1,30}$`).test(item[part] as string)) return `ui: bad roster address (${part}): ${item.label}`
        }
      } else if (item.type === 'order') {
        if (x.hostApi < 3) return `ui: an order needs hostApi 3: ${item.key}`
        // a list to put in order by dragging (hostApi 3): the setting is a text with the names of the choices, comma separated
        const names = (item.choices ?? []).map((c) => c?.value)
        if (settings[item.key].type !== 'string' || !Array.isArray(item.choices) || item.choices.length < 2 || item.choices.length > 12) return `ui: bad order: ${item.key}`
        if (item.choices.some((c) => typeof c?.value !== 'string' || !/^[a-z][a-z0-9]{0,11}$/.test(c.value) || typeof c.label !== 'string' || c.label.length > 60) || new Set(names).size !== names.length) return `ui: bad order choices: ${item.key}`
        const def = settings[item.key].default
        if (def !== undefined && !isOrderOf(def, names as string[])) return `ui: the default of an order must name every choice once: ${item.key}`
      } else if (item.type !== undefined) {
        // a search: a text field with a button; the extension's own API part answers with the places to choose from (see the app)
        if (item.type !== 'lookup' || settings[item.key].type !== 'string' || item.choices !== undefined) return `ui: bad type: ${item.key}`
        if (typeof item.search !== 'string' || !new RegExp(`^/api/ext/${x.id}/[a-z]{1,30}$`).test(item.search)) return `ui: bad search address: ${item.key}`
        // (hostApi 15: what is chosen now as chips - the route answers [{ label, values }], a ✕ saves the values)
        if (item.list !== undefined && (x.hostApi < 15 || typeof item.list !== 'string' || !new RegExp(`^/api/ext/${x.id}/[a-z]{1,30}$`).test(item.list))) return `ui: a lookup list needs hostApi 15 and an address of the extension: ${item.key}`
      }
      // what the pin of a field is called in the lists of the pins (a setting of the type gpio)
      if (item.holder !== undefined && (typeof item.holder !== 'string' || item.holder.length < 1 || item.holder.length > 60 || settings[item.key].type !== GPIO_SETTING)) return `ui: holder is a short text on a setting of the type gpio: ${item.key}`
      // a number from min to max as a slider whose value can also be typed (hostApi 10)
      if (item.slider !== undefined) {
        const spec = settings[item.key]
        if (item.slider !== true || x.hostApi < 10 || spec.type !== 'number' || !Number.isFinite(spec.min) || !Number.isFinite(spec.max) || (spec.max as number) <= (spec.min as number) || item.choices !== undefined || item.type !== undefined) return `ui: a slider needs hostApi 10 and a number with min and max: ${item.key}`
      }
      if (item.choices !== undefined && item.type !== 'order') {
        const options = settings[item.key].options
        if (!options || !Array.isArray(item.choices) || item.choices.length !== options.length) return `ui: choices must name every option: ${item.key}`
        if (item.choices.some((c) => !options.includes(c?.value as never) || typeof c.label !== 'string' || c.label.length > 60)) return `ui: bad choices: ${item.key}`
        // (a picture above the button of a choice, and a help text that is a tooltip instead of a line under the field: neither needs
        // a newer box - one that does not know them shows plain buttons and the help text under the field)
        if (item.choices.some((c) => c.image !== undefined && (typeof c.image !== 'string' || !CHOICE_PICTURE.test(c.image) || c.image.includes('..') || !files.has(c.image)))) return `ui: bad choice picture: ${item.key}`
        // (a choice that follows what the box finds - the USB readers that are plugged in: `live` is a route of the extension that
        // answers { options: { <value>: { label?, disabled? } } }; a box that does not know it shows the choices as they are)
        if (item.live !== undefined && (typeof item.live !== 'string' || !new RegExp(`^/api/ext/${x.id}/[a-z]{1,30}$`).test(item.live))) return `ui: bad live address: ${item.key}`
      } else if (item.live !== undefined) {
        return `ui: live belongs to a field with choices: ${item.label}`
      }
      if (item.extra !== undefined) {
        // (hostApi 5) a second choice beside a field with choices, shown while the field has one of the values of `when`:
        // by how much, beside "louder". It is a setting with options of its own, and its choices name every one of them.
        // (hostApi 21: a list of them, one for each of the values - Buttons: "by how much" beside "louder", "which album" beside "Album abspielen" -
        // and `from`: its choices are asked of a route of the extension, the setting is a plain text)
        const options = settings[item.key].options
        if (x.hostApi < 5 || item.type !== undefined || !Array.isArray(item.choices) || !options) return `ui: extra needs hostApi 5 and a field with choices: ${item.key}`
        if (Array.isArray(item.extra) && (x.hostApi < 21 || item.extra.length < 1 || item.extra.length > 3)) return `ui: several extras need hostApi 21, one to three: ${item.key}`
        const seen = new Set<string>()
        for (const extra of Array.isArray(item.extra) ? item.extra : [item.extra]) {
          const spec = typeof extra?.key === 'string' && extra.key !== item.key && !seen.has(extra.key) && Object.hasOwn(settings, extra.key) ? settings[extra.key] : undefined
          if (typeof extra?.key === 'string') seen.add(extra.key)
          if (!spec || spec.type === 'secret' || (extra.label !== undefined && (typeof extra.label !== 'string' || extra.label.length > 100))) return `ui: bad extra: ${item.key}`
          if (!Array.isArray(extra.when) || extra.when.length < 1 || extra.when.some((v) => !options.includes(v as never))) return `ui: extra is shown for values of the field (when): ${item.key}`
          if (extra.from !== undefined) {
            if (x.hostApi < 21 || typeof extra.from !== 'string' || !new RegExp(`^/api/ext/${x.id}/[a-z]{1,30}$`).test(extra.from) || spec.type !== 'string' || spec.options !== undefined || extra.choices !== undefined) return `ui: bad extra list: ${item.key}`
            continue
          }
          if (!spec.options || !Array.isArray(extra.choices) || extra.choices.length !== spec.options.length || extra.choices.some((c) => !spec.options?.includes(c?.value as never) || typeof c.label !== 'string' || c.label.length > 60)) return `ui: bad extra choices: ${item.key}`
        }
      }
    }
  }
  if (x.ui !== undefined) {
    // (hostApi 7) with sub pages everything stands on one of them: the first line is the heading of the first page
    const starts = x.ui.items.filter((i) => i?.type === 'heading' && i.page === true)
    if (starts.length > 0 && (x.ui.items[0] !== starts[0] || starts.length > 6 || starts.length < 2)) return 'ui: sub pages start with the first line and are two to six'
  }
  const system = x.system ?? {}
  for (const rule of system.udev ?? []) {
    if (!ruleNameOf(x.id).test(String(rule?.name))) return `bad rule name: ${rule?.name}`
    if (!FILE.test(String(rule.file)) || !files.has(rule.file)) return `rule file missing: ${rule?.file}`
  }
  const badResources = checkResources(x.resources)
  if (badResources) return badResources
  if ((system.units ?? []).length > 4) return 'too many units'
  for (const unit of system.units ?? []) {
    if (!unitNameOf(x.id).test(String(unit?.name))) return `bad unit name: ${unit?.name}`
    if (!FILE.test(String(unit.file)) || unit.file.includes('..') || !files.has(unit.file) || !unit.file.endsWith(unit.name.slice(unit.name.lastIndexOf('.')))) return `unit file missing: ${unit?.file}`
    // (the box tests what is taken before an install: so every unit has to be said in the resources, too)
    if (!(x.resources?.services ?? []).some((sv) => sv.name === unit.name && sv.provides === true)) return `unit ${unit.name} is not in resources.services with "provides": true`
  }
  for (const g of system.groups ?? []) if (!GROUPS.has(g)) return `group not allowed: ${g}`
  for (const p of system.packages ?? []) if (!PACKAGE.test(p)) return `bad package name: ${p}`
  return null
}

/** The values of a settings request, checked against the manifest; unknown keys are an error. */
/** Is the text a list of exactly these names, each once, comma separated (the value of an "order" field)? */
export function isOrderOf(value: unknown, names: string[]): boolean {
  if (typeof value !== 'string') return false
  const got = value.split(',')
  return got.length === names.length && new Set(got).size === got.length && got.every((n) => names.includes(n))
}

export function checkSettings(manifest: Manifest, values: Record<string, unknown>): { ok: true; clean: Record<string, unknown> } | { ok: false; error: string } {
  const clean: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(values)) {
    const spec = Object.hasOwn(manifest.settings ?? {}, key) ? manifest.settings?.[key] : undefined
    if (!spec) return { ok: false, error: `unknown setting: ${key}` }
    if (spec.type === 'boolean') {
      if (typeof value !== 'boolean') return { ok: false, error: `${key}: true or false` }
    } else if (spec.type === GPIO_SETTING) {
      // (whether the pin is free is tested against the box when it is saved, see gpioSettingError)
      if (typeof value !== 'number' || !Number.isInteger(value) || (value !== 0 && (value < 2 || value > 27))) return { ok: false, error: `${key}: a GPIO pin (BCM 2-27) or 0 for none` }
    } else if (spec.type === 'number') {
      if (typeof value !== 'number' || !Number.isFinite(value)) return { ok: false, error: `${key}: a number` }
      if ((spec.min !== undefined && value < spec.min) || (spec.max !== undefined && value > spec.max)) return { ok: false, error: `${key}: out of range` }
      if (spec.options && !spec.options.includes(value)) return { ok: false, error: `${key}: not one of the options` }
    } else {
      if (typeof value !== 'string' || value.length > 300) return { ok: false, error: `${key}: a text` }
      if (spec.pattern && !new RegExp(spec.pattern).test(value.trim())) return { ok: false, error: `${key}: does not fit` }
      if (spec.options && !spec.options.includes(value.trim())) return { ok: false, error: `${key}: not one of the options` }
      const order = manifest.ui?.items.find((i) => i.key === key && i.type === 'order')
      if (order && !isOrderOf(value.trim(), (order.choices ?? []).map((c) => String(c.value)))) return { ok: false, error: `${key}: not an order of the choices` }
    }
    clean[key] = typeof value === 'string' ? value.trim() : value
  }
  return { ok: true, clean }
}

// ---------- the catalog and installing ----------

let catalogCache: { at: number; list: CatalogEntry[] } | null = null

/** Developer mode (mupibox.extensionDevMode, switched in the app): own extension files and another catalog. Off, only the MuPiBox
 *  catalog installs - an extension runs as the box's user, who may do everything as root. */
function devMode(deps: ExtensionDeps): boolean {
  return (deps.getMupiboxConfig()?.mupibox as Record<string, unknown> | undefined)?.extensionDevMode === true
}

function catalogUrl(deps: ExtensionDeps): string {
  const set = (deps.getMupiboxConfig()?.mupibox as Record<string, unknown> | undefined)?.extensionCatalog
  return devMode(deps) && typeof set === 'string' && /^https:\/\//.test(set) ? set : DEFAULT_CATALOG
}

/** The page of the catalog to read in a browser: the extensions folder on GitHub for the default catalog, else the address that was set. */
function catalogPage(deps: ExtensionDeps): string {
  const url = catalogUrl(deps)
  const m = /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([^/]+)\/(.+)\/[^/]+$/.exec(url)
  return m ? `https://github.com/${m[1]}/tree/${m[2]}/${m[3]}` : url
}

async function fetchCatalog(deps: ExtensionDeps): Promise<CatalogEntry[]> {
  if (catalogCache && Date.now() - catalogCache.at < 10 * 60 * 1000) return catalogCache.list
  const response = await fetch(catalogUrl(deps), { signal: AbortSignal.timeout(15000) })
  if (!response.ok) throw new Error(`catalog: HTTP ${response.status}`)
  const body = await response.json()
  const list = (Array.isArray(body) ? body : []).filter(
    (e): e is CatalogEntry => validId(String(e?.id)) && VERSION.test(String(e?.version)) && /^https:\/\//.test(String(e?.url)) && /^[0-9a-f]{64}$/.test(String(e?.sha256)) && Number.isInteger(e?.hostApi) && e.hostApi <= HOST_API && e.size <= MAX_MPX,
  )
  // (an extension may be in it twice: the newest first, then an older version for boxes that do not know its hostApi yet -
  // `fallback`; a box takes the first one it can install, and only that one)
  for (let i = list.length - 1; i >= 0; i--) if (list.findIndex((e) => e.id === list[i].id) !== i) list.splice(i, 1)
  // (an icon is only a small SVG as a data address - the page puts it into a style, so nothing else may get in)
  for (const e of list) if (e.icon !== undefined && !/^data:image\/svg\+xml;base64,[A-Za-z0-9+/=]{1,6000}$/.test(String(e.icon))) delete e.icon
  catalogCache = { at: Date.now(), list }
  return list
}

function run(cmd: string, args: string[], timeoutMs = 60000, env?: NodeJS.ProcessEnv): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, maxBuffer: 4 * 1024 * 1024, env: env ? { ...process.env, ...env } : process.env }, (err, stdout, stderr) => resolve({ ok: !err, out: `${stdout ?? ''}${stderr ?? ''}` }))
  })
}

/** After a change the services start again (the API itself too: its answer is sent first) and the display loads its page. */
function restartServices(): void {
  restartInBackground('"$PM2" restart spotify-control >/dev/null 2>&1; "$PM2" restart server >/dev/null 2>&1')
}

/** The player starts again and the display loads its page (the start check switched off an extension the player had loaded already). */
function restartPlayer(): void {
  restartInBackground('"$PM2" restart spotify-control >/dev/null 2>&1')
}

function restartInBackground(restarts: string): void {
  // (pm2 stops the whole process tree of "server" when it restarts it - this script is a child of it. So the work runs in a
  // subshell that is put in the background: when the outer shell ends, init takes it over and it is out of the tree.)
  const work = `sleep 1; PM2=$(command -v pm2 || echo /usr/local/bin/pm2); ${restarts}; sleep 10; curl -s -m 5 -X POST http://127.0.0.1:5005/display/reload-page >/dev/null 2>&1`
  const script = `( ${work} ) >/dev/null 2>&1 &`
  const child = spawn('sh', ['-c', script], { detached: true, stdio: 'ignore' })
  child.on('error', () => undefined)
  child.unref()
}

/**
 * (hostApi 4) The library's locks (data.json, the resume list) for an extension that exchanges the library's files: while
 * it holds them, the app and the Smart Sync do not write there. Waits up to ~10 s for each; null: not to be had. The
 * function returned gives them back; one who restarts the server after keeps them - its locks end with its process.
 */
async function lockLibrary(id: string): Promise<(() => void) | null> {
  const context = `extension ${id}`
  const got: string[] = []
  let limit: ReturnType<typeof setTimeout> | undefined
  const release = () => {
    if (limit) clearTimeout(limit)
    for (const lock of got.splice(0)) releaseLock(lock, context)
  }
  for (const lock of [DATA_LOCK, RESUME_LOCK]) {
    let state: 'acquired' | 'locked' | 'error' = 'locked'
    for (let i = 0; i < 40 && state === 'locked'; i++) {
      state = acquireLock(lock, context)
      if (state === 'locked') await new Promise((r) => setTimeout(r, 250))
    }
    if (state !== 'acquired') {
      release()
      return null
    }
    got.push(lock)
  }
  // (at most 5 minutes - an exchange of the library's files takes seconds: an extension that never gave them back, by an
  // error of its own, kept the app's changes of the library, the Smart Sync and "Weiterhören" failing until a restart)
  limit = setTimeout(() => {
    if (got.length === 0) return
    console.warn(`${new Date().toLocaleString()}: [extensions] ${id} held the library's locks for 5 minutes - given back`)
    release()
  }, 5 * 60_000)
  limit.unref?.()
  return release
}

/** The display loads its page again (the player does it: POST /display/reload-page). */
export function reloadDisplay(): void {
  const child = spawn('curl', ['-s', '-m', '5', '-X', 'POST', 'http://127.0.0.1:5005/display/reload-page'], { detached: true, stdio: 'ignore' })
  child.on('error', () => undefined)
  child.unref()
}

interface Job {
  running: boolean
  action: 'install' | 'remove'
  step: string
  ok?: boolean
  error?: string
}
const jobs = new Map<string, Job>()
// (an install or a removal runs: one at a time, and nothing is switched meanwhile)
const busy = () => [...jobs.values()].some((j) => j.running)

/** The file names in a package, checked: plain relative names of the kinds an extension may hold. */
function packageFiles(entries: { name: string; data: Buffer }[]): Map<string, Buffer> | string {
  const files = new Map<string, Buffer>()
  for (const entry of entries) {
    const name = entry.name.replace(/^\.\//, '')
    if (!FILE.test(name) || name.includes('..') || name.startsWith('/')) return `bad file name: ${name.slice(0, 40)}`
    if (!PACKAGE_FILES.test(name)) return `not allowed in a package: ${name}`
    files.set(name, entry.data)
  }
  return files
}

interface Package {
  files: Map<string, Buffer>
  manifest: Manifest
}

/** A package read and checked: file names, manifest, the rules it brings. Never installs anything. */
export function verifyPackage(bytes: Buffer): { ok: true; pkg: Package } | { ok: false; error: string } {
  if (bytes.length > MAX_MPX || bytes.length === 0) return { ok: false, error: 'the file is too large or empty' }
  let files: Map<string, Buffer> | string
  try {
    files = packageFiles(readZip(bytes, { maxFile: MAX_MPX, maxTotal: 3 * MAX_MPX, strict: true }))
  } catch (error) {
    return { ok: false, error: `not an extension file: ${(error as Error).message}` }
  }
  if (typeof files === 'string') return { ok: false, error: files }
  let manifest: Manifest
  try {
    manifest = JSON.parse(files.get('manifest.json')?.toString('utf8') ?? 'null') as Manifest
  } catch {
    return { ok: false, error: 'manifest.json is not valid' }
  }
  const bad = checkManifest(manifest, new Set(files.keys()))
  if (bad) return { ok: false, error: bad }
  for (const rule of manifest.system?.udev ?? []) {
    const problem = checkUdevRules(files.get(rule.file)?.toString('utf8') ?? '')
    if (problem) return { ok: false, error: `${rule.name}: ${problem}` }
  }
  for (const unit of manifest.system?.units ?? []) {
    const problem = checkUnitFile(files.get(unit.file)?.toString('utf8') ?? '', unit.name.endsWith('.timer') ? 'timer' : 'service')
    if (problem) return { ok: false, error: `${unit.name}: ${problem}` }
  }
  return { ok: true, pkg: { files, manifest } }
}

// Files the user uploaded and the app has asked about (what they set up is shown first): kept for ten minutes
const uploads = new Map<string, { pkg: Package; until: number }>()

async function installExtension(id: string, deps: ExtensionDeps, uploaded?: Package): Promise<void> {
  const job = jobs.get(id) as Job
  const fail = (error: string) => {
    Object.assign(job, { running: false, ok: false, error })
    console.warn(`${new Date().toLocaleString()}: [Extensions] install ${id} failed: ${error}`)
  }
  try {
    let pkg: Package
    if (uploaded) {
      pkg = uploaded
    } else {
      job.step = 'catalog'
      const entry = (await fetchCatalog(deps)).find((e) => e.id === id)
      if (!entry) return fail('not in the catalog')
      job.step = 'download'
      const response = await fetch(entry.url, { signal: AbortSignal.timeout(120000), redirect: 'follow' })
      if (!response.ok) return fail(`download: HTTP ${response.status}`)
      const bytes = Buffer.from(await response.arrayBuffer())
      if (bytes.length > MAX_MPX || bytes.length === 0) return fail('the file is too large or empty')
      if (createHash('sha256').update(bytes).digest('hex') !== entry.sha256) return fail('the checksum does not match the catalog')
      job.step = 'check'
      const checked = verifyPackage(bytes)
      if (!checked.ok) return fail(checked.error)
      pkg = checked.pkg
      const m = pkg.manifest
      if (m.id !== entry.id || m.version !== entry.version) return fail('the package is not the one the catalog names')
      // what it asks to have set up must be what the catalog said (the app showed that before the install)
      const said = entry.system ?? {}
      const asked = m.system ?? {}
      if ((asked.udev ?? []).length !== (said.udev ?? 0) || JSON.stringify((asked.units ?? []).map((u) => u.name)) !== JSON.stringify(said.units ?? []) || JSON.stringify(asked.groups ?? []) !== JSON.stringify(said.groups ?? []) || JSON.stringify(asked.packages ?? []) !== JSON.stringify(said.packages ?? [])) return fail('the package asks for more than the catalog says')
    }
    const { files, manifest } = pkg
    if (manifest.id !== id) return fail('the package is not the extension asked for')
    const sys = manifest.system ?? {}
    // (the units of the version that is installed now: what the new one no longer has is removed)
    const before = await readManifest(id)

    // what the package says it needs must be what was shown before (the catalog's entry), and it must not collide with anything
    if (!uploaded) {
      const entry = (await fetchCatalog(deps)).find((e) => e.id === id)
      if (!sameResources(entry?.resources, manifest.resources)) return fail('the package needs other resources than the catalog says')
    }
    job.step = 'test'
    const conflicts = (await testResources(manifest, deps)).filter((c) => c.severity === 'error')
    if (conflicts.length > 0) return fail(`conflict: ${conflicts.map((c) => c.message).join(' ')}`)

    // In this order: the files ready beside it, the packages, the rules and groups, then the files in place and the services
    // last. The version before stays whole until then - a failure on the way leaves it as it was (it was deleted first,
    // and a package that could not be loaded left the new files without what they need); its services come back too.
    job.step = 'files'
    const target = path.join(EXT_DIR, id)
    const staging = path.join(EXT_DIR, `.install-${id}`)
    const previous = path.join(EXT_DIR, `.previous-${id}`)
    await fsp.rm(staging, { recursive: true, force: true })
    for (const [name, data] of files) {
      await fsp.mkdir(path.dirname(path.join(staging, name)), { recursive: true })
      await fsp.writeFile(path.join(staging, name), data)
    }
    const dropStaging = () => fsp.rm(staging, { recursive: true, force: true }).catch(() => undefined)

    // (before the services: a service that runs a program of one of its packages could not start before it was there)
    if ((sys.packages ?? []).length > 0) {
      job.step = 'packages'
      const r = await run('sudo', ['apt-get', 'install', '-y', '--no-install-recommends', '--no-remove', ...(sys.packages as string[])], 600000, { DEBIAN_FRONTEND: 'noninteractive' })
      if (!r.ok) {
        await dropStaging()
        return fail(`packages: ${r.out.slice(-200)}`)
      }
    }

    job.step = 'system'
    for (const rule of sys.udev ?? []) {
      const tmp = `/tmp/mpx-${id}-${process.pid}.rules`
      await fsp.writeFile(tmp, files.get(rule.file) as Buffer)
      const r = await run('sudo', ['install', '-m', '644', '-o', 'root', '-g', 'root', tmp, `/etc/udev/rules.d/${rule.name}`], 20000)
      await fsp.rm(tmp, { force: true })
      if (!r.ok) {
        await dropStaging()
        return fail(`rule ${rule.name}: ${r.out.slice(0, 100)}`)
      }
    }
    // (the rules of the version before that this one no longer has: else they stayed for good - a removal later only
    // knows the rules of the version then)
    const staleRules = (before?.system?.udev ?? []).filter((old) => !(sys.udev ?? []).some((r) => r.name === old.name))
    for (const rule of staleRules) await run('sudo', ['rm', '-f', `/etc/udev/rules.d/${rule.name}`], 20000)
    if ((sys.udev ?? []).length > 0 || staleRules.length > 0) {
      await run('sudo', ['udevadm', 'control', '--reload'], 20000)
      await run('sudo', ['udevadm', 'trigger', '--subsystem-match=block', '--action=change'], 20000)
      // (a rule for the SPI or I2C bus or a USB input device - an NFC reader, say - applies to the device that is there
      // already: a PN532 at I2C said "no access" until the box was restarted)
      await run('sudo', ['udevadm', 'trigger', '--subsystem-match=spidev', '--action=change'], 20000)
      await run('sudo', ['udevadm', 'trigger', '--subsystem-match=i2c-dev', '--action=change'], 20000)
      // (input devices only for a rule of them, and only the USB keyboards: Xorg takes a change of an input device as
      // removed and added again - the touch screen let go of a finger on it)
      const inputRule = (sys.udev ?? []).some((rule) => /SUBSYSTEM=="input"/.test((files.get(rule.file) as Buffer | undefined)?.toString('utf8') ?? ''))
      if (inputRule) {
        await run('sudo', ['udevadm', 'trigger', '--subsystem-match=input', '--property-match=ID_INPUT_KEYBOARD=1', '--action=change'], 20000)
        // (and the Bluetooth input devices connected already - a remote control with media keys only is no keyboard; never the touch
        // screen, which is no Bluetooth device)
        const bluetooth = await bluetoothInputDevices()
        if (bluetooth.length > 0) await run('sudo', ['udevadm', 'trigger', '--action=change', ...bluetooth], 20000)
      }
    }
    for (const group of sys.groups ?? []) {
      const r = await run('sudo', ['usermod', '-aG', group, 'dietpi'], 20000)
      if (!r.ok) {
        await dropStaging()
        return fail(`group ${group}: ${r.out.slice(0, 100)}`)
      }
    }

    // the files in place, the version before kept aside until its services were replaced
    await fsp.rm(previous, { recursive: true, force: true })
    if (existsSync(target)) await fsp.rename(target, previous)
    await fsp.rename(staging, target)
    // (the new files out again and the version before back - for a failure of any kind from here on, not only of the services)
    const restorePrevious = async () => {
      await fsp.rm(target, { recursive: true, force: true })
      if (existsSync(previous)) await fsp.rename(previous, target)
    }
    // (... and the services of the version before as they were; it had none: the new ones go again. After restorePrevious.)
    let unitsChanged = false
    const restoreUnits = async () => {
      const oldUnits = before?.system?.units ?? []
      if (oldUnits.length > 0) {
        const oldFiles = new Map<string, Buffer>()
        for (const u of oldUnits) oldFiles.set(u.file, await fsp.readFile(path.join(target, u.file)).catch(() => Buffer.alloc(0)))
        await setUpUnits(sys.units ?? [], oldUnits, oldFiles, target, id)
      } else {
        await removeUnits(sys.units ?? [])
      }
    }

    try {
      // the settings an older version of the box kept in its own configuration come along once
      const config = deps.getMupiboxConfig() as unknown as Record<string, unknown> | undefined
      const have = await readJson<Record<string, unknown>>(settingsFile(id), {})
      let imported = false
      for (const [key, spec] of Object.entries(manifest.settings ?? {})) {
        if (!spec.legacy || key in have) continue
        const value = spec.legacy.split('.').reduce<unknown>((v, k) => (v && typeof v === 'object' ? (v as Record<string, unknown>)[k] : undefined), config)
        if (value !== undefined && value !== null && value !== '' && (!spec.options || spec.options.includes(value as never))) {
          have[key] = value
          imported = true
        }
      }
      if (imported) {
        await fsp.mkdir(path.dirname(settingsFile(id)), { recursive: true })
        await writeSettingsFile(id, have)
      }

      if ((sys.units ?? []).length > 0 || (before?.system?.units ?? []).length > 0) {
        job.step = 'services'
        const problem = await setUpUnits(before?.system?.units ?? [], sys.units ?? [], files, target, id)
        if (problem) {
          // back to the version before: its files, and its services as they were
          await restorePrevious()
          await restoreUnits()
          return fail(before ? `${problem} - the version before is back` : problem)
        }
        unitsChanged = true
      }

      // the state names the new version while the version before can still come back: a state that cannot be written (a full
      // card) is a failure like any other here - new files beside a state that says the old version is what this is against
      clearCrashes(EXT_DIR, id)
      await changeState((state) => {
        state[id] = { version: manifest.version, enabled: true }
      })
    } catch (error) {
      await restorePrevious().catch(() => undefined)
      if (unitsChanged) await restoreUnits().catch(() => undefined)
      throw error
    }
    // (the version before is not needed any more; should it not go, the next install of this extension clears it away)
    await fsp.rm(previous, { recursive: true, force: true }).catch(() => undefined)
    Object.assign(job, { running: false, ok: true, step: 'done' })
    restartServices()
  } catch (error) {
    fail((error as Error).message)
  }
}

const UNIT_DIR = '/etc/systemd/system'

/** Put a root-owned file in place (sudo install, from a temporary file). Returns what went wrong, or null. */
async function installRootFile(name: string, data: string, to: string): Promise<string | null> {
  const tmp = `/tmp/mpx-${process.pid}-${randomBytes(4).toString('hex')}`
  await fsp.writeFile(tmp, data)
  const r = await run('sudo', ['install', '-m', '644', '-o', 'root', '-g', 'root', tmp, to], 20000)
  await fsp.rm(tmp, { force: true })
  return r.ok ? null : `${name}: ${r.out.slice(0, 100)}`
}

/** The systemd units an extension brought are taken out again: stopped, switched off, the files removed. */
async function removeUnits(units: { name: string }[]): Promise<void> {
  for (const u of units) {
    await run('sudo', ['systemctl', 'disable', '--now', u.name], 30000)
    await run('sudo', ['rm', '-rf', `${UNIT_DIR}/${u.name}`, `${UNIT_DIR}/${u.name}.d`], 20000)
  }
  if (units.length > 0) await run('sudo', ['systemctl', 'daemon-reload'], 20000)
}

/**
 * The systemd units of an extension: the files go into /etc/systemd/system (a service gets a drop-in that makes it run as the user of
 * the box, without new privileges), then they are switched on and started. Units of the version before that the new one no longer has
 * are removed. Returns what went wrong, or null.
 */
async function setUpUnits(before: { name: string }[], units: { name: string; file: string }[], files: Map<string, Buffer>, dir: string, id: string): Promise<string | null> {
  await removeUnits(before.filter((b) => !units.some((u) => u.name === b.name)))
  for (const u of units) {
    // (@EXT_DIR@ is the folder of the extension)
    const text = (files.get(u.file) as Buffer).toString('utf8').split('@EXT_DIR@').join(dir)
    const bad = await installRootFile(`unit ${u.name}`, text, `${UNIT_DIR}/${u.name}`)
    if (bad) return bad
    if (u.name.endsWith('.service')) {
      const made = await run('sudo', ['install', '-d', '-m', '755', `${UNIT_DIR}/${u.name}.d`], 20000)
      if (!made.ok) return `unit ${u.name}: ${made.out.slice(0, 100)}`
      const dropin = await installRootFile(`unit ${u.name}`, `# made by the extension ${id}: it runs as the user of the box\n[Service]\nUser=dietpi\nNoNewPrivileges=yes\n`, `${UNIT_DIR}/${u.name}.d/10-mupibox.conf`)
      if (dropin) return dropin
    }
  }
  if (units.length > 0) {
    const r = await run('sudo', ['systemctl', 'daemon-reload'], 20000)
    if (!r.ok) return `systemd: ${r.out.slice(0, 100)}`
    for (const u of units) {
      // (restart: a version that was running before has to run the new file)
      await run('sudo', ['systemctl', 'enable', u.name], 20000)
      const started = await run('sudo', ['systemctl', 'restart', u.name], 30000)
      if (!started.ok) return `${u.name} did not start: ${started.out.slice(-150)}`
    }
  }
  return null
}

async function removeExtension(id: string, deps: ExtensionDeps): Promise<void> {
  const job = jobs.get(id) as Job
  try {
    const manifest = await readManifest(id)
    // (what it set up as root, from its manifest as it is: one made for a newer box has no manifest here, but units and rules)
    const setUp = await setUpBy(id)
    await removeUnits(setUp.units)
    for (const rule of setUp.udev) await run('sudo', ['rm', '-f', `/etc/udev/rules.d/${rule.name}`], 20000)
    if (setUp.udev.length > 0) await run('sudo', ['udevadm', 'control', '--reload'], 20000)
    await fsp.rm(path.join(EXT_DIR, id), { recursive: true, force: true })
    // (its pins given free: the core counts them free once it is gone - the fan put on one, the extension installed again
    // was refused with no page to choose another; its other settings stay for a new install)
    const gpioKeys = Object.entries(manifest?.settings ?? {}).filter(([, s]) => s?.type === GPIO_SETTING).map(([k]) => k)
    if (gpioKeys.length > 0) {
      const have = await readJson<Record<string, unknown>>(settingsFile(id), {})
      if (gpioKeys.some((k) => typeof have[k] === 'number' && have[k] !== 0)) {
        for (const k of gpioKeys) if (k in have) have[k] = 0
        await writeSettingsFile(id, have).catch(() => undefined)
      }
    }
    await changeState((state) => {
      delete state[id]
    })
    Object.assign(job, { running: false, ok: true, step: 'done' })
    restartServices()
  } catch (error) {
    Object.assign(job, { running: false, ok: false, error: (error as Error).message })
  }
}

// ---------- the routes ----------

/** An installed extension as the app shows it: what it is, what it sets up, its settings page and its settings (no secrets). */
async function installedEntry(m: Manifest, enabled: boolean, problem: Problem | null = null) {
  return {
    problem,
    id: m.id,
    name: m.name,
    version: m.version,
    description: m.description ?? '',
    icon: m.icon ? `/api/ext-files/${m.id}/${m.icon}` : null,
    enabled,
    system: m.system ?? {},
    resources: describeResources(m.resources),
    ui: m.ui ?? null,
    settingTypes: Object.fromEntries(Object.entries(m.settings ?? {}).map(([k, d]) => [k, d.type])),
    // (the range of a number: the slider of a field that has one)
    settingRanges: Object.fromEntries(Object.entries(m.settings ?? {}).filter(([, d]) => d.type === 'number' && Number.isFinite(d.min) && Number.isFinite(d.max)).map(([k, d]) => [k, { min: d.min, max: d.max }])),
    settings: await publicSettings(m),
    // (hostApi 13) the settings every user has for himself: the app lets choose whose it shows
    perUser: perUserKeys(m),
    job: jobs.get(m.id) ?? null,
  }
}

/** An installed extension the box cannot read (no manifest it accepts): a card with the reason, so that it can be tried again or removed. */
async function brokenEntry(id: string, s: State[string], kept: Problem | null) {
  const raw = await readJson<{ name?: unknown } | null>(path.join(EXT_DIR, id, 'manifest.json'), null)
  const found = kept ? null : await diagnoseFiles(id)
  return {
    id,
    name: typeof raw?.name === 'string' ? raw.name.slice(0, 80) : id,
    version: String(s.version ?? ''),
    description: '',
    icon: null,
    enabled: false,
    system: {},
    resources: describeResources(undefined),
    ui: null,
    settingTypes: {},
    settingRanges: {},
    settings: {},
    perUser: [],
    job: jobs.get(id) ?? null,
    problem: kept ?? (found ? makeProblem(found.code, found.detail) : null),
    broken: true,
  }
}

// What the API parts want to hear after their settings were saved (host.onSettings, hostApi 5)
const settingsListeners = new Map<string, ((settings: Record<string, unknown>) => unknown)[]>()

/** Another user is in place (users.ts): the API parts of the extensions with settings per user hear their settings anew
 *  (host.onSettings), as after saving them. Never fails. */
export async function notifyUserChanged(): Promise<void> {
  for (const manifest of await enabledManifests()) {
    if (perUserKeys(manifest).length > 0) await notifySettings(manifest)
  }
}

/** Tells the API part of an extension that its settings changed; waits for it a moment (it frees pins, say), never fails. */
async function notifySettings(manifest: Manifest): Promise<void> {
  const listeners = settingsListeners.get(manifest.id) ?? []
  if (listeners.length === 0) return
  const settings = await readSettings(manifest)
  const all = Promise.all(
    listeners.map(async (fn) => {
      try {
        await fn(settings)
      } catch (error) {
        console.warn(`${new Date().toLocaleString()}: [Extension ${manifest.id}] settings listener failed: ${error}`)
      }
    }),
  )
  await Promise.race([all, new Promise((resolve) => setTimeout(resolve, 3000))])
}

/**
 * Settings that were checked (checkSettings) saved over those the extension has: a setting per user (hostApi 13) for `user` -
 * without, the user in place -, the others for the whole box. Whether something the box uses now changed (false: only settings
 * of a user who is not in place).
 */
export async function writeSettings(manifest: Manifest, clean: Record<string, unknown>, user?: string): Promise<boolean> {
  const who = user ?? extUsers?.current()
  const keys = perUserKeys(manifest)
  const own = who ? Object.keys(clean).filter((k) => keys.includes(k)) : []
  const have = await readJson<Record<string, unknown>>(settingsFile(manifest.id), {})
  const next: Record<string, unknown> = { ...have, ...Object.fromEntries(Object.entries(clean).filter(([k]) => !own.includes(k))) }
  if (who && own.length > 0) {
    const byUser = isObj(have[PER_USER]) ? { ...have[PER_USER] } : {}
    byUser[who] = { ...(isObj(byUser[who]) ? byUser[who] : {}), ...Object.fromEntries(own.map((k) => [k, clean[k]])) }
    next[PER_USER] = byUser
  }
  await fsp.mkdir(path.dirname(settingsFile(manifest.id)), { recursive: true })
  await writeSettingsFile(manifest.id, next)
  return !user || user === extUsers?.current() || Object.keys(clean).some((k) => !own.includes(k))
}

/** The user a request for settings names (?user=<id>, hostApi 13): undefined for none (the user in place), null for one the box
 *  does not have */
function settingsUser(req: Request): string | undefined | null {
  const raw = req.query?.user
  if (raw === undefined || raw === '') return undefined
  if (typeof raw !== 'string' || !/^[a-z0-9]{2,12}$/.test(raw)) return null
  if (!extUsers) return raw === 'main' ? undefined : null
  return extUsers.exists(raw) ? raw : null
}

/** The app's routes (behind the session): the catalog, install, on and off, remove, the settings of an extension. */
export function registerExtensionRoutes(router: Router, deps: ExtensionDeps): void {
  // The extensions the box switched off by itself, and why: asked when the app starts, for a hint
  router.get('/extensions/problems', requireSession, async (_req, res) => {
    const out = []
    for (const [id, s] of Object.entries(await readState())) {
      const problem = readProblem(s.problem)
      if (problem && s.enabled === false) out.push({ id, name: (await readJson<{ name?: unknown } | null>(path.join(EXT_DIR, id, 'manifest.json'), null))?.name ?? id, ...problem })
    }
    res.json(out)
  })

  // The extensions that are on and have a page of their own in the app (ui.place, hostApi 5): read when the app starts - without
  // the catalog, so it does not wait for GitHub
  router.get('/extensions/pages', requireSession, async (_req, res) => {
    const out = []
    for (const m of await enabledManifests()) {
      if (m.ui?.place !== 'system') continue
      // (pages: the sub pages of the extension - the lines that start a page, hostApi 7)
      const pages = m.ui.items.filter((i) => i.type === 'heading' && i.page === true).map((i) => ({ title: i.label, help: i.help ?? '' }))
      out.push({ id: m.id, name: m.name, title: m.ui.title, description: m.description ?? '', icon: m.icon ? `/api/ext-files/${m.id}/${m.icon}` : null, adopt: m.ui.adopt ?? [], pages })
    }
    res.json(out)
  })

  // The texts the extensions bring along (their package holds i18n/<language>.json: the German text of the page -> its translation; no new
  // hostApi - a box that does not know it shows the German texts). The app asks for the language it shows: `en` is the English of all of them
  // (what a language that lacks a text falls back to), `own` the language asked for.
  router.get('/extensions/texts', requireSession, async (req, res) => {
    const lang = String(req.query.lang ?? '')
    if (!/^[a-z]{2}$/.test(lang)) {
      res.status(400).json({ error: 'bad_language' })
      return
    }
    const ids = Object.keys(await readState()).filter((id) => validId(id))
    const gather = async (code: string) => {
      const out: Record<string, string> = {}
      for (const id of ids) {
        const file = path.join(EXT_DIR, id, 'i18n', `${code}.json`)
        const size = await fsp.stat(file).then((s) => s.size, () => 0)
        if (size === 0 || size > MAX_TEXTS_FILE) continue
        const texts = await readJson<unknown>(file, null)
        if (!texts || typeof texts !== 'object' || Array.isArray(texts)) continue
        for (const [key, value] of Object.entries(texts as Record<string, unknown>).slice(0, 3000)) {
          if (typeof value === 'string' && value !== '' && key !== '' && key.length <= 2000 && value.length <= 2000 && !key.startsWith('_')) out[key] = value
        }
      }
      return out
    }
    res.json({ en: await gather('en'), own: lang === 'en' ? {} : await gather(lang) })
  })

  router.get('/extensions', requireSession, async (_req, res) => {
    const state = await readState()
    const installed = []
    for (const [id, s] of Object.entries(state)) {
      const m = await readManifest(id)
      const kept = readProblem(s.problem)
      if (m) installed.push(await installedEntry(m, s.enabled !== false, kept))
      else installed.push(await brokenEntry(id, s, kept))
    }
    let catalog: unknown[] = []
    let catalogError: string | null = null
    try {
      catalog = (await fetchCatalog(deps)).map((e) => ({ ...e, resources: describeResources(e.resources), installedVersion: state[e.id]?.version ?? null, job: jobs.get(e.id) ?? null }))
    } catch (error) {
      catalogError = (error as Error).message
    }
    res.json({ installed, catalog, catalogError, catalogPage: catalogPage(deps), hostApi: HOST_API, devMode: devMode(deps) })
  })

  const start = (action: Job['action'], work: (id: string, body?: Record<string, unknown>) => Promise<void>): RequestHandler[] => [
    requireSession,
    requireCsrf,
    async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>
      // (an uploaded file names itself: its id is the one in its manifest)
      const upload = typeof body.token === 'string' ? uploads.get(body.token) : undefined
      const id = upload ? upload.pkg.manifest.id : String(body.id ?? '')
      if (!validId(id)) {
        res.status(400).json({ error: 'invalid id' })
        return
      }
      if (busy()) {
        res.status(409).json({ error: 'busy' })
        return
      }
      jobs.set(id, { running: true, action, step: 'start' })
      void work(id, body)
      res.json({ ok: true, id })
    },
  ]
  router.post('/extensions/install', ...start('install', (id, body) => {
    const token = typeof body?.token === 'string' ? body.token : ''
    const upload = token ? uploads.get(token) : undefined
    if (token) uploads.delete(token)
    // (an uploaded file only in developer mode - switched off meanwhile: not installed)
    if (token && !devMode(deps)) {
      Object.assign(jobs.get(id) as Job, { running: false, ok: false, error: 'own extension files only in developer mode' })
      return Promise.resolve()
    }
    return installExtension(id, deps, upload && upload.until > Date.now() ? upload.pkg : undefined)
  }))

  // The test before an install: what the extension needs and whether it collides with anything on the box. For one of the catalog
  // ({id}: the catalog says what it needs; the install tests the package itself again) or one that was uploaded ({token}). Changes nothing.
  router.post('/extensions/check', requireSession, requireCsrf, async (req, res) => {
    const body = (req.body ?? {}) as { id?: unknown; token?: unknown }
    let manifest: Manifest | undefined
    if (typeof body.token === 'string') manifest = uploads.get(body.token)?.pkg.manifest
    else if (typeof body.id === 'string' && validId(body.id)) {
      try {
        const entry = (await fetchCatalog(deps)).find((e) => e.id === body.id)
        if (entry) manifest = { id: entry.id, name: entry.name, version: entry.version, hostApi: entry.hostApi, resources: entry.resources }
      } catch (error) {
        res.status(502).json({ error: `catalog: ${(error as Error).message}` })
        return
      }
    }
    if (!manifest) {
      res.status(404).json({ error: 'unknown extension' })
      return
    }
    const conflicts = await testResources(manifest, deps)
    res.json({ ok: true, id: manifest.id, resources: describeResources(manifest.resources), conflicts, canInstall: !conflicts.some((c) => c.severity === 'error') })
  })

  // An extension file from the user (not from the catalog): read and checked here, nothing installed yet. The answer says what it is
  // and what it would set up, the app asks, and the install then names the token.
  router.post('/extensions/upload', requireSession, requireCsrf, express.raw({ type: () => true, limit: MAX_MPX }), async (req, res) => {
    if (!devMode(deps)) {
      res.status(403).json({ error: 'own extension files only in developer mode' })
      return
    }
    const bytes = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
    const checked = verifyPackage(bytes)
    if (!checked.ok) {
      res.status(400).json({ error: checked.error })
      return
    }
    const m = checked.pkg.manifest
    for (const [token, u] of uploads) if (u.until < Date.now()) uploads.delete(token)
    if (uploads.size >= 2) uploads.delete(uploads.keys().next().value as string)
    const token = randomBytes(16).toString('hex')
    uploads.set(token, { pkg: checked.pkg, until: Date.now() + 10 * 60 * 1000 })
    const state = await readState()
    res.json({
      ok: true,
      token,
      id: m.id,
      name: m.name,
      version: m.version,
      description: m.description ?? '',
      system: { udev: (m.system?.udev ?? []).length, units: (m.system?.units ?? []).map((u) => u.name), groups: m.system?.groups ?? [], packages: m.system?.packages ?? [] },
      resources: describeResources(m.resources),
      conflicts: await testResources(m, deps),
      installedVersion: state[m.id]?.version ?? null,
      sha256: createHash('sha256').update(bytes).digest('hex'),
    })
  })
  // Developer mode on or off ({ on }): off, files uploaded before and not installed yet are forgotten
  router.post('/extensions/devmode', requireSession, requireCsrf, async (req, res) => {
    const on = (req.body as { on?: unknown } | undefined)?.on === true
    if (!deps.updateMupiboxConfig) {
      res.status(500).json({ error: 'settings cannot be written' })
      return
    }
    await deps.updateMupiboxConfig((cfg) => {
      const mb = ((cfg.mupibox as Record<string, unknown> | undefined) ?? {}) as Record<string, unknown>
      if (on) mb.extensionDevMode = true
      else delete mb.extensionDevMode
      cfg.mupibox = mb
    })
    if (!on) uploads.clear()
    catalogCache = null
    res.json({ ok: true, devMode: on })
  })
  router.post('/extensions/remove', ...start('remove', (id) => removeExtension(id, deps)))

  router.post('/extensions/enable', requireSession, requireCsrf, async (req, res) => {
    const { id, enabled } = (req.body ?? {}) as { id?: unknown; enabled?: unknown }
    const state = await readState()
    if (typeof id !== 'string' || !state[id] || typeof enabled !== 'boolean') {
      res.status(400).json({ error: 'invalid request' })
      return
    }
    // (not while an extension is installed or removed: its files and its state are changing)
    if (busy()) {
      res.status(409).json({ error: 'busy' })
      return
    }
    if (enabled) {
      // (switched on: the files first - the box may not accept the extension any more - then the same test as before an install:
      // another extension or the box may hold what it needs by now)
      const found = await diagnoseFiles(id)
      if (found) {
        res.status(409).json({ error: 'problem', problem: makeProblem(found.code, found.detail) })
        return
      }
      const manifest = await readManifest(id)
      const errors = manifest ? (await testResources(manifest, deps)).filter((c) => c.severity === 'error') : []
      if (errors.length > 0) {
        res.status(409).json({ error: 'conflict', conflicts: errors })
        return
      }
    }
    if (enabled) clearCrashes(EXT_DIR, id)
    const known = await changeState((now) => {
      if (!now[id]) return false
      now[id].enabled = enabled
      // (what the box found wrong is over when the user decides: on, it gets a new chance - off, it is off for good)
      delete now[id].problem
    })
    if (!known) {
      res.status(400).json({ error: 'invalid request' })
      return
    }
    // (its systemd services run while it is on)
    for (const u of (await setUpBy(id)).units) await run('sudo', ['systemctl', enabled ? 'enable' : 'disable', '--now', u.name], 30000)
    res.json({ ok: true })
    restartServices()
  })

  // An extension that cannot be switched on because a pin of its settings is taken: the pin goes to a free one (`move`) or the
  // connection is taken away (`remove`), and the extension is switched on - one step, after the user chose in the app
  router.post('/extensions/resolve', requireSession, requireCsrf, async (req, res) => {
    const { id, action } = (req.body ?? {}) as { id?: unknown; action?: unknown }
    const state = await readState()
    if (typeof id !== 'string' || !state[id] || (action !== 'move' && action !== 'remove')) {
      res.status(400).json({ error: 'invalid request' })
      return
    }
    if (busy()) {
      res.status(409).json({ error: 'busy' })
      return
    }
    const found = await diagnoseFiles(id)
    if (found) {
      res.status(409).json({ error: 'problem', problem: makeProblem(found.code, found.detail) })
      return
    }
    const manifest = await readManifest(id)
    if (!manifest) {
      res.status(404).json({ error: 'not installed' })
      return
    }
    const errors = (await testResources(manifest, deps)).filter((c) => c.severity === 'error')
    const settings = await readSettings(manifest)
    const pinSettings: PinSetting[] = Object.entries(manifest.settings ?? {})
      .filter(([, spec]) => spec?.type === GPIO_SETTING)
      .map(([key]) => ({ key, label: String(manifest.ui?.items?.find((i) => i.key === key)?.label ?? key).slice(0, 100), pin: Number(settings[key]) || 0 }))
    const conflictPins = new Set(errors.filter((c) => c.kind === 'gpio').map((c) => Number(/GPIO (\d+)/.exec(c.what)?.[1])))
    // (only pins of the settings can be put right: a port, a service or a pin the manifest itself names cannot)
    if (errors.some((c) => c.kind !== 'gpio') || [...conflictPins].some((pin) => !pinSettings.some((s) => s.pin === pin))) {
      res.status(409).json({ error: 'not_resolvable' })
      return
    }
    let changes: { key: string; label: string; from: number; to: number }[] = []
    if (conflictPins.size > 0) {
      const taken = new Set([...(await takenByOthers(id, deps)).gpio.keys(), ...idleCoreGpio(deps.getMupiboxConfig() as unknown as Record<string, unknown> | undefined).map((g) => g.pin)])
      const plan = planPinFix({ settings: pinSettings, conflictPins, taken, action })
      if (!plan.ok) {
        res.status(409).json({ error: plan.error })
        return
      }
      changes = plan.changes
      await fsp.mkdir(path.dirname(settingsFile(id)), { recursive: true })
      await writeSettingsFile(id, { ...(await readJson(settingsFile(id), {})), ...Object.fromEntries(changes.map((c) => [c.key, c.to])) })
      await notifySettings(manifest)
    }
    clearCrashes(EXT_DIR, id)
    const known = await changeState((now) => {
      if (!now[id]) return false
      now[id].enabled = true
      delete now[id].problem
    })
    if (!known) {
      res.status(400).json({ error: 'invalid request' })
      return
    }
    for (const u of manifest.system?.units ?? []) await run('sudo', ['systemctl', 'enable', '--now', u.name], 30000)
    res.json({ ok: true, changes })
    restartServices()
  })

  // (?user=<id>: the settings per user of that user - hostApi 13; without, those of the user in place)
  router.get('/ext/:id/settings', requireSession, async (req, res) => {
    const manifest = await readManifest(String(req.params.id))
    if (!manifest) {
      res.status(404).json({ error: 'not installed' })
      return
    }
    const user = settingsUser(req)
    if (user === null) {
      res.status(400).json({ error: 'unknown user' })
      return
    }
    res.json(await publicSettings(manifest, user))
  })

  // One installed extension, as in the list (for its own page in the app)
  router.get('/ext/:id/info', requireSession, async (req, res) => {
    const id = String(req.params.id)
    const manifest = await readManifest(id)
    const state = await readState()
    if (!manifest || !Object.hasOwn(state, id)) {
      res.status(404).json({ error: 'not installed' })
      return
    }
    res.json(await installedEntry(manifest, state[id].enabled !== false, readProblem(state[id].problem)))
  })

  // The GPIO pins the extension cannot have (hostApi 5, for its settings of the type "gpio"): held by the core, the boot
  // configuration, another extension or a program that runs. The pins chosen in its own settings are its own.
  router.get('/ext/:id/gpio', requireSession, async (req, res) => {
    const manifest = await readManifest(String(req.params.id))
    if (!manifest) {
      res.status(404).json({ error: 'not installed' })
      return
    }
    const taken = await takenByOthers(manifest.id, deps)
    const pins = [...taken.gpio.entries()].filter(([pin]) => pin >= 2 && pin <= 27).map(([pin, holders]) => ({ pin, holders })).sort((a, b) => a.pin - b.pin)
    // (hints: pins that are free, but that a part of the core would want once it is switched on - the app says so in its list)
    const hints = idleCoreGpio(deps.getMupiboxConfig() as unknown as Record<string, unknown> | undefined).map((g) => ({ pin: g.pin, holders: [g.by] }))
    res.json({ pins, hints, blind: taken.blind })
  })

  router.post('/ext/:id/settings', requireSession, requireCsrf, async (req, res) => {
    const manifest = await readManifest(String(req.params.id))
    if (!manifest) {
      res.status(404).json({ error: 'not installed' })
      return
    }
    const checked = checkSettings(manifest, ((req.body as { values?: unknown } | undefined)?.values ?? {}) as Record<string, unknown>)
    if (!checked.ok) {
      res.status(400).json({ error: checked.error })
      return
    }
    // (a pin: not one that is chosen twice, not one that something else holds)
    const pinKeys = Object.keys(checked.clean).filter((k) => manifest.settings?.[k]?.type === GPIO_SETTING && checked.clean[k] !== 0)
    if (pinKeys.length > 0) {
      const bad = gpioSettingError(manifest, { ...(await readSettings(manifest)), ...checked.clean }, pinKeys, (await takenByOthers(manifest.id, deps)).gpio)
      if (bad) {
        res.status(409).json(bad)
        return
      }
    }
    const user = settingsUser(req)
    if (user === null) {
      res.status(400).json({ error: 'unknown user' })
      return
    }
    const inPlace = await writeSettings(manifest, checked.clean, user)
    if (inPlace) {
      // (the API part hears of it - it may hold pins or timers that follow the settings)
      await notifySettings(manifest)
      // (the display reads the settings of its part when its page loads)
      // (unless every setting saved is a quiet one: the extension loads the display again itself when its user says so)
      if (manifest.display && !Object.keys(checked.clean).every((k) => manifest.settings?.[k]?.quiet === true)) reloadDisplay()
    }
    res.json({ ok: true, ...(await publicSettings(manifest, user)) })
  })
}

const CONTENT_TYPES: Record<string, string> = {
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
}

/**
 * What the display and the app read, and the extensions' own API parts - on the app itself, not behind the session (the display of the box
 * asks too): GET /api/ext/active, the files under /ext/<id>/..., and what an extension's api.js adds under /api/ext/<id>/.
 */
// the bodies of the extensions' routes (the server's own parser leaves /api/ext/ to these, see server.ts)
const largeJson = express.json({ limit: '1mb' })
const defaultJson = express.json()

export function mountExtensions(app: express.Express, deps: ExtensionDeps): void {
  app.get('/api/ext/active', localNetworkOnly, async (_req, res) => {
    const out = []
    for (const m of await enabledManifests()) {
      const url = (file?: string) => (file ? `/ext/${m.id}/${file}` : undefined)
      out.push({ id: m.id, name: m.name, version: m.version, display: url(m.display), icon: url(m.icon), settings: await publicSettings(m) })
    }
    res.json(out)
  })

  // the files of an extension (not its server-side code): the display and the app load their parts and pictures from here. Twice: /ext/
  // for the display (port 8200), /api/ext-files/ for the app (port 80: the web server hands only /api, /app ... on to the box)
  app.get(/^\/(?:ext|api\/ext-files)\/([a-z][a-z0-9-]{1,30})\/(.+)$/, localNetworkOnly, async (req, res) => {
    const id = req.params[0]
    const rel = req.params[1]
    let manifest = (await enabledManifests()).find((m) => m.id === id)
    if (!manifest) {
      // (an extension that is off has no part on the display, but its picture is shown on the page of the extensions)
      const installed = await readManifest(id)
      if (installed?.icon === rel && id in (await readState())) manifest = installed
    }
    if (!manifest || !FILE.test(rel) || rel.includes('..') || !ALLOWED_FILES.test(rel) || rel === manifest.player || rel === manifest.api) {
      res.status(404).end()
      return
    }
    const file = path.join(EXT_DIR, id, rel)
    try {
      const data = await fsp.readFile(file)
      res.setHeader('Content-Type', CONTENT_TYPES[path.extname(rel).toLowerCase()] ?? 'application/octet-stream')
      // (an extension that is updated is loaded again at once)
      res.setHeader('Cache-Control', 'no-cache')
      res.send(data)
    } catch {
      res.status(404).end()
    }
  })

  // The API parts: api.js of each extension that is on, started when the server starts. They are loaded after the routes of the server
  // stand (the manifests are read asynchronously) - a route added to the app then would come after the catch-all that sends the start
  // page. So one handler is mounted here, at once, and finds the router of the extension when a request comes.
  const routers = new Map<string, express.Router>()
  app.use('/api/ext', (req, res, next) => {
    const hit = /^\/([a-z][a-z0-9-]{1,30})(?=\/|$)/.exec(req.url)
    const router = hit ? routers.get(hit[1]) : undefined
    if (!hit || !router) return next()
    const original = req.url
    req.url = req.url.slice(hit[0].length) || '/'
    router(req, res, (error?: unknown) => {
      req.url = original
      next(error)
    })
  })
  void (async () => {
    const off = await checkInstalledExtensions(deps).catch((error) => {
      console.warn(`${new Date().toLocaleString()}: [Extensions] the check at the start failed: ${error}`)
      return [] as string[]
    })
    for (const manifest of await enabledManifests()) {
      if (!manifest.api) continue
      try {
        const dir = path.join(EXT_DIR, manifest.id)
        const target = path.resolve(dir, manifest.api)
        if (!target.startsWith(path.resolve(dir) + path.sep)) throw new Error('api file outside the extension')
        // (a file read at run time, not part of this bundle)
        const mod = eval('require')(target) as { activate?: (host: unknown) => void }
        if (typeof mod.activate !== 'function') throw new Error('api.js has no activate()')
        const router = express.Router()
        router.use(localNetworkOnly)
        // a route that fails answers 500 and is logged, never ends the server
        const guarded = (handler: RequestHandler): RequestHandler => (req: Request, res: Response, next: NextFunction) => {
          try {
            const result = handler(req, res, next) as unknown
            if (result && typeof (result as Promise<unknown>).catch === 'function') {
              ;(result as Promise<unknown>).catch((error) => {
                console.warn(`${new Date().toLocaleString()}: [Extension ${manifest.id}] route error: ${error}`)
                if (!res.headersSent) res.status(500).json({ ok: false })
              })
            }
          } catch (error) {
            console.warn(`${new Date().toLocaleString()}: [Extension ${manifest.id}] route error: ${error}`)
            if (!res.headersSent) res.status(500).json({ ok: false })
          }
        }
        mod.activate({
          id: manifest.id,
          dir,
          dataDir: path.join(EXT_DIR, 'data', manifest.id),
          log: { debug: () => undefined, info: console.log, warn: console.warn },
          // (hostApi 13: with the id of a user his settings per user - a search of the app for a user chosen there; else, and for
          // a user the box does not have, those of the user in place)
          settings: (user?: unknown) => readSettings(manifest, typeof user === 'string' && extUsers?.exists(user) ? user : undefined),
          config: () => deps.getMupiboxConfig(),
          playerUrl: 'http://127.0.0.1:5005',
          // (hostApi 4) change the box's configuration (the one file of the core, under its lock); where the box keeps its library
          // and its data; restart the player and the server (and load the display again) - the caller is part of the server, so this
          // is the last thing it does
          updateConfig: (mutate: (cfg: Record<string, unknown>) => void) => {
            if (!deps.updateMupiboxConfig) return Promise.reject(new Error('the box cannot change its configuration here'))
            return deps.updateMupiboxConfig(mutate)
          },
          // (hostApi 17: `media` - the local media folders, media/<category>/<artist>/<album>; `libraryChanged()` after files were added there)
          paths: { library: LIBRARY_DIR, data: DATA_DIR, extensions: EXT_DIR, media: MEDIA_DIR },
          libraryChanged: () => deps.libraryChanged?.(),
          restartServices,
          lockLibrary: () => lockLibrary(manifest.id),
          // (hostApi 5) the server itself, for its routes the display uses too (/api/audio-output ...); and what is called after
          // the settings of the extension were saved in the app, with the settings as they are then
          apiUrl: 'http://127.0.0.1:8200',
          // (hostApi 10) the evening of "Abends dunkler" for a lamp of the extension: its window (fixed times or sunset to sunrise at the
          // place of the box), the gradual dimming and the quiet hours, as the settings of the box say - but whether the extension dims
          // is its own switch, so the answer does not depend on the switch of the display's backlight. { share: 0 to 1, dimmed }
          nightDim: async () => {
            const nd = { ...nightDimOf(deps.getMupiboxConfig()), enabled: true }
            return nightShare(nd, new Date(), nd.withQuiet ? await quietNow() : false)
          },
          // (hostApi 12) the box says a text with its voice (Sprachausgabe: Piper or Google, as the user set it; silent when the voice is
          // off), without a gong; music that plays is made quieter meanwhile. true when it was said. Texts are cut at 300 letters.
          say: (text: unknown) => (typeof text === 'string' && text.trim() !== '' ? announce(() => deps.getMupiboxConfig(), text.trim().slice(0, 300), { gong: false, pause: false }) : Promise.resolve(false)),
          // (hostApi 13) whether the box rests now - quiet hours, or playback blocked (play time used up, a pause of the parents):
          // an extension says nothing then and shows less. { quiet, blocked }
          rest: () => restNow(),
          onSettings: (fn: (settings: Record<string, unknown>) => unknown) => {
            if (typeof fn === 'function') settingsListeners.set(manifest.id, [...(settingsListeners.get(manifest.id) ?? []), fn])
          },
          route: (method: 'get' | 'post', sub: string, handler: RequestHandler, options?: { session?: boolean }) => {
            // (the JSON body is read here, not by the server: up to 1 MB behind the session - the list of the NFC tags an extension
            // takes in is more than the 100 kB of the default -, the default for what is reached without a login)
            const chain: RequestHandler[] = options?.session ? [requireSession, ...(method === 'post' ? [requireCsrf] : []), largeJson, guarded(handler)] : [defaultJson, guarded(handler)]
            router[method](sub, ...chain)
          },
        })
        routers.set(manifest.id, router)
        console.log(`${new Date().toLocaleString()}: [Extension ${manifest.id}] ${manifest.version} API part started`)
      } catch (error) {
        console.warn(`${new Date().toLocaleString()}: [Extension ${manifest.id}] API part not started: ${error}`)
        await switchOffWithProblem(manifest.id, makeProblem('api_failed', error instanceof Error ? error.message : String(error))).catch(() => undefined)
        off.push(manifest.id)
      }
    }
    // (once at every start: the start without the DSI display has to fit this box - a DSI display plugged in, a backup - headless.ts)
    await restoreKioskStart(deps).catch((error) => console.warn(`${new Date().toLocaleString()}: [Extensions] ${error}`))
    // (the player may have loaded the part of one switched off here before the check was done: it keeps it until it starts again)
    const players: string[] = []
    for (const id of off) if ((await setUpBy(id)).player) players.push(id)
    if (players.length > 0) {
      console.log(`${new Date().toLocaleString()}: [Extensions] the player starts again without ${players.join(', ')}`)
      restartPlayer()
    }
  })()
}

// (kept for the tests: the checks above need no box)
export const _forTests = {
  packageFiles,
  readFileSync,
  setUpBy,
  changeState,
  /** Runs an install (of a package already in hand) as the route does and returns the job as it ended. */
  install: async (id: string, deps: ExtensionDeps, pkg: Package): Promise<Job> => {
    jobs.set(id, { running: true, action: 'install', step: 'start' })
    await installExtension(id, deps, pkg)
    return jobs.get(id) as Job
  },
}
