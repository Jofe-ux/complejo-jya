import { FormEvent, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { fechaDia, hoy } from "../../lib/fecha";
import { Icon } from "../../lib/iconos";
import { Button, Card, Empty, ErrorBox, Field, inputCls, Loading, Modal } from "../ui";
import {
  Alumno, Categoria, ESTADO_PAGO, METODOS, MODALIDADES, Metodo, Modalidad, Pago, Tarifa, waLink,
} from "./tipos";

export const useCategorias = () => useQuery({ queryKey: ["escuela", "categorias"], queryFn: () => api<Categoria[]>("/api/escuela/categorias/") });
export const useTarifas = () => useQuery({ queryKey: ["escuela", "tarifas"], queryFn: () => api<Tarifa[]>("/api/escuela/tarifas/") });

const vacio = {
  nombres: "", apellidos: "", fecha_nacimiento: "", categoria: "" as number | "", tutor_nombre: "", tutor_telefono: "",
  tutor_parentesco: "", notas: "", activo: true,
};

function FormAlumno({ alumno, categorias, onClose }: { alumno: Alumno | null; categorias: Categoria[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState(alumno ? { ...vacio, ...alumno, categoria: alumno.categoria ?? "" } : vacio);
  const [error, setError] = useState("");
  const set = (k: keyof typeof vacio) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  // Sugerencia de categoría según la edad que tendría hoy el niño.
  const sugerida = useMemo(() => {
    if (!f.fecha_nacimiento) return null;
    const n = new Date(f.fecha_nacimiento), h = new Date();
    let edad = h.getFullYear() - n.getFullYear();
    if (h.getMonth() < n.getMonth() || (h.getMonth() === n.getMonth() && h.getDate() < n.getDate())) edad--;
    const c = categorias.filter((x) => x.activa && x.edad_min <= edad && x.edad_max >= edad).sort((a, b) => a.edad_max - b.edad_max)[0];
    return { edad, categoria: c ?? null };
  }, [f.fecha_nacimiento, categorias]);

  const guardar = useMutation({
    mutationFn: () => {
      const body = { ...f, categoria: f.categoria === "" ? null : f.categoria };
      return alumno ? api(`/api/escuela/alumnos/${alumno.id}/`, { method: "PATCH", body }) : api("/api/escuela/alumnos/", { method: "POST", body });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["escuela"] }); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); guardar.mutate(); };

  return (
    <Modal title={alumno ? "Editar alumno" : "Nuevo alumno"} onClose={onClose} wide>
      <form onSubmit={enviar} className="space-y-4">
        <ErrorBox message={error} />
        <div className="grid grid-cols-2 gap-3 sm:gap-4">
          <Field label="Nombres"><input className={inputCls} value={f.nombres} onChange={set("nombres")} required maxLength={120} /></Field>
          <Field label="Apellidos"><input className={inputCls} value={f.apellidos} onChange={set("apellidos")} maxLength={120} /></Field>
          <Field label="Fecha de nacimiento"><input type="date" className={inputCls} value={f.fecha_nacimiento} max={hoy()} onChange={set("fecha_nacimiento")} required /></Field>
          <Field label="Categoría" hint={sugerida ? (sugerida.categoria ? `${sugerida.edad} años → ${sugerida.categoria.nombre}` : `${sugerida.edad} años: no hay categoría para esa edad`) : "Según la edad"}>
            <select className={inputCls} value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value ? Number(e.target.value) : "" })}>
              <option value="">Sin categoría</option>
              {categorias.filter((c) => c.activa || c.id === f.categoria).map((c) => <option key={c.id} value={c.id}>{c.nombre} ({c.edad_min}-{c.edad_max} años)</option>)}
            </select>
          </Field>
        </div>
        {sugerida?.categoria && f.categoria !== sugerida.categoria.id && (
          <button type="button" onClick={() => setF({ ...f, categoria: sugerida.categoria!.id })} className="text-sm font-medium text-emerald-700 underline">
            Usar la categoría sugerida: {sugerida.categoria.nombre}
          </button>
        )}
        <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 sm:gap-4">
          <Field label="Padre, madre o tutor"><input className={inputCls} value={f.tutor_nombre} onChange={set("tutor_nombre")} required maxLength={120} /></Field>
          <Field label="Celular del tutor"><input className={inputCls} value={f.tutor_telefono} onChange={set("tutor_telefono")} required inputMode="tel" maxLength={20} /></Field>
          <Field label="Parentesco (opcional)"><input className={inputCls} value={f.tutor_parentesco} onChange={set("tutor_parentesco")} placeholder="Madre, tío…" maxLength={40} /></Field>
          <label className="flex items-end gap-2 pb-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={f.activo} onChange={(e) => setF({ ...f, activo: e.target.checked })} />Alumno activo</label>
        </div>
        <Field label="Notas (salud, alergias, observaciones)"><textarea className={inputCls} rows={2} value={f.notas} onChange={set("notas")} maxLength={1000} /></Field>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={guardar.isPending}>Guardar</Button>
        </div>
      </form>
    </Modal>
  );
}

