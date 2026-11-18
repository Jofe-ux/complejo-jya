import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { bs, fechaDia } from "../../lib/fecha";
import { Icon } from "../../lib/iconos";
import { Button, Modal } from "../ui";
import { Alumno, ESTADO_PAGO, Pago, waLink } from "./tipos";

/** Cada categoría tiene su color, para reconocerla de un vistazo. */
const PALETA = [
  { banda: "from-emerald-500 to-emerald-700", chip: "bg-emerald-100 text-emerald-800", barra: "bg-emerald-500" },
  { banda: "from-sky-500 to-blue-600", chip: "bg-sky-100 text-sky-800", barra: "bg-sky-500" },
  { banda: "from-violet-500 to-purple-600", chip: "bg-violet-100 text-violet-800", barra: "bg-violet-500" },
  { banda: "from-amber-400 to-orange-500", chip: "bg-amber-100 text-amber-900", barra: "bg-amber-500" },
  { banda: "from-rose-500 to-pink-600", chip: "bg-rose-100 text-rose-800", barra: "bg-rose-500" },
  { banda: "from-teal-500 to-cyan-600", chip: "bg-teal-100 text-teal-800", barra: "bg-teal-500" },
];
export const colorCategoria = (id: number | null) => PALETA[id == null ? 0 : id % PALETA.length];
const SIN_CATEGORIA = { banda: "from-slate-400 to-slate-600", chip: "bg-slate-200 text-slate-700", barra: "bg-slate-400" };
const colores = (a: Alumno) => (a.categoria == null ? SIN_CATEGORIA : colorCategoria(a.categoria));

const iniciales = (a: Alumno) => ((a.nombres[0] ?? "") + (a.apellidos[0] ?? a.nombres[1] ?? "")).toUpperCase();

/** Días que le quedan pagados (negativo = días de atraso). */
export function diasPagados(a: Alumno): number | null {
  if (!a.pagado_hasta) return null;
  const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
  const [y, m, d] = a.pagado_hasta.split("-").map(Number);
  return Math.round((new Date(y, m - 1, d).getTime() - hoy.getTime()) / 86_400_000);
}

function Pago_({ a, compacto = false }: { a: Alumno; compacto?: boolean }) {
  const dias = diasPagados(a);
  const est = ESTADO_PAGO[a.estado_pago];
  const color = dias == null ? "bg-slate-300" : dias < 0 ? "bg-red-500" : dias <= 5 ? "bg-amber-500" : "bg-emerald-500";
  const texto = dias == null ? "Aún no tiene pagos" : dias < 0 ? `Venció hace ${-dias} ${dias === -1 ? "día" : "días"}` : dias === 0 ? "Vence hoy" : `Quedan ${dias} ${dias === 1 ? "día" : "días"}`;
  return (
    <div>
      <div className={`mb-1 flex items-center justify-between gap-1 ${compacto ? "text-[10px] sm:text-[11px]" : "text-xs"}`}>
        <span className={`rounded-full px-1.5 py-0.5 font-semibold ${est.cls}`}>{est.texto}</span>
        <span className={`truncate font-medium ${dias != null && dias < 0 ? "text-red-600" : dias != null && dias <= 5 ? "text-amber-700" : "text-slate-500"}`}>{texto}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100" role="progressbar" aria-label="Días pagados restantes" aria-valuemin={0} aria-valuemax={30} aria-valuenow={Math.max(0, Math.min(30, dias ?? 0))}>
        <div className={`h-full rounded-full transition-all duration-700 ${color}`} style={{ width: `${dias == null || dias < 0 ? (dias == null ? 0 : 100) : Math.max(6, Math.min(100, (dias / 30) * 100))}%` }} />
      </div>
      {a.pagado_hasta && <p className={`mt-1 text-[11px] text-slate-400 ${compacto ? "hidden lg:block" : ""}`}>Pagado hasta el {fechaDia(a.pagado_hasta)}</p>}
    </div>
  );
}

function Contacto({ a, grande = false }: { a: Alumno; grande?: boolean }) {
  const base = `inline-flex items-center justify-center gap-1.5 rounded-xl font-semibold transition active:scale-95 ${grande ? "px-3 py-2 text-sm" : "h-8 w-8 text-xs"}`;
  return (
    <>
      <a href={`tel:+${a.tutor_telefono}`} aria-label={`Llamar a ${a.tutor_nombre}`} title="Llamar" onClick={(e) => e.stopPropagation()}
         className={`${base} bg-slate-100 text-slate-700 hover:bg-slate-200`}><Icon name="telefono" className="h-4 w-4" />{grande && "Llamar"}</a>
      <a href={waLink(a.tutor_telefono, `Hola ${a.tutor_nombre}, le escribimos de la escuela de fútbol sobre ${a.nombres}.`)} target="_blank" rel="noreferrer"
         aria-label={`WhatsApp a ${a.tutor_nombre}`} title="WhatsApp" onClick={(e) => e.stopPropagation()}
         className={`${base} bg-[#e7f9ee] text-[#128c4a] hover:bg-[#d3f3e0]`}>
        <svg viewBox="0 0 24 24" className="h-4 w-4 fill-current" aria-hidden="true"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.2-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.8 0-1.3.7-2 1-2.2.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .5l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1.1c.2-.3.4-.2.6-.1l2 1c.3.1.4.2.5.3.1.2.1.8-.1 1.4Z" /></svg>
        {grande && "WhatsApp"}
      </a>
    </>
  );
}

