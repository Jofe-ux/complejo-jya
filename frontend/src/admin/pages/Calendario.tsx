import { MouseEvent, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { fechaLarga, hoy, hora, sumarDias } from "../../lib/fecha";
import { Icon } from "../../lib/iconos";
import { toast } from "../../lib/toast";
import type { CalendarioCancha, EstadoReserva, Reserva, SesionRecurrente } from "../../lib/types";
import { useCanchas } from "../hooks";
import { RecurrentesModal, SesionRecurrenteModal } from "../recurrentes-ui";
import { DetalleReservaModal, NuevaReservaModal } from "../reservas-ui";
import { Button, Card, Loading, PageHeader } from "../ui";

const PASO_MS = 30 * 60 * 1000;
const ALTO = 32; // px por cada 30 min

const color: Record<EstadoReserva, string> = {
  pendiente_pago: "border-amber-400 bg-amber-100 text-amber-950",
  pago_reportado: "border-sky-500 bg-sky-100 text-sky-950",
  confirmada: "border-emerald-600 bg-emerald-100 text-emerald-950",
  completada: "border-teal-600 bg-teal-100 text-teal-950",
  no_asistio: "border-red-500 bg-red-100 text-red-950",
  cancelada: "border-slate-400 bg-slate-100 text-slate-700",
  expirada: "border-slate-400 bg-slate-100 text-slate-700",
};

const ms = (iso: string) => new Date(iso).getTime();

export default function Calendario() {
  const [fecha, setFecha] = useState(hoy());
  const [ver, setVer] = useState<Reserva | null>(null);
  const [gestionar, setGestionar] = useState(false);
  const [sesion, setSesion] = useState<{ s: SesionRecurrente; cancha: string } | null>(null);
  const [nueva, setNueva] = useState<{ cancha: number; inicio?: string } | null>(null);
  const canchas = useCanchas();
  // «Ahora» se refresca cada 30 s para que la zona pasada y la línea roja avancen solas.
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);
  const esPasado = fecha < hoy();
  const { data, isLoading } = useQuery({
    queryKey: ["calendario", fecha],
    queryFn: () => api<{ fecha: string; canchas: CalendarioCancha[] }>("/api/calendario/", { query: { fecha } }),
    refetchInterval: 30_000,
  });

  const abiertas = (data?.canchas ?? []).filter((c) => c.ventana);
  const inicioGrid = abiertas.length ? Math.min(...abiertas.map((c) => ms(c.ventana!.inicio))) : 0;
  const finGrid = abiertas.length ? Math.max(...abiertas.map((c) => ms(c.ventana!.fin))) : 0;
  const filas = Math.round((finGrid - inicioGrid) / PASO_MS);
  const pos = (t: number) => ((t - inicioGrid) / PASO_MS) * ALTO;

  const clicEnColumna = (e: MouseEvent<HTMLDivElement>, c: CalendarioCancha) => {
    const y = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const t = inicioGrid + Math.floor(y / ALTO) * PASO_MS;
    if (c.ventana && t >= ms(c.ventana.inicio) && t < ms(c.ventana.fin)) {
      if (t < Date.now()) {
        toast.alerta("Esa hora ya pasó: no se puede crear una reserva en el pasado.");
        return;
      }
      setNueva({ cancha: c.cancha.id, inicio: new Date(t).toISOString() });
    }
  };

  return (
    <>
      <PageHeader
        title="Calendario"
        subtitle={fechaLarga(fecha)}
        actions={
          <>
            {/* Navegación de días: una sola pieza compacta, todo a la misma altura */}
            <div className="inline-flex h-10 items-center overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm shadow-slate-900/[0.03]">
              <button type="button" onClick={() => setFecha(sumarDias(fecha, -1))} aria-label="Día anterior" title="Día anterior"
                      className="grid h-full w-10 place-items-center text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 active:scale-90">
                <Icon name="izquierda" className="h-4 w-4" />
              </button>
              <input type="date" aria-label="Fecha" value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)}
                     className="flex h-full w-[8.75rem] items-center justify-center border-x border-slate-200 bg-transparent !py-0 px-2 text-center text-sm font-medium !leading-10 text-slate-800 focus:bg-emerald-50 focus:outline-none" />
              <button type="button" onClick={() => setFecha(sumarDias(fecha, 1))} aria-label="Día siguiente" title="Día siguiente"
                      className="grid h-full w-10 place-items-center text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 active:scale-90">
                <Icon name="derecha" className="h-4 w-4" />
              </button>
              <button type="button" onClick={() => setFecha(hoy())} disabled={fecha === hoy()}
                      className="h-full border-l border-slate-200 px-3.5 text-sm font-semibold text-emerald-700 transition hover:bg-emerald-50 disabled:cursor-default disabled:text-slate-400 disabled:hover:bg-transparent">
                Hoy
              </button>
            </div>
            <Button variant="secondary" className="!h-10" onClick={() => setGestionar(true)} title="Horarios fijos semanales: escuela, grupos…">
              <Icon name="repetir" className="h-4 w-4" /> Recurrentes
            </Button>
            <Button className="!h-10" onClick={() => setNueva({ cancha: data?.canchas[0]?.cancha.id ?? 0 })}>+ Nueva reserva</Button>
          </>
        }
      />
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        {esPasado && <span className="rounded-full bg-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700">Día pasado · solo consulta</span>}
        <div className="ml-auto hidden flex-wrap gap-3 text-xs text-slate-600 md:flex">
          {([["confirmada", "Confirmada"], ["pago_reportado", "Por verificar"], ["pendiente_pago", "Esperando pago"], ["completada", "Completada"]] as const).map(([k, l]) => (
            <span key={k} className="flex items-center gap-1.5"><i className={`inline-block h-3 w-3 rounded border ${color[k]}`} />{l}</span>
          ))}
          <span className="flex items-center gap-1.5"><i className="inline-block h-3 w-3 rounded border border-violet-600 bg-violet-100" />Recurrente</span>
        </div>
      </div>

      {isLoading ? <Loading /> : abiertas.length === 0 ? (
        <Card className="p-10 text-center text-sm text-slate-500">Ninguna cancha abre este día.</Card>
      ) : (
        <Card className="overflow-x-auto">
          <div className="flex min-w-[560px]">
            <div className="w-14 shrink-0 border-r border-slate-200 bg-slate-50">
              <div className="h-10 border-b border-slate-200" />
              <div className="relative" style={{ height: filas * ALTO }}>
                {Array.from({ length: filas }, (_, i) => i).filter((i) => i % 2 === 0).map((i) => (
                  <span key={i} className="absolute right-2 -translate-y-1/2 text-xs text-slate-500" style={{ top: i * ALTO }}>
                    {i === 0 ? "" : hora(new Date(inicioGrid + i * PASO_MS).toISOString())}
                  </span>
                ))}
                <span className="absolute right-2 top-0 text-xs text-slate-500">{hora(new Date(inicioGrid).toISOString())}</span>
              </div>
            </div>

            {abiertas.map((c) => (
              <div key={c.cancha.id} className="min-w-[200px] flex-1 border-r border-slate-200 last:border-r-0">
                <div className="flex h-10 items-center justify-center border-b border-slate-200 bg-slate-50 px-2 text-sm font-semibold">
                  {c.cancha.nombre}
                </div>
                <div
                  className="relative cursor-pointer"
                  style={{
                    height: filas * ALTO,
                    backgroundImage: "repeating-linear-gradient(to bottom, transparent 0, transparent " + (ALTO * 2 - 1) + "px, #e2e8f0 " + (ALTO * 2 - 1) + "px, #e2e8f0 " + ALTO * 2 + "px)",
                  }}
                  onClick={(e) => clicEnColumna(e, c)}
                >
                  {/* horas que ya pasaron: no se puede reservar ahí */}
                  {ahora > inicioGrid && (
                    <div className="pointer-events-none absolute inset-x-0 top-0 bg-[repeating-linear-gradient(135deg,rgba(148,163,184,0.18),rgba(148,163,184,0.18)_6px,rgba(148,163,184,0.08)_6px,rgba(148,163,184,0.08)_12px)]"
                         style={{ height: pos(Math.min(ahora, finGrid)) }} />
                  )}
                  {ahora > inicioGrid && ahora < finGrid && (
                    <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: pos(ahora) }} aria-label="Hora actual">
                      <span className="-ml-1 h-2 w-2 rounded-full bg-red-500" />
                      <span className="h-px flex-1 bg-red-500" />
                    </div>
                  )}
                  {/* fuera de horario de esta cancha */}
                  {ms(c.ventana!.inicio) > inicioGrid && (
                    <div className="absolute inset-x-0 top-0 bg-slate-200/70" style={{ height: pos(ms(c.ventana!.inicio)) }} />
                  )}
                  {ms(c.ventana!.fin) < finGrid && (
                    <div className="absolute inset-x-0 bottom-0 bg-slate-200/70" style={{ height: pos(finGrid) - pos(ms(c.ventana!.fin)) }} />
                  )}
                  {c.bloqueos.map((b) => (
                    <div key={`b${b.id}`} title={b.motivo}
                         className="absolute inset-x-1 overflow-hidden rounded-md border border-slate-400 bg-[repeating-linear-gradient(45deg,#cbd5e1,#cbd5e1_6px,#e2e8f0_6px,#e2e8f0_12px)] px-2 py-1 text-xs text-slate-700"
                         style={{ top: pos(Math.max(ms(b.inicio), inicioGrid)), height: pos(Math.min(ms(b.fin), finGrid)) - pos(Math.max(ms(b.inicio), inicioGrid)) }}
                         onClick={(e) => e.stopPropagation()}>
                      Bloqueado{b.motivo ? `: ${b.motivo}` : ""}
                    </div>
                  ))}
                  {(c.recurrentes ?? []).map((s) => (
                    <button
                      key={`rec${s.regla}-${s.fecha}`}
                      onClick={(e) => { e.stopPropagation(); setSesion({ s, cancha: c.cancha.nombre }); }}
                      title="Reserva recurrente"
                      className="absolute inset-x-1 overflow-hidden rounded-md border-l-4 border-violet-600 bg-violet-100 px-2 py-1 text-left text-xs text-violet-950 shadow-sm transition-shadow hover:shadow-md"
                      style={{ top: pos(Math.max(ms(s.inicio), inicioGrid)) + 1, height: pos(Math.min(ms(s.fin), finGrid)) - pos(Math.max(ms(s.inicio), inicioGrid)) - 2 }}
                    >
                      <span className="flex items-center gap-1 truncate font-semibold"><Icon name="repetir" className="h-3 w-3 shrink-0" />{s.nombre}</span>
                      <span className="block truncate">{hora(s.inicio)} – {hora(s.fin)}{s.monto !== null ? ` · Bs ${Number(s.monto)}` : ""}</span>
                    </button>
                  ))}
                  {c.reservas.map((r) => (
                    <button
                      key={r.id}
                      onClick={(e) => { e.stopPropagation(); setVer(r); }}
                      className={`absolute inset-x-1 overflow-hidden rounded-md border-l-4 px-2 py-1 text-left text-xs shadow-sm transition-shadow hover:shadow-md ${color[r.estado]}`}
                      style={{ top: pos(ms(r.inicio)) + 1, height: pos(ms(r.fin)) - pos(ms(r.inicio)) - 2 }}
                    >
                      <span className="block truncate font-semibold">{r.cliente_nombre}</span>
                      <span className="block truncate">{hora(r.inicio)} – {hora(r.fin)} · {r.estado_display}</span>
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
      <p className="mt-2 text-xs text-slate-500">Toca un espacio libre para crear una reserva, o una reserva para ver sus opciones. Las horas que ya pasaron aparecen rayadas y no se pueden reservar.</p>

      {ver && <DetalleReservaModal reserva={ver} onClose={() => setVer(null)} />}
      {gestionar && canchas.data && <RecurrentesModal canchas={canchas.data} onClose={() => setGestionar(false)} />}
      {sesion && canchas.data && (
        <SesionRecurrenteModal sesion={sesion.s} canchaNombre={sesion.cancha} canchas={canchas.data} onClose={() => setSesion(null)} />
      )}
      {nueva && canchas.data && (
        <NuevaReservaModal canchas={canchas.data} inicial={{ ...nueva, fecha }} onClose={() => setNueva(null)} />
      )}
    </>
  );
}
