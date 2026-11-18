import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { confirmar } from "../../lib/confirmar";
import { bs } from "../../lib/fecha";
import { Icon } from "../../lib/iconos";
import { Button, Card, Empty, ErrorBox, Field, inputCls, Loading, Modal } from "../ui";
import { useCategorias, useTarifas } from "./Alumnos";
import { ConfigEscuela, MODALIDADES, Modalidad, Tarifa } from "./tipos";

function FormTarifa({ tarifa, onClose }: { tarifa: Tarifa | null; onClose: () => void }) {
  const qc = useQueryClient();
  const { data: categorias = [] } = useCategorias();
  const [f, setF] = useState({ modalidad: (tarifa?.modalidad ?? "mensual") as Modalidad, categoria: tarifa?.categoria ?? ("" as number | ""), monto: tarifa?.monto ?? "", detalle: tarifa?.detalle ?? "", visible: tarifa?.visible ?? true });
  const [error, setError] = useState("");
  const guardar = useMutation({
    mutationFn: () => {
      const body = { ...f, categoria: f.categoria === "" ? null : f.categoria };
      return tarifa ? api(`/api/escuela/tarifas/${tarifa.id}/`, { method: "PATCH", body }) : api("/api/escuela/tarifas/", { method: "POST", body });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["escuela"] }); qc.invalidateQueries({ queryKey: ["pub", "escuela"] }); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); guardar.mutate(); };
  return (
    <Modal title={tarifa ? "Editar tarifa" : "Nueva tarifa"} onClose={onClose}>
      <form onSubmit={enviar} className="space-y-4">
        <ErrorBox message={error} />
        <div className="grid grid-cols-2 gap-3">
          <Field label="Modalidad"><select className={inputCls} value={f.modalidad} onChange={(e) => setF({ ...f, modalidad: e.target.value as Modalidad })}>{MODALIDADES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></Field>
          <Field label="Monto (Bs)"><input type="number" min="0" step="0.5" inputMode="decimal" className={inputCls} value={f.monto} onChange={(e) => setF({ ...f, monto: e.target.value })} required /></Field>
        </div>
        <Field label="Aplica a" hint="«Todas» es la tarifa general; una categoría concreta tiene prioridad sobre ella.">
          <select className={inputCls} value={f.categoria} onChange={(e) => setF({ ...f, categoria: e.target.value ? Number(e.target.value) : "" })}>
            <option value="">Todas las categorías</option>
            {categorias.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
          </select>
        </Field>
        <Field label="Detalle (opcional)"><input className={inputCls} value={f.detalle} onChange={(e) => setF({ ...f, detalle: e.target.value })} placeholder="Incluye polera y balón…" maxLength={160} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={f.visible} onChange={(e) => setF({ ...f, visible: e.target.checked })} />Mostrar esta tarifa en el sitio web</label>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={guardar.isPending}>Guardar</Button>
        </div>
      </form>
    </Modal>
  );
}

function SitioWeb() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["escuela", "config"], queryFn: () => api<ConfigEscuela>("/api/escuela/configuracion/") });
  const [f, setF] = useState<ConfigEscuela>({ activa: false, nombre: "", descripcion: "", horarios: "", requisitos: "" });
  const [error, setError] = useState("");
  useEffect(() => { if (data) setF(data); }, [data]);
  const guardar = useMutation({
    mutationFn: () => api("/api/escuela/configuracion/", { method: "PATCH", body: f, mensaje: "Datos de la escuela guardados" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["escuela"] }); qc.invalidateQueries({ queryKey: ["pub", "escuela"] }); },
    onError: (e) => setError(errorMessage(e)),
  });
  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); guardar.mutate(); };
  return (
    <Card className="p-4 sm:p-5">
      <form onSubmit={enviar} className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="text-base font-bold">Escuela en el sitio web</h2><p className="text-sm text-slate-500">Lo que ven los padres: descripción, categorías y tarifas.</p></div>
          <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={f.activa} onChange={(e) => setF({ ...f, activa: e.target.checked })} />Mostrar en el sitio</label>
        </div>
        <ErrorBox message={error} />
        <Field label="Nombre de la escuela"><input className={inputCls} value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} maxLength={120} required /></Field>
        <Field label="Descripción"><textarea className={inputCls} rows={3} value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} maxLength={2000} placeholder="Quiénes somos, a quién va dirigida, qué se aprende…" /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Días y horarios"><textarea className={inputCls} rows={3} value={f.horarios} onChange={(e) => setF({ ...f, horarios: e.target.value })} maxLength={1000} placeholder="Lunes a viernes de 16:00 a 18:00" /></Field>
          <Field label="Qué debe traer / requisitos"><textarea className={inputCls} rows={3} value={f.requisitos} onChange={(e) => setF({ ...f, requisitos: e.target.value })} maxLength={1000} placeholder="Botines, canilleras, botella de agua…" /></Field>
        </div>
        <div className="flex justify-end"><Button type="submit" loading={guardar.isPending}>Guardar</Button></div>
      </form>
    </Card>
  );
}

export default function Ajustes() {
  const qc = useQueryClient();
  const { data, isLoading } = useTarifas();
  const [sel, setSel] = useState<Tarifa | "nueva" | null>(null);
  const [error, setError] = useState("");
  const borrar = useMutation({
    mutationFn: (t: Tarifa) => api(`/api/escuela/tarifas/${t.id}/`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["escuela"] }); qc.invalidateQueries({ queryKey: ["pub", "escuela"] }); },
    onError: (e) => setError(errorMessage(e)),
  });
  return (
    <div className="space-y-6">
      <SitioWeb />
      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
          <div><h2 className="text-base font-bold">Tarifas</h2><p className="text-sm text-slate-500">Diario, mensual o anual; general o por categoría. Se usan al cobrar y se muestran en el sitio.</p></div>
          <Button onClick={() => setSel("nueva")}><Icon name="plus" className="h-4 w-4" />Nueva tarifa</Button>
        </div>
        <ErrorBox message={error} />
        {isLoading ? <Loading /> : !data || data.length === 0 ? <Card><Empty icon="dinero">Aún no hay tarifas. Crea la mensualidad, por ejemplo.</Empty></Card> : (
          <Card>
            <ul className="divide-y divide-slate-100">
              {data.map((t) => (
                <li key={t.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-3 sm:px-4">
                  <div className="min-w-0">
                    <p className="font-semibold capitalize">{t.modalidad} <span className="font-normal normal-case text-slate-500">· {t.categoria_nombre ?? "todas las categorías"}</span>{!t.visible && <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 text-[11px] font-medium text-slate-700 normal-case">Oculta</span>}</p>
                    {t.detalle && <p className="text-sm text-slate-500">{t.detalle}</p>}
                  </div>
                  <div className="flex items-center gap-1"><span className="mr-2 text-lg font-extrabold">{bs(t.monto)}</span>
                    <Button variant="secondary" className="!px-3 !py-1.5" onClick={() => setSel(t)}>Editar</Button>
                    <Button variant="ghost" className="!px-3 !py-1.5 text-red-600" onClick={() => confirmar("¿Eliminar esta tarifa?", { confirmar: "Eliminar", peligro: true }).then((ok) => ok && borrar.mutate(t))}>Borrar</Button>
                  </div>
                </li>
              ))}
            </ul>
          </Card>
        )}
      </section>
      {sel && <FormTarifa key={sel === "nueva" ? "n" : sel.id} tarifa={sel === "nueva" ? null : sel} onClose={() => setSel(null)} />}
    </div>
  );
}
