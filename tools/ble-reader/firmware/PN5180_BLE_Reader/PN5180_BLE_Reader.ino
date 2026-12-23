// PN5180 -> Bluetooth LE NFC reader for the MuPiBox (LOLIN32 Lite, battery powered)
//
// How it works
//   * The chip sleeps (light sleep) and wakes every POLL_MS. For a look at the field it switches the 5 V boost
//     converter on, resets the PN5180, asks for a tag and switches everything off again.
//   * A tag is announced as one signed, non-connectable BLE advertisement (no pairing, no connection) for
//     ADV_DURATION_MS. The Pi (pi/mupi-ble-nfc-bridge.py) listens, checks the signature and types the UID like a
//     keyboard, so the NFC extension of the box reads it as a "USB reader" (HID).
//   * A tag that stays on the reader is announced once; it must be taken away before it counts again.
//   * PRESENCE_MODE 1 (config.h): taking the tag away is announced too ("gone"), and a sign of life is sent now and then.
//   * Button: short press = show the battery on the LED, hold = send a test tag.
//
// Libraries: "PN5180 Library" by Andreas Trappmann (1.8.x). BLE comes with the ESP32 Arduino core (2.0.x or 3.x).
// Board: "WEMOS LOLIN32 Lite", partition scheme "Huge APP" (the Bluedroid BLE stack is big).
//
// Payload of the advertisement (manufacturer data, company id 0xFFFF):
//   version(1)=1 | seq(2, LE) | battery %(1) | uidLen<<4 | flags (1) | uid (uidLen, as the Pi types it) | mac(4)
//   flags: bits 0-1 tech (1 = ISO 14443 A, 2 = ISO 15693), bit 2 = the tag was taken away, bit 3 = presence mode
//   mac = first 4 bytes of HMAC-SHA256(SHARED_KEY, everything before it)

#include <Arduino.h>
#include <SPI.h>
#include <PN5180.h>
#include <PN5180ISO14443.h>
#include <PN5180ISO15693.h>
#include <BLEDevice.h>
#include <BLEAdvertising.h>
#include <esp_sleep.h>
#include <esp_timer.h>
#include <esp_arduino_version.h>
#include <driver/gpio.h>
#include <driver/rtc_io.h>
#include "mbedtls/md.h"
#include "config.h"

#if DEBUG_SERIAL
#define LOG(...) Serial.printf(__VA_ARGS__)
#else
#define LOG(...) ((void)0)
#endif

// What has to survive a software restart (the chip restarts after every announcement to get a clean BLE stack).
struct Persist {
  uint32_t magic;
  uint16_t seq;        // counter of the announcements
  char blocked[24];    // UID (hex) of the tag that was announced and is still on the reader
  uint8_t lastUid[10]; // the same as bytes, for the "gone" message
  uint8_t lastLen;
  uint8_t lastTech;
  uint8_t misses;      // empty polls in a row
  uint16_t sinceBeat;  // polls since the last announcement of the tag on the reader
};
RTC_NOINIT_ATTR Persist rtc;
static const uint32_t MAGIC = 0x4D504E33;

PN5180ISO14443 nfcA(PIN_NSS, PIN_BUSY, PIN_RST);
PN5180ISO15693 nfcV(PIN_NSS, PIN_BUSY, PIN_RST);

static float gVbat = 0;
static uint32_t gPolls = 0;
static esp_timer_handle_t gGuard = nullptr;

// ---------------------------------------------------------------- LEDs ---

static void leds(bool green, bool red) {
  digitalWrite(PIN_LED_G, green ? HIGH : LOW);
  digitalWrite(PIN_LED_R, red ? HIGH : LOW);
}

static void blueLed(bool on) { digitalWrite(PIN_LED_BLUE, on ? LOW : HIGH); }  // active LOW

static void blinkRed(int times) {
  for (int i = 0; i < times; i++) {
    leds(false, true);
    delay(150);
    leds(false, false);
    delay(150);
  }
}

// ------------------------------------------------------------- battery ---

