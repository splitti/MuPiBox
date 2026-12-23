#!/usr/bin/env python3
"""MuPiBox: bridge from the BLE NFC reader (ESP32 + PN5180) to a virtual USB keyboard.

The reader announces a tag as one signed, non-connectable BLE advertisement (manufacturer data, company id 0xFFFF). This
program listens for them with a raw HCI socket (no Python package needed), checks the signature (4 bytes of HMAC-SHA256
over the payload, key in /etc/mupi-ble-nfc.key) and types the UID plus Enter on a virtual keyboard made with /dev/uinput.
Two ways to hand the tags to the box (--output):
  keyboard  (default) a virtual USB keyboard "MuPi BLE NFC": the NFC extension reads it as "USB Reader 1". A tag is reported once
            when it is put on; taking it away is not known to the extension (the album plays on).
  socket    the tag events as JSON lines on /run/mupi-ble-nfc.sock, read by blereader.py (the driver of the reader type
            "BLE reader"): {"event":"tag",...} when a tag is put on and {"event":"gone"} when it is taken away, so the extension
            can pause or stop ("On removal"). Needs the reader in presence mode (PRESENCE_MODE 1 in config.h).

Payload (after the company id): version(1)=1 | seq(2, LE) | battery %(1) | uidLen<<4 | flags (1) | uid | mac(4)
flags: bits 0-1 tech (1 = ISO 14443 A, 2 = ISO 15693), bit 2 = the tag was taken away, bit 3 = presence mode

Run as root (uinput and the raw HCI socket need it): systemd unit mupi-ble-nfc-bridge.service.
    --selftest   check the payload code without Bluetooth (runs anywhere)
"""

import argparse
import hashlib
import hmac
import json
import os
import select
import struct
import sys
import time

KEY_FILE = '/etc/mupi-ble-nfc.key'
STATUS_FILE = '/run/mupi-ble-nfc.json'
SOCKET_PATH = '/run/mupi-ble-nfc.sock'
SOCKET_GROUP = 'gpio'
HEARTBEAT_MS = 10000  # as in config.h of the reader: without news for 2.5 times this a tag in presence mode counts as gone
FLAG_GONE = 0x04
FLAG_PRESENCE = 0x08
DEVICE_NAME = 'MuPi BLE NFC'
COMPANY_ID = b'\xff\xff'
VERSION = 1
# The key codes the NFC extension reads (extensions/nfc/usbreader.py): digits and A to F, Enter.
KEYCODES = {'1': 2, '2': 3, '3': 4, '4': 5, '5': 6, '6': 7, '7': 8, '8': 9, '9': 10, '0': 11,
            'A': 30, 'B': 48, 'C': 46, 'D': 32, 'E': 18, 'F': 33, '\n': 28}
UI_SET_EVBIT = 0x40045564
UI_SET_KEYBIT = 0x40045565
UI_DEV_SETUP = 0x405C5503
UI_DEV_CREATE = 0x5501
UI_DEV_DESTROY = 0x5502
EV_SYN = 0
EV_KEY = 1


def log(text):
    sys.stdout.write('%s\n' % text)
    sys.stdout.flush()


def make_mac(key, body):
    return hmac.new(key, body, hashlib.sha256).digest()[:4]


def parse_payload(payload, key):
    """The manufacturer data after the company id -> (seq, battery, tech, uid_hex), or None when it is not ours or the
    signature is wrong."""
    if len(payload) < 5 + 4 + 1 or payload[0] != VERSION:
        return None
    seq, battery, tl = struct.unpack('<HBB', payload[1:5])
    uid_len = tl >> 4
    if uid_len < 1 or uid_len > 10 or len(payload) != 5 + uid_len + 4:
        return None
    body, mac = payload[:-4], payload[-4:]
    if not hmac.compare_digest(make_mac(key, body), mac):
        return None
    return seq, battery, tl & 0x0F, payload[5:5 + uid_len].hex().upper()


