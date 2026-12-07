const GC = 2 * Math.PI * 40, GA = (GC * 240) / 360;

// 0–90° arc gauge with an optional red limit tick
export default function Gauge({ title, color, mag, lim, num, dir, name, sub, over, big }) {
  const a = ((150 + (240 * (lim || 0)) / 90) * Math.PI) / 180;
  return (
    <div className={'gauge' + (big ? ' g3d' : '') + (over ? ' over' : '')} style={{ '--gc': color }}>
      <svg viewBox="0 0 100 92">
        <circle className="g-bg" cx="50" cy="50" r="40" fill="none" strokeWidth="7" strokeLinecap="round" strokeDasharray={`${GA} ${GC}`} transform="rotate(150 50 50)" />
        <circle className="g-val" cx="50" cy="50" r="40" fill="none" stroke={color} strokeWidth="7" strokeLinecap="round"
          strokeDasharray={`${(GA * Math.min(90, Math.max(0, mag))) / 90} ${GC}`} transform="rotate(150 50 50)" />
        {lim ? <line className="g-lim" x1={50 + 33 * Math.cos(a)} y1={50 + 33 * Math.sin(a)} x2={50 + 47 * Math.cos(a)} y2={50 + 47 * Math.sin(a)} /> : null}
        <text className="g-ax" x="50" y="33" textAnchor="middle">{title}</text>
        <text className="g-num" x="50" y="56" textAnchor="middle">{num}</text>
        <text className="g-dir" x="50" y="68" textAnchor="middle">{dir}</text>
        <text className="g-tk" x="22" y="86" textAnchor="middle">0°</text>
        <text className="g-tk" x="78" y="86" textAnchor="middle">90°</text>
      </svg>
      <div className="g-name">{name}</div>
      <div className="g-spd">{sub}</div>
    </div>
  );
}
