import { FormEvent, useState } from "react";
import { confirmar } from "../../lib/confirmar";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { bs, DIAS, hhmm } from "../../lib/fecha";
import type { Cancha, Tarifa } from "../../lib/types";
import { useCanchas } from "../hooks";
import { Button, Card, Empty, ErrorBox, Field, ImagenField, inputCls, Loading, Modal, PageHeader } from "../ui";
import { TIPOS } from "./Canchas";

type Tab = "datos" | "horarios" | "tarifas";

export default function CanchaDetalle() {
  const { id } = useParams();
  const { data, isLoading } = useCanchas();
  const [tab, setTab] = useState<Tab>("datos");
  if (isLoading) return <Loading />;
  const cancha = data?.find((c) => c.id === Number(id));
  if (!cancha) return <Card><Empty>No se encontró la cancha. <Link className="text-emerald-700 underline" to="/admin/canchas">Volver</Link></Empty></Card>;

  const tabs: [Tab, string][] = [["datos", "Datos"], ["horarios", "Horarios de atención"], ["tarifas", "Tarifas"]];
  return (
    <>
      <p className="mb-2 text-sm"><Link to="/admin/canchas" className="text-emerald-700 hover:underline">← Canchas</Link></p>
      <PageHeader title={cancha.nombre} subtitle={TIPOS[cancha.tipo]} />
      <div role="tablist" className="mb-5 flex gap-1 border-b border-slate-200">
        {tabs.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? "border-emerald-700 text-emerald-800" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
            {l}
          </button>
        ))}
      </div>
      {tab === "datos" && <Datos key={cancha.id} cancha={cancha} />}
      {tab === "horarios" && <Horarios key={cancha.horarios.map((h) => `${h.id}${h.apertura}${h.cierre}`).join()} cancha={cancha} />}
      {tab === "tarifas" && <Tarifas cancha={cancha} />}
    </>
  );
}

