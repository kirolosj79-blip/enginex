import { useEffect, useRef, useState } from 'react';
import { engine, batPct } from '../core/engine.js';
import { buildInsights, tagOf, LV_COLOR } from '../core/insights.js';
import { createAvatar } from '../three/avatar.js';
import { useTick } from '../hooks/useTick.js';

const LAYERS = [['skin', 'Skin'], ['muscles', 'Muscles'], ['skeleton', 'Skeleton'], ['organs', 'Organs'], ['vessels', 'Vessels'], ['nerves', 'Nerves']];

/* ---------- AI insights panel (typewriter + voice) ---------- */
function AiPanel({ activeRef }) {
  const [cur, setCur] = useState(null);
  const [next, setNext] = useState([]);
  const [typed, setTyped] = useState(0);
  const [prog, setProg] = useState(0);
  const [voice, setVoice] = useState(false);
  const S = useRef({ list: [], idx: -1, t0: 0, seen: { R: 0, L: 0 }, cur: null, voice: false });
  S.current.voice = voice;

  const show = (it, now) => {
    const s = S.current;
    s.cur = it; s.t0 = now; engine.ai = { target: it.target, lv: it.lv };
    setCur(it); setTyped(0);
    const nx = [];
    for (let k = 1; k <= 2 && k < s.list.length; k++) nx.push(s.list[(s.idx + k) % s.list.length]);
    setNext(nx);
    if (s.voice && window.speechSynthesis) {
      try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(it.t); u.lang = 'en-US'; u.rate = 1.02; speechSynthesis.speak(u); } catch { /* */ }
    }
  };

  useEffect(() => {
    const DUR = 7000;
    const id = setInterval(() => {
      const now = performance.now(), s = S.current;
      if (now - engine.T0 < 2500) return;
      let jump = null;
      for (const side of ['R', 'L']) {
        const L = engine.LEGS[side];
        if (L.violN > s.seen[side]) { s.seen[side] = L.violN; if (engine.view === 'B' || engine.view === side) jump = side + 'viol'; }
      }
      if (!s.cur || now - s.t0 > DUR || jump) {
        s.list = buildInsights(now); if (!s.list.length) return;
        const i = jump ? s.list.findIndex((x) => x.key === jump) : -1;
        s.idx = i >= 0 ? i : (s.idx + 1) % s.list.length;
        show(s.list[s.idx], now);
      }
      setTyped(Math.floor((now - s.t0) / 22));
      setProg(Math.min(100, ((now - s.t0) / DUR) * 100));
    }, 40);
    return () => clearInterval(id);
  }, []);

  const col = cur ? LV_COLOR[cur.lv] : LV_COLOR.ok;
  const text = cur ? cur.t.slice(0, typed) : 'Collecting a few seconds of data from both legs…';
  return (
    <div className="ai-panel glass">
      <div className="ai-h">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6"><path d="M9 4a3 3 0 0 0-3 3v.2A3 3 0 0 0 4 10a3 3 0 0 0 1 2.2A3 3 0 0 0 6 17a3 3 0 0 0 3 3h0V4zM15 4a3 3 0 0 1 3 3v.2A3 3 0 0 1 20 10a3 3 0 0 1-1 2.2A3 3 0 0 1 18 17a3 3 0 0 1-3 3h0V4z" /><path d="M9 9h2M13 13h2M9 15h2" /></svg>
        <div><div className="eyebrow">AI Insights</div><b>&amp; Recommendations</b></div>
        <button className={'icon-btn' + (voice ? ' on' : '')} title="Read insights aloud" onClick={() => {
          const v = !voice; setVoice(v);
          if (v && S.current.cur && window.speechSynthesis) { const u = new SpeechSynthesisUtterance(S.current.cur.t); u.lang = 'en-US'; speechSynthesis.speak(u); }
          else if (window.speechSynthesis) speechSynthesis.cancel();
        }}>{voice ? '🔊' : '🔈'}</button>
      </div>
      <div ref={activeRef} className={'ai-cur' + (cur && typed >= cur.t.length ? ' done' : '')} style={{ '--lvc': col }}>
        <div className="ai-tag">{cur ? (cur.lv === 'bad' ? '⚠ ' : '') + tagOf(cur.target) : 'ANALYSING…'}</div>
        <p>{text}</p>
        <div className="ai-bar"><i style={{ width: prog + '%' }} /></div>
      </div>
      <ul className="ai-next">
        {next.map((n, k) => (
          <li key={k} style={{ '--c': LV_COLOR[n.lv] }} onClick={() => { const s = S.current; s.idx = (s.idx + k + 1) % s.list.length; show(s.list[s.idx], performance.now()); }}>
            <i /><span>{n.t.length > 78 ? n.t.slice(0, 76) + '…' : n.t}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/* ---------- big numbers shown in presentation mode ---------- */
function PresentHud() {
  const now = useTick(150);
  const { LEGS, HUB } = engine;
  let rate = 0, nodes = 0;
  for (const L of [LEGS.R, LEGS.L]) { rate += L.fs; if (L._fresh) nodes++; }
  return (
    <div className="pres-hud">
      {['R', 'L'].map((s) => {
        const L = LEGS[s], lv = L.last, v = now < L.violUntil;
        return (
          <div key={s} className={'ph-leg ' + s}><span className="eyebrow">{L.name} leg</span>
            <b style={{ color: v ? '#ff5470' : undefined }}>{Math.round(lv.a3)}°</b>
            <small>{`limit ${L.limit}° · EMG ${lv.dig > 0.5 ? 'ACTIVE' : 'rest'} · 🔋${Math.round(batPct(L))}%`}</small></div>
        );
      })}
      <div className="ph-leg H"><span className="eyebrow">Center hub</span><b>{nodes}/2</b><small>{`${rate} Hz · ${Math.round(HUB.rssi)} dBm`}</small></div>
    </div>
  );
}

/* ---------- the card ---------- */
export default function AvatarCard({ view, present, setPresent }) {
  const hostRef = useRef(null), cardRef = useRef(null), fbRef = useRef(null), lblRef = useRef(null), alertRef = useRef(null), svgRef = useRef(null), fpsRef = useRef(null), activeRef = useRef(null);
  const [rotate, setRotate] = useState(true);
  const [avMode, setAvMode] = useState('walk');
  const [mount, setMount] = useState({ R: 'thigh', L: 'thigh' });
  const [layers, setLayers] = useState({ ...engine.layers });

  useEffect(() => {
    const av = createAvatar({ host: hostRef.current, card: cardRef.current, fb: fbRef.current, labels: lblRef.current, alertEl: alertRef.current, aiSvg: svgRef.current, getAiActive: () => activeRef.current, fpsEl: fpsRef.current });
    return () => av.dispose();
  }, []);
  useEffect(() => { engine.rotate = rotate; }, [rotate]);
  useEffect(() => { if (present) setRotate(true); window.dispatchEvent(new Event('ex-present')); }, [present]);

  const title = view === 'B' ? 'Both legs · linked' : (view === 'R' ? 'Right' : 'Left') + ' leg focus';
  return (
    <section className="avatar-card glass" ref={cardRef}>
      <div id="avatar3d" ref={hostRef}><div className="av-fallback" ref={fbRef}>Loading 3D digital twin…</div></div>
      <div className="av-labels" ref={lblRef} />
      <div className="av-alert" ref={alertRef} />
      <svg className="ai-line" ref={svgRef} />
      <div className="av-head">
        <div><div className="eyebrow">Digital Twin · 3D</div><h2>{title}</h2></div>
        <div className="av-tools">
          <span className="livedot" ref={fpsRef}>-- fps</span>
          <button className={'icon-btn' + (rotate ? ' on' : '')} title="Rotate 360°" onClick={() => setRotate(!rotate)}>{rotate ? '⟳ 360°' : '⏸ 360°'}</button>
          <button className="icon-btn" title="Full-screen presentation mode" onClick={() => setPresent(!present)}>{present ? '✕ Exit' : '▶ Present'}</button>
        </div>
      </div>
      <PresentHud />
      <AiPanel activeRef={activeRef} />
      <div className="av-foot">
        <div className="legend">
          <span><i style={{ background: 'var(--orange)', boxShadow: '0 0 8px var(--orange)' }} />Joint</span>
          <span><i style={{ background: '#ff7a3d', boxShadow: '0 0 8px #ff7a3d' }} />EMG active</span>
          <span><i style={{ background: 'var(--red)', boxShadow: '0 0 8px var(--red)' }} />Over limit</span>
          <span><i style={{ background: 'var(--R)', borderRadius: 2 }} />Board R</span>
          <span><i style={{ background: 'var(--L)', borderRadius: 2 }} />Board L</span>
          <span><i style={{ background: '#5b8cff', borderRadius: 2 }} />Hub</span>
          <span><i style={{ background: '#3dffa8' }} />EMG pads</span>
        </div>
        <div className="mounts">
          <div className="mini-seg">Avatar
            {[['walk', 'Walk'], ['exact', 'Sensor only']].map(([m, t]) => <button key={m} className={avMode === m ? 'on' : ''} onClick={() => { engine.avMode = m; setAvMode(m); }}>{t}</button>)}
          </div>
          {['R', 'L'].map((s) => (
            <div key={s} className="mini-seg">{s} board on
              {[['thigh', 'Thigh'], ['shank', 'Shank']].map(([m, t]) => <button key={m} className={mount[s] === m ? 'on' : ''} onClick={() => { engine.LEGS[s].mount = m; setMount({ ...mount, [s]: m }); }}>{t}</button>)}
            </div>
          ))}
          <button className="icon-btn" onClick={() => window.dispatchEvent(new CustomEvent('ex-view', { detail: engine.view }))}>Reset view</button>
          <div className="mini-seg layers">Layers
            {LAYERS.map(([k, t]) => <button key={k} className={layers[k] ? 'on' : ''} onClick={() => {
              const nl = { ...layers, [k]: !layers[k] }; engine.layers = nl; setLayers(nl); window.dispatchEvent(new Event('ex-layers'));
            }}>{t}</button>)}
          </div>
        </div>
        <div className="tagline"><b>Smarter Healthcare.</b> Brighter Tomorrow.</div>
        <div className="credit">Anatomy: BodyParts3D © DBCLS (CC BY 4.0) · open-anatomy-3d</div>
      </div>
    </section>
  );
}
