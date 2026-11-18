import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { Icon } from "../lib/iconos";
import { ErrorBoundary } from "../lib/ErrorBoundary";
import { useComplejo, useEscuelaPub, useGaleriaPub, usePaginasPub, waUrl } from "./datos";
import { BotonLink } from "./ui";

const enlaces = [
  { to: "/", etiqueta: "Inicio", fin: true },
  { to: "/canchas", etiqueta: "Canchas" },
  { to: "/promociones", etiqueta: "Promociones" },
  { to: "/resenas", etiqueta: "Reseñas" },
  { to: "/mi-reserva", etiqueta: "Mi reserva" },
];

function Logo({ nombre, logo }: { nombre: string; logo: string | null }) {
  return (
    <Link to="/" className="group flex items-center gap-3" aria-label={`${nombre}, ir al inicio`}>
      {logo ? (
        <img src={logo} alt="" className="h-11 w-11 rounded-full bg-white object-contain shadow-md ring-2 ring-emerald-100 transition-transform duration-300 group-hover:rotate-[-8deg] group-hover:scale-105" />
      ) : (
        <span className="grid h-11 w-11 place-items-center rounded-full bg-gradient-to-br from-emerald-500 to-emerald-800 text-sm font-extrabold text-white shadow-md">JyA</span>
      )}
      <span className="text-base font-extrabold leading-tight tracking-tight text-slate-900 sm:text-lg">{nombre}</span>
    </Link>
  );
}

