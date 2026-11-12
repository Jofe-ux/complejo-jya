"""Motor de reservas: precios, disponibilidad, retención y creación.

Todas las funciones aceptan `ahora` para poder probarlas sin depender del reloj.
Los horarios se interpretan en la zona horaria del proyecto (America/La_Paz).
"""
import time
from datetime import date, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from canchas.models import Bloqueo, Cancha
from clientes.models import Cliente
from core.models import ConfiguracionComplejo
from promociones import servicios as promos

from .models import EventoReserva, Reserva

PASO = 30  # minutos: unidad mínima de reserva
CENT = Decimal("0.01")


# ── Errores ────────────────────────────────────────────────────────────────
class ReservaError(Exception):
    """Base: el mensaje es apto para mostrarse al usuario."""


class CanchaInactiva(ReservaError):
    pass


class DuracionInvalida(ReservaError):
    pass


class InicioInvalido(ReservaError):
    pass


class InicioPasado(ReservaError):
    pass


class FueraDeHorario(ReservaError):
    pass


class HorarioNoDisponible(ReservaError):
    pass


class SinTarifa(ReservaError):
    pass


class MetodoPagoInvalido(ReservaError):
    pass


class CuponInvalido(ReservaError):
    pass


class DemasiadasRetenciones(ReservaError):
    pass


# ── Utilidades de tiempo ───────────────────────────────────────────────────
def _combinar(fecha: date, hora) -> datetime:
    return timezone.make_aware(datetime.combine(fecha, hora))


def ventana(cancha: Cancha, fecha: date):
    """(apertura, cierre) de la cancha para ese día, o None si no abre."""
    h = cancha.horarios.filter(dia_semana=fecha.weekday()).first()
    if h is None:
        return None
    inicio = _combinar(fecha, h.apertura)
    dia_cierre = fecha + timedelta(days=1) if h.cierre <= h.apertura else fecha
    return inicio, _combinar(dia_cierre, h.cierre)


def _ventana_que_contiene(cancha, inicio, fin):
    local = timezone.localtime(inicio).date()
    for d in (local, local - timedelta(days=1)):
        w = ventana(cancha, d)
        if w and w[0] <= inicio and fin <= w[1]:
            return w
    return None


# ── Precios ────────────────────────────────────────────────────────────────
def _precio_hora_en(tarifas, momento: datetime) -> Decimal:
    local = timezone.localtime(momento)
    minuto = local.hour * 60 + local.minute
    candidatas = [
        t for t in tarifas
        if t.inicio_min <= minuto < t.fin_min and t.dia_semana in (None, local.weekday())
    ]
    if not candidatas:
        raise SinTarifa("No hay una tarifa definida para ese horario.")
    # La tarifa de un día concreto gana sobre la general.
    candidatas.sort(key=lambda t: t.dia_semana is None)
    return candidatas[0].precio_hora


def calcular_precio(cancha: Cancha, inicio: datetime, fin: datetime, tarifas=None) -> Decimal:
    """Suma cada tramo de 30 min con la tarifa vigente en ese tramo."""
    tarifas = list(cancha.tarifas.all()) if tarifas is None else tarifas
    total = Decimal(0)
    t = inicio
    while t < fin:
        total += _precio_hora_en(tarifas, t) * Decimal(PASO) / Decimal(60)
        t += timedelta(minutes=PASO)
    return total.quantize(CENT, rounding=ROUND_HALF_UP)


def calcular_adelanto(cancha: Cancha, precio_total: Decimal, config=None) -> Decimal:
    config = config or ConfiguracionComplejo.obtener()
    if cancha.adelanto_modo:
        modo, valor = cancha.adelanto_modo, cancha.adelanto_valor or Decimal(0)
    else:
        modo, valor = config.adelanto_modo, config.adelanto_valor
    if modo == "porcentaje":
        monto = precio_total * Decimal(valor) / Decimal(100)
    elif modo == "monto":
        monto = min(Decimal(valor), precio_total)
    else:
        monto = Decimal(0)
    return monto.quantize(CENT, rounding=ROUND_HALF_UP)


