import { useEffect } from "react";

// Cuántas ventanas (formularios, galería…) están pidiendo bloquear el scroll de la página.
// Con un contador, el scroll solo se libera cuando se cierra la ÚLTIMA, sin importar el orden en que se cierren.
// (Guardar «el estado anterior» de cada una fallaba cuando una se abría sobre otra y dejaba la página trabada.)
let bloqueos = 0;

export function useBloquearScroll() {
  useEffect(() => {
    bloqueos += 1;
    document.body.style.overflow = "hidden";
    return () => {
      bloqueos = Math.max(0, bloqueos - 1);
      if (bloqueos === 0) document.body.style.overflow = "";
    };
  }, []);
}

/** Red de seguridad: si por cualquier motivo no hay ninguna ventana abierta, la página siempre vuelve a hacer scroll. */
export function liberarScrollSiNoHayVentanas() {
  if (bloqueos === 0) document.body.style.overflow = "";
}
