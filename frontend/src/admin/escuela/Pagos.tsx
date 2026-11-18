import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { confirmar } from "../../lib/confirmar";
import { bs, fechaDia, hoy } from "../../lib/fecha";
import { Icon } from "../../lib/iconos";
import { Card, Empty, ErrorBox, inputCls, Loading } from "../ui";
import { MODALIDADES, Pago } from "./tipos";

export default function Pagos() {
  const qc = useQueryClient();
  const [mes, setMes] = useState(hoy().slice(0, 7));
  const [modalidad, setModalidad] = useState("");
  const [error, setError] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["escuela", "pagos", mes, modalidad],
    queryFn: () => api<Pago[]>("/api/escuela/pagos/", { query: { mes, modalidad } }),
  });
  const borrar = useMutation({
    mutationFn: (p: Pago) => api(`/api/escuela/pagos/${p.id}/`, { method: "DELETE" }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["escuela"] }),
    onError: (e) => setError(errorMessage(e)),
  });
  const total = (data ?? []).reduce((s, p) => s + Number(p.monto), 0);
  const porMod = MODALIDADES.map(([v, t]) => ({ t, n: (data ?? []).filter((p) => p.modalidad === v).reduce((s, p) => s + Number(p.monto), 0) }));

  return (
    <div className="space-y-4">
      <Card className="grid grid-cols-2 gap-3 p-3 sm:p-4">
        <input type="month" className={inputCls} value={mes} max={hoy().slice(0, 7)} onChange={(e) => e.target.value && setMes(e.target.value)} aria-label="Mes" />
        <select className={inputCls} value={modalidad} onChange={(e) => setModalidad(e.target.value)} aria-label="Modalidad">
          <option value="">Todas las modalidades</option>
          {MODALIDADES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </Card>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="col-span-2 bg-gradient-to-br from-emerald-600 to-emerald-800 p-4 text-white sm:col-span-1"><p className="text-xs font-semibold uppercase tracking-wider text-emerald-100">Cobrado</p><p className="text-2xl font-extrabold">{bs(total)}</p></Card>
        {porMod.map((m) => <Card key={m.t} className="p-4"><p className="text-xs font-semibold uppercase tracking-wider text-slate-400">{m.t}</p><p className="text-lg font-extrabold">{bs(m.n)}</p></Card>)}
      </div>
      <ErrorBox message={error} />
      {isLoading ? <Loading /> : !data || data.length === 0 ? (
        <Card><Empty icon="wallet">No hay pagos registrados en este periodo. Se cobran desde la pestaña «Alumnos».</Empty></Card>
      ) : (
        <Card>
          <ul className="divide-y divide-slate-100">
            {data.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-3 sm:px-4">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{p.alumno_nombre}{p.categoria_nombre && <span className="ml-2 text-xs font-normal text-slate-500">{p.categoria_nombre}</span>}</p>
                  <p className="text-xs capitalize text-slate-500">{p.modalidad} · {p.metodo} · {fechaDia(p.fecha_pago)}{p.modalidad !== "diario" && <> · cubre hasta {fechaDia(p.hasta)}</>}</p>
                  {p.registrado_por && <p className="text-[11px] text-slate-400">Cobró {p.registrado_por}{p.nota ? ` · ${p.nota}` : ""}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <span className="font-extrabold">{bs(p.monto)}</span>
                  <button type="button" aria-label="Eliminar pago" title="Eliminar pago"
                          onClick={() => confirmar("¿Eliminar este pago?", { mensaje: "El alumno volverá a figurar como lo estaba antes de este cobro.", confirmar: "Eliminar", peligro: true }).then((ok) => ok && borrar.mutate(p))}
                          className="rounded-lg p-2 text-slate-400 transition hover:bg-red-50 hover:text-red-600"><Icon name="x" className="h-4 w-4" /></button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