# ── Validación y disponibilidad ────────────────────────────────────────────
def validar_duracion(cancha: Cancha, duracion_min: int):
    if duracion_min % cancha.incremento:
        raise DuracionInvalida(f"La duración debe ser múltiplo de {cancha.incremento} minutos.")
    if not cancha.duracion_minima <= duracion_min <= cancha.duracion_maxima:
        raise DuracionInvalida(
            f"La duración debe estar entre {cancha.duracion_minima} y {cancha.duracion_maxima} minutos."
        )


def registrar_evento(reserva, accion: str, detalle: str = "", usuario=None):
    """Anota un cambio en el historial de la reserva."""
    return EventoReserva.objects.create(
        reserva=reserva, accion=accion, detalle=detalle[:300], usuario=usuario
    )


def _intervalos_ocupados(cancha, desde, hasta, ahora, excluir=None):
    reservas = Reserva.objects.activas(ahora).filter(cancha=cancha, inicio__lt=hasta, fin__gt=desde)
    if excluir is not None:
        reservas = reservas.exclude(pk=excluir)
    bloqueos = Bloqueo.objects.filter(inicio__lt=hasta, fin__gt=desde).filter(
        cancha=cancha
    ) | Bloqueo.objects.filter(inicio__lt=hasta, fin__gt=desde, cancha__isnull=True)
    from .recurrentes import intervalos_recurrentes  # import tardío: recurrentes usa este módulo

    fijos = intervalos_recurrentes(cancha, desde, hasta)  # escuela, grupos fijos…
    return [(r.inicio, r.fin) for r in reservas] + [(b.inicio, b.fin) for b in bloqueos] + fijos


def disponibilidad(cancha: Cancha, fecha: date, duracion_min=None, ahora=None, excluir_reserva=None):
    """Lista de horarios de inicio posibles ese día, con su precio y si están libres.

    `excluir_reserva` ignora una reserva existente (para reprogramarla sobre su propio horario).
    """
    ahora = ahora or timezone.now()
    duracion_min = duracion_min or cancha.duracion_minima
    validar_duracion(cancha, duracion_min)
    if not cancha.activa:
        return []
    w = ventana(cancha, fecha)
    if w is None:
        return []
    apertura, cierre = w
    ocupados = _intervalos_ocupados(cancha, apertura, cierre, ahora, excluir_reserva)
    tarifas = list(cancha.tarifas.all())
    dur = timedelta(minutes=duracion_min)
    # Promociones automáticas que no dependen del cliente (se cargan una sola vez para todo el día).
    candidatas = promos.cargar(automaticas=True)
    ctx = promos.contexto(candidatas, None, ahora)

    slots = []
    t = apertura
    while t + dur <= cierre:
        fin = t + dur
        libre = t >= ahora and not any(oi < fin and of > t for oi, of in ocupados)
        precio = precio_final = descuento = None
        try:
            precio = calcular_precio(cancha, t, fin, tarifas)
            hora1 = calcular_precio(cancha, t, min(fin, t + timedelta(minutes=60)), tarifas)
            cot = promos.aplicar(cancha, t, duracion_min, precio, hora1, candidatas, ctx)
            precio_final, descuento = cot["precio_total"], cot["descuento"]
        except SinTarifa:
            libre = False
        slots.append({
            "inicio": t, "fin": fin, "disponible": libre,
            "precio": precio, "precio_final": precio_final, "descuento": descuento,
        })
        t += timedelta(minutes=PASO)
    return slots


def validar_reserva(cancha: Cancha, inicio: datetime, duracion_min: int, ahora=None):
    """Valida reglas de negocio y devuelve (inicio, fin). No consulta reservas ajenas."""
    ahora = ahora or timezone.now()
    if not cancha.activa:
        raise CanchaInactiva("La cancha no está disponible para reservas.")
    validar_duracion(cancha, duracion_min)
    local = timezone.localtime(inicio)
    if local.minute % PASO or local.second or local.microsecond:
        raise InicioInvalido("La hora de inicio debe ser en punto o y media.")
    if inicio < ahora:
        raise InicioPasado("No se puede reservar en un horario que ya pasó.")
    fin = inicio + timedelta(minutes=duracion_min)
    if _ventana_que_contiene(cancha, inicio, fin) is None:
        raise FueraDeHorario("El horario está fuera de la atención de la cancha.")
    return inicio, fin


