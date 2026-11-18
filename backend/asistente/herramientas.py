"""Herramientas que el asistente puede usar para consultar y (con confirmación) modificar el sistema.

- Las de LECTURA se ejecutan al momento y devuelven datos reales; así el asistente no inventa cifras.
- Las de ESCRITURA nunca se ejecutan solas: se muestran al administrador como una propuesta y solo se aplican
  cuando él pulsa «Confirmar».
"""
import json
from datetime import date, datetime, timedelta
from decimal import Decimal

from django.db.models import Q, Sum
from django.utils import timezone

from canchas.models import Cancha
from clientes.models import Cliente
from core.models import ConfiguracionComplejo
from escuela.models import Alumno, Categoria, Modalidad
from escuela.serializers import AlumnoSerializer, PagoSerializer
from escuela.views import alumnos_filtrados, resumen_escuela
from reservas import servicios
from reservas.models import Reserva

MAX_FILAS = 40


def _fecha(valor, defecto=None) -> date:
    if not valor:
        return defecto or timezone.localdate()
    try:
        return date.fromisoformat(str(valor)[:10])
    except ValueError:
        raise ValueError(f"Fecha inválida «{valor}». Usa el formato AAAA-MM-DD.")


def _cancha(ref) -> Cancha:
    qs = Cancha.objects.all()
    if str(ref).isdigit():
        c = qs.filter(pk=int(ref)).first()
        if c:
            return c
    c = qs.filter(nombre__icontains=str(ref)).first()
    if not c:
        raise ValueError(f"No encontré la cancha «{ref}».")
    return c


def _hora(dt) -> str:
    return timezone.localtime(dt).strftime("%Y-%m-%d %H:%M")


# ── Lectura ──────────────────────────────────────────────────────────────────
def resumen_negocio(**_):
    hoy = timezone.localdate()
    ini = timezone.make_aware(datetime.combine(hoy, datetime.min.time()))
    reservas_hoy = Reserva.objects.filter(inicio__gte=ini, inicio__lt=ini + timedelta(days=1)).exclude(
        estado__in=["cancelada", "expirada"])
    por_verificar = Reserva.objects.filter(estado="pago_reportado").count()
    return {
        "fecha": str(hoy), "reservas_hoy": reservas_hoy.count(), "pagos_por_verificar": por_verificar,
        "escuela": resumen_escuela(),
    }


def listar_reservas(desde=None, hasta=None, estado=None, cancha=None, **_):
    d = _fecha(desde)
    h = _fecha(hasta, d)
    ini = timezone.make_aware(datetime.combine(d, datetime.min.time()))
    fin = timezone.make_aware(datetime.combine(h, datetime.min.time())) + timedelta(days=1)
    qs = Reserva.objects.select_related("cancha", "cliente").filter(inicio__gte=ini, inicio__lt=fin).order_by("inicio")
    if estado:
        qs = qs.filter(estado=estado)
    if cancha:
        qs = qs.filter(cancha=_cancha(cancha))
    total = qs.count()
    return {"total": total, "mostrando": min(total, MAX_FILAS), "reservas": [
        {"codigo": r.codigo, "cancha": r.cancha.nombre, "inicio": _hora(r.inicio), "fin": _hora(r.fin),
         "cliente": r.cliente.nombre, "telefono": r.cliente.telefono, "estado": r.estado,
         "total": str(r.precio_total), "origen": r.origen}
        for r in qs[:MAX_FILAS]
    ]}


def listar_canchas(**_):
    return [{"id": c.id, "nombre": c.nombre, "tipo": c.get_tipo_display(), "activa": c.activa,
             "duracion_minima": c.duracion_minima, "incremento": c.incremento} for c in Cancha.objects.all()]


