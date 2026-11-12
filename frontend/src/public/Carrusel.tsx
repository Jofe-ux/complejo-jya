import { Children, ReactNode, useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../lib/iconos";

/**
 * Carrusel horizontal con deslizamiento táctil (scroll-snap), flechas, puntos y avance automático.
 * - Se adapta al ancho: 1 tarjeta en celular, 2 en tableta y 3 en pantalla grande.
 * - Si todo cabe en pantalla, no muestra flechas ni puntos ni se mueve.
 * - El avance automático se detiene al pasar el mouse o enfocar una tarjeta, con la pestaña oculta o si la persona
 *   tiene activada la opción de «reducir movimiento».
 */
export function Carrusel({ children, etiqueta, cadaMs = 5500 }: { children: ReactNode; etiqueta: string; cadaMs?: number }) {
  const pista = useRef<HTMLUListElement>(null);
  const [activo, setActivo] = useState(0);
  const [paginas, setPaginas] = useState(1);
  const [pausa, setPausa] = useState(false);
  const items = Children.toArray(children);

  const paso = useCallback(() => {
    const el = pista.current;
    const hijo = el?.children[0] as HTMLElement | undefined;
    if (!el || !hijo) return 0;
    const sep = parseFloat(getComputedStyle(el).columnGap || "0") || 0;
    return hijo.offsetWidth + sep;
  }, []);

  const medir = useCallback(() => {
    const el = pista.current;
    if (!el) return;
    const p = paso();
    const sobrante = el.scrollWidth - el.clientWidth;
    setPaginas(sobrante > 4 && p > 0 ? Math.round(sobrante / p) + 1 : 1);
    setActivo(p > 0 ? Math.min(Math.round(el.scrollLeft / p), Math.max(0, Math.round(sobrante / p))) : 0);
  }, [paso]);

  useEffect(() => {
    medir();
    const el = pista.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [medir, items.length]);

  const ir = useCallback((i: number) => {
    const el = pista.current;
    if (!el) return;
    setActivo(i); // se anota al instante; el evento de scroll solo lo confirma (o lo corrige si la persona desliza con el dedo)
    el.scrollTo({ left: i * paso(), behavior: "smooth" });
  }, [paso]);

  // Avance automático
  useEffect(() => {
    if (paginas <= 1 || pausa) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => {
      if (document.hidden) return;
      ir(activo + 1 >= paginas ? 0 : activo + 1);
    }, cadaMs);
    return () => clearInterval(id);
  }, [paginas, pausa, activo, cadaMs, ir]);

  const hayControles = paginas > 1;

  return (
    <div
      role="region" aria-roledescription="carrusel" aria-label={etiqueta}
      onMouseEnter={() => setPausa(true)} onMouseLeave={() => setPausa(false)}
      onFocus={() => setPausa(true)} onBlur={() => setPausa(false)}
      onTouchStart={() => setPausa(true)} onTouchEnd={() => setTimeout(() => setPausa(false), 8000)}
    >
      <div className="relative">
        <ul
          ref={pista} onScroll={medir}
          className="flex snap-x snap-mandatory gap-5 overflow-x-auto scroll-smooth pb-3 [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {items.map((it, i) => (
            <li key={i} aria-roledescription="diapositiva" aria-label={`${i + 1} de ${items.length}`}
                className="w-[86%] shrink-0 snap-start sm:w-[calc((100%-1.25rem)/2)] lg:w-[calc((100%-2.5rem)/3)] [&>*]:h-full">
              {it}
            </li>
          ))}
        </ul>
        {hayControles && (
          <>
            <button type="button" onClick={() => ir(Math.max(0, activo - 1))} disabled={activo === 0} aria-label="Anterior"
                    className="absolute -left-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-slate-200 bg-white/95 text-slate-700 shadow-lg backdrop-blur transition hover:scale-105 hover:text-emerald-700 active:scale-95 disabled:pointer-events-none disabled:opacity-0 md:grid">
              <Icon name="izquierda" />
            </button>
            <button type="button" onClick={() => ir(Math.min(paginas - 1, activo + 1))} disabled={activo >= paginas - 1} aria-label="Siguiente"
                    className="absolute -right-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border border-slate-200 bg-white/95 text-slate-700 shadow-lg backdrop-blur transition hover:scale-105 hover:text-emerald-700 active:scale-95 disabled:pointer-events-none disabled:opacity-0 md:grid">
              <Icon name="derecha" />
            </button>
          </>
        )}
      </div>
      {hayControles && (
        <div className="mt-4 flex justify-center gap-2" role="tablist" aria-label="Elegir diapositiva">
          {Array.from({ length: paginas }, (_, i) => (
            <button key={i} type="button" role="tab" aria-selected={i === activo} aria-label={`Ir a la posición ${i + 1}`} onClick={() => ir(i)}
                    className={`h-2.5 rounded-full transition-all duration-300 ${i === activo ? "w-7 bg-emerald-600" : "w-2.5 bg-slate-300 hover:bg-slate-400"}`} />
          ))}
        </div>
      )}
    </div>
  );
}