def _hay_conflicto(cancha, inicio, fin, ahora, excluir=None) -> bool:
    return bool(_intervalos_ocupados(cancha, inicio, fin, ahora, excluir))


# ── Retención y expiración ─────────────────────────────────────────────────
def expirar_vencidas(ahora=None) -> int:
    """Libera las retenciones sin pago cuyo tiempo se agotó. Devuelve cuántas."""
    ahora = ahora or timezone.now()
    return Reserva.objects.filter(
        estado=Reserva.Estado.PENDIENTE_PAGO, expira_en__lte=ahora
    ).update(estado=Reserva.Estado.EXPIRADA)


_ultima_revision = 0.0


def completar_vencidas(ahora=None) -> int:
    """Pasa a «Completada» las reservas confirmadas cuyo horario ya terminó. Devuelve cuántas.

    Hasta que termina su hora, la reserva sigue «Confirmada» y el administrador puede cambiarla
    (marcar «No asistió», reprogramar, cancelar…). Si pasó y nadie la tocó, se da por jugada.
    """
    ahora = ahora or timezone.now()
    E = Reserva.Estado
    ids = list(Reserva.objects.filter(estado=E.CONFIRMADA, fin__lte=ahora).values_list("id", flat=True))
    if not ids:
        return 0
    with transaction.atomic():
        n = Reserva.objects.filter(id__in=ids, estado=E.CONFIRMADA).update(estado=E.COMPLETADA)
        EventoReserva.objects.bulk_create([
            EventoReserva(reserva_id=i, accion="completada", detalle="Marcada como «Completada» automáticamente al terminar su horario.")
            for i in ids
        ])
    return n


def completar_vencidas_si_toca(cada_segundos=30) -> int:
    """Igual que `completar_vencidas`, pero como mucho una vez cada N segundos por proceso (para llamarla desde las vistas)."""
    global _ultima_revision
    ahora_m = time.monotonic()
    if ahora_m - _ultima_revision < cada_segundos:
        return 0
    _ultima_revision = ahora_m
    expirar_vencidas()  # sin proceso aparte (p. ej. Render gratis), esto mantiene al día las retenciones vencidas
    return completar_vencidas()


def minutos_retencion(metodo: str, config=None) -> int:
    config = config or ConfiguracionComplejo.obtener()
    return config.retencion_efectivo_min if metodo == Reserva.MetodoPago.EFECTIVO else config.retencion_qr_min


