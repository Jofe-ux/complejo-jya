import { FormEvent, KeyboardEvent, useCallback, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { confirmar } from "../../lib/confirmar";
import { fechaHora } from "../../lib/fecha";
import { Icon } from "../../lib/iconos";
import { Texto } from "../../lib/texto";
import { Button, inputCls, Modal, Spinner } from "../ui";

type Propuesta = { token: string; descripcion: string; estado: "pendiente" | "aplicada" | "descartada"; resultado?: string; error?: string };
type Mensaje = { id?: number; role: "user" | "assistant"; content: string; propuestas?: Propuesta[]; error?: boolean; creado?: string };
type Estado = { disponible: boolean; proveedores: { id: string; nombre: string }[] };
type Resumen = { id: number; titulo: string; actualizada: string };
type Detalle = Resumen & { mensajes: Required<Pick<Mensaje, "id" | "role" | "content" | "creado">>[] & { propuestas: Propuesta[] }[] };
type Respuesta = { respuesta: string; proveedor: string; propuestas: { token: string; descripcion: string }[]; mensaje: number; conversacion: { id: number; titulo: string } };

const CLAVE_IA = "jya_ia_proveedor";
const CLAVE_CONV = "jya_ia_conversacion";
const VIGENCIA_PROPUESTA_MS = 15 * 60 * 1000;
const leer = (k: string, defecto: string) => { try { return localStorage.getItem(k) || defecto; } catch { return defecto; } };
const leerSesion = () => { try { return Number(sessionStorage.getItem(CLAVE_CONV)) || null; } catch { return null; } };
const guardarSesion = (id: number | null) => { try { if (id) sessionStorage.setItem(CLAVE_CONV, String(id)); else sessionStorage.removeItem(CLAVE_CONV); } catch { /* sin almacenamiento */ } };

const SUGERENCIAS = [
  "¿Cómo va el día de hoy?",
  "¿Qué alumnos de la escuela tienen el pago vencido?",
  "¿Qué horarios libres hay mañana en la cancha de fútbol 7?",
  "Dame una sesión de entrenamiento de 60 min para la categoría Sub-10",
  "¿Cuánto cobramos este mes entre canchas y escuela?",
  "Propón un calentamiento divertido para niños de 6 a 8 años",
];

function Renombrar({ c, onClose }: { c: Resumen; onClose: () => void }) {
  const qc = useQueryClient();
  const [t, setT] = useState(c.titulo);
  const guardar = useMutation({
    mutationFn: () => api(`/api/asistente/conversaciones/${c.id}/`, { method: "PATCH", body: { titulo: t.trim() }, mensaje: "Chat renombrado" }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["asistente", "lista"] }); onClose(); },
  });
  const enviar = (e: FormEvent) => { e.preventDefault(); if (t.trim()) guardar.mutate(); };
  return (
    <Modal title="Renombrar chat" onClose={onClose}>
      <form onSubmit={enviar} className="space-y-4">
        <input className={inputCls} value={t} onChange={(e) => setT(e.target.value)} maxLength={80} autoFocus aria-label="Título del chat" />
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button type="submit" loading={guardar.isPending} disabled={!t.trim()}>Guardar</Button></div>
      </form>
    </Modal>
  );
}

