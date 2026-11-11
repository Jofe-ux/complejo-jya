import { FormEvent, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../lib/api";
import type { MetodoPago } from "../lib/types";
import { Button, Card, ErrorBox, Field, ImagenField, inputCls, Loading } from "./ui";

function Metodo({ m }: { m: MetodoPago }) {
  const qc = useQueryClient();
  const [f, setF] = useState({
    activo: m.activo, titulo: m.titulo, instrucciones: m.instrucciones,
    banco: m.banco, titular: m.titular, numero_cuenta: m.numero_cuenta,
  });
  const [qr, setQr] = useState<File | null>(null);
  const [quitarQr, setQuitarQr] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setOk(false); setF({ ...f, [k]: e.target.value }); };

  const guardar = useMutation({
    mutationFn: () => {
      if (qr) {
        const fd = new FormData();
        for (const [k, v] of Object.entries(f)) fd.append(k, String(v));
        fd.append("imagen_qr", qr);
        return api<MetodoPago>(`/api/metodos-pago/${m.id}/`, { method: "PATCH", body: fd });
      }
      return api<MetodoPago>(`/api/metodos-pago/${m.id}/`, { method: "PATCH", body: quitarQr ? { ...f, quitar_imagen_qr: true } : f });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["metodos-pago"] }); setQr(null); setQuitarQr(false); setOk(true); setError(""); },
    onError: (e) => { setError(errorMessage(e)); setOk(false); },
  });

  const enviar = (e: FormEvent) => { e.preventDefault(); guardar.mutate(); };
  const usaQr = m.tipo === "qr"; // la transferencia solo usa banco, titular y número de cuenta

  return (
    <Card className="p-5">
      <form onSubmit={enviar} className="space-y-4">
        <div className="flex items-center justify-between gap-3">
          <h3 className="font-semibold">{m.tipo_display}</h3>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={f.activo}
                   onChange={(e) => { setOk(false); setF({ ...f, activo: e.target.checked }); }} />
            Disponible para clientes
          </label>
        </div>
        <ErrorBox message={error} />
        {ok && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Guardado.</p>}
        <Field label="Título que verá el cliente"><input className={inputCls} value={f.titulo} onChange={set("titulo")} /></Field>
        <Field label="Instrucciones"><textarea className={inputCls} rows={3} value={f.instrucciones} onChange={set("instrucciones")} /></Field>
        {usaQr && (
          <ImagenField label="Imagen del QR" hint="Sube la captura o imagen del QR de tu banco."
                       actual={m.imagen_qr} archivo={qr} onArchivo={(x) => { setOk(false); setQr(x); }}
                       quitar={quitarQr} onQuitar={(q) => { setOk(false); setQuitarQr(q); }} alto="h-28" ancho="w-28" />
        )}
        {m.tipo === "transferencia" && (
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Banco"><input className={inputCls} value={f.banco} onChange={set("banco")} /></Field>
            <Field label="Titular"><input className={inputCls} value={f.titular} onChange={set("titular")} /></Field>
            <Field label="N.º de cuenta"><input className={inputCls} value={f.numero_cuenta} onChange={set("numero_cuenta")} /></Field>
          </div>
        )}
        <div className="flex justify-end"><Button type="submit" disabled={guardar.isPending}>{guardar.isPending ? "Guardando…" : "Guardar"}</Button></div>
      </form>
    </Card>
  );
}

export function MetodosPago() {
  const { data, isLoading } = useQuery({ queryKey: ["metodos-pago"], queryFn: () => api<MetodoPago[]>("/api/metodos-pago/") });
  return (
    <section className="mt-8">
      <h2 className="mb-1 text-lg font-semibold">Métodos de pago</h2>
      <p className="mb-4 text-sm text-slate-500">Lo que verá el cliente al pagar su adelanto. Cada método se guarda por separado.</p>
      {isLoading || !data ? <Loading /> : <div className="space-y-4">{data.map((m) => <Metodo key={m.id} m={m} />)}</div>}
    </section>
  );
}
