import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import type { Cancha } from "../lib/types";

export function useCanchas() {
  return useQuery({ queryKey: ["canchas"], queryFn: () => api<Cancha[]>("/api/canchas/") });
}