static float readVbat() {
  uint32_t sum = 0;
  for (int i = 0; i < 16; i++) {
    sum += analogReadMilliVolts(PIN_VBAT);
    delayMicroseconds(300);
  }
  return (sum / 16.0f) / 1000.0f * VBAT_DIVIDER * VBAT_CAL;
}

// Rough charge of a LiPo cell by its voltage at rest.
static uint8_t batteryPercent(float v) {
  static const float table[][2] = {{4.20f, 100}, {4.10f, 90}, {4.00f, 78}, {3.90f, 60}, {3.80f, 42},
                                   {3.70f, 25},  {3.60f, 12}, {3.50f, 5},  {3.30f, 0}};
  const int n = sizeof(table) / sizeof(table[0]);
  if (v >= table[0][0]) return 100;
  for (int i = 1; i < n; i++) {
    if (v >= table[i][0]) {
      float f = (v - table[i][0]) / (table[i - 1][0] - table[i][0]);
      return (uint8_t)(table[i][1] + f * (table[i - 1][1] - table[i][1]) + 0.5f);
    }
  }
  return 0;
}

// green: > 3.90 V (about 60 %), green+red (orange): > 3.70 V, red: > 3.50 V, red blinking: below.
// No battery (USB only, the divider reads about 0 V): green and red alternate.
static void showBattery(float v) {
  if (v < 2.0f) {
    for (int i = 0; i < 3; i++) { leds(true, false); delay(200); leds(false, true); delay(200); }
  } else if (v < V_WARN) {
    blinkRed(5);
  } else if (v >= 3.90f) {
    leds(true, false); delay(1500);
  } else if (v >= 3.70f) {
    leds(true, true); delay(1500);
  } else {
    leds(false, true); delay(1500);
  }
  leds(false, false);
}

// Below the cut-off voltage the chip stops reading and sleeps until the button is pressed.
static void checkBattery() {
  LOG("battery %.2f V (%u %%)\n", gVbat, batteryPercent(gVbat));
  if (gVbat > 2.0f && gVbat < V_CUTOFF) {
    digitalWrite(PIN_PN_EN, LOW);
    blinkRed(5);
    rtc_gpio_pullup_en((gpio_num_t)PIN_BTN);
    esp_sleep_enable_ext0_wakeup((gpio_num_t)PIN_BTN, 0);
    esp_deep_sleep_start();
  }
}

// ------------------------------------------------------------------ PN5180 ---

// A poll that hangs (the library waits for the chip without a time limit) must not drain the battery:
// the guard timer switches the 5 V off and sleeps for 30 s.
static void guardFired(void *) {
  digitalWrite(PIN_PN_EN, LOW);
  esp_sleep_enable_timer_wakeup(30ULL * 1000000ULL);
  esp_deep_sleep_start();
}

static void setupGuard() {
  esp_timer_create_args_t args = {};
  args.callback = guardFired;
  args.name = "pn-guard";
  esp_timer_create(&args, &gGuard);
}

static String toHex(const uint8_t *data, uint8_t len) {
  static const char digits[] = "0123456789ABCDEF";
  String s;
  for (uint8_t i = 0; i < len; i++) {
    s += digits[data[i] >> 4];
    s += digits[data[i] & 15];
  }
  return s;
}

// One look at the field. Returns true and fills uid/len/tech when a tag is there. The uid is in the order the
// NFC extension of the box shows it (ISO 15693: most significant byte first).
static bool pollTag(uint8_t *uid, uint8_t &len, uint8_t &tech) {
  bool found = false;
  esp_timer_start_once(gGuard, (uint64_t)GUARD_MS * 1000ULL);
  digitalWrite(PIN_PN_EN, HIGH);
  delay(PN_POWERUP_MS);

#if POLL_ISO14443A
  nfcA.reset();
  if (nfcA.setupRF()) {
    uint8_t buf[10] = {0};
    uint8_t n = nfcA.readCardSerial(buf);  // 4 or 7 bytes, 0 = nothing there
    if (n >= 4) {
      len = n > 7 ? 7 : n;
      memcpy(uid, buf, len);
      tech = 1;
      found = true;
    }
  }
  nfcA.setRF_off();
#endif

#if POLL_ISO15693
  if (!found) {
    nfcV.reset();
    if (nfcV.setupRF()) {
      uint8_t raw[8] = {0};
      if (nfcV.getInventory(raw) == ISO15693_EC_OK) {
        for (int i = 0; i < 8; i++) uid[i] = raw[7 - i];  // the chip answers least significant byte first
        len = 8;
        tech = 2;
        found = true;
      }
    }
    nfcV.setRF_off();
  }
#endif

  digitalWrite(PIN_RST, LOW);   // chip in reset
  digitalWrite(PIN_PN_EN, LOW); // 5 V off
  esp_timer_stop(gGuard);
  return found;
}

