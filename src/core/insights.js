// Rule-based "AI insights": short sentences built from the live data.
// Every insight names the body part it talks about (target) so the avatar can point at it.
import { engine, winStats, muxHas, clamp, batPct } from './engine.js';

export const LV_COLOR = { ok: '#3ee0ff', warn: '#ffb648', bad: '#ff3355' };
const PART = { hip: 'HIP', knee: 'KNEE', quad: 'QUADRICEPS (EMG)', board: 'BOARD', ankle: 'ANKLE' };
export function tagOf(t) {
  if (t === 'hub') return 'CENTER HUB';
  const [s, k] = t.split('.');
  return (s === 'R' ? 'RIGHT ' : 'LEFT ') + PART[k];
}

export function buildInsights(now) {
  const { LEGS, HUB, view } = engine;
  const out = [], legs = view === 'B' ? ['R', 'L'] : [view], r = Math.round, t0 = now - 6000;
  for (const s of legs) {
    const L = LEGS[s], n = L.name;
    if (!muxHas(L, 0) && !muxHas(L, 1)) continue;
    const a = winStats(L, 'a3', t0), g = winStats(L, 'gx', t0);
    if (a.n) {
      if (a.max > L.limit) out.push({ t: `${n} hip went past the safe limit: peak 3D angle ${r(a.max)}° vs ${L.limit}°. Shorten the stride and slow the swing.`, target: s + '.hip', lv: 'bad', key: s + 'viol' });
      else out.push({ t: `${n} hip is moving within range — peak 3D angle ${r(a.max)}° of the ${L.limit}° limit.`, target: s + '.hip', lv: 'ok' });
      if (L.mount === 'thigh' && engine.avMode === 'walk') {
        const kn = clamp(0.8 * g.max + 3, 0, 62);
        out.push({ t: `${n} knee swing flexion ≈ ${r(kn)}° (estimated from a thigh speed of ${r(g.max)}°/s) — ${kn < 35 ? 'reduced; encourage more knee bend in swing.' : 'normal swing phase.'}`, target: s + '.knee', lv: kn < 35 ? 'warn' : 'ok' });
      }
    }
    const act = winStats(L, 'dig', t0), pk = winStats(L, 'emg', t0);
    if (act.n || pk.n)
      out.push({ t: `${n} quadriceps active ${r(act.mean * 100)}% of the time, peak ${pk.max.toFixed(2)} V — ${act.mean > 0.45 ? 'high effort, watch for fatigue.' : act.mean < 0.04 ? 'very low activity, check electrode contact.' : 'normal loading pattern.'}`, target: s + '.quad', lv: act.mean > 0.45 || act.mean < 0.04 ? 'warn' : 'ok' });
    const pct = r(batPct(L));
    out.push({ t: `Board ${s} battery ${pct}%, regulator ${L.reg.toFixed(2)} V — ${pct < 25 ? 'charge soon.' : 'power is stable.'}`, target: s + '.board', lv: pct < 25 ? 'warn' : 'ok' });
  }
  if (view === 'B') {
    const mR = Math.abs(winStats(LEGS.R, 'a3', t0).mean), mL = Math.abs(winStats(LEGS.L, 'a3', t0).mean);
    if (mR + mL > 1) {
      const d = (Math.abs(mR - mL) / ((mR + mL) / 2)) * 100, w = mR < mL ? 'R' : 'L', wn = LEGS[w].name;
      out.push(d > 10
        ? { t: `${wn} leg range is ${r(d)}% lower than the other side — focus strengthening on the ${wn.toLowerCase()} hip.`, target: w + '.hip', lv: 'warn' }
        : { t: `Gait symmetry is good — left and right range differ by only ${r(d)}%.`, target: 'R.hip', lv: 'ok' });
    }
  }
  let rate = 0, nodes = 0;
  for (const L of [LEGS.R, LEGS.L]) { rate += L.fs; if (L._fresh) nodes++; }
  out.push({ t: `Center hub is streaming ${rate} Hz from ${nodes}/2 legs over WiFi (${Math.round(HUB.rssi)} dBm) — link stable.`, target: 'hub', lv: nodes < 2 && engine.mode === 'live' ? 'warn' : 'ok' });
  return out;
}
