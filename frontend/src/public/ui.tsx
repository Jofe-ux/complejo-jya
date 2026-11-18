import { ReactNode, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { bs } from "../lib/fecha";
import { Icon } from "../lib/iconos";

const base =
  "group inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full px-6 py-3 text-base font-semibold transition-all duration-300 " +
  "hover:-translate-y-0.5 active:translate-y-0 active:scale-[0.97] " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 disabled:pointer-events-none disabled:opacity-60";
const estilos = {
  primario:
    "bg-gradient-to-b from-emerald-500 to-emerald-700 text-white shadow-lg shadow-emerald-700/30 hover:shadow-xl hover:shadow-emerald-700/40",
  claro: "bg-white text-emerald-950 shadow-lg shadow-black/10 hover:bg-lime-100 hover:shadow-xl",
  borde: "border border-slate-300 bg-white/80 text-slate-800 backdrop-blur hover:border-emerald-600 hover:text-emerald-800",
  whatsapp: "bg-gradient-to-b from-[#1fb85c] to-[#128c4a] text-white shadow-lg shadow-[#128c4a]/30 hover:shadow-xl",
  peligro: "border border-red-300 bg-white text-red-700 hover:bg-red-50",
};
type Estilo = keyof typeof estilos;

export function Boton({ estilo = "primario", className = "", ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { estilo?: Estilo }) {
  return <button type="button" {...p} className={`${base} ${estilos[estilo]} ${className}`} />;
}

/** Botón con flecha animada, para llamadas a la acción. */
export function BotonLink({ to, estilo = "primario", className = "", children, flecha = true }: { to: string; estilo?: Estilo; className?: string; children: ReactNode; flecha?: boolean }) {
  return (
    <Link to={to} className={`${base} ${estilos[estilo]} ${className}`}>
      {children}
      {flecha && <Icon name="flecha" className="h-4 w-4 transition-transform duration-300 group-hover:translate-x-1" />}
    </Link>
  );
}

export function BotonExterno({ href, estilo = "whatsapp", className = "", children }: { href: string; estilo?: Estilo; className?: string; children: ReactNode }) {
  return <a href={href} target="_blank" rel="noreferrer" className={`${base} ${estilos[estilo]} ${className}`}>{children}</a>;
}

export const campo =
  "w-full rounded-2xl border border-slate-200 bg-white px-4 py-3.5 text-base text-slate-900 shadow-sm transition placeholder:text-slate-400 " +
  "hover:border-slate-300 focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/15";

export function Campo({ etiqueta, ayuda, children }: { etiqueta: string; ayuda?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-semibold text-slate-700">{etiqueta}</span>
      {children}
      {ayuda && <span className="mt-1.5 block text-xs text-slate-500">{ayuda}</span>}
    </label>
  );
}

/** Aparece suavemente al entrar en pantalla. */
export function Reveal({ children, retraso = 0, className = "" }: { children: ReactNode; retraso?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visto, setVisto] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") { setVisto(true); return; }
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) { setVisto(true); io.disconnect(); }
    }, { threshold: 0.12, rootMargin: "0px 0px -40px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <div ref={ref} className={`reveal ${visto ? "visto" : ""} ${className}`} style={{ transitionDelay: visto ? `${retraso}ms` : "0ms" }}>
      {children}
    </div>
  );
}

export function Seccion({ id, titulo, subtitulo, etiqueta, children, className = "", h1 = false }: { id?: string; titulo?: string; subtitulo?: string; etiqueta?: string; children: ReactNode; className?: string; h1?: boolean }) {
  const Titulo = h1 ? "h1" : "h2";
  return (
    <section id={id} className={`mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-20 ${className}`}>
      {titulo && (
        <header className="mb-5 max-w-2xl sm:mb-10">
          {etiqueta && <p className="mb-2 inline-flex items-center gap-2 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold uppercase tracking-wider text-emerald-800">{etiqueta}</p>}
          <Titulo className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-4xl">{titulo}</Titulo>
          {subtitulo && <p className="mt-2 text-base leading-relaxed text-slate-600 sm:mt-3 sm:text-lg">{subtitulo}</p>}
        </header>
      )}
      {children}
    </section>
  );
}

export function Estrellas({ valor, tam = "text-lg" }: { valor: number; tam?: string }) {
  return (
    <span className={`${tam} leading-none tracking-wide text-amber-400`} role="img" aria-label={`${valor} de 5 estrellas`}>
      {"★".repeat(Math.round(valor))}<span className="text-slate-300">{"★".repeat(5 - Math.round(valor))}</span>
    </span>
  );
}

/** Precio con el original tachado cuando hay promoción. */
export function Precio({ original, final, className = "" }: { original?: string | null; final?: string | null; className?: string }) {
  if (!final) return null;
  const hayPromo = original && Number(original) > Number(final);
  return (
    <span className={className}>
      {hayPromo && <span className="mr-1.5 text-sm text-slate-400 line-through">{bs(original)}</span>}
      <span className={hayPromo ? "font-bold text-emerald-700" : ""}>{bs(final)}</span>
    </span>
  );
}

export function Aviso({ tipo = "info", children }: { tipo?: "info" | "ok" | "error" | "alerta"; children: ReactNode }) {
  const t = {
    info: ["border-sky-200 bg-sky-50 text-sky-900", "info", "text-sky-500"],
    ok: ["border-emerald-200 bg-emerald-50 text-emerald-900", "check", "text-emerald-600"],
    error: ["border-red-200 bg-red-50 text-red-800", "alerta", "text-red-500"],
    alerta: ["border-amber-200 bg-amber-50 text-amber-900", "alerta", "text-amber-500"],
  }[tipo] as [string, "info" | "check" | "alerta", string];
  return (
    <div role={tipo === "error" ? "alert" : "status"} className={`flex animate-pop items-start gap-3 rounded-2xl border px-4 py-3 text-sm ${t[0]}`}>
      <Icon name={t[1]} className={`mt-0.5 h-5 w-5 ${t[2]}`} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function Cargando({ texto = "Cargando…" }: { texto?: string }) {
  return (
    <div role="status" aria-label={texto} className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {[0, 1, 2].map((i) => <div key={i} className="skeleton h-72 !rounded-3xl" />)}
    </div>
  );
}

export function Sombra({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-3xl border border-slate-200/80 bg-white shadow-sm shadow-slate-900/[0.04] ${className}`}>{children}</div>;
}
