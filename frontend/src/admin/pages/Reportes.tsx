import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { bs, DIAS, hoy, sumarDias } from "../../lib/fecha";
import { Button, Card, Empty, ErrorBox, Field, inputCls, Loading, PageHeader } from "../ui";

type Reporte = {
  desde: string; hasta: string;
  resumen: {
    reservas: number; ventas: string; ticket_promedio: string; cobrado: string; ingresos: string; reembolsos: string; descuentos: string;
    horas_reservadas: string; horas_disponibles: string; ocupacion: string; canceladas: number; expiradas: number; no_asistio: number;
  };
  por_dia: { fecha: string; reservas: number; horas: string; ventas: string }[];
  por_cancha: { cancha: string; reservas: number; horas: string; horas_disponibles: string; ocupacion: string; ventas: string }[];
  por_metodo: Record<string, string>;
  mapa_calor: { dia: number; hora: number; horas: string }[];
  horas_pico: { dia: number; hora: number; horas: string }[];
  top_clientes: { nombre: string; telefono: string; reservas: number; gasto: string }[];
  promociones: { nombre: string; usos: number; monto: string }[];
};

const METODO: Record<string, string> = { qr: "QR", transferencia: "Transferencia", efectivo: "Efectivo" };
const fmtFecha = (f: string) => f.split("-").reverse().join("/");

function mesAnterior() {
  const [y, m] = hoy().split("-").map(Number);
  const ini = new Date(Date.UTC(y, m - 2, 1));
  const fin = new Date(Date.UTC(y, m - 1, 0));
  return [ini.toISOString().slice(0, 10), fin.toISOString().slice(0, 10)] as const;
}

function Kpi({ etiqueta, valor, nota, tono = "" }: { etiqueta: string; valor: string; nota?: string; tono?: string }) {
  return (
    <Card className="p-4 print:break-inside-avoid">
      <p className="text-sm text-slate-500">{etiqueta}</p>
      <p className={`mt-1 text-2xl font-semibold ${tono}`}>{valor}</p>
      {nota && <p className="mt-0.5 text-xs text-slate-500">{nota}</p>}
    </Card>
  );
}

