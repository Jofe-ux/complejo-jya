import { FormEvent, useState } from "react";
import { guardarReserva, reservaGuardada, usePagina } from "./datos";
import { ReservaPanel } from "./ReservaPanel";
import { Boton, BotonLink, Campo, campo, Seccion, Sombra } from "./ui";

export default function MiReserva() {
  usePagina("Mi reserva", { noindex: true });
  const [consulta, setConsulta] = useState(reservaGuardada());
  const [codigo, setCodigo] = useState("");
  const [telefono, setTelefono] = useState("");

  const enviar = (e: FormEvent) => {
    e.preventDefault();
    const c = { codigo: codigo.trim().toUpperCase(), telefono: telefono.trim() };
    guardarReserva(c);
    setConsulta(c);
  };
  const otra = () => { guardarReserva(null); setConsulta(null); setCodigo(""); setTelefono(""); };

  return (
    <Seccion className="max-w-2xl">
      <h1 className="text-2xl font-bold">Mi reserva</h1>
      <p className="mb-6 mt-1 text-slate-600">Consulta el estado, avisa tu pago, cancela o reprograma con tu código y tu celular.</p>
      {consulta ? (
        <ReservaPanel codigo={consulta.codigo} telefono={consulta.telefono} onOtra={otra} />
      ) : (
        <Sombra className="p-6">
          <form onSubmit={enviar} className="space-y-5">
            <Campo etiqueta="Código de reserva" ayuda="Lo recibiste al reservar. Ej: JYA-AB12CD"><input className={`${campo} font-mono uppercase`} value={codigo} onChange={(e) => setCodigo(e.target.value)} required placeholder="JYA-XXXXXX" /></Campo>
            <Campo etiqueta="Celular con el que reservaste"><input className={campo} value={telefono} onChange={(e) => setTelefono(e.target.value)} inputMode="tel" required placeholder="Ej: 71234567" /></Campo>
            <Boton type="submit" className="w-full">Buscar mi reserva</Boton>
          </form>
          <p className="mt-5 text-center text-sm text-slate-500">¿Aún no reservaste? <BotonLink to="/reservar" estilo="borde" className="ml-2 !px-4 !py-2 !text-sm">Reservar</BotonLink></p>
        </Sombra>
      )}
    </Seccion>
  );
}
