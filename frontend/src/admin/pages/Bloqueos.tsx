import { FormEvent, useState } from "react";
import { confirmar } from "../../lib/confirmar";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { aIso, fechaHora, hoy, hora } from "../../lib/fecha";
import type { Bloqueo } from "../../lib/types";
import { useCanchas } from "../hooks";
import { Button, Card, Empty, ErrorBox, Field, inputCls, Loading, Modal, PageHeader } from "../ui";

function NuevoBloqueo({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const canchas = useCanchas();
  const [cancha, setCancha] = useState("");
  const [inicio, setInicio] = useState(`${hoy()}T08:00`);
  const [fin, setFin] = useState(`${hoy()}T12:00`);
  const [motivo, setMotivo] = useState("");
  const [error, setError] = useState("");
  const crear = useMutation({
    mutationFn: () =>
      api("/api/bloqueos/", {
        method: "POST",
        body: { cancha: cancha || null, inicio: aIso(inicio), fin: aIso(fin), motivo },
      }),
    onSuccess: () => {
      for (const k of ["bloqueos", "calendario"]) qc.invalidateQueries({ queryKey: [k] });
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); crear.mutate(); };
  return (
    <Modal title="Nuevo bloqueo" onClose={onClose}>
      <form onSubmit={enviar} className="space-y-4">
        <ErrorBox message={error} />
        <Field label="Cancha">
          <select className={inputCls} value={cancha} onChange={(e) => setCancha(e.target.value)}>
            <option value="">Todo el complejo</option>
            {canchas.data?.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Desde"><input type="datetime-local" step={1800} className={inputCls} value={inicio} onChange={(e) => setInicio(e.target.value)} required /></Field>
          <Field label="Hasta"><input type="datetime-local" step={1800} className={inputCls} value={fin} onChange={(e) => setFin(e.target.value)} required /></Field>
        </div>
        <Field label="Motivo"><input className={inputCls} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Mantenimiento, torneo, feriado…" /></Field>
        <p className="text-sm text-slate-500">Si ya hay reservas en ese horario seguirán vigentes: cancélalas primero si corresponde.</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={crear.isPending}>Bloquear</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Bloqueos() {
  const qc = useQueryClient();
  const [nuevo, setNuevo] = useState(false);
  const [error, setError] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["bloqueos"], queryFn: () => api<Bloqueo[]>("/api/bloqueos/", { query: { desde: hoy() } }),
  });
  const borrar = useMutation({
    mutationFn: (id: number) => api(`/api/bloqueos/${id}/`, { method: "DELETE" }),
    onSuccess: () => { for (const k of ["bloqueos", "calendario"]) qc.invalidateQueries({ queryKey: [k] }); },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <>
      <PageHeader title="Bloqueos" subtitle="Periodos en que no se puede reservar: mantenimiento, torneos, feriados."
                  actions={<Button onClick={() => setNuevo(true)}>+ Nuevo bloqueo</Button>} />
      <ErrorBox message={error} />
      {isLoading ? <Loading /> : !data || data.length === 0 ? (
        <Card><Empty>No hay bloqueos vigentes ni próximos.</Empty></Card>
      ) : (
        <Card>
          <ul className="divide-y divide-slate-100">
            {data.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <p className="font-medium">{b.cancha_nombre}{b.motivo ? ` · ${b.motivo}` : ""}</p>
                  <p className="text-sm text-slate-500">{fechaHora(b.inicio)} → {fechaHora(b.fin)} ({hora(b.fin)})</p>
                </div>
                <Button variant="ghost" className="text-red-600" onClick={() => confirmar("¿Quitar este bloqueo?", { confirmar: "Quitar" }).then((ok) => ok && borrar.mutate(b.id))}>
                  Quitar
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {nuevo && <NuevoBloqueo onClose={() => setNuevo(false)} />}
    </>
  );
}
