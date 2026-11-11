import { FormEvent, useEffect, useMemo, useState } from "react";
import { toast } from "../lib/toast";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { errorMessage } from "../lib/api";
import { bs, capitalizar, duracionTexto, fechaLarga, hoy, hora, sumarDias } from "../lib/fecha";
import {
  Cotizacion, guardarReserva, pub, ReservaPub, reservaGuardada, Slot, useCanchasPub, useComplejo, useMetodosPub, usePagina,
} from "./datos";
import { ReservaPanel } from "./ReservaPanel";
import { Aviso, Boton, BotonExterno, Campo, campo, Cargando, Precio, Seccion, Sombra } from "./ui";

function Pasos({ paso }: { paso: 1 | 2 | 3 }) {
  const items = ["Horario", "Tus datos", "Pago"];
  return (
    <ol className="mb-10 flex items-center gap-2 text-sm" aria-label="Progreso de la reserva">
      {items.map((t, i) => {
        const n = i + 1;
        const activo = n === paso;
        const hecho = n < paso;
        return (
          <li key={t} className="flex flex-1 items-center gap-3 last:flex-none" aria-current={activo ? "step" : undefined}>
            <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-bold transition-all duration-500 ${activo ? "scale-110 bg-gradient-to-b from-emerald-500 to-emerald-700 text-white shadow-lg shadow-emerald-700/30 ring-4 ring-emerald-100" : hecho ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-500"}`}>{hecho ? "✓" : n}</span>
            <span className={`hidden font-semibold sm:inline ${activo ? "text-slate-900" : "text-slate-500"}`}>{t}</span>
            {n < 3 && <span className="relative h-0.5 flex-1 overflow-hidden rounded-full bg-slate-200" aria-hidden="true"><span className={`absolute inset-y-0 left-0 bg-emerald-600 transition-all duration-700 ${hecho ? "w-full" : "w-0"}`} /></span>}
          </li>
        );
      })}
    </ol>
  );
}

export default function Reservar() {
  usePagina("Reservar", { descripcion: "Reserva tu cancha en minutos: elige fecha y horario, paga el adelanto con QR, transferencia o efectivo." });
  const qc = useQueryClient();
  const [params] = useSearchParams();
  const canchas = useCanchasPub();
  const metodos = useMetodosPub();
  const { data: complejo } = useComplejo();

  const [guardada, setGuardada] = useState(reservaGuardada());
  const [creada, setCreada] = useState<ReservaPub | undefined>();
  const [paso, setPaso] = useState<1 | 2 | 3>(guardada ? 3 : 1);

  const [canchaId, setCanchaId] = useState<number | null>(Number(params.get("cancha")) || null);
  const [fecha, setFecha] = useState(hoy());
  const [duracion, setDuracion] = useState(0);
  const [sel, setSel] = useState("");

  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [email, setEmail] = useState("");
  const [documento, setDocumento] = useState("");
  const [cupon, setCupon] = useState("");
  const [cuponAplicado, setCuponAplicado] = useState("");
  const [metodo, setMetodo] = useState("");
  const [error, setError] = useState("");

  const lista = canchas.data ?? [];
  const cancha = lista.find((c) => c.id === canchaId) ?? lista[0];

  useEffect(() => { if (cancha && cancha.id !== canchaId) setCanchaId(cancha.id); }, [cancha, canchaId]);
  const duraciones = useMemo(() => {
    if (!cancha) return [];
    const out: number[] = [];
    for (let d = cancha.duracion_minima; d <= cancha.duracion_maxima; d += cancha.incremento) out.push(d);
    return out;
  }, [cancha]);
  useEffect(() => { if (duraciones.length && !duraciones.includes(duracion)) setDuracion(duraciones[0]); }, [duraciones, duracion]);

  const slotsQ = useQuery({
    queryKey: ["pub", "slots", cancha?.id, fecha, duracion],
    queryFn: () => pub<{ horarios: Slot[] }>(`/api/public/canchas/${cancha!.id}/disponibilidad/`, { query: { fecha, duracion } }),
    enabled: !!cancha && duraciones.includes(duracion), staleTime: 20_000,
  });
  const libres = (slotsQ.data?.horarios ?? []).filter((s) => s.disponible);
  const elegido = libres.find((s) => s.inicio === sel);
  useEffect(() => { if (sel && !elegido && !slotsQ.isFetching) setSel(""); }, [sel, elegido, slotsQ.isFetching]);

  const telValido = telefono.replace(/\D/g, "").length >= 8;
  const cot = useQuery({
    queryKey: ["pub", "cotizar", cancha?.id, sel, duracion, cuponAplicado, telValido ? telefono : ""],
    queryFn: () => pub<Cotizacion>(`/api/public/canchas/${cancha!.id}/cotizar/`, {
      method: "POST", body: { inicio: sel, duracion, codigo: cuponAplicado, telefono: telValido ? telefono : "" },
    }),
    enabled: paso === 2 && !!cancha && !!sel, staleTime: 15_000,
  });
  const q = cot.data;
  const necesitaAdelanto = q ? Number(q.adelanto) > 0 : true;
  const disponibles = metodos.data?.metodos ?? [];
  useEffect(() => { if (!metodo && disponibles.length) setMetodo(disponibles[0].tipo); }, [metodo, disponibles]);

  const wa = useQuery({
    queryKey: ["pub", "wa", cancha?.id, sel, duracion],
    queryFn: () => pub<{ url: string }>(`/api/public/canchas/${cancha!.id}/whatsapp/`, { query: { inicio: sel, duracion } }),
    enabled: paso === 2 && !!cancha && !!sel && !!complejo?.whatsapp,
  });

  const reservar = useMutation({
    mutationFn: () => pub<ReservaPub>("/api/public/reservas/", {
      method: "POST",
      body: { cancha: cancha!.id, inicio: sel, duracion, nombre: nombre.trim(), telefono, email, documento, metodo_pago: necesitaAdelanto ? metodo : "efectivo", cupon: q?.cupon?.aplicado ? cuponAplicado : "" },
    }),
    onSuccess: (r) => {
      toast.ok("¡Reserva creada! Guarda tu código.");
      guardarReserva({ codigo: r.codigo, telefono });
      setGuardada({ codigo: r.codigo, telefono });
      setCreada(r);
      setPaso(3);
      window.scrollTo({ top: 0, behavior: "smooth" });
    },
    onError: (e) => {
      setError(errorMessage(e));
      toast.error(errorMessage(e));
      if (/disponible|horario/i.test(errorMessage(e))) {
        qc.invalidateQueries({ queryKey: ["pub", "slots"] });
        setSel("");
        setPaso(1);
      }
    },
  });

  const reiniciar = () => {
    guardarReserva(null);
    setGuardada(null);
    setCreada(undefined);
    setSel("");
    setCuponAplicado("");
    setCupon("");
    setError("");
    setPaso(1);
    qc.invalidateQueries({ queryKey: ["pub", "slots"] });
  };

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (nombre.trim().length < 2) return setError("Escribe tu nombre.");
    if (!telValido) return setError("Escribe un número de celular válido.");
    if (necesitaAdelanto && !metodo) return setError("Elige cómo pagarás el adelanto.");
    reservar.mutate();
  };

  /* ── Paso 3 ── */
  if (paso === 3 && guardada) {
    return (
      <Seccion className="max-w-2xl">
        <Pasos paso={3} />
        <h1 className="mb-1 text-2xl font-bold">Tu reserva</h1>
        <p className="mb-5 text-slate-600">Guarda tu código: lo necesitas para consultar, cancelar o reprogramar.</p>
        <ReservaPanel codigo={guardada.codigo} telefono={guardada.telefono} inicial={creada} onOtra={reiniciar} />
      </Seccion>
    );
  }

  if (canchas.isLoading) return <Seccion><Cargando /></Seccion>;
  if (!cancha) return <Seccion titulo="Reservar"><p className="text-slate-600">Por ahora no hay canchas disponibles para reservar. Escríbenos por WhatsApp.</p></Seccion>;

  /* ── Paso 2 ── */
  if (paso === 2 && elegido) {
    return (
      <Seccion className="max-w-3xl">
        <Pasos paso={2} />
        <h1 className="mb-6 text-2xl font-bold">Tus datos</h1>
        <div className="grid gap-6 md:grid-cols-5">
          <form onSubmit={enviar} className="space-y-5 md:col-span-3" noValidate>
            {error && <Aviso tipo="error">{error}</Aviso>}
            <Campo etiqueta="Nombre completo"><input className={campo} value={nombre} onChange={(e) => setNombre(e.target.value)} autoComplete="name" required /></Campo>
            <Campo etiqueta="Celular" ayuda="Te contactaremos por WhatsApp a este número."><input className={campo} value={telefono} onChange={(e) => setTelefono(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="Ej: 71234567" required /></Campo>
            <div className="grid gap-5 sm:grid-cols-2">
              <Campo etiqueta="Correo (opcional)"><input type="email" className={campo} value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></Campo>
              <Campo etiqueta="CI (opcional)"><input className={campo} value={documento} onChange={(e) => setDocumento(e.target.value)} /></Campo>
            </div>

            <div>
              <Campo etiqueta="¿Tienes un cupón?">
                <div className="flex gap-2">
                  <input
                    className={campo} value={cupon} placeholder="CÓDIGO" maxLength={30} autoComplete="off"
                    onChange={(e) => {
                      const v = e.target.value.toUpperCase();
                      setCupon(v);
                      // Opcional: si se borra o cambia el código, el cupón aplicado deja de valer.
                      if (v.trim() !== cuponAplicado) setCuponAplicado("");
                    }}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setCuponAplicado(cupon.trim()); } }}
                  />
                  <Boton estilo="borde" onClick={() => setCuponAplicado(cupon.trim())} disabled={!cupon.trim()} className="shrink-0">Aplicar</Boton>
                </div>
              </Campo>
              {q?.cupon && <p role="status" className={`mt-2 text-sm ${q.cupon.aplicado ? "text-emerald-700" : "text-red-700"}`}>{q.cupon.aplicado ? "✓ " : ""}{q.cupon.mensaje}</p>}
            </div>

            {necesitaAdelanto ? (
              <fieldset>
                <legend className="mb-2 text-sm font-medium text-slate-700">¿Cómo pagarás el adelanto?</legend>
                <div className="space-y-2">
                  {disponibles.map((m) => (
                    <label key={m.tipo} className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 transition-all duration-200 active:scale-[0.99] ${metodo === m.tipo ? "border-emerald-600 bg-emerald-50 shadow-md shadow-emerald-900/5" : "border-slate-200 bg-white hover:border-emerald-300"}`}>
                      <input type="radio" name="metodo" className="mt-1 h-4 w-4 accent-emerald-700" checked={metodo === m.tipo} onChange={() => setMetodo(m.tipo)} />
                      <span><span className="block font-semibold">{m.titulo}</span>
                        <span className="block text-sm text-slate-600">{m.tipo === "efectivo" ? `Tienes ${complejo?.retencion_efectivo_min ?? 30} min para pagar en el local.` : `Tienes ${complejo?.retencion_qr_min ?? 15} min para pagar y avisarnos.`}</span></span>
                    </label>
                  ))}
                  {disponibles.length === 0 && <Aviso tipo="alerta">No hay métodos de pago disponibles. Reserva por WhatsApp.</Aviso>}
                </div>
              </fieldset>
            ) : <Aviso tipo="info">Esta reserva no requiere adelanto: el complejo la revisará y te confirmará.</Aviso>}

            <p className="text-xs text-slate-500">
              Puedes cancelar o reprogramar hasta {complejo?.cancelacion_horas_min ?? 24} horas antes y te devolvemos tu adelanto.
            </p>
            <div className="flex flex-wrap gap-3">
              <Boton estilo="borde" onClick={() => { setPaso(1); setError(""); }}>← Cambiar horario</Boton>
              <Boton type="submit" className="flex-1" disabled={reservar.isPending || (necesitaAdelanto && disponibles.length === 0)}>
                {reservar.isPending ? "Reservando…" : necesitaAdelanto ? "Reservar y pagar adelanto" : "Enviar reserva"}
              </Boton>
            </div>
            {wa.data?.url && (
              <div className="border-t border-slate-200 pt-4 text-center">
                <p className="mb-2 text-sm text-slate-600">¿Prefieres no pagar adelanto ahora?</p>
                <BotonExterno href={wa.data.url} estilo="borde">Reservar por WhatsApp</BotonExterno>
              </div>
            )}
          </form>

          <aside className="md:col-span-2">
            <Sombra className="sticky top-24 space-y-3 overflow-hidden border-t-4 !border-t-emerald-600 p-6 shadow-xl shadow-slate-900/5">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">Resumen</p>
              <p className="text-xl font-extrabold tracking-tight">{cancha.nombre}</p>
              <p className="text-sm text-slate-600">{capitalizar(fechaLarga(fecha))}</p>
              <p className="text-sm text-slate-600">{hora(elegido.inicio)} – {hora(elegido.fin)} · {duracionTexto(duracion)}</p>
              {cot.isLoading || !q ? <Cargando texto="Calculando…" /> : (
                <dl className="space-y-1 border-t border-slate-100 pt-3 text-sm">
                  {Number(q.descuento) > 0 && <div className="flex justify-between"><dt>Precio</dt><dd>{bs(q.precio_original)}</dd></div>}
                  {q.promociones.map((p) => <div key={p.nombre} className="flex justify-between text-emerald-700"><dt>{p.nombre}</dt><dd>− {bs(p.monto)}</dd></div>)}
                  <div className="flex justify-between text-base font-bold"><dt>Total</dt><dd>{bs(q.precio_total)}</dd></div>
                  {necesitaAdelanto && <div className="flex justify-between text-slate-600"><dt>Adelanto a pagar</dt><dd className="font-semibold">{bs(q.adelanto)}</dd></div>}
                </dl>
              )}
            </Sombra>
          </aside>
        </div>
      </Seccion>
    );
  }

  /* ── Paso 1 ── */
  const fechas = [["Hoy", hoy()], ["Mañana", sumarDias(hoy(), 1)], ["Pasado mañana", sumarDias(hoy(), 2)]] as const;
  return (
    <Seccion className="max-w-3xl pb-28">
      <Pasos paso={1} />
      <h1 className="mb-6 text-3xl font-extrabold tracking-tight">Elige tu horario</h1>
      {error && <div className="mb-4"><Aviso tipo="error">{error}</Aviso></div>}

      {lista.length > 1 && (
        <fieldset className="mb-6">
          <legend className="mb-2 text-sm font-medium text-slate-700">Cancha</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            {lista.map((c) => (
              <button key={c.id} type="button" onClick={() => { setCanchaId(c.id); setSel(""); }} aria-pressed={c.id === cancha.id}
                      className={`rounded-2xl border-2 p-4 text-left transition-all duration-200 active:scale-[0.98] ${c.id === cancha.id ? "border-emerald-600 bg-emerald-50 shadow-lg shadow-emerald-900/10" : "border-slate-200 bg-white hover:-translate-y-0.5 hover:border-emerald-300 hover:shadow-md"}`}>
                <span className="block text-lg font-bold">{c.nombre}</span>
                {c.precio_desde && <span className="text-sm text-slate-600">Desde {bs(c.precio_desde)} / hora</span>}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="mb-6 grid gap-5 sm:grid-cols-2">
        <div>
          <Campo etiqueta="Fecha"><input type="date" className={campo} value={fecha} min={hoy()} onChange={(e) => { if (e.target.value) { setFecha(e.target.value); setSel(""); } }} /></Campo>
          <div className="mt-2 flex flex-wrap gap-2">
            {fechas.map(([t, f]) => (
              <button key={t} type="button" onClick={() => { setFecha(f); setSel(""); }} aria-pressed={fecha === f}
                      className={`rounded-full border px-4 py-1.5 text-sm font-semibold transition-all active:scale-95 ${fecha === f ? "border-emerald-600 bg-emerald-600 text-white shadow-md shadow-emerald-700/25" : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300"}`}>{t}</button>
            ))}
          </div>
        </div>
        <fieldset>
          <legend className="mb-1.5 text-sm font-medium text-slate-700">Duración</legend>
          <div className="flex flex-wrap gap-2">
            {duraciones.map((d) => (
              <button key={d} type="button" onClick={() => { setDuracion(d); setSel(""); }} aria-pressed={duracion === d}
                      className={`rounded-full border px-4 py-2.5 text-sm font-semibold transition-all active:scale-95 ${duracion === d ? "border-emerald-600 bg-emerald-600 text-white shadow-md shadow-emerald-700/25" : "border-slate-200 bg-white text-slate-700 hover:border-emerald-300"}`}>{duracionTexto(d)}</button>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">Puedes sumar media hora extra si lo necesitas.</p>
        </fieldset>
      </div>

      <p className="mb-1 text-sm font-medium text-slate-700">Horarios disponibles · {fechaLarga(fecha)}</p>
      {slotsQ.isLoading ? <Cargando texto="Buscando horarios…" /> : libres.length === 0 ? (
        <Aviso tipo="alerta">No hay horarios libres este día para {duracionTexto(duracion)}. Prueba con otra fecha o duración.</Aviso>
      ) : (
        <div className="mt-3 grid grid-cols-3 gap-2.5 sm:grid-cols-4 md:grid-cols-5">
          {libres.map((s, i) => (
            <button key={s.inicio} type="button" onClick={() => setSel(s.inicio)} aria-pressed={sel === s.inicio}
                    style={{ animationDelay: `${Math.min(i, 14) * 25}ms` }}
                    className={`animate-fade-up rounded-2xl border-2 px-2 py-3 text-center transition-all duration-200 active:scale-95 ${sel === s.inicio ? "-translate-y-0.5 border-emerald-600 bg-gradient-to-b from-emerald-500 to-emerald-700 text-white shadow-lg shadow-emerald-700/30" : "border-slate-200 bg-white hover:-translate-y-0.5 hover:border-emerald-400 hover:shadow-md"}`}>
              <span className="block text-base font-bold">{hora(s.inicio)}</span>
              <span className={`block text-xs ${sel === s.inicio ? "text-emerald-100" : "text-slate-500"}`}>
                {Number(s.descuento) > 0 && <span className="mr-1 line-through opacity-70">{Number(s.precio)}</span>}{bs(s.precio_final ?? s.precio).replace("Bs ", "Bs ")}
              </span>
              {Number(s.descuento) > 0 && <span className={`mt-0.5 block text-[10px] font-bold uppercase ${sel === s.inicio ? "text-amber-200" : "text-amber-600"}`}>Promo</span>}
            </button>
          ))}
        </div>
      )}

      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200/80 bg-white/90 px-4 py-3 shadow-[0_-10px_30px_-12px_rgba(15,23,42,0.18)] backdrop-blur-xl">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4">
          <div className="min-w-0 text-sm">
            {elegido ? (<><p className="truncate font-semibold">{cancha.nombre} · {hora(elegido.inicio)} – {hora(elegido.fin)}</p><p className="text-slate-600"><Precio original={elegido.precio} final={elegido.precio_final ?? elegido.precio} /></p></>) : <p className="text-slate-500">Elige un horario para continuar</p>}
          </div>
          <Boton disabled={!elegido} onClick={() => { setError(""); setPaso(2); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Continuar →</Boton>
        </div>
      </div>
    </Seccion>
  );
}
