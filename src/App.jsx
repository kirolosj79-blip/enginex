import { useEffect, useState } from 'react';
import { engine, startEngine, refreshStatus, setMode, toggleRec, exportCSV, winStats, clamp, batPct, mmss, send } from './core/engine.js';
import { useTick } from './hooks/useTick.js';
import AvatarCard from './components/AvatarCard.jsx';
import LegPanel from './components/LegPanel.jsx';
import Chart from './components/Chart.jsx';

startEngine();
// keep link/freshness flags current for every component
setInterval(() => refreshStatus(performance.now()), 100);

/* ---------- top bar ---------- */
function TopBar({ view, setView, mode, onMode, openModal }) {
  const now = useTick(250);
  const [patient, setPatient] = useState('');
  const rec = engine.REC.on;
  return (
    <header className="topbar">
      <div className="brand">
        <svg className="logo" viewBox="0 0 48 48" fill="none">
          <defs><linearGradient id="lg1" x1="0" y1="0" x2="48" y2="48"><stop stopColor="#3ee0ff" /><stop offset="1" stopColor="#4d7cff" /></linearGradient></defs>
          <path d="M24 3 42 13.5v21L24 45 6 34.5v-21z" stroke="url(#lg1)" strokeWidth="2.2" fill="rgba(62,224,255,.06)" />
          <path d="M16 16l16 16M32 16 16 32" stroke="url(#lg1)" strokeWidth="3" strokeLinecap="round" />
          <circle cx="24" cy="24" r="3" fill="#ffa640" />
        </svg>
        <div><h1>Engine<span>X</span> · Adaptive</h1><small>Motion &amp; EMG Lab</small></div>
      </div>
      <div className="seg">
        {[['R', 'Right Leg'], ['L', 'Left Leg'], ['B', 'Both · Linked']].map(([v, t]) => (
          <button key={v} data-v={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}><i />{t}</button>
        ))}
      </div>
      <div className="tools">
        <div className="field"><label>Patient</label><input value={patient} onChange={(e) => setPatient(e.target.value)} placeholder="Name / ID" /></div>
        <div className="field clock" style={{ color: rec ? '#ff8fa3' : undefined }}>{rec ? '● ' + mmss((now - engine.REC.t0) / 1000) : mmss((now - engine.T0) / 1000)}</div>
        <button className={'btn mode' + (mode === 'live' ? ' live' : '')} title="Switch between demo stream and the live center hub" onClick={onMode}><b>{mode === 'live' ? 'LIVE' : 'DEMO'}</b></button>
        <button className={'btn rec' + (rec ? ' on' : '')} onClick={toggleRec}><span className="dot" /><span>{rec ? 'Stop' : 'Record'}</span></button>
        <button className="btn" title="Export recorded session to CSV" onClick={() => exportCSV(patient)}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3" /></svg>CSV</button>
        <button className="btn primary" onClick={openModal}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M5 12.5a10 10 0 0 1 14 0M8.5 16a5 5 0 0 1 7 0M2 9a15 15 0 0 1 20 0" /><circle cx="12" cy="19.5" r="1.2" fill="currentColor" /></svg>Boards</button>
      </div>
    </header>
  );
}

