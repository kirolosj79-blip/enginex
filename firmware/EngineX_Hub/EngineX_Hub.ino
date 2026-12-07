/*
  EngineX · Center Hub firmware (ESP32 classic — e.g. ESP32 DevKit V1 / WROOM-32)
  ------------------------------------------------------------------------------
  One ESP32 runs both leg boards and streams everything to the EngineX app over
  WiFi (WebSocket, port 81). Each leg board carries: battery + regulator,
  MPU6050 (I2C), EMG sensor → analog MUX (CD4051 / 74HC4051) → hub ADC,
  and optionally a comparator whose reference comes from the hub DAC (the
  threshold you drag in the app).

  Libraries (Arduino IDE → Library Manager):
    • "WebSockets" by Markus Sattler (Links2004)   ≥ 2.4
    • "ArduinoJson" by Benoit Blanchon              ≥ 7.0
  Board package: "esp32" by Espressif ≥ 3.0  (Tools → Board → ESP32 Dev Module)

  Protocol = exactly what the app expects (see README):
    hub → app  [{"leg":"R","fs":500,"mux":-1,"bat":3.92,"reg":3.31,"b":[[ax,ay,az,gx,gy,gz,emg,dig],...]},
                {"leg":"L",...}, {"hub":{"rssi":-48,"up":312}}]
    app → hub  {"leg":"R","cmd":"mux","ch":1} | {"leg":"R","cmd":"th","v":1.2}
               {"leg":"R","cmd":"limit","v":30,"x":0,"y":0,"z":0} | {"leg":"R","cmd":"cal"}
*/
#include <WiFi.h>
#include <Wire.h>
#include <WebSocketsServer.h>
#include <ArduinoJson.h>
#include <esp_wifi.h>

/* ============================ SETTINGS ============================ */
#define USE_AP 1                          // 1 = the hub makes its own WiFi (best in the clinic)
const char *AP_SSID = "EngineX-Hub";      //     laptop joins it → app IP 192.168.4.1
const char *AP_PASS = "enginex123";       //     (min 8 chars)
const char *STA_SSID = "YOUR_WIFI";       // 0 = join an existing router (IP printed on Serial)
const char *STA_PASS = "YOUR_PASSWORD";

#define FS_HZ 500            // samples per second per leg
#define BATCH 10             // rows per packet → 50 packets/s
#define USE_HW_COMPARATOR 1  // 1: MUX CH2 = comparator output (reference from DAC)
                             // 0: digital = (EMG volts ≥ threshold) computed here
#define BAT_DIV 2.0f         // battery  → 100k/100k divider → ADC
#define REG_DIV 2.0f         // regulator→ 100k/100k divider → ADC
#define ALPHA 0.98f          // complementary filter (gyro weight)

// Sensor mounting (board on the OUTER side of the thigh):
//   MPU  +Y points DOWN along the thigh, +X points FORWARD, +Z points OUTWARD.
// If a value moves the wrong way in the app, flip its sign here.
const float SIGN_X[2] = {+1, +1};   // flexion(+) / extension(−)   [R, L]
const float SIGN_Y[2] = {+1, -1};   // abduction(+) / adduction(−)
const float SIGN_Z[2] = {+1, -1};   // internal(+) / external(−) rotation

/* ============================== PINS ============================== */
//                       I2C SDA SCL | MUX S0 S1 | ADC(mux out) | BAT | REG | DAC(TH ref)
struct LegPins { int sda, scl, s0, s1, adc, bat, reg, dac; };
const LegPins PIN[2] = {
  /* R */ {21, 22, 13, 14, 34, 32, 36, 25},
  /* L */ {18, 19, 16, 17, 35, 33, 39, 26},
};
const int BUZZER = 27;   // active buzzer / vibration motor (HIGH = on) — sounds on limit
const int LED = 2;
// Only ADC1 pins (32-39) are used for analog: ADC2 does not work while WiFi is on.
// MUX: S2 → GND. X0 = not used (MPU is on I2C) · X1 = EMG analog · X2 = comparator out (≤3.3 V!)

