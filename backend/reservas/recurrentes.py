"""Reservas recurrentes: horarios fijos semanales (escuela, grupos de adultos…).

Las sesiones no se guardan una por una: se calculan a partir de la regla. Así una regla «lunes y miércoles
17:00–19:00» ocupa la cancha todas las semanas sin crear cientos de filas, y al editarla o terminarla basta
con cambiar la regla. `servicios._intervalos_ocupados` suma estas sesiones a las reservas y bloqueos, de modo
que la web, el panel y la reprogramación ven esas horas como ocupadas.
"""
from datetime import date, datetime, time, timedelta

from django.utils import timezone

from canchas.models import Bloqueo

from . import servicios
from .models import Reserva, ReservaRecurrente

DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"]
DIAS_CORTO = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"]
HORIZONTE_DIAS = 364  # hasta cuándo se revisan choques al crear o editar una regla
DURACION_MAX_MIN = 8 * 60


def ocurrencias(regla, desde: datetime, hasta: datetime):
    """Sesiones de la regla que tocan el intervalo [desde, hasta): lista de (fecha, inicio, fin)."""
    if not regla.activa:
        return []
    d = max(timezone.localtime(desde).date() - timedelta(days=1), regla.fecha_inicio)
    ultimo = timezone.localtime(hasta).date()
    if regla.fecha_fin:
        ultimo = min(ultimo, regla.fecha_fin)
    omitidas = set(regla.fechas_omitidas or [])
    dur = timedelta(minutes=regla.duracion_min)
    salida = []
    while d <= ultimo:
        if d.weekday() in regla.dias_semana and d not in omitidas:
            ini = servicios._combinar(d, regla.hora_inicio)
            if ini < hasta and ini + dur > desde:
                salida.append((d, ini, ini + dur))
        d += timedelta(days=1)
    return salida


def reglas_de_cancha(cancha, desde: datetime, hasta: datetime, excluir=None):
    qs = ReservaRecurrente.objects.filter(
        cancha=cancha, activa=True,
        fecha_inicio__lte=timezone.localtime(hasta).date(),
    ).exclude(fecha_fin__lt=timezone.localtime(desde).date() - timedelta(days=1))
    if excluir is not None:
        qs = qs.exclude(pk=excluir)
    return qs


def intervalos_recurrentes(cancha, desde, hasta, excluir_regla=None):
    """(inicio, fin) de las sesiones fijas que ocupan la cancha en ese intervalo."""
    salida = []
    for regla in reglas_de_cancha(cancha, desde, hasta, excluir_regla):
        salida += [(i, f) for _, i, f in ocurrencias(regla, desde, hasta)]
    return salida


def _etiqueta(inicio: datetime) -> str:
    local = timezone.localtime(inicio)
    return f"{DIAS_CORTO[local.weekday()]} {local:%d/%m %H:%M}"


def _choques(cancha, sesiones, ahora, excluir_regla=None):
    """Cruces de las sesiones dadas [(inicio, fin)] con reservas, bloqueos y otras reglas. Lista de textos."""
    sesiones = [(i, f) for i, f in sesiones if f > ahora]  # lo que ya pasó no estorba
    if not sesiones:
        return []
    desde, hasta = min(i for i, _ in sesiones), max(f for _, f in sesiones)
    ocupados = []
    for r in Reserva.objects.activas(ahora).filter(cancha=cancha, inicio__lt=hasta, fin__gt=desde).select_related("cliente"):
        ocupados.append((r.inicio, r.fin, f"reserva de {r.cliente.nombre}"))
    bloqueos = Bloqueo.objects.filter(inicio__lt=hasta, fin__gt=desde)
    for b in bloqueos.filter(cancha=cancha) | bloqueos.filter(cancha__isnull=True):
        ocupados.append((b.inicio, b.fin, "un bloqueo" + (f" ({b.motivo})" if b.motivo else "")))
    for otra in reglas_de_cancha(cancha, desde, hasta, excluir_regla):
        for _, i, f in ocurrencias(otra, desde, hasta):
            ocupados.append((i, f, f"«{otra.nombre}»"))
    choques = []
    for i, f in sesiones:
        for oi, of, que in ocupados:
            if oi < f and of > i:
                choques.append((i, que))
                break
    return [f"{_etiqueta(i)} ({que})" for i, que in sorted(choques, key=lambda x: x[0])]


def _mensaje_choques(choques):
    n = len(choques)
    muestra = "; ".join(choques[:3]) + (f" y {n - 3} más" if n > 3 else "")
    que = "una reserva o bloqueo ya agendado" if n == 1 else f"{n} reservas o bloqueos ya agendados"
    return (
        f"Ese horario choca con {que}: {muestra}. "
        "Libera esos horarios primero (cancela o mueve lo agendado) o elige otro horario."
    )


