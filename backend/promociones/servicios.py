"""Motor de promociones y cupones.

No conoce las tarifas: quien lo llama (reservas.servicios) le pasa el precio original y el
precio de la primera hora. Así este módulo no depende del de reservas y no hay ciclos de importación.

Reglas de combinación:
  - Las promociones *acumulables* que aplican se suman todas.
  - Entre las *no acumulables* solo cuenta la de mayor descuento.
  - El descuento total nunca supera el precio original.
"""
from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal

from django.db.models import Count
from django.utils import timezone

from reservas.models import Reserva

from .models import Promocion, UsoPromocion

CENT = Decimal("0.01")


@dataclass
class Contexto:
    """Datos que dependen del cliente y de los usos acumulados (se cargan una sola vez)."""

    cliente: object = None
    previas: int = 0
    usos_total: dict = field(default_factory=dict)
    usos_cliente: dict = field(default_factory=dict)


def _q(v) -> Decimal:
    return Decimal(v).quantize(CENT, rounding=ROUND_HALF_UP)


def normalizar_codigo(codigo) -> str:
    return (codigo or "").strip().upper().replace(" ", "")


def cargar(codigo="", automaticas=True):
    """Promociones candidatas: las automáticas activas y, si se pasó, el cupón con ese código."""
    from django.db.models import Q

    codigo = normalizar_codigo(codigo)
    filtro = Q(pk__in=[])
    if automaticas:
        filtro |= Q(activa=True, codigo="")
    if codigo:
        filtro |= Q(codigo=codigo)
    return list(Promocion.objects.filter(filtro).prefetch_related("canchas").distinct())


def contexto(promos, cliente=None, ahora=None, bloquear=False) -> Contexto:
    """Carga usos y reservas previas. Con `bloquear` fija las promos limitadas para evitar carreras."""
    ahora = ahora or timezone.now()
    ids = [p.id for p in promos]
    if bloquear:
        limitadas = [p.id for p in promos if p.usos_max is not None or p.usos_max_por_cliente is not None]
        if limitadas:
            list(Promocion.objects.select_for_update().filter(pk__in=limitadas).values_list("pk", flat=True))
    activas = Reserva.objects.activas(ahora)
    usos = UsoPromocion.objects.filter(promocion_id__in=ids, reserva__in=activas)
    ctx = Contexto(cliente=cliente)
    ctx.usos_total = dict(usos.values_list("promocion_id").annotate(n=Count("id")))
    if cliente is not None:
        ctx.usos_cliente = dict(usos.filter(reserva__cliente=cliente).values_list("promocion_id").annotate(n=Count("id")))
        ctx.previas = Reserva.objects.filter(cliente=cliente, estado=Reserva.Estado.COMPLETADA).count()
    return ctx


def motivo_no_aplica(p: Promocion, cancha, inicio, duracion_min: int, ctx: Contexto):
    """Texto que explica por qué no aplica, o None si aplica."""
    local = timezone.localtime(inicio)
    if not p.activa:
        return "Esta promoción no está activa."
    if p.fecha_inicio and local.date() < p.fecha_inicio:
        return f"Es válida desde el {p.fecha_inicio:%d/%m/%Y}."
    if p.fecha_fin and local.date() > p.fecha_fin:
        return f"Es válida hasta el {p.fecha_fin:%d/%m/%Y}."
    if p.dias_semana and local.weekday() not in p.dias_semana:
        return "No aplica el día de la semana elegido."
    ventana = p.ventana_min
    if ventana:
        minuto = local.hour * 60 + local.minute
        if not ventana[0] <= minuto < ventana[1]:
            return f"Solo aplica entre las {p.hora_desde:%H:%M} y las {p.hora_hasta:%H:%M}."
    canchas = {c.id for c in p.canchas.all()}
    if canchas and cancha.id not in canchas:
        return "No aplica a esta cancha."
    if duracion_min < p.duracion_minima_min:
        return f"Requiere reservar al menos {p.duracion_minima_min} minutos."
    if p.min_reservas_previas and ctx.previas < p.min_reservas_previas:
        return f"Es para clientes con al menos {p.min_reservas_previas} reservas completadas."
    if p.usos_max is not None and ctx.usos_total.get(p.id, 0) >= p.usos_max:
        return "Se agotó el cupo de esta promoción."
    if (p.usos_max_por_cliente is not None and ctx.cliente is not None
            and ctx.usos_cliente.get(p.id, 0) >= p.usos_max_por_cliente):
        return "Ya usaste esta promoción el máximo de veces permitido."
    return None


