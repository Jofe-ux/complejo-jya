import { FormEvent, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../lib/api";
import { confirmar } from "../lib/confirmar";
import { bs, capitalizar, DIAS, duracionTexto, fechaLarga, hhmm, hoy, hora } from "../lib/fecha";
import { Icon } from "../lib/iconos";
import type { Cancha, ReservaRecurrente, SesionRecurrente } from "../lib/types";
import { Button, Empty, ErrorBox, Field, inputCls, Loading, Modal } from "./ui";

const LETRAS = ["L", "M", "X", "J", "V", "S", "D"];
const CORTOS = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

const fechaCorta = (f: string) => f.split("-").reverse().join("/");
const sumarMin = (t: string, min: number) => {
  const [h, m] = t.split(":").map(Number);
  const total = h * 60 + m + min;
  return `${String(Math.floor(total / 60) % 24).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
};
const diasTexto = (d: number[]) => [...d].sort().map((x) => CORTOS[x]).join(" · ");

/** Refresca todo lo que depende de los horarios fijos (calendario, disponibilidad, lista). */
export function useRefrescarRecurrentes() {
  const qc = useQueryClient();
  return () => {
    for (const k of ["recurrentes", "calendario", "slots", "resumen"]) qc.invalidateQueries({ queryKey: [k] });
  };
}

export function useRecurrentes() {
  return useQuery({ queryKey: ["recurrentes"], queryFn: () => api<ReservaRecurrente[]>("/api/recurrentes/") });
}

function estadoRegla(r: ReservaRecurrente): { texto: string; clase: string } {
  if (!r.activa) return { texto: "Pausada", clase: "bg-slate-100 text-slate-600 ring-slate-500/20" };
  if (r.fecha_fin && r.fecha_fin < hoy()) return { texto: "Finalizada", clase: "bg-slate-100 text-slate-600 ring-slate-500/20" };
  if (r.fecha_inicio > hoy()) return { texto: "Por empezar", clase: "bg-sky-50 text-sky-800 ring-sky-600/20" };
  return { texto: "Activa", clase: "bg-violet-50 text-violet-800 ring-violet-600/20" };
}

/* ───────────────────────── Formulario ───────────────────────── */
const HORAS = Array.from({ length: 36 }, (_, i) => {
  const t = 6 * 60 + i * 30; // 06:00 … 23:30
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
});
const DURACIONES = Array.from({ length: 16 }, (_, i) => (i + 1) * 30); // 30 min … 8 h

function Formulario({
  canchas, regla, canchaInicial, onVolver, onListo,
}: { canchas: Cancha[]; regla: ReservaRecurrente | null; canchaInicial?: number; onVolver: () => void; onListo: () => void }) {
  const refrescar = useRefrescarRecurrentes();
  const activas = canchas.filter((c) => c.activa);
  const [f, setF] = useState({
    nombre: regla?.nombre ?? "",
    cancha: regla?.cancha ?? canchaInicial ?? activas[0]?.id ?? 0,
    dias: regla?.dias_semana ?? ([] as number[]),
    hora: regla ? hhmm(regla.hora_inicio) : "17:00",
    duracion: regla?.duracion_min ?? 120,
    desde: regla?.fecha_inicio ?? hoy(),
    sinFin: regla ? regla.fecha_fin === null : true,
    hasta: regla?.fecha_fin ?? "",
    monto: regla?.monto ?? "",
    responsable: regla?.responsable ?? "",
    telefono: regla?.telefono ?? "",
    notas: regla?.notas ?? "",
    activa: regla?.activa ?? true,
  });
  const [error, setError] = useState("");
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const guardar = useMutation({
    mutationFn: () => {
      const body = {
        nombre: f.nombre.trim(), cancha: f.cancha, dias_semana: [...f.dias].sort(), hora_inicio: f.hora,
        duracion_min: f.duracion, fecha_inicio: f.desde, fecha_fin: f.sinFin ? null : f.hasta || null,
        monto: f.monto === "" ? null : f.monto, responsable: f.responsable.trim(), telefono: f.telefono.trim(),
        notas: f.notas.trim(), activa: f.activa,
      };
      const mensaje = regla ? "Reserva recurrente actualizada" : "Reserva recurrente creada: ese horario queda bloqueado";
      return regla
        ? api<ReservaRecurrente>(`/api/recurrentes/${regla.id}/`, { method: "PATCH", body, mensaje })
        : api<ReservaRecurrente>("/api/recurrentes/", { method: "POST", body, mensaje });
    },
    onSuccess: () => { refrescar(); onListo(); },
    onError: (e) => setError(errorMessage(e)),
  });

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (f.nombre.trim().length < 2) return setError("Escribe un nombre, por ejemplo «Escuela de fútbol».");
    if (!f.cancha) return setError("Elige una cancha.");
    if (f.dias.length === 0) return setError("Elige al menos un día de la semana.");
    if (!f.sinFin && !f.hasta) return setError("Indica hasta qué fecha dura, o marca «sin fecha de fin».");
    guardar.mutate();
  };

  const fin = sumarMin(f.hora, f.duracion);
  const alternarDia = (d: number) =>
    setF((x) => ({ ...x, dias: x.dias.includes(d) ? x.dias.filter((y) => y !== d) : [...x.dias, d] }));

  return (
    <form onSubmit={enviar} className="space-y-5">
      <button type="button" onClick={onVolver} className="-mt-1 inline-flex items-center gap-1 text-sm font-semibold text-slate-500 transition hover:text-slate-900">
        <Icon name="izquierda" className="h-4 w-4" /> Volver a la lista
      </button>
      <ErrorBox message={error} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nombre">
          <input className={inputCls} value={f.nombre} onChange={(e) => set("nombre", e.target.value)} placeholder="Ej: Escuela de fútbol infantil" maxLength={120} required />
        </Field>
        <Field label="Cancha">
          <select className={inputCls} value={f.cancha} onChange={(e) => set("cancha", Number(e.target.value))}>
            {activas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </Field>
      </div>

      <fieldset>
        <legend className="mb-1.5 text-[13px] font-semibold text-slate-700">Días de la semana</legend>
        <div className="flex flex-wrap gap-2">
          {LETRAS.map((l, d) => (
            <button key={d} type="button" onClick={() => alternarDia(d)} aria-pressed={f.dias.includes(d)} title={DIAS[d]}
                    className={`grid h-11 w-11 place-items-center rounded-full border-2 text-sm font-bold transition-all active:scale-90 ${
                      f.dias.includes(d) ? "border-violet-600 bg-violet-600 text-white shadow-md shadow-violet-600/25" : "border-slate-200 bg-white text-slate-600 hover:border-violet-300"}`}>
              {l}
            </button>
          ))}
          <span className="ml-1 self-center text-xs text-slate-500">{f.dias.length ? diasTexto(f.dias) : "Toca los días en que se repite"}</span>
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Hora de inicio">
          <select className={inputCls} value={f.hora} onChange={(e) => set("hora", e.target.value)}>
            {HORAS.map((h) => <option key={h} value={h}>{h}</option>)}
          </select>
        </Field>
        <Field label="Duración por sesión">
          <select className={inputCls} value={f.duracion} onChange={(e) => set("duracion", Number(e.target.value))}>
            {DURACIONES.map((d) => <option key={d} value={d}>{duracionTexto(d)}</option>)}
          </select>
        </Field>
        <div className="flex items-end">
          <p className="w-full rounded-xl bg-violet-50 px-3.5 py-2.5 text-sm font-semibold text-violet-900">{f.hora} – {fin}</p>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Empieza el">
          <input type="date" className={inputCls} value={f.desde} min={regla ? undefined : hoy()} onChange={(e) => set("desde", e.target.value)} required />
        </Field>
        <div>
          <Field label="Termina el">
            <input type="date" className={inputCls} value={f.sinFin ? "" : f.hasta} min={f.desde} disabled={f.sinFin} onChange={(e) => set("hasta", e.target.value)} />
          </Field>
          <label className="mt-2 flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="h-4 w-4 accent-violet-600" checked={f.sinFin} onChange={(e) => set("sinFin", e.target.checked)} />
            Sin fecha de fin (se repite siempre)
          </label>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Monto por sesión (opcional)" hint="Déjalo vacío si no se cobra, como en la escuela.">
          <input type="number" min={0} step="0.01" inputMode="decimal" className={inputCls} value={f.monto} placeholder="Sin monto" onChange={(e) => set("monto", e.target.value)} />
        </Field>
        <Field label="Responsable (opcional)">
          <input className={inputCls} value={f.responsable} onChange={(e) => set("responsable", e.target.value)} maxLength={120} />
        </Field>
        <Field label="Celular (opcional)">
          <input className={inputCls} value={f.telefono} onChange={(e) => set("telefono", e.target.value)} inputMode="tel" maxLength={30} />
        </Field>
      </div>

      <Field label="Notas (opcional)">
        <input className={inputCls} value={f.notas} onChange={(e) => set("notas", e.target.value)} placeholder="Ej: grupo de 8 a 12 años" />
      </Field>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4 accent-violet-600" checked={f.activa} onChange={(e) => set("activa", e.target.checked)} />
        Activa (si la pausas, esas horas vuelven a quedar libres)
      </label>

      <p className="rounded-xl bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600">
        Mientras esté activa, estas horas <strong>no se pueden reservar</strong> desde la web ni desde el panel. Antes de guardar se
        revisa que no choque con reservas, bloqueos u otras reservas recurrentes.
      </p>

      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onVolver}>Cancelar</Button>
        <Button type="submit" loading={guardar.isPending}>{regla ? "Guardar cambios" : "Crear reserva recurrente"}</Button>
      </div>
    </form>
  );
}

/* ───────────────────────── Lista ───────────────────────── */
function Tarjeta({ r, onEditar }: { r: ReservaRecurrente; onEditar: () => void }) {
  const refrescar = useRefrescarRecurrentes();
  const est = estadoRegla(r);
  const alternar = useMutation({
    mutationFn: () => api(`/api/recurrentes/${r.id}/`, { method: "PATCH", body: { activa: !r.activa }, mensaje: r.activa ? "Reserva recurrente pausada: esas horas quedan libres" : "Reserva recurrente activada: esas horas quedan bloqueadas" }),
    onSuccess: refrescar,
  });
  const borrar = useMutation({
    mutationFn: () => api(`/api/recurrentes/${r.id}/`, { method: "DELETE", mensaje: "Reserva recurrente eliminada" }),
    onSuccess: refrescar,
  });
  const restaurar = useMutation({
    mutationFn: (fecha: string) => api(`/api/recurrentes/${r.id}/restaurar/`, { method: "POST", body: { fecha }, mensaje: "Sesión restaurada" }),
    onSuccess: refrescar,
  });
  const futurasOmitidas = r.fechas_omitidas.filter((f) => f >= hoy());

  return (
    <li className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm shadow-slate-900/[0.03]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-bold text-slate-900">
            <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-violet-100 text-violet-700"><Icon name="repetir" className="h-4 w-4" /></span>
            <span className="truncate">{r.nombre}</span>
          </p>
          <p className="mt-1 text-sm text-slate-500">{r.cancha_nombre}{r.responsable ? ` · ${r.responsable}` : ""}</p>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${est.clase}`}>{est.texto}</span>
      </div>

      <dl className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
        <div className="flex gap-2"><dt className="text-slate-500">Días:</dt><dd className="font-medium">{diasTexto(r.dias_semana)}</dd></div>
        <div className="flex gap-2"><dt className="text-slate-500">Horario:</dt><dd className="font-medium">{hhmm(r.hora_inicio)} – {sumarMin(hhmm(r.hora_inicio), r.duracion_min)} ({duracionTexto(r.duracion_min)})</dd></div>
        <div className="flex gap-2"><dt className="text-slate-500">Vigencia:</dt><dd className="font-medium">{fechaCorta(r.fecha_inicio)} → {r.fecha_fin ? fechaCorta(r.fecha_fin) : "sin fecha de fin"}</dd></div>
        <div className="flex gap-2"><dt className="text-slate-500">Monto:</dt><dd className="font-medium">{r.monto !== null ? `${bs(r.monto)} por sesión` : "Sin monto"}</dd></div>
        {r.proxima && r.activa && <div className="flex gap-2 sm:col-span-2"><dt className="text-slate-500">Próxima sesión:</dt><dd className="font-medium">{capitalizar(fechaLarga(r.proxima))}</dd></div>}
      </dl>
      {r.notas && <p className="mt-2 text-sm text-slate-600">{r.notas}</p>}

      {futurasOmitidas.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <span className="font-semibold">Días omitidos:</span>
          {futurasOmitidas.map((f) => (
            <span key={f} className="inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 ring-1 ring-amber-200">
              {fechaCorta(f)}
              <button type="button" onClick={() => restaurar.mutate(f)} disabled={restaurar.isPending} className="font-semibold text-amber-800 underline-offset-2 hover:underline">Restaurar</button>
            </span>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
        <Button variant="secondary" className="!px-3 !py-1.5" onClick={onEditar}><Icon name="lapiz" className="h-3.5 w-3.5" /> Editar</Button>
        <Button variant="ghost" className="!px-3 !py-1.5" loading={alternar.isPending} onClick={() => alternar.mutate()}>{r.activa ? "Pausar" : "Activar"}</Button>
        <Button variant="ghost" className="!px-3 !py-1.5 text-red-600 hover:!bg-red-50"
                onClick={() => confirmar(`¿Eliminar «${r.nombre}»?`, { mensaje: "Esas horas quedarán libres para reservar. No se puede deshacer.", confirmar: "Eliminar" }).then((ok) => ok && borrar.mutate())}>
          Eliminar
        </Button>
      </div>
    </li>
  );
}

/** Gestor de reservas recurrentes. `abrirEn` permite entrar directo a editar una (desde el calendario) o a crear. */
export function RecurrentesModal({
  canchas, onClose, abrirEn, canchaInicial,
}: { canchas: Cancha[]; onClose: () => void; abrirEn?: ReservaRecurrente | "nueva"; canchaInicial?: number }) {
  const lista = useRecurrentes();
  const [vista, setVista] = useState<"lista" | { regla: ReservaRecurrente | null }>(
    abrirEn === "nueva" ? { regla: null } : abrirEn ? { regla: abrirEn } : "lista",
  );
  const ordenadas = useMemo(() => {
    const orden = (r: ReservaRecurrente) => (estadoRegla(r).texto === "Activa" ? 0 : estadoRegla(r).texto === "Por empezar" ? 1 : 2);
    return [...(lista.data ?? [])].sort((a, b) => orden(a) - orden(b) || a.nombre.localeCompare(b.nombre));
  }, [lista.data]);

  const enLista = vista === "lista";
  return (
    <Modal title={enLista ? "Reservas recurrentes" : vista.regla ? "Editar reserva recurrente" : "Nueva reserva recurrente"} onClose={onClose} wide>
      {enLista ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-md text-sm text-slate-500">
              Horarios fijos que se repiten cada semana, como la escuela o los grupos de adultos. Esas horas quedan bloqueadas para reservar.
            </p>
            <Button onClick={() => setVista({ regla: null })}><Icon name="plus" className="h-4 w-4" /> Nueva recurrente</Button>
          </div>
          {lista.isLoading ? <Loading /> : ordenadas.length === 0 ? (
            <Empty icon="repetir">Todavía no hay reservas recurrentes. Crea la primera, por ejemplo «Escuela de fútbol» los lunes y miércoles de 15:00 a 17:00.</Empty>
          ) : (
            <ul className="space-y-3">{ordenadas.map((r) => <Tarjeta key={r.id} r={r} onEditar={() => setVista({ regla: r })} />)}</ul>
          )}
        </div>
      ) : (
        <Formulario canchas={canchas} regla={vista.regla} canchaInicial={canchaInicial} onVolver={() => (abrirEn ? onClose() : setVista("lista"))} onListo={() => (abrirEn ? onClose() : setVista("lista"))} />
      )}
    </Modal>
  );
}

/* ───────────────────────── Detalle de una sesión (clic en el calendario) ───────────────────────── */
export function SesionRecurrenteModal({
  sesion, canchaNombre, canchas, onClose,
}: { sesion: SesionRecurrente; canchaNombre: string; canchas: Cancha[]; onClose: () => void }) {
  const refrescar = useRefrescarRecurrentes();
  const lista = useRecurrentes();
  const regla = lista.data?.find((r) => r.id === sesion.regla);
  const [editar, setEditar] = useState(false);
  const yaTermino = new Date(sesion.fin).getTime() <= Date.now();

  const omitir = useMutation({
    mutationFn: () => api(`/api/recurrentes/${sesion.regla}/omitir/`, { method: "POST", body: { fecha: sesion.fecha }, mensaje: "Sesión omitida: ese día el horario queda libre" }),
    onSuccess: () => { refrescar(); onClose(); },
  });

  if (editar && regla) return <RecurrentesModal canchas={canchas} onClose={onClose} abrirEn={regla} />;

  return (
    <Modal title="Reserva recurrente" onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-violet-100 text-violet-700"><Icon name="repetir" className="h-5 w-5" /></span>
          <div>
            <p className="text-lg font-extrabold tracking-tight">{sesion.nombre}</p>
            <p className="text-sm text-slate-500">{canchaNombre}</p>
          </div>
        </div>
        <dl className="space-y-2 rounded-xl bg-slate-50 p-4 text-sm">
          <div className="flex justify-between gap-4"><dt className="text-slate-500">Día</dt><dd className="font-medium">{capitalizar(fechaLarga(sesion.fecha))}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-slate-500">Horario</dt><dd className="font-medium">{hora(sesion.inicio)} – {hora(sesion.fin)}</dd></div>
          <div className="flex justify-between gap-4"><dt className="text-slate-500">Monto</dt><dd className="font-medium">{sesion.monto !== null ? bs(sesion.monto) : "Sin monto"}</dd></div>
          {sesion.responsable && <div className="flex justify-between gap-4"><dt className="text-slate-500">Responsable</dt><dd className="font-medium">{sesion.responsable}</dd></div>}
          {sesion.telefono && <div className="flex justify-between gap-4"><dt className="text-slate-500">Celular</dt><dd className="font-medium">{sesion.telefono}</dd></div>}
          {sesion.notas && <div className="flex justify-between gap-4"><dt className="text-slate-500">Notas</dt><dd className="text-right font-medium">{sesion.notas}</dd></div>}
        </dl>
        {regla && <p className="text-xs text-slate-500">Se repite: {diasTexto(regla.dias_semana)} · desde {fechaCorta(regla.fecha_inicio)} {regla.fecha_fin ? `hasta ${fechaCorta(regla.fecha_fin)}` : "sin fecha de fin"}.</p>}

        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-4">
          {!yaTermino && (
            <Button variant="secondary" loading={omitir.isPending}
                    onClick={() => confirmar("¿Omitir solo este día?", { mensaje: `El ${fechaLarga(sesion.fecha)} el horario quedará libre para reservar. Las demás semanas siguen igual.`, confirmar: "Omitir este día" }).then((ok) => ok && omitir.mutate())}>
              Omitir solo este día
            </Button>
          )}
          <Button disabled={!regla} onClick={() => setEditar(true)}><Icon name="lapiz" className="h-4 w-4" /> Editar la serie</Button>
        </div>
      </div>
    </Modal>
  );
}
