import { useState } from "react";
import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { bs, capitalizar, fechaHora, fechaLarga, hora } from "../../lib/fecha";
import { Icon, type IconName } from "../../lib/iconos";
import { useContar } from "../../lib/contar";
import type { Reserva, Resumen } from "../../lib/types";
import { useAuth } from "../auth";
import { useCanchas } from "../hooks";
import { DetalleReservaModal, NuevaReservaModal } from "../reservas-ui";
import { Button, Card, Empty, EstadoBadge, Loading } from "../ui";

const tonos = {
  emerald: "bg-emerald-100 text-emerald-700",
  sky: "bg-sky-100 text-sky-700",
  amber: "bg-amber-100 text-amber-700",
  violet: "bg-violet-100 text-violet-700",
  rose: "bg-rose-100 text-rose-700",
};

function Stat({ label, value, to, tone, icon, urgente = false }: {
  label: string; value: string | number; to?: string; tone: keyof typeof tonos; icon: IconName; urgente?: boolean;
}) {
  const animado = useContar(typeof value === "number" ? value : 0);
  const inner = (
    <Card className={`group relative h-full overflow-hidden p-5 transition-all duration-300 ${to ? "hover:-translate-y-1 hover:shadow-lg hover:shadow-slate-900/10" : ""} ${urgente ? "ring-2 ring-sky-400/50" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[13px] font-semibold text-slate-500">{label}</p>
          <p className="mt-2 text-3xl font-extrabold tracking-tight tabular-nums text-slate-900">{typeof value === "number" ? animado : value}</p>
        </div>
        <span className={`grid h-11 w-11 place-items-center rounded-2xl transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 ${tonos[tone]}`}>
          <Icon name={icon} className="h-5 w-5" />
        </span>
      </div>
      {to && (
        <p className="mt-3 flex items-center gap-1 text-xs font-semibold text-slate-400 transition-colors group-hover:text-emerald-700">
          Ver detalle <Icon name="flecha" className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
        </p>
      )}
    </Card>
  );
  return to ? <Link to={to} className="block">{inner}</Link> : inner;
}

export default function Dashboard() {
  const { user } = useAuth();
  const { data, isLoading } = useQuery({
    queryKey: ["resumen"], queryFn: () => api<Resumen>("/api/resumen/"), refetchInterval: 30_000,
  });
  const canchas = useCanchas();
  const [nueva, setNueva] = useState(false);
  const [ver, setVer] = useState<Reserva | null>(null);

  if (isLoading || !data) return <Loading />;

  const nombre = (user?.nombre || user?.username || "").split(" ")[0];
  const h = new Date().getHours();
  const saludo = h < 12 ? "Buenos días" : h < 19 ? "Buenas tardes" : "Buenas noches";

  return (
    <>
      <section className="relative mb-7 overflow-hidden rounded-3xl bg-gradient-to-br from-emerald-900 via-emerald-800 to-slate-900 p-6 text-white shadow-lg shadow-emerald-950/20 sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-lime-300/20 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-0 opacity-[0.07]" aria-hidden="true"
             style={{ backgroundImage: "repeating-linear-gradient(90deg, transparent 0 59px, #fff 59px 60px)" }} />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-sm font-medium text-emerald-200">{capitalizar(fechaLarga(data.fecha))}</p>
            <h1 className="mt-1 text-3xl font-extrabold tracking-tight sm:text-4xl">{saludo}{nombre ? `, ${nombre}` : ""} 👋</h1>
            <p className="mt-2 max-w-md text-sm text-emerald-100/90">
              {data.reservas_hoy > 0
                ? `Hoy tienes ${data.reservas_hoy} ${data.reservas_hoy === 1 ? "reserva" : "reservas"} en las canchas.`
                : "Hoy todavía no hay reservas. Buen momento para promocionar un horario."}
              {data.por_verificar > 0 && ` Hay ${data.por_verificar} ${data.por_verificar === 1 ? "pago" : "pagos"} esperando tu revisión.`}
            </p>
          </div>
          <Button onClick={() => setNueva(true)} className="!bg-white !bg-none !text-emerald-900 shadow-lg hover:!bg-emerald-50">
            <Icon name="plus" className="h-4 w-4" /> Nueva reserva
          </Button>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Reservas de hoy" value={data.reservas_hoy} to="/admin/calendario" tone="emerald" icon="calendar" />
        <Stat label="Pagos por verificar" value={data.por_verificar} to="/admin/verificar" tone="sky" icon="verificar" urgente={data.por_verificar > 0} />
        <Stat label="Esperando pago" value={data.pendientes_pago} tone="amber" icon="reloj" />
        <Stat label="Cobrado hoy" value={bs(data.ingresos_hoy)} tone="violet" icon="dinero" />
        {data.resenas_pendientes > 0 && (
          <Stat label="Reseñas por revisar" value={data.resenas_pendientes} to="/admin/resenas" tone="rose" icon="star" />
        )}
        {data.devoluciones_pendientes > 0 && (
          <Stat label="Devoluciones pendientes" value={data.devoluciones_pendientes} to="/admin/verificar" tone="amber" icon="wallet" />
        )}
      </div>

      <div className="lista-anim mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {([
          ["/admin/calendario", "Calendario", "calendar", "from-emerald-500 to-emerald-700"],
          ["/admin/escuela", "Escuela de fútbol", "balon", "from-lime-400 to-emerald-600"],
          ["/admin/asistente", "Asistente IA", "chat", "from-violet-500 to-indigo-600"],
          ["/admin/caja", "Caja", "wallet", "from-sky-500 to-blue-600"],
        ] as [string, string, IconName, string][]).map(([to, t, ic, g]) => (
          <Link key={to} to={to} className="group flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-lg hover:shadow-slate-900/10 active:scale-[0.98]">
            <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-white shadow-md transition-transform duration-300 group-hover:rotate-6 group-hover:scale-110 ${g}`}><Icon name={ic} className="h-5 w-5" /></span>
            <span className="min-w-0 text-sm font-bold leading-tight text-slate-800">{t}</span>
          </Link>
        ))}
      </div>

      <div className="mb-3 mt-9 flex items-center justify-between">
        <h2 className="text-lg font-bold tracking-tight">Próximas reservas</h2>
        <Link to="/admin/reservas" className="group flex items-center gap-1 text-sm font-semibold text-emerald-700 hover:text-emerald-900">
          Ver todas <Icon name="flecha" className="h-4 w-4 transition-transform group-hover:translate-x-1" />
        </Link>
      </div>
      <Card className="overflow-hidden">
        {data.proximas.length === 0 ? (
          <Empty icon="calendar">No hay reservas próximas.</Empty>
        ) : (
          <ul className="divide-y divide-slate-100">
            {data.proximas.map((r) => (
              <li key={r.id}>
                <button onClick={() => setVer(r)} className="group flex w-full flex-wrap items-center justify-between gap-3 px-5 py-4 text-left transition-colors hover:bg-emerald-50/50">
                  <div className="flex items-center gap-4">
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-slate-100 text-sm font-bold text-slate-600 transition-colors group-hover:bg-emerald-100 group-hover:text-emerald-800">
                      {r.cliente_nombre.trim().charAt(0).toUpperCase()}
                    </span>
                    <div>
                      <p className="font-semibold text-slate-900">{r.cliente_nombre}</p>
                      <p className="text-sm text-slate-500">{r.cancha_nombre} · {fechaHora(r.inicio)} – {hora(r.fin)}</p>
                    </div>
                  </div>
                  <EstadoBadge estado={r.estado} texto={r.estado_display} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {nueva && canchas.data && <NuevaReservaModal canchas={canchas.data} onClose={() => setNueva(false)} />}
      {ver && <DetalleReservaModal reserva={ver} onClose={() => setVer(null)} />}
    </>
  );
}
