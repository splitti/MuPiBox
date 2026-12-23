#!/usr/bin/env python3
"""NFC-Reader extension: the driver of the BLE reader (ESP32 + PN5180), run by the API part (api.js) like pn5180.py.

The Bluetooth part is the bridge service mupi-ble-nfc-bridge.py (run as root with --output socket). It hears the reader and
sends the events as JSON lines on /run/mupi-ble-nfc.sock; this driver passes them on to the extension on stdout, the same lines
as pn5180.py:

    {"event": "ready", "firmware": "", "product": "BLE reader"}
    {"event": "tag", "tech": "ISO14443A", "uid": "04A1B2C3D4E5F6"}
    {"event": "gone"}
    {"event": "error", "code": "no_device", "message": "..."}
"""

import argparse
import json
import signal
import socket
import sys

SOCKET_PATH = '/run/mupi-ble-nfc.sock'


def emit(obj):
    sys.stdout.write(json.dumps(obj) + '\n')
    sys.stdout.flush()


def main(argv=None):
    parser = argparse.ArgumentParser(description='BLE NFC reader (ESP32 + PN5180) for the MuPiBox')
    parser.add_argument('--socket', default=SOCKET_PATH, help='the socket of the bridge service')
    args = parser.parse_args(argv)
    stop = {'now': False}

    def on_signal(_signo, _frame):
        stop['now'] = True

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)
    emit({'event': 'starting'})
    sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        sock.connect(args.socket)
    except OSError as error:
        emit({'event': 'error', 'code': 'no_device', 'message': 'the BLE bridge is not running (%s): %s' % (args.socket, error)})
        return 2
    sock.settimeout(1.0)
    emit({'event': 'ready', 'firmware': '', 'product': 'BLE reader'})
    buffer = b''
    while not stop['now']:
        try:
            chunk = sock.recv(1024)
        except socket.timeout:
            continue
        except OSError:
            chunk = b''
        if not chunk:
            emit({'event': 'error', 'code': 'no_device', 'message': 'the BLE bridge closed the connection'})
            return 2
        buffer += chunk
        while b'\n' in buffer:
            line, buffer = buffer.split(b'\n', 1)
            try:
                event = json.loads(line)
            except ValueError:
                continue
            if event.get('event') in ('tag', 'gone'):
                emit(event)
    return 0


if __name__ == '__main__':
    sys.exit(main())
