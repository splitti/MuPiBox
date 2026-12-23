import io
import json
import os
import socket
import sys
import tempfile
import threading
import unittest
from contextlib import redirect_stdout

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))
import blereader  # noqa: E402


class BleReaderTest(unittest.TestCase):
    def run_driver(self, path):
        out = io.StringIO()
        with redirect_stdout(out):
            code = blereader.main(['--socket', path])
        return code, [json.loads(line) for line in out.getvalue().splitlines()]

    @unittest.skipUnless(hasattr(socket, 'AF_UNIX'), 'no Unix sockets')
    def test_no_bridge_is_an_error_the_extension_can_show(self):
        code, events = self.run_driver(os.path.join(tempfile.mkdtemp(), 'none.sock'))
        self.assertEqual(code, 2)
        self.assertEqual(events[0], {'event': 'starting'})
        self.assertEqual(events[-1]['event'], 'error')
        self.assertEqual(events[-1]['code'], 'no_device')

    @unittest.skipUnless(hasattr(socket, 'AF_UNIX'), 'no Unix sockets')
    def test_passes_tag_and_gone_on_and_ends_when_the_bridge_closes(self):
        path = os.path.join(tempfile.mkdtemp(), 'bridge.sock')
        server = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        server.bind(path)
        server.listen(1)

        def bridge():
            client, _ = server.accept()
            client.sendall(b'{"event": "tag", "tech": "ISO14443A", "uid": "04A1B2C3D4E5F6"}\n')
            client.sendall(b'not json\n{"event": "other"}\n{"event": "gone"}\n')
            client.close()

        thread = threading.Thread(target=bridge)
        thread.start()
        code, events = self.run_driver(path)
        thread.join()
        server.close()
        self.assertEqual(code, 2)
        self.assertEqual([e['event'] for e in events], ['starting', 'ready', 'tag', 'gone', 'error'])
        self.assertEqual(events[2]['uid'], '04A1B2C3D4E5F6')
        self.assertEqual(events[1]['product'], 'BLE reader')


if __name__ == '__main__':
    unittest.main()
