import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, Page } from "../../lib/api";
import { bs, fechaHora, hora } from "../../lib/fecha";
import type { Reserva } from "../../lib/types";
import { AprobarModal, DetalleReservaModal, DevolverModal, pedirRechazo, useRechazar, waLink } from "../reservas-ui";
import { Button, Card, Empty, ErrorBox, Loading, PageHeader } from "../ui";

const METODO: Record<string, string> = { qr: "QR", transferencia: "Transferencia", efectivo: "Efectivo" };

function useAhora(cadaMs = 15_000) {
  const [ahora, setAhora] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAhora(Date.now()), cadaMs);
    return () => clearInterval(id);
  }, [cadaMs]);
  return ahora;
}

function Tarjeta({ r, esperando, ahora, onAprobar, onVer }: {
  r: Reserva; esperando: boolean; ahora: number; onAprobar: () => void; onVer: () => void;
}) {
  const [error, setError] = useState("");
  const rechazar = useRechazar(r, () => undefined, setError);
  const restante = r.expira_en ? Math.max(0, Math.round((new Date(r.expira_en).getTime() - ahora) / 60000)) : null;

  return (
    <Card className={`p-4 ${esperando ? "" : "border-sky-300 ring-1 ring-sky-200"}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <button onClick={onVer} className="text-left">
          <p className="font-semibold text-slate-900">{r.cliente_nombre}</p>
          <p className="text-sm text-slate-500">{r.cliente_telefono} · {r.codigo}</p>
          <p className="mt-1 text-sm">{r.cancha_nombre} · {fechaHora(r.inicio)} – {hora(r.fin)}</p>
        </button>
        <div className="text-right">
          <p className="text-xs uppercase tracking-wide text-slate-500">Adelanto a verificar</p>
          <p className="text-xl font-semibold">{bs(r.adelanto_requerido)}</p>
          <p className="text-sm text-slate-500">{METODO[r.metodo_pago] ?? r.metodo_pago} · total {bs(r.precio_total)}</p>
        </div>
      </div>
      {esperando && restante !== null && (
        <p className={`mt-2 text-sm ${restante <= 5 ? "font-medium text-red-700" : "text-amber-800"}`}>
          {restante > 0 ? `Se libera en ${restante} min si no paga` : "Venciendo…"}
        </p>
      )}
      <ErrorBox message={error} />
      <div className="mt-3 flex flex-wrap gap-2">
        <Button onClick={onAprobar}>{esperando ? "Recibí el adelanto" : "Aprobar pago"}</Button>
        {!esperando && (
          <Button variant="secondary" onClick={() => { const m = pedirRechazo(); if (m !== null) { setError(""); rechazar(m); } }}>
            Rechazar
          </Button>
        )}
        <a href={waLink(r.cliente_telefono, `Hola ${r.cliente_nombre}, te escribimos del Complejo Deportivo JyA por tu reserva ${r.codigo}.`)}
           target="_blank" rel="noreferrer"
           className="inline-flex items-center rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
          Escribir al cliente
        </a>
      </div>
    </Card>
  );
}

export default function Verificar() {
  const ahora = useAhora();
  const [aprobar, setAprobar] = useState<Reserva | null>(null);
  const [ver, setVer] = useState<Reserva | null>(null);
  const [devolver, setDevolver] = useState<Reserva | null>(null);
  const q = (estado: string, extra: Record<string, string> = {}) => ({
    queryKey: ["reservas", "bandeja", estado, extra],
    queryFn: () => api<Page<Reserva>>("/api/reservas/", { query: { estado, orden: "asc", ...extra } }),
    refetchInterval: 15_000,
  });
  const porVerificar = useQuery(q("pago_reportado"));
  const esperando = useQuery(q("pendiente_pago"));
  const devoluciones = useQuery(q("cancelada", { reembolso: "pendiente" }));

  if (porVerificar.isLoading || esperando.isLoading || devoluciones.isLoading) return <Loading />;
  const lista3 = devoluciones.data?.results ?? [];
  const lista1 = porVerificar.data?.results ?? [];
  const lista2 = (esperando.data?.results ?? []).filter((r) => !r.expira_en || new Date(r.expira_en).getTime() > ahora);

  return (
    <>
      <PageHeader title="Por verificar" subtitle="Pagos que los clientes avisaron y reservas esperando su adelanto. Se actualiza solo." />

      <h2 className="mb-3 text-lg font-semibold">Pagos reportados ({lista1.length})</h2>
      {lista1.length === 0 ? (
        <Card><Empty>No hay pagos por verificar. 🎉</Empty></Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {lista1.map((r) => <Tarjeta key={r.id} r={r} esperando={false} ahora={ahora} onAprobar={() => setAprobar(r)} onVer={() => setVer(r)} />)}
        </div>
      )}

      <h2 className="mb-3 mt-8 text-lg font-semibold">Esperando el adelanto ({lista2.length})</h2>
      <p className="mb-3 text-sm text-slate-500">Horarios retenidos: el cliente todavía no avisó su pago. Para efectivo, aprueba cuando lo recibas en el local.</p>
      {lista2.length === 0 ? (
        <Card><Empty>Ninguna reserva esperando pago.</Empty></Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {lista2.map((r) => <Tarjeta key={r.id} r={r} esperando ahora={ahora} onAprobar={() => setAprobar(r)} onVer={() => setVer(r)} />)}
        </div>
      )}

      <h2 className="mb-3 mt-8 text-lg font-semibold">Devoluciones pendientes ({lista3.length})</h2>
      <p className="mb-3 text-sm text-slate-500">Reservas canceladas cuyo adelanto hay que devolver al cliente.</p>
      {lista3.length === 0 ? (
        <Card><Empty>No hay devoluciones pendientes.</Empty></Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {lista3.map((r) => (
            <Card key={r.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <button onClick={() => setVer(r)} className="text-left">
                  <p className="font-semibold">{r.cliente_nombre}</p>
                  <p className="text-sm text-slate-500">{r.cliente_telefono} · {r.codigo}</p>
                  <p className="mt-1 text-sm">{r.cancha_nombre} · {fechaHora(r.inicio)}</p>
                </button>
                <div className="text-right">
                  <p className="text-xs uppercase tracking-wide text-slate-500">Por devolver</p>
                  <p className="text-xl font-semibold text-red-700">{bs(r.pagado)}</p>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button onClick={() => setDevolver(r)}>Registrar devolución</Button>
                <a href={waLink(r.cliente_telefono, `Hola ${r.cliente_nombre}, te escribimos del Complejo Deportivo JyA por la devolución de tu adelanto (reserva ${r.codigo}).`)}
                   target="_blank" rel="noreferrer"
                   className="inline-flex items-center rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
                  Escribir al cliente
                </a>
              </div>
            </Card>
          ))}
        </div>
      )}

      {devolver && <DevolverModal reserva={devolver} onClose={() => setDevolver(null)} />}
      {aprobar && <AprobarModal reserva={aprobar} onClose={() => setAprobar(null)} />}
      {ver && <DetalleReservaModal reserva={ver} onClose={() => setVer(null)} />}
    </>
  );
}
