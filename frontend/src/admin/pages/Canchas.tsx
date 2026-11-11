import { FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { bs, duracionTexto } from "../../lib/fecha";
import type { Cancha } from "../../lib/types";
import { useCanchas } from "../hooks";
import { Button, Card, Empty, ErrorBox, Field, inputCls, Loading, Modal, PageHeader } from "../ui";

export const TIPOS: Record<string, string> = { futbol7: "Fútbol 7 (sintética)", wally: "Wally", otro: "Otro" };

function NuevaCancha({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [nombre, setNombre] = useState("");
  const [tipo, setTipo] = useState("futbol7");
  const [error, setError] = useState("");
  const crear = useMutation({
    mutationFn: () => api<Cancha>("/api/canchas/", { method: "POST", body: { nombre, tipo } }),
    onSuccess: (c) => {
      qc.invalidateQueries({ queryKey: ["canchas"] });
      navigate(`/admin/canchas/${c.id}`);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); crear.mutate(); };
  return (
    <Modal title="Nueva cancha" onClose={onClose}>
      <form onSubmit={enviar} className="space-y-4">
        <ErrorBox message={error} />
        <Field label="Nombre"><input className={inputCls} value={nombre} onChange={(e) => setNombre(e.target.value)} required autoFocus /></Field>
        <Field label="Tipo">
          <select className={inputCls} value={tipo} onChange={(e) => setTipo(e.target.value)}>
            {Object.entries(TIPOS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <p className="text-sm text-slate-500">Después podrás configurar sus horarios y tarifas.</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={crear.isPending}>Crear</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Canchas() {
  const { data, isLoading } = useCanchas();
  const [nueva, setNueva] = useState(false);

  return (
    <>
      <PageHeader title="Canchas y tarifas" subtitle="Configura cada cancha, sus horarios de atención y sus precios."
                  actions={<Button onClick={() => setNueva(true)}>+ Nueva cancha</Button>} />
      {isLoading ? <Loading /> : !data || data.length === 0 ? (
        <Card><Empty>Aún no hay canchas. Crea la primera.</Empty></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.map((c) => {
            const precios = c.tarifas.map((t) => Number(t.precio_hora));
            return (
              <Link key={c.id} to={`/admin/canchas/${c.id}`}>
                <Card className="flex h-full gap-4 p-4 transition-shadow hover:shadow-md">
                  {c.foto ? (
                    <img src={c.foto} alt="" className="h-20 w-20 shrink-0 rounded-lg object-cover" />
                  ) : (
                    <div className="grid h-20 w-20 shrink-0 place-items-center rounded-lg bg-emerald-50 text-2xl">⚽</div>
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">{c.nombre}</h2>
                      {!c.activa && <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs">Inactiva</span>}
                    </div>
                    <p className="text-sm text-slate-500">{TIPOS[c.tipo]}</p>
                    <p className="mt-2 text-sm text-slate-600">
                      {precios.length ? `Desde ${bs(Math.min(...precios))} por hora` : "Sin tarifas definidas"} ·{" "}
                      {duracionTexto(c.duracion_minima)} mínimo
                    </p>
                    <p className="text-xs text-slate-500">{c.horarios.length} días con horario</p>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
      {nueva && <NuevaCancha onClose={() => setNueva(false)} />}
    </>
  );
}
