// Interactive audio plays, the rules of the story (pure, no DOM, no network): which scene comes after which, the variables and the bells,
// what the ending page says. display.js drives the audio and draws; everything it has to decide is decided here, so the tests run anywhere.
// The model is the one of the ARD's "Hörspiel Abenteuer": a scene plays its audio, then the host speaks, the choices appear after
// `delay` seconds of the host's audio, a tap on a choice leads to the next scene, and an ending scene shows the ending page.

const OPERATORS = ['<=', '>=', '==', '=', '!=', '<', '>']

/** A number when the text is one, else the text as it is. */
function plain(value) {
  if (typeof value === 'number') return value
  const text = String(value ?? '').trim()
  if (/^[+-]?\d+(\.\d+)?$/.test(text)) return Number(text)
  if ((text.startsWith("'") && text.endsWith("'")) || (text.startsWith('"') && text.endsWith('"'))) return text.slice(1, -1)
  return text
}

/** `left operator right`; numbers are compared as numbers, anything else only for (in)equality. */
export function compare(left, operator, right) {
  const a = plain(left)
  const b = plain(right)
  if (operator === '=' || operator === '==') return String(a) === String(b)
  if (operator === '!=') return String(a) !== String(b)
  if (typeof a !== 'number' || typeof b !== 'number') return false
  if (operator === '<') return a < b
  if (operator === '<=') return a <= b
  if (operator === '>') return a > b
  if (operator === '>=') return a >= b
  return false
}

/** The value of a variable of a run; `bells` is the number of bells rung so far. */
export function variable(run, name) {
  return name === 'bells' ? run.bells.length : run.vars[name]
}

/** A fresh run of a play: its variables at their start values, no bell rung. */
export function newRun(play) {
  return { vars: { ...(play?.variables ?? {}) }, bells: [] }
}

/** What a saved position (or nothing) makes of a run: only plain values are taken over. */
export function runFrom(play, saved) {
  const run = newRun(play)
  if (saved && typeof saved === 'object') {
    for (const [key, value] of Object.entries(saved.vars ?? {})) if (key in run.vars) run.vars[key] = String(value)
    run.bells = [...new Set((saved.bells ?? []).map(Number).filter(Number.isInteger))]
  }
  return run
}

/** A scene is entered: it may set variables. */
export function enterScene(run, scene) {
  for (const set of scene?.setVariables ?? []) if (set?.key && set.key !== 'bells') run.vars[set.key] = String(set.value)
}

/** The scene's audio has reached `time`: has the bell of this scene to be counted now? Each scene counts once. */
export function ringBell(run, scene, time) {
  if (!scene?.bell?.enabled || !Number.isFinite(time) || time < Math.max(0, scene.bell.at ?? 0)) return false
  if (run.bells.includes(scene.id)) return false
  run.bells.push(scene.id)
  return true
}

/** The scene an automatic jump leads to (the first whose condition holds), or null. */
export function jumpTarget(scene, run) {
  for (const jump of scene?.autoJumps ?? []) {
    if (OPERATORS.includes(jump.operator) && compare(variable(run, jump.variable), jump.operator, jump.value)) return jump.target
  }
  return null
}

/**
 * What follows when a scene's audio (the scene's, then the host's) is over:
 *   jump    an automatic jump applies
 *   end     an ending scene: the ending page
 *   single  one way on: go there
 *   choices the player chooses (the choices may be on screen already)
 *   deadend nothing leads on: the choices of the scene before come back, the way just taken switched off
 */
export function nextAfterAudio(scene, play, run) {
  const target = jumpTarget(scene, run)
  if (target) return { kind: 'jump', id: target }
  if (play.endScenes.includes(scene.id)) return { kind: 'end' }
  if (scene.decisions.length === 1) return { kind: 'single', id: scene.decisions[0].id }
  if (scene.decisions.length >= 2) return { kind: 'choices' }
  return { kind: 'deadend' }
}

/** Are the choices of a scene to be shown at this second of the host's speech? */
export function choicesDue(scene, play, hostTime) {
  return scene.decisions.length >= 2 && !play.endScenes.includes(scene.id) && hostTime >= Math.max(0, scene.delay ?? 10)
}

/**
 * A scene that leads nowhere (no choice, no jump, not an ending) gives the choices of the scene before back, the way just taken switched
 * off: at the same second of the host's speech as a scene with choices would show them, not only when all the speech is over.
 */