/* ============================== STATE ============================= */
struct Row { float v[8]; };          // ax ay az gx gy gz emg dig   (NAN = not sent)
struct Leg {
  const char *name; TwoWire *w; bool mpuOk = false;
  float ax = 0, ay = 0, az = 0;      // angles (deg)
  float bgx = 0, bgy = 0, bgz = 0;   // gyro bias
  float offX = 0, offY = 0;          // standing offsets
  int mux = -1;                      // -1 auto, 0 MPU, 1 EMG analog, 2 EMG digital
  float th = 1.2f, lim = 30, lx = 0, ly = 0, lz = 0;
  bool over = false; float bat = 0, reg = 0;
  Row ring[256]; volatile uint16_t head = 0, tail = 0;
} leg[2];
portMUX_TYPE mux = portMUX_INITIALIZER_UNLOCKED;
WebSocketsServer ws(81);
volatile bool calReq[2] = {true, true};

/* ============================ MPU6050 ============================= */
bool mpuWrite(TwoWire *w, uint8_t r, uint8_t v) { w->beginTransmission(0x68); w->write(r); w->write(v); return w->endTransmission() == 0; }
bool mpuInit(Leg &L) {
  bool ok = mpuWrite(L.w, 0x6B, 0x00);   // wake
  ok &= mpuWrite(L.w, 0x19, 0x00);       // sample rate = 1 kHz
  ok &= mpuWrite(L.w, 0x1A, 0x03);       // DLPF 44 Hz
  ok &= mpuWrite(L.w, 0x1B, 0x08);       // gyro ±500 °/s → 65.5 LSB/(°/s)
  ok &= mpuWrite(L.w, 0x1C, 0x08);       // accel ±4 g → 8192 LSB/g
  return ok;
}
bool mpuRead(TwoWire *w, float &axg, float &ayg, float &azg, float &gx, float &gy, float &gz) {
  w->beginTransmission(0x68); w->write(0x3B);
  if (w->endTransmission(false) != 0) return false;
  if (w->requestFrom((uint16_t)0x68, (uint8_t)14) != 14) return false;
  int16_t d[7];
  for (int i = 0; i < 7; i++) { uint8_t h = w->read(), l = w->read(); d[i] = (int16_t)((h << 8) | l); }
  axg = d[0] / 8192.0f; ayg = d[1] / 8192.0f; azg = d[2] / 8192.0f;
  gx = d[4] / 65.5f; gy = d[5] / 65.5f; gz = d[6] / 65.5f;
  return true;
}
void calibrate(int i) {
  Leg &L = leg[i]; if (!L.mpuOk) return;
  float sx = 0, sy = 0, sz = 0, fx = 0, fy = 0; int n = 0;
  for (int k = 0; k < 300; k++) {
    float a, b, c, g1, g2, g3;
    if (mpuRead(L.w, a, b, c, g1, g2, g3)) {
      sx += g1; sy += g2; sz += g3;
      fx += atan2f(a, fabsf(b)) * RAD_TO_DEG; fy += atan2f(c, fabsf(b)) * RAD_TO_DEG; n++;
    }
    delay(2);
  }
  if (!n) return;
  L.bgx = sx / n; L.bgy = sy / n; L.bgz = sz / n; L.offX = fx / n; L.offY = fy / n;
  L.ax = L.ay = L.az = 0;
  Serial.printf("[%s] calibrated (stand still): offX=%.1f offY=%.1f\n", L.name, L.offX, L.offY);
}

/* ============================== MUX =============================== */
inline void muxSel(int i, int ch) { digitalWrite(PIN[i].s0, ch & 1); digitalWrite(PIN[i].s1, (ch >> 1) & 1); delayMicroseconds(6); }
inline float adcVolts(int pin) { return analogReadMilliVolts(pin) / 1000.0f; }

static inline float ang3(float x, float y, float z) {   // same combined angle as the app
  const float h = DEG_TO_RAD * 0.5f;
  float c1 = cosf(x * h), c2 = cosf(y * h), c3 = cosf(z * h), s1 = sinf(x * h), s2 = sinf(y * h), s3 = sinf(z * h);
  float w = fabsf(c1 * c2 * c3 - s1 * s2 * s3); if (w > 1) w = 1;
  return 2 * acosf(w) * RAD_TO_DEG;
}

