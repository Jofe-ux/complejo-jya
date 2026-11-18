import { FormEvent, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { confirmar } from "../../lib/confirmar";
import { Icon } from "../../lib/iconos";
import { Button, Card, Empty, ErrorBox, Field, inputCls, Loading, Modal } from "../ui";
import { useCategorias } from "./Alumnos";
import { CATEGORIAS_SUGERIDAS, Categoria } from "./tipos";

function Form({ cat, onClose }: { cat: Categoria | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    nombre: cat?.nombre ?? "", edad_min: cat?.edad_min ?? 6, edad_max: cat?.edad_max ?? 8, horario: cat?.horario ?? "",
    entrenador: cat?.entrenador ?? "", descripcion: cat?.descripcion ?? "", activa: cat?.activa ?? true,
  });
  const [error, setError] = useState("");
  const guardar = useMutation({
    mutationFn: () => (cat ? api(`/api/escuela/categorias/${cat.id}/`, { method: "PATCH", body: f }) : api("/api/escuela/categorias/", { method: "POST", body: f })),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["escuela"] }); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); guardar.mutate(); };
  return (
    <Modal title={cat ? "Editar categoría" : "Nueva categoría"} onClose={onClose}>
      <form onSubmit={enviar} className="space-y-4">
        <ErrorBox message={error} />
        <Field label="Nombre"><input className={inputCls} value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} placeholder="Ej.: Sub-10" required maxLength={60} /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Edad mínima"><input type="number" min={3} max={25} className={inputCls} value={f.edad_min} onChange={(e) => setF({ ...f, edad_min: Number(e.target.value) })} required /></Field>
          <Field label="Edad máxima"><input type="number" min={3} max={25} className={inputCls} value={f.edad_max} onChange={(e) => setF({ ...f, edad_max: Number(e.target.value) })} required /></Field>
        </div>
        <Field label="Horario de entrenamiento"><input className={inputCls} value={f.horario} onChange={(e) => setF({ ...f, horario: e.target.value })} placeholder="Martes y jueves 16:00–17:30" maxLength={120} /></Field>
        <Field label="Entrenador (opcional)"><input className={inputCls} value={f.entrenador} onChange={(e) => setF({ ...f, entrenador: e.target.value })} maxLength={120} /></Field>
        <Field label="Descripción corta (opcional)"><input className={inputCls} value={f.descripcion} onChange={(e) => setF({ ...f, descripcion: e.target.value })} maxLength={255} /></Field>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={f.activa} onChange={(e) => setF({ ...f, activa: e.target.checked })} />Categoría activa (se muestra en el sitio)</label>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={guardar.isPending}>Guardar</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Categorias() {
  const qc = useQueryClient();
  const { data, isLoading } = useCategorias();
  const [sel, setSel] = useState<Categoria | "nueva" | null>(null);
  const [error, setError] = useState("");
  const refrescar = () => qc.invalidateQueries({ queryKey: ["escuela"] });
  const borrar = useMutation({
    mutationFn: (c: Categoria) => api(`/api/escuela/categorias/${c.id}/`, { method: "DELETE" }),
    onSuccess: refrescar, onError: (e) => setError(errorMessage(e)),
  });
  const crearSugeridas = useMutation({
    mutationFn: async () => {
      for (const [i, c] of CATEGORIAS_SUGERIDAS.entries()) await api("/api/escuela/categorias/", { method: "POST", mensaje: false, body: { ...c, orden: i } });
    },
    onSuccess: refrescar, onError: (e) => setError(errorMessage(e)),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-slate-500">Define los grupos por edad. Cada alumno se ubica en uno, y así la lista no queda larga y mezclada.</p>
        <Button onClick={() => setSel("nueva")}><Icon name="plus" className="h-4 w-4" />Nueva categoría</Button>
      </div>
      <ErrorBox message={error} />
      {isLoading ? <Loading /> : !data || data.length === 0 ? (
        <Card className="p-6 text-center">
          <Empty icon="users">Aún no hay categorías.</Empty>
          <Button className="mt-2" loading={crearSugeridas.isPending} onClick={() => crearSugeridas.mutate()}>Crear categorías sugeridas (Sub-6 a Sub-16)</Button>
          <p className="mt-2 text-xs text-slate-400">Luego puedes cambiar las edades, borrar o añadir las que quieras.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          {data.map((c) => (
            <Card key={c.id} className={`flex flex-col p-3 sm:p-4 ${c.activa ? "" : "opacity-60"}`}>
              <div className="flex items-start justify-between gap-2">
                <p className="text-lg font-extrabold leading-tight sm:text-xl">{c.nombre}</p>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-bold text-emerald-800" title="Alumnos activos">{c.alumnos}</span>
              </div>
              <p className="text-sm font-medium text-slate-600">{c.edad_min} a {c.edad_max} años</p>
              {c.horario && <p className="mt-1 flex items-start gap-1 text-xs text-slate-500"><Icon name="reloj" className="mt-0.5 h-3.5 w-3.5 shrink-0" />{c.horario}</p>}
              {c.entrenador && <p className="text-xs text-slate-500">Entrena: {c.entrenador}</p>}
              {!c.activa && <p className="text-xs font-medium text-amber-700">Inactiva</p>}
              <div className="mt-auto flex gap-1 pt-3">
                <Button variant="secondary" className="flex-1 !px-2 !py-1.5 !text-xs" onClick={() => setSel(c)}>Editar</Button>
                <Button variant="ghost" className="!px-2 !py-1.5 !text-xs text-red-600"
                        onClick={() => confirmar(`¿Eliminar la categoría «${c.nombre}»?`, { mensaje: c.alumnos ? `Sus ${c.alumnos} alumnos quedarán «sin categoría».` : undefined, confirmar: "Eliminar", peligro: true }).then((ok) => ok && borrar.mutate(c))}>Borrar</Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      {sel && <Form key={sel === "nueva" ? "n" : sel.id} cat={sel === "nueva" ? null : sel} onClose={() => setSel(null)} />}
    </div>
  );
}
