"""Pagos: aprobar adelantos, rechazar comprobantes, registrar cobros y reembolsos."""
from datetime import timedelta
from decimal import Decimal
from urllib.parse import quote

from django.db import transaction
from django.utils import timezone

from core.models import ConfiguracionComplejo
from reservas.models import Reserva
from reservas.servicios import ReservaError, minutos_retencion, registrar_evento

from .models import Pago

E = Reserva.Estado
CENT = Decimal("0.01")


class EstadoInvalido(ReservaError):
    pass


class PagoInvalido(ReservaError):
    pass


def totales(reserva: Reserva):
    """(pagado_neto, saldo) de una reserva, contando reembolsos."""
    pagado = Decimal(0)
    for p in reserva.pagos.all():
        pagado += -p.monto if p.tipo == Pago.Tipo.REEMBOLSO else p.monto
    return pagado, reserva.precio_total - pagado


def _bloquear(reserva: Reserva) -> Reserva:
    return Reserva.objects.select_for_update().get(pk=reserva.pk)


def _monto(valor, defecto=None) -> Decimal:
    try:
        m = Decimal(str(valor if valor not in (None, "") else defecto)).quantize(CENT)
    except Exception:
        raise PagoInvalido("El monto no es válido.")
    if m < 0:
        raise PagoInvalido("El monto no puede ser negativo.")
    return m


def reportar_pago(reserva: Reserva, ahora=None) -> Reserva:
    """El cliente avisa que ya pagó por QR o transferencia: pasa a la bandeja "por verificar"."""
    ahora = ahora or timezone.now()
    with transaction.atomic():
        r = _bloquear(reserva)
        if r.estado == E.PAGO_REPORTADO:
            return r  # ya estaba reportado: operación idempotente
        if r.estado != E.PENDIENTE_PAGO or (r.expira_en and r.expira_en <= ahora):
            raise EstadoInvalido("El tiempo para pagar esta reserva venció. Vuelve a reservar o escríbenos por WhatsApp.")
        if r.metodo_pago == Reserva.MetodoPago.EFECTIVO:
            raise EstadoInvalido("Esta reserva se paga en efectivo en el local.")
        r.estado = E.PAGO_REPORTADO
        r.expira_en = None
        r.save(update_fields=["estado", "expira_en", "actualizado"])
        registrar_evento(r, "pago_reportado", "El cliente avisó que ya pagó.")
        return r


def aprobar_reserva(reserva, monto=None, metodo=None, comprobante=None, notas="", usuario=None, ahora=None) -> Reserva:
    """Verifica el adelanto: registra el pago y confirma la reserva."""
    ahora = ahora or timezone.now()
    with transaction.atomic():
        r = _bloquear(reserva)
        if r.estado not in (E.PENDIENTE_PAGO, E.PAGO_REPORTADO):
            raise EstadoInvalido(f"No se puede aprobar una reserva «{r.get_estado_display()}».")
        if r.estado == E.PENDIENTE_PAGO and r.expira_en and r.expira_en <= ahora:
            raise EstadoInvalido("El tiempo de retención ya venció; el horario pudo haberse liberado.")
        monto = _monto(monto, r.adelanto_requerido)
        if monto > r.precio_total:
            raise PagoInvalido("El adelanto no puede superar el total de la reserva.")
        metodo = metodo or r.metodo_pago or Reserva.MetodoPago.EFECTIVO
        if metodo not in Reserva.MetodoPago.values:
            raise PagoInvalido("Método de pago no válido.")
        if monto > 0:
            Pago.objects.create(
                reserva=r, tipo=Pago.Tipo.ADELANTO, monto=monto, metodo=metodo, fecha=ahora,
                comprobante=comprobante or "", notas=notas, registrado_por=usuario,
            )
        r.estado = E.CONFIRMADA
        r.expira_en = None
        r.save(update_fields=["estado", "expira_en", "actualizado"])
        registrar_evento(r, "confirmada", f"Adelanto de Bs {monto} por {metodo}." if monto > 0 else "Sin adelanto.", usuario)
        return r


