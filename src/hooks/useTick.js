import { useEffect, useState } from 'react';

// Re-render the calling component every `ms` (live numbers refresh at 10 Hz;
// the charts and the 3-D avatar draw themselves at full frame rate).
export function useTick(ms = 100) {
  const [, setT] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setT((t) => t + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
  return performance.now();
}
