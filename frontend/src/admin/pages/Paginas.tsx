import { FormEvent, useEffect, useRef, useState } from "react";
import { confirmar } from "../../lib/confirmar";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { fechaHora } from "../../lib/fecha";
import { Texto } from "../../lib/texto";
import { Button, Card, ErrorBox, Field, inputCls, Loading, Modal, PageHeader } from "../ui";

type Pagina = {
  id: number; clave: string; titulo: string; slug: string; contenido: string; visible: boolean;
  en_menu: boolean; orden: number; actualizado: string;
};
type TipoAviso = "info" | "alerta" | "exito";
type Aviso = { aviso_activo: boolean; aviso_tipo: TipoAviso; aviso_texto: string };

const ESTILO_AVISO: Record<TipoAviso, string> = {
  info: "bg-sky-50 text-sky-900 border-sky-200",
  alerta: "bg-amber-50 text-amber-900 border-amber-300",
  exito: "bg-emerald-50 text-emerald-900 border-emerald-200",
};
const TIPOS: [TipoAviso, string][] = [["info", "Informativo"], ["alerta", "Importante"], ["exito", "Buena noticia"]];

const DESCRIPCIONES: Record<string, string> = {
  terminos: "Lo que el cliente acepta al reservar: pagos, uso de las canchas, responsabilidades.",
  cancelaciones: "Cuándo se puede cancelar o reprogramar y qué pasa con el adelanto.",
  normas: "Reglas de convivencia y uso de las instalaciones.",
  privacidad: "Qué datos del cliente se guardan y para qué.",
};

/** Aviso destacado que aparece arriba en todo el sitio público. */
function AvisoCard() {
  const qc = useQueryClient();
  const { data } = useQuery({ queryKey: ["config"], queryFn: () => api<Aviso>("/api/configuracion/") });
  const [f, setF] = useState<Aviso>({ aviso_activo: false, aviso_tipo: "info", aviso_texto: "" });
  const [error, setError] = useState("");
  const [guardado, setGuardado] = useState(false);
  useEffect(() => {
    if (data) setF({ aviso_activo: data.aviso_activo, aviso_tipo: data.aviso_tipo, aviso_texto: data.aviso_texto });
  }, [data]);

  const guardar = useMutation({
    mutationFn: () => api("/api/configuracion/", { method: "PATCH", body: f }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["config"] });
      qc.invalidateQueries({ queryKey: ["pub", "complejo"] });
      setGuardado(true);
      setTimeout(() => setGuardado(false), 2500);
    },
    onError: (e) => setError(errorMessage(e)),
  });
  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); guardar.mutate(); };

  return (
    <Card className="mb-6 p-4 sm:p-5">
      <form onSubmit={enviar} className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900">Aviso del sitio</h2>
            <p className="text-sm text-slate-500">Una franja destacada arriba de toda la página: feriados, horarios especiales, promociones…</p>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium">
            <input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={f.aviso_activo} onChange={(e) => setF({ ...f, aviso_activo: e.target.checked })} />
            Mostrar en el sitio
          </label>
        </div>
        <ErrorBox message={error} />
        <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
          <Field label="Texto del aviso" hint={`${f.aviso_texto.length}/300`}>
            <input className={inputCls} value={f.aviso_texto} maxLength={300} placeholder="Ej.: Este lunes por feriado abrimos desde las 10:00."
                   onChange={(e) => setF({ ...f, aviso_texto: e.target.value })} />
          </Field>
          <Field label="Tipo">
            <select className={inputCls} value={f.aviso_tipo} onChange={(e) => setF({ ...f, aviso_tipo: e.target.value as TipoAviso })}>
              {TIPOS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
            </select>
          </Field>
        </div>
        {f.aviso_texto.trim() && (
          <div className={`rounded-xl border px-4 py-2.5 text-center text-sm font-medium ${ESTILO_AVISO[f.aviso_tipo]} ${f.aviso_activo ? "" : "opacity-50"}`}>
            {f.aviso_texto}
            {!f.aviso_activo && <span className="ml-2 text-xs font-normal">(vista previa, no se muestra)</span>}
          </div>
        )}
        <div className="flex items-center justify-end gap-3">
          {guardado && <span className="text-sm font-medium text-emerald-700">✓ Guardado</span>}
          <Button type="submit" loading={guardar.isPending}>Guardar aviso</Button>
        </div>
      </form>
    </Card>
  );
}

