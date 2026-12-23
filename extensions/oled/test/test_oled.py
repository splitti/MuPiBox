"""Tests of the OLED driver and the screens - no display and no I2C bus needed: the chip is a list of what was written to it."""
import json
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..'))

from PIL import Image, ImageChops  # noqa: E402

import oled  # noqa: E402
import render  # noqa: E402


class FakeBus:
    def __init__(self, fail=None):
        self.writes = []
        self.fail = fail

    def write(self, data):
        if self.fail:
            raise self.fail
        self.writes.append(list(data))

    def commands(self):
        return [w for w in self.writes if w[0] == 0x00]

    def data(self):
        return [w for w in self.writes if w[0] == 0x40]


def lit(image, box):
    return sum(1 for x in range(box[0], box[2]) for y in range(box[1], box[3]) if image.getpixel((x, y)))


SELECT = {'view': 'select', 'playing': True, 'title': 'Das Geheimnis der Mumie', 'volume': 35, 'wifi': 3, 'pick': {'title': 'Das Geheimnis der Mumie und ein ganz langer Name', 'artist': 'Die drei ??? Kids', 'index': 2, 'count': 12}}
PLAY = {'view': 'play', 'mode': 'full', 'playing': True, 'album': 'Die drei ??? Kids', 'artist': 'Ulf Blanck', 'title': 'Das Geheimnis der Mumie', 'track': 3, 'tracks': 12, 'elapsed': 75, 'duration': 300, 'volume': 35, 'wifi': 3}


