from datetime import date, datetime

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from canchas.models import Cancha
from clientes.models import Cliente, normalizar_telefono
from core.models import ConfiguracionComplejo

from . import servicios
from .throttles import CuponThrottle


def _local_iso(dt):
    return timezone.localtime(dt).isoformat()


def _cancha_dict(c, request=None):
    precios = [t.precio_hora for t in c.tarifas.all()]
    foto = None
    if c.foto:
        foto = request.build_absolute_uri(c.foto.url) if request else c.foto.url
    return {
        "id": c.id, "nombre": c.nombre, "tipo": c.tipo, "descripcion": c.descripcion,
        "foto": foto,
        "duracion_minima": c.duracion_minima, "incremento": c.incremento,
        "duracion_maxima": c.duracion_maxima,
        "precio_desde": str(min(precios)) if precios else None,
        "horarios": [
            {"dia_semana": h.dia_semana, "apertura": h.apertura.strftime("%H:%M"), "cierre": h.cierre.strftime("%H:%M")}
            for h in sorted(c.horarios.all(), key=lambda h: h.dia_semana)
        ],
    }


def _entero(request, nombre, defecto=None):
    valor = request.query_params.get(nombre)
    if valor in (None, ""):
        return defecto
    try:
        return int(valor)
    except ValueError:
        raise servicios.ReservaError(f"'{nombre}' debe ser un número entero.")


@api_view(["GET"])
@permission_classes([AllowAny])
def canchas_publicas(request):
    canchas = Cancha.objects.filter(activa=True).prefetch_related("tarifas", "horarios")
    return Response([_cancha_dict(c, request) for c in canchas])


@api_view(["GET"])
@permission_classes([AllowAny])
def disponibilidad_publica(request, pk):
    cancha = get_object_or_404(Cancha, pk=pk, activa=True)
    try:
        fecha = date.fromisoformat(request.query_params.get("fecha", ""))
        duracion = _entero(request, "duracion")
        slots = servicios.disponibilidad(cancha, fecha, duracion)
    except ValueError:
        return Response({"detail": "Use fecha=AAAA-MM-DD."}, status=400)
    except servicios.ReservaError as exc:
        return Response({"detail": str(exc)}, status=400)
    return Response({
        "cancha": cancha.id,
        "fecha": fecha.isoformat(),
        "duracion": duracion or cancha.duracion_minima,
        "horarios": [
            {
                "inicio": _local_iso(s["inicio"]), "fin": _local_iso(s["fin"]),
                "disponible": s["disponible"],
                "precio": str(s["precio"]) if s["precio"] is not None else None,
                "precio_final": str(s["precio_final"]) if s["precio_final"] is not None else None,
                "descuento": str(s["descuento"]) if s["descuento"] is not None else None,
            }
            for s in slots
        ],
    })


@api_view(["GET", "POST"])
@permission_classes([AllowAny])
@throttle_classes([CuponThrottle])
def cotizar_publico(request, pk):
    """Precio de un horario con promociones.

    GET  ?inicio=&duracion=&codigo=      → promociones automáticas y cupón.
    POST {inicio, duracion, codigo, telefono} → igual, y además las que dependen del cliente
         (por ejemplo «cliente frecuente»). El celular viaja en el cuerpo, nunca en la URL.
    """
    cancha = get_object_or_404(Cancha, pk=pk, activa=True)
    datos = request.data if request.method == "POST" else request.query_params
    cliente = None
    try:
        inicio = datetime.fromisoformat(datos.get("inicio", ""))
        if timezone.is_naive(inicio):
            inicio = timezone.make_aware(inicio)
        duracion = int(datos.get("duracion") or cancha.duracion_minima)
        telefono = datos.get("telefono") if request.method == "POST" else None
        if telefono:
            cliente = Cliente.objects.filter(telefono=normalizar_telefono(str(telefono))).first()
        inicio, fin = servicios.validar_reserva(cancha, inicio, duracion)
        auto = str(datos.get("automaticas", "1")).lower() not in ("0", "false", "no")
        cot = servicios.cotizar_reserva(cancha, inicio, fin, cliente, datos.get("codigo", ""), automaticas=auto)
    except (ValueError, TypeError):
        return Response({"detail": "Use inicio=AAAA-MM-DDTHH:MM y duracion numérica."}, status=400)
    except servicios.ReservaError as exc:
        return Response({"detail": str(exc)}, status=400)
    config = ConfiguracionComplejo.obtener()
    return Response({
        "inicio": _local_iso(inicio), "fin": _local_iso(fin),
        "precio_original": str(cot["precio_original"]),
        "descuento": str(cot["descuento"]),
        "precio_total": str(cot["precio_total"]),
        "adelanto": str(servicios.calcular_adelanto(cancha, cot["precio_total"], config)),
        "moneda": config.moneda,
        "promociones": [{"nombre": a["nombre"], "monto": str(a["monto"]), "codigo": a["codigo"]} for a in cot["aplicadas"]],
        "cupon": cot["cupon"],
    })