class Tracker:
    """What the box is told. Turns the announcements (seq, flags, uid) into the events of a reader: `feed` and `tick` return
    a list of ('tag', uid, tech) and ('gone',)."""

    def __init__(self, timeout=HEARTBEAT_MS * 2.5 / 1000):
        self.timeout = timeout
        self.uid = None
        self.presence = False
        self.seen = 0.0

    def feed(self, uid, flags, now):
        presence = bool(flags & FLAG_PRESENCE)
        tech = flags & 0x03
        if flags & FLAG_GONE:
            if self.uid == uid:
                self.uid = None
                return [('gone',)]
            return []
        if self.uid == uid and presence:  # a sign of life of the tag that lies there
            self.seen = now
            return []
        events = []
        if self.uid == uid:  # one-shot: the same tag was put on again (its removal was not reported)
            events.append(('gone',))
        events.append(('tag', uid, tech))
        self.uid, self.presence, self.seen = uid, presence, now
        return events

    def tick(self, now):
        if self.uid and self.presence and now - self.seen > self.timeout:
            self.uid = None
            return [('gone',)]
        return []


def manufacturer_data(adv):
    """The manufacturer data of an advertisement (its AD structures), without the company id; None if it is not ours."""
    i = 0
    while i + 1 < len(adv):
        length = adv[i]
        if length == 0:
            break
        kind = adv[i + 1]
        value = adv[i + 2:i + 1 + length]
        if kind == 0xFF and value[:2] == COMPANY_ID:
            return value[2:]
        i += 1 + length
    return None


def parse_events(packet):
    """An HCI packet -> the advertising data of every report in it (LE Advertising Report), [] for anything else."""
    if len(packet) < 5 or packet[0] != 0x04 or packet[1] != 0x3E or packet[3] != 0x02:
        return []
    out = []
    count, pos = packet[4], 5
    for _ in range(count):
        if pos + 9 > len(packet):
            break
        dlen = packet[pos + 8]
        out.append(bytes(packet[pos + 9:pos + 9 + dlen]))
        pos += 10 + dlen  # event type, address type, address (6), length, data, rssi
    return out


class VirtualKeyboard:
    def __init__(self, name):
        import fcntl
        self.fcntl = fcntl
        self.fd = os.open('/dev/uinput', os.O_WRONLY | os.O_NONBLOCK)
        fcntl.ioctl(self.fd, UI_SET_EVBIT, EV_KEY)
        for code in sorted(set(KEYCODES.values())):
            fcntl.ioctl(self.fd, UI_SET_KEYBIT, code)
        # bus 3 (USB): the extension takes it for a USB keyboard; vendor id 0x1209 is the open "test" vendor
        fcntl.ioctl(self.fd, UI_DEV_SETUP, struct.pack('=HHHH80sI', 0x03, 0x1209, 0x4D50, 1, name.encode(), 0))
        fcntl.ioctl(self.fd, UI_DEV_CREATE)
        time.sleep(0.5)  # the node /dev/input/eventN and the udev rule need a moment

    def _event(self, kind, code, value):
        now = time.time()
        os.write(self.fd, struct.pack('llHHi', int(now), int((now % 1) * 1000000), kind, code, value))

    def type_text(self, text):
        for char in text:
            code = KEYCODES.get(char)
            if code is None:
                continue
            self._event(EV_KEY, code, 1)
            self._event(EV_SYN, 0, 0)
            self._event(EV_KEY, code, 0)
            self._event(EV_SYN, 0, 0)
            time.sleep(0.004)

    def close(self):
        try:
            self.fcntl.ioctl(self.fd, UI_DEV_DESTROY)
        finally:
            os.close(self.fd)


