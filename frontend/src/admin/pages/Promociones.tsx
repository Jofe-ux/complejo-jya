import { FormEvent, useState } from "react";
import { confirmar } from "../../lib/confirmar";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { DIAS, hhmm } from "../../lib/fecha";
import type { Cancha, Promocion, TipoPromocion } from "../../lib/types";
import { useCanchas } from "../hooks";
import { Button, Card, Empty, ErrorBox, Field, ImagenField, inputCls, Loading, Modal, PageHeader } from "../ui";

const ESTADO: Record<Promocion["estado"], { texto: string; cls: string }> = {
  vigente: { texto: "Vigente", cls: "bg-emerald-100 text-emerald-900" },
  programada: { texto: "Programada", cls: "bg-sky-100 text-sky-900" },
  vencida: { texto: "Vencida", cls: "bg-slate-200 text-slate-700" },
  inactiva: { texto: "Inactiva", cls: "bg-slate-200 text-slate-700" },
  agotada: { texto: "Agotada", cls: "bg-amber-100 text-amber-900" },
};

const TIPOS: [TipoPromocion, string][] = [
  ["porcentaje", "Porcentaje del total"],
  ["monto", "Monto fijo (Bs)"],
  ["hora_gratis", "Primera hora gratis"],
];

function condiciones(p: Promocion, canchas: Cancha[]): string[] {
  const out: string[] = [];
  out.push(p.canchas.length ? p.canchas.map((id) => canchas.find((c) => c.id === id)?.nombre ?? "—").join(", ") : "Todas las canchas");
  if (p.dias_semana.length) out.push(p.dias_semana.map((d) => DIAS[d].slice(0, 3)).join(", "));
  if (p.hora_desde && p.hora_hasta) out.push(`${hhmm(p.hora_desde)}–${hhmm(p.hora_hasta) === "00:00" ? "24:00" : hhmm(p.hora_hasta)}`);
  if (p.fecha_inicio || p.fecha_fin) out.push(`${p.fecha_inicio ?? "…"} → ${p.fecha_fin ?? "…"}`);
  if (p.duracion_minima_min) out.push(`mín. ${p.duracion_minima_min / 60} h`);
  if (p.min_reservas_previas) out.push(`clientes con ${p.min_reservas_previas}+ reservas`);
  if (p.acumulable) out.push("acumulable");
  return out;
}

type Form = {
  nombre: string; descripcion: string; activa: boolean; tipo: TipoPromocion; valor: string;
  modo: "automatica" | "cupon"; codigo: string; canchas: number[]; dias_semana: number[];
  hora_desde: string; hora_hasta: string; fecha_inicio: string; fecha_fin: string;
  duracion_minima_min: number; min_reservas_previas: number; usos_max: string; usos_max_por_cliente: string;
  acumulable: boolean; mostrar_en_sitio: boolean;
};

const vacio: Form = {
  nombre: "", descripcion: "", activa: true, tipo: "porcentaje", valor: "10", modo: "automatica", codigo: "",
  canchas: [], dias_semana: [], hora_desde: "", hora_hasta: "", fecha_inicio: "", fecha_fin: "",
  duracion_minima_min: 0, min_reservas_previas: 0, usos_max: "", usos_max_por_cliente: "",
  acumulable: false, mostrar_en_sitio: false,
};

function desde(p: Promocion): Form {
  return {
    nombre: p.nombre, descripcion: p.descripcion, activa: p.activa, tipo: p.tipo, valor: p.valor,
    modo: p.codigo ? "cupon" : "automatica", codigo: p.codigo, canchas: p.canchas, dias_semana: p.dias_semana,
    hora_desde: p.hora_desde ? hhmm(p.hora_desde) : "", hora_hasta: p.hora_hasta ? hhmm(p.hora_hasta) : "",
    fecha_inicio: p.fecha_inicio ?? "", fecha_fin: p.fecha_fin ?? "",
    duracion_minima_min: p.duracion_minima_min, min_reservas_previas: p.min_reservas_previas,
    usos_max: p.usos_max?.toString() ?? "", usos_max_por_cliente: p.usos_max_por_cliente?.toString() ?? "",
    acumulable: p.acumulable, mostrar_en_sitio: p.mostrar_en_sitio,
  };
}