export default function Asistente() {
  const qc = useQueryClient();
  const { data: estado } = useQuery({ queryKey: ["asistente", "estado"], queryFn: () => api<Estado>("/api/asistente/estado/") });
  const [msgs, setMsgs] = useState<Mensaje[]>([]);
  const [convId, setConvId] = useState<number | null>(null);
  const [texto, setTexto] = useState("");
  const [pensando, setPensando] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [proveedor, setProveedor] = useState(() => leer(CLAVE_IA, "auto"));
  const [menu, setMenu] = useState(false);
  const [historial, setHistorial] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [q, setQ] = useState("");
  const [renombrar, setRenombrar] = useState<Resumen | null>(null);
  const fin = useRef<HTMLDivElement>(null);
  const caja = useRef<HTMLTextAreaElement>(null);

  useEffect(() => { const t = setTimeout(() => setQ(busqueda.trim()), 300); return () => clearTimeout(t); }, [busqueda]);
  const { data: lista } = useQuery({ queryKey: ["asistente", "lista", q], queryFn: () => api<Resumen[]>("/api/asistente/conversaciones/", { query: { q } }) });

  // Modelo elegido (si ya no está configurado en el servidor, se vuelve a «Automático»).
  const elegido = estado?.proveedores.find((x) => x.id === proveedor);
  const etiqueta = proveedor === "auto" || !elegido ? "Automático" : elegido.nombre;
  const elegir = (id: string) => { setProveedor(id); setMenu(false); try { localStorage.setItem(CLAVE_IA, id); } catch { /* sin almacenamiento */ } };
  useEffect(() => {
    if (!menu) return;
    const cerrar = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("keydown", cerrar);
    return () => document.removeEventListener("keydown", cerrar);
  }, [menu]);

  const nueva = useCallback(() => { setConvId(null); guardarSesion(null); setMsgs([]); setHistorial(false); caja.current?.focus(); }, []);

  const abrir = useCallback(async (id: number) => {
    setCargando(true); setHistorial(false);
    try {
      const d = await api<Detalle>(`/api/asistente/conversaciones/${id}/`, { mensaje: false });
      setConvId(id); guardarSesion(id);
      setMsgs((d.mensajes as unknown as Mensaje[]).map((m) => ({ ...m, propuestas: m.propuestas?.length ? m.propuestas : undefined })));
    } catch {
      guardarSesion(null); setConvId(null); setMsgs([]); // el chat ya no existe (borrado o vencido)
    } finally { setCargando(false); }
  }, []);

  // Al volver al módulo se retoma el último chat abierto.
  useEffect(() => { const id = leerSesion(); if (id) void abrir(id); }, [abrir]);
  useEffect(() => { fin.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, pensando]);

  const enviar = async (contenido: string) => {
    const limpio = contenido.trim();
    if (!limpio || pensando) return;
    const previo = [...msgs, { role: "user", content: limpio } as Mensaje];
    setMsgs(previo); setTexto(""); setPensando(true);
    try {
      const r = await api<Respuesta>("/api/asistente/chat/", {
        method: "POST", mensaje: false,
        body: { proveedor: elegido ? proveedor : "auto", conversacion: convId, mensajes: previo.filter((m) => !m.error).map(({ role, content }) => ({ role, content })) },
      });
      setConvId(r.conversacion.id); guardarSesion(r.conversacion.id);
      setMsgs([...previo, { id: r.mensaje, role: "assistant", content: r.respuesta, creado: new Date().toISOString(), propuestas: r.propuestas.map((p) => ({ ...p, estado: "pendiente" as const })) }]);
      qc.invalidateQueries({ queryKey: ["asistente", "lista"] });
    } catch (e) {
      setMsgs([...previo, { role: "assistant", content: errorMessage(e), error: true }]);
    } finally { setPensando(false); caja.current?.focus(); }
  };

  const decidir = async (i: number, j: number, aplicar: boolean) => {
    const m = msgs[i];
    const cambiar = (p: Partial<Propuesta>) => setMsgs((x) => x.map((y, a) => (a !== i ? y : { ...y, propuestas: y.propuestas!.map((z, b) => (b === j ? { ...z, ...p, error: undefined } : z)) })));
    if (!aplicar) {
      cambiar({ estado: "descartada" });
      if (m.id) void api("/api/asistente/descartar/", { method: "POST", body: { mensaje: m.id, indice: j }, mensaje: false }).catch(() => undefined);
      return;
    }
    try {
      const r = await api<{ resultado: string }>("/api/asistente/confirmar/", { method: "POST", mensaje: false, body: { token: m.propuestas![j].token, mensaje: m.id, indice: j } });
      cambiar({ estado: "aplicada", resultado: r.resultado });
      qc.invalidateQueries({ queryKey: ["escuela"] }); qc.invalidateQueries({ queryKey: ["config"] }); qc.invalidateQueries({ queryKey: ["pub"] });
    } catch (e) {
      setMsgs((x) => x.map((y, a) => (a !== i ? y : { ...y, propuestas: y.propuestas!.map((z, b) => (b === j ? { ...z, error: errorMessage(e) } : z)) })));
    }
  };

  const eliminar = async (c: Resumen) => {
    if (!(await confirmar(`¿Eliminar el chat «${c.titulo}»?`, { mensaje: "No se puede recuperar.", confirmar: "Eliminar", peligro: true }))) return;
    await api(`/api/asistente/conversaciones/${c.id}/`, { method: "DELETE", mensaje: "Chat eliminado" });
    qc.invalidateQueries({ queryKey: ["asistente", "lista"] });
    if (c.id === convId) nueva();
  };
  const eliminarTodo = async () => {
    if (!(await confirmar("¿Borrar todo tu historial?", { mensaje: `Se eliminarán ${lista?.length ?? 0} chats. No se puede recuperar.`, confirmar: "Borrar todo", peligro: true }))) return;
    await api("/api/asistente/conversaciones/", { method: "DELETE", mensaje: "Historial borrado" });
    qc.invalidateQueries({ queryKey: ["asistente", "lista"] });
    nueva();
  };

  const alEnviar = (e: FormEvent) => { e.preventDefault(); void enviar(texto); };
  const alTeclear = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void enviar(texto); } };
  const sinIA = estado ? !estado.disponible : false;

  const panelHistorial = (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-2 border-b border-slate-100 p-3">
        <Button onClick={nueva} className="w-full !py-2"><Icon name="plus" className="h-4 w-4" />Nueva conversación</Button>
        <div className="relative">
          <Icon name="busqueda" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className={`${inputCls} !py-2 pl-9`} value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar en tus chats…" aria-label="Buscar en tus chats" />
        </div>
      </div>
      <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2" aria-label="Historial de chats">
        {!lista ? <li className="p-3"><div className="skeleton h-10" /></li> : lista.length === 0 ? (
          <li className="px-3 py-8 text-center text-sm text-slate-400">{q ? "No hay chats con ese texto." : "Aquí aparecerán tus conversaciones."}</li>
        ) : lista.map((c) => (
          <li key={c.id} className={`group relative rounded-xl transition-colors ${c.id === convId ? "bg-emerald-50 ring-1 ring-emerald-200" : "hover:bg-slate-100"}`}>
            <button type="button" onClick={() => void abrir(c.id)} className="block w-full min-w-0 rounded-xl px-3 py-2 pr-16 text-left">
              <span className={`block truncate text-sm font-semibold ${c.id === convId ? "text-emerald-900" : "text-slate-800"}`}>{c.titulo}</span>
              <span className="block text-[11px] text-slate-400">{fechaHora(c.actualizada)}</span>
            </button>
            <span className="absolute right-1 top-1/2 flex -translate-y-1/2 gap-0.5 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
              <button type="button" onClick={() => setRenombrar(c)} aria-label={`Renombrar «${c.titulo}»`} title="Renombrar" className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-slate-700"><Icon name="lapiz" className="h-3.5 w-3.5" /></button>
              <button type="button" onClick={() => void eliminar(c)} aria-label={`Eliminar «${c.titulo}»`} title="Eliminar" className="rounded-lg p-1.5 text-slate-400 hover:bg-white hover:text-red-600"><Icon name="x" className="h-3.5 w-3.5" /></button>
            </span>
          </li>
        ))}
      </ul>
      {lista && lista.length > 0 && !q && (
        <div className="border-t border-slate-100 p-2"><button type="button" onClick={() => void eliminarTodo()} className="w-full rounded-lg px-3 py-2 text-xs font-semibold text-slate-500 transition hover:bg-red-50 hover:text-red-600">Borrar todo el historial</button></div>
      )}
    </div>
  );

  return (
    <div className="flex h-[calc(100dvh-6.5rem)] flex-col lg:h-[calc(100dvh-4.5rem)]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Asistente</h1>
          <p className="text-sm text-slate-500">Pregúntale por reservas, alumnos, pagos o pídele rutinas de entrenamiento.</p>
        </div>
        <div className="flex gap-2 lg:hidden">
          <Button variant="secondary" className="!py-2" onClick={() => setHistorial(true)}><Icon name="lista" className="h-4 w-4" />Historial{lista && lista.length > 0 ? ` (${lista.length})` : ""}</Button>
          {msgs.length > 0 && <Button variant="secondary" className="!py-2" onClick={nueva}><Icon name="plus" className="h-4 w-4" />Nuevo</Button>}
        </div>
      </div>

      {sinIA && (
        <div role="alert" className="mb-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-bold">El asistente aún no está activado</p>
          <p className="mt-1">Falta poner la clave de <strong>Gemini</strong> o <strong>Groq</strong> en el servidor (variables <code>GEMINI_API_KEY</code> y <code>GROQ_API_KEY</code>). Con una basta; si pones las dos, una respalda a la otra.</p>
        </div>
      )}

      <div className="relative flex min-h-0 flex-1 gap-4">
        {/* Historial: columna fija en computadora y panel deslizable en celular */}
        <aside className="hidden w-72 shrink-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm lg:block">{panelHistorial}</aside>
        {historial && (
          <div className="absolute inset-0 z-30 lg:hidden">
            <div className="absolute inset-0 animate-fade-in bg-slate-900/40 backdrop-blur-[2px]" onClick={() => setHistorial(false)} aria-hidden="true" />
            <div className="absolute inset-y-0 left-0 w-[85%] max-w-xs animate-sheet-in overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
              <button type="button" onClick={() => setHistorial(false)} aria-label="Cerrar historial" className="absolute right-2 top-2 z-10 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"><Icon name="x" className="h-4 w-4" /></button>
              {panelHistorial}
            </div>
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-5" aria-live="polite">
            {cargando ? <div className="space-y-3"><div className="skeleton h-12 w-2/3" /><div className="skeleton ml-auto h-12 w-1/2" /><div className="skeleton h-20 w-3/4" /></div> : msgs.length === 0 ? (
              <div className="m-auto max-w-xl py-2 text-center">
                <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white shadow-lg shadow-emerald-700/30"><Icon name="chat" className="h-7 w-7" /></span>
                <p className="mt-3 text-lg font-bold">¿En qué te ayudo?</p>
                <p className="text-sm text-slate-500">Uso los datos reales del panel. Si me pides un cambio, primero te lo muestro y tú lo confirmas. Tus chats se guardan para que puedas retomarlos.</p>
                <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {SUGERENCIAS.map((s) => (
                    <button key={s} type="button" onClick={() => void enviar(s)} disabled={sinIA}
                            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-sm text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 disabled:opacity-50">{s}</button>
                  ))}
                </div>
              </div>
            ) : (
              <ul className="w-full space-y-4">
                {msgs.map((m, i) => (
                  <li key={m.id ?? `l${i}`} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                    <div className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm sm:max-w-[80%] ${m.role === "user" ? "bg-emerald-700 text-white" : m.error ? "border border-red-200 bg-red-50 text-red-800" : "bg-slate-100 text-slate-800"}`}>
                      {m.role === "user" ? <p className="whitespace-pre-wrap break-words">{m.content}</p> : <div className="break-words [&_h2]:text-base [&_h3]:text-sm [&_p]:my-1 [&_ul]:my-1"><Texto>{m.content}</Texto></div>}
                      {m.propuestas?.map((p, j) => {
                        const vencida = p.estado === "pendiente" && !!m.creado && Date.now() - new Date(m.creado).getTime() > VIGENCIA_PROPUESTA_MS;
                        return (
                          <div key={j} className="mt-2 rounded-xl border border-emerald-200 bg-white p-3 text-slate-800">
                            <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Acción propuesta</p>
                            <p className="mt-0.5 text-sm">{p.descripcion}</p>
                            {p.estado === "pendiente" && !vencida && (
                              <div className="mt-2 flex gap-2">
                                <Button className="!px-3 !py-1.5 !text-xs" onClick={() => void decidir(i, j, true)}>Confirmar</Button>
                                <Button variant="secondary" className="!px-3 !py-1.5 !text-xs" onClick={() => void decidir(i, j, false)}>Descartar</Button>
                              </div>
                            )}
                            {vencida && <p className="mt-2 text-sm text-slate-500">Esta propuesta venció. Pídesela de nuevo al asistente.</p>}
                            {p.estado === "aplicada" && <p className="mt-2 text-sm font-medium text-emerald-700">✓ {p.resultado}</p>}
                            {p.estado === "descartada" && <p className="mt-2 text-sm text-slate-500">Descartada.</p>}
                            {p.error && <p className="mt-2 text-sm font-medium text-red-700">{p.error}</p>}
                          </div>
                        );
                      })}
                    </div>
                  </li>
                ))}
                {pensando && <li className="flex"><span className="inline-flex items-center gap-2 rounded-2xl bg-slate-100 px-3.5 py-2.5 text-sm text-slate-500"><Spinner /> Pensando…</span></li>}
              </ul>
            )}
            <div ref={fin} />
          </div>

          <form onSubmit={alEnviar} className="relative mt-3 flex items-end gap-2">
            {menu && <div className="fixed inset-0 z-10" onClick={() => setMenu(false)} aria-hidden="true" />}
            {menu && (
              <div role="menu" aria-label="Elegir modelo de IA" className="absolute bottom-full left-0 z-20 mb-2 w-56 animate-pop overflow-hidden rounded-2xl border border-slate-200 bg-white p-1 shadow-xl shadow-slate-900/10">
                <p className="px-3 pb-1 pt-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">Modelo de IA</p>
                {[{ id: "auto", nombre: "Automático", nota: "Gemini y, si falla, Groq" }, ...(estado?.proveedores ?? []).map((x) => ({ ...x, nota: x.id === "gemini" ? "Google" : "Rápido, de respaldo" }))].map((o) => (
                  <button key={o.id} type="button" role="menuitemradio" aria-checked={(elegido ? proveedor : "auto") === o.id} onClick={() => elegir(o.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition hover:bg-slate-100">
                    <span><span className="block font-semibold text-slate-800">{o.nombre}</span><span className="block text-xs text-slate-500">{o.nota}</span></span>
                    {(elegido ? proveedor : "auto") === o.id && <Icon name="check" className="h-4 w-4 text-emerald-600" />}
                  </button>
                ))}
              </div>
            )}
            <button type="button" onClick={() => setMenu(!menu)} aria-haspopup="menu" aria-expanded={menu} aria-label={`Modelo de IA: ${etiqueta}`} title={`Modelo: ${etiqueta}`}
                    className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:border-emerald-300 hover:text-emerald-700 active:scale-95">
              <Icon name="plus" className={`h-5 w-5 transition-transform ${menu ? "rotate-45" : ""}`} />
            </button>
            <label className="sr-only" htmlFor="pregunta">Escribe tu pregunta</label>
            <textarea id="pregunta" ref={caja} rows={1} value={texto} onChange={(e) => setTexto(e.target.value)} onKeyDown={alTeclear}
                      maxLength={4000} placeholder="Escribe tu pregunta…" disabled={sinIA}
                      className="max-h-32 min-h-[2.75rem] flex-1 resize-none rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-[16px] shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/15 disabled:bg-slate-100 sm:text-sm" />
            <Button type="submit" disabled={!texto.trim() || pensando || sinIA} className="!h-11 !w-11 shrink-0 !rounded-2xl !p-0" aria-label="Enviar"><Icon name="enviar" className="h-5 w-5" /></Button>
          </form>
          {estado?.disponible && <p className="mt-1.5 text-center text-[11px] text-slate-400">La IA puede equivocarse: revisa las cifras importantes. Modelo: <button type="button" onClick={() => setMenu(true)} className="font-semibold underline-offset-2 hover:underline">{etiqueta}</button>.</p>}
        </div>
      </div>
      {renombrar && <Renombrar c={renombrar} onClose={() => setRenombrar(null)} />}
    </div>
  );
}
