"""Cancelaciones, devoluciones del adelanto y reprogramaciones.

Reglas configurables en `ConfiguracionComplejo`:
  - `cancelacion_horas_min`: anticipación mínima para que el *cliente* cancele o reprograme.
  - `reprogramaciones_max`: cuántas veces el cliente puede mover una reserva.
El administrador puede saltarse ambas reglas desde el panel.
"""
from datetime import timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils import timezone

from core.models import ConfiguracionComplejo
from pagos import servicios as pagos
from pagos.models import Pago

from . import servicios
from .models import Reserva
from .servicios import ReservaError, registrar_evento

E = Reserva.Estado
CENT = Decimal("0.01")


class FueraDePlazo(ReservaError):
    pass


class LimiteReprogramaciones(ReservaError):
    pass


class DevolucionInvalida(ReservaError):
    pass


# ── Política ───────────────────────────────────────────────────────────────
def politica(reserva: Reserva, config=None, ahora=None) -> dict:
    """Qué puede hacer hoy el cliente con su reserva (según las reglas configuradas)."""
    config = config or ConfiguracionComplejo.obtener()
    ahora = ahora or timezone.now()
    horas = (reserva.inicio - ahora).total_seconds() / 3600
    en_plazo = horas >= config.cancelacion_horas_min
    restantes = max(0, config.reprogramaciones_max - reserva.reprogramaciones)
    vigente = reserva.estado == E.PENDIENTE_PAGO and (not reserva.expira_en or reserva.expira_en > ahora)
    return {
        "horas_restantes": horas,
        "en_plazo": en_plazo,
        "limite": reserva.inicio - timedelta(hours=config.cancelacion_horas_min),
        "reprogramaciones_restantes": restantes,
        "puede_cancelar": vigente or (reserva.estado == E.CONFIRMADA and en_plazo and horas > 0),
        "puede_reprogramar": reserva.estado == E.CONFIRMADA and en_plazo and horas > 0 and restantes > 0,
    }


def _bloquear(reserva):
    return Reserva.objects.select_for_update().select_related("cancha", "cliente").get(pk=reserva.pk)


# ── Cancelar ───────────────────────────────────────────────────────────────
def cancelar_por_cliente(reserva: Reserva, ahora=None) -> Reserva:
    """El cliente cancela con su código. Si ya pagó adelanto, queda una devolución pendiente."""
    ahora = ahora or timezone.now()
    with transaction.atomic():
        r = _bloquear(reserva)
        if r.estado == E.PAGO_REPORTADO:
            raise pagos.EstadoInvalido(
                "Ya avisaste tu pago: escríbenos por WhatsApp y lo resolvemos contigo."
            )
        if r.estado not in (E.PENDIENTE_PAGO, E.CONFIRMADA):
            raise pagos.EstadoInvalido(f"No se puede cancelar una reserva «{r.get_estado_display()}».")
        if r.estado == E.CONFIRMADA:
            pol = politica(r, ahora=ahora)
            if not pol["en_plazo"]:
                horas = ConfiguracionComplejo.obtener().cancelacion_horas_min
                raise FueraDePlazo(
                    f"Solo se puede cancelar con al menos {horas} horas de anticipación. "
                    "Escríbenos por WhatsApp para ver una alternativa."
                )
        pagado, _ = pagos.totales(r)
        r.estado = E.CANCELADA
        r.expira_en = None
        r.reembolso = Reserva.Reembolso.PENDIENTE if pagado > 0 else Reserva.Reembolso.NINGUNO
        r.save(update_fields=["estado", "expira_en", "reembolso", "actualizado"])
        registrar_evento(
            r, "cancelada_por_cliente",
            f"Adelanto de Bs {pagado} por devolver." if pagado > 0 else "Sin pagos registrados.",
        )
        return r


def cancelar_por_admin(
    reserva: Reserva, devolucion="pendiente", monto=None, metodo=None, motivo="", usuario=None, ahora=None,
) -> Reserva:
    """El administrador cancela. `devolucion`: "ahora", "pendiente" o "retener" (solo si hay pagos)."""
    ahora = ahora or timezone.now()
    if devolucion not in ("ahora", "pendiente", "retener"):
        raise DevolucionInvalida("Indica qué hacer con el adelanto.")
    with transaction.atomic():
        r = _bloquear(reserva)
        if r.estado not in (E.PENDIENTE_PAGO, E.PAGO_REPORTADO, E.CONFIRMADA):
            raise pagos.EstadoInvalido(f"No se puede cancelar una reserva «{r.get_estado_display()}».")
        pagado, _ = pagos.totales(r)
        r.estado = E.CANCELADA
        r.expira_en = None
        r.reembolso = Reserva.Reembolso.NINGUNO
        if motivo:
            r.notas = (r.notas + "\n" if r.notas else "") + f"Cancelada: {motivo}"
        detalle = motivo or "Cancelada por el administrador."
        if pagado > 0:
            if devolucion == "retener":
                r.reembolso = Reserva.Reembolso.RETENIDO
                detalle += f" Se retiene el adelanto de Bs {pagado}."
            else:
                r.reembolso = Reserva.Reembolso.PENDIENTE
                detalle += f" Adelanto de Bs {pagado} por devolver." if devolucion == "pendiente" else ""
        r.save(update_fields=["estado", "expira_en", "reembolso", "notas", "actualizado"])
        registrar_evento(r, "cancelada", detalle, usuario)
        if pagado > 0 and devolucion == "ahora":
            _devolver(r, monto, metodo, "", usuario, ahora)
        return r


