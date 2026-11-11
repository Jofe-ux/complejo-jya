import { useCallback, useEffect, useRef, useState } from "react";
import { useGaleriaPub, usePagina } from "./datos";
import { Cargando, Seccion } from "./ui";

type Foto = { id: number; imagen: string; pie: string };

function Visor({ fotos, indice, onCerrar, onIr }: { fotos: Foto[]; indice: number; onCerrar: () => void; onIr: (i: number) => void }) {
  const cerrar = useRef<HTMLButtonElement>(null);
  const f = fotos[indice];
  const ir = useCallback((d: number) => onIr((indice + d + fotos.length) % fotos.length), [indice, fotos.length, onIr]);

  useEffect(() => {
    const previo = document.activeElement as HTMLElement | null;
    cerrar.current?.focus();
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = ""; previo?.focus?.(); };
  }, []);
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCerrar();
      else if (e.key === "ArrowLeft") ir(-1);
      else if (e.key === "ArrowRight") ir(1);
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, [ir, onCerrar]);

  return (
    <div role="dialog" aria-modal="true" aria-label={f.pie || `Foto ${indice + 1} de ${fotos.length}`}
         className="fixed inset-0 z-50 flex flex-col bg-black/90" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
      <div className="flex items-center justify-between p-3 text-white">
        <span className="text-sm">{indice + 1} / {fotos.length}</span>
        <button ref={cerrar} onClick={onCerrar} aria-label="Cerrar" className="rounded-lg px-3 py-2 text-2xl leading-none hover:bg-white/10">✕</button>
      </div>
      <div className="relative flex min-h-0 flex-1 items-center justify-center px-2" onMouseDown={(e) => e.target === e.currentTarget && onCerrar()}>
        {fotos.length > 1 && <button onClick={() => ir(-1)} aria-label="Foto anterior" className="absolute left-2 z-10 rounded-full bg-black/50 px-4 py-3 text-2xl text-white hover:bg-black/70">‹</button>}
        <img src={f.imagen} alt={f.pie || "Foto del complejo"} className="max-h-full max-w-full object-contain" />
        {fotos.length > 1 && <button onClick={() => ir(1)} aria-label="Foto siguiente" className="absolute right-2 z-10 rounded-full bg-black/50 px-4 py-3 text-2xl text-white hover:bg-black/70">›</button>}
      </div>
      {f.pie && <p className="p-4 text-center text-sm text-white">{f.pie}</p>}
    </div>
  );
}

export default function GaleriaPublica() {
  usePagina("Galería", { descripcion: "Fotos de nuestras canchas e instalaciones." });
  const { data, isLoading } = useGaleriaPub();
  const [abierta, setAbierta] = useState<number | null>(null);
  return (
    <Seccion h1 titulo="Galería" subtitulo="Conoce nuestras instalaciones.">
      {isLoading ? <Cargando /> : data && data.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {data.map((f, i) => (
            <li key={f.id}>
              <button onClick={() => setAbierta(i)} aria-label={f.pie ? `Ampliar: ${f.pie}` : `Ampliar foto ${i + 1}`}
                      className="group block aspect-square w-full overflow-hidden rounded-xl bg-slate-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600">
                <img src={f.imagen} alt={f.pie || ""} loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="text-slate-500">Pronto compartiremos fotos de nuestras canchas.</p>}
      {data && abierta !== null && data[abierta] && <Visor fotos={data} indice={abierta} onCerrar={() => setAbierta(null)} onIr={setAbierta} />}
    </Seccion>
  );
}
