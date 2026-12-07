// EngineX data engine — framework-free. Holds the ring buffers for both legs,
// the demo generator, the Center-Hub WebSocket link, limits / alarms and recording.
// React components read from it (10 Hz refresh) and the 3-D avatar reads it every frame.

export const CAP = 16384; // ring buffer length (power of two)
export const KEYS = ['ax', 'ay', 'az', 'a3', 'gx', 'gy', 'gz', 'emg', 'dig', 'ov'];
export const AX = [
  { k: 'x', c: '#ff6b8b', n: 'Flexion / Ext.', dir: ['FLEX', 'EXT'] },
  { k: 'y', c: '#3dffa8', n: 'Abduction / Add.', dir: ['ABD', 'ADD'] },
  { k: 'z', c: '#4da3ff', n: 'Rotation', dir: ['INT', 'EXT'] },
];
export const MUXN = ['MPU6050', 'EMG analog', 'EMG digital'];
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const store = {
  get(k, d) { try { return localStorage.getItem(k) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* ignore */ } },
};

/* Combined joint angle from X, Y, Z (deg): Euler(X→Y→Z) → quaternion → θ = 2·acos(|w|) */
export function ang3(x, y, z) {
  const h = Math.PI / 360;
  const c1 = Math.cos(x * h), c2 = Math.cos(y * h), c3 = Math.cos(z * h);
  const s1 = Math.sin(x * h), s2 = Math.sin(y * h), s3 = Math.sin(z * h);
  const w = c1 * c2 * c3 - s1 * s2 * s3;
  return (2 * Math.acos(Math.min(1, Math.abs(w))) * 180) / Math.PI;
}

function makeLeg(side) {
  const L = {
    side, name: side === 'R' ? 'Right' : 'Left', color: side === 'R' ? '#3ee0ff' : '#b48cff',
    t: new Float64Array(CAP), head: 0, n: 0,
    last: { ax: 0, ay: 0, az: 0, a3: 0, gx: 0, gy: 0, gz: 0, emg: 0, dig: 0, ov: 0 },
    bat: 4.08, reg: 3.3, rssi: -52, fs: 0, cnt: 0, pk: 0,
    mux: 'auto', muxActive: 0, th: 1.2, mount: 'thigh',
    limit: +store.get('ex_lim' + side, 30), lim: { x: 0, y: 0, z: 0 },
    viol: false, violUntil: 0, violN: 0, violPeak: 0, sound: true, lastBeep: 0,
    status: 'demo', lastPkt: 0, prevAng: null, fsHint: 500, _fresh: false, _st: ['DEMO', ''],
  };
  KEYS.forEach((k) => (L[k] = new Float32Array(CAP)));
  return L;
}

const LEGS = { R: makeLeg('R'), L: makeLeg('L') };
const HUB = { ip: store.get('ex_hubIp', ''), port: store.get('ex_port', '81'), ws: null, status: 'demo', want: false, rssi: -48, up: null, pk: 0, lastPkt: 0, t0: performance.now() };
const REC = { on: false, rows: [], t0: 0 };

export const engine = {
  LEGS, HUB, REC, T0: performance.now(),
  mode: 'demo', view: 'R', avMode: 'walk', rotate: true, ai: null,
  layers: { skin: true, muscles: true, skeleton: true, organs: false, vessels: false, nerves: false },
  onToast: () => {},
  toast(m) { this.onToast(m); },
};

/* ---------------- alert sound ---------------- */
let AC = null;
if (typeof document !== 'undefined')
  document.addEventListener('pointerdown', () => { try { if (AC && AC.state === 'suspended') AC.resume(); } catch { /* */ } }, { capture: true });
export function beep() {
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
    o.type = 'sine'; o.frequency.setValueAtTime(880, t); o.frequency.setValueAtTime(1175, t + 0.12);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
    o.connect(g).connect(AC.destination); o.start(t); o.stop(t + 0.3);
  } catch { /* */ }
}