function Editor({ pagina, onClose }: { pagina: Pagina; onClose: () => void }) {
  const qc = useQueryClient();
  const area = useRef<HTMLTextAreaElement>(null);
  const [contenido, setContenido] = useState(pagina.contenido);
  const [visible, setVisible] = useState(pagina.visible);
  const [error, setError] = useState("");

  const refrescar = () => {
    qc.invalidateQueries({ queryKey: ["paginas"] });
    qc.invalidateQueries({ queryKey: ["pub", "paginas"] });
    qc.invalidateQueries({ queryKey: ["pub", "pagina"] });
  };
  const guardar = useMutation({
    mutationFn: () => api(`/api/paginas/${pagina.id}/`, { method: "PATCH", body: { contenido, visible } }),
    onSuccess: () => { refrescar(); onClose(); },
    onError: (e) => setError(errorMessage(e)),
  });
  const restaurar = useMutation({
    mutationFn: () => api<Pagina>(`/api/paginas/${pagina.id}/restaurar/`, { method: "POST" }),
    onSuccess: (p) => { setContenido(p.contenido); refrescar(); },
    onError: (e) => setError(errorMessage(e)),
  });

  /** Inserta formato alrededor de lo seleccionado (o al inicio de la línea para títulos y listas). */
  const insertar = (antes: string, despues = "", linea = false) => {
    const t = area.current;
    if (!t) return;
    const { selectionStart: a, selectionEnd: b, value } = t;
    let nuevo: string, cursor: number;
    if (linea) {
      const ini = value.lastIndexOf("\n", a - 1) + 1;
      nuevo = value.slice(0, ini) + antes + value.slice(ini);
      cursor = b + antes.length;
    } else {
      const sel = value.slice(a, b) || "texto";
      nuevo = value.slice(0, a) + antes + sel + despues + value.slice(b);
      cursor = a + antes.length + sel.length + despues.length;
    }
    setContenido(nuevo);
    requestAnimationFrame(() => { t.focus(); t.setSelectionRange(cursor, cursor); });
  };
  const barra: [string, string, () => void][] = [
    ["Título", "Título de sección", () => insertar("## ", "", true)],
    ["B", "Negrita", () => insertar("**", "**")],
    ["I", "Cursiva", () => insertar("*", "*")],
    ["• Lista", "Lista con viñetas", () => insertar("- ", "", true)],
    ["1. Lista", "Lista numerada", () => insertar("1. ", "", true)],
    ["Enlace", "Enlace", () => insertar("[", "](https://)")],
  ];
  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); guardar.mutate(); };

  return (
    <Modal title={pagina.titulo} onClose={onClose} wide>
      <form onSubmit={enviar} className="space-y-4">
        <ErrorBox message={error} />
        <div>
          <div className="mb-1 flex flex-wrap items-center gap-1" role="toolbar" aria-label="Formato">
            {barra.map(([t, d, fn]) => (
              <button key={t} type="button" title={d} aria-label={d} onClick={fn}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50">{t}</button>
            ))}
            {pagina.clave && (
              <button type="button" disabled={restaurar.isPending}
                      onClick={() => confirmar("Se reemplazará el texto actual por el original. ¿Continuar?", { confirmar: "Restaurar" }).then((ok) => ok && restaurar.mutate())}
                      className="ml-auto text-xs text-emerald-700 underline disabled:opacity-50">Restaurar texto original</button>
            )}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="contenido-pagina">Contenido</label>
              <textarea id="contenido-pagina" ref={area} className={`${inputCls} min-h-[320px] font-mono text-[13px]`} value={contenido} maxLength={20000}
                        onChange={(e) => setContenido(e.target.value)} />
            </div>
            <div className="min-w-0">
              <p className="mb-1 text-sm font-medium text-slate-700">Así se verá</p>
              <div className="min-h-[320px] max-h-[460px] overflow-auto rounded-lg border border-slate-200 bg-white p-4 text-sm">
                {contenido.trim() ? <Texto>{contenido}</Texto> : <p className="text-slate-400">La vista previa aparece aquí.</p>}
              </div>
            </div>
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={visible} onChange={(e) => setVisible(e.target.checked)} />
          Visible en el sitio (aparece en el pie de página)
        </label>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={guardar.isPending}>Guardar cambios</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Paginas() {
  const qc = useQueryClient();
  const [sel, setSel] = useState<Pagina | null>(null);
  const [error, setError] = useState("");
  const { data, isLoading } = useQuery({ queryKey: ["paginas"], queryFn: () => api<Pagina[]>("/api/paginas/") });
  const borrar = useMutation({
    mutationFn: (p: Pagina) => api(`/api/paginas/${p.id}/`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["paginas"] }); qc.invalidateQueries({ queryKey: ["pub", "paginas"] }); },
    onError: (e) => setError(errorMessage(e)),
  });
  const sistema = (data ?? []).filter((p) => p.clave);
  const otras = (data ?? []).filter((p) => !p.clave); // páginas creadas con la versión anterior del panel

  const Fila = ({ p }: { p: Pagina }) => (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-2 font-semibold">
          {p.titulo}
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${p.visible ? "bg-emerald-100 text-emerald-900" : "bg-slate-200 text-slate-700"}`}>{p.visible ? "Visible" : "Oculta"}</span>
        </p>
        <p className="text-sm text-slate-500">{DESCRIPCIONES[p.clave] ?? `/p/${p.slug}`}</p>
        <p className="text-xs text-slate-400">Editada {fechaHora(p.actualizado)}</p>
      </div>
      <div className="flex gap-1">
        {p.visible && <a href={`/p/${p.slug}`} target="_blank" rel="noreferrer" className="rounded-lg px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Ver</a>}
        <Button variant="secondary" onClick={() => setSel(p)}>Editar</Button>
        {!p.clave && <Button variant="ghost" className="text-red-600" onClick={() => confirmar(`¿Eliminar la página «${p.titulo}»?`, { confirmar: "Eliminar" }).then((ok) => ok && borrar.mutate(p))}>Eliminar</Button>}
      </div>
    </li>
  );

  return (
    <>
      <PageHeader title="Páginas y avisos" subtitle="El aviso del sitio y los documentos legales que ven tus clientes. Ya vienen listos: solo ajusta lo que necesites." />
      <ErrorBox message={error} />
      <AvisoCard />
      <h2 className="mb-2 text-base font-bold text-slate-900">Documentos del sitio</h2>
      {isLoading ? <Loading /> : (
        <Card>
          <ul className="divide-y divide-slate-100">{sistema.map((p) => <Fila key={p.id} p={p} />)}</ul>
        </Card>
      )}
      {otras.length > 0 && (
        <>
          <h2 className="mb-2 mt-6 text-base font-bold text-slate-900">Otras páginas</h2>
          <Card><ul className="divide-y divide-slate-100">{otras.map((p) => <Fila key={p.id} p={p} />)}</ul></Card>
        </>
      )}
      {sel && <Editor key={sel.id} pagina={sel} onClose={() => setSel(null)} />}
    </>
  );
}
