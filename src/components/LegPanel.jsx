import { useState } from 'react';
import { engine, AX, MUXN, clamp, muxHas, winStats, setTh, setLimit, sendLimit, setMux, beep, batPct } from '../core/engine.js';
import { useTick } from '../hooks/useTick.js';
import Chart from './Chart.jsx';
import Gauge from './Gauge.jsx';

export default function LegPanel({ side }) {
  const L = engine.LEGS[side];
  const now = useTick(100);
  const [, force] = useState(0);
  const lv = L.last, HUB = engine.HUB;
  const hasM = muxHas(L, 0), hasA = muxHas(L, 1), hasD = muxHas(L, 2);
  const st = L._st || ['DEMO', ''], fresh = L._fresh;
  const pct = batPct(L);
  const viol = now < L.violUntil && hasM;
  const idle = (ch) => () => `MUX on CH${L.mux} · ${MUXN[ch]} idle`;
  const r = winStats(L, 'emg', now - 250), p = winStats(L, 'emg', now - 3000), act = winStats(L, 'dig', now - 3000);
  const ov = winStats(L, 'ov', now - 10000);
  const emgOn = lv.dig > 0.5 && (hasA || hasD);
  const act2 = L.mux === 'auto' ? L.muxActive : L.mux;
  const wcls = (i, h) => 'w' + (h ? ' on' : '') + (act2 === i ? ' hot' : '');
  const emgChip = !(hasA || hasD) ? 'MUX IDLE' : hasA && !hasD ? 'ANALOG ONLY' : hasD && !hasA ? 'DIGITAL ONLY' : 'STREAMING';

  return (
    <div className="leg" id={'leg-' + side} style={{ '--lc': `var(--${side})` }}>
      {/* ---------- header ---------- */}
      <div className={'leg-head glass' + (viol ? ' over' : '')}>
        <div className="lh-left">
          <div className="leg-badge">{side}</div>
          <div>
            <div className="lh-title">{L.name} Leg · Board {side}</div>
            <div className="lh-sub">{L.status === 'demo' ? 'Leg node → Center hub · demo (calm walk)' : `Leg node → Center hub ${HUB.ip || '—'}`}</div>
          </div>
        </div>
        <div className="lh-stats">
          <div className="stat"><span className="k">Safety</span><span className={'pill ' + (viol ? 'bad blink' : 'ok')}>{viol ? `⚠ OVER ${Math.round(L.violPeak)}° > ${L.limit}°` : 'IN RANGE'}</span></div>
          <div className="stat"><span className="k">Link</span><span className={'pill ' + st[1]}>{st[0]}</span></div>
          <div className="stat"><span className="k">Battery</span><span className="v"><span className="batt"><i style={{ width: pct + '%', background: pct < 20 ? 'var(--red)' : pct < 45 ? 'var(--orange)' : 'var(--green)' }} /></span><b>{Math.round(pct)}%</b></span></div>
          <div className="stat"><span className="k">Cell</span><b>{L.bat.toFixed(2)} V</b></div>
          <div className="stat"><span className="k">Regulator</span><b>{L.reg.toFixed(2)} V</b></div>
          <div className="stat"><span className="k">Hub WiFi</span><b>{Math.round(HUB.rssi)} dBm</b></div>
          <div className="stat"><span className="k">Rate</span><b>{L.fs} Hz</b></div>
        </div>
      </div>

      {/* ---------- MPU ---------- */}
      <div className="card glass c-mpu">
        <div className="card-h"><div><div className="eyebrow">MUX CH0 · IMU</div><h3>MPU6050 · Joint Angle &amp; Speed</h3></div><span className={'chip' + (hasM ? '' : ' idle')}>{hasM ? 'STREAMING' : 'MUX IDLE'}</span></div>
        <div className="gauges">
          <Gauge big title="3D ANGLE" color="#e9f3ff" mag={lv.a3} lim={L.limit} num={Math.round(lv.a3) + '°'} dir={viol ? 'OVER LIMIT' : 'SAFE'} name="Combined X·Y·Z" sub={'limit ' + L.limit + '°'} over={viol} />
          {AX.map((a) => {
            const v = lv['a' + a.k], mag = Math.abs(v), g = lv['g' + a.k], lim = L.lim[a.k];
            return <Gauge key={a.k} title={a.k.toUpperCase() + '-AXIS'} color={a.c} mag={mag} lim={lim} num={Math.round(mag) + '°'}
              dir={mag < 1 ? 'NEUTRAL' : v >= 0 ? a.dir[0] : a.dir[1]} name={a.n} sub={(g >= 0 ? '+' : '') + Math.round(g) + ' °/s'} over={!!(lim && mag > lim && hasM)} />;
          })}
        </div>
        <div className="limit-box">
          <div className="lb-main">
            <div className="lb-top"><span className="eyebrow">Safe limit · 3D joint angle</span><b>{L.limit}°</b></div>
            <input type="range" min="5" max="90" step="1" value={L.limit} onChange={(e) => { setLimit(L, +e.target.value); force((x) => x + 1); }} />
            <div className="lim-axes">
              <span className="hint">Per-axis max (optional)</span>
              {['x', 'y', 'z'].map((k) => (
                <label key={k}>{k.toUpperCase()}<input type="number" min="1" max="90" placeholder="off" defaultValue={L.lim[k] || ''}
                  onChange={(e) => { L.lim[k] = clamp(+e.target.value || 0, 0, 90); sendLimit(L); }} /></label>
              ))}
            </div>
          </div>
          <div className="lb-side">
            <div className="es" title="Click to reset"><span className="k">Violations</span><b style={{ cursor: 'pointer' }} onClick={() => { L.violN = 0; engine.toast(`Board ${side}: violations reset`); }}>{L.violN}</b></div>
            <div className="es"><span className="k">Over · 10 s</span><b>{Math.round(ov.mean * 100)}%</b></div>
            <label className="snd"><input type="checkbox" defaultChecked={L.sound} onChange={(e) => { L.sound = e.target.checked; if (L.sound) beep(); }} /> Sound alert</label>
          </div>
        </div>
        <div className="chart">
          <div className="chart-label"><span>Angle (°) · drag the red limit</span>
            <span className="lg"><span style={{ '--c': '#e9f3ff' }}><i />3D</span>{AX.map((a) => <span key={a.k} style={{ '--c': a.c }}><i />{a.k.toUpperCase()}</span>)}</span></div>
          <Chart h={170} make={() => ({
            min: -30, max: 90, grid: [-30, 0, 30, 60, 90], fmt: (v) => v + '°', idle: idle(0),
            drag: { get: () => L.limit, set: (v) => setLimit(L, Math.round(v)), min: 5, max: 90, label: (v) => 'LIMIT ' + Math.round(v) + '°', zone: true },
            series: [...AX.map((a) => ({ L, key: 'a' + a.k, color: a.c, lw: 1.3, glow: 3 })), { L, key: 'a3', color: '#e9f3ff', lw: 2.2, glow: 10 }],
          })} />
        </div>
        <div className="chart">
          <div className="chart-label"><span>Angular speed (°/s)</span><span className="lg">{AX.map((a) => <span key={a.k} style={{ '--c': a.c }}><i />ω{a.k}</span>)}</span></div>
          <Chart h={104} make={() => ({ auto: true, autoMin: 60, fmt: (v) => Math.round(v), idle: idle(0), series: AX.map((a) => ({ L, key: 'g' + a.k, color: a.c, lw: 1.2, glow: 3 })) })} />
        </div>
      </div>

      {/* ---------- EMG ---------- */}
      <div className="card glass c-emg">
        <div className="card-h"><div><div className="eyebrow">MUX CH1 · CH2 · ADC</div><h3>EMG · Analog → Digital</h3></div><span className={'chip' + (hasA || hasD ? '' : ' idle')}>{emgChip}</span></div>
        <div className="emg-stats">
          <div className="es"><span className="k">Live</span><b>{lv.emg.toFixed(2)} V</b></div>
          <div className="es"><span className="k">RMS</span><b>{r.rms.toFixed(2)} V</b></div>
          <div className="es"><span className="k">Peak 3s</span><b>{p.max.toFixed(2)} V</b></div>
          <div className="es"><span className="k">Active</span><b>{Math.round(act.mean * 100)}%</b></div>
          <div className={'es state' + (emgOn ? ' on' : '')}><span className="k">Muscle</span><b>{emgOn ? 'ACTIVE' : 'REST'}</b></div>
        </div>
        <div className="chart">
          <div className="chart-label"><span>Analog signal (V) · drag threshold</span><span className="lg"><span style={{ '--c': '#ffa640' }}><i />EMG</span><span style={{ '--c': '#ff5470' }}><i />TH</span></span></div>
          <Chart h={200} make={() => ({
            min: 0, max: 3.3, grid: [0, 1, 2, 3], fmt: (v) => v.toFixed(1), idle: idle(1),
            drag: { get: () => L.th, set: (v) => setTh(L, v), min: 0.05, max: 3.25, label: (v) => 'TH ' + v.toFixed(2) + ' V' },
            series: [{ L, key: 'emg', color: '#ffa640', fill: true, lw: 1.1, glow: 4 }],
          })} />
        </div>
        <div className="chart">
          <div className="chart-label"><span>Digital output (ADC ≥ threshold)</span><span className="lg"><span style={{ '--c': '#3dffa8' }}><i />0 / 1</span></span></div>
          <Chart h={80} make={() => ({ min: -0.15, max: 1.15, grid: [0, 1], fmt: (v) => v, idle: idle(2), series: [{ L, key: 'dig', color: '#3dffa8', fill: true, lw: 1.6 }] })} />
        </div>
        <div className="th-row">Threshold<input type="range" min="0.05" max="3.25" step="0.01" value={L.th} onChange={(e) => setTh(L, +e.target.value)} /><b>{L.th.toFixed(2)} V</b></div>
      </div>

      {/* ---------- board map + MUX ---------- */}
      <div className="card glass c-board">
        <div className="card-h"><div><div className="eyebrow">Hardware map · Board {side}</div><h3>Power &amp; signal path</h3></div><span className="chip">{L.mux === 'auto' ? 'MUX AUTO · CH' + L.muxActive : 'MUX CH' + L.mux}</span></div>
        <div className="board-wrap">
          <svg className="board-svg" viewBox="0 0 560 214">
            <path className="w pwr" d="M130 37 H170" /><path className="w pwr" d="M290 37 H410" />
            <path className={wcls(0, hasM)} d="M130 95 H300" />
            <path className={wcls(1, hasA)} d="M130 141 H300" />
            <path className={'w' + (hasD ? ' on' : '')} d="M70 160 V187 H150" />
            <path className={wcls(2, hasD)} d="M260 187 H300" />
            <path className="w on hot" d="M370 141 H410" />
            <g className="node"><rect x="10" y="14" width="120" height="46" rx="10" /><text className="t1" x="22" y="32">BATTERY</text><text className="t2" x="22" y="50">{`${L.bat.toFixed(2)}V · ${Math.round(pct)}%`}</text></g>
            <g className="node"><rect x="170" y="14" width="120" height="46" rx="10" /><text className="t1" x="182" y="32">REGULATOR</text><text className="t2" x="182" y="50">{`${L.reg.toFixed(2)} V out`}</text></g>
            <g className={'node' + (act2 === 0 ? ' hot' : '')}><rect x="10" y="76" width="120" height="38" rx="10" /><text className="t1" x="22" y="91">MPU6050</text><text className="t2" x="22" y="106">{hasM ? `3D ${Math.round(lv.a3)}°` : 'idle'}</text></g>
            <g className={'node' + (act2 === 1 ? ' hot' : '')}><rect x="10" y="122" width="120" height="38" rx="10" /><text className="t1" x="22" y="137">EMG SENSOR</text><text className="t2" x="22" y="152">{hasA ? lv.emg.toFixed(2) + ' V' : 'idle'}</text></g>
            <g className={'node' + (act2 === 2 ? ' hot' : '')}><rect x="150" y="168" width="110" height="38" rx="10" /><text className="t1" x="162" y="183">ADC · TH</text><text className="t2" x="162" y="198">{hasD ? `≥${L.th.toFixed(2)}V → ${lv.dig | 0}` : 'idle'}</text></g>
            <g className="node hot"><rect x="300" y="76" width="70" height="130" rx="10" /><text className="t1" x="352" y="126" textAnchor="middle">MUX</text>
              {[0, 1, 2].map((i) => <text key={i} className={'pin' + (act2 === i ? ' hot' : '')} x="307" y={99 + i * 46}>CH{i}</text>)}
              <text className="t2" x="352" y="145" textAnchor="middle">{L.mux === 'auto' ? 'AUTO' : String(L.mux)}</text></g>
            <g className="node hot"><rect x="410" y="14" width="140" height="192" rx="12" /><text className="t1" x="424" y="34">→ CENTER HUB</text>
              <text className="t2" x="424" y="62">{fresh ? 'link ● OK' : 'link ✕'}</text><text className="t2" x="424" y="84">{L.fs} Hz</text>
              <text className="t2" x="424" y="106">{L.pk.toLocaleString()} pkts</text><text className="t1" x="424" y="150">CHANNEL</text>
              <text className="t2" x="424" y="168">{'CH' + act2 + ' ' + ['MPU', 'EMG-A', 'EMG-D'][act2]}</text>
              <text className="t1" x="424" y="194">● {st[0]}</text></g>
          </svg>
          <div className="mux-box">
            <div className="eyebrow">MUX channel select</div>
            <div className="mux-btns">
              {[['auto', 'AUTO', 'Scan all'], [0, 'CH0', 'MPU6050'], [1, 'CH1', 'EMG analog'], [2, 'CH2', 'EMG digital']].map(([ch, b, t]) => (
                <button key={b} className={L.mux === ch ? 'on' : ''} onClick={() => setMux(L, ch)}><b>{b}</b>{t}</button>
              ))}
            </div>
            <div className="mux-note">Pick one channel to isolate a signal and find faults on this board — the other cards switch to idle. The command is sent to the ESP32 live.</div>
          </div>
        </div>
      </div>
    </div>
  );
}
