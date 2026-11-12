import { FormEvent, useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import type { Configuracion as Config } from "../../lib/types";
import { MetodosPago } from "../MetodosPago";
import { Button, Card, ErrorBox, Field, ImagenField, inputCls, Loading, PageHeader } from "../ui";

function Seccion({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <Card className="p-5">
      <h2 className="mb-4 text-base font-semibold">{titulo}</h2>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </Card>
  );
}

export default function Configuracion() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["config"], queryFn: () => api<Config>("/api/configuracion/") });
  const [f, setF] = useState<Config | null>(null);
  const [logo, setLogo] = useState<File | null>(null);
  const [quitarLogo, setQuitarLogo] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);

  useEffect(() => { if (data && !f) setF(data); }, [data, f]);

  const guardar = useMutation({
    mutationFn: () => {
      const { logo: _logo, ...resto } = f!;
      if (logo) {
        const fd = new FormData();
        for (const [k, v] of Object.entries(resto)) fd.append(k, String(v ?? ""));
        fd.append("logo", logo);
        return api<Config>("/api/configuracion/", { method: "PATCH", body: fd });
      }
      return api<Config>("/api/configuracion/", { method: "PATCH", body: quitarLogo ? { ...resto, quitar_logo: true } : resto });
    },
    onSuccess: (d) => { qc.setQueryData(["config"], d); setF(d); setLogo(null); setQuitarLogo(false); setOk(true); },
    onError: (e) => { setError(errorMessage(e)); setOk(false); },
  });

  if (isLoading || !f) return <Loading />;
  const txt = (k: keyof Config) => (e: { target: { value: string } }) => { setOk(false); setF({ ...f, [k]: e.target.value }); };
  const num = (k: keyof Config) => (e: { target: { value: string } }) => { setOk(false); setF({ ...f, [k]: Number(e.target.value) }); };
  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); setOk(false); guardar.mutate(); };

  return (
    <>
      <PageHeader title="Configuración" subtitle="Datos del complejo y reglas de reserva." />
      <form onSubmit={enviar} className="space-y-5">
        <ErrorBox message={error} />
        {ok && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">Configuración guardada.</p>}

        <Seccion titulo="Perfil del complejo">
          <Field label="Nombre"><input className={inputCls} value={f.nombre} onChange={txt("nombre")} required /></Field>
          <ImagenField label="Logo" actual={f.logo} archivo={logo} onArchivo={setLogo} quitar={quitarLogo} onQuitar={setQuitarLogo} />
          <div className="sm:col-span-2"><Field label="Descripción"><textarea className={inputCls} rows={3} value={f.descripcion} onChange={txt("descripcion")} /></Field></div>
          <Field label="Teléfono"><input className={inputCls} value={f.telefono} onChange={txt("telefono")} /></Field>
          <Field label="WhatsApp del responsable" hint="Con código de país y solo números. Ej: 59171234567">
            <input className={inputCls} value={f.whatsapp} onChange={txt("whatsapp")} inputMode="numeric" />
          </Field>
          <Field label="Correo"><input type="email" className={inputCls} value={f.email} onChange={txt("email")} /></Field>
          <Field label="Dirección" hint="Es lo que verán los clientes en el sitio. Ej: Av. Banzer #123, entre 3.er y 4.º anillo.">
            <input className={inputCls} value={f.direccion} onChange={txt("direccion")} maxLength={255} />
          </Field>
          <Field label="Enlace de la ubicación exacta (opcional)"
                 hint="En Google Maps busca tu complejo, pulsa «Compartir» → «Copiar enlace» y pégalo aquí. Se abre al tocar «Ver en el mapa».">
            <div className="flex gap-2">
              <input type="url" className={inputCls} value={f.ubicacion_url} onChange={txt("ubicacion_url")} placeholder="https://maps.app.goo.gl/..." maxLength={500} inputMode="url" />
              {f.ubicacion_url && (
                <a href={f.ubicacion_url} target="_blank" rel="noreferrer"
                   className="inline-flex shrink-0 items-center rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-semibold text-emerald-700 shadow-sm transition hover:bg-emerald-50">
                  Probar
                </a>
              )}
            </div>
          </Field>
        </Seccion>

        <Seccion titulo="Adelanto para confirmar reservas">
          <Field label="Modo" hint="Cada cancha puede tener su propio adelanto en su ficha.">
            <select className={inputCls} value={f.adelanto_modo} onChange={txt("adelanto_modo")}>
              <option value="porcentaje">Porcentaje del total</option>
              <option value="monto">Monto fijo</option>
              <option value="ninguno">Sin adelanto</option>
            </select>
          </Field>
          {f.adelanto_modo !== "ninguno" && (
            <Field label={f.adelanto_modo === "porcentaje" ? "Porcentaje (%)" : "Monto (Bs)"}>
              <input type="number" min={0} step="0.01" className={inputCls} value={f.adelanto_valor} onChange={txt("adelanto_valor")} required />
            </Field>
          )}
        </Seccion>

        <Seccion titulo="Tiempo para pagar el adelanto">
          <Field label="QR o transferencia (minutos)" hint="El horario queda retenido este tiempo.">
            <input type="number" min={1} className={inputCls} value={f.retencion_qr_min} onChange={num("retencion_qr_min")} />
          </Field>
          <Field label="Efectivo (minutos)" hint="Tiempo para acercarse a pagar al local.">
            <input type="number" min={1} className={inputCls} value={f.retencion_efectivo_min} onChange={num("retencion_efectivo_min")} />
          </Field>
        </Seccion>

        <Seccion titulo="Cancelaciones y reprogramaciones">
          <Field label="Anticipación mínima (horas)" hint="Para cancelar o reprogramar con devolución del adelanto.">
            <input type="number" min={0} className={inputCls} value={f.cancelacion_horas_min} onChange={num("cancelacion_horas_min")} />
          </Field>
          <Field label="Reprogramaciones permitidas por reserva">
            <input type="number" min={0} className={inputCls} value={f.reprogramaciones_max} onChange={num("reprogramaciones_max")} />
          </Field>
        </Seccion>

        <div className="flex justify-end">
          <Button type="submit" disabled={guardar.isPending}>{guardar.isPending ? "Guardando…" : "Guardar configuración"}</Button>
        </div>
      </form>
      <MetodosPago />
    </>
  );
}
