/** Todo el sistema trabaja en hora de Bolivia (UTC-4, sin horario de verano). */
export const TZ = "America/La_Paz";

const fmt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-BO", { timeZone: TZ, ...o });

export function hoy(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date());
}

export function sumarDias(fecha: string, n: number): string {
  const [y, m, d] = fecha.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function hora(iso: string): string {
  return fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

export function fechaCorta(iso: string): string {
  return fmt({ weekday: "short", day: "2-digit", month: "short" }).format(new Date(iso));
}

export function fechaHora(iso: string): string {
  return `${fechaCorta(iso)}, ${hora(iso)}`;
}

/** "lunes, 16 de noviembre" a partir de AAAA-MM-DD. */
export function fechaLarga(f: string): string {
  return new Intl.DateTimeFormat("es-BO", {
    timeZone: "UTC", weekday: "long", day: "numeric", month: "long",
  }).format(new Date(`${f}T12:00:00Z`));
}

/** "2026-11-16T18:00" (hora de Bolivia) → ISO con offset. */
export function aIso(local: string): string {
  return `${local.length === 16 ? local + ":00" : local}-04:00`;
}

/** ISO → valor para <input type="datetime-local"> en hora de Bolivia. */
export function aInputLocal(iso: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** «15 nov 2026» a partir de AAAA-MM-DD (sin cambios de zona horaria). */
export const fechaDia = (f: string) =>
  new Intl.DateTimeFormat("es-BO", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" }).format(new Date(`${f}T00:00:00Z`));

export const capitalizar = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const bs = (v: string | number | null | undefined) =>
  `Bs ${Number(v ?? 0).toLocaleString("es-BO", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];

export const hhmm = (t: string) => t.slice(0, 5);

export const duracionTexto = (min: number) => {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return [h ? `${h} h` : "", m ? `${m} min` : ""].filter(Boolean).join(" ");
};
