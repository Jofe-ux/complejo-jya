import { FormEvent, useState } from "react";
import { useNoIndex } from "../../lib/seo";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { ApiError } from "../../lib/api";
import { Icon } from "../../lib/iconos";
import { toast } from "../../lib/toast";
import { useComplejo } from "../../public/datos";
import { useAuth } from "../auth";
import { Button, ErrorBox, Field, inputCls } from "../ui";

export default function Login() {
  useNoIndex();
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const from = (useLocation().state as { from?: string } | null)?.from ?? "/admin";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: config } = useComplejo();

  if (user) return <Navigate to={from} replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(username.trim(), password);
      toast.ok("¡Bienvenido de nuevo!");
      navigate(from, { replace: true });
    } catch (err) {
      const msg = err instanceof ApiError && err.status === 401 ? "Usuario o contraseña incorrectos." : "No se pudo iniciar sesión. Intenta de nuevo.";
      setError(msg);
      toast.error(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-emerald-950 via-emerald-900 to-slate-950 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -right-20 top-1/3 h-96 w-96 rounded-full bg-lime-300/15 blur-3xl" aria-hidden="true" />
        <div className="pointer-events-none absolute inset-0 opacity-[0.07]" aria-hidden="true"
             style={{ backgroundImage: "repeating-linear-gradient(90deg, transparent 0 79px, #fff 79px 80px)" }} />
        <div className="relative flex items-center gap-3">
          {config?.logo ? <img src={config.logo} alt="" className="h-12 w-12 rounded-full bg-white object-contain p-0.5" /> : (
            <span className="grid h-12 w-12 place-items-center rounded-full bg-emerald-600 font-extrabold">JyA</span>
          )}
          <span className="text-lg font-bold">Complejo Deportivo JyA</span>
        </div>
        <div className="relative">
          <h2 className="max-w-md text-4xl font-extrabold leading-tight tracking-tight">Todas tus canchas, <span className="text-lime-300">bajo control.</span></h2>
          <ul className="mt-8 space-y-4 text-emerald-100/90">
            {[
              ["calendar", "Calendario en tiempo real de reservas"],
              ["verificar", "Verifica pagos y confirma con un clic"],
              ["chart", "Caja y reportes siempre al día"],
            ].map(([ic, t]) => (
              <li key={t} className="flex items-center gap-3">
                <span className="grid h-9 w-9 place-items-center rounded-xl bg-white/10 text-lime-300"><Icon name={ic as "calendar"} className="h-5 w-5" /></span>
                {t}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-emerald-200/60">© {new Date().getFullYear()} Complejo Deportivo JyA</p>
      </aside>

      <main className="grid place-items-center bg-slate-50 px-4 py-10">
        <form onSubmit={submit} className="w-full max-w-sm animate-fade-up space-y-5">
          <div>
            <div className="mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-800 text-lg font-extrabold text-white shadow-lg shadow-emerald-900/20 lg:hidden">JyA</div>
            <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">Iniciar sesión</h1>
            <p className="mt-1.5 text-sm text-slate-500">Ingresa al panel de administración.</p>
          </div>
          <ErrorBox message={error} />
          <Field label="Usuario">
            <input className={inputCls} value={username} onChange={(e) => setUsername(e.target.value)}
                   autoComplete="username" autoFocus required />
          </Field>
          <Field label="Contraseña">
            <input className={inputCls} type="password" value={password} onChange={(e) => setPassword(e.target.value)}
                   autoComplete="current-password" required />
          </Field>
          <Button type="submit" className="w-full !py-3" loading={busy}>{busy ? "Ingresando…" : "Ingresar"}</Button>
          <a href="/" className="block text-center text-sm font-medium text-slate-500 transition hover:text-emerald-700">← Volver al sitio web</a>
        </form>
      </main>
    </div>
  );
}