def ver_disponibilidad(cancha, fecha=None, duracion_min=None, **_):
    c = _cancha(cancha)
    slots = servicios.disponibilidad(c, _fecha(fecha), int(duracion_min) if duracion_min else None)
    libres = [{"inicio": _hora(s["inicio"])[11:], "fin": _hora(s["fin"])[11:],
               "precio": str(s["precio_final"] or s["precio"]) if (s["precio_final"] or s["precio"]) is not None else None}
              for s in slots if s["disponible"]]
    return {"cancha": c.nombre, "fecha": str(_fecha(fecha)), "horarios_libres": libres[:60],
            "total_libres": len(libres)}


def buscar_cliente(texto, **_):
    qs = Cliente.objects.filter(Q(nombre__icontains=texto) | Q(telefono__icontains=texto))[:15]
    return [{"nombre": c.nombre, "telefono": c.telefono, "reservas": c.reservas.count()} for c in qs]


def reporte_ingresos(desde=None, hasta=None, **_):
    from reportes import servicios as rs

    hoy = timezone.localdate()
    h = _fecha(hasta, hoy)
    d = _fecha(desde, h - timedelta(days=29))
    return rs.publico(rs.calcular(d, h))


def listar_categorias(**_):
    return [{"id": c.id, "nombre": c.nombre, "edades": f"{c.edad_min}-{c.edad_max}", "horario": c.horario,
             "entrenador": c.entrenador, "alumnos": c.alumnos.filter(activo=True).count()}
            for c in Categoria.objects.filter(activa=True)]


def listar_alumnos(categoria=None, texto=None, pago=None, **_):
    params = {"q": texto or ""}
    if categoria:
        if str(categoria).isdigit():
            params["categoria"] = str(categoria)
        else:
            c = Categoria.objects.filter(nombre__icontains=str(categoria)).first()
            if not c:
                raise ValueError(f"No encontré la categoría «{categoria}».")
            params["categoria"] = str(c.pk)
    if pago:
        params["pago"] = pago
    qs = alumnos_filtrados(params)
    total = qs.count()
    datos = AlumnoSerializer(qs[:MAX_FILAS], many=True).data
    campos = ("id", "nombre_completo", "edad", "categoria_nombre", "tutor_nombre", "tutor_telefono", "estado_pago", "pagado_hasta")
    return {"total": total, "mostrando": min(total, MAX_FILAS), "alumnos": [{k: a[k] for k in campos} for a in datos]}


def pagos_escuela(mes=None, **_):
    from escuela.models import PagoEscuela

    hoy = timezone.localdate()
    try:
        anio, m = (int(x) for x in (mes or f"{hoy.year}-{hoy.month}").split("-"))
    except ValueError:
        raise ValueError("Usa el mes con el formato AAAA-MM.")
    qs = PagoEscuela.objects.select_related("alumno").filter(fecha_pago__year=anio, fecha_pago__month=m)
    total = qs.aggregate(t=Sum("monto"))["t"] or 0
    return {"mes": f"{anio}-{m:02d}", "total_cobrado": str(total), "cantidad": qs.count(),
            "pagos": [
                {"alumno": p.alumno.nombre_completo, "modalidad": p.modalidad, "monto": str(p.monto),
                 "fecha": str(p.fecha_pago), "cubre_hasta": str(p.hasta)} for p in qs[:MAX_FILAS]]}


# ── Escritura (requieren confirmación) ───────────────────────────────────────
def _alumno(ref) -> Alumno:
    a = Alumno.objects.filter(pk=int(ref)).first() if str(ref).isdigit() else None
    if not a:
        raise ValueError(f"No encontré al alumno «{ref}». Búscalo primero con listar_alumnos.")
    return a


