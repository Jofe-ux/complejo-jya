import { FormEvent, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { api, errorMessage } from "../../lib/api";
import { fechaHora } from "../../lib/fecha";
import { Icon } from "../../lib/iconos";
import { User, useAuth } from "../auth";
import { Avatar } from "../Avatar";
import { Button, Card, ErrorBox, Field, ImagenField, inputCls, PageHeader } from "../ui";

function DatosPersonales({ user, onGuardado }: { user: User; onGuardado: (u: User) => void }) {
  const [f, setF] = useState({ first_name: user.first_name, last_name: user.last_name, username: user.username, email: user.email });
  const [foto, setFoto] = useState<File | null>(null);
  const [quitarFoto, setQuitarFoto] = useState(false);
  const [error, setError] = useState("");

  const guardar = useMutation({
    mutationFn: () => {
      if (foto) {
        const fd = new FormData();
        for (const [k, v] of Object.entries(f)) fd.append(k, v);
        fd.append("foto", foto);
        return api<User>("/api/auth/me/", { method: "PATCH", body: fd, mensaje: "Perfil actualizado" });
      }
      return api<User>("/api/auth/me/", { method: "PATCH", body: quitarFoto ? { ...f, quitar_foto: true } : f, mensaje: "Perfil actualizado" });
    },
    onSuccess: (u) => { onGuardado(u); setFoto(null); setQuitarFoto(false); setError(""); },
    onError: (e) => setError(errorMessage(e)),
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const enviar = (e: FormEvent) => { e.preventDefault(); setError(""); guardar.mutate(); };

  return (
    <Card className="p-4 sm:p-6">
      <form onSubmit={enviar} className="space-y-5">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Datos personales</h2>
          <p className="text-sm text-slate-500">Tu nombre, usuario y foto se muestran en el panel.</p>
        </div>
        <ErrorBox message={error} />
        <ImagenField label="Foto de perfil" hint="Una imagen cuadrada se ve mejor." actual={user.foto} archivo={foto} onArchivo={setFoto}
                     quitar={quitarFoto} onQuitar={setQuitarFoto} alto="h-24" ancho="w-24" ajuste="object-cover" redondo />
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nombre"><input className={inputCls} value={f.first_name} onChange={set("first_name")} autoComplete="given-name" maxLength={150} /></Field>
          <Field label="Apellido"><input className={inputCls} value={f.last_name} onChange={set("last_name")} autoComplete="family-name" maxLength={150} /></Field>
          <Field label="Usuario" hint="Con este nombre inicias sesión. Sin espacios.">
            <input className={inputCls} value={f.username} onChange={set("username")} autoComplete="username" minLength={3} maxLength={150} required />
          </Field>
          <Field label="Correo (opcional)"><input type="email" className={inputCls} value={f.email} onChange={set("email")} autoComplete="email" /></Field>
        </div>
        <div className="flex justify-end"><Button type="submit" loading={guardar.isPending}>Guardar cambios</Button></div>
      </form>
    </Card>
  );
}

function CambiarPassword() {
  const [f, setF] = useState({ actual: "", nueva: "", repetir: "" });
  const [ver, setVer] = useState(false);
  const [error, setError] = useState("");

  const cambiar = useMutation({
    mutationFn: () => api("/api/auth/password/", { method: "POST", body: { actual: f.actual, nueva: f.nueva }, mensaje: "Contraseña actualizada correctamente" }),
    onSuccess: () => { setF({ actual: "", nueva: "", repetir: "" }); setError(""); },
    onError: (e) => setError(errorMessage(e)),
  });
  const enviar = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (f.nueva.length < 10) return setError("La nueva contraseña debe tener al menos 10 caracteres.");
    if (f.nueva !== f.repetir) return setError("Las contraseñas nuevas no coinciden.");
    cambiar.mutate();
  };
  const tipo = ver ? "text" : "password";
  const fuerza = Math.min(4, [f.nueva.length >= 10, /[A-Z]/.test(f.nueva) && /[a-z]/.test(f.nueva), /\d/.test(f.nueva), /[^A-Za-z0-9]/.test(f.nueva)].filter(Boolean).length);
  const colores = ["bg-slate-200", "bg-red-400", "bg-amber-400", "bg-lime-400", "bg-emerald-500"];

  return (
    <Card className="p-4 sm:p-6">
      <form onSubmit={enviar} className="space-y-5">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Contraseña</h2>
          <p className="text-sm text-slate-500">Usa al menos 10 caracteres. Mejor si mezclas letras, números y símbolos.</p>
        </div>
        <ErrorBox message={error} />
        <Field label="Contraseña actual"><input type={tipo} className={inputCls} value={f.actual} onChange={(e) => setF({ ...f, actual: e.target.value })} autoComplete="current-password" required /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Nueva contraseña"><input type={tipo} className={inputCls} value={f.nueva} onChange={(e) => setF({ ...f, nueva: e.target.value })} autoComplete="new-password" required /></Field>
          <Field label="Repite la nueva contraseña"><input type={tipo} className={inputCls} value={f.repetir} onChange={(e) => setF({ ...f, repetir: e.target.value })} autoComplete="new-password" required /></Field>
        </div>
        {f.nueva && (
          <div aria-hidden="true" className="flex gap-1.5">
            {[1, 2, 3, 4].map((n) => <span key={n} className={`h-1.5 flex-1 rounded-full transition-colors duration-300 ${fuerza >= n ? colores[fuerza] : "bg-slate-200"}`} />)}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="flex items-center gap-2 text-sm text-slate-600">
            <input type="checkbox" className="h-4 w-4 accent-emerald-700" checked={ver} onChange={(e) => setVer(e.target.checked)} /> Mostrar contraseñas
          </label>
          <Button type="submit" loading={cambiar.isPending}>Cambiar contraseña</Button>
        </div>
      </form>
    </Card>
  );
}

export default function Perfil() {
  const { user, setUser } = useAuth();
  if (!user) return null;
  return (
    <>
      <PageHeader title="Mi perfil" subtitle="Administra tu cuenta, tu foto y tu contraseña." />
      <div className="grid gap-6 lg:grid-cols-3">
        <aside className="lg:col-start-3 lg:row-start-1">
          <Card className="lg:sticky lg:top-6 overflow-hidden text-center">
            <div className="h-14 bg-gradient-to-br from-emerald-700 via-emerald-800 to-slate-900" />
            <div className="-mt-10 px-5 pb-5 sm:-mt-12 sm:px-6 sm:pb-6">
              <Avatar user={user} className="mx-auto h-20 w-20 text-3xl sm:h-24 sm:w-24 !ring-4 !ring-white" />
              <p className="mt-3 text-lg font-extrabold tracking-tight">{user.nombre}</p>
              <p className="text-sm text-slate-500">@{user.username}</p>
              <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-600/20">
                <Icon name="escudo" className="h-3.5 w-3.5" /> Administrador
              </span>
              <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-slate-100 pt-4 text-left text-sm lg:grid-cols-1">
                {user.email && <div className="col-span-2 lg:col-span-1"><dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">Correo</dt><dd className="break-all text-slate-700">{user.email}</dd></div>}
                <div><dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">Último acceso</dt><dd className="text-slate-700">{user.ultimo_acceso ? fechaHora(user.ultimo_acceso) : "—"}</dd></div>
                <div><dt className="text-xs font-semibold uppercase tracking-wider text-slate-400">Cuenta creada</dt><dd className="text-slate-700">{fechaHora(user.creado)}</dd></div>
              </dl>
            </div>
          </Card>
        </aside>
        <div className="min-w-0 space-y-6 lg:col-span-2 lg:col-start-1 lg:row-start-1">
          <DatosPersonales key={user.id} user={user} onGuardado={setUser} />
          <CambiarPassword />
        </div>
      </div>
    </>
  );
}