/* ---------------- buffers ---------------- */
export function push(L, t, s) {
  if (s.ax != null && s.a3 == null) s.a3 = ang3(s.ax, s.ay ?? 0, s.az ?? 0);
  if (s.a3 != null) {
    const lm = L.lim;
    const ov = s.a3 > L.limit || (lm.x && Math.abs(s.ax) > lm.x) || (lm.y && Math.abs(s.ay ?? 0) > lm.y) || (lm.z && Math.abs(s.az ?? 0) > lm.z);
    s.ov = ov ? 1 : 0;
    if (ov) {
      if (t > L.violUntil) { L.violN++; L.violPeak = 0; if (L.sound && t - L.lastBeep > 900) { L.lastBeep = t; beep(); } }
      if (s.a3 > L.violPeak) L.violPeak = s.a3;
      L.violUntil = t + 450;
    }
    L.viol = ov;
  }
  const i = L.head; L.t[i] = t;
  for (const k of KEYS) {
    const v = s[k];
    if (v === undefined || v === null || Number.isNaN(v)) L[k][i] = NaN;
    else { L[k][i] = v; L.last[k] = v; }
  }
  L.head = (i + 1) & (CAP - 1); if (L.n < CAP) L.n++; L.cnt++;
  if (REC.on && REC.rows.length < 3e6)
    REC.rows.push([(t - REC.t0).toFixed(2), L.side, s.ax, s.ay, s.az, s.a3, s.gx, s.gy, s.gz, s.emg, s.dig, s.ov, L.limit, L.mux === 'auto' ? 'auto' : L.mux]);
}
function clearLeg(L) { L.head = 0; L.n = 0; L.t.fill(0); }
export function winStats(L, key, t0) {
  let n = 0, sum = 0, sq = 0, mx = -Infinity, idx = (L.head - 1) & (CAP - 1);
  for (let j = 0; j < L.n; j++) {
    if (L.t[idx] < t0) break;
    const v = L[key][idx];
    if (v === v) { n++; sum += v; sq += v * v; if (v > mx) mx = v; }
    idx = (idx - 1) & (CAP - 1);
  }
  return { n, mean: n ? sum / n : 0, rms: n ? Math.sqrt(sq / n) : 0, max: n ? mx : 0 };
}
export const muxHas = (L, ch) => L.mux === 'auto' || L.mux === ch;

/* ---------------- commands (app → hub) ---------------- */
const thT = {}, limT = {};
export function send(L, obj) {
  if (HUB.ws && HUB.ws.readyState === 1) { try { HUB.ws.send(JSON.stringify(Object.assign({ leg: L.side }, obj))); } catch { /* */ } }
}
export function setTh(L, v) { L.th = v; clearTimeout(thT[L.side]); thT[L.side] = setTimeout(() => send(L, { cmd: 'th', v: +v.toFixed(3) }), 120); }
export function sendLimit(L) { clearTimeout(limT[L.side]); limT[L.side] = setTimeout(() => send(L, { cmd: 'limit', v: L.limit, x: L.lim.x || 0, y: L.lim.y || 0, z: L.lim.z || 0 }), 150); }
export function setLimit(L, v) { L.limit = v; store.set('ex_lim' + L.side, v); sendLimit(L); }
export function setMux(L, ch) {
  L.mux = ch; if (ch !== 'auto') L.muxActive = ch;
  send(L, { cmd: 'mux', ch: ch === 'auto' ? -1 : ch });
  engine.toast(`Board ${L.side}: MUX → ${ch === 'auto' ? 'AUTO scan' : 'CH' + ch + ' · ' + MUXN[ch]}`);
}