class DisplayTest(unittest.TestCase):
    def test_pack_makes_pages_of_eight_rows(self):
        display = oled.Display(FakeBus(), 'ssd1306', 128, 64)
        image = Image.new('1', (128, 64), 0)
        image.putpixel((3, 9), 1)  # page 1, row 1 of it
        image.putpixel((127, 63), 1)  # page 7, row 7
        data = display.pack(image)
        self.assertEqual(len(data), 1024)
        self.assertEqual(data[128 + 3], 0b10)
        self.assertEqual(data[7 * 128 + 127], 0b10000000)
        self.assertEqual(sum(1 for b in data if b), 2)

    def test_rotate_turns_the_picture_by_180_degrees(self):
        image = Image.new('1', (128, 64), 0)
        image.putpixel((0, 0), 1)
        data = oled.Display(FakeBus(), 'ssd1306', 128, 64, rotate=True).pack(image)
        self.assertEqual(data[7 * 128 + 127], 0b10000000)

    def test_a_ssd1306_starts_with_the_multiplex_of_its_height(self):
        for height, mux, com in ((64, 0x3F, 0x12), (32, 0x1F, 0x02)):
            bus = FakeBus()
            oled.Display(bus, 'ssd1306', 128, height, contrast=99)
            first = bus.commands()[0]
            self.assertEqual(first[1], 0xAE, 'off while it is set up')
            self.assertEqual(first[first.index(0xA8) + 1], mux)
            self.assertEqual(first[first.index(0xDA) + 1], com)
            self.assertEqual(first[first.index(0x81) + 1], 99)
            self.assertEqual(bus.commands()[-1], [0x00, 0xAF], 'then on')

    def test_a_ssd1309_has_no_pump_of_its_own_but_the_same_commands(self):
        bus = FakeBus()
        oled.Display(bus, 'ssd1309', 128, 64)
        self.assertIn(0x8D, bus.commands()[0])

    def test_a_ssd1306_is_drawn_in_one_go_in_horizontal_mode(self):
        bus = FakeBus()
        display = oled.Display(bus, 'ssd1306', 128, 64)
        bus.writes.clear()
        self.assertTrue(display.show(Image.new('1', (128, 64), 1)))
        self.assertEqual(bus.commands(), [[0x00, 0x21, 0, 127, 0x22, 0, 7]])
        self.assertEqual([len(w) for w in bus.data()], [129] * 8, 'one page (128 bytes and the control byte) at a time')

    def test_a_sh1106_is_drawn_page_by_page_from_column_2(self):
        bus = FakeBus()
        display = oled.Display(bus, 'sh1106', 128, 64)
        self.assertEqual(bus.commands()[0][bus.commands()[0].index(0xAD) + 1], 0x8B, 'its own charge pump')
        bus.writes.clear()
        display.show(Image.new('1', (128, 64), 1))
        self.assertEqual(bus.commands(), [[0x00, 0xB0 + p, 0x02, 0x10] for p in range(8)])

    def test_a_picture_that_is_shown_is_not_sent_again(self):
        bus = FakeBus()
        display = oled.Display(bus, 'ssd1306', 128, 32)
        image = Image.new('1', (128, 32), 0)
        self.assertTrue(display.show(image))
        count = len(bus.writes)
        self.assertFalse(display.show(image))
        self.assertEqual(len(bus.writes), count)
        image.putpixel((5, 5), 1)
        self.assertTrue(display.show(image))

    def test_off_and_on_again_draws_the_picture_anew(self):
        bus = FakeBus()
        display = oled.Display(bus, 'ssd1306', 128, 64)
        image = Image.new('1', (128, 64), 0)
        display.show(image)
        display.power(False)
        count = len(bus.writes)
        self.assertTrue(display.show(image), 'the RAM may be gone')
        self.assertGreater(len(bus.writes), count)

    def test_a_display_that_does_not_answer_is_named(self):
        with self.assertRaises(oled.DriverError) as caught:
            oled.Display(FakeBus(fail=OSError(121, 'Remote I/O error')), 'ssd1306', 128, 64)
        self.assertEqual(caught.exception.code, 'no_display')

    def test_a_size_or_controller_that_is_not_known_is_refused(self):
        with self.assertRaises(oled.DriverError):
            oled.Display(FakeBus(), 'ssd1306', 128, 48)
        with self.assertRaises(oled.DriverError):
            oled.Display(FakeBus(), 'ssd1327', 128, 64)

    def test_pack_is_the_same_as_reading_the_pixels_one_by_one(self):
        def by_pixel(image, rotate):
            if rotate:
                image = image.rotate(180)
            pixels = image.load()
            return bytes(sum(1 << bit for bit in range(8) if pixels[x, page * 8 + bit]) for page in range(image.height // 8) for x in range(image.width))
        for height in (64, 32):
            picture = render.Screens(128, height).render(PLAY, 0)
            for rotate in (False, True):
                self.assertEqual(oled.Display(FakeBus(), 'ssd1306', 128, height, rotate=rotate).pack(picture), by_pixel(picture, rotate), (height, rotate))

    def test_only_the_pages_that_changed_are_sent(self):
        image = Image.new('1', (128, 64), 0)
        for controller, window in (('ssd1306', [[0x00, 0x21, 0, 127, 0x22, 3, 3], [0x00, 0x21, 0, 127, 0x22, 6, 7]]), ('ssd1309', [[0x00, 0x21, 0, 127, 0x22, 3, 3], [0x00, 0x21, 0, 127, 0x22, 6, 7]]), ('sh1106', [[0x00, 0xB3, 0x02, 0x10], [0x00, 0xB6, 0x02, 0x10], [0x00, 0xB7, 0x02, 0x10]])):
            bus = FakeBus()
            display = oled.Display(bus, controller, 128, 64)
            display.show(image)
            bus.writes.clear()
            changed = image.copy()
            changed.putpixel((10, 25), 1)  # page 3
            changed.putpixel((20, 50), 1)  # page 6
            changed.putpixel((30, 60), 1)  # page 7
            self.assertTrue(display.show(changed))
            self.assertEqual(bus.commands(), window, controller)
            self.assertEqual(len(bus.data()), 3, controller)

    def test_a_display_that_wakes_gets_its_picture_before_it_goes_on(self):
        bus = FakeBus()
        display = oled.Display(bus, 'ssd1306', 128, 64)
        image = Image.new('1', (128, 64), 1)
        display.show(image)
        display.power(False)
        self.assertEqual(bus.writes[-1], [0x00, 0xAE])
        bus.writes.clear()
        self.assertTrue(display.show(image))
        self.assertEqual(len(bus.data()), 8, 'the whole picture again')
        self.assertEqual(bus.writes[-1], [0x00, 0xAF], 'on last')

    def test_the_end_switches_the_panel_off_and_says_good_bye_only_when_the_box_goes_down(self):
        screens = render.Screens(128, 64)
        for reason, stopping, bye, off in (('quit', True, False, False), ('quit-off', True, False, True), ('stop', False, False, True), ('stop', True, True, True), ('eof', True, False, True)):
            bus = FakeBus()
            display = oled.Display(bus, 'ssd1306', 128, 64)
            display.show(Image.new('1', (128, 64), 1))
            bus.writes.clear()
            slept = []
            oled.finish(display, screens, reason, stopping=lambda: stopping, sleep=slept.append)
            self.assertEqual(bool(bus.data()), bye, reason)
            self.assertEqual(bool(slept), bye, reason)
            self.assertEqual(bus.writes[-1:] == [[0x00, 0xAE]], off, reason)

    def test_the_power_off_picture_leaves_room_before_pm2_ends_the_driver(self):
        # (pm2 ends the server 1.6 s after its signal; measured: the driver is gone 0.2-0.3 s after it, plus drawing the picture)
        self.assertLessEqual(oled.BYE_SECONDS, 0.8)
        slept = []
        bus = FakeBus()
        display = oled.Display(bus, 'ssd1306', 128, 64)
        oled.finish(display, render.Screens(128, 64), 'stop', stopping=lambda: True, sleep=slept.append)
        self.assertEqual(slept, [oled.BYE_SECONDS])

    def test_systemd_tells_whether_the_box_goes_down(self):
        class Answer:
            def __init__(self, text):
                self.stdout = text

        self.assertTrue(oled.system_stopping(lambda *a, **k: Answer(b'stopping\n')))
        self.assertFalse(oled.system_stopping(lambda *a, **k: Answer(b'running\n')))
        self.assertFalse(oled.system_stopping(lambda *a, **k: Answer(b'degraded\n')))

        def missing(*_a, **_k):
            raise FileNotFoundError('systemctl')
        self.assertFalse(oled.system_stopping(missing))

    def test_contrast_is_kept_between_0_and_255(self):
        bus = FakeBus()
        display = oled.Display(bus, 'ssd1306', 128, 64)
        display.contrast(900)
        display.contrast(-4)
        self.assertEqual(bus.commands()[-2:], [[0x00, 0x81, 255], [0x00, 0x81, 0]])


@unittest.skipIf(os.name == 'nt', 'select() on a pipe: the box is Linux')
class LoopTest(unittest.TestCase):
    def test_the_loop_draws_what_it_is_told_and_ends_on_quit(self):
        bus = FakeBus()
        display = oled.Display(bus, 'ssd1306', 128, 64)
        screens = render.Screens(128, 64)
        r, w = os.pipe()
        os.write(w, (json.dumps({'cmd': 'state', 'state': PLAY}) + '\n' + json.dumps({'cmd': 'contrast', 'value': 40}) + '\n').encode())
        ticks = iter([0.0, 5.0, 6.0, 7.0])
        # (the boot picture first, then - once its time is over - the state)
        os.write(w, b'{"cmd": "quit"}\n')
        reason = oled.run(display, screens, stdin_fd=r, clock=lambda: next(ticks))
        os.close(r)
        os.close(w)
        self.assertEqual(reason, 'quit')
        self.assertIn([0x00, 0x81, 40], bus.commands())

    def test_quit_with_off_says_so(self):
        display = oled.Display(FakeBus(), 'ssd1306', 128, 64)
        r, w = os.pipe()
        os.write(w, b'{"cmd": "quit", "off": true}\n')
        ticks = iter(range(100))
        self.assertEqual(oled.run(display, render.Screens(128, 64), stdin_fd=r, clock=lambda: next(ticks)), 'quit-off')
        os.close(r)
        os.close(w)

    def test_the_view_off_switches_the_panel_off_and_draws_nothing(self):
        bus = FakeBus()
        display = oled.Display(bus, 'ssd1306', 128, 64)
        r, w = os.pipe()
        os.write(w, (json.dumps({'cmd': 'state', 'state': {'view': 'off'}}) + '\n').encode())
        ticks = iter([0.0, 5.0, 6.0, 7.0])
        rounds = iter([False, False, True])
        bus.writes.clear()
        self.assertEqual(oled.run(display, render.Screens(128, 64), stdin_fd=r, clock=lambda: next(ticks), stop=lambda: next(rounds)), 'stop')
        os.close(r)
        os.close(w)
        self.assertEqual(bus.data(), [], 'nothing drawn')
        self.assertEqual(bus.commands(), [[0x00, 0xAE]])
        self.assertFalse(display.is_on)

    def test_the_end_of_stdin_ends_the_loop(self):
        display = oled.Display(FakeBus(), 'ssd1306', 128, 64)
        r, w = os.pipe()
        os.close(w)
        ticks = iter(range(100))
        self.assertEqual(oled.run(display, render.Screens(128, 64), stdin_fd=r, clock=lambda: next(ticks)), 'eof')
        os.close(r)

    def test_a_line_that_is_not_json_is_skipped(self):
        commands, rest, eof = oled.read_commands(b'', _pipe_with(b'nonsense\n{"cmd": "quit"}\n{"cmd":'))
        self.assertEqual(commands, [{'cmd': 'quit'}])
        self.assertEqual(rest, b'{"cmd":')
        self.assertFalse(eof)


def _pipe_with(data):
    r, w = os.pipe()
    os.write(w, data)
    return r


class ScreensTest(unittest.TestCase):
    def setUp(self):
        self.s = render.Screens(128, 64)

    def test_clock_text(self):
        self.assertEqual(render.clock_text(67), '1:07')
        self.assertEqual(render.clock_text(3725), '62:05')
        self.assertEqual(render.clock_text(5999), '99:59')
        self.assertEqual(render.clock_text(6000), '>99:59')
        self.assertEqual(render.clock_text(36000), '>99:59')
        self.assertEqual(render.clock_text(None), '--:--')
        self.assertEqual(render.clock_text(-1), '--:--')

    def test_a_long_line_waits_scrolls_waits_and_starts_over(self):
        self.assertEqual(render.scroll_offset(100, 128, 5), 0, 'it fits')
        width, room = 400, 128
        self.assertEqual(render.scroll_offset(width, room, 0.5), 0, 'waits at the start')
        travel = width - room + render.SCROLL_GAP_PX
        run = travel / render.SCROLL_PX_PER_S
        self.assertGreater(render.scroll_offset(width, room, render.SCROLL_WAIT_S + run / 2), 0)
        self.assertEqual(render.scroll_offset(width, room, render.SCROLL_WAIT_S + run + 0.5), travel, 'waits at the end')
        self.assertEqual(render.scroll_offset(width, room, 2 * render.SCROLL_WAIT_S + run + 0.1), 0, 'and again')

    def test_every_screen_has_the_size_of_the_display(self):
        for height in (64, 32):
            screens = render.Screens(128, height)
            for state in ({'view': 'boot'}, {'view': 'bye'}, {'view': 'off'}, {'view': 'idle'}, {'view': 'idle', 'clock': True, 'time': '07:45', 'date': 'Mo 16.11.'}, {'view': 'info', 'ssid': 'Haus', 'ip': '192.168.1.5', 'version': '5.1.0', 'infoLeft': 0.4}, PLAY, {**PLAY, 'mode': 'mix'}, {**PLAY, 'mode': 'lite'}, {**PLAY, 'playing': False}, {'view': 'play', 'title': 'Kinderradio', 'stream': True}, {'view': 'play', 'overlay': 'volume', 'volume': 50}, SELECT, {**SELECT, 'artist': ''}, {'view': 'select'}):
                image = screens.render(state, 3.0)
                self.assertEqual(image.size, (128, height))
                self.assertEqual(image.mode, '1')

    def test_the_choice_of_the_knob_shows_the_name_and_the_place_in_the_list(self):
        for height in (64, 32):
            screens = render.Screens(128, height)
            image = screens.render(SELECT, 0)
            self.assertGreater(lit(image, (0, 0, 128, height)), 100)
            self.assertNotEqual(image.tobytes(), screens.render(PLAY, 0).tobytes(), 'not the picture of the player')
            moved = screens.render({**SELECT, 'pick': {**SELECT['pick'], 'title': 'Anderes Album', 'index': 3}}, 0)
            self.assertNotEqual(image.tobytes(), moved.tobytes())
        # (a name that is too long for the line scrolls, as the lines of the player do)
        self.s.render(SELECT, 0)
        self.assertTrue(self.s.scrolling)

    def test_the_boot_and_power_off_pictures_are_not_empty(self):
        self.assertGreater(lit(self.s.render({'view': 'boot'}, 0), (0, 0, 128, 64)), 100)
        self.assertGreater(lit(self.s.render({'view': 'bye'}, 0), (0, 0, 128, 64)), 50)
        self.assertEqual(lit(self.s.render({'view': 'off'}, 0), (0, 0, 128, 64)), 0)

    def test_the_progress_bar_grows_with_the_playing_time(self):
        a = self.s.render({**PLAY, 'mode': 'mix', 'elapsed': 30, 'duration': 300}, 0)
        b = self.s.render({**PLAY, 'mode': 'mix', 'elapsed': 240, 'duration': 300}, 0)
        self.assertLess(lit(a, (0, 0, 128, 2)), lit(b, (0, 0, 128, 2)))
        self.assertEqual(lit(b, (0, 0, 128, 2)), 2 * 102, '80 % of 128 pixels, two rows')

    def test_a_stream_has_no_end_and_so_no_bar_where_there_is_one(self):
        for mode in ('mix', 'lite'):
            image = self.s.render({'view': 'play', 'title': 'Kinderradio', 'stream': True, 'playing': True, 'mode': mode, 'elapsed': 12}, 0)
            self.assertEqual(lit(image, (0, 0, 128, 2)), 0, mode)

    def test_pause_says_so_in_the_bar(self):
        playing = self.s.render(PLAY, 0)
        paused = self.s.render({**PLAY, 'playing': False}, 0)
        self.assertNotEqual(playing.tobytes(), paused.tobytes())

    def test_the_modes_look_different(self):
        pics = {m: self.s.render({**PLAY, 'mode': m}, 0).tobytes() for m in ('full', 'mix', 'lite')}
        self.assertEqual(len(set(pics.values())), 3)

    def test_the_overlays_have_their_shapes(self):
        play = self.s.render({'view': 'play', 'overlay': 'play'}, 0)
        pause = self.s.render({'view': 'play', 'overlay': 'pause'}, 0)
        self.assertGreater(lit(play, (40, 10, 90, 54)), 100)
        self.assertGreater(lit(pause, (40, 10, 90, 54)), 100)
        self.assertEqual(lit(pause, (62, 10, 67, 54)), 0, 'the gap between the two bars')
        low = self.s.render({'view': 'play', 'overlay': 'volume', 'volume': 20}, 0)
        high = self.s.render({'view': 'play', 'overlay': 'volume', 'volume': 90}, 0)
        self.assertLess(lit(low, (44, 28, 114, 36)), lit(high, (44, 28, 114, 36)))
        mute = self.s.render({'view': 'play', 'overlay': 'mute', 'volume': 0}, 0)
        self.assertGreater(lit(mute, (40, 18, 64, 46)), 20, 'the cross')

    def test_a_long_title_scrolls_and_a_short_one_stays(self):
        long_state = {**PLAY, 'title': 'Das Geheimnis der Mumie und der sprechende Papagei vom Kapitän'}
        self.s.render(long_state, 0.0)
        self.assertTrue(self.s.scrolling)
        self.s.render(PLAY | {'title': 'Kurz', 'album': 'A', 'artist': 'B'}, 1.0)
        self.assertFalse(self.s.scrolling)

    def test_a_long_line_can_scroll_once_or_not_at_all(self):
        title = 'Das Geheimnis der Mumie und der sprechende Papagei vom Kapitän'
        state = {**PLAY, 'album': '', 'artist': '', 'title': title}
        width = self.s._canvas()[1].textlength(title, font=self.s.fonts.row)
        cycle = render.scroll_cycle(width, 128)
        # (the first reading starts the line at time 0)
        for mode in ('loop', 'once', 'off'):
            screens = render.Screens(128, 64)
            screens.render({**state, 'scroll': mode}, 0.0)
            self.assertEqual(screens.scrolling, mode != 'off', mode)
        once = render.Screens(128, 64)
        once.render({**state, 'scroll': 'once'}, 0.0)
        once.render({**state, 'scroll': 'once'}, cycle / 2)
        self.assertTrue(once.scrolling, 'on its way')
        after = once.render({**state, 'scroll': 'once'}, cycle + 0.1)
        self.assertFalse(once.scrolling, 'through once: it stays and the driver need not draw again')
        self.assertEqual(after.tobytes(), once.render({**state, 'scroll': 'once'}, cycle + 50).tobytes())
        loop = render.Screens(128, 64)
        loop.render({**state, 'scroll': 'loop'}, 0.0)
        loop.render({**state, 'scroll': 'loop'}, cycle + 0.1)
        self.assertTrue(loop.scrolling, 'loop goes on')
        off = render.Screens(128, 64).render({**state, 'scroll': 'off'}, 0.0)
        self.assertEqual(off.tobytes(), after.tobytes(), 'a line that does not move is cut the same way')
        self.assertGreater(lit(off, (0, 12, 128, 24)), 10)

    def test_a_scrolling_line_moves_but_keeps_to_its_row(self):
        long_state = {**PLAY, 'album': '', 'artist': '', 'title': 'Das Geheimnis der Mumie und der sprechende Papagei vom Kapitän'}
        first = self.s.render(long_state, 0.0)
        later = self.s.render(long_state, 3.0)
        self.assertNotEqual(first.tobytes(), later.tobytes())
        self.assertEqual(lit(later, (0, 28, 128, 52)), 0, 'nothing below its line')

    def test_the_clock_is_shown_when_it_is_wanted(self):
        with_clock = self.s.render({'view': 'idle', 'clock': True, 'time': '07:45', 'date': 'Mo 16.11.'}, 0)
        without = self.s.render({'view': 'idle', 'clock': False, 'time': '07:45'}, 0)
        self.assertNotEqual(with_clock.tobytes(), without.tobytes())

    def test_the_info_bar_runs_down_on_the_small_display(self):
        small = render.Screens(128, 32)
        full = small.render({'view': 'info', 'ssid': 'x', 'ip': 'y', 'version': 'z', 'infoLeft': 1.0}, 0)
        half = small.render({'view': 'info', 'ssid': 'x', 'ip': 'y', 'version': 'z', 'infoLeft': 0.5}, 0)
        self.assertGreater(lit(full, (124, 0, 128, 32)), lit(half, (124, 0, 128, 32)))

    def test_a_long_line_of_the_small_info_page_is_cut(self):
        image = render.Screens(128, 32).render({'view': 'info', 'ssid': 'W' * 80, 'ip': '1', 'version': '2'}, 0)
        self.assertEqual(lit(image, (120, 0, 124, 32)), 0)

    def test_the_address_is_a_qr_code_and_nothing_else(self):
        for width, height in ((128, 64), (128, 32)):
            screens = render.Screens(width, height)
            image = screens.render({'view': 'info', 'ssid': 'Example', 'ip': '192.168.1.128', 'version': 'OLED 1', 'wifi': 2, 'playing': True, 'elapsed': 5}, 0)
            self.assertEqual(image.size, (width, height))
            # (a lit square in the middle, with the code in it; nothing outside of it: no status bar, no text, no bottom row)
            side = (25 + 4) * max(1, height // 29)
            left, top = (width - side) // 2, (height - side) // 2
            self.assertEqual(lit(image, (0, 0, left, height)), 0)
            self.assertEqual(lit(image, (left + side, 0, width, height)), 0)
            self.assertEqual(lit(image, (0, 0, width, top)), 0)
            self.assertGreater(lit(image, (left, top, left + side, top + side)), side * side // 4)

    def test_the_qr_encoder_follows_the_standard(self):
        import qr
        # (the example of the standard's tutorials: the error correction of a block of 16 data words, 10 words)
        self.assertEqual(qr._remainder([32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17], 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23])
        # (the format information of level L with mask 4 - 110011000101111 - from the standard's table)
        self.assertEqual(qr._format_bits(4), 0b110011000101111)
        matrix = qr.encode('http://192.168.1.128')
        self.assertEqual(len(matrix), 25, 'version 2')
        finder = ['#######', '#.....#', '#.###.#', '#.###.#', '#.###.#', '#.....#', '#######']
        for ox, oy in ((0, 0), (18, 0), (0, 18)):
            self.assertEqual([''.join('#' if matrix[oy + y][ox + x] else '.' for x in range(7)) for y in range(7)], finder)
        self.assertTrue(matrix[17][8], 'the dark module')
        self.assertEqual([matrix[6][x] for x in range(8, 17)], [x % 2 == 0 for x in range(8, 17)], 'the timing pattern')
        self.assertEqual(len(qr.encode('x' * 134)), 41, 'version 6')
        with self.assertRaises(ValueError):
            qr.encode('x' * 135)

    def test_the_track_and_the_volume_of_the_bottom_row_end_at_one_place(self):
        # (the Mix mode and the 128 x 32 display: the V at the left of its cell, the numbers right-aligned so the ones stay under each other)
        def rightmost(image, x0, x1, y0, y1):
            columns = [x for x in range(x0, x1) if lit(image, (x, y0, x + 1, y1))]
            return max(columns)

        for width, height in ((128, 64), (128, 32)):
            screens = render.Screens(width, height)
            top = height - 11
            for volume, track, tracks in ((5, 1, 7), (55, 12, 34), (100, 3, 9)):
                state = {'view': 'play', 'mode': 'mix', 'title': 'T', 'playing': True, 'elapsed': 5, 'duration': 50, 'track': track, 'tracks': tracks, 'volume': volume, 'wifi': 4}
                image = screens.render(state, 0)
                self.assertGreater(lit(image, (79, top, 86, height)), 8, 'the V')
                self.assertIn(rightmost(image, 87, 106, top, height - 1), (101, 102, 103), 'the volume ends before the line of its cell (%s)' % volume)
                if height == 64:
                    self.assertIn(rightmost(image, 43, 75, top, height - 1), (71, 72, 73), 'the track ends before the line of its cell (%s/%s)' % (track, tracks))

    def test_the_bottom_row_is_drawn_in_the_pixels_of_the_real_display(self):
        # (V, 30 and 1/44 as photographed on the box: 5 x 7 pixels, a step of 6, the slash one row below the line)
        def pixels(image, x, y, width, height):
            return tuple(''.join('#' if image.getpixel((x + dx, y + dy)) else '.' for dx in range(width)) for dy in range(height))

        state = {'view': 'play', 'mode': 'mix', 'title': 'T', 'playing': True, 'elapsed': 292, 'duration': 400, 'track': 1, 'tracks': 44, 'volume': 30, 'wifi': 4}
        image = render.Screens(128, 64).render(state, 0)
        top = 64 - 10
        self.assertEqual(pixels(image, 79, top, 5, 7), ('#...#', '#...#', '.#.#.', '.#.#.', '.#.#.', '..#..', '..#..'), 'the V')
        # (the volume: "3" and "0" with the dot in its middle, the last pixel at x 103)
        three = ('.###.', '#...#', '....#', '.###.', '....#', '#...#', '.###.')
        zero = ('.###.', '#...#', '#...#', '#.#.#', '#...#', '#...#', '.###.')
        self.assertEqual(pixels(image, 93, top, 5, 7), three)
        self.assertEqual(pixels(image, 99, top, 5, 7), zero)
        # (the track: "1/44" ends at x 73 - the slash is the second character, and its eighth row is below the others)
        self.assertEqual(pixels(image, 57, top, 5, 8)[7], '#....')
        self.assertEqual(pixels(image, 57, top, 5, 8)[0], '....#')
        self.assertEqual(pixels(image, 51, top, 5, 7)[6], '#####', 'the 1 stands on its base')
        # (the time 4:52 from x 1: the 4, the colon of two single dots)
        self.assertEqual(pixels(image, 1, top, 5, 7)[4], '#####')
        self.assertEqual(pixels(image, 7, top, 5, 7), ('.....', '.....', '..#..', '.....', '.....', '..#..', '.....'))
        self.assertTrue(all(len(rows) == 7 and all(len(r) == 5 for r in rows) for ch, rows in render.ROW_FONT.items() if ch != '/'))

    def test_the_number_of_the_compact_mode_is_as_large_as_on_the_photo_of_the_display(self):
        # (the digits are about 37 pixels high there and stand in the middle of the display; a long time still fits)
        def rows_lit(image):
            body = image.crop((0, 4, 128, 52))
            return body.getbbox()

        screens = render.Screens(128, 64)
        state = {'view': 'play', 'mode': 'lite', 'title': 'T', 'playing': True, 'elapsed': 83, 'duration': 4000, 'track': 15, 'tracks': 44, 'volume': 30, 'wifi': 4}
        box = rows_lit(screens.render(state, 0))
        self.assertGreaterEqual(box[3] - box[1], 33)
        self.assertLessEqual(abs((box[1] + box[3]) / 2 + 4 - 32), 3, 'in the middle of the display')
        for elapsed in (83, 3725, 35999):
            box = rows_lit(screens.render({**state, 'track': 0, 'tracks': 0, 'elapsed': elapsed}, 0))
            self.assertGreaterEqual(box[0], 0)
            self.assertLessEqual(box[2], 128, 'a time with hours fits the display')

    def test_without_an_address_the_network_page_has_the_text(self):
        self.assertIsNone(self.s.address_qr(''))
        self.assertIsNone(self.s.address_qr('y'))
        self.assertIsNone(self.s.address_qr('192.168.1'))
        self.assertIsNone(self.s.address_qr(None))

    def test_the_network_page_has_the_status_bar_with_the_info_mark_and_three_lines(self):
        info = {'view': 'info', 'ssid': 'Example', 'ip': '', 'version': 'OLED 1', 'wifi': 2}
        image = self.s.render(info, 0)
        self.assertGreater(lit(image, (20, 0, 29, 9)), 8, 'the (i), 5 pixels after the aerial')
        for row in ((0, 12, 128, 24), (0, 25, 128, 37), (0, 38, 128, 50)):
            self.assertGreater(lit(image, row), 10)
        self.assertEqual(lit(image, (0, 52, 128, 64)), 0, 'no row at the bottom while nothing plays')
        self.assertGreater(lit(self.s.render({**info, 'playing': True, 'elapsed': 5}, 0), (0, 52, 128, 64)), 10)
        self.assertTrue(self.s.render({**info, 'ssid': 'W' * 60}, 0) and self.s.scrolling)

    def test_the_status_bar_shows_what_is_on(self):
        base = {**PLAY, 'shuffle': False, 'repeat': 'off', 'battery': None, 'output': 'speaker'}
        bar = (0, 0, 128, 9)
        plain = self.s.render(base, 0)
        self.assertGreater(lit(plain, (0, 0, 16, 9)), 10, 'wireless')
        self.assertEqual(lit(plain, (18, 0, 82, 9)), 0, 'no battery, repeat or shuffle')
        self.assertGreater(lit(self.s.render({**base, 'battery': 88}, 0), (18, 0, 54, 9)), 40)
        # (the elements follow each other 5 pixels apart: without a battery the shuffle and the repeat come right after the aerial)
        self.assertGreater(lit(self.s.render({**base, 'shuffle': True}, 0), (19, 0, 33, 9)), 10)
        all_ = self.s.render({**base, 'repeat': 'all'}, 0)
        one = self.s.render({**base, 'repeat': 'track'}, 0)
        self.assertGreater(lit(all_, (19, 0, 40, 9)), 10)
        self.assertNotEqual(all_.tobytes(), one.tobytes())
        pictures = {k: self.s.render({**base, 'output': k}, 0).crop((117, 0, 128, 9)).tobytes() for k in ('speaker', 'headphone', 'bluetooth')}
        self.assertEqual(len(set(pictures.values())), 3, 'the speaker, the headphones and Bluetooth look different')
        self.assertNotEqual(self.s.render({**base, 'volume': 35}, 0).crop((95, 0, 128, 9)).tobytes(), self.s.render({**base, 'volume': 100}, 0).crop((95, 0, 128, 9)).tobytes())
        self.assertEqual(lit(self.s.render({**base, 'wifi': -1}, 0), (9, 0, 16, 9)), 0, 'no bars without wireless')

    def test_the_elements_of_the_status_bar_stand_5_pixels_apart(self):
        # (aerial, battery, repeat, shuffle and the (i) of the network page: each starts 5 pixels after the one before, whichever are shown)
        def gaps(image):
            columns = [x for x in range(0, 100) if lit(image, (x, 0, x + 1, 9))]
            runs = [b - a - 1 for a, b in zip(columns, columns[1:]) if b - a > 1]
            return [r for r in runs if r > 3]  # (smaller gaps are inside one element)

        for state in ({'battery': 80, 'repeat': 'all', 'shuffle': True}, {'battery': 80, 'repeat': 'track'}, {'repeat': 'all', 'shuffle': True}, {'shuffle': True}, {'battery': 5, 'shuffle': True}):
            for lan in (False, True):
                for view in ('play', 'info'):
                    shown = {**PLAY, 'view': view, 'volume': 5, 'ssid': 'Haus', 'ip': '', 'version': '1', 'lan': lan, **state}
                    self.assertTrue(all(g == 5 for g in gaps(self.s.render(shown, 0))), (state, lan, view, gaps(self.s.render(shown, 0))))

    def test_the_wired_network_shows_the_plug_in_place_of_the_aerial(self):
        base = {**PLAY, 'battery': None}
        wifi = self.s.render(base, 0)
        lan = self.s.render({**base, 'lan': True}, 0)
        self.assertNotEqual(wifi.crop((0, 0, 16, 9)).tobytes(), lan.crop((0, 0, 16, 9)).tobytes())
        self.assertEqual(lit(lan, (15, 0, 18, 9)), 0, 'the plug stays within the room of the aerial')
        self.assertEqual(lit(lan, (0, 0, 15, 9)), sum(row.count('#') for row in render.LAN))
        self.assertEqual(lit(self.s.render({**base, 'lan': True, 'wifi': -1}, 0), (0, 0, 15, 9)), lit(lan, (0, 0, 15, 9)), 'the bars do not matter')
        # (the network page without an address - the box has no network - still has the status bar)
        info = self.s.render({'view': 'info', 'lan': True, 'ssid': 'Haus', 'ip': '', 'version': 'OLED 1'}, 0)
        self.assertNotEqual(info.tobytes(), self.s.render({'view': 'info', 'ssid': 'Haus', 'ip': '', 'version': 'OLED 1'}, 0).tobytes())
        for size in ((128, 32), (128, 64)):
            small = render.Screens(*size)
            for mode in ('full', 'mix', 'lite'):
                self.assertTrue(small.render({**base, 'lan': True, 'mode': mode}, 0))
            self.assertTrue(small.render({'view': 'idle', 'clock': True, 'time': '07:45', 'date': 'Mo', 'lan': True}, 0))

    def test_the_status_bar_is_the_drawing_pixel_by_pixel(self):
        # (the pictures of the layout drawing: the grid of each, read off cell by cell; the elements stand 5 pixels apart)
        state = {**PLAY, 'wifi': 4, 'battery': 88, 'repeat': 'off', 'shuffle': True, 'output': 'speaker', 'volume': 100, 'timeMode': 'up'}
        image = self.s.render(state, 0)

        def grid(x, y, w, h):
            return [''.join('#' if image.getpixel((x + i, y + j)) else '.' for i in range(w)) for j in range(h)]
        antenna = ['#########......', '#...#...#......', '.#..#..#.......', '..#.#.#.......#', '...###......#.#', '....#.....#.#.#', '....#...#.#.#.#', '....#.#.#.#.#.#', '....#.#.#.#.#.#']
        self.assertEqual(grid(0, 0, 15, 9), antenna)
        eighty_eight = ['.###...###.', '#...#.#...#', '#...#.#...#', '#...#.#...#', '.###...###.', '#...#.#...#', '#...#.#...#', '#...#.#...#', '.###...###.']
        self.assertEqual(grid(20, 0, 11, 9), eighty_eight)
        battery = ['..##################', '..#................#', '###.##.##.##.##.##.#', '#.#.##.##.##.##.##.#', '#.#.##.##.##.##.##.#',
                   '#.#.##.##.##.##.##.#', '###.##.##.##.##.##.#', '..#................#', '..##################']
        self.assertEqual(grid(33, 0, 20, 9), battery)
        shuffle = ['.........#...', '.........##..', '.####.######.', '....#.#..##..', '.....#...#...', '....#.#..##..', '.####.######.', '.........##..', '.........#...']
        self.assertEqual(grid(57, 0, 13, 9), shuffle)
        hundred = ['#...###...###.', '#..#...#.#...#', '#..#...#.#...#', '#..#.#.#.#.#.#', '#..#...#.#...#', '#..#...#.#...#', '#...###...###.']
        self.assertEqual(grid(105, 1, 14, 7), hundred)
        speaker = ['.....#', '....##', '.#####', '#..###', '#..###', '#..###', '.#####', '....##', '.....#']
        self.assertEqual(grid(121, 0, 6, 9), speaker)

    def test_the_repeat_arrows_are_the_drawing_and_the_marker_follows(self):
        repeat = ['........#.....', '........##....', '..#########.#.', '........##..#.', '......#.#...#.', '.....##.....#.', '....#########.', '.....##.......', '......#.......']
        for kind in ('all', 'track'):
            image = self.s.render({**PLAY, 'repeat': kind, 'shuffle': False}, 0)
            got = [''.join('#' if image.getpixel((18 + i, j)) else '.' for i in range(14)) for j in range(9)]
            self.assertEqual(got, repeat, kind)
        # (the A beside the arrows when the whole list repeats, a 1 when one track does - the arrows themselves have no stroke like a 1)
        all_ = self.s.render({**PLAY, 'repeat': 'all', 'shuffle': False}, 0)
        one = self.s.render({**PLAY, 'repeat': 'track', 'shuffle': False}, 0)
        mark = lambda image: [''.join('#' if image.getpixel((33 + i, 1 + j)) else '.' for i in range(4)) for j in range(7)]
        self.assertEqual(mark(all_), list(render.DIGITS['A']), 'the A')
        self.assertEqual(mark(one), list(render.DIGITS['1']), 'the 1')

    def test_the_time_of_every_mode_counts_up_or_down(self):
        # ("Zeit zeigen": the Mix mode, the compact mode and the 128 x 32 display count down as well - not only the full mode)
        self.assertEqual(render.shown_time({'elapsed': 83, 'duration': 190, 'timeMode': 'up'}), '1:23')
        self.assertEqual(render.shown_time({'elapsed': 83, 'duration': 190, 'timeMode': 'down'}), '-1:47')
        self.assertEqual(render.shown_time({'elapsed': 83, 'duration': None, 'timeMode': 'down'}), '1:23', 'a stream counts up')
        # (over an hour the minutes go on up to 99:59; more is '>99:59', up or down, without a minus)
        self.assertEqual(render.shown_time({'elapsed': 100, 'duration': 4000, 'timeMode': 'down'}), '-65:00')
        self.assertEqual(render.shown_time({'elapsed': 100, 'duration': 6099, 'timeMode': 'down'}), '-99:59')
        self.assertEqual(render.shown_time({'elapsed': 100, 'duration': 7000, 'timeMode': 'down'}), '>99:59')
        self.assertEqual(render.shown_time({'elapsed': 7000, 'duration': 9000, 'timeMode': 'up'}), '>99:59')
        self.assertEqual(render.shown_time({'elapsed': 3725, 'duration': 9000, 'timeMode': 'up'}), '62:05')
        for size in ((128, 64), (128, 32)):
            screens = render.Screens(*size)
            for mode in ('mix', 'lite', 'full'):
                state = {**PLAY, 'mode': mode, 'tracks': 1, 'track': 1, 'elapsed': 83, 'duration': 190}
                up = screens.render({**state, 'timeMode': 'up'}, 0)
                down = screens.render({**state, 'timeMode': 'down'}, 0)
                self.assertNotEqual(up.tobytes(), down.tobytes(), (size, mode))
        # (the longest times in the narrow cell of the Mix mode still end before its line)
        for duration in (6099, 7000):
            long = render.Screens(128, 64).render({**PLAY, 'mode': 'mix', 'elapsed': 100, 'duration': duration, 'timeMode': 'down'}, 0)
            self.assertEqual(lit(long, (38, 53, 40, 64)), 0, duration)

    def test_the_bottom_row_counts_up_or_down(self):
        up = self.s.render({**PLAY, 'timeMode': 'up'}, 0)
        down = self.s.render({**PLAY, 'timeMode': 'down'}, 0)
        self.assertNotEqual(up.tobytes(), down.tobytes())
        row = (0, 53, 128, 64)
        self.assertGreater(lit(up, row), 20)
        # (a stream has no end to count down to: it counts up)
        self.assertEqual(self.s.render({**PLAY, 'timeMode': 'down', 'duration': None}, 0).tobytes(), self.s.render({**PLAY, 'timeMode': 'up', 'duration': None}, 0).tobytes())

    def test_the_bottom_row_gives_up_the_word_track_when_the_numbers_are_wide(self):
        wide = self.s.render({**PLAY, 'elapsed': 3725, 'track': 123, 'tracks': 456, 'timeMode': 'down', 'duration': 4000}, 0)
        self.assertGreater(lit(wide, (100, 53, 128, 64)), 5, 'the track still stands at the right edge')


class PicturesTest(unittest.TestCase):
    """The pictures: the ones of the extension (images/), the ones the user chose, and what each view shows."""

    def setUp(self):
        import shutil
        import tempfile
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.custom = os.path.join(self.tmp, 'custom')
        os.makedirs(self.custom)
        self.builtin = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'images')
        self.screens = render.Screens(128, 64, pictures=render.Pictures(self.builtin, self.custom, 128, 64))

    def own(self, name, image):
        image.save(os.path.join(self.custom, name + '.png'))

    def test_the_pictures_of_the_extension_are_1_bit_pictures_of_the_size_of_the_display(self):
        for name in ('boot', 'nfc', 'barcode', 'shutdown', 'update', 'rest'):
            with Image.open(os.path.join(self.builtin, name + '.png')) as image:
                self.assertEqual((image.size, image.mode), ((128, 64), '1'), name)
                self.assertGreater(lit(image.convert('1'), (0, 0, 128, 64)), 50, name)

    def test_each_view_shows_its_picture(self):
        for view, name in (('boot', 'boot'), ('bye', 'shutdown'), ('update', 'update'), ('rest', 'rest')):
            with Image.open(os.path.join(self.builtin, name + '.png')) as want:
                got = self.screens.render({'view': view}, 0)
                self.assertEqual(got.tobytes(), want.convert('1').tobytes(), view)
        self.assertEqual(self.screens.boot().size, (128, 64))

    def test_the_bar_of_the_update_picture_shows_the_progress(self):
        def bar(image):
            left, top, right, bottom = render.UPDATE_BAR
            return [sum(1 for y in range(top, bottom + 1) if image.getpixel((x, y))) for x in range(left, right + 1)]
        with Image.open(os.path.join(self.builtin, 'update.png')) as original:
            frame = original.convert('1')
        empty = self.screens.render({'view': 'update', 'progress': 0}, 0)
        half = self.screens.render({'view': 'update', 'progress': 50}, 0)
        full = self.screens.render({'view': 'update', 'progress': 100}, 0)
        self.assertEqual(sum(bar(empty)), 0)
        self.assertEqual(sum(1 for n in bar(full) if n == 3), render.UPDATE_BAR[2] - render.UPDATE_BAR[0] + 1)
        width = render.UPDATE_BAR[2] - render.UPDATE_BAR[0] + 1
        self.assertAlmostEqual(sum(1 for n in bar(half) if n == 3), width / 2, delta=1)
        # (a bar that fills from the left; the rest of the picture - the frame, the gears, the word - stays as it is)
        self.assertEqual([n > 0 for n in bar(half)], sorted((n > 0 for n in bar(half)), reverse=True))
        left, top, right, bottom = render.UPDATE_BAR
        for image in (empty, half, full):
            outside = image.copy()
            outside.paste(0, (left, top, right + 1, bottom + 1))
            want = frame.copy()
            want.paste(0, (left, top, right + 1, bottom + 1))
            self.assertEqual(outside.tobytes(), want.tobytes())
        # (no progress said, or none that is a number: the picture as it is; more than 100 and less than 0 stop at the ends)
        self.assertEqual(self.screens.render({'view': 'update'}, 0).tobytes(), frame.tobytes())
        self.assertEqual(self.screens.render({'view': 'update', 'progress': None}, 0).tobytes(), frame.tobytes())
        self.assertEqual(self.screens.render({'view': 'update', 'progress': 'x'}, 0).tobytes(), frame.tobytes())
        self.assertEqual(self.screens.render({'view': 'update', 'progress': 250}, 0).tobytes(), full.tobytes())
        self.assertEqual(self.screens.render({'view': 'update', 'progress': -5}, 0).tobytes(), empty.tobytes())

    def test_a_picture_of_the_users_own_gets_a_line_along_its_foot(self):
        mine = Image.new('1', (128, 64), 0)
        mine.paste(1, (10, 10, 60, 40))
        self.own('update', mine)
        self.assertEqual(self.screens.render({'view': 'update'}, 0).tobytes(), mine.tobytes())
        half = self.screens.render({'view': 'update', 'progress': 50}, 0)
        self.assertEqual([half.getpixel((x, 63)) for x in (0, 63, 64, 127)], [255, 255, 0, 0])
        self.assertEqual(half.crop((0, 0, 128, 62)).tobytes(), mine.crop((0, 0, 128, 62)).tobytes())
        self.assertEqual(self.screens.render({'view': 'update', 'progress': 0}, 0).tobytes(), mine.tobytes())

    def test_the_idle_display_shows_the_reader_the_scanner_or_the_clock(self):
        def pic(name):
            with Image.open(os.path.join(self.builtin, name + '.png')) as image:
                return image.convert('1').tobytes()
        self.assertEqual(self.screens.render({'view': 'idle', 'idle': 'nfc'}, 0).tobytes(), pic('nfc'))
        self.assertEqual(self.screens.render({'view': 'idle', 'idle': 'barcode'}, 0).tobytes(), pic('barcode'))
        clock = self.screens.render({'view': 'idle', 'idle': 'clock', 'clock': True, 'time': '07:05', 'date': 'Mo 16.11.'}, 0)
        self.assertNotIn(clock.tobytes(), (pic('nfc'), pic('barcode')))
        # (no picture of the user's own yet: the reader)
        self.assertEqual(self.screens.render({'view': 'idle', 'idle': 'custom'}, 0).tobytes(), pic('nfc'))

    def test_a_picture_the_user_chose_replaces_the_original_and_goes_again(self):
        mine = Image.new('1', (128, 64), 0)
        mine.paste(1, (10, 10, 60, 40))
        self.own('update', mine)
        self.assertEqual(self.screens.render({'view': 'update'}, 0).tobytes(), mine.tobytes())
        self.own('idle', mine)
        self.assertEqual(self.screens.render({'view': 'idle', 'idle': 'custom'}, 0).tobytes(), mine.tobytes())
        os.remove(os.path.join(self.custom, 'update.png'))
        with Image.open(os.path.join(self.builtin, 'update.png')) as original:
            self.assertEqual(self.screens.render({'view': 'update'}, 0).tobytes(), original.convert('1').tobytes())

    def test_a_picture_that_is_changed_is_read_again_and_one_that_cannot_be_read_is_none(self):
        first = Image.new('1', (128, 64), 0)
        first.paste(1, (0, 0, 20, 20))
        self.own('rest', first)
        self.assertEqual(self.screens.render({'view': 'rest'}, 0).tobytes(), first.tobytes())
        second = Image.new('1', (128, 64), 0)
        second.paste(1, (50, 20, 100, 60))
        self.own('rest', second)
        self.assertEqual(self.screens.render({'view': 'rest'}, 0).tobytes(), second.tobytes())
        with open(os.path.join(self.custom, 'rest.png'), 'wb') as handle:
            handle.write(b'not a picture')
        # (a file of the user's that cannot be read is no picture: the view is blank rather than wrong)
        self.assertIsNone(self.screens.pictures.get('rest'))

    def test_only_four_pictures_can_be_changed(self):
        self.own('shutdown', Image.new('1', (128, 64), 1))
        self.own('nfc', Image.new('1', (128, 64), 1))
        pictures = self.screens.pictures
        self.assertFalse(pictures.is_own('shutdown'))
        self.assertFalse(pictures.is_own('nfc'))
        self.assertEqual(lit(pictures.get('shutdown'), (0, 0, 128, 64)) < 8192, True)

    def test_a_picture_of_another_size_is_fitted_not_stretched(self):
        wide = Image.new('L', (256, 64), 255)
        self.own('boot', wide)
        got = self.screens.pictures.get('boot')
        self.assertEqual(got.size, (128, 64))
        # (twice as wide as the display: scaled to 128 x 32 and centered)
        self.assertEqual(lit(got, (0, 0, 128, 16)), 0)
        self.assertEqual(lit(got, (0, 16, 128, 48)), 128 * 32)


class TagPictureTest(unittest.TestCase):
    """The picture of a tag (128 x 50): it takes the place of the progress bar and the big time while the medium of that tag plays."""

    def setUp(self):
        import shutil
        import tempfile
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.custom = os.path.join(self.tmp, 'custom')
        os.makedirs(os.path.join(self.custom, render.TAG_FOLDER))
        self.builtin = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'images')
        self.pictures = render.Pictures(self.builtin, self.custom, 128, 64)
        self.screens = render.Screens(128, 64, pictures=self.pictures)
        self.mine = Image.new('1', (128, 50), 0)
        self.mine.paste(1, (20, 10, 108, 40))

    def save(self, uid, image):
        image.save(os.path.join(self.custom, render.TAG_FOLDER, uid + '.png'))

    def test_a_picture_of_the_right_size_is_found_by_the_id_of_the_tag(self):
        self.save('04A1B2C3', self.mine)
        self.assertEqual(self.pictures.tag('04A1B2C3').tobytes(), self.mine.tobytes())
        self.assertIsNone(self.pictures.tag('FFFFFFFF'), 'a tag without a picture')

    def test_a_wrong_size_a_bad_id_or_no_file_is_no_picture(self):
        self.save('WRONG', Image.new('1', (128, 64), 1))
        self.assertIsNone(self.pictures.tag('WRONG'))
        self.save('SAFE', self.mine)
        for uid in ('', None, '../SAFE', 'a/b', 'a' * 41):
            self.assertIsNone(self.pictures.tag(uid), repr(uid))
        with open(os.path.join(self.custom, render.TAG_FOLDER, 'BROKEN.png'), 'wb') as handle:
            handle.write(b'not a picture')
        self.assertIsNone(self.pictures.tag('BROKEN'))
        self.assertIsNone(render.Pictures(self.builtin, None, 128, 64).tag('SAFE'), 'no folder of the user')

    def test_a_changed_picture_is_read_again(self):
        self.save('A1', self.mine)
        self.assertEqual(self.pictures.tag('A1').tobytes(), self.mine.tobytes())
        other = Image.new('1', (128, 50), 0)
        other.paste(1, (0, 0, 30, 30))
        self.save('A1', other)
        self.assertEqual(self.pictures.tag('A1').tobytes(), other.tobytes())

    def test_mix_shows_the_picture_instead_of_the_bar_and_the_time_but_keeps_the_status_line(self):
        self.save('A1', self.mine)
        state = {**PLAY, 'mode': 'mix', 'elapsed': 240, 'duration': 300}
        plain = self.screens.render(state, 0)
        image = self.screens.render({**state, 'tagPicture': 'A1'}, 0)
        self.assertEqual(image.crop((0, 0, 128, 50)).tobytes(), self.mine.tobytes())
        self.assertEqual(lit(plain, (0, 0, 128, 2)), 2 * 102, 'the bar that the picture replaces')
        self.assertGreater(lit(image, (0, 51, 128, 64)), 5, 'the status line stays')
        self.assertEqual(image.crop((0, 51, 128, 64)).tobytes(), plain.crop((0, 51, 128, 64)).tobytes())

    def test_lite_shows_the_picture_with_the_wifi_and_the_pause(self):
        self.save('A1', self.mine)
        state = {**PLAY, 'mode': 'lite', 'tagPicture': 'A1'}
        playing = self.screens.render(state, 0)
        paused = self.screens.render({**state, 'playing': False}, 0)
        self.assertEqual(playing.crop((20, 10, 108, 40)).tobytes(), self.mine.crop((20, 10, 108, 40)).tobytes())
        self.assertNotEqual(playing.tobytes(), paused.tobytes(), 'the pause is told')
        self.assertNotEqual(playing.tobytes(), self.screens.render({**PLAY, 'mode': 'lite'}, 0).tobytes())

    def test_full_shows_the_picture_with_the_bottom_row(self):
        self.save('A1', self.mine)
        full = {**PLAY, 'mode': 'full'}
        plain = self.screens.render(full, 0)
        image = self.screens.render({**full, 'tagPicture': 'A1'}, 0)
        self.assertEqual(image.crop((0, 0, 128, 50)).tobytes(), self.mine.tobytes())
        self.assertGreater(lit(image, (0, 53, 128, 64)), 5, 'the row with the play mark and the time stays')
        self.assertEqual(image.crop((0, 53, 128, 64)).tobytes(), plain.crop((0, 53, 128, 64)).tobytes())

    def test_a_missing_picture_and_a_small_display_ignore_it(self):
        self.save('A1', self.mine)
        mix = {**PLAY, 'mode': 'mix'}
        self.assertEqual(self.screens.render({**mix, 'tagPicture': 'NONE'}, 0).tobytes(), self.screens.render(mix, 0).tobytes())
        small = render.Screens(128, 32, pictures=render.Pictures(self.builtin, self.custom, 128, 32))
        for mode in ('mix', 'lite'):
            self.assertEqual(small.render({**PLAY, 'mode': mode, 'tagPicture': 'A1'}, 0).tobytes(), small.render({**PLAY, 'mode': mode}, 0).tobytes(), mode)


class BroadcastTest(unittest.TestCase):
    """A radio station or a podcast: the title and the time of day (twice the size of the title, in the middle) - or the picture of its tag."""

    STATE = {'view': 'play', 'playing': True, 'title': 'Rock Antenne Bayern', 'artist': '', 'album': '', 'elapsed': 754, 'volume': 35, 'wifi': 3, 'stream': True, 'broadcast': True, 'time': '14:35'}

    def setUp(self):
        import shutil
        import tempfile
        self.tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.tmp, True)
        self.custom = os.path.join(self.tmp, 'custom')
        os.makedirs(os.path.join(self.custom, render.TAG_FOLDER))
        self.builtin = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'images')
        self.screens = render.Screens(128, 64, pictures=render.Pictures(self.builtin, self.custom, 128, 64))
        self.mine = Image.new('1', (128, 50), 0)
        self.mine.paste(1, (20, 10, 108, 40))
        self.mine.save(os.path.join(self.custom, render.TAG_FOLDER, 'A1.png'))

    def bbox(self, image, box):
        return image.crop(box).getbbox()

    def test_a_station_is_shown_as_a_podcast_with_the_time_of_day_in_place_of_the_episode(self):
        radio = {**self.STATE, 'title': 'Radio mit einem recht langen Namen der in zwei Zeilen steht', 'track': 0, 'tracks': 0}
        podcast = {**radio, 'stream': False}
        # (the box where Full has the episode - the time of day of a station stands there; Mix: the middle cell of the status line)
        places = {'full': (64, 53, 128, 64), 'mix': (41, 54, 76, 64), 'lite': None}
        for mode, box in places.items():
            station = self.screens.render({**radio, 'mode': mode}, 0)
            other = self.screens.render({**podcast, 'mode': mode}, 0)
            self.assertEqual((station.size, station.mode), ((128, 64), '1'), mode)
            if box is None:
                self.assertEqual(station.tobytes(), other.tobytes(), mode)
                continue
            rest = lambda image: [image.crop(part).tobytes() for part in ((0, 0, 128, box[1]), (box[2], box[1], 128, 64))]  # (not the played time at the left: a station has none)
            self.assertEqual(rest(station), rest(other), '%s: the title and the rest of the bottom row are the same' % mode)
            self.assertGreater(lit(station, box), 5, mode)
            self.assertEqual(lit(other, box), 0, mode)
            # (and it follows the time of day)
            self.assertNotEqual(station.crop(box).tobytes(), self.screens.render({**radio, 'mode': mode, 'time': '14:36'}, 0).crop(box).tobytes(), mode)
        # (the title wraps over lines: it has ink well below the first line)
        image = self.screens.render({**radio, 'mode': 'full'}, 0)
        self.assertIsNotNone(self.bbox(image, (0, 38, 128, 50)))

    LONG = 'Die Geschichte vom kleinen Maulwurf der unbedingt wissen wollte wer ihm auf den Kopf gemacht hat'

    def test_a_radio_stream_shows_no_time_of_how_long_it_has_been_on_a_podcast_does(self):
        # (Full: the bottom row left of the middle has only the play mark; Mix: the left cell of the status line is empty)
        for mode, box in (('full', (8, 53, 60, 64)), ('mix', (1, 54, 39, 64))):
            station = {**self.STATE, 'mode': mode, 'elapsed': 754}
            self.assertEqual(lit(self.screens.render(station, 0), box), 0, mode)
            self.assertEqual(self.screens.render(station, 0).tobytes(), self.screens.render({**station, 'elapsed': 9}, 0).tobytes(), mode)
            self.assertGreater(lit(self.screens.render({**station, 'stream': False}, 0), box), 5, mode)
        # (the play mark stays in Full, and a paused station says PAUSE in Mix)
        self.assertGreater(lit(self.screens.render({**self.STATE, 'mode': 'full'}, 0), (0, 55, 7, 64)), 5)
        self.assertGreater(lit(self.screens.render({**self.STATE, 'mode': 'mix', 'playing': False}, 0), (1, 54, 39, 64)), 5)
        # (the small display: the row with the time of the playing is empty too)
        small = render.Screens(128, 32, pictures=render.Pictures(self.builtin, self.custom, 128, 32))
        self.assertEqual(small.render({**self.STATE, 'time': ''}, 0).tobytes(), small.render({**self.STATE, 'time': '', 'elapsed': 9}, 0).tobytes())

    def test_the_title_of_a_podcast_is_wrapped_between_the_words_over_up_to_three_lines(self):
        screens = self.screens
        image = Image.new('1', (128, 64))
        draw = render.ImageDraw.Draw(image)
        font = screens.fonts.text
        lines = render.wrap_lines(self.LONG, font, draw, 128, 3)
        self.assertEqual(len(lines), 3)
        # (the words stay whole, in their order, and the first lines fit the width)
        self.assertEqual(' '.join(lines), self.LONG)
        for line in lines[:2]:
            self.assertLessEqual(draw.textlength(line, font=font), 128)
        self.assertEqual(render.wrap_lines('Folge 3', font, draw, 128, 3), ['Folge 3'])
        self.assertEqual(render.wrap_lines('', font, draw, 128, 3), [''])
        # (a word that is wider than the display alone is broken where the line ends; the third line takes all that is left)
        broken = render.wrap_lines('Unglaublichlangeswortdasnichtindiezeilepasst ende', font, draw, 128, 3)
        self.assertEqual(''.join(broken).replace(' ', ''), 'Unglaublichlangeswortdasnichtindiezeilepasstende')
        self.assertLessEqual(draw.textlength(broken[0], font=font), 128)
        self.assertEqual(len(render.wrap_lines('a ' * 60, font, draw, 128, 1)), 1)

    def test_a_podcast_shows_its_title_in_three_lines_and_no_time_of_day(self):
        podcast = {**self.STATE, 'stream': False, 'title': self.LONG, 'track': 3, 'tracks': 123}
        for mode, band in (('full', (0, 12, 128, 51)), ('mix', (0, 3, 128, 50)), ('lite', (0, 3, 128, 50))):
            image = self.screens.render({**podcast, 'mode': mode}, 0)
            rows = [y for y in range(band[1], band[3]) if image.crop((0, y, 128, y + 1)).getbbox()]
            # (three lines of text with gaps: the ink reaches the bottom of the third line, well below where a one-line title ended)
            self.assertGreater(rows[-1], band[1] + 26, mode)
            # (no clock: another time of day changes nothing)
            self.assertEqual(image.tobytes(), self.screens.render({**podcast, 'mode': mode, 'time': '09:01'}, 0).tobytes(), mode)

    def test_a_podcast_shows_the_episode_and_the_total_in_full_and_only_the_number_in_mix(self):
        state = {**self.STATE, 'stream': False, 'title': 'Folge', 'track': 12, 'tracks': 123, 'mode': 'full'}
        podcast = self.screens.render(state, 0)
        album = self.screens.render({**state, 'broadcast': False}, 0)
        box = (64, 53, 128, 64)
        self.assertGreater(lit(podcast, box), 5)
        self.assertNotEqual(podcast.crop(box).tobytes(), album.crop(box).tobytes())
        # (Full: "Folge: 12/123" - the total shows, another one changes the picture)
        self.assertNotEqual(podcast.tobytes(), self.screens.render({**state, 'tracks': 7}, 0).tobytes())
        # (nothing without the total: it is not known yet)
        self.assertEqual(lit(self.screens.render({**state, 'tracks': 0}, 0), box), 0)
        # (Mix: only the number of the episode in the middle cell - the total changes nothing)
        mix = {**state, 'mode': 'mix'}
        self.assertEqual(self.screens.render(mix, 0).tobytes(), self.screens.render({**mix, 'tracks': 7}, 0).tobytes())
        self.assertNotEqual(self.screens.render(mix, 0).tobytes(), self.screens.render({**mix, 'track': 13}, 0).tobytes())

    def test_the_picture_of_a_tag_over_a_podcast_shows_the_episode_where_the_time_of_day_was(self):
        state = {**self.STATE, 'stream': False, 'track': 3, 'tracks': 123, 'tagPicture': 'A1'}
        for mode in ('mix', 'full'):
            now = self.screens.render({**state, 'mode': mode}, 0)
            later = self.screens.render({**state, 'mode': mode, 'time': '14:36'}, 0)
            self.assertEqual(now.tobytes(), later.tobytes(), mode)

    def test_a_podcast_has_its_bar_of_the_progress_a_station_has_none(self):
        podcast = {**self.STATE, 'stream': False, 'duration': 1000, 'elapsed': 500}
        for mode in ('mix', 'lite'):
            bar = self.screens.render({**podcast, 'mode': mode}, 0).crop((0, 0, 128, 2))
            self.assertEqual(bar.getbbox(), (0, 0, 64, 2), mode)  # (half of it played: half of the width)
            self.assertIsNone(self.screens.render({**self.STATE, 'mode': mode}, 0).crop((0, 0, 128, 2)).getbbox(), '%s: a station has no end' % mode)
        # (the 128 x 32 display keeps it above the title)
        small = render.Screens(128, 32, pictures=render.Pictures(self.builtin, self.custom, 128, 32))
        self.assertEqual(small.render(podcast, 0).crop((0, 0, 128, 2)).getbbox(), (0, 0, 64, 2))
        self.assertIsNone(small.render(self.STATE, 0).crop((0, 0, 128, 2)).getbbox())
        # (the bar grows with the playing)
        later = self.screens.render({**podcast, 'mode': 'mix', 'elapsed': 900}, 0).crop((0, 0, 128, 2)).getbbox()
        self.assertEqual(later[2], 115)

    def test_a_radio_stream_has_no_bar_even_when_the_player_says_it_has_a_length(self):
        station = {**self.STATE, 'duration': 1000, 'elapsed': 500}
        for mode in ('mix', 'lite'):
            self.assertIsNone(self.screens.render({**station, 'mode': mode}, 0).crop((0, 0, 128, 2)).getbbox(), mode)
            self.assertIsNone(self.screens.render({**station, 'mode': mode, 'tagPicture': 'A1'}, 0).crop((0, 0, 128, 2)).getbbox(), mode)
        # (Full has no bar anyway: the status bar is at the top - nothing about the length shows up there)
        self.assertEqual(self.screens.render({**station, 'mode': 'full'}, 0).crop((0, 0, 128, 12)).tobytes(), self.screens.render({**station, 'mode': 'full', 'duration': None}, 0).crop((0, 0, 128, 12)).tobytes())
        small = render.Screens(128, 32, pictures=render.Pictures(self.builtin, self.custom, 128, 32))
        self.assertIsNone(small.render(station, 0).crop((0, 0, 128, 2)).getbbox())
        self.assertIsNone(small.render({**station, 'time': ''}, 0).crop((0, 0, 128, 2)).getbbox())

    def test_a_podcast_with_the_picture_of_its_tag_has_the_bar_turned_over_it(self):
        podcast = {**self.STATE, 'stream': False, 'duration': 1000, 'elapsed': 500, 'tagPicture': 'A1'}
        for mode in ('mix', 'lite'):
            shown = self.screens.render({**podcast, 'mode': mode}, 0)
            plain = self.screens.render({**podcast, 'mode': mode, 'elapsed': None}, 0)
            self.assertEqual(shown.crop((0, 2, 128, 50)).tobytes(), plain.crop((0, 2, 128, 50)).tobytes(), '%s: the rest of the picture is untouched' % mode)
            changed = ImageChops.difference(shown.crop((0, 0, 128, 2)), plain.crop((0, 0, 128, 2))).getbbox()
            self.assertEqual(changed, (0, 0, 64, 2), mode)
            # (the picture is black there: the bar is white; where it is white the bar would be black)
            self.assertEqual(shown.getpixel((10, 0)), 255, mode)
        radio = {**self.STATE, 'tagPicture': 'A1', 'mode': 'mix'}
        self.assertEqual(self.screens.render(radio, 0).crop((0, 0, 128, 50)).tobytes(), self.mine.tobytes())

    def test_the_time_is_the_time_of_day_and_follows_it(self):
        a = self.screens.render({**self.STATE, 'mode': 'mix', 'time': '14:35'}, 0)
        b = self.screens.render({**self.STATE, 'mode': 'mix', 'time': '14:36'}, 0)
        self.assertNotEqual(a.tobytes(), b.tobytes())
        # (not the time of the playing: that one only moves the bottom row)
        c = self.screens.render({**self.STATE, 'mode': 'mix', 'elapsed': 999}, 0)
        self.assertEqual(a.crop((0, 0, 128, 50)).tobytes(), c.crop((0, 0, 128, 50)).tobytes())

    def test_the_picture_of_the_tag_wins_when_there_is_one_and_the_title_and_the_time_when_there_is_none(self):
        for mode in ('full', 'mix', 'lite'):
            with_picture = self.screens.render({**self.STATE, 'mode': mode, 'tagPicture': 'A1'}, 0)
            self.assertEqual(with_picture.crop((0, 0, 128, 50)).tobytes(), self.mine.tobytes(), mode)
            without = self.screens.render({**self.STATE, 'mode': mode, 'tagPicture': 'NOFILE'}, 0)
            self.assertEqual(without.tobytes(), self.screens.render({**self.STATE, 'mode': mode}, 0).tobytes(), mode)

    def test_pause_is_told_in_the_compact_mode(self):
        playing = self.screens.render({**self.STATE, 'mode': 'lite'}, 0)
        paused = self.screens.render({**self.STATE, 'mode': 'lite', 'playing': False}, 0)
        self.assertGreater(lit(paused, (0, 54, 40, 64)), lit(playing, (0, 54, 40, 64)))

    def test_the_small_display_shows_the_title_and_the_time_too(self):
        screens = render.Screens(128, 32, pictures=render.Pictures(self.builtin, self.custom, 128, 32))
        image = screens.render({**self.STATE, 'mode': 'full', 'tagPicture': 'A1'}, 0)
        self.assertEqual(image.size, (128, 32))
        self.assertIsNotNone(image.crop((0, 0, 128, 11)).getbbox())
        left, top, right, bottom = image.crop((0, 11, 128, 32)).getbbox()
        self.assertLess(abs(left - (128 - right)), 4)

    def test_with_the_picture_the_time_of_day_is_where_the_track_number_was(self):
        state = {**self.STATE, 'track': 3, 'tracks': 12, 'tagPicture': 'A1'}
        for mode, box in (('mix', (40, 51, 77, 64)), ('full', (64, 53, 128, 64))):
            radio = self.screens.render({**state, 'mode': mode}, 0)
            album = self.screens.render({**state, 'mode': mode, 'broadcast': False}, 0)
            self.assertNotEqual(radio.crop(box).tobytes(), album.crop(box).tobytes(), mode)
            self.assertGreater(lit(radio, box), 5, mode)
            # (another minute: only that place changes)
            later = self.screens.render({**state, 'mode': mode, 'time': '14:36'}, 0)
            self.assertNotEqual(radio.crop(box).tobytes(), later.crop(box).tobytes(), mode)
            self.assertEqual(radio.crop((0, 0, 128, 50)).tobytes(), later.crop((0, 0, 128, 50)).tobytes(), mode)

    def test_without_a_time_of_day_the_usual_picture_stays(self):
        state = {**self.STATE, 'mode': 'mix', 'time': ''}
        self.assertEqual(self.screens.render(state, 0).tobytes(), self.screens.render({**state, 'broadcast': False}, 0).tobytes())


