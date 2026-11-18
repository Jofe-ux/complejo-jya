import { useEffect, useRef, useState } from "react";
import { useNoIndex } from "../lib/seo";
import { ErrorBoundary } from "../lib/ErrorBoundary";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { Configuracion, Resumen } from "../lib/types";
import { Icon, type IconName } from "../lib/iconos";
import { toast } from "../lib/toast";
import { useAuth } from "./auth";
import { Avatar } from "./Avatar";

type Enlace = { to: string; label: string; icon: IconName; end?: boolean };
const grupos: { titulo: string; links: Enlace[] }[] = [
  {
    titulo: "Operación",
    links: [
      { to: "/admin", label: "Inicio", icon: "home", end: true },
      { to: "/admin/calendario", label: "Calendario", icon: "calendar" },
      { to: "/admin/verificar", label: "Por verificar", icon: "verificar" },
      { to: "/admin/reservas", label: "Reservas", icon: "lista" },
      { to: "/admin/clientes", label: "Clientes", icon: "users" },
      { to: "/admin/escuela", label: "Escuela de fútbol", icon: "balon" },
      { to: "/admin/asistente", label: "Asistente IA", icon: "chat" },
    ],
  },
  {
    titulo: "Negocio",
    links: [
      { to: "/admin/caja", label: "Caja", icon: "wallet" },
      { to: "/admin/reportes", label: "Reportes", icon: "chart" },
      { to: "/admin/promociones", label: "Promociones", icon: "tag" },
      { to: "/admin/resenas", label: "Reseñas", icon: "star" },
    ],
  },
  {
    titulo: "Sitio web",
    links: [
      { to: "/admin/paginas", label: "Páginas", icon: "file" },
      { to: "/admin/galeria", label: "Galería", icon: "image" },
    ],
  },
  {
    titulo: "Ajustes",
    links: [
      { to: "/admin/canchas", label: "Canchas y tarifas", icon: "grid" },
      { to: "/admin/bloqueos", label: "Bloqueos", icon: "ban" },
      { to: "/admin/configuracion", label: "Configuración", icon: "ajustes" },
    ],
  },
];

function pitido() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.frequency.value = 880;
    gain.gain.setValueAtTime(0.15, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.5);
    osc.start();
    osc.stop(ctx.currentTime + 0.5);
    setTimeout(() => ctx.close(), 700);
  } catch {
    /* el navegador bloqueó el audio: la alerta visual basta */
  }
}

const TITULO = "Complejo Deportivo JyA";