class Scanner:
    """LE scan with a raw HCI socket (like `hcitool lescan`), a duty cycle of 50 ms in 100 ms: the reader announces every 50 ms
    for 0.6 to 1.5 s (that is many tries), and the radio stays half free for a Bluetooth speaker."""

    def __init__(self, device=0):
        import socket
        self.socket = socket
        self.sock = socket.socket(socket.AF_BLUETOOTH, socket.SOCK_RAW, socket.BTPROTO_HCI)
        self.sock.bind((device,))
        # struct hci_filter: only events, only Command Complete (0x0E), Command Status (0x0F) and LE Meta (0x3E)
        flt = struct.pack('<IIIHxx', 1 << 4, (1 << 0x0E) | (1 << 0x0F), 1 << (0x3E - 32), 0)
        self.sock.setsockopt(0, 2, flt)  # SOL_HCI, HCI_FILTER

    def command(self, ocf, params=b''):
        opcode = (0x08 << 10) | ocf
        self.sock.send(struct.pack('<BHB', 0x01, opcode, len(params)) + params)

    def start(self):
        self.command(0x000C, struct.pack('<BB', 0, 0))                         # scan off (it may be on)
        self.command(0x000B, struct.pack('<BHHBB', 0, 0x00A0, 0x0050, 0, 0))   # passive, 100 ms / 50 ms
        self.command(0x000C, struct.pack('<BB', 1, 0))                         # scan on, no duplicate filter

    def fileno(self):
        return self.sock.fileno()

    def read(self):
        """The advertising data of every report in the next packet."""
        return parse_events(self.sock.recv(300))

    def stop(self):
        try:
            self.command(0x000C, struct.pack('<BB', 0, 0))
        finally:
            self.sock.close()


class EventSocket:
    """The tag events as JSON lines for the driver of the extension (blereader.py), on a Unix socket for the group of the box's user."""

    def __init__(self, path):
        import socket
        self.socket = socket
        self.path = path
        try:
            os.unlink(path)
        except FileNotFoundError:
            pass
        self.server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        self.server.bind(path)
        try:
            import grp
            os.chown(path, 0, grp.getgrnam(SOCKET_GROUP).gr_gid)
        except (KeyError, OSError, ImportError):
            pass
        os.chmod(path, 0o660)
        self.server.listen(4)
        self.server.setblocking(False)
        self.clients = []
        self.last = None  # the tag that lies on the reader now: a driver that connects later hears of it

    def sockets(self):
        return [self.server] + self.clients

    def accept(self):
        client, _ = self.server.accept()
        client.setblocking(False)
        self.clients.append(client)
        if self.last:
            self.send_to(client, self.last)

    def send_to(self, client, event):
        try:
            client.send((json.dumps(event) + '\n').encode())
        except OSError:
            self.drop(client)

    def drop(self, client):
        if client in self.clients:
            self.clients.remove(client)
        try:
            client.close()
        except OSError:
            pass

    def drain(self, client):
        """A driver says nothing; what it sends is thrown away, and a closed connection is noticed."""
        try:
            if not client.recv(256):
                self.drop(client)
        except BlockingIOError:
            pass
        except OSError:
            self.drop(client)

    def emit(self, event):
        self.last = event if event.get('event') == 'tag' else None
        for client in list(self.clients):
            self.send_to(client, event)

    def close(self):
        for client in list(self.clients):
            self.drop(client)
        self.server.close()
        try:
            os.unlink(self.path)
        except OSError:
            pass


def load_key(path):
    with open(path, 'rb') as handle:
        key = handle.read().strip()
    if not key:
        raise SystemExit('%s is empty' % path)
    return key


