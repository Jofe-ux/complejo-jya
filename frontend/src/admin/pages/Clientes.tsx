import { FormEvent, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage, Page } from "../../lib/api";
import { confirmar } from "../../lib/confirmar";
import { bs, fechaHora } from "../../lib/fecha";
import type { Cliente, Reserva } from "../../lib/types";
import { Button, Card, Empty, ErrorBox, EstadoBadge, Field, inputCls, Loading, Modal, PageHeader, Pager } from "../ui";

function ClienteModal({ cliente, onClose }: { cliente: Cliente | null; onClose: () => void }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    nombre: cliente?.nombre ?? "", telefono: cliente?.telefono ?? "", email: cliente?.email ?? "",
    documento: cliente?.documento ?? "", notas: cliente?.notas ?? "",
  });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });

  const guardar = useMutation({
    mutationFn: () =>
      cliente
        ? api<Cliente>(`/api/clientes/${cliente.id}/`, { method: "PATCH", body: f })
        : api<Cliente>("/api/clientes/", { method: "POST", body: f }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["clientes"] });
      onClose();
    },
    onError: (e) => setError(errorMessage(e)),
  });

  const archivar = useMutation({
    mutationFn: (activo: boolean) =>
      api<Cliente>(`/api/clientes/${cliente!.id}/`, {
        method: "PATCH", body: { activo },
        mensaje: activo ? "Cliente reactivado" : "Cliente archivado: ya no aparece en las listas",
      }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["clientes"] }); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const eliminar = useMutation({
    mutationFn: () => api(`/api/clientes/${cliente!.id}/`, { method: "DELETE", mensaje: "Cliente eliminado" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["clientes"] }); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const sinReservas = (cliente?.reservas_total ?? 0) === 0;

  const historial = useQuery({
    queryKey: ["reservas-cliente", cliente?.id],
    queryFn: () => api<Page<Reserva>>("/api/reservas/", { query: { cliente: cliente!.id } }),
    enabled: !!cliente,
  });

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    guardar.mutate();
  };

  return (
    <Modal title={cliente ? "Cliente" : "Nuevo cliente"} onClose={onClose} wide>
      <form onSubmit={enviar} className="space-y-4">
        {cliente && !cliente.activo && (
          <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-sm text-amber-900">Este cliente está archivado: no aparece en las listas. Si vuelve a reservar, se reactiva solo.</p>
        )}
        <ErrorBox message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre"><input className={inputCls} value={f.nombre} onChange={set("nombre")} required /></Field>
          <Field label="Celular"><input className={inputCls} value={f.telefono} onChange={set("telefono")} inputMode="tel" required /></Field>
          <Field label="Correo"><input type="email" className={inputCls} value={f.email} onChange={set("email")} /></Field>
          <Field label="CI / documento"><input className={inputCls} value={f.documento} onChange={set("documento")} /></Field>
        </div>
        <Field label="Notas internas"><textarea className={inputCls} rows={2} value={f.notas} onChange={set("notas")} /></Field>
        <div className="flex flex-wrap justify-between gap-2">
          {cliente ? (
            <div className="flex flex-wrap gap-2">
              <a href={`https://wa.me/${cliente.telefono}`} target="_blank" rel="noreferrer"
                 className="inline-flex items-center rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm transition hover:bg-slate-50">
                Abrir WhatsApp
              </a>
              {cliente.activo ? (
                <Button variant="secondary" loading={archivar.isPending}
                        onClick={() => confirmar(`¿Archivar a «${cliente.nombre}»?`, { mensaje: "Dejará de aparecer en las listas, pero conserva su historial. Si vuelve a reservar, se reactiva solo.", confirmar: "Archivar", peligro: false }).then((ok) => ok && archivar.mutate(false))}>
                  Archivar
                </Button>
              ) : (
                <Button variant="secondary" loading={archivar.isPending} onClick={() => archivar.mutate(true)}>Reactivar</Button>
              )}
              {sinReservas && (
                <Button variant="ghost" className="text-red-600 hover:!bg-red-50" loading={eliminar.isPending}
                        onClick={() => confirmar(`¿Eliminar a «${cliente.nombre}»?`, { mensaje: "No tiene reservas, así que se borra por completo. No se puede deshacer.", confirmar: "Eliminar" }).then((ok) => ok && eliminar.mutate())}>
                  Eliminar
                </Button>
              )}
            </div>
          ) : <span />}
          <div className="flex gap-2">
            <Button variant="secondary" onClick={onClose}>Cerrar</Button>
            <Button type="submit" disabled={guardar.isPending}>{guardar.isPending ? "Guardando…" : "Guardar"}</Button>
          </div>
        </div>
      </form>

      {cliente && (
        <div className="mt-6">
          <h3 className="mb-2 text-sm font-semibold text-slate-700">Historial de reservas</h3>
          {historial.isLoading ? <Loading /> : historial.data?.results.length ? (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 text-sm">
              {historial.data.results.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                  <span>{fechaHora(r.inicio)} · {r.cancha_nombre} · {bs(r.precio_total)}</span>
                  <EstadoBadge estado={r.estado} texto={r.estado_display} />
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">Sin reservas todavía.</p>}
        </div>
      )}
    </Modal>
  );
}

export default function Clientes() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [sel, setSel] = useState<Cliente | "nuevo" | null>(null);
  const [estado, setEstado] = useState<"activos" | "archivados">("activos");
  const { data, isLoading } = useQuery({
    queryKey: ["clientes", q, page, estado],
    queryFn: () => api<Page<Cliente>>("/api/clientes/", { query: { q, page, estado } }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader title="Clientes" subtitle="Se registran solos cuando reservan, o puedes agregarlos tú."
                  actions={
                    <>
            <div className="inline-flex shrink-0 rounded-xl border border-slate-200 bg-white p-1 shadow-sm" role="tablist" aria-label="Estado del cliente">
              {([["activos", "Activos"], ["archivados", "Archivados"]] as const).map(([k, l]) => (
                <button key={k} type="button" role="tab" aria-selected={estado === k} onClick={() => { setEstado(k); setPage(1); }}
                        className={`rounded-lg px-3.5 py-1.5 text-sm font-semibold transition ${estado === k ? "bg-emerald-600 text-white shadow" : "text-slate-600 hover:bg-slate-100"}`}>
                  {l}
                </button>
              ))}
            </div>
                      <Button onClick={() => setSel("nuevo")}>+ Nuevo cliente</Button>
                    </>
                  } />
      <div className="mb-4">
        <input className={`${inputCls} w-full`} placeholder="Buscar por nombre, celular o CI" value={q}
               onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Buscar cliente" />
      </div>
      {isLoading ? <Loading /> : !data || data.results.length === 0 ? (
        <Card><Empty icon="users">{estado === "archivados" ? "No hay clientes archivados." : "No se encontraron clientes."}</Empty></Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr><th className="px-4 py-3">Nombre</th><th className="px-4 py-3">Celular</th><th className="px-4 py-3">Correo</th>
                <th className="px-4 py-3 text-right">Reservas</th><th className="px-4 py-3">Última</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.results.map((c) => (
                <tr key={c.id} onClick={() => setSel(c)} className="cursor-pointer hover:bg-slate-50">
                  <td className="px-4 py-3 font-medium">{c.nombre}</td>
                  <td className="px-4 py-3">{c.telefono}</td>
                  <td className="px-4 py-3 text-slate-500">{c.email || "—"}</td>
                  <td className="px-4 py-3 text-right">{c.reservas_count ?? 0}</td>
                  <td className="px-4 py-3 text-slate-500">{c.ultima_reserva ? fechaHora(c.ultima_reserva) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
      {data && <Pager page={page} count={data.count} onPage={setPage} />}
      {sel && <ClienteModal key={sel === "nuevo" ? "n" : sel.id} cliente={sel === "nuevo" ? null : sel} onClose={() => setSel(null)} />}
    </>
  );
}
