import type { User } from "./auth";

export function Avatar({ user, className = "h-9 w-9 text-sm" }: { user: Pick<User, "foto" | "nombre" | "username"> | null; className?: string }) {
  const inicial = (user?.nombre || user?.username || "A").trim().charAt(0).toUpperCase();
  return user?.foto ? (
    <img src={user.foto} alt="" className={`shrink-0 rounded-full object-cover ring-2 ring-white/20 ${className}`} />
  ) : (
    <span className={`grid shrink-0 place-items-center rounded-full bg-gradient-to-br from-emerald-400 to-emerald-700 font-bold text-white ${className}`}>{inicial}</span>
  );
}
