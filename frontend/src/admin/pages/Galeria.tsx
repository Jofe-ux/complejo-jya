import { ChangeEvent, useRef, useState } from "react";
import { confirmar } from "../../lib/confirmar";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { Button, Card, Empty, ErrorBox, Loading, PageHeader, inputCls } from "../ui";

type Foto = { id: number; imagen: string; pie: string; orden: number; visible: boolean };
const MAX_MB = 8;

function Tarjeta({ f, i, total, onMover }: { f: Foto; i: number; total: number; onMover: (de: number, a: number) => void }) {
  const qc = useQueryClient();
  const [pie, setPie] = useState(f.pie);
  const [error, setError] = useState("");
  const refrescar = () => { qc.invalidateQueries({ queryKey: ["galeria"] }); qc.invalidateQueries({ queryKey: ["pub", "galeria"] }); };
  const cambiar = useMutation({
    mutationFn: (body: Partial<Foto>) => api(`/api/galeria/${f.id}/`, { method: "PATCH", body }),
    onSuccess: refrescar, onError: (e) => setError(errorMessage(e)),
  });
  const borrar = useMutation({
    mutationFn: () => api(`/api/galeria/${f.id}/`, { method: "DELETE" }),
    onSuccess: refrescar, onError: (e) => setError(errorMessage(e)),
  });
  return (
    <Card className={`overflow-hidden ${f.visible ? "" : "opacity-70"}`}>
      <img src={f.imagen} alt={f.pie || "Foto de la galería"} loading="lazy" className="h-40 w-full object-cover" />
      <div className="space-y-2 p-3">
        <input className={inputCls} value={pie} maxLength={160} placeholder="Descripción (opcional)" aria-label="Descripción de la foto"
               onChange={(e) => setPie(e.target.value)} onBlur={() => pie !== f.pie && cambiar.mutate({ pie })} />
        <ErrorBox message={error} />
        <div className="flex items-center justify-between gap-1">
          <div className="flex gap-1">
            <Button variant="secondary" className="!px-2.5" aria-label="Mover antes" disabled={i === 0} onClick={() => onMover(i, i - 1)}>←</Button>
            <Button variant="secondary" className="!px-2.5" aria-label="Mover después" disabled={i === total - 1} onClick={() => onMover(i, i + 1)}>→</Button>
          </div>
          <label className="flex items-center gap-1.5 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={f.visible} onChange={(e) => cambiar.mutate({ visible: e.target.checked })} />Visible</label>
          <Button variant="ghost" className="!px-2.5 text-red-600" onClick={() => confirmar("¿Eliminar esta foto?", { confirmar: "Eliminar" }).then((ok) => ok && borrar.mutate())}>Eliminar</Button>
        </div>
      </div>
    </Card>
  );
}

export default function Galeria() {
  const qc = useQueryClient();
  const entrada = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const [subiendo, setSubiendo] = useState<string>("");
  const { data, isLoading } = useQuery({ queryKey: ["galeria"], queryFn: () => api<Foto[]>("/api/galeria/") });
  const refrescar = () => { qc.invalidateQueries({ queryKey: ["galeria"] }); qc.invalidateQueries({ queryKey: ["pub", "galeria"] }); };

  const ordenar = useMutation({
    mutationFn: (ids: number[]) => api<Foto[]>("/api/galeria/ordenar/", { method: "POST", body: { ids } }),
    onSuccess: (n) => { qc.setQueryData(["galeria"], n); qc.invalidateQueries({ queryKey: ["pub", "galeria"] }); },
    onError: (e) => setError(errorMessage(e)),
  });

  const mover = (de: number, a: number) => {
    const ids = (data ?? []).map((f) => f.id);
    ids.splice(a, 0, ids.splice(de, 1)[0]);
    ordenar.mutate(ids);
  };

  const subir = async (e: ChangeEvent<HTMLInputElement>) => {
    const archivos = Array.from(e.target.files ?? []);
    e.target.value = "";
    setError("");
    const fallos: string[] = [];
    for (const [n, f] of archivos.entries()) {
      setSubiendo(`Subiendo ${n + 1} de ${archivos.length}…`);
      if (!f.type.startsWith("image/")) { fallos.push(`${f.name}: no es una imagen.`); continue; }
      if (f.size > MAX_MB * 1024 * 1024) { fallos.push(`${f.name}: pesa más de ${MAX_MB} MB.`); continue; }
      const fd = new FormData();
      fd.append("imagen", f);
      try { await api("/api/galeria/", { method: "POST", body: fd }); } catch (err) { fallos.push(`${f.name}: ${errorMessage(err)}`); }
    }
    setSubiendo("");
    if (fallos.length) setError(fallos.join(" "));
    refrescar();
  };

  return (
    <>
      <PageHeader title="Galería" subtitle="Fotos del complejo que se muestran en el sitio. Ordénalas con las flechas."
                  actions={<>
                    <input ref={entrada} type="file" accept="image/*" multiple className="sr-only" onChange={subir} aria-label="Elegir fotos" />
                    <Button disabled={!!subiendo} onClick={() => entrada.current?.click()}>{subiendo || "+ Subir fotos"}</Button>
                  </>} />
      <ErrorBox message={error} />
      {isLoading ? <Loading /> : !data || data.length === 0 ? (
        <Card><Empty>Aún no hay fotos. Sube las primeras (máximo {MAX_MB} MB cada una).</Empty></Card>
      ) : (
        <div className="mt-4 grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-3">
          {data.map((f, i) => <Tarjeta key={f.id} f={f} i={i} total={data.length} onMover={mover} />)}
        </div>
      )}
    </>
  );
}
