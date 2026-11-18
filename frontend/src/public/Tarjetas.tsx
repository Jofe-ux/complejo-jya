import { DIAS } from "../lib/fecha";
import { bs } from "../lib/fecha";
import { Icon } from "../lib/iconos";
import { CanchaPub, PromoPub, resumirHorarios } from "./datos";
import { BotonLink } from "./ui";

const TIPO: Record<string, string> = { futbol7: "Fútbol 7 · césped sintético", wally: "Wally", otro: "Cancha" };
const EMOJI: Record<string, string> = { futbol7: "⚽", wally: "🏐", otro: "🏟️" };

export function TarjetaCancha({ c, completa = false }: { c: CanchaPub; completa?: boolean }) {
  return (
    <article className="group flex flex-col overflow-hidden rounded-3xl border border-slate-200/80 bg-white shadow-sm shadow-slate-900/[0.04] transition-all duration-500 hover:-translate-y-1.5 hover:shadow-2xl hover:shadow-emerald-900/10">
      <div className="relative h-32 overflow-hidden sm:h-56">
        {c.foto ? (
          <img src={c.foto} alt={`Foto de ${c.nombre}`} loading="lazy" decoding="async" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-110" />
        ) : (
          <div className="grid h-full w-full place-items-center bg-gradient-to-br from-emerald-500 via-emerald-700 to-emerald-950 text-5xl transition-transform duration-700 sm:text-7xl group-hover:scale-110" aria-hidden="true">{EMOJI[c.tipo] ?? "🏟️"}</div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-slate-950/10 to-transparent" aria-hidden="true" />
        <span className="absolute left-2 top-2 max-w-[calc(100%-1rem)] truncate rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-emerald-800 shadow backdrop-blur sm:left-4 sm:top-4 sm:px-3 sm:py-1 sm:text-xs">{TIPO[c.tipo] ?? "Cancha"}</span>
        {c.precio_desde && (
          <span className="absolute bottom-2 right-2 rounded-full bg-lime-300 px-2.5 py-1 text-xs font-extrabold sm:bottom-4 sm:right-4 sm:px-3.5 sm:py-1.5 sm:text-sm text-emerald-950 shadow-lg">
            Desde {bs(c.precio_desde)}<span className="font-semibold"> / h</span>
          </span>
        )}
      </div>
      <div className="flex flex-1 flex-col gap-2 p-3 sm:gap-3 sm:p-6">
        <h3 className="text-base font-extrabold leading-tight tracking-tight text-slate-900 sm:text-xl">{c.nombre}</h3>
        {c.descripcion && <p className={`text-xs leading-relaxed text-slate-600 sm:text-sm ${completa ? "line-clamp-3 sm:line-clamp-none" : "line-clamp-2 sm:line-clamp-3"}`}>{c.descripcion}</p>}
        {completa && c.horarios.length > 0 && (
          <div className="hidden rounded-2xl bg-slate-50 p-4 text-sm text-slate-600 sm:block">
            <p className="mb-1.5 flex items-center gap-2 font-semibold text-slate-800"><Icon name="reloj" className="h-4 w-4 text-emerald-600" /> Horarios</p>
            <ul className="space-y-0.5">{resumirHorarios(c.horarios).map((h) => <li key={h}>{h}</li>)}</ul>
          </div>
        )}
        <div className="mt-auto flex items-center justify-between gap-3 pt-1 sm:pt-3">
          {!c.precio_desde && <p className="text-sm text-slate-500">Consulta precios</p>}
          <BotonLink to={`/reservar?cancha=${c.id}`} className="ml-auto w-full !px-4 !py-2 !text-sm sm:w-auto sm:!px-5 sm:!py-2.5">Reservar</BotonLink>
        </div>
      </div>
    </article>
  );
}

function condicion(p: PromoPub, canchas: CanchaPub[]): string[] {
  const out: string[] = [];
  if (p.canchas.length) out.push(p.canchas.map((id) => canchas.find((c) => c.id === id)?.nombre).filter(Boolean).join(" y "));
  if (p.dias_semana.length) out.push(p.dias_semana.map((d) => DIAS[d]).join(", "));
  if (p.hora_desde && p.hora_hasta) out.push(`de ${p.hora_desde} a ${p.hora_hasta === "00:00" ? "24:00" : p.hora_hasta}`);
  if (p.fecha_fin) out.push(`hasta el ${p.fecha_fin.split("-").reverse().join("/")}`);
  return out.filter(Boolean);
}

export function TarjetaPromo({ p, canchas }: { p: PromoPub; canchas: CanchaPub[] }) {
  const cond = condicion(p, canchas);
  return (
    <article className="group flex flex-col overflow-hidden rounded-3xl border border-amber-200/70 bg-white shadow-sm transition-all duration-500 hover:-translate-y-1.5 hover:shadow-2xl hover:shadow-amber-900/10">
      {p.imagen ? (
        <img src={p.imagen} alt={`Banner de la promoción ${p.nombre}`} loading="lazy" decoding="async" className="h-28 w-full object-cover sm:h-40" />
      ) : (
        <div className="relative grid h-20 w-full place-items-center sm:h-28 overflow-hidden bg-gradient-to-br from-amber-400 via-orange-500 to-rose-500 text-white" aria-hidden="true">
          <Icon name="tag" className="h-12 w-12 transition-transform duration-500 group-hover:rotate-12 group-hover:scale-125" />
          <span className="absolute -left-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-slate-50" />
          <span className="absolute -right-3 top-1/2 h-6 w-6 -translate-y-1/2 rounded-full bg-slate-50" />
        </div>
      )}
      <div className="flex flex-1 flex-col gap-1.5 p-3 sm:gap-2 sm:p-6">
        <p className="text-xl font-extrabold tracking-tight text-emerald-700 sm:text-3xl">{p.resumen}</p>
        <h3 className="font-bold text-slate-900">{p.nombre}</h3>
        {p.descripcion && <p className="line-clamp-3 text-xs text-slate-600 sm:line-clamp-none sm:text-sm">{p.descripcion}</p>}
        {cond.length > 0 && <p className="text-xs text-slate-500">Válido: {cond.join(" · ")}</p>}
        {p.codigo ? (
          <p className="mt-1 flex items-center gap-2 text-sm">Cupón <span className="rounded-lg border-2 border-dashed border-slate-300 bg-slate-50 px-2.5 py-1 font-mono font-bold tracking-wider text-slate-900">{p.codigo}</span></p>
        ) : (
          <p className="mt-1 flex items-center gap-1.5 text-sm font-medium text-emerald-700"><Icon name="rayo" className="h-4 w-4" /> Se aplica automáticamente al reservar.</p>
        )}
        <div className="mt-auto pt-4"><BotonLink to="/reservar" estilo="borde" className="!px-5 !py-2.5 !text-sm">Reservar ahora</BotonLink></div>
      </div>
    </article>
  );
}
