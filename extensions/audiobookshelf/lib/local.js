// A book of the server that lies on the box already (downloaded, or put there by hand): it plays from the card, not from the
// server (FA-017). It is found by the name of its folder below the audiobooks of the box: the same as the title, without
// regard to upper and lower case (as FA-026 compares).
const fs = require('node:fs')
const path = require('node:path')

// what the player of the box plays from a folder (spotify-control.js, localAudioPattern)
const AUDIO = /\.(mp3|flac|wav|wma|ogg|opus|m4a)$/i
const CATEGORY = 'audiobook'
const MAX_DEPTH = 5
const MAX_FOLDERS = 5000

/** A title as it is compared: Unicode-normalized, spaces collapsed, lower case. */
const sameName = (s) =>
  String(s ?? '')
    .normalize('NFC')
    .replace(/\s+/g, ' ')
    .trim()
    .toLocaleLowerCase()

/**
 * The folder of the box's audiobooks (below `mediaRoot`) whose name is `title` and that holds audio files: { rel, dir, files }
 * (`rel` as the box names it, "audiobook/Artist/Title"), or null. Links are not followed.
 */
async function findLocal(mediaRoot, title) {
  const want = sameName(title)
  if (!mediaRoot || !want) return null
  const top = path.join(mediaRoot, CATEGORY)
  let queue = [{ dir: top, rel: CATEGORY, depth: 0 }]
  let seen = 0
  while (queue.length && seen < MAX_FOLDERS) {
    const next = []
    for (const { dir, rel, depth } of queue) {
      seen++
      let entries
      try {
        entries = await fs.promises.readdir(dir, { withFileTypes: true })
      } catch {
        continue
      }
      for (const e of entries) {
        if (!e.isDirectory() || e.name.startsWith('.')) continue
        const sub = { dir: path.join(dir, e.name), rel: `${rel}/${e.name}`, depth: depth + 1 }
        if (sameName(e.name) === want) {
          const files = await audioFiles(sub.dir)
          if (files.length) return { rel: sub.rel, dir: sub.dir, files }
        }
        if (sub.depth < MAX_DEPTH) next.push(sub)
      }
    }
    queue = next
  }
  return null
}

async function audioFiles(dir) {
  try {
    return (await fs.promises.readdir(dir, { withFileTypes: true }))
      .filter((e) => e.isFile() && AUDIO.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
  } catch {
    return []
  }
}

/** Can the box play the files of the folder? Each must be there, readable and not empty (W-06: else no stream instead). */
async function playable(found) {
  for (const name of found.files) {
    try {
      const handle = await fs.promises.open(path.join(found.dir, name), 'r')
      try {
        const { bytesRead } = await handle.read(Buffer.alloc(16), 0, 16, 0)
        if (bytesRead < 16) return false
      } finally {
        await handle.close()
      }
    } catch {
      return false
    }
  }
  return true
}

module.exports = { findLocal, playable, sameName, AUDIO }
