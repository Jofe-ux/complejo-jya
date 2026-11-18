import { ReactNode, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import type { EstadoReserva } from "../lib/types";
import { Icon, type IconName } from "../lib/iconos";
import { useBloquearScroll } from "../lib/scroll";

export const inputCls =
  "w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 shadow-sm shadow-slate-900/[0.02] transition " +
  "placeholder:text-slate-400 hover:border-slate-300 focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/15 " +
  "disabled:bg-slate-100 disabled:text-slate-500";

const variants = {
  primary:
    "bg-gradient-to-b from-emerald-600 to-emerald-700 text-white shadow-sm shadow-emerald-900/20 " +
    "hover:from-emerald-500 hover:to-emerald-600 hover:shadow-md hover:shadow-emerald-900/20 disabled:from-emerald-300 disabled:to-emerald-300 disabled:shadow-none",
  secondary:
    "bg-white text-slate-700 border border-slate-200 shadow-sm shadow-slate-900/[0.03] hover:border-slate-300 hover:bg-slate-50 disabled:text-slate-400",
  danger:
    "bg-gradient-to-b from-red-500 to-red-600 text-white shadow-sm shadow-red-900/20 hover:from-red-400 hover:to-red-500 disabled:from-red-300 disabled:to-red-300 disabled:shadow-none",
  ghost: "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
};

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg className={`animate-spin ${className}`} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

export function Button({
  variant = "primary", className = "", loading = false, children, disabled, ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants; loading?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-all duration-200
        focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600
        enabled:hover:-translate-y-px enabled:active:translate-y-0 enabled:active:scale-[0.97]
        disabled:cursor-not-allowed ${variants[variant]} ${className}`}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

/** Selector de imagen con vista previa y botón para quitarla (la actual o la recién elegida). */
export function ImagenField({
  label, hint, actual, archivo, onArchivo, quitar, onQuitar, alto = "h-24", ancho = "w-24", ajuste = "object-contain", redondo = false,
}: {
  label: string; hint?: string; actual?: string | null; archivo: File | null; onArchivo: (f: File | null) => void;
  quitar: boolean; onQuitar: (q: boolean) => void; alto?: string; ancho?: string; ajuste?: string; redondo?: boolean;
}) {
  const [version, setVersion] = useState(0); // reinicia el <input type="file"> al quitar
  const previa = useMemo(() => (archivo ? URL.createObjectURL(archivo) : null), [archivo]);
  useEffect(() => () => { if (previa) URL.revokeObjectURL(previa); }, [previa]);
  const imagen = previa ?? (actual && !quitar ? actual : null);

  const quitarImagen = () => {
    if (archivo) onArchivo(null);
    else onQuitar(true);
    setVersion((v) => v + 1);
  };

  return (
    <div>
      <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">{label}</span>
      <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-dashed border-slate-300 bg-slate-50/60 p-3">
        <div className={`grid shrink-0 place-items-center overflow-hidden ${redondo ? "rounded-full" : "rounded-xl"} border border-slate-200 bg-white ${alto} ${ancho}`}>
          {imagen
            ? <img src={imagen} alt="" className={`h-full w-full ${ajuste}`} />
            : <Icon name="image" className="h-7 w-7 text-slate-300" />}
        </div>
        <div className="min-w-0 flex-1 space-y-2">
          <input key={version} type="file" accept="image/*"
                 onChange={(e) => { onArchivo(e.target.files?.[0] ?? null); if (e.target.files?.[0]) onQuitar(false); }} />
          <div className="flex flex-wrap items-center gap-2">
            {imagen && (
              <button type="button" onClick={quitarImagen}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-50 active:scale-95">
                <Icon name="x" className="h-3.5 w-3.5" /> {archivo ? "Quitar selección" : "Quitar imagen"}
              </button>
            )}
            {quitar && !archivo && (
              <>
                <span className="text-xs font-medium text-amber-700">Se quitará al guardar.</span>
                <button type="button" onClick={() => onQuitar(false)} className="text-xs font-semibold text-slate-600 underline-offset-2 hover:underline">Deshacer</button>
              </>
            )}
          </div>
          {hint && <p className="text-xs text-slate-500">{hint}</p>}
        </div>
      </div>
    </div>
  );
}

export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-semibold text-slate-700">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-500">{hint}</span>}
    </label>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
      <div>
        <span className="mb-2 block h-1 w-10 rounded-full bg-gradient-to-r from-emerald-500 to-lime-300" aria-hidden="true" />
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-900 sm:text-[1.7rem]">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-900/[0.04] transition-shadow duration-300 hover:shadow-md hover:shadow-slate-900/[0.06] ${className}`}>
      {children}
    </div>
  );
}