/* ───────────── Datos ───────────── */
function Datos({ cancha }: { cancha: Cancha }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [f, setF] = useState({
    nombre: cancha.nombre, tipo: cancha.tipo, descripcion: cancha.descripcion, activa: cancha.activa,
    orden: cancha.orden, duracion_minima: cancha.duracion_minima, incremento: cancha.incremento,
    duracion_maxima: cancha.duracion_maxima, adelanto_modo: cancha.adelanto_modo,
    adelanto_valor: cancha.adelanto_valor ?? "",
  });
  const [foto, setFoto] = useState<File | null>(null);
  const [quitarFoto, setQuitarFoto] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);

  const guardar = useMutation({
    mutationFn: () => {
      const payload: Record<string, unknown> = { ...f, adelanto_valor: f.adelanto_modo ? f.adelanto_valor || null : null };
      if (foto) {
        const fd = new FormData();
        for (const [k, v] of Object.entries(payload)) if (v !== null) fd.append(k, String(v));
        fd.append("foto", foto);
        return api<Cancha>(`/api/canchas/${cancha.id}/`, { method: "PATCH", body: fd });
      }
      return api<Cancha>(`/api/canchas/${cancha.id}/`, { method: "PATCH", body: quitarFoto ? { ...payload, quitar_foto: true } : payload });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["canchas"] }); setFoto(null); setQuitarFoto(false); setOk(true); },
    onError: (e) => { setError(errorMessage(e)); setOk(false); },
  });

  const eliminar = useMutation({
    mutationFn: () => api(`/api/canchas/${cancha.id}/`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["canchas"] }); navigate("/admin/canchas"); },
    onError: (e) => setError(errorMessage(e)),
  });

  const num = (k: "orden" | "duracion_minima" | "incremento" | "duracion_maxima") =>
    (e: { target: { value: string } }) => setF({ ...f, [k]: Number(e.target.value) });

  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); setOk(false); guardar.mutate(); };

  return (
    <Card className="p-5">
      <form onSubmit={enviar} className="space-y-5">
        <ErrorBox message={error} />
        {ok && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Cambios guardados.</p>}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre"><input className={inputCls} value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} required /></Field>
          <Field label="Tipo">
            <select className={inputCls} value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value as Cancha["tipo"] })}>
              {Object.entries(TIPOS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Descripción (se muestra en el sitio público)">
          <textarea className={inputCls} rows={3} value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} />
        </Field>

        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Duración mínima (min)"><input type="number" min={30} step={30} className={inputCls} value={f.duracion_minima} onChange={num("duracion_minima")} /></Field>
          <Field label="Incremento (min)" hint="30 permite agregar media hora">
            <select className={inputCls} value={f.incremento} onChange={num("incremento")}><option value={30}>30</option><option value={60}>60</option></select>
          </Field>
          <Field label="Duración máxima (min)"><input type="number" min={30} step={30} className={inputCls} value={f.duracion_maxima} onChange={num("duracion_maxima")} /></Field>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Adelanto para esta cancha" hint="Por defecto usa el configurado para todo el complejo.">
            <select className={inputCls} value={f.adelanto_modo} onChange={(e) => setF({ ...f, adelanto_modo: e.target.value as Cancha["adelanto_modo"] })}>
              <option value="">Usar el del complejo</option>
              <option value="ninguno">Sin adelanto</option>
              <option value="porcentaje">Porcentaje del total</option>
              <option value="monto">Monto fijo</option>
            </select>
          </Field>
          {(f.adelanto_modo === "porcentaje" || f.adelanto_modo === "monto") && (
            <Field label={f.adelanto_modo === "porcentaje" ? "Porcentaje (%)" : "Monto (Bs)"}>
              <input type="number" min={0} step="0.01" className={inputCls} value={f.adelanto_valor} onChange={(e) => setF({ ...f, adelanto_valor: e.target.value })} required />
            </Field>
          )}
        </div>

        <div className="grid items-end gap-4 sm:grid-cols-2">
          <ImagenField label="Foto" actual={cancha.foto} archivo={foto} onArchivo={setFoto} quitar={quitarFoto} onQuitar={setQuitarFoto} ajuste="object-cover" />
          <Field label="Orden en la lista"><input type="number" min={0} className={inputCls} value={f.orden} onChange={num("orden")} /></Field>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={f.activa} onChange={(e) => setF({ ...f, activa: e.target.checked })} className="h-4 w-4 accent-emerald-700" />
          Cancha activa (disponible para reservar)
        </label>

        <div className="flex flex-wrap justify-between gap-2 border-t border-slate-100 pt-4">
          <Button variant="danger" disabled={eliminar.isPending}
                  onClick={() => confirmar(`¿Eliminar la cancha «${cancha.nombre}»?`, { mensaje: "Esto borra también sus horarios y tarifas.", confirmar: "Eliminar" }).then((ok) => ok && eliminar.mutate())}>
            Eliminar cancha
          </Button>
          <Button type="submit" disabled={guardar.isPending}>{guardar.isPending ? "Guardando…" : "Guardar cambios"}</Button>
        </div>
      </form>
    </Card>
  );
}

/* ───────────── Horarios ───────────── */
type FilaHorario = { dia: number; abre: boolean; apertura: string; cierre: string; id?: number };

