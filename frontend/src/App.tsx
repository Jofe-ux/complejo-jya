import { lazy, Suspense, useEffect } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, RequireAuth } from "./admin/auth";
import { useComplejo } from "./public/datos";
import { enlace } from "./lib/seo";

// Carga diferida por ruta: el visitante del sitio no descarga el panel, y el panel no descarga el sitio.
const PublicLayout = lazy(() => import("./public/Layout"));
const Inicio = lazy(() => import("./public/Inicio"));
const CanchasPage = lazy(() => import("./public/Canchas"));
const PromocionesPage = lazy(() => import("./public/PromocionesPage"));
const Reservar = lazy(() => import("./public/Reservar"));
const MiReserva = lazy(() => import("./public/MiReserva"));
const ResenasPage = lazy(() => import("./public/ResenasPage"));
const PaginaPublica = lazy(() => import("./public/PaginaPublica"));
const GaleriaPublica = lazy(() => import("./public/GaleriaPublica"));
const EscuelaPage = lazy(() => import("./public/EscuelaPage"));

const Layout = lazy(() => import("./admin/Layout"));
const Login = lazy(() => import("./admin/pages/Login"));
const Dashboard = lazy(() => import("./admin/pages/Dashboard"));
const Calendario = lazy(() => import("./admin/pages/Calendario"));
const Reservas = lazy(() => import("./admin/pages/Reservas"));
const Clientes = lazy(() => import("./admin/pages/Clientes"));
const Canchas = lazy(() => import("./admin/pages/Canchas"));
const CanchaDetalle = lazy(() => import("./admin/pages/CanchaDetalle"));
const Bloqueos = lazy(() => import("./admin/pages/Bloqueos"));
const Verificar = lazy(() => import("./admin/pages/Verificar"));
const Caja = lazy(() => import("./admin/pages/Caja"));
const Promociones = lazy(() => import("./admin/pages/Promociones"));
const ResenasAdmin = lazy(() => import("./admin/pages/Resenas"));
const Reportes = lazy(() => import("./admin/pages/Reportes"));
const Paginas = lazy(() => import("./admin/pages/Paginas"));
const Galeria = lazy(() => import("./admin/pages/Galeria"));
const Configuracion = lazy(() => import("./admin/pages/Configuracion"));
const Perfil = lazy(() => import("./admin/pages/Perfil"));
const Escuela = lazy(() => import("./admin/pages/Escuela"));
const Asistente = lazy(() => import("./admin/pages/Asistente"));

function Espera() {
  return (
    <div role="status" aria-label="Cargando" className="grid min-h-[40vh] place-items-center">
      <svg className="h-8 w-8 animate-spin text-emerald-600" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <circle cx="12" cy="12" r="10" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
        <path d="M22 12a10 10 0 0 0-10-10" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </div>
  );
}

function NoEncontrada() {
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center">
      <p className="text-6xl" aria-hidden="true">🥅</p>
      <h1 className="mt-4 text-2xl font-bold">No encontramos esa página</h1>
      <p className="mt-2 text-slate-600">Puede que el enlace esté mal escrito.</p>
      <a href="/" className="mt-6 inline-block rounded-xl bg-emerald-700 px-5 py-3 font-semibold text-white hover:bg-emerald-800">Volver al inicio</a>
    </div>
  );
}

/** En el sitio público, descarga en segundo plano las pantallas que casi siempre se visitan después. */
function PrecargaPublica() {
  const { pathname } = useLocation();
  useEffect(() => {
    if (pathname.startsWith("/admin")) return;
    const precargar = () => { void import("./public/Reservar"); void import("./public/Canchas"); void import("./public/MiReserva"); };
    const w = window as Window & { requestIdleCallback?: (f: () => void) => number };
    if (w.requestIdleCallback) w.requestIdleCallback(precargar);
    else setTimeout(precargar, 1500);
  }, [pathname]);
  return null;
}

/** Pone el logo que subió el administrador como ícono de la pestaña (y de «añadir a inicio»).
 *  Se usa directamente la imagen guardada: así no depende de que el servidor regenere el ícono ni de cachés viejas. */
function IconoDelSitio() {
  const { data } = useComplejo();
  const logo = data?.logo;
  useEffect(() => {
    if (!logo) return;
    document.head.querySelectorAll('link[rel="icon"]').forEach((el) => el.remove());
    enlace("icon", logo);
    enlace("apple-touch-icon", logo);
  }, [logo]);
  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <IconoDelSitio />
      <PrecargaPublica />
      <Suspense fallback={<Espera />}>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route path="/" element={<Inicio />} />
            <Route path="/canchas" element={<CanchasPage />} />
            <Route path="/promociones" element={<PromocionesPage />} />
            <Route path="/reservar" element={<Reservar />} />
            <Route path="/mi-reserva" element={<MiReserva />} />
            <Route path="/resenas" element={<ResenasPage />} />
            <Route path="/galeria" element={<GaleriaPublica />} />
            <Route path="/escuela" element={<EscuelaPage />} />
            <Route path="/p/:slug" element={<PaginaPublica />} />
            <Route path="*" element={<NoEncontrada />} />
          </Route>
          <Route path="/admin/login" element={<Login />} />
          <Route path="/admin" element={<RequireAuth><Layout /></RequireAuth>}>
            <Route index element={<Dashboard />} />
            <Route path="calendario" element={<Calendario />} />
            <Route path="verificar" element={<Verificar />} />
            <Route path="caja" element={<Caja />} />
            <Route path="promociones" element={<Promociones />} />
            <Route path="resenas" element={<ResenasAdmin />} />
            <Route path="reportes" element={<Reportes />} />
            <Route path="paginas" element={<Paginas />} />
            <Route path="galeria" element={<Galeria />} />
            <Route path="reservas" element={<Reservas />} />
            <Route path="clientes" element={<Clientes />} />
            <Route path="canchas" element={<Canchas />} />
            <Route path="canchas/:id" element={<CanchaDetalle />} />
            <Route path="bloqueos" element={<Bloqueos />} />
            <Route path="configuracion" element={<Configuracion />} />
            <Route path="perfil" element={<Perfil />} />
            <Route path="escuela" element={<Escuela />} />
            <Route path="asistente" element={<Asistente />} />
          </Route>
        </Routes>
      </Suspense>
    </AuthProvider>
  );
}
