"""Reportes de gestión: ventas, cobros, ocupación y horas pico de un periodo.

Definiciones (importantes para que las cifras se entiendan igual en pantalla, PDF y Excel):
  - «Ventas»: valor de las reservas confirmadas o completadas cuyo juego cae en el periodo.
  - «Cobrado»: dinero que realmente entró (adelantos y saldos) menos reembolsos, por la fecha del pago.
  - «Horas disponibles»: horas de atención de las canchas activas en el periodo (según sus horarios).
  - «Ocupación»: horas reservadas (confirmadas, completadas y no asistió) ÷ horas disponibles.
"""
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from io import BytesIO

from django.utils import timezone
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

from canchas.models import Cancha, HorarioCancha
from pagos.models import Pago
from promociones.models import UsoPromocion
from reservas.models import Reserva

E = Reserva.Estado
REALIZADAS = [E.CONFIRMADA, E.COMPLETADA, E.NO_ASISTIO]
VENTAS = [E.CONFIRMADA, E.COMPLETADA]
MAX_DIAS = 366
DIAS = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]
CERO = Decimal("0.00")


class RangoInvalido(ValueError):
    pass


def validar_rango(desde: date, hasta: date):
    if hasta < desde:
        raise RangoInvalido("La fecha final no puede ser anterior a la inicial.")
    if (hasta - desde).days + 1 > MAX_DIAS:
        raise RangoInvalido(f"El periodo máximo es de {MAX_DIAS} días.")


def _limites(desde: date, hasta: date):
    ini = timezone.make_aware(datetime.combine(desde, time.min))
    fin = timezone.make_aware(datetime.combine(hasta + timedelta(days=1), time.min))
    return ini, fin


def _m(v) -> Decimal:
    return Decimal(v or 0).quantize(CERO)


def _horas(r: Reserva) -> Decimal:
    return Decimal((r.fin - r.inicio).total_seconds()) / Decimal(3600)


def _horas_disponibles(desde: date, hasta: date):
    """Horas de atención por cancha activa en el periodo (según sus horarios por día)."""
    dias_por_semana = defaultdict(int)
    d = desde
    while d <= hasta:
        dias_por_semana[d.weekday()] += 1
        d += timedelta(days=1)
    por_cancha = defaultdict(Decimal)
    for h in HorarioCancha.objects.filter(cancha__activa=True):
        a = h.apertura.hour * 60 + h.apertura.minute
        c = h.cierre.hour * 60 + h.cierre.minute
        minutos = (c - a) % 1440 or 1440  # cierre <= apertura = cierra al día siguiente
        por_cancha[h.cancha_id] += Decimal(minutos) / 60 * dias_por_semana[h.dia_semana]
    return por_cancha