// --------------------------------------------------------------------- BLE ---

static void hmac4(const uint8_t *msg, size_t len, uint8_t *out) {
  uint8_t full[32];
  const mbedtls_md_info_t *info = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
  mbedtls_md_hmac(info, (const unsigned char *)SHARED_KEY, strlen(SHARED_KEY), msg, len, full);
  memcpy(out, full, 4);
}

#define FLAG_GONE 0x04
#define FLAG_PRESENCE 0x08
static const uint8_t PRESENCE_FLAG = PRESENCE_MODE ? FLAG_PRESENCE : 0;

// Announces one message as a non-connectable advertisement for `durationMs`.
static void announce(const uint8_t *uid, uint8_t len, uint8_t flags, uint32_t durationMs) {
  uint8_t pl[2 + 5 + 10 + 4];
  size_t n = 0;
  pl[n++] = 0xFF;  // company id 0xFFFF (not assigned: free for tests and private use)
  pl[n++] = 0xFF;
  const uint8_t *body = pl + n;
  uint16_t seq = ++rtc.seq;
  pl[n++] = 1;  // version
  pl[n++] = seq & 0xFF;
  pl[n++] = seq >> 8;
  pl[n++] = batteryPercent(gVbat);
  pl[n++] = (uint8_t)((len << 4) | (flags & 0x0F));
  memcpy(pl + n, uid, len);
  n += len;
  uint8_t mac[4];
  hmac4(body, (pl + n) - body, mac);
  memcpy(pl + n, mac, 4);
  n += 4;

#if ESP_ARDUINO_VERSION_MAJOR >= 3
  String data;
  data.concat((const char *)pl, (unsigned int)n);
#else
  std::string data((const char *)pl, n);
#endif

  blueLed(true);
  BLEDevice::init("");
  BLEAdvertising *adv = BLEDevice::getAdvertising();
  BLEAdvertisementData ad;
  ad.setManufacturerData(data);
  adv->setAdvertisementType(ADV_TYPE_NONCONN_IND);
  adv->setAdvertisementData(ad);
  adv->setScanResponse(false);
  adv->setMinInterval(ADV_INTERVAL);
  adv->setMaxInterval(ADV_INTERVAL);
  adv->start();
  delay(durationMs);
  adv->stop();
  blueLed(false);
  LOG("announced seq %u uid %s\n", seq, toHex(uid, len).c_str());
}

// ------------------------------------------------------------------ Button ---

static void waitButtonReleased() {
  while (digitalRead(PIN_BTN) == LOW) delay(10);
  delay(30);
}

// Short press: battery on the LED. Hold on: a test tag (0xDEADBEEF) is announced, which shows whether the link to the Pi works.
static void handleButton() {
  delay(20);  // debounce
  if (digitalRead(PIN_BTN) != LOW) return;
  gVbat = readVbat();
  uint32_t t0 = millis();
  showBattery(gVbat);
  if (digitalRead(PIN_BTN) == LOW && millis() - t0 >= LONG_PRESS_MS) {
    static const uint8_t test[4] = {0xDE, 0xAD, 0xBE, 0xEF};
    announce(test, 4, 1 | PRESENCE_FLAG, ADV_DURATION_MS);
    waitButtonReleased();
    ESP.restart();
  }
  waitButtonReleased();
}

// ------------------------------------------------------------------- Sleep ---

