import { FormEvent, useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage, Page } from "../lib/api";
import { bs, duracionTexto, fechaHora, hoy, hora } from "../lib/fecha";
import type { Cancha, Cliente, Cotizacion, EstadoReserva, MetodoPagoTipo, Reserva, Slot } from "../lib/types";
import { toast } from "../lib/toast";
import { Button, ErrorBox, EstadoBadge, Field, inputCls, Modal } from "./ui";

export function useRefrescarReservas() {
  const qc = useQueryClient();
  return () => {
    for (const k of ["calendario", "reservas", "resumen", "clientes", "reservas-cliente"]) {
      qc.invalidateQueries({ queryKey: [k] });
    }
  };
}

type Inicial = { cancha?: number; fecha?: string; inicio?: string };

export function NuevaReservaModal({
  canchas, inicial, onClose,
}: { canchas: Cancha[]; inicial?: Inicial; onClose: () => void }) {
  const refrescar = useRefrescarReservas();
  const activas = canchas.filter((c) => c.activa);
  const [canchaId, setCanchaId] = useState<number>(inicial?.cancha ?? activas[0]?.id ?? 0);
  const cancha = activas.find((c) => c.id === canchaId);
  // Nunca se registra una reserva en una fecha que ya pasó: si llega una pasada, se empieza desde hoy.
  const [fecha, setFecha] = useState(inicial?.fecha && inicial.fecha >= hoy() ? inicial.fecha : hoy());
  useEffect(() => {
    if (inicial?.fecha && inicial.fecha < hoy()) toast.info("Ese día ya pasó: te mostramos los horarios de hoy.");
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [duracion, setDuracion] = useState(cancha?.duracion_minima ?? 60);
  const [sel, setSel] = useState(inicial?.inicio && new Date(inicial.inicio).getTime() >= Date.now() ? inicial.inicio : "");
  const [telefono, setTelefono] = useState("");
  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [origen, setOrigen] = useState("whatsapp");
  const [notas, setNotas] = useState("");
  const [error, setError] = useState("");
  const [cupon, setCupon] = useState("");
  const [cuponAplicado, setCuponAplicado] = useState("");
  const [automaticas, setAutomaticas] = useState(true);

  const duraciones = useMemo(() => {
    if (!cancha) return [];
    const out: number[] = [];
    for (let d = cancha.duracion_minima; d <= cancha.duracion_maxima; d += cancha.incremento) out.push(d);
    return out;
  }, [cancha]);

  useEffect(() => {
    if (cancha && !duraciones.includes(duracion)) setDuracion(cancha.duracion_minima);
  }, [cancha, duraciones, duracion]);

  const slotsQ = useQuery({
    queryKey: ["slots", canchaId, fecha, duracion],
    queryFn: () =>
      api<{ horarios: Slot[] }>(`/api/public/canchas/${canchaId}/disponibilidad/`, { query: { fecha, duracion } }),
    enabled: !!cancha && !!fecha && duraciones.includes(duracion),
  });
  const libres = (slotsQ.data?.horarios ?? []).filter((s) => s.disponible);
  const elegido = libres.find((s) => new Date(s.inicio).getTime() === new Date(sel || 0).getTime());

  const cotizacion = useQuery({
    queryKey: ["cotizar", canchaId, elegido?.inicio, duracion, cuponAplicado, automaticas, telefono.replace(/\D/g, "")],
    queryFn: () =>
      api<Cotizacion>(`/api/public/canchas/${canchaId}/cotizar/`, {
        method: "POST",
        body: { inicio: elegido!.inicio, duracion, codigo: cuponAplicado, automaticas, telefono },
        mensaje: false, // es una consulta de precio, no una acción: sin aviso (se repite al escribir)
      }),
    enabled: !!elegido,
  });
  const cot = cotizacion.data;

  const sugerencias = useQuery({
    queryKey: ["clientes-sug", telefono],
    queryFn: () => api<Page<Cliente>>("/api/clientes/", { query: { q: telefono } }),
    enabled: telefono.replace(/\D/g, "").length >= 4,
  });

  const crear = useMutation({
    mutationFn: () =>
      api<Reserva>("/api/reservas/manual/", {
        method: "POST",
        body: { cancha: canchaId, inicio: elegido!.inicio, duracion, nombre, telefono, email, origen, notas, codigo_cupon: cuponAplicado, automaticas },
      }),
    onSuccess: () => {
      refrescar();
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!elegido) return setError("Elige un horario disponible.");
    if (new Date(elegido.inicio).getTime() < Date.now()) {
      toast.alerta("Ese horario ya pasó: elige uno que todavía no haya empezado.");
      return setError("Ese horario ya pasó. Elige otro.");
    }
    crear.mutate();
  };

  return (
    <Modal title="Nueva reserva" onClose={onClose} wide>
      {activas.length === 0 ? (
        <p className="text-sm text-slate-600">Primero crea al menos una cancha activa.</p>
      ) : (
        <form onSubmit={enviar} className="space-y-4">
          <ErrorBox message={error} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Cancha">
              <select className={inputCls} value={canchaId} onChange={(e) => { setCanchaId(Number(e.target.value)); setSel(""); }}>
                {activas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </Field>
            <Field label="Fecha">
              <input type="date" className={inputCls} value={fecha} min={hoy()} required
                     onChange={(e) => {
                       if (e.target.value && e.target.value < hoy()) {
                         toast.alerta("No se puede reservar en una fecha que ya pasó.");
                         setFecha(hoy());
                       } else setFecha(e.target.value);
                       setSel("");
                     }} />
            </Field>
            <Field label="Duración">
              <select className={inputCls} value={duracion} onChange={(e) => { setDuracion(Number(e.target.value)); setSel(""); }}>
                {duraciones.map((d) => <option key={d} value={d}>{duracionTexto(d)}</option>)}
              </select>
            </Field>
            <Field label="Horario" hint={slotsQ.isLoading ? "Buscando horarios…" : `${libres.length} horarios libres`}>
              <select className={inputCls} value={elegido ? elegido.inicio : ""} onChange={(e) => setSel(e.target.value)} required>
                <option value="">Selecciona…</option>
                {libres.map((s) => (
                  <option key={s.inicio} value={s.inicio}>
                    {hora(s.inicio)} – {hora(s.fin)}{s.precio ? ` · ${bs(s.precio_final ?? s.precio)}` : ""}{s.descuento && Number(s.descuento) > 0 ? ` (promo)` : ""}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {elegido && (
            <div className="space-y-2 rounded-lg border border-slate-200 p-4">
              <div className="flex flex-wrap items-end gap-2">
                <div className="min-w-[180px] flex-1">
                  <Field label="Cupón (opcional)">
                    <input className={inputCls} value={cupon} onChange={(e) => setCupon(e.target.value.toUpperCase())} placeholder="CÓDIGO" maxLength={30} />
                  </Field>
                </div>
                <Button variant="secondary" onClick={() => setCuponAplicado(cupon.trim())}>Aplicar cupón</Button>
                {cuponAplicado && <Button variant="ghost" onClick={() => { setCupon(""); setCuponAplicado(""); }}>Quitar</Button>}
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={automaticas} onChange={(e) => setAutomaticas(e.target.checked)} />
                Aplicar promociones automáticas
              </label>
              {cot?.cupon && (
                <p role="status" className={`text-sm ${cot.cupon.aplicado ? "text-emerald-800" : "text-red-700"}`}>
                  Cupón {cot.cupon.codigo}: {cot.cupon.mensaje}
                </p>
              )}
              {cot ? (
                <dl className="space-y-1 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-950">
                  {Number(cot.descuento) > 0 && <div className="flex justify-between"><dt>Precio</dt><dd>{bs(cot.precio_original)}</dd></div>}
                  {cot.promociones.map((p) => <div key={p.nombre} className="flex justify-between"><dt>{p.nombre}{p.codigo ? ` (${p.codigo})` : ""}</dt><dd>− {bs(p.monto)}</dd></div>)}
                  <div className="flex justify-between font-semibold"><dt>Total</dt><dd>{bs(cot.precio_total)}</dd></div>
                </dl>
              ) : elegido.precio ? (
                <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Total: <strong>{bs(elegido.precio)}</strong></p>
              ) : null}
            </div>
          )}

          <fieldset className="space-y-3 rounded-lg border border-slate-200 p-4">
            <legend className="px-1 text-sm font-medium text-slate-700">Cliente</legend>
            <Field label="Celular">
              <input className={inputCls} value={telefono} onChange={(e) => setTelefono(e.target.value)}
                     inputMode="tel" placeholder="Ej: 71234567" required />
            </Field>
            {sugerencias.data && sugerencias.data.results.length > 0 && (
              <ul className="rounded-lg border border-slate-200 text-sm">
                {sugerencias.data.results.slice(0, 4).map((c) => (
                  <li key={c.id}>
                    <button type="button" className="flex w-full justify-between px-3 py-2 text-left hover:bg-slate-50"
                            onClick={() => { setTelefono(c.telefono); setNombre(c.nombre); setEmail(c.email); }}>
                      <span>{c.nombre}</span><span className="text-slate-500">{c.telefono}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Nombre"><input className={inputCls} value={nombre} onChange={(e) => setNombre(e.target.value)} required /></Field>
              <Field label="Correo (opcional)"><input type="email" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
            </div>
          </fieldset>

          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Origen">
              <select className={inputCls} value={origen} onChange={(e) => setOrigen(e.target.value)}>
                <option value="whatsapp">WhatsApp</option>
                <option value="presencial">Presencial</option>
              </select>
            </Field>
            <Field label="Notas (opcional)">
              <input className={inputCls} value={notas} onChange={(e) => setNotas(e.target.value)} />
            </Field>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button type="submit" disabled={crear.isPending}>{crear.isPending ? "Guardando…" : "Crear reserva"}</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

export const waLink = (tel: string, texto: string) => `https://wa.me/${tel}?text=${encodeURIComponent(texto)}`;

export const mensajeConfirmacion = (r: Reserva) =>
  `Hola ${r.cliente_nombre}, tu reserva ${r.codigo} en ${r.cancha_nombre} para el ${fechaHora(r.inicio)} ` +
  `hasta las ${hora(r.fin)} está confirmada. ¡Te esperamos!`;

const METODOS: [MetodoPagoTipo, string][] = [["qr", "QR"], ["transferencia", "Transferencia"], ["efectivo", "Efectivo"]];

function enviarConArchivo<T>(ruta: string, campos: Record<string, string | undefined>, archivo: File | null) {
  if (archivo) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(campos)) if (v !== undefined && v !== "") fd.append(k, v);
    fd.append("comprobante", archivo);
    return api<T>(ruta, { method: "POST", body: fd });
  }
  const body = Object.fromEntries(Object.entries(campos).filter(([, v]) => v !== undefined && v !== ""));
  return api<T>(ruta, { method: "POST", body });
}

/** Verifica el adelanto: registra el cobro y confirma la reserva. */
export function AprobarModal({ reserva, onClose }: { reserva: Reserva; onClose: () => void }) {
  const refrescar = useRefrescarReservas();
  const [monto, setMonto] = useState(reserva.adelanto_requerido);
  const [metodo, setMetodo] = useState<MetodoPagoTipo>((reserva.metodo_pago as MetodoPagoTipo) || "efectivo");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [notas, setNotas] = useState("");
  const [error, setError] = useState("");
  const [listo, setListo] = useState<Reserva | null>(null);

  const aprobar = useMutation({
    mutationFn: () =>
      enviarConArchivo<Reserva>(`/api/reservas/${reserva.id}/aprobar/`, { monto, metodo, notas }, archivo),
    onSuccess: (r) => {
      refrescar();
      setListo(r);
    },
    onError: (e) => setError(errorMessage(e)),
  });

  if (listo) {
    return (
      <Modal title="Reserva confirmada" onClose={onClose}>
        <div className="space-y-4">
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            La reserva <strong>{listo.codigo}</strong> quedó confirmada y el horario está asegurado.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <a href={waLink(listo.cliente_telefono, mensajeConfirmacion(listo))} target="_blank" rel="noreferrer"
               className="inline-flex items-center rounded-lg bg-emerald-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-800">
              Avisar al cliente por WhatsApp
            </a>
            <Button variant="secondary" onClick={onClose}>Cerrar</Button>
          </div>
        </div>
      </Modal>
    );
  }

  return (
    <Modal title="Aprobar y confirmar" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); setError(""); aprobar.mutate(); }} className="space-y-4">
        <p className="text-sm text-slate-600">
          {reserva.cliente_nombre} · {reserva.cancha_nombre} · {fechaHora(reserva.inicio)}. Total {bs(reserva.precio_total)}.
          Confirma que el adelanto llegó antes de aprobar.
        </p>
        <ErrorBox message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Adelanto recibido (Bs)" hint="Puedes cambiarlo si pagó otro monto.">
            <input type="number" min={0} step="0.01" className={inputCls} value={monto} onChange={(e) => setMonto(e.target.value)} required />
          </Field>
          <Field label="Método">
            <select className={inputCls} value={metodo} onChange={(e) => setMetodo(e.target.value as MetodoPagoTipo)}>
              {METODOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Captura del comprobante (opcional)">
          <input type="file" accept="image/*" className="text-sm" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} />
        </Field>
        <Field label="Nota (opcional)"><input className={inputCls} value={notas} onChange={(e) => setNotas(e.target.value)} maxLength={200} /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Volver</Button>
          <Button type="submit" disabled={aprobar.isPending}>{aprobar.isPending ? "Confirmando…" : "Confirmar reserva"}</Button>
        </div>
      </form>
    </Modal>
  );
}

function RegistrarPagoModal({ reserva, onClose }: { reserva: Reserva; onClose: () => void }) {
  const refrescar = useRefrescarReservas();
  const [monto, setMonto] = useState(reserva.saldo);
  const [metodo, setMetodo] = useState<MetodoPagoTipo>("efectivo");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [error, setError] = useState("");
  const registrar = useMutation({
    mutationFn: () => enviarConArchivo<Reserva>(`/api/reservas/${reserva.id}/pagos/`, { tipo: "saldo", monto, metodo }, archivo),
    onSuccess: () => { refrescar(); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Modal title="Registrar cobro" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); setError(""); registrar.mutate(); }} className="space-y-4">
        <p className="text-sm text-slate-600">Saldo pendiente: <strong>{bs(reserva.saldo)}</strong></p>
        <ErrorBox message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Monto (Bs)"><input type="number" min={0.01} step="0.01" className={inputCls} value={monto} onChange={(e) => setMonto(e.target.value)} required /></Field>
          <Field label="Método">
            <select className={inputCls} value={metodo} onChange={(e) => setMetodo(e.target.value as MetodoPagoTipo)}>
              {METODOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Comprobante (opcional)"><input type="file" accept="image/*" className="text-sm" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={registrar.isPending}>Registrar</Button>
        </div>
      </form>
    </Modal>
  );
}

export function useRechazar(reserva: Reserva, onOk: () => void, onError: (m: string) => void) {
  const refrescar = useRefrescarReservas();
  const m = useMutation({
    mutationFn: (motivo: string) => api(`/api/reservas/${reserva.id}/rechazar/`, { method: "POST", body: { motivo } }),
    onSuccess: () => { refrescar(); onOk(); },
    onError: (e) => onError(errorMessage(e)),
  });
  return (motivo: string) => m.mutate(motivo);
}

export function pedirRechazo(): string | null {
  return window.prompt("Motivo del rechazo (se guarda en las notas). El cliente podrá volver a intentar dentro del tiempo de retención.", "");
}

export function DetalleReservaModal({ reserva, onClose }: { reserva: Reserva; onClose: () => void }) {
  const refrescar = useRefrescarReservas();
  const [error, setError] = useState("");
  const [sub, setSub] = useState<"aprobar" | "pago" | "cancelar" | "devolver" | "reprogramar" | null>(null);
  const cambiar = useMutation({
    mutationFn: (estado: EstadoReserva) =>
      api<Reserva>(`/api/reservas/${reserva.id}/estado/`, { method: "POST", body: { estado } }),
    onSuccess: () => { refrescar(); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const rechazar = useRechazar(reserva, onClose, setError);

  const marcar = (estado: EstadoReserva) => { setError(""); cambiar.mutate(estado); };

  const filas: [string, string][] = [
    ["Cancha", reserva.cancha_nombre],
    ["Horario", `${fechaHora(reserva.inicio)} – ${hora(reserva.fin)}`],
    ["Cliente", `${reserva.cliente_nombre} · ${reserva.cliente_telefono}`],
    ...(Number(reserva.descuento) > 0 ? [["Precio original", bs(reserva.precio_original)] as [string, string]] : []),
    ...reserva.promociones.map((p) => [`Promoción: ${p.nombre}`, `− ${bs(p.monto)}`] as [string, string]),
    ["Total", bs(reserva.precio_total)],
    ["Adelanto requerido", Number(reserva.adelanto_requerido) > 0 ? bs(reserva.adelanto_requerido) : "—"],
    ["Pagado", bs(reserva.pagado)],
    Number(reserva.saldo) < 0 ? ["A favor del cliente", bs(-Number(reserva.saldo))] : ["Saldo", bs(reserva.saldo)],
    ["Método elegido", reserva.metodo_pago || "—"],
    ["Origen", reserva.origen_display],
  ];
  if (reserva.reprogramaciones > 0) filas.push(["Reprogramaciones", String(reserva.reprogramaciones)]);
  if (reserva.reembolso) filas.push(["Adelanto", reserva.reembolso_display]);
  if (reserva.expira_en) filas.push(["Vence", fechaHora(reserva.expira_en)]);
  if (reserva.notas) filas.push(["Notas", reserva.notas]);

  const e = reserva.estado;
  const porCobrar = Number(reserva.saldo) > 0 && ["confirmada", "completada", "no_asistio"].includes(e);
  const porDevolver = e === "cancelada" && reserva.reembolso === "pendiente";

  return (
    <>
      <Modal title={`Reserva ${reserva.codigo}`} onClose={onClose}>
        <div className="space-y-4">
          <EstadoBadge estado={e} texto={reserva.estado_display} />
          <dl className="divide-y divide-slate-100 text-sm">
            {filas.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 py-2">
                <dt className="text-slate-500">{k}</dt>
                <dd className="whitespace-pre-line text-right font-medium text-slate-900">{v}</dd>
              </div>
            ))}
          </dl>

          {reserva.pagos.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-semibold text-slate-700">Pagos registrados</h3>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
                {reserva.pagos.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                    <span>{p.tipo_display} · {p.metodo} · {fechaHora(p.fecha)}</span>
                    <span className="flex items-center gap-3">
                      {p.comprobante && <a href={p.comprobante} target="_blank" rel="noreferrer" className="text-emerald-700 underline">Comprobante</a>}
                      <strong>{p.tipo === "reembolso" ? "−" : ""}{bs(p.monto)}</strong>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <Historial eventos={reserva.eventos} />

          <ErrorBox message={error} />
          {e === "confirmada" && (
            <p className="rounded-xl bg-emerald-50 px-3.5 py-2.5 text-xs leading-relaxed text-emerald-900">
              Pasará sola a <strong>Completada</strong> cuando termine su horario ({hora(reserva.fin)}). Hasta entonces puedes
              editarla: marcar «No asistió», reprogramar o cancelar.
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {(e === "pendiente_pago" || e === "pago_reportado") && (
              <Button onClick={() => setSub("aprobar")}>{e === "pago_reportado" ? "Aprobar pago y confirmar" : "Recibí el adelanto"}</Button>
            )}
            {e === "pago_reportado" && (
              <Button variant="secondary" onClick={() => { const m = pedirRechazo(); if (m !== null) { setError(""); rechazar(m); } }}>Rechazar pago</Button>
            )}
            {e === "confirmada" && <Button onClick={() => marcar("completada")} disabled={cambiar.isPending}>Marcar completada</Button>}
            {e === "confirmada" && <Button variant="secondary" onClick={() => marcar("no_asistio")} disabled={cambiar.isPending}>No asistió</Button>}
            {e === "completada" && <Button variant="secondary" onClick={() => marcar("no_asistio")} disabled={cambiar.isPending}>Corregir: no asistió</Button>}
            {e === "no_asistio" && <Button variant="secondary" onClick={() => marcar("completada")} disabled={cambiar.isPending}>Corregir: sí asistió</Button>}
            {porCobrar && <Button variant="secondary" onClick={() => setSub("pago")}>Registrar cobro</Button>}
            {e === "confirmada" && <Button variant="secondary" onClick={() => setSub("reprogramar")}>Reprogramar</Button>}
            {porDevolver && <Button onClick={() => setSub("devolver")}>Registrar devolución</Button>}
            {["pendiente_pago", "pago_reportado", "confirmada"].includes(e) && (
              <Button variant="danger" onClick={() => setSub("cancelar")} disabled={cambiar.isPending}>Cancelar reserva</Button>
            )}
            <a href={waLink(reserva.cliente_telefono, e === "confirmada" ? mensajeConfirmacion(reserva) : `Hola ${reserva.cliente_nombre}, te escribimos del Complejo Deportivo JyA por tu reserva ${reserva.codigo}.`)}
               target="_blank" rel="noreferrer"
               className="inline-flex items-center rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              WhatsApp al cliente
            </a>
          </div>
        </div>
      </Modal>
      {sub === "aprobar" && <AprobarModal reserva={reserva} onClose={() => { setSub(null); onClose(); }} />}
      {sub === "pago" && <RegistrarPagoModal reserva={reserva} onClose={() => { setSub(null); onClose(); }} />}
      {sub === "cancelar" && <CancelarModal reserva={reserva} onClose={() => { setSub(null); onClose(); }} />}
      {sub === "devolver" && <DevolverModal reserva={reserva} onClose={() => { setSub(null); onClose(); }} />}
      {sub === "reprogramar" && <ReprogramarModal reserva={reserva} onClose={() => { setSub(null); onClose(); }} />}
    </>
  );
}


/* ───────────── Cancelar, devolver y reprogramar ───────────── */
type Devolucion = "ahora" | "pendiente" | "retener";

export function CancelarModal({ reserva, onClose }: { reserva: Reserva; onClose: () => void }) {
  const refrescar = useRefrescarReservas();
  const pagado = Number(reserva.pagado);
  const [devolucion, setDevolucion] = useState<Devolucion>("pendiente");
  const [metodo, setMetodo] = useState<MetodoPagoTipo>((reserva.pagos[0]?.metodo as MetodoPagoTipo) ?? "efectivo");
  const [monto, setMonto] = useState(reserva.pagado);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  const cancelar = useMutation({
    mutationFn: () =>
      api<Reserva>(`/api/reservas/${reserva.id}/cancelar/`, {
        method: "POST",
        body: { devolucion, metodo, motivo, ...(devolucion === "ahora" ? { monto } : {}) },
      }),
    onSuccess: () => { refrescar(); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });

  const opciones: [Devolucion, string, string][] = [
    ["pendiente", "Devolver después", "Queda en «Por verificar → Devoluciones pendientes»."],
    ["ahora", "Devolver ahora", "Registro la devolución en este momento."],
    ["retener", "Retener el adelanto", "El cliente pierde el adelanto (por ejemplo, si no avisó)."],
  ];

  return (
    <Modal title={`Cancelar reserva ${reserva.codigo}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); setError(""); cancelar.mutate(); }} className="space-y-4">
        <p className="text-sm text-slate-600">
          {reserva.cliente_nombre} · {reserva.cancha_nombre} · {fechaHora(reserva.inicio)}. El horario quedará libre.
        </p>
        <ErrorBox message={error} />
        {pagado > 0 ? (
          <fieldset className="space-y-2 rounded-lg border border-slate-200 p-4">
            <legend className="px-1 text-sm font-medium text-slate-700">El cliente pagó {bs(pagado)}. ¿Qué hacemos?</legend>
            {opciones.map(([v, t, d]) => (
              <label key={v} className="flex cursor-pointer items-start gap-3 rounded-lg p-2 hover:bg-slate-50">
                <input type="radio" name="devolucion" className="mt-1 accent-emerald-700" checked={devolucion === v} onChange={() => setDevolucion(v)} />
                <span><span className="block text-sm font-medium">{t}</span><span className="block text-xs text-slate-500">{d}</span></span>
              </label>
            ))}
            {devolucion === "ahora" && (
              <div className="grid gap-3 pt-2 sm:grid-cols-2">
                <Field label="Monto a devolver (Bs)"><input type="number" min={0.01} max={pagado} step="0.01" className={inputCls} value={monto} onChange={(e) => setMonto(e.target.value)} required /></Field>
                <Field label="Devuelto por">
                  <select className={inputCls} value={metodo} onChange={(e) => setMetodo(e.target.value as MetodoPagoTipo)}>
                    {METODOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </Field>
              </div>
            )}
          </fieldset>
        ) : (
          <p className="rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-600">Esta reserva no tiene pagos registrados, no hay nada que devolver.</p>
        )}
        <Field label="Motivo (opcional)"><input className={inputCls} value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Volver</Button>
          <Button type="submit" variant="danger" disabled={cancelar.isPending}>{cancelar.isPending ? "Cancelando…" : "Cancelar reserva"}</Button>
        </div>
      </form>
    </Modal>
  );
}

export function DevolverModal({ reserva, onClose }: { reserva: Reserva; onClose: () => void }) {
  const refrescar = useRefrescarReservas();
  const [monto, setMonto] = useState(reserva.pagado);
  const [metodo, setMetodo] = useState<MetodoPagoTipo>((reserva.pagos[0]?.metodo as MetodoPagoTipo) ?? "efectivo");
  const [archivo, setArchivo] = useState<File | null>(null);
  const [error, setError] = useState("");
  const devolver = useMutation({
    mutationFn: () => enviarConArchivo<Reserva>(`/api/reservas/${reserva.id}/devolver/`, { monto, metodo }, archivo),
    onSuccess: () => { refrescar(); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Modal title="Registrar devolución" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); setError(""); devolver.mutate(); }} className="space-y-4">
        <p className="text-sm text-slate-600">
          {reserva.cliente_nombre} · {reserva.codigo}. Falta devolver <strong>{bs(reserva.pagado)}</strong>.
        </p>
        <ErrorBox message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Monto devuelto (Bs)" hint="Puede ser parcial."><input type="number" min={0.01} max={Number(reserva.pagado)} step="0.01" className={inputCls} value={monto} onChange={(e) => setMonto(e.target.value)} required /></Field>
          <Field label="Devuelto por">
            <select className={inputCls} value={metodo} onChange={(e) => setMetodo(e.target.value as MetodoPagoTipo)}>
              {METODOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </Field>
        </div>
        <Field label="Comprobante de la devolución (opcional)"><input type="file" accept="image/*" className="text-sm" onChange={(e) => setArchivo(e.target.files?.[0] ?? null)} /></Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={devolver.isPending}>Registrar devolución</Button>
        </div>
      </form>
    </Modal>
  );
}

export function ReprogramarModal({ reserva, onClose }: { reserva: Reserva; onClose: () => void }) {
  const refrescar = useRefrescarReservas();
  const [fecha, setFecha] = useState(hoy() > reserva.inicio.slice(0, 10) ? hoy() : reserva.inicio.slice(0, 10));
  const [sel, setSel] = useState("");
  const [error, setError] = useState("");
  const slots = useQuery({
    queryKey: ["horarios-reprog", reserva.id, fecha],
    queryFn: () => api<{ horarios: Slot[] }>(`/api/reservas/${reserva.id}/horarios/`, { query: { fecha } }),
  });
  const libres = (slots.data?.horarios ?? []).filter((s) => s.disponible && new Date(s.inicio).getTime() !== new Date(reserva.inicio).getTime());
  const elegido = libres.find((s) => s.inicio === sel);
  const mover = useMutation({
    mutationFn: () => api<Reserva>(`/api/reservas/${reserva.id}/reprogramar/`, { method: "POST", body: { inicio: elegido!.inicio } }),
    onSuccess: () => { refrescar(); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const diferencia = elegido?.precio ? Number(elegido.precio) - Number(reserva.precio_total) : 0;

  return (
    <Modal title="Reprogramar reserva" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); setError(""); if (elegido) mover.mutate(); else setError("Elige un horario."); }} className="space-y-4">
        <p className="text-sm text-slate-600">
          {reserva.cliente_nombre} · {reserva.cancha_nombre}. Ahora: <strong>{fechaHora(reserva.inicio)} – {hora(reserva.fin)}</strong>.
          Lo ya pagado ({bs(reserva.pagado)}) se conserva.
        </p>
        <p className="text-xs text-slate-500">Como administrador no aplican el plazo ni el límite de reprogramaciones del cliente.</p>
        <ErrorBox message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nueva fecha"><input type="date" className={inputCls} value={fecha} min={hoy()} onChange={(e) => { setFecha(e.target.value); setSel(""); }} required /></Field>
          <Field label="Nuevo horario" hint={slots.isLoading ? "Buscando…" : `${libres.length} horarios libres`}>
            <select className={inputCls} value={elegido?.inicio ?? ""} onChange={(e) => setSel(e.target.value)} required>
              <option value="">Selecciona…</option>
              {libres.map((s) => <option key={s.inicio} value={s.inicio}>{hora(s.inicio)} – {hora(s.fin)}{s.precio ? ` · ${bs(s.precio)}` : ""}</option>)}
            </select>
          </Field>
        </div>
        {elegido && diferencia !== 0 && (
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            El nuevo horario cuesta {bs(elegido.precio)} (antes {bs(reserva.precio_total)}): {diferencia > 0 ? `el cliente deberá ${bs(diferencia)} más.` : `quedan ${bs(-diferencia)} a su favor.`}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Volver</Button>
          <Button type="submit" disabled={mover.isPending}>{mover.isPending ? "Moviendo…" : "Reprogramar"}</Button>
        </div>
      </form>
    </Modal>
  );
}

const ETIQUETA_EVENTO: Record<string, string> = {
  creada: "Creada", pago_reportado: "Pago reportado", confirmada: "Confirmada", pago_rechazado: "Pago rechazado",
  cobro: "Cobro", cancelada: "Cancelada", cancelada_por_cliente: "Cancelada por el cliente", devolucion: "Devolución",
  reprogramada: "Reprogramada por el cliente", reprogramada_admin: "Reprogramada", completada: "Completada", no_asistio: "No asistió",
};

export function Historial({ eventos }: { eventos: Reserva["eventos"] }) {
  if (eventos.length === 0) return null;
  return (
    <details className="rounded-lg border border-slate-200 text-sm">
      <summary className="cursor-pointer px-3 py-2 font-medium text-slate-700">Historial ({eventos.length})</summary>
      <ol className="space-y-2 border-t border-slate-100 px-3 py-2">
        {eventos.map((e) => (
          <li key={e.id}>
            <p><strong>{ETIQUETA_EVENTO[e.accion] ?? e.accion}</strong> <span className="text-slate-500">· {fechaHora(e.fecha)}{e.usuario ? ` · ${e.usuario}` : ""}</span></p>
            {e.detalle && <p className="text-slate-600">{e.detalle}</p>}
          </li>
        ))}
      </ol>
    </details>
  );
}
