import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { Icon } from "../../lib/iconos";
import { Texto } from "../../lib/texto";
import { Button, Spinner } from "../ui";

type Propuesta = { token: string; descripcion: string; estado: "pendiente" | "aplicada" | "descartada" | "error"; resultado?: string };
type Mensaje = { role: "user" | "assistant"; content: string; propuestas?: Propuesta[]; error?: boolean };
type Estado = { disponible: boolean; proveedores: { id: string; nombre: string }[] };
const CLAVE_IA = "jya_ia_proveedor";
const leerProveedor = () => { try { return localStorage.getItem(CLAVE_IA) || "auto"; } catch { return "auto"; } };

type Respuesta = { respuesta: string; proveedor: string; propuestas: { token: string; descripcion: string }[] };

const SUGERENCIAS = [
  "¿Cómo va el día de hoy?",
  "¿Qué alumnos de la escuela tienen el pago vencido?",
  "¿Qué horarios libres hay mañana en la cancha de fútbol 7?",
  "Dame una sesión de entrenamiento de 60 min para la categoría Sub-10",
  "¿Cuánto cobramos este mes entre canchas y escuela?",
  "Propón un calentamiento divertido para niños de 6 a 8 años",
];

export default function Asistente() {
  const qc = useQueryClient();
  const { data: estado } = useQuery({ queryKey: ["asistente", "estado"], queryFn: () => api<Estado>("/api/asistente/estado/") });
  const [msgs, setMsgs] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState("");
  const [pensando, setPensando] = useState(false);
  const [proveedor, setProveedor] = useState(leerProveedor);
  const [menu, setMenu] = useState(false);
  const fin = useRef<HTMLDivElement>(null);
  const caja = useRef<HTMLTextAreaElement>(null);

  // Si el modelo guardado ya no está configurado en el servidor, se vuelve a «Automático».
  const elegido = estado?.proveedores.find((x) => x.id === proveedor);
  const etiqueta = proveedor === "auto" || !elegido ? "Automático" : elegido.nombre;
  const elegir = (id: string) => {
    setProveedor(id);
    setMenu(false);
    try { localStorage.setItem(CLAVE_IA, id); } catch { /* sin almacenamiento */ }
  };
  useEffect(() => {
    if (!menu) return;
    const cerrar = (e: globalThis.KeyboardEvent) => e.key === "Escape" && setMenu(false);
    document.addEventListener("keydown", cerrar);
    return () => document.removeEventListener("keydown", cerrar);
  }, [menu]);

  useEffect(() => { fin.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, pensando]);

  const enviar = async (contenido: string) => {
    const limpio = contenido.trim();
    if (!limpio || pensando) return;
    const historial: Mensaje[] = [...msgs, { role: "user", content: limpio }];
    setMsgs(historial);
    setTexto("");
    setPensando(true);
    try {
      const r = await api<Respuesta>("/api/asistente/chat/", {
        method: "POST", mensaje: false,
        body: { proveedor: elegido ? proveedor : "auto", mensajes: historial.filter((m) => !m.error).map(({ role, content }) => ({ role, content })) },
      });
      setMsgs([...historial, { role: "assistant", content: r.respuesta, propuestas: r.propuestas.map((p) => ({ ...p, estado: "pendiente" })) }]);
    } catch (e) {
      setMsgs([...historial, { role: "assistant", content: errorMessage(e), error: true }]);
    } finally {
      setPensando(false);
      caja.current?.focus();
    }
  };

  const decidir = async (i: number, j: number, aplicar: boolean) => {
    const cambiar = (p: Partial<Propuesta>) => setMsgs((m) => m.map((x, a) => (a !== i ? x : { ...x, propuestas: x.propuestas!.map((y, b) => (b === j ? { ...y, ...p } : y)) })));
    if (!aplicar) return cambiar({ estado: "descartada" });
    try {
      const r = await api<{ resultado: string }>("/api/asistente/confirmar/", { method: "POST", body: { token: msgs[i].propuestas![j].token }, mensaje: false });
      cambiar({ estado: "aplicada", resultado: r.resultado });
      qc.invalidateQueries({ queryKey: ["escuela"] });
      qc.invalidateQueries({ queryKey: ["config"] });
      qc.invalidateQueries({ queryKey: ["pub"] });
    } catch (e) {
      cambiar({ estado: "error", resultado: errorMessage(e) });
    }
  };

  const alEnviar = (e: FormEvent) => { e.preventDefault(); void enviar(texto); };
  const alTeclear = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void enviar(texto); }
  };

  return (
    <div className="flex h-[calc(100dvh-6.5rem)] flex-col lg:h-[calc(100dvh-4.5rem)]">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-900">Asistente</h1>
          <p className="text-sm text-slate-500">Pregúntale por reservas, alumnos, pagos o pídele rutinas de entrenamiento.</p>
        </div>
        {msgs.length > 0 && <Button variant="secondary" className="!py-2" onClick={() => setMsgs([])}>Nueva conversación</Button>}
      </div>

      {estado && !estado.disponible && (
        <div role="alert" className="mb-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
          <p className="font-bold">El asistente aún no está activado</p>
          <p className="mt-1">Falta poner la clave de <strong>Gemini</strong> o <strong>Groq</strong> en el servidor (variables <code>GEMINI_API_KEY</code> y <code>GROQ_API_KEY</code>). Con una basta; si pones las dos, una respalda a la otra.</p>
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm sm:p-5" aria-live="polite">
        {msgs.length === 0 ? (
          <div className="m-auto max-w-xl py-2 text-center">
            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-white shadow-lg shadow-emerald-700/30"><Icon name="chat" className="h-7 w-7" /></span>
            <p className="mt-3 text-lg font-bold">¿En qué te ayudo?</p>
            <p className="text-sm text-slate-500">Uso los datos reales del panel. Si me pides un cambio, primero te lo muestro y tú lo confirmas.</p>
            <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {SUGERENCIAS.map((s) => (
                <button key={s} type="button" onClick={() => void enviar(s)} disabled={estado ? !estado.disponible : false}
                        className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-left text-sm text-slate-700 transition hover:border-emerald-300 hover:bg-emerald-50 disabled:opacity-50">{s}</button>
              ))}
            </div>
          </div>
        ) : (
          <ul className="w-full space-y-4">
            {msgs.map((m, i) => (
              <li key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                <div className={`max-w-[92%] rounded-2xl px-3.5 py-2.5 text-sm sm:max-w-[80%] ${
                  m.role === "user" ? "bg-emerald-700 text-white" : m.error ? "border border-red-200 bg-red-50 text-red-800" : "bg-slate-100 text-slate-800"}`}>
                  {m.role === "user" ? <p className="whitespace-pre-wrap break-words">{m.content}</p> : <div className="break-words [&_h2]:text-base [&_h3]:text-sm [&_ul]:my-1 [&_p]:my-1"><Texto>{m.content}</Texto></div>}
                  {m.propuestas?.map((p, j) => (
                    <div key={j} className="mt-2 rounded-xl border border-emerald-200 bg-white p-3 text-slate-800">
                      <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Acción propuesta</p>
                      <p className="mt-0.5 text-sm">{p.descripcion}</p>
                      {p.estado === "pendiente" && (
                        <div className="mt-2 flex gap-2">
                          <Button className="!px-3 !py-1.5 !text-xs" onClick={() => void decidir(i, j, true)}>Confirmar</Button>
                          <Button variant="secondary" className="!px-3 !py-1.5 !text-xs" onClick={() => void decidir(i, j, false)}>Descartar</Button>
                        </div>
                      )}
                      {p.estado === "aplicada" && <p className="mt-2 text-sm font-medium text-emerald-700">✓ {p.resultado}</p>}
                      {p.estado === "descartada" && <p className="mt-2 text-sm text-slate-500">Descartada.</p>}
                      {p.estado === "error" && <p className="mt-2 text-sm font-medium text-red-700">{p.resultado}</p>}
                    </div>
                  ))}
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
                  maxLength={4000} placeholder="Escribe tu pregunta…" disabled={estado ? !estado.disponible : false}
                  className="max-h-32 min-h-[2.75rem] flex-1 resize-none rounded-2xl border border-slate-200 bg-white px-4 py-2.5 text-[16px] shadow-sm focus:border-emerald-500 focus:outline-none focus:ring-4 focus:ring-emerald-500/15 disabled:bg-slate-100 sm:text-sm" />
        <Button type="submit" disabled={!texto.trim() || pensando || (estado ? !estado.disponible : false)} className="!h-11 !w-11 shrink-0 !rounded-2xl !p-0" aria-label="Enviar">
          <Icon name="enviar" className="h-5 w-5" />
        </Button>
      </form>
      {estado?.disponible && <p className="mt-1.5 text-center text-[11px] text-slate-400">La IA puede equivocarse: revisa las cifras importantes. Modelo: <button type="button" onClick={() => setMenu(true)} className="font-semibold underline-offset-2 hover:underline">{etiqueta}</button>.</p>}
    </div>
  );
}
