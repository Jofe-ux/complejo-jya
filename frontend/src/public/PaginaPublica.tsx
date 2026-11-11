import { useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ApiError } from "../lib/api";
import { Texto } from "../lib/texto";
import { pub, usePagina } from "./datos";
import { BotonLink, Cargando, Seccion } from "./ui";

export default function PaginaPublica() {
  const { slug = "" } = useParams();
  const { data, isLoading, error } = useQuery({
    queryKey: ["pub", "pagina", slug], queryFn: () => pub<{ titulo: string; contenido: string }>(`/api/public/paginas/${slug}/`),
    retry: false, staleTime: 60_000,
  });
  usePagina(data?.titulo ?? "", { noindex: !data });

  if (isLoading) return <Seccion><Cargando /></Seccion>;
  if (error || !data) {
    const noExiste = error instanceof ApiError && error.status === 404;
    return (
      <Seccion className="max-w-xl text-center">
        <h1 className="text-2xl font-bold">{noExiste ? "Esta página no existe" : "No pudimos cargar la página"}</h1>
        <p className="mb-6 mt-2 text-slate-600">{noExiste ? "Puede que se haya movido o ya no esté disponible." : "Intenta de nuevo en unos minutos."}</p>
        <BotonLink to="/">Volver al inicio</BotonLink>
      </Seccion>
    );
  }
  return (
    <Seccion className="max-w-3xl">
      <h1 className="mb-6 text-3xl font-bold tracking-tight">{data.titulo}</h1>
      {data.contenido.trim() ? <Texto>{data.contenido}</Texto> : <p className="text-slate-500">Esta página todavía no tiene contenido.</p>}
    </Seccion>
  );
}
