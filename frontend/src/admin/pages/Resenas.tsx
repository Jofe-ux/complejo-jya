import { useState } from "react";
import { confirmar } from "../../lib/confirmar";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { fechaHora } from "../../lib/fecha";
import { Button, Card, Empty, ErrorBox, Loading, PageHeader, inputCls } from "../ui";

type Resena = {
  id: number; reserva_codigo: string; cancha_nombre: string; autor: string; calificacion: number;
  comentario: string; estado: "pendiente" | "publicada" | "rechazada"; estado_display: string; respuesta: string; creado: string;
};

const TABS: [Resena["estado"], string][] = [["pendiente", "Por revisar"], ["publicada", "Publicadas"], ["rechazada", "Rechazadas"]];

function Fila({ r }: { r: Resena }) {
  const qc = useQueryClient();
  const [resp, setResp] = useState(r.respuesta);
  const [error, setError] = useState("");
  const cambiar = useMutation({
    mutationFn: (body: Partial<Resena>) => api(`/api/resenas/${r.id}/`, { method: "PATCH", body }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["resenas"] }); qc.invalidateQueries({ queryKey: ["resumen"] }); },
    onError: (e) => setError(errorMessage(e)),
  });
  const borrar = useMutation({
    mutationFn: () => api(`/api/resenas/${r.id}/`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["resenas"] }); qc.invalidateQueries({ queryKey: ["resumen"] }); },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-semibold">{r.autor} <span className="font-normal text-slate-500">· {r.cancha_nombre || "—"} · {r.reserva_codigo}</span></p>
          <p className="text-xs text-slate-500">{fechaHora(r.creado)}</p>
        </div>
        <span className="text-lg text-amber-500" aria-label={`${r.calificacion} de 5`}>{"★".repeat(r.calificacion)}<span className="text-slate-300">{"★".repeat(5 - r.calificacion)}</span></span>
      </div>
      {r.comentario ? <p className="text-sm text-slate-700">{r.comentario}</p> : <p className="text-sm italic text-slate-400">Sin comentario.</p>}
      <ErrorBox message={error} />
      {r.estado === "publicada" && (
        <div className="space-y-2">
          <label className="block text-sm font-medium text-slate-700">Respuesta del complejo (se muestra con la reseña)</label>
          <textarea className={inputCls} rows={2} maxLength={600} value={resp} onChange={(e) => setResp(e.target.value)} />
          <Button variant="secondary" disabled={cambiar.isPending || resp === r.respuesta} onClick={() => { setError(""); cambiar.mutate({ respuesta: resp }); }}>Guardar respuesta</Button>
        </div>
      )}
      <div className="flex flex-wrap gap-2 border-t border-slate-100 pt-3">
        {r.estado !== "publicada" && <Button disabled={cambiar.isPending} onClick={() => { setError(""); cambiar.mutate({ estado: "publicada" }); }}>Publicar</Button>}
        {r.estado !== "rechazada" && <Button variant="secondary" disabled={cambiar.isPending} onClick={() => { setError(""); cambiar.mutate({ estado: "rechazada" }); }}>{r.estado === "publicada" ? "Ocultar" : "Rechazar"}</Button>}
        <Button variant="ghost" className="text-red-600" onClick={() => confirmar("¿Eliminar esta reseña para siempre?", { mensaje: "No se puede deshacer.", confirmar: "Eliminar" }).then((ok) => ok && borrar.mutate())}>Eliminar</Button>
      </div>
    </Card>
  );
}

export default function Resenas() {
  const [tab, setTab] = useState<Resena["estado"]>("pendiente");
  const { data, isLoading } = useQuery({
    queryKey: ["resenas", tab], queryFn: () => api<Resena[]>("/api/resenas/", { query: { estado: tab } }), refetchInterval: 60_000,
  });
  return (
    <>
      <PageHeader title="Reseñas" subtitle="Solo se publican las que tú apruebas. Pueden opinar quienes ya jugaron su reserva." />
      <div role="tablist" className="mb-5 flex gap-1 border-b border-slate-200">
        {TABS.map(([k, l]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                  className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${tab === k ? "border-emerald-700 text-emerald-800" : "border-transparent text-slate-500 hover:text-slate-800"}`}>{l}</button>
        ))}
      </div>
      {isLoading ? <Loading /> : !data || data.length === 0 ? <Card><Empty>No hay reseñas en esta lista.</Empty></Card> : (
        <div className="grid gap-4 lg:grid-cols-2">{data.map((r) => <Fila key={r.id} r={r} />)}</div>
      )}
    </>
  );
}
