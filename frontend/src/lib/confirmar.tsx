import { useEffect, useSyncExternalStore } from "react";
import { Icon } from "./iconos";

type Pedido = { titulo: string; mensaje?: string; confirmar: string; peligro: boolean; resolver: (ok: boolean) => void };
let actual: Pedido | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

/** Reemplaza a window.confirm con un diálogo propio. Devuelve true si el usuario acepta. */
export function confirmar(titulo: string, opts: { mensaje?: string; confirmar?: string; peligro?: boolean } = {}): Promise<boolean> {
  return new Promise((resolver) => {
    actual?.resolver(false);
    actual = { titulo, mensaje: opts.mensaje, confirmar: opts.confirmar ?? "Confirmar", peligro: opts.peligro ?? true, resolver };
    emit();
  });
}

function cerrar(ok: boolean) {
  const p = actual;
  actual = null;
  emit();
  p?.resolver(ok);
}

export function ConfirmHost() {
  const p = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => actual);
  useEffect(() => {
    if (!p) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && cerrar(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [p]);
  if (!p) return null;
  return (
    <div className="fixed inset-0 z-[90] grid animate-fade-in place-items-center bg-slate-900/50 p-4 backdrop-blur-sm"
         onMouseDown={(e) => e.target === e.currentTarget && cerrar(false)}>
      <div role="alertdialog" aria-modal="true" aria-label={p.titulo}
           className="w-full max-w-sm animate-pop rounded-3xl bg-white p-6 text-center shadow-2xl">
        <span className={`mx-auto grid h-14 w-14 place-items-center rounded-full ${p.peligro ? "bg-red-100 text-red-600" : "bg-emerald-100 text-emerald-700"}`}>
          <Icon name={p.peligro ? "alerta" : "info"} className="h-7 w-7" />
        </span>
        <h2 className="mt-4 text-lg font-bold text-slate-900">{p.titulo}</h2>
        {p.mensaje && <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{p.mensaje}</p>}
        <div className="mt-6 grid grid-cols-2 gap-3">
          <button autoFocus onClick={() => cerrar(false)}
                  className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 active:scale-[0.97]">
            Cancelar
          </button>
          <button onClick={() => cerrar(true)}
                  className={`rounded-xl px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition active:scale-[0.97] ${p.peligro ? "bg-red-600 hover:bg-red-700" : "bg-emerald-700 hover:bg-emerald-800"}`}>
            {p.confirmar}
          </button>
        </div>
      </div>
    </div>
  );
}
