import { createContext, ReactNode, useCallback, useContext, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api, getTokens, setTokens } from "../lib/api";

export type User = {
  id: number; username: string; nombre: string; first_name: string; last_name: string;
  email: string; foto: string | null; ultimo_acceso: string | null; creado: string;
};
type Ctx = {
  user: User | null;
  loading: boolean;
  login: (username: string, password: string) => Promise<void>;
  logout: () => void;
  setUser: (u: User) => void;
};

const AuthContext = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(() => !!getTokens());
  const qc = useQueryClient();

  const logout = useCallback(() => {
    setTokens(null);
    setUser(null);
    qc.clear();
  }, [qc]);

  useEffect(() => {
    if (!getTokens()) return;
    api<User>("/api/auth/me/")
      .then(setUser)
      .catch(() => setTokens(null))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    window.addEventListener("jya:logout", logout);
    return () => window.removeEventListener("jya:logout", logout);
  }, [logout]);

  const login = async (username: string, password: string) => {
    const t = await api<{ access: string; refresh: string }>("/api/auth/login/", {
      method: "POST", body: { username, password }, auth: false,
    });
    setTokens(t);
    setUser(await api<User>("/api/auth/me/"));
  };

  return <AuthContext.Provider value={{ user, loading, login, logout, setUser }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth fuera de AuthProvider");
  return ctx;
}

export function RequireAuth({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <p className="p-10 text-center text-slate-500">Cargando…</p>;
  if (!user) return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;
  return <>{children}</>;
}