class CheckTest(unittest.TestCase):
    """The picture of the user is taken only when it is 1 bit and 128 x 64 already: nothing is converted."""

    def png(self, image):
        import io
        buffer = io.BytesIO()
        image.save(buffer, format='PNG')
        return buffer.getvalue()

    def drawing_on_white(self):
        image = Image.new('RGB', (128, 64), 'white')
        for x in range(40, 90):
            for y in range(20, 44):
                image.putpixel((x, y), (0, 0, 0))
        return image

    def test_a_1bit_picture_of_128_x_64_is_taken_as_it_is(self):
        out = render.check_picture(self.png(self.drawing_on_white()))
        self.assertEqual((out.size, out.mode), ((128, 64), '1'))
        self.assertEqual(out.getpixel((64, 32)), 0, 'nothing is turned around: the black drawing stays black')
        self.assertEqual(out.getpixel((2, 2)), 255, 'and the white ground stays lit')
        # (a real 1-bit PNG, and a grey-scale one with only 0 and 255, are taken too)
        bits = Image.new('1', (128, 64), 1)
        self.assertEqual(render.check_picture(self.png(bits)).tobytes(), bits.tobytes())
        self.assertEqual(render.check_picture(self.png(Image.new('L', (128, 64), 255))).getpixel((0, 0)), 255)

    def test_any_other_size_is_refused_not_scaled(self):
        for size in ((256, 128), (127, 64), (128, 63), (64, 128), (50, 100)):
            with self.assertRaises(render.PictureError) as caught:
                render.check_picture(self.png(Image.new('RGB', size, 'white')))
            self.assertEqual(caught.exception.code, 'bad_size', size)

    def test_grey_colour_and_transparency_are_refused(self):
        grey = Image.new('L', (128, 64), 255)
        grey.putpixel((5, 5), 128)
        coloured = Image.new('RGB', (128, 64), 'white')
        coloured.putpixel((5, 5), (255, 0, 0))
        clear = Image.new('RGBA', (128, 64), (255, 255, 255, 255))
        clear.putpixel((5, 5), (255, 255, 255, 0))
        for image in (grey, coloured, clear, Image.new('L', (128, 64), 254), Image.new('L', (128, 64), 1)):
            with self.assertRaises(render.PictureError) as caught:
                render.check_picture(self.png(image))
            self.assertEqual(caught.exception.code, 'not_1bit')

    def test_the_picture_of_a_tag_must_be_128_x_50(self):
        out = render.check_picture(self.png(Image.new('1', (128, 50), 1)), 128, 50)
        self.assertEqual((out.size, out.mode), ((128, 50), '1'))
        with self.assertRaises(render.PictureError) as caught:
            render.check_picture(self.png(Image.new('1', (128, 64), 1)), 128, 50)
        self.assertEqual(caught.exception.code, 'bad_size')
        with self.assertRaises(render.PictureError):
            render.check_picture(self.png(Image.new('1', (128, 50), 1)))

    def test_what_is_no_picture_is_refused(self):
        with self.assertRaises(Exception):
            render.check_picture(b'this is not a picture')

    def test_the_program_checks_a_file_and_says_why_it_does_not_take_it(self):
        import contextlib
        import io
        import json
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            src = os.path.join(tmp, 'in.png')
            dst = os.path.join(tmp, 'out.png')

            def check(data):
                with open(src, 'wb') as handle:
                    handle.write(data)
                if os.path.exists(dst):
                    os.remove(dst)
                out = io.StringIO()
                with contextlib.redirect_stdout(out):
                    code = oled.main(['--check', src, dst])
                last = out.getvalue().strip().splitlines()[-1] if out.getvalue().strip() else '{}'
                return code, json.loads(last).get('code')

            self.assertEqual(check(self.png(self.drawing_on_white()))[0], 0)
            with Image.open(dst) as image:
                self.assertEqual((image.size, image.mode), ((128, 64), '1'))
            self.assertEqual(check(self.png(Image.new('RGB', (256, 128), 'white'))), (3, 'bad_size'))
            self.assertEqual(check(self.png(Image.new('L', (128, 64), 100))), (3, 'not_1bit'))
            self.assertEqual(check(b'no picture'), (3, 'bad_picture'))
            self.assertFalse(os.path.exists(dst))
            # (a picture of a tag: 128 x 50 with --picture-size, and that size only)
            with open(src, 'wb') as handle:
                handle.write(self.png(Image.new('1', (128, 50), 1)))
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(oled.main(['--check', src, dst, '--picture-size', '128x50']), 0)
                self.assertEqual(oled.main(['--check', src, dst]), 3)
            with Image.open(dst) as image:
                self.assertEqual(image.size, (128, 50))


