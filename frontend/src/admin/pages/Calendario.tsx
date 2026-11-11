import { MouseEvent, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { fechaLarga, hoy, hora, sumarDias } from "../../lib/fecha";
import type { CalendarioCancha, EstadoReserva, Reserva } from "../../lib/types";
import { useCanchas } from "../hooks";
import { DetalleReservaModal, NuevaReservaModal } from "../reservas-ui";
import { Button, Card, Loading, PageHeader, inputCls } from "../ui";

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
  const [nueva, setNueva] = useState<{ cancha: number; inicio?: string } | null>(null);
  const canchas = useCanchas();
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
      setNueva({ cancha: c.cancha.id, inicio: new Date(t).toISOString() });
    }
  };

  return (
    <>
      <PageHeader
        title="Calendario"
        subtitle={fechaLarga(fecha)}
        actions={<Button onClick={() => setNueva({ cancha: data?.canchas[0]?.cancha.id ?? 0 })}>+ Nueva reserva</Button>}
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="secondary" onClick={() => setFecha(sumarDias(fecha, -1))} aria-label="Día anterior">←</Button>
        <input type="date" className={`${inputCls} w-auto`} value={fecha} onChange={(e) => e.target.value && setFecha(e.target.value)} />
        <Button variant="secondary" onClick={() => setFecha(sumarDias(fecha, 1))} aria-label="Día siguiente">→</Button>
        <Button variant="ghost" onClick={() => setFecha(hoy())}>Hoy</Button>
        <div className="ml-auto hidden flex-wrap gap-3 text-xs text-slate-600 md:flex">
          {([["confirmada", "Confirmada"], ["pago_reportado", "Por verificar"], ["pendiente_pago", "Esperando pago"], ["completada", "Completada"]] as const).map(([k, l]) => (
            <span key={k} className="flex items-center gap-1.5"><i className={`inline-block h-3 w-3 rounded border ${color[k]}`} />{l}</span>
          ))}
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
      <p className="mt-2 text-xs text-slate-500">Toca un espacio libre para crear una reserva, o una reserva para ver sus opciones.</p>

      {ver && <DetalleReservaModal reserva={ver} onClose={() => setVer(null)} />}
      {nueva && canchas.data && (
        <NuevaReservaModal canchas={canchas.data} inicial={{ ...nueva, fecha }} onClose={() => setNueva(null)} />
      )}
    </>
  );
}