static void sleepFor(uint32_t ms) {
#if DEBUG_SERIAL
  Serial.flush();
#endif
  esp_sleep_enable_timer_wakeup((uint64_t)ms * 1000ULL);
  gpio_wakeup_enable((gpio_num_t)PIN_BTN, GPIO_INTR_LOW_LEVEL);
  esp_sleep_enable_gpio_wakeup();
  esp_light_sleep_start();
}

// ------------------------------------------------------------------- Main ---

void setup() {
  setCpuFrequencyMhz(80);  // enough for SPI and BLE, saves current
#if DEBUG_SERIAL
  Serial.begin(115200);
#endif
  pinMode(PIN_PN_EN, OUTPUT);
  digitalWrite(PIN_PN_EN, LOW);
  pinMode(PIN_LED_G, OUTPUT);
  pinMode(PIN_LED_R, OUTPUT);
  pinMode(PIN_LED_BLUE, OUTPUT);
  leds(false, false);
  blueLed(false);
  pinMode(PIN_BTN, INPUT_PULLUP);
  analogSetPinAttenuation(PIN_VBAT, ADC_11db);

  if (rtc.magic != MAGIC) {
    rtc.magic = MAGIC;
    rtc.seq = (uint16_t)esp_random();
    rtc.blocked[0] = 0;
  }

  nfcA.begin();  // sets the pins and starts SPI (the second call is harmless)
  nfcV.begin();
  digitalWrite(PIN_RST, LOW);  // keep the chip in reset until the first poll
  setupGuard();

  gVbat = readVbat();
  checkBattery();
  if (esp_sleep_get_wakeup_cause() == ESP_SLEEP_WAKEUP_EXT0 || esp_reset_reason() == ESP_RST_POWERON) {
    showBattery(gVbat);  // pressed the button out of the cut-off sleep, or the battery was just connected
  }
}

void loop() {
  if (digitalRead(PIN_BTN) == LOW) handleButton();

  if (gPolls++ % BATTERY_EVERY == 0) {
    gVbat = readVbat();  // the 5 V boost converter is off: no sag from the load
    checkBattery();
  }

  uint8_t uid[10] = {0};
  uint8_t len = 0, tech = 0;
  uint32_t interval = POLL_MS;
  if (pollTag(uid, len, tech)) {
    rtc.misses = 0;
    String hex = toHex(uid, len);
    if (strcmp(rtc.blocked, hex.c_str()) != 0) {
      // a tag that was put on now
      strncpy(rtc.blocked, hex.c_str(), sizeof(rtc.blocked) - 1);
      rtc.blocked[sizeof(rtc.blocked) - 1] = 0;
      memcpy(rtc.lastUid, uid, len);
      rtc.lastLen = len;
      rtc.lastTech = tech;
      rtc.sinceBeat = 0;
      if (gVbat > 2.0f && gVbat < V_WARN) blinkRed(2);
      announce(uid, len, tech | PRESENCE_FLAG, ADV_DURATION_MS);
      ESP.restart();  // clean BLE stack for the next message; `rtc` survives
    }
#if PRESENCE_MODE
    interval = POLL_PRESENT_MS;
    if (++rtc.sinceBeat >= HEARTBEAT_MS / POLL_PRESENT_MS) {  // sign of life
      rtc.sinceBeat = 0;
      announce(rtc.lastUid, rtc.lastLen, rtc.lastTech | PRESENCE_FLAG, HEARTBEAT_ADV_MS);
      ESP.restart();
    }
#endif
  } else if (rtc.blocked[0]) {
    if (++rtc.misses >= MISSES_FOR_GONE) {  // the tag was taken away
      rtc.blocked[0] = 0;
      rtc.misses = 0;
#if PRESENCE_MODE
      announce(rtc.lastUid, rtc.lastLen, rtc.lastTech | FLAG_GONE | PRESENCE_FLAG, ADV_DURATION_MS);
      ESP.restart();
#endif
    } else {
      interval = POLL_PRESENT_MS;  // look again soon
    }
  }
  sleepFor(interval);
}