/* ---------------- DEMO: calm walking gait ---------------- */
const DEMO = { last: {} };
const GAIT_T = 1.6;
function genSample(L, t) {
  const R = L.side === 'R', rom = R ? 1 : 0.88;
  const u = t / 1000 / GAIT_T + (R ? 0 : 0.5), idx = Math.floor(u), p = u - idx, W = (2 * Math.PI) / GAIT_T, TP = 2 * Math.PI;
  let g = 1 + 0.05 * Math.sin(idx * 12.9898 + (R ? 0 : 3.1));
  if (idx % (R ? 7 : 9) === 3) g = 1.5; // occasional over-long step → shows the limit alarm
  const n = () => Math.random() - 0.5;
  const s = {}, ch = L.mux === 'auto' ? -1 : L.mux;
  if (ch === -1 || ch === 0) {
    s.ax = clamp(rom * (7 + 18 * g * Math.cos(TP * (p - 0.05))), -90, 90) + n() * 0.3;
    s.ay = rom * (3 + 2.5 * Math.sin(TP * p + 1)) + n() * 0.2;
    s.az = rom * (4 * Math.sin(TP * p + 2)) + n() * 0.2;
    s.gx = -rom * 18 * g * W * Math.sin(TP * (p - 0.05)) + n() * 2;
    s.gy = rom * 2.5 * W * Math.cos(TP * p + 1) + n() * 1.5;
    s.gz = rom * 4 * W * Math.cos(TP * p + 2) + n() * 1.5;
  }
  const dp = Math.min(Math.abs(p - 0.04), 1 - Math.abs(p - 0.04));
  const env = Math.exp(-Math.pow(dp / 0.075, 2)) * g * (R ? 1 : 0.8) + 0.25 * Math.exp(-Math.pow((p - 0.58) / 0.05, 2));
  const v = clamp(0.18 + 2.0 * env * (0.55 + 0.7 * Math.random()) + n() * 0.08, 0, 3.3);
  if (ch === -1 || ch === 1) s.emg = v;
  if (ch === -1 || ch === 2) s.dig = v >= L.th ? 1 : 0;
  push(L, t, s);
}
function demoTick() {
  const now = performance.now();
  for (const L of [LEGS.R, LEGS.L]) {
    if (L.status !== 'demo') continue;
    let t = DEMO.last[L.side] || now - 20, k = 0;
    while (t < now && k < 200) { t += 1; k++; genSample(L, t); } // 1 kHz
    DEMO.last[L.side] = t; L.lastPkt = now; L.pk++;
    if (L.mux === 'auto') L.muxActive = Math.floor(now / 400) % 3;
    L.bat = Math.max(3.45, L.bat - 0.000004 * (L.side === 'R' ? 1 : 1.4));
    L.reg = 3.3 + (Math.random() - 0.5) * 0.012;
    L.rssi += (Math.round(-52 - (L.side === 'L' ? 6 : 0) + (Math.random() - 0.5) * 6) - L.rssi) * 0.2;
  }
  if (HUB.status === 'demo') { HUB.lastPkt = now; HUB.pk++; HUB.rssi += (Math.round(-47 + (Math.random() - 0.5) * 5) - HUB.rssi) * 0.2; }
}

/* ---------------- LIVE: Center Hub ESP32 (one WebSocket for both legs) ---------------- */
function legsStatus(st) { for (const L of [LEGS.R, LEGS.L]) L.status = st; }
function connectHub() {
  disconnectHub();
  if (!HUB.ip) { HUB.status = 'off'; legsStatus('off'); return; }
  HUB.want = true; HUB.status = 'connecting'; legsStatus('connecting');
  let ws;
  try { ws = new WebSocket(`ws://${HUB.ip}:${HUB.port || 81}/`); } catch { HUB.status = 'off'; legsStatus('off'); return; }
  HUB.ws = ws;
  ws.onopen = () => {
    HUB.status = 'live'; HUB.t0 = performance.now(); legsStatus('live'); engine.toast('Center hub connected');
    for (const L of [LEGS.R, LEGS.L]) { send(L, { cmd: 'th', v: L.th }); send(L, { cmd: 'mux', ch: L.mux === 'auto' ? -1 : L.mux }); sendLimit(L); }
  };
  ws.onmessage = (ev) => handleHub(ev.data);
  ws.onclose = () => {
    if (HUB.ws !== ws) return;
    HUB.ws = null; HUB.status = HUB.want ? 'connecting' : 'off'; legsStatus(HUB.status);
    if (HUB.want) setTimeout(() => { if (HUB.want && engine.mode === 'live') connectHub(); }, 2000);
  };
  ws.onerror = () => {};
}
function disconnectHub() { HUB.want = false; if (HUB.ws) { const w = HUB.ws; HUB.ws = null; try { w.close(); } catch { /* */ } } }
function handleHub(raw) {
  let d; try { d = JSON.parse(raw); } catch { return; }
  HUB.lastPkt = performance.now(); HUB.pk++;
  for (const p of Array.isArray(d) ? d : [d]) {
    if (p && p.hub) { const h = p.hub; if (h.rssi != null) HUB.rssi = +h.rssi; if (h.up != null) HUB.up = +h.up; }
    const L = p && LEGS[String(p.leg || '').toUpperCase()];
    if (L) handleLeg(L, p);
  }
}
const toV = (v) => (v == null ? undefined : v > 3.6 ? (v * 3.3) / 4095 : v);
function handleLeg(L, d) {
  const now = performance.now(); L.lastPkt = now; L.pk++;
  if (d.bat != null) L.bat = +d.bat; if (d.reg != null) L.reg = +d.reg; if (d.rssi != null) L.rssi = +d.rssi; if (d.fs) L.fsHint = +d.fs;
  if (d.mux != null) L.muxActive = d.mux < 0 ? L.muxActive : d.mux;
  const one = (t, a) => {
    const s = { ax: a[0], ay: a[1], az: a[2], gx: a[3], gy: a[4], gz: a[5], emg: toV(a[6]), dig: a[7] };
    for (const k of ['ax', 'ay', 'az']) if (s[k] != null) s[k] = clamp(+s[k], -90, 90);
    if (s.gx == null && s.ax != null && L.prevAng) {
      const dt = (t - L.prevAng.t) / 1000 || 1e-3;
      s.gx = (s.ax - L.prevAng.ax) / dt; s.gy = (s.ay - L.prevAng.ay) / dt; s.gz = (s.az - L.prevAng.az) / dt;
    }
    if (s.ax != null) L.prevAng = { t, ax: s.ax, ay: s.ay, az: s.az };
    if (s.dig == null && s.emg != null && L.mux === 'auto') s.dig = s.emg >= L.th ? 1 : 0;
    push(L, t, s);
  };
  if (Array.isArray(d.b)) { const fs = d.fs || L.fsHint || 500, n = d.b.length; d.b.forEach((r, j) => one(now - ((n - 1 - j) * 1000) / fs, r)); }
  else if (d.ang || d.gyr || d.emg != null || d.adc != null || d.dig != null) {
    const a = d.ang || [], g = d.gyr || [];
    one(now, [a[0], a[1], a[2], g[0], g[1], g[2], d.emg ?? d.adc, d.dig]);
  }
}
export function setMode(m, ip, port) {
  engine.mode = m;
  for (const L of [LEGS.R, LEGS.L]) { clearLeg(L); L.prevAng = null; L.pk = 0; L.lastPkt = 0; }
  if (m === 'demo') { disconnectHub(); HUB.status = 'demo'; legsStatus('demo'); DEMO.last = {}; }
  else {
    if (ip != null) { HUB.ip = ip.trim(); store.set('ex_hubIp', HUB.ip); }
    if (port != null) { HUB.port = String(port).trim() || '81'; store.set('ex_port', HUB.port); }
    HUB.pk = 0; HUB.up = null; connectHub();
  }
}

