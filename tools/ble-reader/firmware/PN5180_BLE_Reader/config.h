// Settings of the PN5180 BLE reader. Change SHARED_KEY before you flash!
#pragma once

// ---- Pins (LOLIN32 Lite) -------------------------------------------------
// SPI uses the default VSPI pins of the ESP32: SCK 18, MISO 19, MOSI 23.
#define PIN_NSS      5    // PN5180 NSS
#define PIN_BUSY     4    // PN5180 BUSY
#define PIN_RST      26   // PN5180 RST (+ 100k pull-down to GND)
#define PIN_PN_EN    27   // enable pin of the 5 V boost converter (+ 100k pull-down to GND)
#define PIN_BTN      32   // push button to GND (internal pull-up), RTC pin: wakes the chip
#define PIN_VBAT     34   // battery divider 220k/220k, ADC1, input only
#define PIN_LED_G    21   // green LED -> 1k -> GND
#define PIN_LED_R    13   // red LED   -> 1k -> GND
#define PIN_LED_BLUE 22   // blue LED on the LOLIN32 Lite itself (active LOW)

// ---- Link to the Pi ------------------------------------------------------
// Must be the same text as in /etc/mupi-ble-nfc.key on the Pi.
// Create one:  python3 -c "import secrets; print(secrets.token_hex(16))"
#define SHARED_KEY   "CHANGE-ME-0123456789abcdef"

#define ADV_DURATION_MS  1500   // how long a new tag / a removed tag is announced
#define ADV_INTERVAL     80     // advertising interval in 0.625 ms units (80 = 50 ms)

// What happens when the tag is taken away again:
//   0 = one-shot: a tag is announced once when it is put on. Taking it away is not reported, the album plays on.
//   1 = presence: the reader also reports "tag removed" (and a sign of life every HEARTBEAT_MS while it lies there), so the
//       box can pause or stop the album when the tag goes (setting "On removal" of the NFC extension).
//       Costs more energy while a tag lies on the reader: it is looked for every POLL_PRESENT_MS.
#define PRESENCE_MODE    0
#define POLL_PRESENT_MS  500
#define HEARTBEAT_MS     10000  // presence mode only; the box counts a tag as gone after 2.5 times this without news
#define HEARTBEAT_ADV_MS 600
#define MISSES_FOR_GONE  2      // empty polls in a row before a tag counts as taken away (a single failed poll is no removal)

// ---- Reading -------------------------------------------------------------
#define POLL_ISO14443A   1      // NTAG, MIFARE (the usual tags and cards)
#define POLL_ISO15693    1      // ICODE SLIX etc.; 0 saves about half the energy per poll
#define POLL_MS          800    // time between two looks for a tag (light sleep in between)
#define PN_POWERUP_MS    10     // wait after the 5 V boost converter was switched on
#define GUARD_MS         4000   // a poll that takes longer is aborted (chip missing/hung)

// ---- Battery -------------------------------------------------------------
#define VBAT_DIVIDER     2.0f   // 220k/220k
#define VBAT_CAL         1.00f  // multiply until the serial monitor / a multimeter agree
#define BATTERY_EVERY    40     // measure every n polls (about every 30 s)
#define V_WARN           3.50f  // below: red blinking at every tag
#define V_CUTOFF         3.30f  // below: sleep until the button is pressed (protects the cell)

// ---- Button --------------------------------------------------------------
#define LONG_PRESS_MS    1500   // hold this long: send a test tag (0xDEADBEEF) to check the link

// 1 = print to the serial monitor (115200); costs a little energy, off for daily use
#define DEBUG_SERIAL     0