function VentasPorDia({ datos }: { datos: Reporte["por_dia"] }) {
  const max = Math.max(...datos.map((d) => Number(d.ventas)), 1);
  const paso = Math.ceil(datos.length / 12);
  return (
    <div>
      <div role="img" aria-label={`Ventas por día, de ${fmtFecha(datos[0].fecha)} a ${fmtFecha(datos[datos.length - 1].fecha)}. Máximo ${bs(max)}.`}
           className="flex h-44 items-end gap-px sm:gap-1">
        {datos.map((d) => (
          <div key={d.fecha} className="group relative flex h-full flex-1 items-end" title={`${fmtFecha(d.fecha)}: ${bs(d.ventas)} · ${d.reservas} reservas`}>
            <div className={`w-full rounded-t ${Number(d.ventas) > 0 ? "bg-emerald-600 group-hover:bg-emerald-800" : "bg-slate-200"}`}
                 style={{ height: `${Math.max(Number(d.ventas) / max * 100, Number(d.ventas) > 0 ? 3 : 1.5)}%` }} />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-px sm:gap-1 text-[10px] text-slate-500" aria-hidden="true">
        {datos.map((d, i) => <span key={d.fecha} className="flex-1 overflow-visible whitespace-nowrap text-center">{i % paso === 0 ? d.fecha.slice(8) + "/" + d.fecha.slice(5, 7) : ""}</span>)}
      </div>
      <details className="mt-3 text-sm print:hidden">
        <summary className="cursor-pointer text-emerald-800">Ver los números día por día</summary>
        <table className="mt-2 w-full text-left">
          <thead className="text-xs uppercase text-slate-500"><tr><th className="py-1">Fecha</th><th>Reservas</th><th>Horas</th><th className="text-right">Ventas</th></tr></thead>
          <tbody>{datos.map((d) => <tr key={d.fecha} className="border-t border-slate-100"><td className="py-1">{fmtFecha(d.fecha)}</td><td>{d.reservas}</td><td>{d.horas}</td><td className="text-right">{bs(d.ventas)}</td></tr>)}</tbody>
        </table>
      </details>
    </div>
  );
}

function MapaCalor({ datos }: { datos: Reporte["mapa_calor"] }) {
  if (datos.length === 0) return <Empty>Sin reservas en este periodo.</Empty>;
  const horas = Array.from({ length: Math.max(...datos.map((d) => d.hora)) - Math.min(...datos.map((d) => d.hora)) + 1 }, (_, i) => Math.min(...datos.map((d) => d.hora)) + i);
  const max = Math.max(...datos.map((d) => Number(d.horas)));
  const v = (dia: number, hora: number) => Number(datos.find((d) => d.dia === dia && d.hora === hora)?.horas ?? 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] border-separate border-spacing-0.5 text-center text-xs" aria-label="Horas reservadas por día de la semana y hora">
        <thead><tr><th className="w-12" />{horas.map((h) => <th key={h} scope="col" className="font-normal text-slate-500">{h}h</th>)}</tr></thead>
        <tbody>
          {DIAS.map((dia, i) => (
            <tr key={dia}>
              <th scope="row" className="pr-1 text-right font-medium text-slate-600">{dia.slice(0, 3)}</th>
              {horas.map((h) => {
                const x = v(i, h);
                return <td key={h} title={`${dia} ${h}:00 — ${x} h reservadas`} className="h-7 rounded"
                           style={{ background: x ? `rgba(4,120,87,${0.15 + (x / max) * 0.85})` : "#f1f5f9", color: x / max > 0.55 ? "#fff" : "#064e3b", WebkitPrintColorAdjust: "exact", printColorAdjust: "exact" }}>{x ? x : ""}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-xs text-slate-500">Horas reservadas en cada franja. Más oscuro = más demanda.</p>
    </div>
  );
}

export default function Reportes() {
  const [desde, setDesde] = useState(sumarDias(hoy(), -29));
  const [hasta, setHasta] = useState(hoy());
  const [descargando, setDescargando] = useState(false);
  const [error, setError] = useState("");
  const { data, isLoading, error: errCarga } = useQuery({
    queryKey: ["reporte", desde, hasta], queryFn: () => api<Reporte>("/api/reportes/", { query: { desde, hasta } }),
    placeholderData: keepPreviousData, retry: false,
  });

  const presets: [string, () => void][] = [
    ["Hoy", () => { setDesde(hoy()); setHasta(hoy()); }],
    ["Últimos 7 días", () => { setDesde(sumarDias(hoy(), -6)); setHasta(hoy()); }],
    ["Últimos 30 días", () => { setDesde(sumarDias(hoy(), -29)); setHasta(hoy()); }],
    ["Este mes", () => { setDesde(hoy().slice(0, 8) + "01"); setHasta(hoy()); }],
    ["Mes pasado", () => { const [a, b] = mesAnterior(); setDesde(a); setHasta(b); }],
  ];

  const excel = async () => {
    setError("");
    setDescargando(true);
    try {
      const blob = await api<Blob>("/api/reportes/excel/", { query: { desde, hasta }, blob: true });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `reporte_${desde}_${hasta}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setDescargando(false);
    }
  };

  const r = data?.resumen;
  return (
    <>
      <div className="hidden print:block">
        <h1 className="text-2xl font-bold">Reporte de gestión</h1>
        <p className="mb-4 text-sm text-slate-600">Del {fmtFecha(desde)} al {fmtFecha(hasta)}</p>
      </div>
      <div className="print:hidden">
        <PageHeader title="Reportes" subtitle="Ventas, cobros, ocupación y horas de más demanda."
                    actions={<>
                      <Button variant="secondary" onClick={() => window.print()}>Imprimir / Guardar PDF</Button>
                      <Button onClick={excel} disabled={descargando}>{descargando ? "Preparando…" : "Descargar Excel"}</Button>
                    </>} />
        <Card className="mb-5 space-y-3 p-4">
          <div className="flex flex-wrap gap-2">
            {presets.map(([t, fn]) => <Button key={t} variant="secondary" className="!py-1.5" onClick={fn}>{t}</Button>)}
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Field label="Desde"><input type="date" className={inputCls} value={desde} max={hasta} onChange={(e) => e.target.value && setDesde(e.target.value)} /></Field>
            <Field label="Hasta"><input type="date" className={inputCls} value={hasta} min={desde} onChange={(e) => e.target.value && setHasta(e.target.value)} /></Field>
          </div>
        </Card>
        <ErrorBox message={error || (errCarga ? errorMessage(errCarga) : "")} />
      </div>

      {isLoading || !data || !r ? (errCarga ? null : <Loading />) : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Kpi etiqueta="Ventas" valor={bs(r.ventas)} nota={`${r.reservas} reservas realizadas`} tono="text-emerald-800" />
            <Kpi etiqueta="Cobrado (neto)" valor={bs(r.cobrado)} nota={`Reembolsos: ${bs(r.reembolsos)}`} />
            <Kpi etiqueta="Ocupación" valor={`${r.ocupacion} %`} nota={`${r.horas_reservadas} de ${r.horas_disponibles} horas`} />
            <Kpi etiqueta="Ticket promedio" valor={bs(r.ticket_promedio)} nota={`Descuentos: ${bs(r.descuentos)}`} />
            <Kpi etiqueta="Canceladas" valor={String(r.canceladas)} />
            <Kpi etiqueta="No asistieron" valor={String(r.no_asistio)} />
            <Kpi etiqueta="Expiradas (sin pago)" valor={String(r.expiradas)} />
            <Kpi etiqueta="Ingresos cobrados" valor={bs(r.ingresos)} />
          </div>

          <Card className="p-5 print:break-inside-avoid"><h2 className="mb-4 font-semibold">Ventas por día</h2><VentasPorDia datos={data.por_dia} /></Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-5 print:break-inside-avoid">
              <h2 className="mb-3 font-semibold">Por cancha</h2>
              {data.por_cancha.length === 0 ? <Empty>Sin datos.</Empty> : (
                <ul className="space-y-4">
                  {data.por_cancha.map((c) => (
                    <li key={c.cancha}>
                      <div className="flex flex-wrap justify-between gap-2 text-sm"><span className="font-medium">{c.cancha}</span><span className="text-slate-600">{bs(c.ventas)} · {c.reservas} reservas</span></div>
                      <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100" role="img" aria-label={`Ocupación ${c.ocupacion} %`}><div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.min(Number(c.ocupacion), 100)}%` }} /></div>
                      <p className="mt-0.5 text-xs text-slate-500">Ocupación {c.ocupacion} % · {c.horas} de {c.horas_disponibles} h</p>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
            <Card className="p-5 print:break-inside-avoid">
              <h2 className="mb-3 font-semibold">Cobros por método</h2>
              {Object.keys(data.por_metodo).length === 0 ? <Empty>Sin cobros en el periodo.</Empty> : (
                <ul className="divide-y divide-slate-100 text-sm">
                  {Object.entries(data.por_metodo).map(([k, v]) => <li key={k} className="flex justify-between py-2"><span>{METODO[k] ?? k}</span><strong>{bs(v)}</strong></li>)}
                </ul>
              )}
              {data.promociones.length > 0 && (<>
                <h2 className="mb-2 mt-5 font-semibold">Promociones usadas</h2>
                <ul className="divide-y divide-slate-100 text-sm">
                  {data.promociones.map((p) => <li key={p.nombre} className="flex justify-between py-2"><span>{p.nombre} <span className="text-slate-500">({p.usos})</span></span><strong>− {bs(p.monto)}</strong></li>)}
                </ul>
              </>)}
            </Card>
          </div>

          <Card className="p-5 print:break-inside-avoid"><h2 className="mb-3 font-semibold">Horas de más demanda</h2><MapaCalor datos={data.mapa_calor} /></Card>

          <Card className="p-5 print:break-inside-avoid">
            <h2 className="mb-3 font-semibold">Mejores clientes</h2>
            {data.top_clientes.length === 0 ? <Empty>Sin datos.</Empty> : (
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-1">Cliente</th><th>Celular</th><th className="text-right">Reservas</th><th className="text-right">Gasto</th></tr></thead>
                <tbody>{data.top_clientes.map((c) => <tr key={c.telefono + c.nombre} className="border-t border-slate-100"><td className="py-2">{c.nombre}</td><td>{c.telefono}</td><td className="text-right">{c.reservas}</td><td className="text-right">{bs(c.gasto)}</td></tr>)}</tbody>
              </table>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
