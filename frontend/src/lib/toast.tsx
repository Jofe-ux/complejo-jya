import { useSyncExternalStore } from "react";
import { Icon } from "./iconos";

type Tipo = "ok" | "error" | "info" | "alerta";
export type ToastItem = { id: number; tipo: Tipo; texto: string; veces: number; duracion: number };

let items: ToastItem[] = [];
let seq = 0;
const subs = new Set<() => void>();
const timers = new Map<number, ReturnType<typeof setTimeout>>();
const emit = () => subs.forEach((f) => f());

function quitar(id: number) {
  clearTimeout(timers.get(id));
  timers.delete(id);
  items = items.filter((t) => t.id !== id);
  emit();
}

function mostrar(tipo: Tipo, texto: string, duracion = tipo === "error" ? 6500 : 3600) {
  if (!texto) return;
  // Mismo mensaje seguido (p. ej. al guardar varias partes): se agrupa en una sola notificación.
  const igual = items.find((t) => t.tipo === tipo && t.texto === texto);
  if (igual) {
    items = items.map((t) => (t.id === igual.id ? { ...t, veces: t.veces + 1 } : t));
    clearTimeout(timers.get(igual.id));
    timers.set(igual.id, setTimeout(() => quitar(igual.id), duracion));
    emit();
    return;
  }
  const id = ++seq;
  items = [...items.slice(-3), { id, tipo, texto, veces: 1, duracion }];
  timers.set(id, setTimeout(() => quitar(id), duracion));
  emit();
}

export const toast = {
  ok: (t: string) => mostrar("ok", t),
  error: (t: string) => mostrar("error", t),
  info: (t: string) => mostrar("info", t),
  alerta: (t: string) => mostrar("alerta", t),
};

const estilos: Record<Tipo, { barra: string; icono: string; borde: string; nombre: "check" | "alerta" | "info" }> = {
  ok: { barra: "bg-emerald-500", icono: "text-emerald-600 bg-emerald-100", borde: "border-emerald-200/70", nombre: "check" },
  error: { barra: "bg-red-500", icono: "text-red-600 bg-red-100", borde: "border-red-200/70", nombre: "alerta" },
  info: { barra: "bg-sky-500", icono: "text-sky-600 bg-sky-100", borde: "border-sky-200/70", nombre: "info" },
  alerta: { barra: "bg-amber-500", icono: "text-amber-600 bg-amber-100", borde: "border-amber-200/70", nombre: "alerta" },
};

export function Toaster() {
  const lista = useSyncExternalStore(
    (f) => { subs.add(f); return () => { subs.delete(f); }; },
    () => items,
  );
  return (
    <div className="pointer-events-none fixed inset-x-0 top-0 z-[100] flex flex-col items-center gap-2 p-3 sm:items-end sm:p-5 print:hidden"
         role="region" aria-label="Notificaciones" aria-live="polite">
      {lista.map((t) => {
        const e = estilos[t.tipo];
        return (
          <div key={t.id} role={t.tipo === "error" ? "alert" : "status"}
               className={`pointer-events-auto relative flex w-full max-w-sm animate-toast-in items-start gap-3 overflow-hidden rounded-2xl border ${e.borde} bg-white/95 py-3 pl-4 pr-3 shadow-xl shadow-slate-900/10 ring-1 ring-black/5 backdrop-blur`}>
            <span className={`mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${e.icono}`}>
              <Icon name={e.nombre} className="h-4 w-4" strokeWidth={2.5} />
            </span>
            <p className="min-w-0 flex-1 py-0.5 text-sm font-medium leading-snug text-slate-800">
              {t.texto}
              {t.veces > 1 && <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-600">×{t.veces}</span>}
            </p>
            <button onClick={() => quitar(t.id)} aria-label="Cerrar notificación"
                    className="rounded-lg p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
              <Icon name="x" className="h-4 w-4" />
            </button>
            <span key={`${t.id}-${t.veces}`} className={`absolute bottom-0 left-0 h-0.5 w-full origin-left ${e.barra}`}
                  style={{ animation: `toast-barra ${t.duracion}ms linear forwards` }} />
          </div>
        );
      })}
      <style>{"@keyframes toast-barra { from { transform: scaleX(1); } to { transform: scaleX(0); } }"}</style>
    </div>
  );
}