/* ---------------- status helpers used by the UI ---------------- */
export function refreshStatus(now) {
  for (const L of [LEGS.R, LEGS.L]) {
    const fresh = now - L.lastPkt < 1500;
    L._fresh = fresh;
    L._st = L.status === 'demo' ? ['DEMO', ''] : L.status === 'live' && fresh ? ['ONLINE', 'ok'] : L.status === 'connecting' ? ['CONNECTING', 'wait'] : L.status === 'live' ? ['NODE SILENT', 'bad'] : ['OFFLINE', 'bad'];
  }
}
export const batPct = (L) => clamp(((L.bat - 3.3) / 0.9) * 100, 0, 100);
export const mmss = (s) => String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(Math.floor(s % 60)).padStart(2, '0');

/* ---------------- recording ---------------- */
export function toggleRec() {
  REC.on = !REC.on;
  if (REC.on) { REC.rows = []; REC.t0 = performance.now(); engine.toast('Recording both boards…'); }
  else engine.toast(`Recorded ${REC.rows.length.toLocaleString()} samples`);
}
export function exportCSV(patient) {
  if (!REC.rows.length) { engine.toast('Nothing recorded yet — press Record first'); return; }
  const head = 'time_ms,leg,angle_x,angle_y,angle_z,angle_3d,speed_x,speed_y,speed_z,emg_v,emg_digital,over_limit,limit_deg,mux\n';
  const f = (v) => (v == null || Number.isNaN(v) ? '' : typeof v === 'number' ? +v.toFixed(3) : v);
  const body = REC.rows.map((r) => r.map(f).join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([head + body], { type: 'text/csv' }));
  const p = (patient || 'session').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'session';
  a.download = `EngineX_${p}_${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ---------------- start background timers once ---------------- */
let started = false;
export function startEngine() {
  if (started) return; started = true;
  setInterval(demoTick, 20);
  setInterval(() => { for (const L of [LEGS.R, LEGS.L]) { L.fs = L.cnt; L.cnt = 0; } }, 1000);
}
