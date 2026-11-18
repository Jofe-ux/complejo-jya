import { useCanchasPub, usePagina, usePromosPub } from "./datos";
import { TarjetaPromo } from "./Tarjetas";
import { BotonLink, Cargando, Seccion } from "./ui";

export default function PromocionesPage() {
  usePagina("Promociones", { descripcion: "Promociones y cupones de descuento para reservar tu cancha de fútbol 7 o wally." });
  const promos = usePromosPub();
  const canchas = useCanchasPub();
  return (
    <Seccion h1 titulo="Promociones" subtitulo="Descuentos para jugar más por menos. Los cupones se escriben al reservar.">
      {promos.isLoading ? <Cargando /> : promos.data && promos.data.length > 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-6 lg:grid-cols-3">
          {promos.data.map((p) => <TarjetaPromo key={p.id} p={p} canchas={canchas.data ?? []} />)}
        </div>
      ) : (
        <div className="space-y-4">
          <p className="text-slate-600">Por ahora no tenemos promociones activas. ¡Vuelve pronto!</p>
          <BotonLink to="/reservar">Reservar una cancha</BotonLink>
        </div>
      )}
    </Seccion>
  );
}