/* ---------- center hub topology ---------- */
function HubCard({ view, setView }) {
  const now = useTick(100);
  const { HUB, LEGS, T0 } = engine;
  const hs = HUB.status, hf = now - HUB.lastPkt < 1500;
  const hp = hs === 'demo' ? ['DEMO', ''] : hs === 'live' && hf ? ['ONLINE', 'ok'] : hs === 'connecting' ? ['CONNECTING', 'wait'] : hs === 'live' ? ['NO DATA', 'bad'] : ['OFFLINE', 'bad'];
  let nodes = 0, rate = 0;
  for (const L of [LEGS.R, LEGS.L]) { if (L._fresh) nodes++; rate += L.fs; }
  const up = HUB.up != null && hs === 'live' ? HUB.up : (now - (hs === 'demo' ? T0 : HUB.t0)) / 1000;
  const node = (s, x) => {
    const L = LEGS[s], pct = Math.round(batPct(L));
    return (
      <g className={`hn n${s}` + (view === 'B' || view === s ? ' sel' : '') + (L._fresh ? '' : ' off')} onClick={() => setView(s)}>
        <rect x={x} y="22" width="222" height="88" rx="14" />
        <text className="t1" x={x + 16} y="46">LEG {s} · BOARD</text>
        <text className="t2" x={x + 16} y="70">{L._fresh ? `🔋 ${pct}% · reg ${L.reg.toFixed(2)} V` : 'no data'}</text>
        <text className="t2 dim" x={x + 16} y="92">{`MUX ${L.mux === 'auto' ? 'AUTO' : 'CH' + L.mux} · ${L.fs} Hz`}</text>
      </g>
    );
  };
  return (
    <div className="glass hub-card">
      <div className="card-h"><div><div className="eyebrow">System topology</div><h3>Center Hub · ESP32</h3></div><span className={'pill ' + hp[1]}>{hp[0]}</span></div>
      <svg className="hub-svg" viewBox="0 0 900 132">
        <path className={'hw' + (LEGS.R._fresh ? ' on' : '')} id="hubWR" d="M232 66 H338" />
        <path className={'hw' + (LEGS.L._fresh ? ' on' : '')} id="hubWL" d="M562 66 H668" />
        <text className="t1" x="285" y="56" textAnchor="middle">LINK</text><text className="t1" x="615" y="56" textAnchor="middle">LINK</text>
        {node('R', 10)}
        <g className="hn nH"><rect x="338" y="6" width="224" height="120" rx="16" />
          <text className="t1" x="354" y="30">CENTER HUB · ESP32</text>
          <text className="t2" x="354" y="56">{`WiFi ${Math.round(HUB.rssi)} dBm → app`}</text>
          <text className="t2" x="354" y="80">{`${nodes}/2 legs · ${rate} Hz`}</text>
          <text className="t2 dim" x="354" y="104">{`up ${mmss(up)} · ${HUB.pk.toLocaleString()} frames`}</text></g>
        {node('L', 668)}
      </svg>
    </div>
  );
}

/* ---------- bilateral symmetry (linked mode) ---------- */
const SYM = [['3D', 'a3', 'Joint angle', 90], ['X', 'ax', 'Flexion', 90], ['Y', 'ay', 'Abduction', 90], ['Z', 'az', 'Rotation', 90], ['EMG', 'dig', 'Activation', 1]];
function Symmetry() {
  const now = useTick(150);
  const { LEGS } = engine, t0 = now - 3000;
  const rows = SYM.map(([k, key, n, mx]) => {
    const f = key === 'dig' ? (x) => x : Math.abs;
    const a = f(winStats(LEGS.R, key, t0).mean), b = f(winStats(LEGS.L, key, t0).mean);
    const si = clamp(100 - (Math.abs(a - b) / Math.max(1e-3, (a + b) / 2)) * 100, 0, 100);
    const w = (v) => clamp((v / mx) * 100 * (mx === 90 ? 2 : 1), 1, 100) + '%';
    return { k, n, si, wa: w(a), wb: w(b) };
  });
  const all = rows.reduce((x, r) => x + r.si, 0) / rows.length;
  return (
    <div id="symmetry" className="glass">
      <div>
        <div className="card-h"><div><div className="eyebrow">Linked mode · R ⟷ L</div><h3>Bilateral Symmetry</h3></div></div>
        <div className="si-big" style={{ margin: '12px 0 14px' }}><b>{Math.round(all)}%</b><span className="hint">overall symmetry index (last 3 s)</span></div>
        <div className="sym-rows">
          {rows.map((r) => (
            <div key={r.k} className="sym-row"><span className="lbl">{r.k} · {r.n}</span>
              <div className="sym-bars"><i className="r" style={{ width: r.wa }} /><i className="l" style={{ width: r.wb }} /></div><b>{Math.round(r.si)}%</b></div>
          ))}
        </div>
      </div>
      <div className="chart">
        <div className="chart-label"><span>3D joint angle · R vs L (°)</span><span className="lg"><span style={{ '--c': 'var(--R)' }}><i />Right</span><span style={{ '--c': 'var(--L)' }}><i />Left</span></span></div>
        <Chart h={190} make={() => ({ min: 0, max: 90, grid: [0, 30, 60, 90], fmt: (v) => v + '°', win: 8, series: [{ L: engine.LEGS.R, key: 'a3', color: '#3ee0ff', lw: 1.8 }, { L: engine.LEGS.L, key: 'a3', color: '#b48cff', lw: 1.8 }] })} />
      </div>
    </div>
  );
}

