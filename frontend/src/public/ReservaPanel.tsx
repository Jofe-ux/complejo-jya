import { ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "../lib/toast";
import { confirmar } from "../lib/confirmar";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "../lib/api";
import { bs, capitalizar, fechaHora, fechaLarga, hoy, hora } from "../lib/fecha";
import { MetodoPub, pub, ReservaPub, Slot, useComplejo, useMetodosPub } from "./datos";
import { Aviso, Boton, BotonExterno, Campo, campo, Cargando, Sombra } from "./ui";

const ESTADO_TONO: Record<ReservaPub["estado"], string> = {
  pendiente_pago: "bg-amber-100 text-amber-900",
  pago_reportado: "bg-sky-100 text-sky-900",
  confirmada: "bg-emerald-100 text-emerald-900",
  completada: "bg-teal-100 text-teal-900",
  cancelada: "bg-slate-200 text-slate-700",
  expirada: "bg-slate-200 text-slate-700",
  no_asistio: "bg-red-100 text-red-900",
};

function useRestante(expira: string | null) {
  const [seg, setSeg] = useState<number | null>(null);
  useEffect(() => {
    if (!expira) return setSeg(null);
    const calc = () => Math.max(0, Math.round((new Date(expira).getTime() - Date.now()) / 1000));
    setSeg(calc());
    const id = setInterval(() => setSeg(calc()), 1000);
    return () => clearInterval(id);
  }, [expira]);
  return seg;
}

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

function Copiar({ texto, etiqueta }: { texto: string; etiqueta: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button type="button" aria-label={`Copiar ${etiqueta}`}
            onClick={async () => {
              try { await navigator.clipboard.writeText(texto); setOk(true); toast.ok(`${etiqueta} copiado`); setTimeout(() => setOk(false), 1800); } catch { /* sin permiso */ }
            }}
            className="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50">
      {ok ? "¡Copiado!" : "Copiar"}
    </button>
  );
}

function Fila({ k, children }: { k: string; children: ReactNode }) {
  return <div className="flex justify-between gap-4 py-2"><dt className="text-slate-500">{k}</dt><dd className="text-right font-medium text-slate-900">{children}</dd></div>;
}

function InstruccionesPago({ r, m }: { r: ReservaPub; m: MetodoPub | undefined }) {
  const { data: c } = useComplejo();
  if (!m) return null;
  return (
    <div className="space-y-4 rounded-2xl border-2 border-emerald-200 bg-emerald-50/60 p-5">
      <div>
        <p className="text-sm font-semibold text-emerald-900">{m.titulo}</p>
        <p className="mt-1 text-sm text-emerald-900/80">{m.instrucciones}</p>
      </div>
      <p className="text-center text-sm text-slate-600">Monto del adelanto<span className="block text-3xl font-extrabold text-slate-900">{bs(r.adelanto_requerido)}</span></p>
      {m.tipo === "qr" && (m.imagen_qr ? (
        <img src={m.imagen_qr} alt="Código QR para pagar el adelanto" className="mx-auto h-56 w-56 rounded-xl border border-slate-200 bg-white object-contain p-2" />
      ) : <Aviso tipo="alerta">Aún no hay un QR cargado. Escríbenos por WhatsApp y te lo enviamos.</Aviso>)}
      {m.tipo === "transferencia" && (
        <dl className="divide-y divide-emerald-100 rounded-xl bg-white px-4 text-sm">
          {m.banco && <Fila k="Banco">{m.banco}</Fila>}
          {m.titular && <Fila k="Titular">{m.titular}</Fila>}
          {m.numero_cuenta && <Fila k="N.º de cuenta"><span className="inline-flex items-center gap-2"><span className="font-mono">{m.numero_cuenta}</span><Copiar texto={m.numero_cuenta} etiqueta="número de cuenta" /></span></Fila>}
          {m.imagen_qr && <div className="py-3"><img src={m.imagen_qr} alt="Código QR de la cuenta" className="mx-auto h-44 w-44 object-contain" /></div>}
        </dl>
      )}
      {m.tipo === "efectivo" && c?.direccion && (
        <p className="rounded-xl bg-white px-4 py-3 text-sm text-slate-700"><span className="font-semibold">Paga en:</span> {c.direccion}</p>
      )}
    </div>
  );
}

function ModalPub({ titulo, onClose, children }: { titulo: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", f);
    return () => document.removeEventListener("keydown", f);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/60 backdrop-blur-sm sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-label={titulo} className="max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl sm:max-w-lg sm:rounded-3xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-xl font-bold">{titulo}</h2>
          <button onClick={onClose} aria-label="Cerrar" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100">✕</button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function Reprogramar({ r, telefono, onClose, onListo }: { r: ReservaPub; telefono: string; onClose: () => void; onListo: (n: ReservaPub) => void }) {
  const [fecha, setFecha] = useState(r.inicio.slice(0, 10) < hoy() ? hoy() : r.inicio.slice(0, 10));
  const [sel, setSel] = useState("");
  const [error, setError] = useState("");
  const slots = useQuery({
    queryKey: ["pub", "reprog", r.codigo, fecha],
    queryFn: () => pub<{ horarios: Slot[] }>("/api/public/reservas/horarios/", { method: "POST", body: { codigo: r.codigo, telefono, fecha } }),
    retry: false,
  });
  const libres = (slots.data?.horarios ?? []).filter((s) => s.disponible);
  const mover = useMutation({
    mutationFn: () => pub<ReservaPub>("/api/public/reservas/reprogramar/", { method: "POST", body: { codigo: r.codigo, telefono, inicio: sel } }),
    onSuccess: (n) => { toast.ok("Reserva reprogramada correctamente"); onListo(n); },
    onError: (e) => { setError(errorMessage(e)); toast.error(errorMessage(e)); },
  });
  return (
    <ModalPub titulo="Reprogramar mi reserva" onClose={onClose}>
      <p className="mb-4 text-sm text-slate-600">
        Ahora: <strong>{fechaHora(r.inicio)} – {hora(r.fin)}</strong>. Conservamos tu adelanto. Te quedan {r.reprogramaciones_restantes} {r.reprogramaciones_restantes === 1 ? "reprogramación" : "reprogramaciones"}.
      </p>
      {error && <div className="mb-3"><Aviso tipo="error">{error}</Aviso></div>}
      <Campo etiqueta="Nueva fecha"><input type="date" className={campo} value={fecha} min={hoy()} onChange={(e) => { setFecha(e.target.value); setSel(""); }} /></Campo>
      <p className="mb-2 mt-4 text-sm font-medium text-slate-700">Horarios disponibles</p>
      {slots.isLoading ? <Cargando texto="Buscando horarios…" /> : libres.length === 0 ? (
        <p className="text-sm text-slate-500">No hay horarios libres ese día.</p>
      ) : (
        <div className="grid grid-cols-3 gap-2">
          {libres.map((s) => (
            <button key={s.inicio} type="button" onClick={() => setSel(s.inicio)} aria-pressed={sel === s.inicio}
                    className={`rounded-xl border px-2 py-2 text-sm ${sel === s.inicio ? "border-emerald-700 bg-emerald-700 text-white" : "border-slate-300 hover:border-emerald-600"}`}>
              <span className="block font-semibold">{hora(s.inicio)}</span>
              <span className="block text-xs opacity-80">{bs(s.precio_final ?? s.precio)}</span>
            </button>
          ))}
        </div>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Boton estilo="borde" onClick={onClose}>Volver</Boton>
        <Boton disabled={!sel || mover.isPending} onClick={() => { setError(""); mover.mutate(); }}>{mover.isPending ? "Moviendo…" : "Confirmar cambio"}</Boton>
      </div>
    </ModalPub>
  );
}

export function ReservaPanel({ codigo, telefono, inicial, onOtra }: { codigo: string; telefono: string; inicial?: ReservaPub; onOtra?: () => void }) {
  const qc = useQueryClient();
  const key = ["pub", "reserva", codigo, telefono.replace(/\D/g, "")];
  const { data: r, isLoading, refetch, isFetching, error: errConsulta } = useQuery({
    queryKey: key,
    queryFn: () => pub<ReservaPub>("/api/public/reservas/consultar/", { method: "POST", body: { codigo, telefono } }),
    initialData: inicial, staleTime: 20_000, retry: false,
  });
  const metodos = useMetodosPub();
  const { data: c } = useComplejo();
  const restante = useRestante(r?.estado === "pendiente_pago" ? r.expira_en : null);
  const [error, setError] = useState("");
  const [reprog, setReprog] = useState(false);

  useEffect(() => { if (restante === 0) refetch(); }, [restante, refetch]);

  const actualizar = (n: ReservaPub) => { qc.setQueryData(key, n); setError(""); };
  const accion = (ruta: string) => pub<ReservaPub>(`/api/public/reservas/${ruta}/`, { method: "POST", body: { codigo, telefono } });
  const yaPague = useMutation({ mutationFn: () => accion("reportar-pago"), onSuccess: (n) => { toast.ok("¡Gracias! Avisamos al complejo de tu pago"); actualizar(n); }, onError: (e) => { setError(errorMessage(e)); toast.error(errorMessage(e)); } });
  const cancelar = useMutation({ mutationFn: () => accion("cancelar"), onSuccess: (n) => { toast.ok("Reserva cancelada"); actualizar(n); }, onError: (e) => { setError(errorMessage(e)); toast.error(errorMessage(e)); } });

  if (isLoading) return <Cargando />;
  if (!r) return <Aviso tipo="error">{errConsulta ? "No encontramos una reserva con ese código y celular. Revisa los datos." : "No se pudo cargar la reserva."}</Aviso>;

  const metodo = metodos.data?.metodos.find((m) => m.tipo === r.metodo_pago);
  const pasada = new Date(r.fin).getTime() < Date.now();
  const limite = fechaHora(r.limite_cancelacion);
  const pedirCancelar = () => {
    const pagado = Number(r.adelanto_requerido) > 0 && r.estado === "confirmada";
    confirmar(`¿Cancelar tu reserva ${r.codigo}?`, { mensaje: pagado ? "Te devolveremos tu adelanto." : undefined, confirmar: "Sí, cancelar" }).then((ok) => { if (ok) { setError(""); cancelar.mutate(); } });
  };

  return (
    <Sombra className="overflow-hidden">
      <div className="space-y-5 p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs uppercase tracking-wide text-slate-500">Código de reserva</p>
            <p className="flex items-center gap-2 font-mono text-2xl font-extrabold tracking-wider text-slate-900">{r.codigo}<Copiar texto={r.codigo} etiqueta="código de reserva" /></p>
          </div>
          <span className={`rounded-full px-3 py-1 text-sm font-semibold ${ESTADO_TONO[r.estado]}`}>{r.estado_display}</span>
        </div>

        <dl className="divide-y divide-slate-100 text-sm">
          <Fila k="Cancha">{r.cancha}</Fila>
          <Fila k="Fecha">{capitalizar(fechaLarga(r.inicio.slice(0, 10)))}</Fila>
          <Fila k="Horario">{hora(r.inicio)} – {hora(r.fin)}</Fila>
          {Number(r.descuento) > 0 && <Fila k="Precio">{bs(r.precio_original)}</Fila>}
          {r.promociones.map((p) => <Fila key={p.nombre} k={`Promoción: ${p.nombre}`}><span className="text-emerald-700">− {bs(p.monto)}</span></Fila>)}
          <Fila k="Total">{bs(r.precio_total)}</Fila>
          {Number(r.adelanto_requerido) > 0 && <Fila k="Adelanto">{bs(r.adelanto_requerido)}</Fila>}
        </dl>

        {error && <Aviso tipo="error">{error}</Aviso>}

        {r.estado === "pendiente_pago" && (
          <>
            {restante !== null && (
              <Aviso tipo={restante < 120 ? "error" : "alerta"}>
                Tu horario está reservado por <strong className="font-mono text-base">{mmss(restante)}</strong>. Si no pagas a tiempo, se libera.
              </Aviso>
            )}
            <InstruccionesPago r={r} m={metodo} />
            {r.metodo_pago !== "efectivo" ? (
              <div className="space-y-3">
                <Boton className="w-full" disabled={yaPague.isPending} onClick={() => { setError(""); yaPague.mutate(); }}>
                  {yaPague.isPending ? "Enviando…" : "Ya pagué"}
                </Boton>
                <p className="text-center text-xs text-slate-500">Después de pagar, avísanos aquí y envía tu comprobante por WhatsApp.</p>
              </div>
            ) : (
              <Aviso tipo="info">Cuando pagues el adelanto en el local, confirmaremos tu reserva.</Aviso>
            )}
            {r.whatsapp_comprobante_url && r.metodo_pago !== "efectivo" && (
              <BotonExterno href={r.whatsapp_comprobante_url} className="w-full">Enviar comprobante por WhatsApp</BotonExterno>
            )}
          </>
        )}

        {r.estado === "pago_reportado" && (
          <>
            <Aviso tipo="ok"><strong>¡Recibimos tu aviso!</strong> Falta un paso: envíanos tu comprobante por WhatsApp para que verifiquemos el pago y confirmemos tu reserva.</Aviso>
            {r.whatsapp_comprobante_url ? (
              <BotonExterno href={r.whatsapp_comprobante_url} className="w-full">Enviar comprobante por WhatsApp</BotonExterno>
            ) : <Aviso tipo="alerta">Escríbenos por WhatsApp indicando tu código <strong>{r.codigo}</strong>.</Aviso>}
            <Boton estilo="borde" className="w-full" disabled={isFetching} onClick={() => refetch()}>{isFetching ? "Actualizando…" : "Actualizar estado"}</Boton>
          </>
        )}

        {r.estado === "confirmada" && !pasada && (
          <>
            <Aviso tipo="ok"><strong>¡Reserva confirmada!</strong> Te esperamos. Llega 10 minutos antes.</Aviso>
            <p className="text-sm text-slate-600">
              {r.puede_cancelar ? <>Puedes cancelar o reprogramar sin perder tu adelanto hasta el <strong>{limite}</strong>.</> : <>El plazo para cancelar o reprogramar por aquí terminó. Si necesitas ayuda, escríbenos por WhatsApp.</>}
            </p>
            <div className="flex flex-wrap gap-3">
              {r.puede_reprogramar && <Boton estilo="borde" onClick={() => setReprog(true)}>Reprogramar</Boton>}
              {r.puede_cancelar && <Boton estilo="peligro" disabled={cancelar.isPending} onClick={pedirCancelar}>{cancelar.isPending ? "Cancelando…" : "Cancelar reserva"}</Boton>}
            </div>
          </>
        )}

        {(r.estado === "completada" || (r.estado === "confirmada" && pasada)) && (
          <Aviso tipo="ok">¡Gracias por jugar con nosotros! <Link className="font-semibold underline" to={`/resenas?codigo=${r.codigo}`}>Cuéntanos cómo te fue</Link>.</Aviso>
        )}

        {r.estado === "cancelada" && (
          <Aviso tipo="info">
            Esta reserva fue cancelada.{" "}
            {r.reembolso === "pendiente" && "Te devolveremos tu adelanto; nos pondremos en contacto contigo."}
            {r.reembolso === "completado" && "Tu adelanto ya fue devuelto."}
            {r.reembolso === "retenido" && "El adelanto no es reembolsable según las condiciones del complejo."}
          </Aviso>
        )}
        {r.estado === "expirada" && <Aviso tipo="alerta">Se agotó el tiempo para pagar y el horario se liberó. Puedes volver a reservar.</Aviso>}
        {r.estado === "no_asistio" && <Aviso tipo="info">Esta reserva figura como «no asistió».</Aviso>}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          {c?.whatsapp ? <BotonExterno href={`https://wa.me/${c.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(`Hola, consulto por mi reserva ${r.codigo}.`)}`} estilo="borde" className="!px-4 !py-2 !text-sm">¿Dudas? Escríbenos</BotonExterno> : <span />}
          {onOtra && <button type="button" onClick={onOtra} className="text-sm font-medium text-emerald-800 underline-offset-2 hover:underline">{["expirada", "cancelada"].includes(r.estado) ? "Hacer una nueva reserva" : "Hacer otra reserva"}</button>}
        </div>
      </div>
      {reprog && <Reprogramar r={r} telefono={telefono} onClose={() => setReprog(false)} onListo={(n) => { actualizar(n); setReprog(false); }} />}
    </Sombra>
  );
}