function Horarios({ cancha }: { cancha: Cancha }) {
  const qc = useQueryClient();
  const [filas, setFilas] = useState<FilaHorario[]>(() =>
    DIAS.map((_, dia) => {
      const h = cancha.horarios.find((x) => x.dia_semana === dia);
      return { dia, abre: !!h, apertura: h ? hhmm(h.apertura) : "08:00", cierre: h ? hhmm(h.cierre) : "00:00", id: h?.id };
    }),
  );
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);

  const cambiar = (dia: number, patch: Partial<FilaHorario>) => {
    setOk(false);
    setFilas(filas.map((f) => (f.dia === dia ? { ...f, ...patch } : f)));
  };

  const guardar = useMutation({
    mutationFn: async () => {
      for (const f of filas) {
        const body = { cancha: cancha.id, dia_semana: f.dia, apertura: f.apertura, cierre: f.cierre };
        if (!f.abre && f.id) await api(`/api/horarios/${f.id}/`, { method: "DELETE" });
        else if (f.abre && f.id) await api(`/api/horarios/${f.id}/`, { method: "PATCH", body });
        else if (f.abre) await api("/api/horarios/", { method: "POST", body });
      }
    },
    onSuccess: () => { setOk(true); setError(""); qc.invalidateQueries({ queryKey: ["canchas"] }); },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Card className="p-5">
      <p className="mb-4 text-sm text-slate-600">
        Define cuándo atiende la cancha cada día. Un cierre a las <strong>00:00</strong> significa medianoche;
        si el cierre es menor que la apertura (ej. 02:00) se entiende que cierra de madrugada del día siguiente.
      </p>
      <ErrorBox message={error} />
      {ok && <p role="status" className="mb-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Horarios guardados.</p>}
      <ul className="divide-y divide-slate-100">
        {filas.map((f) => (
          <li key={f.dia} className="flex flex-wrap items-center gap-3 py-3">
            <label className="flex w-36 items-center gap-2 text-sm font-medium">
              <input type="checkbox" checked={f.abre} onChange={(e) => cambiar(f.dia, { abre: e.target.checked })} className="h-4 w-4 accent-emerald-700" />
              {DIAS[f.dia]}
            </label>
            {f.abre ? (
              <>
                <input type="time" aria-label={`Apertura ${DIAS[f.dia]}`} className={`${inputCls} w-32`} value={f.apertura} onChange={(e) => cambiar(f.dia, { apertura: e.target.value })} required />
                <span className="text-slate-400">a</span>
                <input type="time" aria-label={`Cierre ${DIAS[f.dia]}`} className={`${inputCls} w-32`} value={f.cierre} onChange={(e) => cambiar(f.dia, { cierre: e.target.value })} required />
              </>
            ) : <span className="text-sm text-slate-400">Cerrado</span>}
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap justify-between gap-2">
        <Button variant="secondary" onClick={() => { const l = filas[0]; setOk(false); setFilas(filas.map((f) => ({ ...f, abre: l.abre, apertura: l.apertura, cierre: l.cierre }))); }}>
          Copiar el lunes a todos los días
        </Button>
        <Button disabled={guardar.isPending} onClick={() => guardar.mutate()}>{guardar.isPending ? "Guardando…" : "Guardar horarios"}</Button>
      </div>
    </Card>
  );
}

/* ───────────── Tarifas ───────────── */
const aMin = (t: string, fin = false) => {
  const m = Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return fin && m === 0 ? 1440 : m;
};

/** Horarios de atención que no tienen precio: esos horarios no se pueden reservar. */
function huecosSinTarifa(cancha: Cancha): string[] {
  const huecos: string[] = [];
  for (const h of cancha.horarios) {
    const ini = aMin(h.apertura);
    let fin = aMin(h.cierre);
    if (fin <= ini) fin += 1440;
    const sin: number[] = [];
    for (let m = ini; m < fin; m += 30) {
      const dia = m >= 1440 ? (h.dia_semana + 1) % 7 : h.dia_semana;
      const mm = m % 1440;
      const hay = cancha.tarifas.some((t) => (t.dia_semana === null || t.dia_semana === dia) && aMin(t.hora_inicio) <= mm && mm < aMin(t.hora_fin, true));
      if (!hay) sin.push(m);
    }
    if (sin.length) {
      const f = (m: number) => `${String(Math.floor((m % 1440) / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
      huecos.push(`${DIAS[h.dia_semana]} (${sin.length * 30} min, desde ${f(sin[0])})`);
    }
  }
  return huecos;
}

function TarifaModal({ cancha, tarifa, onClose }: { cancha: Cancha; tarifa: Tarifa | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [dia, setDia] = useState(tarifa?.dia_semana == null ? "" : String(tarifa.dia_semana));
  const [ini, setIni] = useState(tarifa ? hhmm(tarifa.hora_inicio) : "08:00");
  const [fin, setFin] = useState(tarifa ? hhmm(tarifa.hora_fin) : "18:00");
  const [precio, setPrecio] = useState(tarifa?.precio_hora ?? "");
  const [error, setError] = useState("");
  const guardar = useMutation({
    mutationFn: () => {
      const body = { cancha: cancha.id, dia_semana: dia === "" ? null : Number(dia), hora_inicio: ini, hora_fin: fin, precio_hora: precio };
      return tarifa
        ? api(`/api/tarifas/${tarifa.id}/`, { method: "PATCH", body })
        : api("/api/tarifas/", { method: "POST", body });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["canchas"] }); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); guardar.mutate(); };
  return (
    <Modal title={tarifa ? "Editar tarifa" : "Nueva tarifa"} onClose={onClose}>
      <form onSubmit={enviar} className="space-y-4">
        <ErrorBox message={error} />
        <Field label="Aplica a" hint="Una tarifa de un día concreto tiene prioridad sobre la de «todos los días».">
          <select className={inputCls} value={dia} onChange={(e) => setDia(e.target.value)}>
            <option value="">Todos los días</option>
            {DIAS.map((d, i) => <option key={d} value={i}>{d}</option>)}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-4">
          <Field label="Desde"><input type="time" className={inputCls} value={ini} onChange={(e) => setIni(e.target.value)} required /></Field>
          <Field label="Hasta" hint="00:00 = medianoche"><input type="time" className={inputCls} value={fin} onChange={(e) => setFin(e.target.value)} required /></Field>
        </div>
        <Field label="Precio por hora (Bs)" hint="Una media hora se cobra proporcional (la mitad).">
          <input type="number" min={0} step="0.01" className={inputCls} value={precio} onChange={(e) => setPrecio(e.target.value)} required />
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={guardar.isPending}>Guardar</Button>
        </div>
      </form>
    </Modal>
  );
}

function Tarifas({ cancha }: { cancha: Cancha }) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<Tarifa | "nueva" | null>(null);
  const [error, setError] = useState("");
  const borrar = useMutation({
    mutationFn: (t: Tarifa) => api(`/api/tarifas/${t.id}/`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["canchas"] }),
    onError: (e) => setError(errorMessage(e)),
  });
  const huecos = huecosSinTarifa(cancha);
  const ordenadas = [...cancha.tarifas].sort(
    (a, b) => (a.dia_semana ?? -1) - (b.dia_semana ?? -1) || a.hora_inicio.localeCompare(b.hora_inicio),
  );

  return (
    <div className="space-y-4">
      {huecos.length > 0 && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <strong>Hay horarios de atención sin precio</strong> y por eso no se pueden reservar: {huecos.join("; ")}.
          Agrega una tarifa que los cubra.
        </div>
      )}
      <ErrorBox message={error} />
      <Card>
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <p className="text-sm text-slate-600">Precio por hora según el día y la franja horaria.</p>
          <Button onClick={() => setEdit("nueva")}>+ Agregar tarifa</Button>
        </div>
        {ordenadas.length === 0 ? <Empty>Esta cancha todavía no tiene tarifas.</Empty> : (
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-2">Día</th><th className="px-4 py-2">Franja</th><th className="px-4 py-2 text-right">Precio/hora</th><th className="px-4 py-2" /></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {ordenadas.map((t) => (
                <tr key={t.id}>
                  <td className="px-4 py-3">{t.dia_semana === null ? "Todos los días" : DIAS[t.dia_semana]}</td>
                  <td className="px-4 py-3">{hhmm(t.hora_inicio)} – {hhmm(t.hora_fin) === "00:00" ? "24:00" : hhmm(t.hora_fin)}</td>
                  <td className="px-4 py-3 text-right font-medium">{bs(t.precio_hora)}</td>
                  <td className="px-4 py-3 text-right">
                    <Button variant="ghost" onClick={() => setEdit(t)}>Editar</Button>
                    <Button variant="ghost" className="text-red-600" onClick={() => confirmar("¿Eliminar esta tarifa?", { confirmar: "Eliminar" }).then((ok) => ok && borrar.mutate(t))}>Eliminar</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {edit && <TarifaModal key={edit === "nueva" ? "n" : edit.id} cancha={cancha} tarifa={edit === "nueva" ? null : edit} onClose={() => setEdit(null)} />}
    </div>
  );
}
