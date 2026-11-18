import { FormEvent, useState } from "react";
import { toast } from "../lib/toast";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "../lib/api";
import { pub, useResenasPub, usePagina } from "./datos";
import { Aviso, Boton, Campo, campo, Cargando, Estrellas, Seccion, Sombra } from "./ui";

function Formulario() {
  const [params] = useSearchParams();
  const qc = useQueryClient();
  const [codigo, setCodigo] = useState(params.get("codigo") ?? "");
  const [telefono, setTelefono] = useState("");
  const [nota, setNota] = useState(0);
  const [comentario, setComentario] = useState("");
  const [error, setError] = useState("");
  const [listo, setListo] = useState("");

  const enviar = useMutation({
    mutationFn: () => pub<{ detail: string }>("/api/public/resenas/", {
      method: "POST", body: { codigo: codigo.trim().toUpperCase(), telefono, calificacion: nota, comentario },
    }),
    onSuccess: (r) => { toast.ok("¡Gracias por tu reseña!"); setListo(r.detail); qc.invalidateQueries({ queryKey: ["pub", "resenas"] }); },
    onError: (e) => { setError(errorMessage(e)); toast.error(errorMessage(e)); },
  });

  if (listo) return <Aviso tipo="ok">{listo}</Aviso>;

  const enviarForm = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (nota < 1) return setError("Elige cuántas estrellas das.");
    enviar.mutate();
  };

  return (
    <form onSubmit={enviarForm} className="space-y-5" noValidate>
      {error && <Aviso tipo="error">{error}</Aviso>}
      <div className="grid grid-cols-2 gap-3 sm:gap-5">
        <Campo etiqueta="Código de tu reserva"><input className={`${campo} font-mono uppercase`} value={codigo} onChange={(e) => setCodigo(e.target.value)} placeholder="JYA-XXXXXX" required /></Campo>
        <Campo etiqueta="Tu celular"><input className={campo} value={telefono} onChange={(e) => setTelefono(e.target.value)} inputMode="tel" required /></Campo>
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium text-slate-700">Tu calificación</legend>
        <div className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" onClick={() => setNota(n)} aria-label={`${n} ${n === 1 ? "estrella" : "estrellas"}`} aria-pressed={nota === n}
                    className={`text-4xl leading-none transition ${n <= nota ? "text-amber-500" : "text-slate-300 hover:text-amber-300"}`}>★</button>
          ))}
        </div>
      </fieldset>
      <Campo etiqueta="Cuéntanos tu experiencia (opcional)" ayuda={`${comentario.length}/600`}>
        <textarea className={campo} rows={4} maxLength={600} value={comentario} onChange={(e) => setComentario(e.target.value)} />
      </Campo>
      <Boton type="submit" disabled={enviar.isPending}>{enviar.isPending ? "Enviando…" : "Enviar reseña"}</Boton>
      <p className="text-xs text-slate-500">Solo pueden opinar quienes ya jugaron su reserva. Revisamos cada reseña antes de publicarla.</p>
    </form>
  );
}

export default function ResenasPage() {
  usePagina("Reseñas", { descripcion: "Opiniones de quienes ya jugaron en nuestras canchas." });
  const { data, isLoading } = useResenasPub();
  return (
    <Seccion className="max-w-3xl">
      <h1 className="text-2xl font-bold sm:text-3xl">Reseñas</h1>
      {data && data.total > 0 && data.promedio && (
        <p className="mt-2 flex items-center gap-2 text-slate-600"><Estrellas valor={data.promedio} tam="text-2xl" /> <strong>{data.promedio}</strong> de 5 · {data.total} {data.total === 1 ? "opinión" : "opiniones"}</p>
      )}
      <div className="mt-8 space-y-4">
        {isLoading ? <Cargando /> : data && data.resenas.length > 0 ? data.resenas.map((r, i) => (
          <Sombra key={i} className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{r.autor}{r.cancha && <span className="font-normal text-slate-500"> · {r.cancha}</span>}</p>
              <Estrellas valor={r.calificacion} />
            </div>
            {r.comentario && <p className="mt-2 text-slate-700">{r.comentario}</p>}
            {r.respuesta && <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900"><strong>Respuesta del complejo:</strong> {r.respuesta}</p>}
          </Sombra>
        )) : <p className="text-slate-500">Aún no hay reseñas. ¡Sé el primero en opinar!</p>}
      </div>
      <Sombra className="mt-10 p-6">
        <h2 className="mb-4 text-xl font-bold">Deja tu reseña</h2>
        <Formulario />
      </Sombra>
    </Seccion>
  );
}
