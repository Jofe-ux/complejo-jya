import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { bs, fechaHora, hoy } from "../../lib/fecha";
import type { Caja as CajaT } from "../../lib/types";
import { Button, Card, Empty, Field, inputCls, Loading, PageHeader } from "../ui";

const METODO: Record<string, string> = { qr: "QR", transferencia: "Transferencia", efectivo: "Efectivo" };

/** Evita que Excel interprete un texto como fórmula (=, +, -, @). */
const celda = (v: string | number) => {
  const s = String(v);
  const seguro = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${seguro.replace(/"/g, '""')}"`;
};

function exportar(c: CajaT) {
  const filas = [["Fecha", "Reserva", "Cliente", "Tipo", "Método", "Monto"]];
  for (const p of c.pagos) {
    filas.push([fechaHora(p.fecha), p.reserva_codigo, p.cliente_nombre, p.tipo_display, METODO[p.metodo], (p.tipo === "reembolso" ? "-" : "") + p.monto]);
  }
  const csv = "﻿" + filas.map((f) => f.map(celda).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `caja_${c.desde}_${c.hasta}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function Caja() {
  const [desde, setDesde] = useState(hoy());
  const [hasta, setHasta] = useState(hoy());
  const { data, isLoading } = useQuery({
    queryKey: ["caja", desde, hasta],
    queryFn: () => api<CajaT>("/api/caja/", { query: { desde, hasta } }),
  });

  return (
    <>
      <PageHeader title="Caja" subtitle="Cobros y reembolsos por fecha de pago."
                  actions={data && data.pagos.length > 0 ? <Button variant="secondary" onClick={() => exportar(data)}>Descargar CSV</Button> : undefined} />
      <Card className="mb-4 grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Desde"><input type="date" className={inputCls} value={desde} max={hasta} onChange={(e) => e.target.value && setDesde(e.target.value)} /></Field>
        <Field label="Hasta"><input type="date" className={inputCls} value={hasta} min={desde} onChange={(e) => e.target.value && setHasta(e.target.value)} /></Field>
        <div className="flex items-end gap-2 sm:col-span-2">
          <Button variant="ghost" onClick={() => { setDesde(hoy()); setHasta(hoy()); }}>Hoy</Button>
        </div>
      </Card>

      {isLoading || !data ? <Loading /> : (
        <>
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Card className="p-4"><p className="text-sm text-slate-500">Ingresos</p><p className="mt-1 text-2xl font-semibold text-emerald-800">{bs(data.ingresos)}</p></Card>
            <Card className="p-4"><p className="text-sm text-slate-500">Reembolsos</p><p className="mt-1 text-2xl font-semibold text-red-700">{bs(data.reembolsos)}</p></Card>
            <Card className="p-4"><p className="text-sm text-slate-500">Neto</p><p className="mt-1 text-2xl font-semibold">{bs(data.neto)}</p></Card>
            <Card className="p-4">
              <p className="text-sm text-slate-500">Por método</p>
              <ul className="mt-1 text-sm">
                {Object.keys(data.por_metodo).length === 0 ? <li className="text-slate-400">—</li> :
                  Object.entries(data.por_metodo).map(([k, v]) => <li key={k} className="flex justify-between"><span>{METODO[k]}</span><strong>{bs(v)}</strong></li>)}
              </ul>
            </Card>
          </div>
          <Card className="overflow-x-auto">
            {data.pagos.length === 0 ? <Empty>No hay movimientos en ese periodo.</Empty> : (
              <table className="w-full min-w-[640px] text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr><th className="px-4 py-3">Fecha</th><th className="px-4 py-3">Reserva</th><th className="px-4 py-3">Cliente</th>
                    <th className="px-4 py-3">Tipo</th><th className="px-4 py-3">Método</th><th className="px-4 py-3 text-right">Monto</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.pagos.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-3">{fechaHora(p.fecha)}</td>
                      <td className="px-4 py-3 text-slate-500">{p.reserva_codigo}</td>
                      <td className="px-4 py-3">{p.cliente_nombre}</td>
                      <td className="px-4 py-3">{p.tipo_display}</td>
                      <td className="px-4 py-3">{METODO[p.metodo]}</td>
                      <td className={`px-4 py-3 text-right font-medium ${p.tipo === "reembolso" ? "text-red-700" : ""}`}>{p.tipo === "reembolso" ? "−" : ""}{bs(p.monto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}
    </>
  );
}