def calcular(desde: date, hasta: date) -> dict:
    validar_rango(desde, hasta)
    ini, fin = _limites(desde, hasta)
    reservas = list(
        Reserva.objects.filter(inicio__gte=ini, inicio__lt=fin).select_related("cancha", "cliente")
    )
    por_estado = defaultdict(int)
    for r in reservas:
        por_estado[r.estado] += 1

    realizadas = [r for r in reservas if r.estado in REALIZADAS]
    vendidas = [r for r in reservas if r.estado in VENTAS]
    ventas = sum((r.precio_total for r in vendidas), CERO)
    descuentos = sum((r.descuento for r in realizadas), CERO)
    horas_reservadas = sum((_horas(r) for r in realizadas), Decimal(0))

    disponibles = _horas_disponibles(desde, hasta)
    horas_disponibles = sum(disponibles.values(), Decimal(0))

    # ── Cobros (por fecha del pago) ──
    pagos = list(Pago.objects.filter(fecha__gte=ini, fecha__lt=fin).select_related("reserva__cliente", "reserva__cancha").order_by("fecha"))
    ingresos = reembolsos = CERO
    por_metodo = defaultdict(lambda: CERO)
    for p in pagos:
        if p.tipo == Pago.Tipo.REEMBOLSO:
            reembolsos += p.monto
            por_metodo[p.metodo] -= p.monto
        else:
            ingresos += p.monto
            por_metodo[p.metodo] += p.monto

    # ── Por día ──
    dia = {}
    d = desde
    while d <= hasta:
        dia[d] = {"fecha": d.isoformat(), "reservas": 0, "horas": Decimal(0), "ventas": CERO}
        d += timedelta(days=1)
    for r in realizadas:
        f = dia[timezone.localtime(r.inicio).date()]
        f["reservas"] += 1
        f["horas"] += _horas(r)
        if r.estado in VENTAS:
            f["ventas"] += r.precio_total

    # ── Por cancha ──
    canchas = {c.id: c for c in Cancha.objects.all()}
    pc = {cid: {"cancha": c.nombre, "reservas": 0, "horas": Decimal(0), "ventas": CERO} for cid, c in canchas.items()}
    for r in realizadas:
        f = pc[r.cancha_id]
        f["reservas"] += 1
        f["horas"] += _horas(r)
        if r.estado in VENTAS:
            f["ventas"] += r.precio_total
    por_cancha = []
    for cid, f in pc.items():
        disp = disponibles.get(cid, Decimal(0))
        if not (f["reservas"] or disp):
            continue
        por_cancha.append({
            "cancha": f["cancha"], "reservas": f["reservas"], "horas": _r1(f["horas"]),
            "horas_disponibles": _r1(disp), "ocupacion": _pct(f["horas"], disp), "ventas": str(_m(f["ventas"])),
        })

    # ── Mapa de calor: horas reservadas por día de la semana y hora ──
    calor = defaultdict(lambda: Decimal(0))
    for r in realizadas:
        t = timezone.localtime(r.inicio)
        for _ in range(int((r.fin - r.inicio).total_seconds() // 1800)):
            calor[(t.weekday(), t.hour)] += Decimal("0.5")
            t += timedelta(minutes=30)
    mapa = [{"dia": k[0], "hora": k[1], "horas": _r1(v)} for k, v in sorted(calor.items())]
    pico = sorted(mapa, key=lambda x: -float(x["horas"]))[:5]

    # ── Clientes y promociones ──
    clientes = defaultdict(lambda: {"reservas": 0, "gasto": CERO, "telefono": ""})
    for r in vendidas:
        c = clientes[r.cliente.nombre]
        c["reservas"] += 1
        c["gasto"] += r.precio_total
        c["telefono"] = r.cliente.telefono
    top_clientes = sorted(
        ({"nombre": n, "telefono": v["telefono"], "reservas": v["reservas"], "gasto": str(_m(v["gasto"]))} for n, v in clientes.items()),
        key=lambda x: (-x["reservas"], -float(x["gasto"])),
    )[:10]

    usos = defaultdict(lambda: {"usos": 0, "monto": CERO})
    for u in UsoPromocion.objects.filter(reserva__in=[r.id for r in realizadas]):
        usos[u.nombre]["usos"] += 1
        usos[u.nombre]["monto"] += u.monto
    promociones = sorted(
        ({"nombre": n, "usos": v["usos"], "monto": str(_m(v["monto"]))} for n, v in usos.items()),
        key=lambda x: -float(x["monto"]),
    )

    return {
        "desde": desde.isoformat(), "hasta": hasta.isoformat(),
        "resumen": {
            "reservas": len(realizadas), "ventas": str(_m(ventas)),
            "ticket_promedio": str(_m(ventas / len(vendidas))) if vendidas else str(CERO),
            "cobrado": str(_m(ingresos - reembolsos)), "ingresos": str(_m(ingresos)), "reembolsos": str(_m(reembolsos)),
            "descuentos": str(_m(descuentos)),
            "horas_reservadas": _r1(horas_reservadas), "horas_disponibles": _r1(horas_disponibles),
            "ocupacion": _pct(horas_reservadas, horas_disponibles),
            "canceladas": por_estado[E.CANCELADA], "expiradas": por_estado[E.EXPIRADA], "no_asistio": por_estado[E.NO_ASISTIO],
            "por_estado": dict(por_estado),
        },
        "por_dia": [{**v, "horas": _r1(v["horas"]), "ventas": str(_m(v["ventas"]))} for v in dia.values()],
        "por_cancha": por_cancha,
        "por_metodo": {k: str(_m(v)) for k, v in por_metodo.items()},
        "mapa_calor": mapa, "horas_pico": pico,
        "top_clientes": top_clientes, "promociones": promociones,
        "_reservas": realizadas, "_pagos": pagos,   # para la exportación; no se serializan
    }


def _r1(v) -> str:
    return str(Decimal(v).quantize(Decimal("0.1")))


def _pct(parte, total) -> str:
    return _r1(Decimal(parte) * 100 / Decimal(total)) if total else "0.0"


def publico(reporte: dict) -> dict:
    return {k: v for k, v in reporte.items() if not k.startswith("_")}


# ── Excel ──────────────────────────────────────────────────────────────────
def _txt(v):
    """Evita que Excel interprete un texto cualquiera como fórmula (=, +, -, @)."""
    return "'" + v if isinstance(v, str) and v[:1] in ("=", "+", "-", "@") else v


def _hoja(wb, titulo, encabezados, filas, anchos=None, primera=False):
    ws = wb.active if primera else wb.create_sheet()
    ws.title = titulo
    ws.append(encabezados)
    for c in ws[1]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="047857")
        c.alignment = Alignment(vertical="center", wrap_text=True)
    for f in filas:
        ws.append([_txt(x) for x in f])
    for i, h in enumerate(encabezados, start=1):
        ws.column_dimensions[get_column_letter(i)].width = (anchos or {}).get(i, max(14, len(h) + 4))
    ws.freeze_panes = "A2"
    return ws


def exportar_xlsx(rep: dict) -> bytes:
    wb = Workbook()
    r = rep["resumen"]
    filas = [
        ("Periodo", f"{rep['desde']} a {rep['hasta']}"),
        ("Reservas realizadas", r["reservas"]), ("Ventas (Bs)", float(r["ventas"])),
        ("Ticket promedio (Bs)", float(r["ticket_promedio"])), ("Cobrado neto (Bs)", float(r["cobrado"])),
        ("Ingresos cobrados (Bs)", float(r["ingresos"])), ("Reembolsos (Bs)", float(r["reembolsos"])),
        ("Descuentos otorgados (Bs)", float(r["descuentos"])), ("Horas reservadas", float(r["horas_reservadas"])),
        ("Horas disponibles", float(r["horas_disponibles"])), ("Ocupación (%)", float(r["ocupacion"])),
        ("Reservas canceladas", r["canceladas"]), ("Reservas expiradas", r["expiradas"]), ("No asistieron", r["no_asistio"]),
    ]
    _hoja(wb, "Resumen", ["Indicador", "Valor"], filas, {1: 32, 2: 24}, primera=True)
    _hoja(wb, "Por día", ["Fecha", "Reservas", "Horas", "Ventas (Bs)"],
          [(x["fecha"], x["reservas"], float(x["horas"]), float(x["ventas"])) for x in rep["por_dia"]])
    _hoja(wb, "Por cancha", ["Cancha", "Reservas", "Horas reservadas", "Horas disponibles", "Ocupación (%)", "Ventas (Bs)"],
          [(x["cancha"], x["reservas"], float(x["horas"]), float(x["horas_disponibles"]), float(x["ocupacion"]), float(x["ventas"])) for x in rep["por_cancha"]],
          {1: 26})
    _hoja(wb, "Cobros", ["Fecha", "Reserva", "Cliente", "Tipo", "Método", "Monto (Bs)"],
          [(timezone.localtime(p.fecha).strftime("%Y-%m-%d %H:%M"), p.reserva.codigo, p.reserva.cliente.nombre, p.get_tipo_display(), p.get_metodo_display(),
            float(-p.monto if p.tipo == Pago.Tipo.REEMBOLSO else p.monto)) for p in rep["_pagos"]],
          {1: 18, 3: 28})
    _hoja(wb, "Reservas", ["Fecha", "Hora", "Cancha", "Cliente", "Celular", "Estado", "Precio", "Descuento", "Total (Bs)", "Código"],
          [(timezone.localtime(x.inicio).strftime("%Y-%m-%d"), f"{timezone.localtime(x.inicio):%H:%M}–{timezone.localtime(x.fin):%H:%M}", x.cancha.nombre,
            x.cliente.nombre, x.cliente.telefono, x.get_estado_display(), float(x.precio_original), float(x.descuento), float(x.precio_total), x.codigo)
           for x in sorted(rep["_reservas"], key=lambda x: x.inicio)],
          {3: 20, 4: 28, 5: 16})
    _hoja(wb, "Horas pico", ["Día", "Hora", "Horas reservadas"],
          [(DIAS[x["dia"]], f"{x['hora']:02d}:00", float(x["horas"])) for x in rep["mapa_calor"]])
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()
