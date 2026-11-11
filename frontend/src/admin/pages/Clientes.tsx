import { FormEvent, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage, Page } from "../../lib/api";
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
            <a href={`https://wa.me/${cliente.telefono}`} target="_blank" rel="noreferrer"
               className="inline-flex items-center rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Abrir WhatsApp
            </a>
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
  const { data, isLoading } = useQuery({
    queryKey: ["clientes", q, page],
    queryFn: () => api<Page<Cliente>>("/api/clientes/", { query: { q, page } }),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader title="Clientes" subtitle="Se registran solos cuando reservan, o puedes agregarlos tú."
                  actions={<Button onClick={() => setSel("nuevo")}>+ Nuevo cliente</Button>} />
      <input className={`${inputCls} mb-4 max-w-md`} placeholder="Buscar por nombre, celular o CI" value={q}
             onChange={(e) => { setQ(e.target.value); setPage(1); }} aria-label="Buscar cliente" />
      {isLoading ? <Loading /> : !data || data.results.length === 0 ? (
        <Card><Empty>No se encontraron clientes.</Empty></Card>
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
