import { lazy, Suspense, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../lib/api";
import { bs } from "../../lib/fecha";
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

function Dato({ t, v, cls = "" }: { t: string; v: string | number; cls?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-3 shadow-sm shadow-slate-900/[0.04] sm:p-4">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{t}</p>
      <p className={`text-xl font-extrabold sm:text-2xl ${cls}`}>{v}</p>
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
        <Dato t="Alumnos activos" v={r?.alumnos_activos ?? "–"} />
        <Dato t="Pagos al día" v={r?.al_dia ?? "–"} cls="text-emerald-700" />
        <Dato t="Por cobrar" v={r ? r.vencidos + r.sin_pagos : "–"} cls={r && r.vencidos + r.sin_pagos > 0 ? "text-red-600" : ""} />
        <Dato t="Cobrado este mes" v={r ? bs(r.ingresos_mes) : "–"} />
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
