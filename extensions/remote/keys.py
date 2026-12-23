#!/usr/bin/env python3
"""Bluetooth remote control: reads the keys of the remotes that are connected and reports them as JSON lines on stdout.

One line per report:
  {"event": "ready"}                                  started, looking for devices
  {"event": "device", "state": "open", "name": ...}   a remote was found and taken for this program
  {"event": "device", "state": "gone", "name": ...}   it is away (switched off, out of reach)
  {"event": "key", "code": 164, "value": 1, "name": "C10"}   value 1 = pressed, 2 = held (repeat), 0 = let go
  {"event": "error", "code": "..."}                   something that stops it

Which devices are taken: Bluetooth input devices (bus type 5) that have media keys (play/pause, volume, next, previous) and no letter
keys - a remote control, not a keyboard. A name given on the command line (--name) takes the Bluetooth device with that name (a part
of it, upper or lower case) in any case. The device is taken for this program alone (EVIOCGRAB), so the keys do not reach the
browser of the display.

Needs no package: only the input device files, which the rule of the extension opens for the user of the box.
"""
import fcntl
import glob
import json
import os
import select
import struct
import sys
import time

EVIOCGRAB = 0x40044590
EV_KEY = 1
BT_BUS = 0x0005
KEY_A = 30
# the keys a remote has: volume down/up, next, play/pause, previous, stop, play, pause, fast forward, rewind
MEDIA_KEYS = (114, 115, 163, 164, 165, 166, 200, 201, 207, 208, 168)
EVENT = struct.Struct("llHHi")
RESCAN_SECONDS = 2.0


def say(**fields):
    sys.stdout.write(json.dumps(fields) + "\n")
    sys.stdout.flush()


def read_text(path):
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as handle:
            return handle.read().strip()
    except OSError:
        return ""


def key_bits(text):
    """The sysfs capabilities line ("1000000000 ... ") as a set of key codes. The words are as wide as a long of this system."""
    width = struct.calcsize("l") * 8
    bits = set()
    words = text.split()
    for index, word in enumerate(reversed(words)):
        try:
            value = int(word, 16)
        except ValueError:
            return set()
        for bit in range(width):
            if value >> bit & 1:
                bits.add(index * width + bit)
    return bits


def describe(event_name):
    """{name, bus, keys} of /sys/class/input/<event_name>, or None when it is not readable."""
    base = "/sys/class/input/%s/device" % event_name
    name = read_text(base + "/name")
    bus = read_text(base + "/id/bustype")
    if not name and not bus:
        return None
    try:
        bus_number = int(bus, 16)
    except ValueError:
        bus_number = -1
    return {"name": name, "bus": bus_number, "keys": key_bits(read_text(base + "/capabilities/key"))}


def wanted(info, name_part):
    if info is None or info["bus"] != BT_BUS:
        return False
    if name_part:
        return name_part in info["name"].lower()
    keys = info["keys"]
    return KEY_A not in keys and any(code in keys for code in MEDIA_KEYS)


def main():
    name_part = ""
    if "--name" in sys.argv:
        at = sys.argv.index("--name")
        name_part = (sys.argv[at + 1] if at + 1 < len(sys.argv) else "").strip().lower()
    open_devices = {}  # path -> {file, name}
    say(event="ready")
    last_scan = 0.0
    while True:
        now = time.time()
        if now - last_scan >= RESCAN_SECONDS:
            last_scan = now
            present = set()
            for path in sorted(glob.glob("/dev/input/event[0-9]*")):
                present.add(path)
                if path in open_devices:
                    continue
                info = describe(os.path.basename(path))
                if not wanted(info, name_part):
                    continue
                try:
                    handle = open(path, "rb", buffering=0)
                except OSError:
                    # (the rule of the extension has not opened it yet, or it went away again)
                    continue
                try:
                    os.set_blocking(handle.fileno(), False)
                    fcntl.ioctl(handle, EVIOCGRAB, 1)
                except OSError:
                    handle.close()
                    continue
                open_devices[path] = {"file": handle, "name": info["name"]}
                say(event="device", state="open", name=info["name"])
            for path in [p for p in open_devices if p not in present]:
                gone = open_devices.pop(path)
                gone["file"].close()
                say(event="device", state="gone", name=gone["name"])
        if not open_devices:
            time.sleep(0.5)
            continue
        files = {entry["file"]: path for path, entry in open_devices.items()}
        try:
            ready, _, _ = select.select(list(files), [], [], 0.5)
        except (OSError, ValueError):
            ready = []
        for handle in ready:
            path = files[handle]
            try:
                data = handle.read(EVENT.size * 16)
            except BlockingIOError:
                continue
            except OSError:
                data = b""
            if not data:
                gone = open_devices.pop(path, None)
                if gone:
                    gone["file"].close()
                    say(event="device", state="gone", name=gone["name"])
                continue
            for offset in range(0, len(data) - EVENT.size + 1, EVENT.size):
                _, _, kind, code, value = EVENT.unpack_from(data, offset)
                if kind == EV_KEY:
                    say(event="key", code=code, value=value, name=open_devices[path]["name"] if path in open_devices else "")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
    except Exception as error:  # a program of the box must say why it ends
        say(event="error", code=str(error)[:120])
        sys.exit(1)