export default function Layout() {
  useNoIndex();
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const [open, setOpen] = useState(false);
  const [sonido, setSonido] = useState(() => {
    try { return localStorage.getItem("jya_sonido") !== "0"; } catch { return true; }
  });
  const { data: config } = useQuery({ queryKey: ["config"], queryFn: () => api<Configuracion>("/api/configuracion/") });
  const { data: resumen } = useQuery({
    queryKey: ["resumen"], queryFn: () => api<Resumen>("/api/resumen/"), refetchInterval: 15_000,
  });
  const porVerificar = resumen?.por_verificar ?? 0;

  // Alerta: título de la pestaña con el contador, notificación y pitido cuando llega un pago nuevo.
  const previo = useRef<number | null>(null);
  useEffect(() => {
    if (!resumen) return;
    document.title = porVerificar > 0 ? `(${porVerificar}) Por verificar · JyA` : TITULO;
    if (previo.current !== null && porVerificar > previo.current) {
      toast.info("Llegó un pago nuevo por verificar");
      if (sonido) pitido();
    }
    previo.current = porVerificar;
  }, [resumen, porVerificar, sonido]);
  useEffect(() => () => { document.title = TITULO; }, []);
  useEffect(() => { setOpen(false); }, [pathname]);

  const alternarSonido = () => {
    const nuevo = !sonido;
    setSonido(nuevo);
    try { localStorage.setItem("jya_sonido", nuevo ? "1" : "0"); } catch { /* sin almacenamiento */ }
    toast.info(nuevo ? "Aviso sonoro activado" : "Aviso sonoro silenciado");
    if (nuevo) pitido();
  };

  const cerrarSesion = () => {
    logout();
    toast.ok("Sesión cerrada. ¡Hasta pronto!");
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Barra superior móvil */}
      <header className="sticky top-0 z-30 flex items-center gap-3 border-b border-slate-200/80 bg-white/85 px-4 py-2.5 backdrop-blur-md print:hidden lg:hidden">
        <button onClick={() => setOpen(!open)} aria-label="Menú" aria-expanded={open}
                className="rounded-xl p-2 text-slate-700 transition hover:bg-slate-100 active:scale-90">
          <Icon name={open ? "x" : "menu"} />
        </button>
        <span className="min-w-0 flex-1 truncate font-bold">{config?.nombre ?? "Complejo JyA"}</span>
        <Link to="/admin/perfil" aria-label="Mi perfil" className="rounded-full transition active:scale-90"><Avatar user={user} className="h-8 w-8 text-xs !ring-slate-200" /></Link>
        <Link to="/admin/verificar" aria-label={`${porVerificar} pagos por verificar`}
              className="relative rounded-xl p-2 text-slate-600 transition hover:bg-slate-100">
          <Icon name="bell" />
          {porVerificar > 0 && <span className="absolute right-1 top-1 grid h-4 min-w-4 place-items-center rounded-full bg-sky-600 px-1 text-[10px] font-bold text-white">{porVerificar}</span>}
        </Link>
      </header>

      {/* Menú lateral */}
      <aside className={`fixed inset-y-0 left-0 z-40 flex w-72 flex-col overflow-hidden bg-slate-950 text-slate-300 shadow-2xl transition-transform duration-300 ease-out print:hidden
        lg:w-64 lg:translate-x-0 lg:shadow-none ${open ? "translate-x-0" : "-translate-x-full"}`}>
        <div className="pointer-events-none absolute -left-24 -top-24 h-64 w-64 rounded-full bg-emerald-500/20 blur-3xl" aria-hidden="true" />
        <div className="relative flex items-center gap-3 px-5 py-5">
          {config?.logo ? (
            <img src={config.logo} alt="" className="h-11 w-11 rounded-xl bg-white object-contain p-0.5 ring-2 ring-white/10" />
          ) : (
            <div className="grid h-11 w-11 place-items-center rounded-xl bg-gradient-to-br from-emerald-400 to-emerald-700 font-extrabold text-white">JyA</div>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm font-bold text-white">{config?.nombre ?? "Complejo JyA"}</p>
            <p className="text-xs text-slate-400">Panel de administración</p>
          </div>
        </div>

        <nav className="relative flex-1 space-y-5 overflow-y-auto px-3 pb-4 pt-1" aria-label="Principal">
          {grupos.map((g) => (
            <div key={g.titulo}>
              <p className="mb-1.5 px-3 text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500">{g.titulo}</p>
              <div className="space-y-0.5">
                {g.links.map((l) => (
                  <NavLink
                    key={l.to} to={l.to} end={l.end}
                    className={({ isActive }) =>
                      `group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-200 hover:translate-x-0.5 ${
                        isActive ? "bg-white/10 text-white" : "text-slate-400 hover:bg-white/5 hover:text-white"
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <span className={`absolute left-0 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-emerald-400 transition-all duration-300 ${isActive ? "opacity-100" : "h-0 opacity-0"}`} />
                        <Icon name={l.icon} className={`h-[18px] w-[18px] transition-colors ${isActive ? "text-emerald-400" : "group-hover:text-emerald-300"}`} />
                        <span className="flex-1">{l.label}</span>
                        {l.to === "/admin/verificar" && porVerificar > 0 && (
                          <span className="animate-pulse rounded-full bg-sky-500 px-2 py-0.5 text-xs font-bold text-white" title="Pagos por verificar">
                            {porVerificar}
                          </span>
                        )}
                      </>
                    )}
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        <div className="relative space-y-1 border-t border-white/10 p-3">
          <a href="/" target="_blank" rel="noreferrer"
             className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-slate-400 transition hover:bg-white/5 hover:text-white">
            <Icon name="flecha" className="h-[18px] w-[18px] -rotate-45" /> Ver sitio web
          </a>
          <button onClick={alternarSonido} aria-pressed={sonido}
                  className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm text-slate-400 transition hover:bg-white/5 hover:text-white">
            <Icon name={sonido ? "sonido" : "silencio"} className="h-[18px] w-[18px]" />
            {sonido ? "Aviso sonoro activado" : "Aviso sonoro silenciado"}
          </button>
          <div className="flex items-center gap-1 rounded-xl bg-white/5 p-1.5">
            <NavLink to="/admin/perfil" title="Mi perfil" aria-label="Abrir mi perfil"
                     className={({ isActive }) => `flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1.5 transition-colors ${isActive ? "bg-white/10" : "hover:bg-white/10"}`}>
              <Avatar user={user} className="h-9 w-9 text-sm" />
              <span className="min-w-0 flex-1 text-left">
                <span className="block truncate text-sm font-semibold text-white">{user?.nombre || user?.username}</span>
                <span className="block text-xs text-slate-400">Mi perfil</span>
              </span>
            </NavLink>
            <button onClick={cerrarSesion} aria-label="Cerrar sesión" title="Cerrar sesión"
                    className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white active:scale-90">
              <Icon name="salir" className="h-[18px] w-[18px]" />
            </button>
          </div>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-30 animate-fade-in bg-slate-900/50 backdrop-blur-sm lg:hidden" onClick={() => setOpen(false)} />}

      <main className="px-4 py-6 sm:px-6 lg:ml-64 lg:px-10 lg:py-8 print:ml-0 print:p-0">
        <div key={pathname} className="mx-auto max-w-6xl animate-fade-up">
          <ErrorBoundary key={pathname}><Outlet /></ErrorBoundary>
        </div>
      </main>
    </div>
  );
}
