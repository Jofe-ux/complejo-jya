import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "react-router-dom";
import { api } from "../lib/api";
import { enlace, meta } from "../lib/seo";
import type { Cotizacion, Slot } from "../lib/types";

/** Las llamadas del sitio público nunca envían credenciales del administrador. */
export const pub = <T,>(path: string, opts: Parameters<typeof api>[1] = {}) => api<T>(path, { ...opts, auth: false });

export type Complejo = {
  nombre: string; descripcion: string; logo: string | null; telefono: string; whatsapp: string; email: string;
  direccion: string; mapa_url: string | null; moneda: string; adelanto_modo: "ninguno" | "porcentaje" | "monto";
  adelanto_valor: string; retencion_qr_min: number; retencion_efectivo_min: number;
  cancelacion_horas_min: number; reprogramaciones_max: number;
  aviso: { tipo: "info" | "alerta" | "exito"; texto: string } | null;
};

export type CanchaPub = {
  id: number; nombre: string; tipo: string; descripcion: string; foto: string | null;
  duracion_minima: number; incremento: number; duracion_maxima: number; precio_desde: string | null;
  horarios: { dia_semana: number; apertura: string; cierre: string }[];
};

export type PromoPub = {
  id: number; nombre: string; descripcion: string; resumen: string; imagen: string | null; codigo: string;
  canchas: number[]; dias_semana: number[]; hora_desde: string | null; hora_hasta: string | null;
  fecha_inicio: string | null; fecha_fin: string | null;
};

export type EscuelaPub =
  | { activa: false }
  | {
      activa: true; nombre: string; descripcion: string; horarios: string; requisitos: string; moneda: string;
      categorias: { nombre: string; edad_min: number; edad_max: number; horario: string; entrenador: string; descripcion: string }[];
      tarifas: { modalidad: string; modalidad_display: string; monto: string; detalle: string; categoria: string | null }[];
    };

export type ResenaPub = { autor: string; calificacion: number; comentario: string; respuesta: string; fecha: string; cancha: string | null };
export type ResenasData = { promedio: number | null; total: number; resenas: ResenaPub[] };

export type MetodoPub = {
  tipo: "qr" | "transferencia" | "efectivo"; titulo: string; instrucciones: string;
  imagen_qr: string | null; banco: string; titular: string; numero_cuenta: string;
};
export type MetodosPub = { moneda: string; whatsapp: string; metodos: MetodoPub[] };

export type ReservaPub = {
  codigo: string; cancha: string; cancha_id: number; inicio: string; fin: string; duracion: number;
  estado: "pendiente_pago" | "pago_reportado" | "confirmada" | "cancelada" | "completada" | "no_asistio" | "expirada";
  estado_display: string; metodo_pago: "qr" | "transferencia" | "efectivo" | "";
  precio_original: string; descuento: string; precio_total: string; adelanto_requerido: string;
  expira_en: string | null; moneda: string; whatsapp_comprobante_url: string | null;
  reembolso: "" | "pendiente" | "completado" | "retenido";
  promociones: { nombre: string; monto: string }[];
  puede_cancelar: boolean; puede_reprogramar: boolean; limite_cancelacion: string;
  horas_anticipacion: number; reprogramaciones_restantes: number;
};

const unaHora = 60 * 60 * 1000;
const q = <T,>(key: string[], path: string) => ({
  queryKey: key, queryFn: () => pub<T>(path), staleTime: 5 * 60 * 1000, gcTime: unaHora,
});

export const useComplejo = () => useQuery(q<Complejo>(["pub", "complejo"], "/api/public/complejo/"));
export const useCanchasPub = () => useQuery(q<CanchaPub[]>(["pub", "canchas"], "/api/public/canchas/"));
export const usePromosPub = () => useQuery(q<PromoPub[]>(["pub", "promos"], "/api/public/promociones/"));
export const useResenasPub = () => useQuery(q<ResenasData>(["pub", "resenas"], "/api/public/resenas/"));
export type PaginaMenu = { titulo: string; slug: string; en_menu: boolean; clave: string };
export type FotoPub = { id: number; imagen: string; pie: string };
export const usePaginasPub = () => useQuery(q<PaginaMenu[]>(["pub", "paginas"], "/api/public/paginas/"));
export const useGaleriaPub = () => useQuery(q<FotoPub[]>(["pub", "galeria"], "/api/public/galeria/"));
export const useEscuelaPub = () => useQuery(q<EscuelaPub>(["pub", "escuela"], "/api/public/escuela/"));
export const useMetodosPub = () => useQuery(q<MetodosPub>(["pub", "metodos"], "/api/public/metodos-pago/"));