export default function PublicLayout() {
  const { data: c } = useComplejo();
  const { data: paginas } = usePaginasPub();
  const { data: fotos } = useGaleriaPub();
  const { data: escuela } = useEscuelaPub();
  const hayEscuela = escuela?.activa === true;
  // Términos, cancelaciones, normas y privacidad van en su propia columna del pie de página.
  const reglas = (paginas ?? []).filter((p) => p.clave);
  // La galería no va en el menú de arriba: se encuentra en el pie de página y en la portada.
  const menu = [
    ...enlaces.slice(0, 2),
    ...(hayEscuela ? [{ to: "/escuela", etiqueta: "Escuela", fin: false }] : []),
    ...enlaces.slice(2),
    ...(paginas ?? []).filter((p) => p.en_menu).map((p) => ({ to: `/p/${p.slug}`, etiqueta: p.titulo, fin: false })),
  ];
  const [abierto, setAbierto] = useState(false);
  const [scroll, setScroll] = useState(false);
  const { pathname } = useLocation();
  const nombre = c?.nombre ?? "Complejo Deportivo JyA";

  useEffect(() => {
    setAbierto(false);
    window.scrollTo({ top: 0 });
  }, [pathname]);

  useEffect(() => {
    const f = () => setScroll(window.scrollY > 8);
    f();
    window.addEventListener("scroll", f, { passive: true });
    return () => window.removeEventListener("scroll", f);
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <a href="#contenido" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-white focus:px-4 focus:py-2">
        Saltar al contenido
      </a>
      {c?.aviso && (
        <div role="status" className={`px-4 py-2 text-center text-[13px] font-semibold sm:text-sm ${
          c.aviso.tipo === "alerta" ? "bg-amber-400 text-amber-950" : c.aviso.tipo === "exito" ? "bg-emerald-600 text-white" : "bg-sky-700 text-white"}`}>
          {c.aviso.texto}
        </div>
      )}
      <header className={`sticky top-0 z-40 border-b transition-all duration-300 ${scroll ? "border-slate-200/80 bg-white/90 shadow-sm shadow-slate-900/5 backdrop-blur-md" : "border-transparent bg-white/95"}`}>
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Logo nombre={nombre} logo={c?.logo ?? null} />
          <nav aria-label="Principal" className="hidden items-center gap-1 lg:flex">
            {menu.map((e) => (
              <NavLink key={e.to} to={e.to} end={e.fin}
                       className={({ isActive }) => `relative rounded-full px-4 py-2 text-sm font-semibold transition-colors ${isActive ? "bg-emerald-100 text-emerald-900" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"}`}>
                {e.etiqueta}
              </NavLink>
            ))}
          </nav>
          <div className="flex items-center gap-2">
            <BotonLink to="/reservar" className="!px-5 !py-2.5 !text-sm">Reservar</BotonLink>
            <button onClick={() => setAbierto(!abierto)} aria-expanded={abierto} aria-label="Menú"
                    className="rounded-full p-2.5 text-slate-700 transition hover:bg-slate-100 active:scale-90 lg:hidden">
              <Icon name={abierto ? "x" : "menu"} className="h-6 w-6" />
            </button>
          </div>
        </div>
        {abierto && (
          <nav aria-label="Menú móvil" className="animate-fade-in border-t border-slate-100 bg-white px-4 pb-4 pt-2 lg:hidden">
            {menu.map((e, i) => (
              <NavLink key={e.to} to={e.to} end={e.fin} style={{ animationDelay: `${i * 40}ms` }}
                       className={({ isActive }) => `block animate-fade-up rounded-2xl px-4 py-3.5 text-base font-semibold ${isActive ? "bg-emerald-100 text-emerald-900" : "text-slate-700 active:bg-slate-100"}`}>
                {e.etiqueta}
              </NavLink>
            ))}
          </nav>
        )}
      </header>

      <main id="contenido" className="flex-1">
        <ErrorBoundary key={pathname}><Outlet /></ErrorBoundary>
      </main>

      <footer className="relative overflow-hidden bg-slate-950 text-slate-300">
        <div className="pointer-events-none absolute -left-20 -top-20 h-72 w-72 rounded-full bg-emerald-500/15 blur-3xl" aria-hidden="true" />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-6 grid-cols-2 md:grid-cols-4">
          <div className="col-span-2 md:col-span-1">
            <p className="text-xl font-extrabold tracking-tight text-white">{nombre}</p>
            {c?.descripcion && <p className="mt-3 text-sm leading-relaxed text-slate-400">{c.descripcion}</p>}
          </div>
          <div className="col-span-2 text-sm md:col-span-1">
            <p className="mb-3 font-bold uppercase tracking-wider text-emerald-400">Contacto</p>
            <ul className="space-y-2.5">
              {c?.whatsapp && <li><a className="flex items-center gap-2 transition hover:text-white" href={waUrl(c.whatsapp, "Hola, quisiera información.")} target="_blank" rel="noreferrer"><Icon name="telefono" className="h-4 w-4 text-emerald-400" /> WhatsApp: +{c.whatsapp}</a></li>}
              {c?.telefono && <li><a className="flex items-center gap-2 transition hover:text-white" href={`tel:${c.telefono.replace(/\s/g, "")}`}><Icon name="telefono" className="h-4 w-4 text-emerald-400" /> {c.telefono}</a></li>}
              {c?.email && <li><a className="transition hover:text-white" href={`mailto:${c.email}`}>{c.email}</a></li>}
              {c?.direccion && <li className="flex items-start gap-2"><Icon name="pin" className="mt-0.5 h-4 w-4 text-emerald-400" />{c.mapa_url ? <a className="transition hover:text-white" href={c.mapa_url} target="_blank" rel="noreferrer">{c.direccion}</a> : c.direccion}</li>}
            </ul>
          </div>
          <div className="text-sm">
            <p className="mb-3 font-bold uppercase tracking-wider text-emerald-400">Enlaces</p>
            <ul className="space-y-2.5">
              <li><Link className="transition hover:text-white" to="/reservar">Reservar una cancha</Link></li>
              <li><Link className="transition hover:text-white" to="/mi-reserva">Consultar mi reserva</Link></li>
              {hayEscuela && <li><Link className="transition hover:text-white" to="/escuela">Escuela de fútbol</Link></li>}
              <li><Link className="transition hover:text-white" to="/resenas">Reseñas</Link></li>
              {fotos && fotos.length > 0 && <li><Link className="transition hover:text-white" to="/galeria">Galería</Link></li>}
              {(paginas ?? []).filter((p) => !p.clave).map((p) => <li key={p.slug}><Link className="transition hover:text-white" to={`/p/${p.slug}`}>{p.titulo}</Link></li>)}
            </ul>
          </div>
          {reglas.length > 0 && (
            <div className="text-sm">
              <p className="mb-3 font-bold uppercase tracking-wider text-emerald-400">Reglas y políticas</p>
              <ul className="space-y-2.5">
                {reglas.map((p) => <li key={p.slug}><Link className="transition hover:text-white" to={`/p/${p.slug}`}>{p.titulo}</Link></li>)}
              </ul>
            </div>
          )}
        </div>
        <div className="relative border-t border-white/10 px-4 py-5 text-center text-xs text-slate-500">
          © {new Date().getFullYear()} {nombre} ·{" "}
          <Link to="/admin" className="underline-offset-2 hover:text-slate-300 hover:underline">Acceso administración</Link>
        </div>
      </footer>

      {c?.whatsapp && (
        <a href={waUrl(c.whatsapp, "Hola, quisiera información sobre las canchas.")} target="_blank" rel="noreferrer"
           aria-label="Escribir por WhatsApp"
           className={`group fixed right-4 z-30 ${pathname.startsWith("/reservar") ? "bottom-24" : "bottom-4"} grid h-14 w-14 place-items-center rounded-full bg-gradient-to-b from-[#1fb85c] to-[#128c4a] text-white shadow-xl shadow-[#128c4a]/40 transition-transform duration-300 hover:scale-110 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700`}>
          <span className="absolute inset-0 animate-ping rounded-full bg-[#1fb85c]/40 [animation-duration:2.8s]" aria-hidden="true" />
          <svg viewBox="0 0 24 24" className="relative h-7 w-7 fill-current" aria-hidden="true">
            <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm5.2 14.2c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .2-3.3-.7-2.8-1.2-4.6-4-4.7-4.2-.1-.2-1.1-1.5-1.1-2.8 0-1.3.7-2 1-2.2.2-.3.5-.3.7-.3h.5c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .5l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.3 2.4 1.5.3.1.5.1.6-.1l.9-1.1c.2-.3.4-.2.6-.1l2 1c.3.1.4.2.5.3.1.2.1.8-.1 1.4Z" />
          </svg>
        </a>
      )}
    </div>
  );
}
