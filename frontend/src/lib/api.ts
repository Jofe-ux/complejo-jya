import { toast } from "./toast";

export const API_URL: string = import.meta.env.VITE_API_URL ?? "http://localhost:8000";
const KEY = "jya_tokens";

type Tokens = { access: string; refresh: string };

export function getTokens(): Tokens | null {
  try {
    const s = localStorage.getItem(KEY);
    return s ? (JSON.parse(s) as Tokens) : null;
  } catch {
    return null;
  }
}

export function setTokens(t: Tokens | null) {
  try {
    if (t) localStorage.setItem(KEY, JSON.stringify(t));
    else localStorage.removeItem(KEY);
  } catch {
    /* almacenamiento no disponible */
  }
}

export class ApiError extends Error {
  status: number;
  data: unknown;
  constructor(status: number, data: unknown) {
    super(errorMessage(data) || `Error ${status}`);
    this.status = status;
    this.data = data;
  }
}

/** Convierte las respuestas de error de DRF en un texto legible. */
export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e == null) return "";
  if (typeof e === "string") return e;
  if (Array.isArray(e)) return e.map(errorMessage).filter(Boolean).join(" ");
  if (typeof e === "object") {
    const o = e as Record<string, unknown>;
    if (typeof o.detail === "string") return o.detail;
    return Object.entries(o)
      .map(([k, v]) => {
        const msg = errorMessage(v);
        return k === "non_field_errors" ? msg : `${k}: ${msg}`;
      })
      .join(" · ");
  }
  if (e instanceof Error) return e.message;
  return String(e);
}

type Opts = {
  method?: string;
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  auth?: boolean;
  /** Devuelve el cuerpo como archivo (descargas). */
  blob?: boolean;
  /** Texto de la notificación al terminar bien una acción; `false` la silencia. */
  mensaje?: string | false;
};

const MENSAJE_POR_METODO: Record<string, string> = {
  POST: "Listo, la acción se realizó correctamente",
  PUT: "Cambios guardados correctamente",
  PATCH: "Cambios guardados correctamente",
  DELETE: "Eliminado correctamente",
};

let refreshing: Promise<boolean> | null = null;

async function doRefresh(): Promise<boolean> {
  const t = getTokens();
  if (!t) return false;
  try {
    const res = await fetch(`${API_URL}/api/auth/refresh/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh: t.refresh }),
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { access: string; refresh?: string };
    setTokens({ access: data.access, refresh: data.refresh ?? t.refresh });
    return true;
  } catch {
    return false;
  }
}

export async function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const url = new URL(API_URL + path, window.location.origin);
  for (const [k, v] of Object.entries(opts.query ?? {})) {
    if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  }
  const metodo = (opts.method ?? "GET").toUpperCase();
  // Toda acción que modifica algo desde el panel avisa con una notificación (éxito o error).
  const notifica = metodo !== "GET" && opts.auth !== false && opts.mensaje !== false;
  const send = () => {
    const headers: Record<string, string> = {};
    const tokens = getTokens();
    if (opts.auth !== false && tokens) headers.Authorization = `Bearer ${tokens.access}`;
    let body: BodyInit | undefined;
    if (opts.body instanceof FormData) body = opts.body;
    else if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.body);
    }
    return fetch(url, { method: metodo, headers, body });
  };

  let res = await send();
  if (res.status === 401 && opts.auth !== false && getTokens()) {
    refreshing ??= doRefresh().finally(() => {
      refreshing = null;
    });
    if (await refreshing) res = await send();
    else {
      setTokens(null);
      window.dispatchEvent(new Event("jya:logout"));
    }
  }
  if (!res.ok) {
    let data: unknown = null;
    try {
      data = await res.json();
    } catch {
      /* sin cuerpo */
    }
    const err = new ApiError(res.status, data);
    if (notifica && res.status !== 401) toast.error(err.message);
    throw err;
  }
  if (notifica && opts.mensaje !== false) {
    toast.ok(opts.mensaje ?? MENSAJE_POR_METODO[metodo] ?? "Listo");
  }
  if (res.status === 204) return undefined as T;
  if (opts.blob) return (await res.blob()) as T;
  return (await res.json()) as T;
}

export type Page<T> = { count: number; next: string | null; previous: string | null; results: T[] };
