import { useCanchasPub, usePagina } from "./datos";
import { TarjetaCancha } from "./Tarjetas";
import { Cargando, Seccion } from "./ui";

export default function CanchasPage() {
  usePagina("Canchas", { descripcion: "Canchas de fútbol 7 en césped sintético y de wally: fotos, horarios y precios por hora. Reserva en línea." });
  const { data, isLoading } = useCanchasPub();
  return (
    <Seccion h1 titulo="Nuestras canchas" subtitulo="Fotos, horarios y precios. Reserva la que más te guste.">
      {isLoading ? <Cargando /> : data && data.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-6">{data.map((c) => <TarjetaCancha key={c.id} c={c} completa />)}</div>
      ) : (
        <p className="text-slate-500">Pronto publicaremos nuestras canchas.</p>
      )}
    </Seccion>
  );
}