/* ===================== SAMPLER TASK (FS_HZ, both legs) ===================== */
void sampleLeg(int i, float dt) {
  Leg &L = leg[i]; Row r; for (auto &v : r.v) v = NAN;
  const int m = L.mux;
  if ((m == -1 || m == 0) && L.mpuOk) {
    float a, b, c, g1, g2, g3;
    if (mpuRead(L.w, a, b, c, g1, g2, g3)) {
      // rates in body axes: flexion = about Z, abduction = about X, rotation = about Y
      float rFlex = (g3 - L.bgz), rAbd = (g1 - L.bgx), rRot = (g2 - L.bgy);
      float accFlex = atan2f(a, fabsf(b)) * RAD_TO_DEG - L.offX;    // forward tilt of the thigh
      float accAbd  = atan2f(c, fabsf(b)) * RAD_TO_DEG - L.offY;    // sideways tilt
      L.ax = ALPHA * (L.ax + rFlex * dt) + (1 - ALPHA) * accFlex;
      L.ay = ALPHA * (L.ay + rAbd * dt) + (1 - ALPHA) * accAbd;
      L.az = (L.az + rRot * dt) * 0.9995f;                    // gyro only, slowly pulled to 0 (no drift)
      r.v[0] = constrain(SIGN_X[i] * L.ax, -90, 90); r.v[1] = constrain(SIGN_Y[i] * L.ay, -90, 90); r.v[2] = constrain(SIGN_Z[i] * L.az, -90, 90);
      r.v[3] = SIGN_X[i] * rFlex; r.v[4] = SIGN_Y[i] * rAbd; r.v[5] = SIGN_Z[i] * rRot;
      float a3 = ang3(r.v[0], r.v[1], r.v[2]);
      L.over = a3 > L.lim || (L.lx && fabsf(r.v[0]) > L.lx) || (L.ly && fabsf(r.v[1]) > L.ly) || (L.lz && fabsf(r.v[2]) > L.lz);
    }
  }
  if (m == -1 || m == 1) { muxSel(i, 1); r.v[6] = adcVolts(PIN[i].adc); }
  if (m == -1 || m == 2) {
#if USE_HW_COMPARATOR
    muxSel(i, 2); r.v[7] = adcVolts(PIN[i].adc) > 1.6f ? 1 : 0;
#else
    if (isnan(r.v[6])) { muxSel(i, 1); r.v[7] = adcVolts(PIN[i].adc) >= L.th ? 1 : 0; }
    else r.v[7] = r.v[6] >= L.th ? 1 : 0;
#endif
  }
  portENTER_CRITICAL(&mux);
  uint16_t n = (L.head + 1) & 255;
  if (n != L.tail) { L.ring[L.head] = r; L.head = n; }     // drop if the network is too slow
  portEXIT_CRITICAL(&mux);
}
void samplerTask(void *) {
  TickType_t last = xTaskGetTickCount();
  const TickType_t period = pdMS_TO_TICKS(1000 / FS_HZ);
  uint32_t tPrev = micros(), n = 0;
  for (;;) {
    for (int i = 0; i < 2; i++) if (calReq[i]) { calReq[i] = false; calibrate(i); }
    uint32_t t = micros(); float dt = (t - tPrev) / 1e6f; tPrev = t;
    sampleLeg(0, dt); sampleLeg(1, dt);
    if (++n % 250 == 0) {   // battery / regulator ~2×/s
      for (int i = 0; i < 2; i++) { leg[i].bat = adcVolts(PIN[i].bat) * BAT_DIV; leg[i].reg = adcVolts(PIN[i].reg) * REG_DIV; }
    }
    digitalWrite(BUZZER, (leg[0].over || leg[1].over) ? HIGH : LOW);
    vTaskDelayUntil(&last, period);
  }
}

/* =========================== NETWORK ============================ */
int clientRssi() {
#if USE_AP
  wifi_sta_list_t l; if (esp_wifi_ap_get_sta_list(&l) == ESP_OK && l.num > 0) return l.sta[0].rssi; return 0;
#else
  return WiFi.RSSI();
#endif
}
void onWs(uint8_t num, WStype_t type, uint8_t *payload, size_t len) {
  if (type == WStype_CONNECTED) { Serial.printf("app #%u connected\n", num); return; }
  if (type != WStype_TEXT) return;
  JsonDocument d; if (deserializeJson(d, payload, len)) return;
  const char *lg = d["leg"] | "R"; int i = (lg[0] == 'L') ? 1 : 0; Leg &L = leg[i];
  const char *cmd = d["cmd"] | "";
  if (!strcmp(cmd, "mux"))   { int ch = d["ch"] | -1; L.mux = (ch < -1 || ch > 2) ? -1 : ch; }
  if (!strcmp(cmd, "th"))    { L.th = d["v"] | 1.2f; dacWrite(PIN[i].dac, (uint8_t)constrain(L.th / 3.3f * 255.0f, 0, 255)); }
  if (!strcmp(cmd, "limit")) { L.lim = d["v"] | 30.0f; L.lx = d["x"] | 0.0f; L.ly = d["y"] | 0.0f; L.lz = d["z"] | 0.0f; }
  if (!strcmp(cmd, "cal"))   calReq[i] = true;
  Serial.printf("[%s] %s\n", L.name, cmd);
}

