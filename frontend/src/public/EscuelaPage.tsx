import { bs } from "../lib/fecha";
import { Icon } from "../lib/iconos";
import { useComplejo, useEscuelaPub, usePagina, waUrl } from "./datos";
import { BotonExterno, BotonLink, Cargando, Seccion, Sombra } from "./ui";

const ORDEN = ["diario", "mensual", "anual"];

export default function EscuelaPage() {
  const { data: e, isLoading } = useEscuelaPub();
  const { data: c } = useComplejo();
  usePagina(e?.activa ? e.nombre : "Escuela de fútbol", {
    descripcion: e?.activa && e.descripcion ? e.descripcion : "Escuela de fútbol para niños y jóvenes: categorías por edad, horarios y tarifas.",
    noindex: !isLoading && !e?.activa,
  });

  if (isLoading) return <Seccion><Cargando /></Seccion>;
  if (!e?.activa) {
    return (
      <Seccion className="max-w-xl text-center">
        <h1 className="text-2xl font-bold">La escuela de fútbol aún no está disponible</h1>
        <p className="mb-6 mt-2 text-slate-600">Pronto publicaremos las categorías y los horarios.</p>
        <BotonLink to="/">Volver al inicio</BotonLink>
      </Seccion>
    );
  }
  const tarifas = [...e.tarifas].sort((a, b) => ORDEN.indexOf(a.modalidad) - ORDEN.indexOf(b.modalidad));
  const consulta = c?.whatsapp ? waUrl(c.whatsapp, `Hola, quisiera inscribir a mi hijo/a en la ${e.nombre}.`) : null;

  return (
    <>
      <Seccion h1 etiqueta="Escuela de fútbol" titulo={e.nombre} subtitulo={e.descripcion || "Formación deportiva para niños y jóvenes, por categorías según la edad."}>
        {consulta && <BotonExterno href={consulta}>Inscribir a mi hijo/a por WhatsApp</BotonExterno>}
      </Seccion>

      {e.categorias.length > 0 && (
        <Seccion etiqueta="Por edades" titulo="Categorías" className="!pt-0">
          <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
            {e.categorias.map((x) => (
              <li key={x.nombre}>
                <Sombra className="h-full p-4 sm:p-6">
                  <p className="text-xl font-extrabold tracking-tight text-emerald-800 sm:text-2xl">{x.nombre}</p>
                  <p className="text-sm font-semibold text-slate-700">{x.edad_min} a {x.edad_max} años</p>
                  {x.horario && <p className="mt-2 flex items-start gap-1.5 text-xs text-slate-600 sm:text-sm"><Icon name="reloj" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />{x.horario}</p>}
                  {x.entrenador && <p className="mt-1 text-xs text-slate-500 sm:text-sm">Entrenador: {x.entrenador}</p>}
                  {x.descripcion && <p className="mt-2 text-xs text-slate-600 sm:text-sm">{x.descripcion}</p>}
                </Sombra>
              </li>
            ))}
          </ul>
        </Seccion>
      )}

      {tarifas.length > 0 && (
        <div className="bg-white">
          <Seccion etiqueta="Inversión" titulo="Tarifas">
            <ul className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-3">
              {tarifas.map((t, i) => (
                <li key={i}>
                  <Sombra className="h-full p-4 text-center sm:p-6">
                    <p className="text-sm font-bold uppercase tracking-wider text-emerald-700">{t.modalidad_display}</p>
                    <p className="my-1 text-2xl font-extrabold text-slate-900 sm:text-3xl">{bs(t.monto)}</p>
                    {t.categoria && <p className="text-xs font-semibold text-slate-600">{t.categoria}</p>}
                    {t.detalle && <p className="mt-1 text-xs text-slate-500 sm:text-sm">{t.detalle}</p>}
                  </Sombra>
                </li>
              ))}
            </ul>
          </Seccion>
        </div>
      )}

      {(e.horarios || e.requisitos) && (
        <Seccion titulo="Información útil">
          <div className="grid gap-3 sm:grid-cols-2 sm:gap-6">
            {e.horarios && <Sombra className="p-5"><p className="mb-1 font-bold text-slate-900">Días y horarios</p><p className="whitespace-pre-line text-slate-600">{e.horarios}</p></Sombra>}
            {e.requisitos && <Sombra className="p-5"><p className="mb-1 font-bold text-slate-900">Qué traer</p><p className="whitespace-pre-line text-slate-600">{e.requisitos}</p></Sombra>}
          </div>
          {consulta && <div className="mt-6"><BotonExterno href={consulta}>Consultar por WhatsApp</BotonExterno></div>}
        </Seccion>
      )}
    </>
  );
}
