import { useEffect, useRef } from 'react';
import { Strip, registerChart } from '../core/strip.js';

// <Chart make={() => options} h={160}/> — options are created once (they read live engine state).
export default function Chart({ make, h = 140 }) {
  const ref = useRef(null);
  useEffect(() => {
    const chart = new Strip(ref.current, make());
    return registerChart(chart);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <canvas ref={ref} style={{ '--h': h + 'px' }} />;
}