def monto_descuento(p: Promocion, precio_original: Decimal, precio_hora1: Decimal) -> Decimal:
    if p.tipo == Promocion.Tipo.PORCENTAJE:
        m = precio_original * p.valor / Decimal(100)
    elif p.tipo == Promocion.Tipo.MONTO:
        m = p.valor
    else:
        m = precio_hora1
    return _q(min(m, precio_original))


def aplicar(
    cancha, inicio, duracion_min, precio_original, precio_hora1, promos, ctx, codigo="",
):
    """Calcula el descuento. Devuelve un dict con el detalle y el estado del cupón (si se usó)."""
    precio_original = _q(precio_original)
    codigo = normalizar_codigo(codigo)
    cupon = None
    candidatas = []
    for p in promos:
        motivo = motivo_no_aplica(p, cancha, inicio, duracion_min, ctx)
        es_el_cupon = bool(codigo) and p.codigo == codigo
        if motivo:
            if es_el_cupon:
                cupon = {"codigo": codigo, "valido": False, "aplicado": False, "mensaje": motivo}
            continue
        monto = monto_descuento(p, precio_original, precio_hora1)
        if monto > 0:
            candidatas.append((p, monto))
        elif es_el_cupon:
            cupon = {"codigo": codigo, "valido": True, "aplicado": False, "mensaje": "El cupón no genera descuento en esta reserva."}

    if codigo and cupon is None and not any(p.codigo == codigo for p, _ in candidatas):
        cupon = {"codigo": codigo, "valido": False, "aplicado": False, "mensaje": "El cupón no existe o no está activo."}

    acumulables = [c for c in candidatas if c[0].acumulable]
    exclusivas = [c for c in candidatas if not c[0].acumulable]
    elegidas = list(acumulables)
    if exclusivas:
        elegidas.append(max(exclusivas, key=lambda c: c[1]))

    # Reparte el tope: el descuento total no puede pasar del precio original.
    restante = precio_original
    aplicadas = []
    for p, monto in sorted(elegidas, key=lambda c: c[1], reverse=True):
        monto = min(monto, restante)
        if monto <= 0:
            continue
        restante -= monto
        aplicadas.append({"promocion": p, "id": p.id, "nombre": p.nombre, "codigo": p.codigo, "monto": monto})

    if codigo and cupon is None:
        usado = any(a["codigo"] == codigo for a in aplicadas)
        cupon = {
            "codigo": codigo, "valido": True, "aplicado": usado,
            "mensaje": "Cupón aplicado." if usado else "Ya tienes una promoción con mayor descuento; este cupón no se acumula.",
        }

    descuento = _q(sum((a["monto"] for a in aplicadas), Decimal(0)))
    return {
        "precio_original": precio_original,
        "descuento": descuento,
        "precio_total": _q(precio_original - descuento),
        "aplicadas": aplicadas,
        "cupon": cupon,
    }


def registrar_usos(reserva, aplicadas):
    for a in aplicadas:
        UsoPromocion.objects.create(
            promocion=a["promocion"], reserva=reserva, nombre=a["nombre"], codigo=a["codigo"], monto=a["monto"],
        )


def resumen_texto(p: Promocion) -> str:
    """Frase corta para mostrar en el sitio: «20 % de descuento», «Bs 10 menos»…"""
    if p.tipo == Promocion.Tipo.PORCENTAJE:
        return f"{p.valor.normalize():f} % de descuento"
    if p.tipo == Promocion.Tipo.MONTO:
        return f"Bs {p.valor.normalize():f} de descuento"
    return "Primera hora gratis"