def validar_regla(regla, ahora=None, es_nueva=False):
    """Comprueba la regla completa. Lanza ReservaError (con mensaje para el usuario) si algo no cuadra."""
    ahora = ahora or timezone.now()
    cancha = regla.cancha
    if not cancha.activa:
        raise servicios.CanchaInactiva("La cancha no está activa.")
    dias = sorted(set(regla.dias_semana or []))
    if not dias or any(d not in range(7) for d in dias):
        raise servicios.ReservaError("Elige al menos un día de la semana.")
    regla.dias_semana = dias
    if regla.hora_inicio.minute % servicios.PASO or regla.hora_inicio.second:
        raise servicios.InicioInvalido("La hora de inicio debe ser en punto o y media.")
    if regla.duracion_min % servicios.PASO or not servicios.PASO <= regla.duracion_min <= DURACION_MAX_MIN:
        raise servicios.DuracionInvalida("La duración debe ser múltiplo de 30 minutos y de hasta 8 horas.")
    if regla.fecha_fin and regla.fecha_fin < regla.fecha_inicio:
        raise servicios.ReservaError("La fecha de fin no puede ser anterior a la de inicio.")
    hoy = timezone.localtime(ahora).date()
    if es_nueva and regla.fecha_inicio < hoy:
        raise servicios.InicioPasado("La fecha de inicio no puede ser anterior a hoy.")

    base = max(regla.fecha_inicio, hoy)
    tope = base + timedelta(days=HORIZONTE_DIAS)
    if regla.fecha_fin:
        tope = min(tope, regla.fecha_fin)
    if tope < base:
        return  # la regla ya terminó: no ocupa nada hacia adelante

    # ¿La cancha atiende en ese horario? Basta revisar una fecha por cada día de la semana elegido.
    dur = timedelta(minutes=regla.duracion_min)
    for dia in dias:
        d = base + timedelta(days=(dia - base.weekday()) % 7)
        if d > tope:
            continue
        ini = servicios._combinar(d, regla.hora_inicio)
        if servicios._ventana_que_contiene(cancha, ini, ini + dur) is None:
            raise servicios.FueraDeHorario(
                f"La cancha no atiende los {DIAS[dia]} de {regla.hora_inicio:%H:%M} a {(ini + dur):%H:%M}."
            )

    if not regla.activa:
        return
    sesiones = [(i, f) for _, i, f in ocurrencias(regla, servicios._combinar(base, time.min), servicios._combinar(tope + timedelta(days=1), time.min))]
    choques = _choques(cancha, sesiones, ahora, excluir_regla=regla.pk)
    if choques:
        raise servicios.HorarioNoDisponible(_mensaje_choques(choques))


def omitir_fecha(regla, fecha: date):
    """Salta una sesión concreta (feriado, torneo…) sin tocar el resto de la serie."""
    if fecha.weekday() not in regla.dias_semana or fecha < regla.fecha_inicio or (regla.fecha_fin and fecha > regla.fecha_fin):
        raise servicios.ReservaError("Esa fecha no es una sesión de esta reserva recurrente.")
    if fecha not in regla.fechas_omitidas:
        regla.fechas_omitidas = sorted([*regla.fechas_omitidas, fecha])
        regla.save(update_fields=["fechas_omitidas"])
    return regla


def restaurar_fecha(regla, fecha: date, ahora=None):
    """Vuelve a activar una sesión omitida, si en ese horario no se reservó otra cosa mientras tanto."""
    ahora = ahora or timezone.now()
    if fecha in regla.fechas_omitidas:
        ini = servicios._combinar(fecha, regla.hora_inicio)
        choques = _choques(regla.cancha, [(ini, ini + timedelta(minutes=regla.duracion_min))], ahora, excluir_regla=regla.pk)
        if choques:
            raise servicios.HorarioNoDisponible(
                f"No se puede restaurar: ese horario ya está ocupado ({choques[0]})."
            )
        regla.fechas_omitidas = [f for f in regla.fechas_omitidas if f != fecha]
        regla.save(update_fields=["fechas_omitidas"])
    return regla


def proxima_sesion(regla, ahora=None):
    """Fecha de la próxima sesión (o la que está en curso), o None."""
    ahora = ahora or timezone.now()
    for d, _, fin in ocurrencias(regla, ahora, ahora + timedelta(days=60)):
        if fin > ahora:
            return d
    return None
