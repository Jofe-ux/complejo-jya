import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, Page } from "../../lib/api";
import { bs, fechaHora, hoy, hora } from "../../lib/fecha";
import type { Reserva } from "../../lib/types";
import { useCanchas } from "../hooks";
import { DetalleReservaModal, NuevaReservaModal } from "../reservas-ui";
import { Button, Card, Empty, EstadoBadge, Field, inputCls, Loading, PageHeader, Pager } from "../ui";

const ESTADOS = [
  ["", "Todos"], ["pago_reportado", "Por verificar"], ["pendiente_pago", "Esperando pago"],
  ["confirmada", "Confirmadas"], ["completada", "Completadas"], ["no_asistio", "No asistió"],
  ["cancelada", "Canceladas"], ["expirada", "Expiradas"],
];

export default function Reservas() {
  const [params, setParams] = useSearchParams();
  const [desde, setDesde] = useState(hoy());
  const [hasta, setHasta] = useState("");
  const [cancha, setCancha] = useState("");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [ver, setVer] = useState<Reserva | null>(null);
  const [nueva, setNueva] = useState(false);
  const estado = params.get("estado") ?? "";
  const canchas = useCanchas();

  const { data, isLoading } = useQuery({
    queryKey: ["reservas", { desde, hasta, cancha, q, estado, page }],
    queryFn: () =>
      api<Page<Reserva>>("/api/reservas/", {
        query: { desde, hasta, cancha, q, estado, page, orden: "asc" },
      }),
    placeholderData: keepPreviousData,
  });

  const reset = (fn: () => void) => { fn(); setPage(1); };

  return (
    <>
      <PageHeader title="Reservas" actions={<Button onClick={() => setNueva(true)}>+ Nueva reserva</Button>} />
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Buscar"><input className={inputCls} placeholder="Nombre, celular o código" value={q} onChange={(e) => reset(() => setQ(e.target.value))} /></Field>
        <Field label="Desde"><input type="date" className={inputCls} value={desde} onChange={(e) => reset(() => setDesde(e.target.value))} /></Field>
        <Field label="Hasta"><input type="date" className={inputCls} value={hasta} onChange={(e) => reset(() => setHasta(e.target.value))} /></Field>
        <Field label="Cancha">
          <select className={inputCls} value={cancha} onChange={(e) => reset(() => setCancha(e.target.value))}>
            <option value="">Todas</option>
            {canchas.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </Field>
        <Field label="Estado">
          <select className={inputCls} value={estado}
                  onChange={(e) => reset(() => setParams(e.target.value ? { estado: e.target.value } : {}))}>
            {ESTADOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <div className="sm:col-span-2 lg:col-span-5">
          <Button variant="ghost" onClick={() => reset(() => { setDesde(""); setHasta(""); setCancha(""); setQ(""); setParams({}); })}>
            Ver todo el historial
          </Button>
        </div>
      </Card>

      {isLoading ? <Loading /> : !data || data.results.length === 0 ? (
        <Card><Empty>No hay reservas con esos filtros.</Empty></Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Fecha y hora</th><th className="px-4 py-3">Cancha</th>
                <th className="px-4 py-3">Cliente</th><th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.results.map((r) => (
                <tr key={r.id} onClick={() => setVer(r)} className="cursor-pointer hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <p className="font-medium">{fechaHora(r.inicio)}</p>
                    <p className="text-xs text-slate-500">hasta {hora(r.fin)} · {r.codigo}</p>
                  </td>
                  <td className="px-4 py-3">{r.cancha_nombre}</td>
                  <td className="px-4 py-3">
                    <p>{r.cliente_nombre}</p><p className="text-xs text-slate-500">{r.cliente_telefono}</p>
                  </td>
                  <td className="px-4 py-3 text-right">{bs(r.precio_total)}</td>
                  <td className="px-4 py-3"><EstadoBadge estado={r.estado} texto={r.estado_display} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {data && <Pager page={page} count={data.count} onPage={setPage} />}

      {ver && <DetalleReservaModal reserva={ver} onClose={() => setVer(null)} />}
      {nueva && canchas.data && <NuevaReservaModal canchas={canchas.data} onClose={() => setNueva(false)} />}
    </>
  );
}
