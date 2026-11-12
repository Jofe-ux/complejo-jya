export type Horario = { id: number; cancha: number; dia_semana: number; apertura: string; cierre: string };

export type Tarifa = {
  id: number;
  cancha: number;
  dia_semana: number | null;
  hora_inicio: string;
  hora_fin: string;
  precio_hora: string;
};

export type Cancha = {
  id: number;
  nombre: string;
  tipo: "futbol7" | "wally" | "otro";
  descripcion: string;
  foto: string | null;
  activa: boolean;
  orden: number;
  duracion_minima: number;
  incremento: number;
  duracion_maxima: number;
  adelanto_modo: "" | "ninguno" | "porcentaje" | "monto";
  adelanto_valor: string | null;
  horarios: Horario[];
  tarifas: Tarifa[];
};

export type Cliente = {
  id: number;
  nombre: string;
  telefono: string;
  email: string;
  documento: string;
  notas: string;
  activo: boolean;
  creado: string;
  reservas_total?: number;
  reservas_count?: number;
  ultima_reserva?: string | null;
};

export type EstadoReserva =
  | "pendiente_pago"
  | "pago_reportado"
  | "confirmada"
  | "cancelada"
  | "completada"
  | "no_asistio"
  | "expirada";

export type MetodoPagoTipo = "qr" | "transferencia" | "efectivo";

export type PagoReserva = {
  id: number;
  tipo: "adelanto" | "saldo" | "reembolso";
  tipo_display: string;
  monto: string;
  metodo: MetodoPagoTipo;
  fecha: string;
  comprobante: string | null;
  notas: string;
};

export type PagoCaja = PagoReserva & { reserva: number; reserva_codigo: string; cliente_nombre: string };

export type Caja = {
  desde: string;
  hasta: string;
  ingresos: string;
  reembolsos: string;
  neto: string;
  por_metodo: Partial<Record<MetodoPagoTipo, string>>;
  pagos: PagoCaja[];
};

export type MetodoPago = {
  id: number;
  tipo: MetodoPagoTipo;
  tipo_display: string;
  activo: boolean;
  titulo: string;
  instrucciones: string;
  imagen_qr: string | null;
  banco: string;
  titular: string;
  numero_cuenta: string;
};

export type EventoReserva = { id: number; fecha: string; accion: string; detalle: string; usuario: string | null };

export type Reserva = {
  promociones: { id: number; nombre: string; codigo: string; monto: string }[];
  reembolso: "" | "pendiente" | "completado" | "retenido";
  reembolso_display: string;
  eventos: EventoReserva[];
  pagos: PagoReserva[];
  pagado: string;
  saldo: string;
  id: number;
  codigo: string;
  cancha: number;
  cancha_nombre: string;
  cliente: number;
  cliente_nombre: string;
  cliente_telefono: string;
  inicio: string;
  fin: string;
  precio_original: string;
  descuento: string;
  precio_total: string;
  adelanto_requerido: string;
  estado: EstadoReserva;
  estado_display: string;
  origen: string;
  origen_display: string;
  metodo_pago: string;
  expira_en: string | null;
  reprogramaciones: number;
  notas: string;
  creado: string;
};

export type Bloqueo = {
  id: number;
  cancha: number | null;
  cancha_nombre: string;
  inicio: string;
  fin: string;
  motivo: string;
};

export type CalendarioCancha = {
  cancha: Pick<Cancha, "id" | "nombre" | "tipo" | "duracion_minima" | "incremento" | "duracion_maxima">;
  ventana: { inicio: string; fin: string } | null;
  reservas: Reserva[];
  bloqueos: { id: number; inicio: string; fin: string; motivo: string }[];
  recurrentes: SesionRecurrente[];
};

/** Horario fijo semanal (escuela, grupo de adultos…). El monto es opcional. */
export type ReservaRecurrente = {
  id: number; cancha: number; cancha_nombre: string; nombre: string; responsable: string; telefono: string;
  dias_semana: number[]; hora_inicio: string; duracion_min: number; fecha_inicio: string; fecha_fin: string | null;
  monto: string | null; activa: boolean; fechas_omitidas: string[]; notas: string; creado: string; proxima: string | null;
};

/** Una sesión concreta de una reserva recurrente, tal como aparece en el calendario. */
export type SesionRecurrente = {
  regla: number; nombre: string; responsable: string; telefono: string; fecha: string;
  inicio: string; fin: string; monto: string | null; notas: string;
};

export type Configuracion = {
  nombre: string;
  logo: string | null;
  descripcion: string;
  telefono: string;
  whatsapp: string;
  email: string;
  direccion: string;
  ubicacion_url: string;
  moneda: string;
  adelanto_modo: "ninguno" | "porcentaje" | "monto";
  adelanto_valor: string;
  retencion_qr_min: number;
  retencion_efectivo_min: number;
  cancelacion_horas_min: number;
  reprogramaciones_max: number;
};

export type Resumen = {
  fecha: string;
  reservas_hoy: number;
  por_verificar: number;
  pendientes_pago: number;
  devoluciones_pendientes: number;
  resenas_pendientes: number;
  ingresos_hoy: string;
  proximas: Reserva[];
};

export type Slot = {
  inicio: string;
  fin: string;
  disponible: boolean;
  precio: string | null;
  precio_final?: string | null;
  descuento?: string | null;
};

export type TipoPromocion = "porcentaje" | "monto" | "hora_gratis";

export type Promocion = {
  id: number;
  nombre: string;
  descripcion: string;
  activa: boolean;
  tipo: TipoPromocion;
  valor: string;
  canchas: number[];
  dias_semana: number[];
  hora_desde: string | null;
  hora_hasta: string | null;
  fecha_inicio: string | null;
  fecha_fin: string | null;
  codigo: string;
  duracion_minima_min: number;
  min_reservas_previas: number;
  usos_max: number | null;
  usos_max_por_cliente: number | null;
  acumulable: boolean;
  mostrar_en_sitio: boolean;
  imagen: string | null;
  usos: number;
  usos_vigentes: number;
  estado: "vigente" | "programada" | "vencida" | "inactiva" | "agotada";
  resumen: string;
};

export type Cotizacion = {
  inicio: string;
  fin: string;
  precio_original: string;
  descuento: string;
  precio_total: string;
  adelanto: string;
  promociones: { nombre: string; monto: string; codigo: string }[];
  cupon: { codigo: string; valido: boolean; aplicado: boolean; mensaje: string } | null;
};