# ── Devolver ───────────────────────────────────────────────────────────────
def _devolver(r: Reserva, monto, metodo, comprobante, usuario, ahora, notas="") -> Pago:
    pagado, _ = pagos.totales(r)
    if pagado <= 0:
        raise DevolucionInvalida("No hay dinero pagado para devolver.")
    try:
        monto = Decimal(str(monto if monto not in (None, "") else pagado)).quantize(CENT)
    except Exception:
        raise DevolucionInvalida("El monto no es válido.")
    if monto <= 0:
        raise DevolucionInvalida("El monto debe ser mayor que cero.")
    if monto > pagado:
        raise DevolucionInvalida(f"No se puede devolver más de lo pagado (Bs {pagado}).")
    metodo = metodo or Reserva.MetodoPago.EFECTIVO
    if metodo not in Reserva.MetodoPago.values:
        raise DevolucionInvalida("Método no válido.")
    pago = Pago.objects.create(
        reserva=r, tipo=Pago.Tipo.REEMBOLSO, monto=monto, metodo=metodo, fecha=ahora,
        comprobante=comprobante or "", notas=notas, registrado_por=usuario,
    )
    restante = pagado - monto
    r.reembolso = Reserva.Reembolso.COMPLETADO if restante <= 0 else Reserva.Reembolso.PENDIENTE
    r.save(update_fields=["reembolso", "actualizado"])
    registrar_evento(
        r, "devolucion",
        f"Devuelto Bs {monto} por {metodo}." + (f" Quedan Bs {restante} por devolver." if restante > 0 else ""),
        usuario,
    )
    return pago


def devolver_adelanto(reserva, monto=None, metodo=None, comprobante=None, notas="", usuario=None, ahora=None) -> Reserva:
    ahora = ahora or timezone.now()
    with transaction.atomic():
        r = _bloquear(reserva)
        if r.estado != E.CANCELADA or r.reembolso != Reserva.Reembolso.PENDIENTE:
            raise DevolucionInvalida("Esta reserva no tiene una devolución pendiente.")
        _devolver(r, monto, metodo, comprobante, usuario, ahora, notas)
        return r


# ── Reprogramar ────────────────────────────────────────────────────────────
def reprogramar(reserva: Reserva, nuevo_inicio, por_cliente=True, usuario=None, ahora=None) -> Reserva:
    """Mueve una reserva confirmada a otro horario de la misma cancha, conservando lo pagado.

    El precio se recalcula con las tarifas del nuevo horario.
    """
    ahora = ahora or timezone.now()
    config = ConfiguracionComplejo.obtener()
    try:
        with transaction.atomic():
            r = _bloquear(reserva)
            if r.estado != E.CONFIRMADA:
                raise pagos.EstadoInvalido("Solo se pueden reprogramar reservas confirmadas.")
            if por_cliente:
                pol = politica(r, config, ahora)
                if not pol["en_plazo"]:
                    raise FueraDePlazo(
                        f"Solo se puede reprogramar con al menos {config.cancelacion_horas_min} horas de anticipación. "
                        "Escríbenos por WhatsApp para ver una alternativa."
                    )
                if pol["reprogramaciones_restantes"] <= 0:
                    raise LimiteReprogramaciones(
                        "Esta reserva ya alcanzó el máximo de reprogramaciones. Escríbenos por WhatsApp."
                    )
            duracion = int((r.fin - r.inicio).total_seconds() // 60)
            nuevo_inicio, nuevo_fin = servicios.validar_reserva(r.cancha, nuevo_inicio, duracion, ahora)
            if nuevo_inicio == r.inicio:
                raise servicios.ReservaError("Elige un horario distinto al actual.")
            if servicios._hay_conflicto(r.cancha, nuevo_inicio, nuevo_fin, ahora, excluir=r.pk):
                raise servicios.HorarioNoDisponible("Ese horario ya no está disponible.")

            antes = r.inicio
            precio_anterior = r.precio_total
            precio = servicios.calcular_precio(r.cancha, nuevo_inicio, nuevo_fin)
            r.inicio, r.fin = nuevo_inicio, nuevo_fin
            r.precio_original = precio
            r.precio_total = max(Decimal(0), precio - r.descuento)
            r.reprogramaciones += 1
            r.save(update_fields=["inicio", "fin", "precio_original", "precio_total", "reprogramaciones", "actualizado"])
            local = timezone.localtime
            detalle = f"De {local(antes):%d/%m %H:%M} a {local(nuevo_inicio):%d/%m %H:%M}."
            if r.precio_total != precio_anterior:
                detalle += f" Total: Bs {precio_anterior} → Bs {r.precio_total}."
            registrar_evento(r, "reprogramada" if por_cliente else "reprogramada_admin", detalle, usuario)
            return r
    except IntegrityError as exc:
        raise servicios.HorarioNoDisponible("Ese horario ya no está disponible.") from exc