export function ErrorBox({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div role="alert" className="flex animate-pop items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800">
      <Icon name="alerta" className="mt-0.5 h-4 w-4 text-red-500" />
      <span>{message}</span>
    </div>
  );
}

export function Loading({ text = "Cargando…" }: { text?: string }) {
  return (
    <div role="status" aria-label={text} className="space-y-4 py-4">
      <div className="skeleton h-9 w-56" />
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-28" />)}
      </div>
      <div className="skeleton h-64" />
    </div>
  );
}

export function Empty({ children, icon = "info" }: { children: ReactNode; icon?: IconName }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-12 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-400">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <p className="max-w-sm text-sm text-slate-500">{children}</p>
    </div>
  );
}

export function Modal({
  title, onClose, children, wide = false,
}: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useBloquearScroll();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-50 flex animate-fade-in items-end justify-center bg-slate-900/50 p-0 backdrop-blur-sm sm:items-center sm:p-4"
         onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={title}
           className={`max-h-[92vh] w-full animate-sheet-in overflow-y-auto rounded-t-3xl bg-white shadow-2xl shadow-slate-900/30 sm:rounded-3xl
             ${wide ? "sm:max-w-2xl" : "sm:max-w-lg"}`}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:px-6 sm:py-4">
          <h2 className="text-lg font-bold tracking-tight text-slate-900">{title}</h2>
          <button onClick={onClose} aria-label="Cerrar"
                  className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 active:scale-90">
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>
        <div className="p-4 sm:p-6">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

const estadoStyles: Record<EstadoReserva, string> = {
  pendiente_pago: "bg-amber-50 text-amber-800 ring-amber-600/20",
  pago_reportado: "bg-sky-50 text-sky-800 ring-sky-600/20",
  confirmada: "bg-emerald-50 text-emerald-800 ring-emerald-600/20",
  cancelada: "bg-slate-100 text-slate-600 ring-slate-500/20",
  completada: "bg-teal-50 text-teal-800 ring-teal-600/20",
  no_asistio: "bg-red-50 text-red-800 ring-red-600/20",
  expirada: "bg-slate-100 text-slate-500 ring-slate-500/20",
};
const estadoPunto: Record<EstadoReserva, string> = {
  pendiente_pago: "bg-amber-500",
  pago_reportado: "bg-sky-500",
  confirmada: "bg-emerald-500",
  cancelada: "bg-slate-400",
  completada: "bg-teal-500",
  no_asistio: "bg-red-500",
  expirada: "bg-slate-400",
};

export function EstadoBadge({ estado, texto }: { estado: EstadoReserva; texto: string }) {
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${estadoStyles[estado]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${estadoPunto[estado]}`} />
      {texto}
    </span>
  );
}

export function Pager({ page, count, size = 30, onPage }: { page: number; count: number; size?: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(count / size));
  if (pages <= 1) return null;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
      <span>{count} resultados</span>
      <div className="flex items-center gap-2">
        <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Anterior</Button>
        <span className="tabular-nums">Página {page} de {pages}</span>
        <Button variant="secondary" disabled={page >= pages} onClick={() => onPage(page + 1)}>Siguiente</Button>
      </div>
    </div>
  );
}
