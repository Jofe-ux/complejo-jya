"""Textos por defecto de las páginas del sitio. El administrador puede cambiarlos y, si quiere, volver a estos.

Los números (anticipación, reprogramaciones…) se toman de la configuración del complejo, así el texto siempre
coincide con las reglas reales del sistema.
"""

PAGINAS = [
    {"clave": "terminos", "titulo": "Términos y condiciones", "slug": "terminos-y-condiciones", "orden": 1},
    {"clave": "cancelaciones", "titulo": "Cancelaciones y reprogramaciones", "slug": "cancelaciones-y-reprogramaciones", "orden": 2},
    {"clave": "normas", "titulo": "Normas del complejo", "slug": "normas-del-complejo", "orden": 3},
    {"clave": "privacidad", "titulo": "Política de privacidad", "slug": "politica-de-privacidad", "orden": 4},
]

CLAVES = {p["clave"] for p in PAGINAS}


def _adelanto(c) -> str:
    modo = getattr(c, "adelanto_modo", "porcentaje")
    valor = getattr(c, "adelanto_valor", 50)
    moneda = getattr(c, "moneda", "Bs")
    try:
        v = f"{float(valor):g}"
    except (TypeError, ValueError):
        v = str(valor)
    if modo == "ninguno":
        return "No se exige adelanto: pagas el total en el complejo."
    if modo == "monto":
        return f"Para asegurar el horario se pide un adelanto de **{moneda} {v}**."
    return f"Para asegurar el horario se pide un adelanto del **{v}%** del total."


def contenido_por_defecto(clave: str, config=None) -> str:
    nombre = getattr(config, "nombre", None) or "Complejo Deportivo JyA"
    horas = getattr(config, "cancelacion_horas_min", 24)
    reprog = getattr(config, "reprogramaciones_max", 1)
    qr = getattr(config, "retencion_qr_min", 15)
    efectivo = getattr(config, "retencion_efectivo_min", 30)
    whatsapp = getattr(config, "whatsapp", "") or ""
    contacto = f"[WhatsApp](https://wa.me/{''.join(ch for ch in whatsapp if ch.isdigit())})" if whatsapp else "los datos de contacto del pie de página"

    if clave == "terminos":
        return f"""## Aceptación
Al reservar una cancha en **{nombre}** aceptas estos términos y condiciones. Léelos antes de confirmar tu reserva.

## Reservas
- Las reservas se hacen por hora; se puede añadir media hora más.
- La reserva queda **confirmada** cuando se registra el pago del adelanto o cuando el complejo la confirma.
- Los precios y horarios mostrados en el sitio son los vigentes al momento de reservar.
- Cada reserva tiene un **código**: guárdalo, lo necesitas para consultarla, cambiarla o cancelarla.

## Pagos
- {_adelanto(config)}
- Los métodos disponibles (QR, transferencia o efectivo) se muestran al reservar.
- Con QR o transferencia tienes **{qr} minutos** para pagar y enviar el comprobante; con efectivo, **{efectivo} minutos** para presentarte a pagar. Pasado ese tiempo, el horario se libera.

## Uso de las canchas
- Llega con 10 minutos de anticipación. El tiempo reservado empieza a la hora acordada, aunque llegues tarde.
- El complejo no se hace responsable por lesiones, pérdidas u objetos olvidados.
- Los daños a las instalaciones causados por los jugadores deben ser repuestos por quien hizo la reserva.

## Cambios en el servicio
El complejo puede cerrar canchas por mantenimiento, clima o eventos. En ese caso se te propondrá otro horario o se devolverá lo pagado.

## Contacto
Si tienes dudas, escríbenos por {contacto}.
"""
    if clave == "cancelaciones":
        return f"""## Cancelar una reserva
Puedes cancelar desde **Mi reserva** con tu código, hasta **{horas} horas antes** del inicio.

- Si cancelas con esa anticipación, tu adelanto se **devuelve**.
- Si cancelas con menos tiempo, o no te presentas, el adelanto **no se devuelve**.

## Reprogramar una reserva
- Puedes cambiar el día u horario hasta **{horas} horas antes** del inicio, según la disponibilidad.
- Cada reserva admite **{reprog} reprogramación{'es' if reprog != 1 else ''}**.

## Lluvia y clima
Si el complejo debe suspender el juego por clima o mantenimiento, puedes reprogramar sin costo o pedir la devolución.

## Reembolsos
Los reembolsos se hacen por el mismo medio de pago y pueden tardar uno o dos días hábiles.
"""
    if clave == "normas":
        return f"""## Normas del complejo
- Llega 10 minutos antes de tu horario.
- Usa calzado deportivo adecuado para césped sintético (sin tapones de metal).
- **No** se permite el ingreso de vidrio ni de bebidas alcohólicas.
- Respeta al personal, a los demás jugadores y a las instalaciones.
- Cuida las canchas: no fumes ni dejes basura.
- Los niños deben estar acompañados por un adulto responsable.
- El tiempo de juego termina a la hora reservada, para dar paso al siguiente equipo.

Gracias por ayudarnos a mantener {nombre} en buen estado.
"""
    if clave == "privacidad":
        return f"""## Qué datos guardamos
Cuando reservas, **{nombre}** guarda tu nombre y número de teléfono (y tu correo, si lo das), junto con los datos de tu reserva y de tu pago.

## Para qué los usamos
- Confirmar y gestionar tu reserva.
- Contactarte si hay algún cambio.
- Llevar el control de pagos y reportes internos del complejo.

## Con quién los compartimos
No vendemos ni cedemos tus datos a terceros. Solo los ve el personal autorizado del complejo.

## Tus derechos
Puedes pedirnos que corrijamos o eliminemos tus datos escribiéndonos por {contacto}.
"""
    return ""
