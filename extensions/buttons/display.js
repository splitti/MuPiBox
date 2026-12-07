// Buttons & GPIO Input on the display: a button whose action is "Album abspielen" was pressed - the API part says so (GET /pending, once),
// and the display starts the album the way a tap on a tile does (the player page, the tile times, the list of what was heard last).
// Nothing else of the display is touched.

export function activate(api) {
  let last = 0
  api.every(1000, async () => {
    const command = await api.fetchApi('/pending')
    if (!command || typeof command.seq !== 'number' || command.seq === last || !command.media) return
    last = command.seq
    api.player.open(command.media)
  })
}