export function backChoicesDue(scene, play, run, hostTime) {
  return (
    scene.decisions.length === 0 &&
    !play.endScenes.includes(scene.id) &&
    jumpTarget(scene, run) === null &&
    hostTime >= Math.max(0, scene.delay ?? 10)
  )
}

/** The buttons of the ending page: those whose condition holds (an action without a condition always shows). */
export function pickActions(play, run) {
  return play.endActions.filter((action) => !action.variable || compare(variable(run, action.variable), '==', action.value))
}

const DIRECTIVE = /^\{%\s*(if|elseif|else|endif)\b\s*(?:([a-zA-Z0-9_-]+)\s*(<=|>=|==|=|!=|<|>)\s*(['"]?[a-zA-Z0-9_-]+['"]?))?\s*%\}$/

/**
 * The ending text: paragraphs with `{% if bells < 3 %} … {% elseif … %} … {% else %} … {% endif %}` lines between them
 * (each directive is a paragraph of its own). `{count}` becomes the number of bells; `{bells}` stays for the page to draw as bells,
 * `{hr}` as a line.
 */
export function copyFor(paragraphs, run) {
  const out = []
  const stack = []
  const on = () => stack.every((entry) => entry.active)
  for (const raw of paragraphs ?? []) {
    const text = String(raw ?? '').trim()
    const found = DIRECTIVE.exec(text)
    if (!found) {
      if (text && on()) out.push(text.replaceAll('{count}', String(run.bells.length)))
      continue
    }
    const [, kind, name, operator, value] = found
    const holds = () => compare(variable(run, name), operator, value)
    if (kind === 'if') {
      const parent = on()
      const cond = parent && holds()
      stack.push({ parent, taken: cond, active: cond })
    } else if (kind === 'elseif' && stack.length) {
      const top = stack[stack.length - 1]
      const cond = top.parent && !top.taken && holds()
      top.active = cond
      top.taken = top.taken || cond
    } else if (kind === 'else' && stack.length) {
      const top = stack[stack.length - 1]
      top.active = top.parent && !top.taken
      top.taken = true
    } else if (kind === 'endif') {
      stack.pop()
    }
  }
  return out
}

/** The subtitle line spoken at `time`, or null. */
export function lineAt(lines, time) {
  if (!Array.isArray(lines) || !Number.isFinite(time)) return null
  return lines.find((line) => time >= line.start && time < line.end) ?? null
}

/**
 * The picture of a scene at `time`. One picture is shown all along. With several, each has its own `timecode` (seconds) or, without
 * them, the pictures share the scene's length evenly (when it is known).
 */
export function visualAt(visuals, time, duration) {
  if (!Array.isArray(visuals) || visuals.length === 0) return null
  if (visuals.length === 1) return visuals[0]
  const timed = visuals.every((v) => Number.isFinite(v.timecode))
  let index = 0
  if (timed) {
    for (let i = 0; i < visuals.length; i++) if (time >= visuals[i].timecode) index = i
  } else if (Number.isFinite(duration) && duration > 0) {
    index = Math.min(visuals.length - 1, Math.floor((time / duration) * visuals.length))
  }
  return visuals[index]
}

/** What the page keeps of a position to save: where, how far, and what has been decided so far. */
export function snapshot(play, sceneId, phase, time, run) {
  return {
    play: play.slug,
    scene: sceneId,
    phase: phase === 'host' ? 'host' : 'scene',
    t: Number.isFinite(time) && time > 0 ? Math.round(time * 10) / 10 : 0,
    bells: [...run.bells],
    vars: { ...run.vars },
  }
}

/**
 * Where a picture that covers the page is placed so that the point the scene asks for (`x`, `y`: percent of the picture's width and height
 * from its centre, at most 49.5) sits in the middle of the page, as far as the cover allows. Returns the CSS background position in percent.
 */
export function coverPosition(visual, picture, page) {
  const clampPoint = (v) => 0.5 + Math.max(-0.495, Math.min(0.495, (Number(v) || 0) / 100))
  const scale = Math.max(page.w / picture.w, page.h / picture.h)
  const axis = (point, size, room) => {
    const over = size * scale - room
    if (!(over > 0.5)) return 50
    return Math.max(0, Math.min(1, (room / 2 - point * size * scale) / -over)) * 100
  }
  return { x: axis(clampPoint(visual.x), picture.w, page.w), y: axis(clampPoint(visual.y), picture.h, page.h) }
}