def rechazar_pago(reserva, motivo="", ahora=None) -> Reserva:
    """El comprobante no es válido: vuelve a "pendiente de pago" con tiempo nuevo para reintentar."""
    ahora = ahora or timezone.now()
    with transaction.atomic():
        r = _bloquear(reserva)
        if r.estado != E.PAGO_REPORTADO:
            raise EstadoInvalido("Solo se puede rechazar un pago que está por verificar.")
        r.estado = E.PENDIENTE_PAGO
        r.expira_en = ahora + timedelta(minutes=minutos_retencion(r.metodo_pago or "qr"))
        if motivo:
            r.notas = (r.notas + "\n" if r.notas else "") + f"Pago rechazado: {motivo}"
        r.save(update_fields=["estado", "expira_en", "notas", "actualizado"])
        registrar_evento(r, "pago_rechazado", motivo or "Pago rechazado.")
        return r


def registrar_pago(reserva, tipo, monto, metodo, comprobante=None, notas="", usuario=None, ahora=None) -> Pago:
    """Registra un cobro adicional (saldo) sobre una reserva ya confirmada."""
    ahora = ahora or timezone.now()
    if tipo not in (Pago.Tipo.ADELANTO, Pago.Tipo.SALDO):
        raise PagoInvalido("Tipo de pago no válido.")
    if metodo not in Reserva.MetodoPago.values:
        raise PagoInvalido("Método de pago no válido.")
    with transaction.atomic():
        r = _bloquear(reserva)
        if r.estado not in (E.CONFIRMADA, E.COMPLETADA, E.NO_ASISTIO):
            raise EstadoInvalido("Solo se registran pagos en reservas confirmadas.")
        monto = _monto(monto)
        if monto <= 0:
            raise PagoInvalido("El monto debe ser mayor que cero.")
        _, saldo = totales(r)
        if monto > saldo:
            raise PagoInvalido(f"El monto supera el saldo pendiente (Bs {saldo}).")
        pago = Pago.objects.create(
            reserva=r, tipo=tipo, monto=monto, metodo=metodo, fecha=ahora,
            comprobante=comprobante or "", notas=notas, registrado_por=usuario,
        )
        registrar_evento(r, "cobro", f"{pago.get_tipo_display()} de Bs {monto} por {metodo}.", usuario)
        return pago


# ── WhatsApp ───────────────────────────────────────────────────────────────
def _solo_digitos(valor: str) -> str:
    return "".join(c for c in (valor or "") if c.isdigit())


def url_whatsapp(numero: str, texto: str) -> str:
    return f"https://wa.me/{_solo_digitos(numero)}?text={quote(texto)}"


def url_whatsapp_comprobante(reserva: Reserva, config: ConfiguracionComplejo | None = None) -> str:
    """Enlace al WhatsApp del responsable con el mensaje listo para enviar el comprobante."""
    config = config or ConfiguracionComplejo.obtener()
    ini = timezone.localtime(reserva.inicio)
    fin = timezone.localtime(reserva.fin)
    texto = (
        f"Hola, soy {reserva.cliente.nombre}. Reservé {reserva.cancha.nombre} el "
        f"{ini:%d/%m/%Y} de {ini:%H:%M} a {fin:%H:%M} (código {reserva.codigo}). "
        f"Adjunto el comprobante del adelanto de {config.moneda} {reserva.adelanto_requerido}."
    )
    return url_whatsapp(config.whatsapp, texto)


def url_whatsapp_reserva_directa(cancha, inicio, duracion_min, config=None) -> str:
    """Para quien prefiere reservar sin adelanto: abre el chat con el responsable."""
    config = config or ConfiguracionComplejo.obtener()
    ini = timezone.localtime(inicio)
    texto = (
        f"Hola, quisiera reservar {cancha.nombre} el {ini:%d/%m/%Y} a las {ini:%H:%M} "
        f"por {duracion_min} minutos."
    )
    return url_whatsapp(config.whatsapp, texto)