const DESCRIPCION_BASE = "Reserva tu cancha de fútbol 7 o wally. Elige tu horario, paga tu adelanto y listo.";

/** Título de la pestaña, descripción, vista previa al compartir (Open Graph / X) y dirección canónica.
 *  Con `noindex` se le pide a Google que no muestre la página (privadas, como «Mi reserva»). */
export function usePagina(titulo: string, opciones: { descripcion?: string; noindex?: boolean } = {}) {
  const { data } = useComplejo();
  const { pathname } = useLocation();
  const { descripcion, noindex } = opciones;
  useEffect(() => {
    const nombre = data?.nombre ?? "Complejo Deportivo JyA";
    const completo = titulo ? `${titulo} · ${nombre}` : `${nombre} · Reserva tu cancha en línea`;
    const resumen = (descripcion ?? data?.descripcion ?? DESCRIPCION_BASE).replace(/\s+/g, " ").trim().slice(0, 300);
    const url = `${window.location.origin}${pathname === "/" ? "/" : pathname.replace(/\/$/, "")}`;
    document.title = completo;
    meta("name", "description", resumen);
    meta("name", "application-name", nombre);
    meta("name", "robots", noindex ? "noindex, nofollow" : null);
    meta("property", "og:site_name", nombre);
    meta("property", "og:title", completo);
    meta("property", "og:description", resumen);
    meta("property", "og:url", url);
    meta("property", "og:image", `${window.location.origin}/og-image.png`);
    meta("property", "og:image:alt", nombre);
    meta("name", "twitter:title", completo);
    meta("name", "twitter:description", resumen);
    meta("name", "twitter:image", `${window.location.origin}/og-image.png`);
    enlace("canonical", url);
    return () => meta("name", "robots", null);
  }, [titulo, data?.nombre, data?.descripcion, descripcion, noindex, pathname]);
}

/** Datos estructurados (JSON-LD) para que Google muestre el negocio con su dirección, teléfono y estrellas. */
export function useJsonLd(datos: Record<string, unknown> | null) {
  const texto = datos ? JSON.stringify(datos).replace(/</g, "\\u003c") : "";
  useEffect(() => {
    if (!texto) return;
    const el = document.createElement("script");
    el.type = "application/ld+json";
    el.id = "jsonld-negocio";
    el.textContent = texto;
    document.getElementById("jsonld-negocio")?.remove();
    document.head.appendChild(el);
    return () => el.remove();
  }, [texto]);
}

export type { Cotizacion, Slot };

/** Guarda la reserva en curso solo mientras dura la pestaña (para no perderla al recargar). */
const CLAVE = "jya_reserva_actual";
export const reservaGuardada = (): { codigo: string; telefono: string } | null => {
  try {
    const s = sessionStorage.getItem(CLAVE);
    return s ? JSON.parse(s) : null;
  } catch {
    return null;
  }
};
export const guardarReserva = (r: { codigo: string; telefono: string } | null) => {
  try {
    if (r) sessionStorage.setItem(CLAVE, JSON.stringify(r));
    else sessionStorage.removeItem(CLAVE);
  } catch {
    /* sin almacenamiento */
  }
};

export const DIAS_CORTO = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];

/** «Lun–Dom 08:00–24:00» agrupando días consecutivos con el mismo horario. */
export function resumirHorarios(h: CanchaPub["horarios"]): string[] {
  const f = (t: string) => (t === "00:00" ? "24:00" : t);
  const grupos: { desde: number; hasta: number; a: string; c: string }[] = [];
  for (const x of [...h].sort((a, b) => a.dia_semana - b.dia_semana)) {
    const ult = grupos[grupos.length - 1];
    if (ult && ult.a === x.apertura && ult.c === x.cierre && ult.hasta === x.dia_semana - 1) ult.hasta = x.dia_semana;
    else grupos.push({ desde: x.dia_semana, hasta: x.dia_semana, a: x.apertura, c: x.cierre });
  }
  return grupos.map((g) => `${g.desde === g.hasta ? DIAS_CORTO[g.desde] : `${DIAS_CORTO[g.desde]}–${DIAS_CORTO[g.hasta]}`} ${f(g.a)}–${f(g.c)}`);
}

export const waUrl = (numero: string, texto = "") =>
  `https://wa.me/${numero.replace(/\D/g, "")}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;