# ── Cotización con promociones ─────────────────────────────────────────────
def cotizar_reserva(
    cancha, inicio, fin, cliente=None, codigo="", automaticas=True, ahora=None, bloquear=False,
):
    """Precio de un horario con promociones y cupón aplicados.

    Devuelve el dict de `promociones.servicios.aplicar` (precio_original, descuento,
    precio_total, aplicadas, cupon).
    """
    ahora = ahora or timezone.now()
    tarifas = list(cancha.tarifas.all())
    precio = calcular_precio(cancha, inicio, fin, tarifas)
    hora1 = calcular_precio(cancha, inicio, min(fin, inicio + timedelta(minutes=60)), tarifas)
    candidatas = promos.cargar(codigo, automaticas)
    ctx = promos.contexto(candidatas, cliente, ahora, bloquear=bloquear)
    duracion = int((fin - inicio).total_seconds() // 60)
    return promos.aplicar(cancha, inicio, duracion, precio, hora1, candidatas, ctx, codigo)


# ── Creación ───────────────────────────────────────────────────────────────
def _crear(
    cancha, inicio, duracion_min, cliente, ahora, codigo="", automaticas=True, metodo_publico=None, **campos,
):
    """Crea la reserva dentro de una transacción serializada por cancha.

    `metodo_publico` (reserva web): calcula el adelanto sobre el total ya con descuento y decide
    si queda pendiente de pago o pasa directo a verificación.
    """
    try:
        with transaction.atomic():
            Cancha.objects.select_for_update().get(pk=cancha.pk)
            expirar_vencidas(ahora)
            inicio, fin = validar_reserva(cancha, inicio, duracion_min, ahora)
            if _hay_conflicto(cancha, inicio, fin, ahora):
                raise HorarioNoDisponible("Ese horario ya no está disponible.")
            cot = cotizar_reserva(cancha, inicio, fin, cliente, codigo, automaticas, ahora, bloquear=True)
            if promos.normalizar_codigo(codigo) and cot["cupon"] and not cot["cupon"]["aplicado"]:
                raise CuponInvalido(cot["cupon"]["mensaje"])

            if metodo_publico:
                config = ConfiguracionComplejo.obtener()
                adelanto = calcular_adelanto(cancha, cot["precio_total"], config)
                if adelanto > 0:
                    campos.update(
                        estado=Reserva.Estado.PENDIENTE_PAGO, adelanto_requerido=adelanto,
                        expira_en=ahora + timedelta(minutes=minutos_retencion(metodo_publico, config)),
                    )
                else:
                    campos.update(estado=Reserva.Estado.PAGO_REPORTADO, adelanto_requerido=0, expira_en=None)

            reserva = Reserva.objects.create(
                cancha=cancha, cliente=cliente, inicio=inicio, fin=fin,
                precio_original=cot["precio_original"], descuento=cot["descuento"],
                precio_total=cot["precio_total"], **campos,
            )
            promos.registrar_usos(reserva, cot["aplicadas"])
            detalle = f"Origen: {reserva.get_origen_display()}. Estado inicial: {reserva.get_estado_display()}."
            if cot["aplicadas"]:
                detalle += " Promociones: " + ", ".join(f"{a['nombre']} (−Bs {a['monto']})" for a in cot["aplicadas"]) + "."
            registrar_evento(reserva, "creada", detalle, reserva.creado_por)
            return reserva
    except IntegrityError as exc:  # carrera: otra reserva ganó por milisegundos
        raise HorarioNoDisponible("Ese horario ya no está disponible.") from exc


def crear_reserva_publica(cancha, inicio, duracion_min, datos_cliente, metodo_pago, ahora=None, codigo=""):
    """Reserva desde la web: retiene el horario hasta que se pague el adelanto.

    Aplica las promociones automáticas y el cupón (si es válido; si no, falla con `CuponInvalido`).
    Si el adelanto resulta cero, la reserva entra directamente a "por verificar" sin vencimiento.
    """
    ahora = ahora or timezone.now()
    if metodo_pago not in Reserva.MetodoPago.values:
        raise MetodoPagoInvalido("Método de pago no válido.")
    cliente = Cliente.obtener_o_crear(
        datos_cliente["nombre"], datos_cliente["telefono"],
        datos_cliente.get("email", ""), datos_cliente.get("documento", ""),
    )
    # Un mismo celular no puede acaparar horarios: máximo N reservas esperando pago a la vez.
    esperando = Reserva.objects.activas(ahora).filter(cliente=cliente, estado=Reserva.Estado.PENDIENTE_PAGO).count()
    if esperando >= settings.MAX_RETENCIONES_POR_CLIENTE:
        raise DemasiadasRetenciones(
            f"Ya tienes {esperando} reservas esperando pago. Págalas o cancélalas antes de reservar otra."
        )
    return _crear(
        cancha, inicio, duracion_min, cliente, ahora, codigo=codigo, metodo_publico=metodo_pago,
        origen=Reserva.Origen.WEB, metodo_pago=metodo_pago,
    )


def crear_reserva_manual(
    cancha, inicio, duracion_min, cliente, origen=Reserva.Origen.WHATSAPP,
    creado_por=None, notas="", ahora=None, codigo="", automaticas=True,
):
    """Reserva cargada por el administrador (WhatsApp o presencial): nace confirmada."""
    ahora = ahora or timezone.now()
    return _crear(
        cancha, inicio, duracion_min, cliente, ahora, codigo=codigo, automaticas=automaticas,
        estado=Reserva.Estado.CONFIRMADA, origen=origen, creado_por=creado_por, notas=notas,
    )