function PromoModal({ promo, canchas, onClose }: { promo: Promocion | null; canchas: Cancha[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState<Form>(promo ? desde(promo) : vacio);
  const [banner, setBanner] = useState<File | null>(null);
  const [quitarBanner, setQuitarBanner] = useState(false);
  const [error, setError] = useState("");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const alternar = (k: "canchas" | "dias_semana", v: number) =>
    set(k, (f[k] as number[]).includes(v) ? (f[k] as number[]).filter((x) => x !== v) : [...(f[k] as number[]), v].sort());

  const guardar = useMutation({
    mutationFn: async () => {
      const body = {
        nombre: f.nombre, descripcion: f.descripcion, activa: f.activa, tipo: f.tipo,
        valor: f.tipo === "hora_gratis" ? "0" : f.valor,
        codigo: f.modo === "cupon" ? f.codigo : "", canchas: f.canchas, dias_semana: f.dias_semana,
        hora_desde: f.hora_desde || null, hora_hasta: f.hora_hasta || null,
        fecha_inicio: f.fecha_inicio || null, fecha_fin: f.fecha_fin || null,
        duracion_minima_min: f.duracion_minima_min, min_reservas_previas: f.min_reservas_previas,
        usos_max: f.usos_max ? Number(f.usos_max) : null,
        usos_max_por_cliente: f.usos_max_por_cliente ? Number(f.usos_max_por_cliente) : null,
        acumulable: f.acumulable, mostrar_en_sitio: f.mostrar_en_sitio,
      };
      const guardada = promo
        ? await api<Promocion>(`/api/promociones/${promo.id}/`, { method: "PATCH", body })
        : await api<Promocion>("/api/promociones/", { method: "POST", body });
      if (banner) {
        const fd = new FormData();
        fd.append("imagen", banner);
        await api(`/api/promociones/${guardada.id}/banner/`, { method: "POST", body: fd });
      } else if (quitarBanner && promo?.imagen) {
        await api(`/api/promociones/${guardada.id}/banner/`, { method: "DELETE" });
      }
      return guardada;
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["promociones"] }); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });

  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); guardar.mutate(); };
  const activas = canchas.filter((c) => c.activa);

  return (
    <Modal title={promo ? "Editar promoción" : "Nueva promoción"} onClose={onClose} wide>
      <form onSubmit={enviar} className="space-y-5">
        <ErrorBox message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre"><input className={inputCls} value={f.nombre} onChange={(e) => set("nombre", e.target.value)} required placeholder="Ej: Noches de fin de semana" /></Field>
          <Field label="Tipo de descuento">
            <select className={inputCls} value={f.tipo} onChange={(e) => set("tipo", e.target.value as TipoPromocion)}>
              {TIPOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
          {f.tipo !== "hora_gratis" ? (
            <Field label={f.tipo === "porcentaje" ? "Porcentaje (%)" : "Descuento (Bs)"}>
              <input type="number" min={0.01} max={f.tipo === "porcentaje" ? 100 : undefined} step="0.01" className={inputCls} value={f.valor} onChange={(e) => set("valor", e.target.value)} required />
            </Field>
          ) : (
            <p className="self-end text-sm text-slate-500">Se descuenta el precio de la primera hora de la reserva.</p>
          )}
          <Field label="Descripción (se muestra en el sitio)"><input className={inputCls} value={f.descripcion} onChange={(e) => set("descripcion", e.target.value)} /></Field>
        </div>

        <fieldset className="rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium text-slate-700">¿Cómo se activa?</legend>
          <div className="flex flex-wrap gap-6">
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="modo" className="accent-emerald-700" checked={f.modo === "automatica"} onChange={() => set("modo", "automatica")} />Automática (se aplica sola)</label>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="modo" className="accent-emerald-700" checked={f.modo === "cupon"} onChange={() => set("modo", "cupon")} />Con cupón (el cliente escribe un código)</label>
          </div>
          {f.modo === "cupon" && (
            <div className="mt-3 max-w-xs">
              <Field label="Código del cupón" hint="Sin espacios; no distingue mayúsculas."><input className={inputCls} value={f.codigo} onChange={(e) => set("codigo", e.target.value.toUpperCase())} required maxLength={30} placeholder="VERANO20" /></Field>
            </div>
          )}
        </fieldset>

        <fieldset className="space-y-4 rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium text-slate-700">¿Cuándo y dónde aplica? <span className="font-normal text-slate-500">(vacío = siempre)</span></legend>
          <div>
            <p className="mb-1 text-sm text-slate-600">Canchas</p>
            <div className="flex flex-wrap gap-3">
              {activas.map((c) => <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={f.canchas.includes(c.id)} onChange={() => alternar("canchas", c.id)} />{c.nombre}</label>)}
            </div>
          </div>
          <div>
            <p className="mb-1 text-sm text-slate-600">Días de la semana</p>
            <div className="flex flex-wrap gap-3">
              {DIAS.map((d, i) => <label key={d} className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={f.dias_semana.includes(i)} onChange={() => alternar("dias_semana", i)} />{d.slice(0, 3)}</label>)}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-4">
            <Field label="Desde las" hint="Hora de inicio de la reserva"><input type="time" className={inputCls} value={f.hora_desde} onChange={(e) => set("hora_desde", e.target.value)} /></Field>
            <Field label="Hasta las" hint="00:00 = medianoche"><input type="time" className={inputCls} value={f.hora_hasta} onChange={(e) => set("hora_hasta", e.target.value)} /></Field>
            <Field label="Juegos desde"><input type="date" className={inputCls} value={f.fecha_inicio} onChange={(e) => set("fecha_inicio", e.target.value)} /></Field>
            <Field label="Juegos hasta"><input type="date" className={inputCls} value={f.fecha_fin} min={f.fecha_inicio || undefined} onChange={(e) => set("fecha_fin", e.target.value)} /></Field>
          </div>
        </fieldset>

        <fieldset className="rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium text-slate-700">Condiciones y límites <span className="font-normal text-slate-500">(opcionales)</span></legend>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Duración mínima">
              <select className={inputCls} value={f.duracion_minima_min} onChange={(e) => set("duracion_minima_min", Number(e.target.value))}>
                <option value={0}>Sin mínimo</option>
                {[60, 90, 120, 150, 180].map((m) => <option key={m} value={m}>{m / 60} h o más</option>)}
              </select>
            </Field>
            <Field label="Reservas previas" hint="Completadas del cliente (ej. 5)"><input type="number" min={0} className={inputCls} value={f.min_reservas_previas} onChange={(e) => set("min_reservas_previas", Number(e.target.value))} /></Field>
            <Field label="Usos totales máx."><input type="number" min={1} className={inputCls} value={f.usos_max} onChange={(e) => set("usos_max", e.target.value)} placeholder="Ilimitado" /></Field>
            <Field label="Usos por cliente máx."><input type="number" min={1} className={inputCls} value={f.usos_max_por_cliente} onChange={(e) => set("usos_max_por_cliente", e.target.value)} placeholder="Ilimitado" /></Field>
          </div>
          <label className="mt-3 flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-emerald-700" checked={f.acumulable} onChange={(e) => set("acumulable", e.target.checked)} />
            <span>Acumulable con otras promociones<span className="block text-xs text-slate-500">Si no, cuando varias aplican se usa solo la de mayor descuento.</span></span>
          </label>
        </fieldset>

        <fieldset className="space-y-3 rounded-lg border border-slate-200 p-4">
          <legend className="px-1 text-sm font-medium text-slate-700">Sitio público</legend>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={f.mostrar_en_sitio} onChange={(e) => set("mostrar_en_sitio", e.target.checked)} />Mostrar esta promoción en el sitio web</label>
          <ImagenField label="Banner (imagen opcional)" actual={promo?.imagen} archivo={banner} onArchivo={setBanner}
                       quitar={quitarBanner} onQuitar={setQuitarBanner} alto="h-20" ancho="w-36" ajuste="object-cover" />
        </fieldset>

        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={f.activa} onChange={(e) => set("activa", e.target.checked)} />Promoción activa</label>

        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={guardar.isPending}>{guardar.isPending ? "Guardando…" : "Guardar promoción"}</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Promociones() {
  const qc = useQueryClient();
  const canchas = useCanchas();
  const [sel, setSel] = useState<Promocion | "nueva" | null>(null);
  const [error, setError] = useState("");
  const { data, isLoading } = useQuery({ queryKey: ["promociones"], queryFn: () => api<Promocion[]>("/api/promociones/") });

  const alternar = useMutation({
    mutationFn: (p: Promocion) => api(`/api/promociones/${p.id}/`, { method: "PATCH", body: { activa: !p.activa } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["promociones"] }),
    onError: (e) => setError(errorMessage(e)),
  });
  const borrar = useMutation({
    mutationFn: (p: Promocion) => api(`/api/promociones/${p.id}/`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["promociones"] }),
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <>
      <PageHeader title="Promociones y cupones" subtitle="Descuentos que se aplican solos o con un código que escribe el cliente."
                  actions={<Button onClick={() => setSel("nueva")}>+ Nueva promoción</Button>} />
      <ErrorBox message={error} />
      {isLoading || !canchas.data ? <Loading /> : !data || data.length === 0 ? (
        <Card><Empty>Aún no hay promociones. Crea la primera para atraer más reservas.</Empty></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.map((p) => (
            <Card key={p.id} className="flex flex-col overflow-hidden">
              {p.imagen && <img src={p.imagen} alt="" className="h-28 w-full object-cover" />}
              <div className="flex flex-1 flex-col gap-2 p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="font-semibold">{p.nombre}</h2>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${ESTADO[p.estado].cls}`}>{ESTADO[p.estado].texto}</span>
                  {p.codigo && <span className="rounded-md bg-slate-900 px-2 py-0.5 font-mono text-xs text-white">{p.codigo}</span>}
                </div>
                <p className="text-lg font-semibold text-emerald-800">{p.resumen}</p>
                <p className="text-sm text-slate-500">{condiciones(p, canchas.data).join(" · ")}</p>
                <p className="text-sm text-slate-600">
                  Usos: <strong>{p.usos_vigentes}</strong>{p.usos_max ? ` de ${p.usos_max}` : ""}
                  {p.usos !== p.usos_vigentes ? ` (${p.usos} en total)` : ""}
                  {p.mostrar_en_sitio ? " · visible en el sitio" : ""}
                </p>
                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                  <Button variant="secondary" onClick={() => setSel(p)}>Editar</Button>
                  <Button variant="ghost" disabled={alternar.isPending} onClick={() => { setError(""); alternar.mutate(p); }}>{p.activa ? "Desactivar" : "Activar"}</Button>
                  <Button variant="ghost" className="text-red-600" onClick={() => { confirmar(`¿Eliminar «${p.nombre}»?`, { confirmar: "Eliminar" }).then((ok) => { if (ok) { setError(""); borrar.mutate(p); } }); }}>Eliminar</Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
      {sel && canchas.data && <PromoModal key={sel === "nueva" ? "n" : sel.id} promo={sel === "nueva" ? null : sel} canchas={canchas.data} onClose={() => setSel(null)} />}
    </>
  );
}
