"""python -m unittest discover -s extensions/remote/test -p "test_*.py"  (the choice of devices of keys.py, without a device)"""
import importlib.util
import os
import struct
import sys
import types
import unittest

if "fcntl" not in sys.modules:
    try:
        import fcntl  # noqa: F401
    except ImportError:  # a test on a system without it (Windows): the module is only used when a device is taken
        sys.modules["fcntl"] = types.ModuleType("fcntl")

HERE = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("keys", os.path.join(HERE, "..", "keys.py"))
keys = importlib.util.module_from_spec(spec)
spec.loader.exec_module(keys)


def caps_text(codes):
    """The sysfs line of capabilities/key for these key codes: words as wide as a long, the highest first."""
    width = struct.calcsize("l") * 8
    bits = 0
    for code in codes:
        bits |= 1 << code
    count = max(codes) // width + 1
    return " ".join(format((bits >> (i * width)) & ((1 << width) - 1), "x") for i in range(count - 1, -1, -1))


REMOTE = (114, 115, 163, 164, 165)


class KeyBits(unittest.TestCase):
    def test_round_trip(self):
        self.assertEqual(keys.key_bits(caps_text(REMOTE)), set(REMOTE))
        self.assertEqual(keys.key_bits(caps_text([1, 30, 200])), {1, 30, 200})

    def test_bad_text(self):
        self.assertEqual(keys.key_bits(""), set())
        self.assertEqual(keys.key_bits("zz 1"), set())


class Wanted(unittest.TestCase):
    def info(self, name="C10", bus=5, codes=REMOTE):
        return {"name": name, "bus": bus, "keys": keys.key_bits(caps_text(codes))}

    def test_a_bluetooth_remote_is_taken(self):
        self.assertTrue(keys.wanted(self.info(), ""))

    def test_a_keyboard_is_not_taken_without_its_name(self):
        keyboard = self.info("BT Keyboard", codes=REMOTE + (30,))
        self.assertFalse(keys.wanted(keyboard, ""))
        self.assertTrue(keys.wanted(keyboard, "keyboard"))

    def test_only_bluetooth(self):
        self.assertFalse(keys.wanted(self.info(bus=3), ""))
        self.assertFalse(keys.wanted(self.info(bus=3), "c10"))

    def test_name_part_is_a_part_in_lower_case(self):
        self.assertTrue(keys.wanted(self.info(), "c1"))
        self.assertFalse(keys.wanted(self.info(), "zzz"))

    def test_device_without_media_keys(self):
        self.assertFalse(keys.wanted(self.info(codes=(1, 2)), ""))
        self.assertFalse(keys.wanted(None, ""))


if __name__ == "__main__":
    unittest.main()