export function FormPago({ alumno, onClose }: { alumno: Alumno; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: tarifas } = useTarifas();
  const [modalidad, setModalidad] = useState<Modalidad>("mensual");
  const [metodo, setMetodo] = useState<Metodo>("efectivo");
  const [monto, setMonto] = useState("");
  const [nota, setNota] = useState("");
  const [fecha, setFecha] = useState(hoy());
  const [error, setError] = useState("");
  const tarifa = tarifas?.find((t) => t.modalidad === modalidad && t.categoria === alumno.categoria) ?? tarifas?.find((t) => t.modalidad === modalidad && t.categoria === null);
  const { data: historial } = useQuery({ queryKey: ["escuela", "pagos", "alumno", alumno.id], queryFn: () => api<Pago[]>("/api/escuela/pagos/", { query: { alumno: alumno.id } }) });

  const guardar = useMutation({
    mutationFn: () => api<Pago>("/api/escuela/pagos/", { method: "POST", mensaje: "Pago registrado", body: { alumno: alumno.id, modalidad, metodo, nota, fecha_pago: fecha, ...(monto ? { monto } : {}) } }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["escuela"] }); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); guardar.mutate(); };

  return (
    <Modal title={`Cobrar a ${alumno.nombre_completo}`} onClose={onClose}>
      <form onSubmit={enviar} className="space-y-4">
        <ErrorBox message={error} />
        <p className="text-sm text-slate-500">
          {alumno.pagado_hasta ? <>Pagado hasta el <strong className="text-slate-800">{fechaDia(alumno.pagado_hasta)}</strong>.</> : "Todavía no tiene pagos registrados."}
        </p>
        <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Modalidad">
          {MODALIDADES.map(([v, t]) => (
            <button key={v} type="button" role="radio" aria-checked={modalidad === v} onClick={() => setModalidad(v)}
                    className={`rounded-xl border px-2 py-2.5 text-sm font-semibold transition ${modalidad === v ? "border-emerald-600 bg-emerald-50 text-emerald-900" : "border-slate-200 text-slate-600 hover:bg-slate-50"}`}>{t}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Monto" hint={tarifa ? `Tarifa: Bs ${Number(tarifa.monto).toFixed(2)} (déjalo vacío para usarla)` : "No hay tarifa definida: escribe el monto"}>
            <input className={inputCls} type="number" min="0" step="0.5" inputMode="decimal" value={monto} onChange={(e) => setMonto(e.target.value)} placeholder={tarifa ? String(Number(tarifa.monto)) : "0"} />
          </Field>
          <Field label="Método"><select className={inputCls} value={metodo} onChange={(e) => setMetodo(e.target.value as Metodo)}>{METODOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>
          <Field label="Fecha del pago"><input type="date" className={inputCls} value={fecha} max={hoy()} onChange={(e) => setFecha(e.target.value)} required /></Field>
          <Field label="Nota (opcional)"><input className={inputCls} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={200} /></Field>
        </div>
        {modalidad !== "diario" && <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">El periodo empieza donde terminó el último pago {modalidad === "mensual" ? "y dura un mes" : "y dura un año"}.</p>}
        {historial && historial.length > 0 && (
          <div>
            <p className="mb-1 text-xs font-bold uppercase tracking-wider text-slate-400">Últimos pagos</p>
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-100 text-sm">
              {historial.slice(0, 4).map((p) => (
                <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="capitalize">{p.modalidad} · {fechaDia(p.fecha_pago)}</span><span className="font-semibold">Bs {Number(p.monto).toFixed(2)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={guardar.isPending}>Registrar pago</Button>
        </div>
      </form>
    </Modal>
  );
}

function Fila({ a, onEditar, onCobrar }: { a: Alumno; onEditar: () => void; onCobrar: () => void }) {
  const est = ESTADO_PAGO[a.estado_pago];
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-3 py-3 sm:px-4">
      <div className="min-w-0 flex-1 basis-48">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-semibold leading-tight">
          <span className="truncate">{a.nombre_completo}</span>
          <span className="text-xs font-normal text-slate-500">{a.edad} años</span>
          {!a.activo && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700">Inactivo</span>}
        </p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-sm text-slate-500">
          <span className="truncate">{a.tutor_nombre}</span>
          <a href={waLink(a.tutor_telefono, `Hola, le escribimos de la escuela de fútbol sobre ${a.nombres}.`)} target="_blank" rel="noreferrer"
             className="inline-flex items-center gap-1 text-emerald-700 hover:underline"><Icon name="telefono" className="h-3.5 w-3.5" />+{a.tutor_telefono}</a>
        </p>
      </div>
      <div className="flex items-center gap-2">
        <div className="text-right">
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${est.cls}`}>{est.texto}</span>
          {a.pagado_hasta && <p className="mt-0.5 text-[11px] text-slate-400">hasta {fechaDia(a.pagado_hasta)}</p>}
        </div>
        <Button onClick={onCobrar} className="!px-3 !py-2">Cobrar</Button>
        <Button variant="secondary" onClick={onEditar} className="!px-3 !py-2" aria-label={`Editar a ${a.nombre_completo}`}><Icon name="lapiz" className="h-4 w-4" /></Button>
      </div>
    </li>
  );
}

export default function Alumnos() {
  const { data: categorias = [] } = useCategorias();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("");
  const [pago, setPago] = useState("");
  const [inactivos, setInactivos] = useState(false);
  const [edit, setEdit] = useState<Alumno | "nuevo" | null>(null);
  const [cobrar, setCobrar] = useState<Alumno | null>(null);
  const [cerradas, setCerradas] = useState<Set<string>>(new Set());

  const { data, isLoading } = useQuery({
    queryKey: ["escuela", "alumnos", q, cat, pago, inactivos],
    queryFn: () => api<Alumno[]>("/api/escuela/alumnos/", { query: { q, categoria: cat, pago, activo: inactivos ? "0" : "1" } }),
  });

  // Una sección por categoría (más una para quienes aún no tienen), en el orden definido en «Categorías».
  const grupos = useMemo(() => {
    const out: { clave: string; titulo: string; detalle: string; alumnos: Alumno[] }[] = [];
    for (const c of categorias) {
      const alumnos = (data ?? []).filter((a) => a.categoria === c.id);
      if (alumnos.length || (!q && !pago && !cat && !inactivos && c.activa)) out.push({ clave: String(c.id), titulo: c.nombre, detalle: `${c.edad_min}-${c.edad_max} años${c.horario ? ` · ${c.horario}` : ""}`, alumnos });
    }
    const sin = (data ?? []).filter((a) => !a.categoria || !categorias.some((c) => c.id === a.categoria));
    if (sin.length) out.push({ clave: "sin", titulo: "Sin categoría", detalle: "Asígnales una categoría según su edad", alumnos: sin });
    return out;
  }, [data, categorias, q, pago, cat, inactivos]);

  const alternar = (k: string) => setCerradas((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  return (
    <div className="space-y-4">
      <Card className="grid grid-cols-2 gap-3 p-3 sm:p-4 lg:grid-cols-[1fr_11rem_11rem_auto_auto]">
        <div className="relative col-span-2 lg:col-span-1">
          <Icon name="busqueda" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className={`${inputCls} pl-9`} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar alumno, tutor o celular…" aria-label="Buscar" />
        </div>
        <select className={inputCls} value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Categoría">
          <option value="">Todas las categorías</option>
          {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          <option value="sin">Sin categoría</option>
        </select>
        <select className={inputCls} value={pago} onChange={(e) => setPago(e.target.value)} aria-label="Estado de pago">
          <option value="">Todos los pagos</option>
          <option value="al_dia">Al día</option>
          <option value="vencido">Vencidos</option>
          <option value="sin_pagos">Sin pagos</option>
        </select>
        <label className="flex items-center gap-2 text-sm text-slate-600"><input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={inactivos} onChange={(e) => setInactivos(e.target.checked)} />Ver inactivos</label>
        <Button onClick={() => setEdit("nuevo")}><Icon name="plus" className="h-4 w-4" />Nuevo alumno</Button>
      </Card>

      {isLoading ? <Loading /> : grupos.length === 0 ? (
        <Card><Empty icon="users">{categorias.length === 0 ? "Primero crea las categorías (pestaña «Categorías») y luego registra a tus alumnos." : "No hay alumnos con esos filtros."}</Empty></Card>
      ) : grupos.map((g) => {
        const cerrada = cerradas.has(g.clave);
        return (
          <Card key={g.clave} className="overflow-hidden">
            <button type="button" onClick={() => alternar(g.clave)} aria-expanded={!cerrada}
                    className="flex w-full items-center justify-between gap-3 bg-slate-50/70 px-3 py-3 text-left transition hover:bg-slate-100 sm:px-4">
              <span className="min-w-0">
                <span className="block font-bold text-slate-900">{g.titulo} <span className="ml-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800">{g.alumnos.length}</span></span>
                <span className="block truncate text-xs text-slate-500">{g.detalle}</span>
              </span>
              <Icon name="derecha" className={`h-5 w-5 text-slate-400 transition-transform ${cerrada ? "" : "rotate-90"}`} />
            </button>
            {!cerrada && (g.alumnos.length === 0
              ? <p className="px-4 py-4 text-sm text-slate-400">Aún no hay alumnos en esta categoría.</p>
              : <ul className="divide-y divide-slate-100">{g.alumnos.map((a) => <Fila key={a.id} a={a} onEditar={() => setEdit(a)} onCobrar={() => setCobrar(a)} />)}</ul>)}
          </Card>
        );
      })}

      {edit && <FormAlumno key={edit === "nuevo" ? "n" : edit.id} alumno={edit === "nuevo" ? null : edit} categorias={categorias} onClose={() => setEdit(null)} />}
      {cobrar && <FormPago key={cobrar.id} alumno={cobrar} onClose={() => setCobrar(null)} />}
    </div>
  );
}

