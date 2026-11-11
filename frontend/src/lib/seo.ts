import { useEffect } from "react";

/** Crea o actualiza una etiqueta <meta>. Con `null` la quita. */
export function meta(attr: "name" | "property", clave: string, contenido: string | null) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${clave}"]`);
  if (contenido === null) { el?.remove(); return; }
  if (!el) { el = document.createElement("meta"); el.setAttribute(attr, clave); document.head.appendChild(el); }
  el.content = contenido;
}

/** Crea o actualiza una etiqueta <link rel="...">. */
export function enlace(rel: string, href: string) {
  let el = document.head.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`);
  if (!el) { el = document.createElement("link"); el.rel = rel; document.head.appendChild(el); }
  el.href = href;
}

/** Que los buscadores no indexen esta pantalla (panel de administración). */
export function useNoIndex() {
  useEffect(() => {
    meta("name", "robots", "noindex, nofollow");
    return () => meta("name", "robots", null);
  }, []);
}
