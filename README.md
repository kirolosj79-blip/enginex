# EngineX · Adaptive — Motion & EMG Lab (React)

React + Vite version of the EngineX dashboard, plus the **Center Hub ESP32 firmware** that feeds it.

```
Leg R board ─┐   battery · regulator · MPU6050 · EMG → MUX → (ADC / comparator)
             ├──►  CENTER HUB ESP32  ──WiFi (WebSocket :81)──►  EngineX app (this project)
Leg L board ─┘
```

---

## 1 · Run the app

Needs Node.js 18+.

```bash
npm install
npm run dev          # → http://localhost:5173  (also on your LAN IP, printed in the terminal)
```

Production build:

```bash
npm run build        # → dist/
npm run preview      # serves dist/ on http://localhost:4173
```

> **Use `http://` (local), not an `https://` site.** Browsers block `ws://` connections from
> `https://` pages, and the hub speaks plain `ws://`. When the laptop is on the hub's own WiFi
> there is no internet, so everything the app needs is bundled (three.js, the anatomy model in
> `public/models/`). Only the Google font is online and it falls back to a system font.

Without hardware the app runs a **DEMO** stream (calm walking, 1 kHz per leg).

---

## 2 · Flash the Center Hub

`firmware/EngineX_Hub/EngineX_Hub.ino`

1. Arduino IDE → Boards Manager → **esp32 by Espressif** (3.x) → board **ESP32 Dev Module**.
2. Library Manager → **WebSockets** (Markus Sattler) and **ArduinoJson** (Benoit Blanchon, v7).
3. Settings at the top of the sketch:
   - `USE_AP 1` → the hub creates WiFi **EngineX-Hub** / `enginex123`, hub IP **192.168.4.1** (recommended).
   - `USE_AP 0` → joins your router (`STA_SSID`/`STA_PASS`); the IP is printed on Serial (115200).
   - `FS_HZ` (default 500 Hz per leg), `USE_HW_COMPARATOR`, divider ratios, axis signs.
4. Upload, open Serial Monitor — you should see `MPU6050 OK` for R and L and the IP.

### Wiring (ESP32 DevKit pins — change in the `PIN[]` table)

| Signal                         | Right leg | Left leg | Notes |
|--------------------------------|-----------|----------|-------|
| MPU6050 SDA / SCL              | 21 / 22   | 18 / 19  | two I²C buses → both MPUs stay at 0x68 (AD0 → GND) |
| MUX (CD4051/74HC4051) S0 / S1  | 13 / 14   | 16 / 17  | S2 → GND, INH/EN → GND, VCC 3.3 V |
| MUX common out → ADC           | 34        | 35       | ADC1 only (ADC2 is dead while WiFi is on) |
| MUX X1                         | EMG analog out | EMG analog out | 0–3.3 V |
| MUX X2                         | comparator out | comparator out | **must be ≤ 3.3 V** |
| Comparator reference (threshold) | DAC 25  | DAC 26   | the app's threshold slider drives it |
| Battery → 100k/100k divider    | 32        | 33       | `BAT_DIV 2.0` |
| Regulator out → 100k/100k divider | 36 (VP) | 39 (VN) | `REG_DIV 2.0` |
| Buzzer / vibration (both legs) | 27        |          | ON while a leg is over its limit |

**All boards share GND with the hub.** MUX channel 0 is "MPU only" (the MPU itself is on I²C).
No comparator on your board? Set `USE_HW_COMPARATOR 0` → the hub compares EMG volts with the threshold.

### Sensor mounting
Board on the **outer side of the thigh**: MPU **+Y down the thigh, +X forward, +Z outward**.
If an angle moves the wrong way in the app, flip `SIGN_X / SIGN_Y / SIGN_Z` for that leg.
The hub zeroes the angles at power-up — **the patient stands still for ~1 s**. You can re-zero any
time from the app: **Boards → Calibrate both legs**.

---

## 3 · Connect

1. Power the hub → laptop joins WiFi **EngineX-Hub**.
2. `npm run dev` → open http://localhost:5173
3. **Boards** → hub IP `192.168.4.1`, port `81` → **Save & connect live**.
   The topology card turns **ONLINE**, both legs show **2/2** and the rate.

---

## 4 · Protocol (if you keep your own ESP32 code)

Open a WebSocket server on port 81 and broadcast, ~50 times per second:

```json
[{"leg":"R","fs":500,"mux":-1,"bat":3.92,"reg":3.31,
  "b":[[ax,ay,az,gx,gy,gz,emgV,dig], ...]},
 {"leg":"L", ...},
 {"hub":{"rssi":-48,"up":312}}]
```

- `ax, ay, az` — signed degrees: X flexion(+)/extension(−), Y abduction, Z rotation.
- `gx, gy, gz` — °/s (optional; the app derives them if `null`).
- `emgV` — volts 0–3.3 (raw ADC 0–4095 also accepted). `dig` — 0/1.
- Use `null` for anything the selected MUX channel doesn't carry.

Commands from the app (always carry `"leg"`):

```json
{"leg":"R","cmd":"mux","ch":1}      // -1 auto, 0 MPU, 1 EMG analog, 2 EMG digital
{"leg":"R","cmd":"th","v":1.20}     // EMG threshold (V)
{"leg":"L","cmd":"limit","v":30,"x":0,"y":0,"z":0}
{"leg":"R","cmd":"cal"}             // re-zero the MPU
```

---

## Project layout

```
src/
  core/engine.js      data engine: ring buffers, demo, hub WebSocket, limits, CSV
  core/strip.js       fast canvas strip charts
  core/insights.js    rule-based "AI insights" from the live data
  three/avatar.js     3-D anatomical hologram (three.js)
  components/         AvatarCard · LegPanel · Gauge · Chart
  App.jsx             top bar · hub topology · symmetry · boards dialog
public/models/        anatomy model (BodyParts3D © DBCLS, CC BY 4.0 — keep the credit)
firmware/EngineX_Hub/ Center Hub firmware (ESP32, Arduino)
```
