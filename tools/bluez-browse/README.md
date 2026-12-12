# BlueZ: read the play queue of an Android phone

An Android phone (tested: Pixel 9 Pro) names player id 0 as its active player. BlueZ 5.82 does not browse a player with id 0
(`set_browsed_player()` in `profiles/audio/avrcp.c` returns on `!player->id`), so the interface `org.bluez.MediaFolder1`
(`ListItems`) never appears and the queue cannot be read. `avrcp-browse.patch` lets BlueZ browse it too.

`install.sh` builds BlueZ 5.82 with the patch and runs it instead of the system's `bluetoothd` (a systemd drop-in);
`install.sh --remove` undoes it. Not part of the normal installation: a system `bluetoothd` is replaced, and an update of the
`bluez` package does not touch it (the drop-in keeps the patched one running).