export function TarjetaAlumno({ a, onAbrir, onCobrar }: { a: Alumno; onAbrir: () => void; onCobrar: () => void }) {
  const c = colores(a);
  return (
    <article onClick={onAbrir} tabIndex={0} role="button" aria-label={`Ver la ficha de ${a.nombre_completo}`}
             onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onAbrir(); } }}
             className={`group relative flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl hover:shadow-slate-900/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 ${a.activo ? "" : "opacity-60"}`}>
      <div className={`relative h-9 bg-gradient-to-r sm:h-10 ${c.banda}`}>
        <Icon name="balon" className="absolute -right-2 -top-3 h-14 w-14 text-white/15 transition-transform duration-500 group-hover:rotate-45" />
        <span className="absolute right-2 top-1.5 rounded-full bg-white/90 px-2 py-0.5 text-[10px] font-bold text-slate-700 shadow-sm sm:text-[11px]">{a.edad} años</span>
        <span className="absolute left-2.5 top-4 grid h-10 w-10 place-items-center rounded-xl bg-white p-0.5 shadow-md transition-transform duration-300 group-hover:scale-105 sm:left-3 sm:h-11 sm:w-11">
          <span className={`grid h-full w-full place-items-center rounded-[10px] bg-gradient-to-br text-sm font-extrabold text-white ${c.banda}`}>{iniciales(a)}</span>
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-2 px-2.5 pb-2.5 pt-7 sm:px-3 sm:pb-3 sm:pt-8">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-extrabold leading-tight text-slate-900" title={a.nombre_completo}>{a.nombre_completo}</h3>
          <div className="mt-1 flex flex-wrap items-center gap-1">
            <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${c.chip}`}>{a.categoria_nombre ?? "Sin categoría"}</span>
            {!a.activo && <span className="rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-medium text-slate-700">Inactivo</span>}
          </div>
        </div>
        <div className="flex items-center justify-between gap-1 rounded-lg bg-slate-50 px-2 py-1.5">
          <p className="min-w-0 truncate text-xs font-semibold text-slate-600" title={`${a.tutor_nombre} · +${a.tutor_telefono}`}>{a.tutor_nombre}</p>
          <div className="flex shrink-0 gap-1"><Contacto a={a} /></div>
        </div>
        <Pago_ a={a} compacto />
        <Button onClick={(e) => { e.stopPropagation(); onCobrar(); }} className="mt-auto w-full !gap-1 !px-2 !py-1.5 !text-xs"><Icon name="dinero" className="h-3.5 w-3.5" />Cobrar</Button>
      </div>
    </article>
  );
}

export function FichaAlumno({ a, onClose, onEditar, onCobrar }: { a: Alumno; onClose: () => void; onEditar: () => void; onCobrar: () => void }) {
  const c = colores(a);
  const { data: pagos } = useQuery({ queryKey: ["escuela", "pagos", "alumno", a.id], queryFn: () => api<Pago[]>("/api/escuela/pagos/", { query: { alumno: a.id } }) });
  const totalPagado = (pagos ?? []).reduce((s, p) => s + Number(p.monto), 0);
  return (
    <Modal title="Ficha del alumno" onClose={onClose} wide>
      <div className="space-y-5">
        <div className={`relative flex items-center gap-4 overflow-hidden rounded-2xl bg-gradient-to-br p-4 text-white ${c.banda}`}>
          <Icon name="balon" className="absolute -right-6 -top-6 h-32 w-32 text-white/15" />
          <span className="relative grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-white/20 text-2xl font-extrabold ring-2 ring-white/40 backdrop-blur">{iniciales(a)}</span>
          <div className="relative min-w-0">
            <p className="truncate text-xl font-extrabold leading-tight">{a.nombre_completo}</p>
            <p className="text-sm text-white/90">{a.edad} años · {a.categoria_nombre ?? "Sin categoría"}</p>
            <p className="text-xs text-white/75">Nació el {fechaDia(a.fecha_nacimiento)} · Ingresó el {fechaDia(a.fecha_ingreso)}</p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <section className="rounded-2xl border border-slate-200 p-4">
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">Padre / tutor</p>
            <p className="font-semibold text-slate-900">{a.tutor_nombre}{a.tutor_parentesco && <span className="font-normal text-slate-500"> ({a.tutor_parentesco})</span>}</p>
            <p className="text-sm text-slate-500">+{a.tutor_telefono}</p>
            <div className="mt-3 flex flex-wrap gap-2"><Contacto a={a} grande /></div>
          </section>
          <section className="rounded-2xl border border-slate-200 p-4">
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">Estado de pagos</p>
            <Pago_ a={a} />
            <p className="mt-2 text-xs text-slate-500">Total pagado: <strong className="text-slate-800">{bs(totalPagado)}</strong></p>
          </section>
        </div>

        {a.notas && (
          <section className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
            <p className="mb-1 text-xs font-bold uppercase tracking-wider text-amber-700">Notas</p>
            <p className="whitespace-pre-line text-sm text-amber-950">{a.notas}</p>
          </section>
        )}

        <section>
          <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-400">Historial de pagos</p>
          {!pagos ? <div className="skeleton h-16" /> : pagos.length === 0 ? <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500">Todavía no hay pagos registrados.</p> : (
            <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-100 text-sm">
              {pagos.slice(0, 8).map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                  <span className="min-w-0"><span className="font-semibold capitalize">{p.modalidad}</span> · <span className="text-slate-500">{fechaDia(p.fecha_pago)}</span>
                    {p.modalidad !== "diario" && <span className="block text-xs text-slate-400">Cubre hasta {fechaDia(p.hasta)}</span>}</span>
                  <span className="font-extrabold">{bs(p.monto)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onEditar}><Icon name="lapiz" className="h-4 w-4" />Editar datos</Button>
          <Button onClick={onCobrar}><Icon name="dinero" className="h-4 w-4" />Cobrar</Button>
        </div>
      </div>
    </Modal>
  );
}
