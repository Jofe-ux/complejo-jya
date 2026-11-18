import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { bs } from "../../lib/fecha";
import { useContar } from "../../lib/contar";
import { Icon, type IconName } from "../../lib/iconos";
import { Loading, PageHeader } from "../ui";
import type { ResumenEscuela } from "../escuela/tipos";

const Alumnos = lazy(() => import("../escuela/Alumnos"));
const Categorias = lazy(() => import("../escuela/Categorias"));
const Pagos = lazy(() => import("../escuela/Pagos"));
const Ajustes = lazy(() => import("../escuela/Ajustes"));

const PESTANAS = [
  ["alumnos", "Alumnos"], ["categorias", "Categorías"], ["pagos", "Pagos"], ["ajustes", "Ajustes"],
] as const;
type Pestana = (typeof PESTANAS)[number][0];

function Dato({ t, v, cls = "", icon, tono }: { t: string; v: string | number; cls?: string; icon: IconName; tono: string }) {
  const n = useContar(typeof v === "number" ? v : 0);
  return (
    <div className="group flex items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm shadow-slate-900/[0.04] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-lg sm:p-4">
      <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-6 ${tono}`}><Icon name={icon} className="h-5 w-5" /></span>
      <div className="min-w-0">
        <p className="truncate text-[11px] font-semibold uppercase tracking-wider text-slate-400">{t}</p>
        <p className={`truncate text-xl font-extrabold tabular-nums sm:text-2xl ${cls}`}>{typeof v === "number" ? n : v}</p>
      </div>
    </div>
  );
}

export default function Escuela() {
  const [tab, setTab] = useState<Pestana>("alumnos");
  const { data: r } = useQuery({ queryKey: ["escuela", "resumen"], queryFn: () => api<ResumenEscuela>("/api/escuela/resumen/") });

  return (
    <>
      <PageHeader title="Escuela de fútbol" subtitle="Alumnos por categoría y control de pagos diarios, mensuales y anuales." />
      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Dato t="Alumnos activos" v={r?.alumnos_activos ?? "–"} icon="users" tono="bg-emerald-100 text-emerald-700" />
        <Dato t="Pagos al día" v={r?.al_dia ?? "–"} cls="text-emerald-700" icon="verificar" tono="bg-lime-100 text-lime-700" />
        <Dato t="Por cobrar" v={r ? r.vencidos + r.sin_pagos : "–"} cls={r && r.vencidos + r.sin_pagos > 0 ? "text-red-600" : ""} icon="alerta" tono="bg-rose-100 text-rose-700" />
        <Dato t="Cobrado este mes" v={r ? bs(r.ingresos_mes) : "–"} icon="wallet" tono="bg-violet-100 text-violet-700" />
      </div>
      <div role="tablist" aria-label="Secciones de la escuela" className="mb-5 flex gap-1 overflow-x-auto rounded-2xl bg-slate-200/60 p-1">
        {PESTANAS.map(([id, texto]) => (
          <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                  className={`flex-1 whitespace-nowrap rounded-xl px-3 py-2 text-sm font-semibold transition ${tab === id ? "bg-white text-emerald-800 shadow-sm" : "text-slate-600 hover:text-slate-900"}`}>{texto}</button>
        ))}
      </div>
      <Suspense fallback={<Loading />}>
        {tab === "alumnos" && <Alumnos />}
        {tab === "categorias" && <Categorias />}
        {tab === "pagos" && <Pagos />}
        {tab === "ajustes" && <Ajustes />}
      </Suspense>
    </>
  );
}