/* ---------- connect-the-hub dialog ---------- */
function BoardsModal({ open, close, setModeState }) {
  const [ip, setIp] = useState(engine.HUB.ip);
  const [port, setPort] = useState(engine.HUB.port);
  if (!open) return null;
  return (
    <div className="modal open" onClick={(e) => { if (e.target.classList.contains('modal')) close(); }}>
      <div className="box glass">
        <div className="card-h"><div><div className="eyebrow">Center Hub ESP32 · WiFi WebSocket</div><h2>Connect the center hub</h2></div><button className="icon-btn" onClick={close}>Close ✕</button></div>
        <div className="form">
          <label style={{ gridColumn: 'span 2' }}>CENTER HUB IP (ESP32 that runs both leg boards)<input value={ip} onChange={(e) => setIp(e.target.value)} placeholder="192.168.4.1" /></label>
          <label>WS port<input value={port} onChange={(e) => setPort(e.target.value)} placeholder="81" /></label>
        </div>
        <div className="row">
          <button className="btn" onClick={() => { setMode('demo'); setModeState('demo'); close(); engine.toast('Demo · center hub simulated · calm walking'); }}>Use demo stream</button>
          <button className="btn primary" onClick={() => {
            if (!ip.trim()) { engine.toast('Enter the center hub IP'); return; }
            setMode('live', ip, port); setModeState('live'); close();
          }}>Save &amp; connect live</button>
        </div>
        {engine.mode === 'live' && (
          <div className="row" style={{ marginTop: 10 }}>
            <button className="btn" onClick={() => { send(engine.LEGS.R, { cmd: 'cal' }); send(engine.LEGS.L, { cmd: 'cal' }); engine.toast('Calibrating — patient stands still for 1 s'); }}>Calibrate both legs (stand still)</button>
          </div>
        )}
        <h4>Topology</h4>
        <pre>{`Leg R board ─┐                       (battery · regulator · MPU6050 · EMG → ADC/TH · MUX)
             ├──►  CENTER HUB ESP32  ──WiFi──►  this app
Leg L board ─┘     one WebSocket, every packet tagged "leg":"R" | "L"`}</pre>
        <h4>Hub → App (JSON over WebSocket)</h4>
        <pre>{`// batch (recommended) — each row: [angX, angY, angZ, gyrX, gyrY, gyrZ, emgVolt, emgDigital]
{"leg":"R","fs":500,"mux":-1,"b":[[42.1,11.8,17.5,180,-12,30,1.42,1], ...],"bat":3.92,"reg":3.31}

// both legs in one frame + hub status
[{"leg":"R","b":[...]},{"leg":"L","b":[...]},{"hub":{"rssi":-48,"up":312}}]

// angles are signed: X + = flexion, − = extension. mux: 0=MPU 1=EMG-A 2=EMG-D -1=AUTO`}</pre>
        <h4>App → Hub (commands)</h4>
        <pre>{`{"leg":"R","cmd":"mux","ch":1}
{"leg":"R","cmd":"th","v":1.20}
{"leg":"L","cmd":"limit","v":30,"x":0,"y":0,"z":0}
{"leg":"R","cmd":"cal"}            // re-zero the MPU (stand still)`}</pre>
      </div>
    </div>
  );
}

/* ---------- app ---------- */
export default function App() {
  const [view, setViewS] = useState('R');
  const [present, setPresent] = useState(false);
  const [modal, setModal] = useState(false);
  const [mode, setModeState] = useState('demo');
  const [toast, setToast] = useState({ msg: '', show: false });

  const setView = (v) => { engine.view = v; setViewS(v); window.dispatchEvent(new CustomEvent('ex-view', { detail: v })); };

  useEffect(() => {
    let h;
    engine.onToast = (msg) => { setToast({ msg, show: true }); clearTimeout(h); h = setTimeout(() => setToast((t) => ({ ...t, show: false })), 2200); };
    const key = (e) => { if (e.key === 'Escape') setPresent(false); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    const b = document.body.classList;
    b.remove('view-R', 'view-L', 'view-B'); b.add('view-' + view);
    b.toggle('present', present);
  }, [view, present]);

  return (
    <>
      <div className="bg" />
      <TopBar view={view} setView={setView} mode={mode} openModal={() => setModal(true)}
        onMode={() => { if (mode === 'demo') setModal(true); else { setMode('demo'); setModeState('demo'); } }} />
      <main className="layout">
        <AvatarCard view={view} present={present} setPresent={setPresent} />
        <section className="panels">
          <HubCard view={view} setView={setView} />
          <Symmetry />
          <div className="legs">
            <LegPanel side="R" />
            <LegPanel side="L" />
          </div>
        </section>
      </main>
      <BoardsModal open={modal} close={() => setModal(false)} setModeState={setModeState} />
      <div className={'toast glass' + (toast.show ? ' show' : '')}>{toast.msg}</div>
    </>
  );
}