class ShowTest(unittest.TestCase):
    """--show: one picture on the display, the program ends."""

    def test_a_picture_that_is_not_there_is_an_error_not_a_blank_display(self):
        screens = render.Screens(128, 64, pictures=render.Pictures('/nowhere', None, 128, 64))
        import argparse
        args = argparse.Namespace(show='idle', bus=1, address='0x3C', controller='ssd1306', width=128, height=64, rotate=False, contrast=127)
        self.assertEqual(oled.show_picture(args, screens), 3)

    def test_the_settings_of_the_extension_say_which_display(self):
        import argparse
        import tempfile
        with tempfile.TemporaryDirectory() as tmp:
            settings = os.path.join(tmp, 'oled.json')
            with open(settings, 'w', encoding='utf8') as handle:
                json.dump({'controller': 'sh1106', 'size': '128x32', 'address': '0x3D', 'rotate': True, 'contrast': 40}, handle)
            args = argparse.Namespace(settings=settings, controller='ssd1306', height=64, address='0x3C', rotate=False, contrast=127)
            got = oled.settings_args(args)
            self.assertEqual((got.controller, got.height, got.address, got.rotate, got.contrast), ('sh1106', 32, '0x3D', True, 40))
            # (no file: what the arguments say stays)
            args = argparse.Namespace(settings=os.path.join(tmp, 'none.json'), controller='ssd1306', height=64, address='0x3C', rotate=False, contrast=127)
            got = oled.settings_args(args)
            self.assertEqual((got.controller, got.height, got.address, got.rotate, got.contrast), ('ssd1306', 64, '0x3C', False, 127))


if __name__ == '__main__':
    unittest.main()
