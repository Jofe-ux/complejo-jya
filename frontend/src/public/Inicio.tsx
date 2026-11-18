import { Link } from "react-router-dom";
import { Icon, type IconName } from "../lib/iconos";
import { useCanchasPub, useComplejo, useEscuelaPub, useGaleriaPub, useJsonLd, usePagina, usePromosPub, useResenasPub, waUrl } from "./datos";
import { Carrusel } from "./Carrusel";
import { TarjetaCancha, TarjetaPromo } from "./Tarjetas";
import { BotonExterno, BotonLink, Cargando, Estrellas, Reveal, Seccion, Sombra } from "./ui";

const pasos: { n: string; t: string; d: string; icon: IconName }[] = [
  { n: "1", t: "Elige tu horario", d: "Escoge la cancha, el día y la hora. Ves los precios y las promociones al instante.", icon: "calendar" },
  { n: "2", t: "Paga el adelanto", d: "Con QR, transferencia o efectivo. Tu horario queda reservado mientras pagas.", icon: "wallet" },
  { n: "3", t: "Te confirmamos", d: "Enviamos tu comprobante por WhatsApp y confirmamos tu reserva. ¡A jugar!", icon: "verificar" },
];

export default function Inicio() {
  usePagina("");
  const { data: c } = useComplejo();
  const canchas = useCanchasPub();
  const promos = usePromosPub();
  const fotos = useGaleriaPub();
  const hayPromos = (promos.data?.length ?? 0) > 0;
  const hayFotos = (fotos.data?.length ?? 0) > 0;
  const resenas = useResenasPub();
  const escuelaPub = useEscuelaPub();
  const escuela = escuelaPub.data?.activa ? escuelaPub.data : null;
  const mensual = escuela?.tarifas.filter((t) => t.modalidad === "mensual").map((t) => Number(t.monto)).sort((a, b) => a - b)[0];
  const nombre = c?.nombre ?? "Complejo Deportivo JyA";
  useJsonLd(c ? {
    "@context": "https://schema.org",
    "@type": "SportsActivityLocation",
    name: c.nombre,
    description: c.descripcion || undefined,
    url: window.location.origin,
    image: c.logo || undefined,
    telephone: c.telefono || (c.whatsapp ? `+${c.whatsapp}` : undefined),
    email: c.email || undefined,
    hasMap: c.mapa_url || undefined,
    address: c.direccion ? { "@type": "PostalAddress", streetAddress: c.direccion, addressCountry: "BO" } : undefined,
    priceRange: "Bs",
    aggregateRating: resenas.data?.total && resenas.data.promedio
      ? { "@type": "AggregateRating", ratingValue: resenas.data.promedio, reviewCount: resenas.data.total, bestRating: 5 }
      : undefined,
  } : null);

  const desde = (canchas.data ?? []).map((x) => Number(x.precio_desde)).filter((n) => n > 0);
  const precioMin = desde.length ? Math.min(...desde) : null;

  return (
    <>
      {/* ── Portada ── */}
      <section className="relative isolate overflow-hidden bg-slate-950 text-white">
        <div className="absolute inset-0 -z-10 bg-gradient-to-br from-emerald-900 via-emerald-950 to-slate-950" aria-hidden="true" />
        <div className="absolute -right-24 -top-24 -z-10 h-[28rem] w-[28rem] rounded-full bg-lime-300/20 blur-3xl" aria-hidden="true" />
        <div className="absolute -bottom-32 -left-20 -z-10 h-[24rem] w-[24rem] rounded-full bg-emerald-500/25 blur-3xl" aria-hidden="true" />
        <div className="absolute inset-0 -z-10 opacity-[0.07]" aria-hidden="true"
             style={{ backgroundImage: "repeating-linear-gradient(90deg, transparent 0 79px, #fff 79px 80px)" }} />
        <div className="absolute left-1/2 top-1/2 -z-10 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/10 lg:left-[78%]" aria-hidden="true" />

        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 py-10 sm:px-6 sm:py-28 lg:grid-cols-5">
          <div className="lg:col-span-3">
            <p className="inline-flex animate-fade-up items-center gap-2 rounded-full border border-white/15 bg-white/10 px-4 py-1.5 text-sm font-semibold text-lime-200 backdrop-blur">
              <span className="relative flex h-2 w-2"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-lime-300 opacity-75" /><span className="relative inline-flex h-2 w-2 rounded-full bg-lime-300" /></span>
              Reservas abiertas hoy
            </p>
            <h1 className="mt-6 animate-fade-up text-5xl font-extrabold leading-[1.05] tracking-tight [animation-delay:80ms] sm:text-6xl lg:text-7xl">
              Reserva tu cancha, <span className="bg-gradient-to-r from-lime-200 to-emerald-300 bg-clip-text text-transparent">juega ya.</span>
            </h1>
            <p className="mt-6 max-w-xl animate-fade-up text-lg leading-relaxed text-emerald-50/85 [animation-delay:160ms] sm:text-xl">
              {c?.descripcion || `Fútbol 7 en césped sintético y wally en ${nombre}. Reserva en minutos, sin llamadas ni esperas.`}
            </p>
            <div className="mt-9 flex animate-fade-up flex-wrap gap-3 [animation-delay:240ms]">
              <BotonLink to="/reservar" estilo="claro" className="!px-8 !py-4 !text-lg">Reservar ahora</BotonLink>
              <BotonLink to="/canchas" estilo="borde" flecha={false} className="!border-white/25 !bg-white/10 !px-8 !py-4 !text-lg !text-white hover:!bg-white/20">Ver canchas</BotonLink>
            </div>
            {resenas.data && resenas.data.total > 0 && resenas.data.promedio && (
              <p className="mt-8 flex animate-fade-up items-center gap-3 text-sm text-emerald-50/90 [animation-delay:320ms]">
                <Estrellas valor={resenas.data.promedio} tam="text-xl" />
                <span><strong className="text-white">{resenas.data.promedio}</strong> · {resenas.data.total} {resenas.data.total === 1 ? "reseña" : "reseñas"}</span>
              </p>
            )}
          </div>

          <div className="relative hidden animate-fade-up [animation-delay:200ms] lg:col-span-2 lg:block">
            <div className="relative mx-auto w-full max-w-sm rounded-[2rem] border border-white/15 bg-white/10 p-6 shadow-2xl backdrop-blur-xl">
              {c?.logo
                ? <img src={c.logo} alt="" className="mx-auto h-28 w-28 rounded-full bg-white object-contain p-1 shadow-xl ring-4 ring-white/20" />
                : <div className="mx-auto grid h-28 w-28 place-items-center rounded-full bg-emerald-600 text-3xl font-extrabold shadow-xl ring-4 ring-white/20">JyA</div>}
              <p className="mt-5 text-center text-xl font-extrabold">{nombre}</p>
              <div className="mt-5 grid grid-cols-2 gap-3 text-center">
                <div className="rounded-2xl bg-white/10 p-3">
                  <p className="text-2xl font-extrabold text-lime-300">{canchas.data?.length ?? "–"}</p>
                  <p className="text-xs text-emerald-100/80">Canchas</p>
                </div>
                <div className="rounded-2xl bg-white/10 p-3">
                  <p className="text-2xl font-extrabold text-lime-300">{precioMin ? `Bs ${precioMin}` : "–"}</p>
                  <p className="text-xs text-emerald-100/80">Desde / hora</p>
                </div>
              </div>
              <p className="mt-4 flex items-center justify-center gap-2 text-sm text-emerald-100/90"><Icon name="reloj" className="h-4 w-4" /> Reserva en menos de 2 min</p>
            </div>
          </div>
        </div>
      </section>

      {/* ── Franja de confianza ── */}
      <div className="relative z-10 mx-auto -mt-8 max-w-6xl px-4 sm:px-6">
        <div className="grid gap-px overflow-hidden rounded-3xl bg-slate-200/70 shadow-xl shadow-slate-900/10 sm:grid-cols-3">
          {([
            ["rayo", "Confirmación rápida", "Tu horario queda retenido al instante."],
            ["escudo", "Pago fácil y seguro", "QR, transferencia o efectivo en el local."],
            ["calendar", "Cancela sin problema", c ? `Hasta ${c.cancelacion_horas_min} h antes, con devolución.` : "Con devolución de tu adelanto."],
          ] as [IconName, string, string][]).map(([ic, t, d]) => (
            <div key={t} className="flex items-center gap-3 bg-white px-4 py-3 sm:gap-4 sm:px-6 sm:py-5">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-emerald-100 text-emerald-700"><Icon name={ic} className="h-6 w-6" /></span>
              <div><p className="font-bold text-slate-900">{t}</p><p className="text-sm text-slate-500">{d}</p></div>
            </div>
          ))}
        </div>
      </div>

      <Seccion etiqueta="Dónde jugar" titulo="Nuestras canchas" subtitulo="Elige dónde quieres jugar.">
        {canchas.isLoading ? <Cargando /> : (
          <div className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-3">
            {canchas.data?.map((x, i) => <Reveal key={x.id} retraso={i * 90}><TarjetaCancha c={x} /></Reveal>)}
          </div>
        )}
        {canchas.data?.length === 0 && <p className="text-slate-500">Pronto publicaremos nuestras canchas.</p>}
      </Seccion>

      {escuela && (
        <Seccion className="!py-4 sm:!py-8">
          <Reveal>
            <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-lime-300 via-lime-200 to-emerald-200 p-5 shadow-xl shadow-emerald-900/10 sm:p-10">
              <Icon name="balon" className="absolute -right-6 -top-6 h-40 w-40 text-emerald-900/10 sm:h-56 sm:w-56" />
              <div className="relative max-w-2xl">
                <p className="mb-2 inline-flex rounded-full bg-emerald-900/10 px-3 py-1 text-xs font-bold uppercase tracking-wider text-emerald-900">Escuela de fútbol</p>
                <h2 className="text-2xl font-extrabold tracking-tight text-emerald-950 sm:text-4xl">{escuela.nombre}</h2>
                <p className="mt-2 line-clamp-3 text-emerald-950/80 sm:text-lg">{escuela.descripcion || "Categorías por edades, entrenadores y horarios para que tu hijo/a aprenda jugando."}</p>
                {escuela.categorias.length > 0 && <p className="mt-2 text-sm font-semibold text-emerald-900">{escuela.categorias.map((x) => x.nombre).join(" · ")}</p>}
                {mensual != null && <p className="mt-1 text-sm font-semibold text-emerald-900">Mensualidad desde Bs {mensual.toLocaleString("es-BO")}</p>}
                <div className="mt-4"><BotonLink to="/escuela" estilo="primario">Ver categorías y tarifas</BotonLink></div>
              </div>
            </div>
          </Reveal>
        </Seccion>
      )}

      {(hayPromos || hayFotos) && (
        <div className="bg-gradient-to-b from-amber-50 to-orange-50/40">
          <Seccion etiqueta={hayPromos && hayFotos ? "Ofertas y galería" : hayPromos ? "Ofertas" : "Galería"}
                   titulo={hayPromos && hayFotos ? "Promociones y fotos" : hayPromos ? "Promociones" : "Conoce el complejo"}
                   subtitulo={hayPromos ? (hayFotos ? "Descuentos vigentes y un vistazo a nuestras instalaciones." : "Aprovecha nuestros descuentos.") : "Un vistazo a nuestras instalaciones."}>
            <Reveal>
              <Carrusel etiqueta={hayPromos && hayFotos ? "Promociones y fotos del complejo" : hayPromos ? "Promociones" : "Fotos del complejo"}>
                {[
                  ...(promos.data ?? []).map((p) => <TarjetaPromo key={`p${p.id}`} p={p} canchas={canchas.data ?? []} />),
                  ...(fotos.data ?? []).slice(0, 12).map((f) => (
                    <Link key={`f${f.id}`} to="/galeria"
                          className="group relative block min-h-[22rem] overflow-hidden rounded-3xl bg-slate-200 shadow-sm transition-all duration-500 hover:-translate-y-1.5 hover:shadow-2xl hover:shadow-emerald-900/10">
                      <img src={f.imagen} alt={f.pie || "Foto del complejo"} loading="lazy" decoding="async"
                           className="absolute inset-0 h-full w-full object-cover transition-transform duration-700 group-hover:scale-110" />
                      <span className="absolute inset-0 bg-gradient-to-t from-slate-950/70 via-transparent to-transparent" aria-hidden="true" />
                      <span className="absolute left-4 top-4 rounded-full bg-white/90 px-3 py-1 text-xs font-bold text-emerald-800 shadow backdrop-blur">Galería</span>
                      {f.pie && <span className="absolute inset-x-0 bottom-0 p-5 text-base font-semibold text-white">{f.pie}</span>}
                    </Link>
                  )),
                ]}
              </Carrusel>
            </Reveal>
            <div className="mt-6 flex flex-wrap gap-3">
              {hayPromos && <BotonLink to="/promociones" estilo="borde">Ver todas las promociones</BotonLink>}
              {hayFotos && <BotonLink to="/galeria" estilo="borde">Ver la galería completa</BotonLink>}
            </div>
          </Seccion>
        </div>
      )}

      <Seccion etiqueta="Paso a paso" titulo="Así de fácil" subtitulo="Reservar toma menos de dos minutos.">
        <ol className="relative grid grid-cols-2 gap-3 sm:gap-6 md:grid-cols-3 [&>li:last-child]:col-span-2 md:[&>li:last-child]:col-span-1">
          {pasos.map((p, i) => (
            <li key={p.n} className="relative">
              <Reveal retraso={i * 120} className="h-full">
                <Sombra className="group h-full p-4 transition-all duration-500 hover:-translate-y-1.5 hover:shadow-xl hover:shadow-emerald-900/10 sm:p-7">
                  <div className="flex items-center justify-between">
                    <span className="grid h-10 w-10 place-items-center rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 sm:h-14 sm:w-14 text-white shadow-lg shadow-emerald-700/30 transition-transform duration-500 group-hover:rotate-6 group-hover:scale-110"><Icon name={p.icon} className="h-7 w-7" /></span>
                    <span className="text-4xl font-extrabold text-slate-100 sm:text-6xl" aria-hidden="true">{p.n}</span>
                  </div>
                  <h3 className="mt-3 text-base font-bold sm:mt-5 sm:text-xl">{p.t}</h3>
                  <p className="mt-1 text-sm leading-snug text-slate-600 sm:mt-2 sm:leading-relaxed sm:text-base">{p.d}</p>
                </Sombra>
              </Reveal>
            </li>
          ))}
        </ol>
      </Seccion>

      {resenas.data && resenas.data.resenas.length > 0 && (
        <div className="bg-white">
          <Seccion etiqueta="Opiniones" titulo="Lo que dicen nuestros clientes">
            <div className="grid grid-cols-2 gap-3 sm:gap-6 md:grid-cols-3 [&>*:last-child:nth-child(odd)]:col-span-2 md:[&>*:last-child:nth-child(odd)]:col-span-1">
              {resenas.data.resenas.slice(0, 3).map((r, i) => (
                <Reveal key={i} retraso={i * 100}>
                  <Sombra className="relative h-full p-4 transition-all duration-500 hover:-translate-y-1 hover:shadow-xl sm:p-7">
                    <span className="absolute right-6 top-3 text-7xl font-serif leading-none text-emerald-100" aria-hidden="true">“</span>
                    <Estrellas valor={r.calificacion} />
                    {r.comentario && <p className="relative mt-4 leading-relaxed text-slate-700">{r.comentario}</p>}
                    <p className="mt-5 flex items-center gap-3 font-semibold text-slate-900">
                      <span className="grid h-9 w-9 place-items-center rounded-full bg-emerald-100 text-sm font-bold text-emerald-800">{r.autor.trim().charAt(0).toUpperCase()}</span>
                      {r.autor}
                    </p>
                  </Sombra>
                </Reveal>
              ))}
            </div>
            <div className="mt-8"><BotonLink to="/resenas" estilo="borde">Ver todas las reseñas</BotonLink></div>
          </Seccion>
        </div>
      )}

      <Seccion etiqueta="Ubicación" titulo="Dónde estamos">
        <Reveal>
          <div className="grid gap-6 md:grid-cols-2">
            <Sombra className="space-y-3 p-5 text-slate-700 sm:space-y-4 sm:p-8">
              {c?.direccion && <p className="flex items-start gap-3"><Icon name="pin" className="mt-0.5 h-5 w-5 text-emerald-600" /><span><span className="block font-bold text-slate-900">Dirección</span>{c.direccion}</span></p>}
              {c?.telefono && <p className="flex items-start gap-3"><Icon name="telefono" className="mt-0.5 h-5 w-5 text-emerald-600" /><span><span className="block font-bold text-slate-900">Teléfono</span>{c.telefono}</span></p>}
              {c?.email && <p className="flex items-start gap-3"><Icon name="info" className="mt-0.5 h-5 w-5 text-emerald-600" /><span><span className="block font-bold text-slate-900">Correo</span>{c.email}</span></p>}
              {!c?.direccion && !c?.telefono && !c?.email && <p className="text-slate-500">Escríbenos por WhatsApp para más información.</p>}
              <div className="flex flex-wrap gap-3 pt-2">
                {c?.mapa_url && <BotonExterno href={c.mapa_url} estilo="borde">Ver en el mapa</BotonExterno>}
                {c?.whatsapp && <BotonExterno href={waUrl(c.whatsapp, "Hola, quisiera información.")}>Escribir por WhatsApp</BotonExterno>}
              </div>
            </Sombra>
            <div className="relative grid place-items-center overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-600 via-emerald-800 to-emerald-950 p-6 sm:p-10 text-center text-white shadow-xl shadow-emerald-900/20">
              <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-lime-300/25 blur-3xl" aria-hidden="true" />
              <div className="relative">
                <span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-white/15 backdrop-blur"><Icon name="pin" className="h-10 w-10 text-lime-300" /></span>
                <p className="mt-5 text-2xl font-extrabold">Te esperamos</p>
                <p className="mt-1 text-emerald-100/90">Llega 10 minutos antes de tu horario.</p>
                <div className="mt-6"><BotonLink to="/reservar" estilo="claro" className="!px-6 !py-3">Reservar mi cancha</BotonLink></div>
              </div>
            </div>
          </div>
        </Reveal>
      </Seccion>
    </>
  );
}