def selftest():
    key = b'test-key'
    uid = bytes.fromhex('04A1B2C3D4E5F6')
    body = struct.pack('<BHBB', VERSION, 513, 87, (len(uid) << 4) | 1) + uid
    payload = body + make_mac(key, body)
    assert parse_payload(payload, key) == (513, 87, 1, '04A1B2C3D4E5F6')
    assert parse_payload(payload, b'other-key') is None
    assert parse_payload(payload[:-1] + b'\x00', key) is None
    assert parse_payload(payload[:-2], key) is None
    adv = bytes([2, 1, 6, len(payload) + 3, 0xFF]) + COMPANY_ID + payload
    assert manufacturer_data(adv) == payload
    assert manufacturer_data(bytes([2, 1, 6])) is None
    packet = bytes([0x04, 0x3E, 0, 0x02, 1, 3, 0] + [1, 2, 3, 4, 5, 6] + [len(adv)]) + adv + bytes([0xC8])
    assert parse_events(packet) == [adv]
    t = Tracker(timeout=25)
    assert t.feed('AA', FLAG_PRESENCE | 1, 0) == [('tag', 'AA', 1)]
    assert t.feed('AA', FLAG_PRESENCE | 1, 10) == []                       # sign of life
    assert t.tick(20) == [] and t.tick(40) == [('gone',)] and t.tick(41) == []   # no news for too long
    assert t.feed('AA', FLAG_PRESENCE | 1, 50) == [('tag', 'AA', 1)]
    assert t.feed('AA', FLAG_PRESENCE | FLAG_GONE | 1, 51) == [('gone',)]
    assert t.feed('AA', FLAG_PRESENCE | FLAG_GONE | 1, 52) == []
    assert t.feed('BB', 2, 60) == [('tag', 'BB', 2)]                       # one-shot: no removal, no timeout
    assert t.tick(1000) == []
    assert t.feed('BB', 2, 1001) == [('gone',), ('tag', 'BB', 2)]          # the same tag put on again
    log('selftest ok')
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description='BLE NFC reader -> virtual keyboard or event socket')
    parser.add_argument('--key-file', default=KEY_FILE)
    parser.add_argument('--hci', type=int, default=0, help='the Bluetooth adapter (hci0)')
    parser.add_argument('--output', choices=('keyboard', 'socket'), default='keyboard')
    parser.add_argument('--selftest', action='store_true')
    args = parser.parse_args(argv)
    if args.selftest:
        return selftest()

    key = load_key(args.key_file)
    keyboard = VirtualKeyboard(DEVICE_NAME) if args.output == 'keyboard' else None
    events = EventSocket(SOCKET_PATH) if args.output == 'socket' else None
    scanner = Scanner(args.hci)
    scanner.start()
    log('listening for the reader, output: %s' % args.output)
    seen = []  # the last counters: every announcement is heard many times
    tracker = Tracker()
    last_scan_start = time.monotonic()
    try:
        while True:
            watched = [scanner] + (events.sockets() if events else [])
            ready, _, _ = select.select(watched, [], [], 1.0)
            now = time.monotonic()
            if now - last_scan_start > 30:  # (something else may have switched the scan off)
                scanner.start()
                last_scan_start = now
            reports = []
            for item in ready:
                if item is scanner:
                    reports += scanner.read()
                elif item is events.server:
                    events.accept()
                else:
                    events.drain(item)
            out = []
            for adv in reports:
                data = manufacturer_data(adv)
                tag = parse_payload(data, key) if data is not None else None
                if tag is None:
                    continue
                seq, battery, flags, uid = tag
                if seq in seen:
                    continue
                seen = (seen + [seq])[-16:]
                log('%s %s (flags %d) battery %d %%' % ('gone' if flags & FLAG_GONE else 'tag', uid, flags, battery))
                try:
                    with open(STATUS_FILE, 'w', encoding='utf8') as handle:
                        json.dump({'battery': battery, 'uid': uid, 'time': int(time.time())}, handle)
                except OSError:
                    pass
                out += tracker.feed(uid, flags, now)
            out += tracker.tick(now)
            for event in out:
                if event[0] == 'gone':
                    if events:
                        events.emit({'event': 'gone'})
                elif keyboard:
                    keyboard.type_text(event[1].rjust(8, '0') + '\n')
                else:
                    tech = {1: 'ISO14443A', 2: 'ISO15693'}.get(event[2], 'ISO14443A')
                    events.emit({'event': 'tag', 'tech': tech, 'uid': event[1]})
    finally:
        scanner.stop()
        if keyboard:
            keyboard.close()
        if events:
            events.close()
    return 0


if __name__ == '__main__':
    sys.exit(main())
