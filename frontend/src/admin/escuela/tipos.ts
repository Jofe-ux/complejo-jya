export type Modalidad = "diario" | "mensual" | "anual";
export type EstadoPago = "al_dia" | "vencido" | "sin_pagos";
export type Metodo = "efectivo" | "qr" | "transferencia";

export type Categoria = {
  id: number; nombre: string; edad_min: number; edad_max: number; horario: string; entrenador: string;
  descripcion: string; activa: boolean; orden: number; alumnos: number;
};

export type Alumno = {
  id: number; nombres: string; apellidos: string; nombre_completo: string; fecha_nacimiento: string; edad: number;
  categoria: number | null; categoria_nombre: string | null; categoria_sugerida: number | null;
  tutor_nombre: string; tutor_telefono: string; tutor_parentesco: string; notas: string; activo: boolean;
  fecha_ingreso: string; pagado_hasta: string | null; estado_pago: EstadoPago;
};

export type Tarifa = {
  id: number; modalidad: Modalidad; categoria: number | null; categoria_nombre: string | null; monto: string; detalle: string; visible: boolean;
};

export type Pago = {
  id: number; alumno: number; alumno_nombre: string; categoria_nombre: string | null; modalidad: Modalidad; monto: string;
  fecha_pago: string; desde: string; hasta: string; metodo: Metodo; nota: string; registrado_por: string;
};

export type ConfigEscuela = { activa: boolean; nombre: string; descripcion: string; horarios: string; requisitos: string };

export type ResumenEscuela = {
  alumnos_activos: number; al_dia: number; vencidos: number; sin_pagos: number; sin_categoria: number;
  por_categoria: { id: number; nombre: string; n: number }[]; ingresos_mes: string;
  ingresos_mes_por_modalidad: Record<string, string>;
};

export const MODALIDADES: [Modalidad, string][] = [["diario", "Diario"], ["mensual", "Mensual"], ["anual", "Anual"]];
export const METODOS: [Metodo, string][] = [["efectivo", "Efectivo"], ["qr", "QR"], ["transferencia", "Transferencia"]];

export const ESTADO_PAGO: Record<EstadoPago, { texto: string; cls: string }> = {
  al_dia: { texto: "Al día", cls: "bg-emerald-100 text-emerald-900" },
  vencido: { texto: "Vencido", cls: "bg-red-100 text-red-800" },
  sin_pagos: { texto: "Sin pagos", cls: "bg-slate-200 text-slate-700" },
};

/** Categorías de uso común, para no empezar de cero. Se pueden cambiar o borrar. */
export const CATEGORIAS_SUGERIDAS = [
  { nombre: "Sub-6", edad_min: 4, edad_max: 6 },
  { nombre: "Sub-8", edad_min: 7, edad_max: 8 },
  { nombre: "Sub-10", edad_min: 9, edad_max: 10 },
  { nombre: "Sub-12", edad_min: 11, edad_max: 12 },
  { nombre: "Sub-14", edad_min: 13, edad_max: 14 },
  { nombre: "Sub-16", edad_min: 15, edad_max: 16 },
];

export const waLink = (tel: string, texto = "") => `https://wa.me/${tel.replace(/\D/g, "")}${texto ? `?text=${encodeURIComponent(texto)}` : ""}`;
