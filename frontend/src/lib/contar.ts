import { useEffect, useState } from "react";

/** Anima un número desde 0 hasta su valor (respeta «reducir movimiento»). */
export function useContar(objetivo: number, ms = 700): number {
  const [v, setV] = useState(objetivo);
  useEffect(() => {
    const quieto = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (quieto || !Number.isFinite(objetivo)) { setV(objetivo); return; }
    const inicio = performance.now();
    const desde = 0;
    let id = 0;
    const paso = (t: number) => {
      const p = Math.min(1, (t - inicio) / ms);
      setV(Math.round(desde + (objetivo - desde) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) id = requestAnimationFrame(paso);
    };
    id = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(id);
  }, [objetivo, ms]);
  return v;
}
