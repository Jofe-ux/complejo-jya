import { FormEvent, useRef, useState } from "react";
import { confirmar } from "../../lib/confirmar";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { fechaHora } from "../../lib/fecha";
import { Texto } from "../../lib/texto";
import { Button, Card, Empty, ErrorBox, Field, inputCls, Loading, Modal, PageHeader } from "../ui";

type Pagina = { id: number; titulo: string; slug: string; contenido: string; visible: boolean; en_menu: boolean; orden: number; actualizado: string };

const slugDe = (t: string) =>
  t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80);

const EJEMPLO = `## Normas del complejo

- Llega 10 minutos antes de tu horario.
- Usa calzado deportivo adecuado.
- **No** se permite el ingreso de vidrio.

Más información por [WhatsApp](https://wa.me/59170000000).`;

function Editor({ pagina, onClose }: { pagina: Pagina | null; onClose: () => void }) {
  const qc = useQueryClient();
  const area = useRef<HTMLTextAreaElement>(null);
  const [titulo, setTitulo] = useState(pagina?.titulo ?? "");
  const [slug, setSlug] = useState(pagina?.slug ?? "");
  const [slugManual, setSlugManual] = useState(!!pagina);
  const [contenido, setContenido] = useState(pagina?.contenido ?? "");
  const [visible, setVisible] = useState(pagina?.visible ?? true);
  const [enMenu, setEnMenu] = useState(pagina?.en_menu ?? false);
  const [orden, setOrden] = useState(pagina?.orden ?? 0);
  const [error, setError] = useState("");

  const guardar = useMutation({
    mutationFn: () => {
      const body = { titulo, slug: slug || slugDe(titulo), contenido, visible, en_menu: enMenu, orden };
      return pagina ? api(`/api/paginas/${pagina.id}/`, { method: "PATCH", body }) : api("/api/paginas/", { method: "POST", body });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["paginas"] }); qc.invalidateQueries({ queryKey: ["pub", "paginas"] }); onClose(); },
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

  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); guardar.mutate(); };
  const barra: [string, string, () => void][] = [
    ["Título", "Título de sección", () => insertar("## ", "", true)],
    ["B", "Negrita", () => insertar("**", "**")],
    ["I", "Cursiva", () => insertar("*", "*")],
    ["• Lista", "Lista con viñetas", () => insertar("- ", "", true)],
    ["1. Lista", "Lista numerada", () => insertar("1. ", "", true)],
    ["Enlace", "Enlace", () => insertar("[", "](https://)")],
  ];

  return (
    <Modal title={pagina ? "Editar página" : "Nueva página"} onClose={onClose} wide>
      <form onSubmit={enviar} className="space-y-4">
        <ErrorBox message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Título">
            <input className={inputCls} value={titulo} required maxLength={120}
                   onChange={(e) => { setTitulo(e.target.value); if (!slugManual) setSlug(slugDe(e.target.value)); }} />
          </Field>
          <Field label="Dirección en el sitio" hint={`Se verá como /p/${slug || "…"}`}>
            <input className={inputCls} value={slug} maxLength={80} onChange={(e) => { setSlugManual(true); setSlug(slugDe(e.target.value)); }} />
          </Field>
        </div>

        <div>
          <div className="mb-1 flex flex-wrap items-center gap-1" role="toolbar" aria-label="Formato">
            {barra.map(([t, d, fn]) => (
              <button key={t} type="button" title={d} aria-label={d} onClick={fn}
                      className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-sm font-medium text-slate-700 hover:bg-slate-50">{t}</button>
            ))}
            {!contenido && <button type="button" onClick={() => setContenido(EJEMPLO)} className="ml-auto text-xs text-emerald-700 underline">Usar un ejemplo</button>}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <label className="mb-1 block text-sm font-medium text-slate-700" htmlFor="contenido-pagina">Contenido</label>
              <textarea id="contenido-pagina" ref={area} className={`${inputCls} min-h-[280px] font-mono text-[13px]`} value={contenido} maxLength={20000}
                        onChange={(e) => setContenido(e.target.value)} />
            </div>
            <div>
              <p className="mb-1 text-sm font-medium text-slate-700">Así se verá</p>
              <div className="min-h-[280px] overflow-auto rounded-lg border border-slate-200 bg-white p-4 text-sm">
                {contenido.trim() ? <Texto>{contenido}</Texto> : <p className="text-slate-400">La vista previa aparece aquí.</p>}
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={visible} onChange={(e) => setVisible(e.target.checked)} />Visible en el sitio</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={enMenu} onChange={(e) => setEnMenu(e.target.checked)} />Mostrar en el menú</label>
          <label className="flex items-center gap-2 text-sm">Orden <input type="number" min={0} className={`${inputCls} !w-20`} value={orden} onChange={(e) => setOrden(Number(e.target.value))} /></label>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="secondary" onClick={onClose}>Cancelar</Button>
          <Button type="submit" disabled={guardar.isPending}>{guardar.isPending ? "Guardando…" : "Guardar página"}</Button>
        </div>
      </form>
    </Modal>
  );
}

export default function Paginas() {
  const qc = useQueryClient();
  const [sel, setSel] = useState<Pagina | "nueva" | null>(null);
  const [error, setError] = useState("");
  const { data, isLoading } = useQuery({ queryKey: ["paginas"], queryFn: () => api<Pagina[]>("/api/paginas/") });
  const borrar = useMutation({
    mutationFn: (p: Pagina) => api(`/api/paginas/${p.id}/`, { method: "DELETE" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["paginas"] }); qc.invalidateQueries({ queryKey: ["pub", "paginas"] }); },
    onError: (e) => setError(errorMessage(e)),
  });

  return (
    <>
      <PageHeader title="Páginas" subtitle="Normas, torneos, preguntas frecuentes… crea páginas informativas para tu sitio."
                  actions={<Button onClick={() => setSel("nueva")}>+ Nueva página</Button>} />
      <ErrorBox message={error} />
      {isLoading ? <Loading /> : !data || data.length === 0 ? (
        <Card><Empty>Aún no hay páginas. Crea la primera (por ejemplo, «Normas del complejo»).</Empty></Card>
      ) : (
        <Card>
          <ul className="divide-y divide-slate-100">
            {data.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    {p.titulo}
                    <span className={`rounded-full px-2 py-0.5 text-xs ${p.visible ? "bg-emerald-100 text-emerald-900" : "bg-slate-200 text-slate-700"}`}>{p.visible ? "Visible" : "Borrador"}</span>
                    {p.en_menu && <span className="rounded-full bg-sky-100 px-2 py-0.5 text-xs text-sky-900">En el menú</span>}
                  </p>
                  <p className="text-sm text-slate-500">/p/{p.slug} · editada {fechaHora(p.actualizado)}</p>
                </div>
                <div className="flex gap-1">
                  {p.visible && <a href={`/p/${p.slug}`} target="_blank" rel="noreferrer" className="rounded-lg px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">Ver</a>}
                  <Button variant="secondary" onClick={() => setSel(p)}>Editar</Button>
                  <Button variant="ghost" className="text-red-600" onClick={() => confirmar(`¿Eliminar la página «${p.titulo}»?`, { confirmar: "Eliminar" }).then((ok) => ok && borrar.mutate(p))}>Eliminar</Button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {sel && <Editor key={sel === "nueva" ? "n" : sel.id} pagina={sel === "nueva" ? null : sel} onClose={() => setSel(null)} />}
    </>
  );
}