static char out[9000];
static void fmt(char *&p, float v) { if (isnan(v)) p += sprintf(p, "null"); else p += sprintf(p, "%.2f", v); }
void sendFrame() {
  char *p = out; p += sprintf(p, "[");
  for (int i = 0; i < 2; i++) {
    Leg &L = leg[i];
    p += sprintf(p, "%s{\"leg\":\"%s\",\"fs\":%d,\"mux\":%d,\"bat\":%.2f,\"reg\":%.2f,\"b\":[", i ? "," : "", L.name, FS_HZ, L.mux, L.bat, L.reg);
    int k = 0;
    while (k < 40) {                                  // ≤ 40 rows per leg per frame
      Row r; bool have = false;
      portENTER_CRITICAL(&mux);
      if (L.tail != L.head) { r = L.ring[L.tail]; L.tail = (L.tail + 1) & 255; have = true; }
      portEXIT_CRITICAL(&mux);
      if (!have) break;
      p += sprintf(p, "%s[", k ? "," : "");
      for (int j = 0; j < 8; j++) { if (j) *p++ = ','; fmt(p, r.v[j]); }
      *p++ = ']'; k++;
    }
    p += sprintf(p, "]}");
  }
  static uint32_t lastHub = 0;
  if (millis() - lastHub > 1000) { lastHub = millis(); p += sprintf(p, ",{\"hub\":{\"rssi\":%d,\"up\":%lu}}", clientRssi(), (unsigned long)(millis() / 1000)); }
  p += sprintf(p, "]");
  ws.broadcastTXT(out, p - out);
}

/* ============================ SETUP ============================= */
void setup() {
  Serial.begin(115200); delay(200);
  pinMode(LED, OUTPUT); pinMode(BUZZER, OUTPUT);
  leg[0].name = "R"; leg[1].name = "L";
  leg[0].w = &Wire; leg[1].w = &Wire1;           // two I2C buses → both MPUs can stay at 0x68
  for (int i = 0; i < 2; i++) {
    pinMode(PIN[i].s0, OUTPUT); pinMode(PIN[i].s1, OUTPUT);
    analogSetPinAttenuation(PIN[i].adc, ADC_11db); analogSetPinAttenuation(PIN[i].bat, ADC_11db); analogSetPinAttenuation(PIN[i].reg, ADC_11db);
    leg[i].w->begin(PIN[i].sda, PIN[i].scl, 400000);
    leg[i].mpuOk = mpuInit(leg[i]);
    Serial.printf("[%s] MPU6050 %s\n", leg[i].name, leg[i].mpuOk ? "OK" : "NOT FOUND — check wiring");
    dacWrite(PIN[i].dac, (uint8_t)(leg[i].th / 3.3f * 255));
  }
#if USE_AP
  WiFi.mode(WIFI_AP); WiFi.softAP(AP_SSID, AP_PASS);
  Serial.printf("WiFi AP \"%s\" — app: hub IP %s, port 81\n", AP_SSID, WiFi.softAPIP().toString().c_str());
#else
  WiFi.mode(WIFI_STA); WiFi.begin(STA_SSID, STA_PASS);
  while (WiFi.status() != WL_CONNECTED) { delay(300); Serial.print('.'); }
  Serial.printf("\nConnected — app: hub IP %s, port 81\n", WiFi.localIP().toString().c_str());
#endif
  WiFi.setSleep(false);
  ws.begin(); ws.onEvent(onWs);
  xTaskCreatePinnedToCore(samplerTask, "sampler", 6144, nullptr, 3, nullptr, 1);
}

void loop() {
  ws.loop();
  static uint32_t t = 0;
  if (millis() - t >= 1000 * BATCH / FS_HZ) { t = millis(); if (ws.connectedClients() > 0) sendFrame(); digitalWrite(LED, (millis() / 250) & 1); }
}