def describir_escritura(nombre: str, args: dict) -> str:
    """Texto claro de lo que se hará, para que el administrador decida."""
    if nombre == "crear_alumno":
        return (f"Registrar al alumno {args.get('nombres', '')} {args.get('apellidos', '')}".strip()
                + f" (nac. {args.get('fecha_nacimiento')}), tutor {args.get('tutor_nombre')} · {args.get('tutor_telefono')}")
    if nombre == "registrar_pago_escuela":
        a = Alumno.objects.filter(pk=args.get("alumno_id")).first()
        monto = f" por {args['monto']}" if args.get("monto") else " (con la tarifa configurada)"
        return f"Registrar pago {args.get('modalidad')}{monto} de {a.nombre_completo if a else 'alumno #' + str(args.get('alumno_id'))}"
    if nombre == "cambiar_categoria_alumno":
        a = Alumno.objects.filter(pk=args.get("alumno_id")).first()
        c = Categoria.objects.filter(pk=args.get("categoria_id")).first()
        return f"Pasar a {a.nombre_completo if a else args.get('alumno_id')} a la categoría {c.nombre if c else args.get('categoria_id')}"
    if nombre == "actualizar_aviso_sitio":
        return f"{'Mostrar' if args.get('activo', True) else 'Ocultar'} el aviso del sitio: «{args.get('texto', '')}»"
    return nombre


def crear_alumno(nombres, fecha_nacimiento, tutor_nombre, tutor_telefono, apellidos="", categoria_id=None, **_):
    datos = {"nombres": nombres, "apellidos": apellidos, "fecha_nacimiento": fecha_nacimiento, "tutor_nombre": tutor_nombre,
             "tutor_telefono": tutor_telefono}
    if categoria_id:
        datos["categoria"] = categoria_id
    ser = AlumnoSerializer(data=datos)
    ser.is_valid(raise_exception=True)
    a = ser.save()
    return f"Alumno registrado: {a.nombre_completo} (id {a.id})."


def registrar_pago_escuela(alumno_id, modalidad, monto=None, metodo="efectivo", usuario=None, **_):
    if modalidad not in Modalidad.values:
        raise ValueError("La modalidad debe ser diario, mensual o anual.")
    datos = {"alumno": alumno_id, "modalidad": modalidad, "metodo": metodo}
    if monto:
        datos["monto"] = str(monto)
    ser = PagoSerializer(data=datos)
    ser.is_valid(raise_exception=True)
    p = ser.save(registrado_por=(usuario.get_full_name() or usuario.get_username()) if usuario else "Asistente")
    return f"Pago registrado: {p.alumno.nombre_completo} · {p.get_modalidad_display()} {p.monto}, cubre hasta {p.hasta}."


def cambiar_categoria_alumno(alumno_id, categoria_id, **_):
    a = _alumno(alumno_id)
    c = Categoria.objects.filter(pk=categoria_id).first()
    if not c:
        raise ValueError("No encontré esa categoría.")
    a.categoria = c
    a.save(update_fields=["categoria"])
    return f"{a.nombre_completo} ahora está en {c.nombre}."


def actualizar_aviso_sitio(texto, activo=True, tipo="info", **_):
    if tipo not in ("info", "alerta", "exito"):
        raise ValueError("El tipo debe ser info, alerta o exito.")
    cfg = ConfiguracionComplejo.obtener()
    cfg.aviso_texto, cfg.aviso_activo, cfg.aviso_tipo = str(texto)[:300], bool(activo), tipo
    cfg.save(update_fields=["aviso_texto", "aviso_activo", "aviso_tipo"])
    return "Aviso del sitio actualizado." if cfg.aviso_activo else "Aviso del sitio ocultado."


LECTURA = {
    f.__name__: f for f in (
        resumen_negocio, listar_reservas, listar_canchas, ver_disponibilidad, buscar_cliente, reporte_ingresos,
        listar_categorias, listar_alumnos, pagos_escuela,
    )
}
ESCRITURA = {f.__name__: f for f in (crear_alumno, registrar_pago_escuela, cambiar_categoria_alumno, actualizar_aviso_sitio)}


def _t(nombre, descripcion, props=None, requeridos=()):
    funcion = {"name": nombre, "description": descripcion}
    if props:  # Gemini rechaza esquemas con «properties» o «required» vacíos
        funcion["parameters"] = {"type": "object", "properties": props}
        if requeridos:
            funcion["parameters"]["required"] = list(requeridos)
    return {"type": "function", "function": funcion}


