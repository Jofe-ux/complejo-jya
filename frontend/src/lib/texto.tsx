import { Fragment, ReactNode } from "react";

/**
 * Interpretador de texto con formato simple. NO usa HTML: todo se dibuja como elementos de React,
 * así que un texto como «<script>» se muestra tal cual y no se ejecuta nunca.
 *
 * Soporta: # títulos (## y ###), listas con «- » o «1. », **negrita**, *cursiva* y [enlaces](https://…).
 * Solo se aceptan enlaces http(s), mailto, tel o internos (/ruta).
 */
const ENLACE_SEGURO = /^(https?:\/\/|mailto:|tel:|\/(?!\/))/i;

function enLinea(texto: string, base = ""): ReactNode[] {
  const partes = texto.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*|\[[^\]]+\]\([^)\s]+\))/g);
  return partes.filter((p) => p !== "").map((p, i) => {
    const k = `${base}${i}`;
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4) return <strong key={k}>{enLinea(p.slice(2, -2), k)}</strong>;
    if (p.startsWith("*") && p.endsWith("*") && p.length > 2) return <em key={k}>{enLinea(p.slice(1, -1), k)}</em>;
    const m = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(p);
    if (m) {
      if (!ENLACE_SEGURO.test(m[2])) return <Fragment key={k}>{m[1]}</Fragment>;
      const externo = /^https?:/i.test(m[2]);
      return (
        <a key={k} href={m[2]} className="font-medium text-emerald-700 underline underline-offset-2 hover:text-emerald-900"
           {...(externo ? { target: "_blank", rel: "noopener noreferrer" } : {})}>{m[1]}</a>
      );
    }
    return <Fragment key={k}>{p}</Fragment>;
  });
}

type Bloque =
  | { t: "h"; nivel: 2 | 3 | 4; texto: string }
  | { t: "p"; lineas: string[] }
  | { t: "ul" | "ol"; items: string[] };

function bloques(src: string): Bloque[] {
  const out: Bloque[] = [];
  let actual: Bloque | null = null;
  const cerrar = () => { actual = null; };
  for (const bruta of src.replace(/\r\n?/g, "\n").split("\n")) {
    const l = bruta.trimEnd();
    if (!l.trim()) { cerrar(); continue; }
    const h = /^(#{1,3})\s+(.+)$/.exec(l);
    if (h) { out.push({ t: "h", nivel: (h[1].length + 1) as 2 | 3 | 4, texto: h[2] }); cerrar(); continue; }
    const ul = /^\s*[-*]\s+(.+)$/.exec(l);
    const ol = /^\s*\d+[.)]\s+(.+)$/.exec(l);
    if (ul || ol) {
      const tipo = ul ? "ul" : "ol";
      if (!actual || actual.t !== tipo) { actual = { t: tipo, items: [] }; out.push(actual); }
      actual.items.push((ul ?? ol)![1]);
      continue;
    }
    if (!actual || actual.t !== "p") { actual = { t: "p", lineas: [] }; out.push(actual); }
    actual.lineas.push(l);
  }
  return out;
}

export function Texto({ children, className = "" }: { children: string; className?: string }) {
  return (
    <div className={`space-y-4 leading-relaxed text-slate-700 ${className}`}>
      {bloques(children).map((b, i) => {
        if (b.t === "h") {
          const cls = { 2: "mt-6 text-2xl font-bold text-slate-900", 3: "mt-4 text-xl font-bold text-slate-900", 4: "mt-3 text-lg font-semibold text-slate-900" }[b.nivel];
          const H = `h${b.nivel}` as "h2" | "h3" | "h4";
          return <H key={i} className={cls}>{enLinea(b.texto, `h${i}`)}</H>;
        }
        if (b.t === "p") {
          return <p key={i}>{b.lineas.map((x, j) => <Fragment key={j}>{j > 0 && <br />}{enLinea(x, `p${i}-${j}`)}</Fragment>)}</p>;
        }
        const Lista = b.t;
        return <Lista key={i} className={`space-y-1 pl-6 ${b.t === "ul" ? "list-disc" : "list-decimal"}`}>{b.items.map((x, j) => <li key={j}>{enLinea(x, `l${i}-${j}`)}</li>)}</Lista>;
      })}
    </div>
  );
}