S, I = {"type": "string"}, {"type": "integer"}
DEFINICIONES = [
    _t("resumen_negocio", "Resumen de hoy: reservas, pagos por verificar y estado de la escuela."),
    _t("listar_reservas", "Reservas de canchas en un rango de fechas (AAAA-MM-DD). Por defecto, hoy.",
       {"desde": S, "hasta": S, "estado": {"type": "string", "description": "pendiente_pago, pago_reportado, confirmada, cancelada, completada, no_asistio, expirada"}, "cancha": S}),
    _t("listar_canchas", "Canchas del complejo."),
    _t("ver_disponibilidad", "Horarios libres de una cancha (nombre o id) en una fecha.", {"cancha": S, "fecha": S, "duracion_min": I}, ["cancha"]),
    _t("buscar_cliente", "Busca clientes por nombre o teléfono.", {"texto": S}, ["texto"]),
    _t("reporte_ingresos", "Ingresos, ocupación y reservas de un periodo (por defecto, últimos 30 días).", {"desde": S, "hasta": S}),
    _t("listar_categorias", "Categorías de la escuela de fútbol con edades, horario y cantidad de alumnos."),
    _t("listar_alumnos", "Alumnos de la escuela. Filtra por categoría (nombre o id), texto y estado de pago (al_dia, vencido, sin_pagos).",
       {"categoria": S, "texto": S, "pago": {"type": "string", "enum": ["al_dia", "vencido", "sin_pagos"]}}),
    _t("pagos_escuela", "Pagos de la escuela cobrados en un mes (AAAA-MM). Por defecto, el mes actual.", {"mes": S}),
    _t("crear_alumno", "PROPONE registrar un alumno nuevo (el administrador debe confirmar).",
       {"nombres": S, "apellidos": S, "fecha_nacimiento": {"type": "string", "description": "AAAA-MM-DD"}, "tutor_nombre": S, "tutor_telefono": S, "categoria_id": I},
       ["nombres", "fecha_nacimiento", "tutor_nombre", "tutor_telefono"]),
    _t("registrar_pago_escuela", "PROPONE registrar el pago de un alumno (el administrador debe confirmar). Si no se da monto, se usa la tarifa.",
       {"alumno_id": I, "modalidad": {"type": "string", "enum": ["diario", "mensual", "anual"]}, "monto": {"type": "number"},
        "metodo": {"type": "string", "enum": ["efectivo", "qr", "transferencia"]}}, ["alumno_id", "modalidad"]),
    _t("cambiar_categoria_alumno", "PROPONE cambiar la categoría de un alumno (el administrador debe confirmar).", {"alumno_id": I, "categoria_id": I}, ["alumno_id", "categoria_id"]),
    _t("actualizar_aviso_sitio", "PROPONE mostrar u ocultar el aviso destacado del sitio web (el administrador debe confirmar).",
       {"texto": S, "activo": {"type": "boolean"}, "tipo": {"type": "string", "enum": ["info", "alerta", "exito"]}}, ["texto"]),
]


def ejecutar_lectura(nombre: str, args: dict) -> str:
    try:
        resultado = LECTURA[nombre](**args)
    except Exception as e:  # el error vuelve al modelo para que se corrija o lo explique
        return json.dumps({"error": str(e)[:300]}, ensure_ascii=False)
    return json.dumps(resultado, ensure_ascii=False, default=lambda o: str(o) if isinstance(o, (Decimal, date)) else repr(o))[:12000]


def ejecutar_escritura(nombre: str, args: dict, usuario) -> str:
    if nombre not in ESCRITURA:
        raise ValueError("Acción desconocida.")
    args = {k: v for k, v in args.items() if k != "usuario"}
    return ESCRITURA[nombre](**args, usuario=usuario)
