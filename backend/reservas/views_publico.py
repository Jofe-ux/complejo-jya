"""Reserva pública: el cliente reserva, consulta su reserva y avisa que ya pagó."""
from datetime import datetime

from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle

from canchas.models import Cancha
from clientes.models import normalizar_telefono
from core.models import ConfiguracionComplejo
from pagos import servicios as pagos_servicios
from pagos.models import MetodoPagoConfig

from . import cambios, servicios
from .models import Reserva
from .serializers import reserva_publica
from .throttles import CuponThrottle


class ReservaThrottle(AnonRateThrottle):
    scope = "reserva"


class ConsultaThrottle(AnonRateThrottle):
    scope = "consulta"


class ReservaPublicaSerializer(serializers.Serializer):
    cancha = serializers.IntegerField()
    inicio = serializers.DateTimeField()
    duracion = serializers.IntegerField(min_value=30)
    nombre = serializers.CharField(max_length=120)
    telefono = serializers.CharField(max_length=20)
    email = serializers.EmailField(required=False, allow_blank=True)
    documento = serializers.CharField(max_length=30, required=False, allow_blank=True)
    metodo_pago = serializers.ChoiceField(choices=Reserva.MetodoPago.choices, default="efectivo")
    cupon = serializers.CharField(max_length=30, required=False, allow_blank=True, default="")

    def validate_nombre(self, v):
        v = v.strip()
        if len(v) < 2:
            raise serializers.ValidationError("Ingresa tu nombre.")
        return v

    def validate_telefono(self, v):
        if len(normalizar_telefono(v)) < 8:
            raise serializers.ValidationError("Ingresa un número de celular válido.")
        return v


class CodigoSerializer(serializers.Serializer):
    codigo = serializers.CharField(max_length=12)
    telefono = serializers.CharField(max_length=20)


def _reserva_del_cliente(data):
    """Busca por código + celular; si no coincide, 404 genérico (no revela si el código existe)."""
    return get_object_or_404(
        Reserva.objects.select_related("cancha", "cliente").prefetch_related("usos_promocion"),
        codigo=data["codigo"].strip().upper(),
        cliente__telefono=normalizar_telefono(data["telefono"]),
    )


def _publica(reserva, config=None):
    config = config or ConfiguracionComplejo.obtener()
    enlace = None
    if reserva.estado in (Reserva.Estado.PENDIENTE_PAGO, Reserva.Estado.PAGO_REPORTADO) and config.whatsapp:
        enlace = pagos_servicios.url_whatsapp_comprobante(reserva, config)
    pol = cambios.politica(reserva, config)
    extra = {
        "puede_cancelar": pol["puede_cancelar"],
        "puede_reprogramar": pol["puede_reprogramar"],
        "limite_cancelacion": timezone.localtime(pol["limite"]).isoformat(),
        "horas_anticipacion": config.cancelacion_horas_min,
        "reprogramaciones_restantes": pol["reprogramaciones_restantes"],
    }
    return reserva_publica(reserva, config, enlace, extra)


@api_view(["GET"])
@permission_classes([AllowAny])
def metodos_pago_publicos(request):
    """Métodos de pago activos con sus datos (QR, cuenta) y la política de adelanto."""
    config = ConfiguracionComplejo.obtener()
    metodos = MetodoPagoConfig.asegurar().filter(activo=True)
    return Response({
        "moneda": config.moneda,
        "whatsapp": config.whatsapp,
        "adelanto_modo": config.adelanto_modo,
        "adelanto_valor": str(config.adelanto_valor),
        "retencion_qr_min": config.retencion_qr_min,
        "retencion_efectivo_min": config.retencion_efectivo_min,
        "metodos": [
            {
                "tipo": m.tipo, "titulo": m.titulo, "instrucciones": m.instrucciones,
                "imagen_qr": request.build_absolute_uri(m.imagen_qr.url) if m.imagen_qr else None,
                "banco": m.banco, "titular": m.titular, "numero_cuenta": m.numero_cuenta,
            }
            for m in metodos
        ],
    })


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([ReservaThrottle, CuponThrottle])
def crear_reserva_web(request):
    ser = ReservaPublicaSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    d = ser.validated_data
    cancha = get_object_or_404(Cancha, pk=d["cancha"], activa=True)
    metodo = d["metodo_pago"]
    if not MetodoPagoConfig.asegurar().filter(tipo=metodo, activo=True).exists():
        return Response({"detail": "Ese método de pago no está disponible."}, status=400)
    try:
        reserva = servicios.crear_reserva_publica(
            cancha, d["inicio"], d["duracion"],
            {"nombre": d["nombre"], "telefono": d["telefono"], "email": d.get("email", ""),
             "documento": d.get("documento", "")},
            metodo, codigo=d["cupon"],
        )
    except servicios.HorarioNoDisponible as exc:
        return Response({"detail": str(exc)}, status=409)
    except servicios.ReservaError as exc:
        return Response({"detail": str(exc)}, status=400)
    reserva = Reserva.objects.select_related("cancha", "cliente").prefetch_related("usos_promocion").get(pk=reserva.pk)
    return Response(_publica(reserva), status=201)


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([ConsultaThrottle])
def consultar_reserva(request):
    ser = CodigoSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    return Response(_publica(_reserva_del_cliente(ser.validated_data)))


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([ConsultaThrottle])
def reportar_pago(request):
    """«Ya pagué»: pasa la reserva a la bandeja de verificación del administrador."""
    ser = CodigoSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    reserva = _reserva_del_cliente(ser.validated_data)
    try:
        reserva = pagos_servicios.reportar_pago(reserva)
    except servicios.ReservaError as exc:
        return Response({"detail": str(exc)}, status=409)
    reserva = Reserva.objects.select_related("cancha", "cliente").prefetch_related("usos_promocion").get(pk=reserva.pk)
    return Response(_publica(reserva))


@api_view(["GET"])
@permission_classes([AllowAny])
def whatsapp_sin_adelanto(request, pk):
    """Enlace para quien prefiere reservar por WhatsApp sin pagar adelanto."""
    cancha = get_object_or_404(Cancha, pk=pk, activa=True)
    try:
        inicio = datetime.fromisoformat(request.query_params.get("inicio", ""))
        if timezone.is_naive(inicio):
            inicio = timezone.make_aware(inicio)
        duracion = int(request.query_params.get("duracion") or cancha.duracion_minima)
    except ValueError:
        return Response({"detail": "Use inicio=AAAA-MM-DDTHH:MM y duracion numérica."}, status=400)
    return Response({"url": pagos_servicios.url_whatsapp_reserva_directa(cancha, inicio, duracion)})


class ReprogramarPublicaSerializer(CodigoSerializer):
    inicio = serializers.DateTimeField()


def _recargar(reserva):
    return Reserva.objects.select_related("cancha", "cliente").prefetch_related("usos_promocion").get(pk=reserva.pk)


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([ConsultaThrottle])
def cancelar_reserva(request):
    """El cliente cancela su reserva (dentro del plazo). Si ya pagó, queda una devolución pendiente."""
    ser = CodigoSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    reserva = _reserva_del_cliente(ser.validated_data)
    try:
        reserva = cambios.cancelar_por_cliente(reserva)
    except servicios.ReservaError as exc:
        return Response({"detail": str(exc)}, status=409)
    return Response(_publica(_recargar(reserva)))


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([ConsultaThrottle])
def reprogramar_reserva(request):
    """El cliente mueve su reserva a otro horario (dentro del plazo y del límite de reprogramaciones)."""
    ser = ReprogramarPublicaSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    d = ser.validated_data
    reserva = _reserva_del_cliente(d)
    try:
        reserva = cambios.reprogramar(reserva, d["inicio"], por_cliente=True)
    except servicios.HorarioNoDisponible as exc:
        return Response({"detail": str(exc)}, status=409)
    except (cambios.FueraDePlazo, cambios.LimiteReprogramaciones, pagos_servicios.EstadoInvalido) as exc:
        return Response({"detail": str(exc)}, status=409)
    except servicios.ReservaError as exc:
        return Response({"detail": str(exc)}, status=400)
    return Response(_publica(_recargar(reserva)))


@api_view(["GET"])
@permission_classes([AllowAny])
def promociones_publicas(request):
    """Promociones que el administrador decidió mostrar en el sitio (vigentes y no vencidas)."""
    from django.db.models import Q

    from promociones.models import Promocion
    from promociones.servicios import resumen_texto

    hoy = timezone.localdate()
    promos = (
        Promocion.objects.filter(activa=True, mostrar_en_sitio=True)
        .filter(Q(fecha_fin__isnull=True) | Q(fecha_fin__gte=hoy))
        .prefetch_related("canchas")
    )
    return Response([
        {
            "id": p.id, "nombre": p.nombre, "descripcion": p.descripcion, "resumen": resumen_texto(p),
            "imagen": request.build_absolute_uri(p.imagen.url) if p.imagen else None,
            "codigo": p.codigo, "canchas": [c.id for c in p.canchas.all()],
            "dias_semana": p.dias_semana,
            "hora_desde": p.hora_desde.strftime("%H:%M") if p.hora_desde else None,
            "hora_hasta": p.hora_hasta.strftime("%H:%M") if p.hora_hasta else None,
            "fecha_inicio": p.fecha_inicio, "fecha_fin": p.fecha_fin,
        }
        for p in promos
    ])


@api_view(["GET"])
@permission_classes([AllowAny])
def complejo_publico(request):
    """Perfil público del complejo y las reglas que el cliente necesita conocer."""
    from urllib.parse import quote

    c = ConfiguracionComplejo.obtener()
    return Response({
        "nombre": c.nombre, "descripcion": c.descripcion,
        "logo": request.build_absolute_uri(c.logo.url) if c.logo else None,
        "telefono": c.telefono, "whatsapp": c.whatsapp, "email": c.email, "direccion": c.direccion,
        # Si el administrador pegó el enlace exacto, se usa ese; si no, se busca por el texto de la dirección.
        "mapa_url": c.ubicacion_url or (f"https://www.google.com/maps/search/?api=1&query={quote(c.direccion)}" if c.direccion else None),
        "moneda": c.moneda,
        "adelanto_modo": c.adelanto_modo, "adelanto_valor": str(c.adelanto_valor),
        "retencion_qr_min": c.retencion_qr_min, "retencion_efectivo_min": c.retencion_efectivo_min,
        "cancelacion_horas_min": c.cancelacion_horas_min, "reprogramaciones_max": c.reprogramaciones_max,
        "aviso": {"tipo": c.aviso_tipo, "texto": c.aviso_texto} if c.aviso_activo and c.aviso_texto.strip() else None,
    })


class HorariosClienteSerializer(CodigoSerializer):
    fecha = serializers.DateField()


@api_view(["POST"])
@permission_classes([AllowAny])
@throttle_classes([ConsultaThrottle])
def horarios_reprogramar(request):
    """Horarios libres para mover la reserva del cliente (su propio horario cuenta como libre)."""
    ser = HorariosClienteSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    d = ser.validated_data
    reserva = _reserva_del_cliente(d)
    duracion = int((reserva.fin - reserva.inicio).total_seconds() // 60)
    slots = servicios.disponibilidad(reserva.cancha, d["fecha"], duracion, excluir_reserva=reserva.pk)
    iso = lambda x: timezone.localtime(x).isoformat()  # noqa: E731
    return Response({"horarios": [
        {"inicio": iso(s["inicio"]), "fin": iso(s["fin"]),
         "disponible": s["disponible"] and s["inicio"] != reserva.inicio,
         "precio": str(s["precio"]) if s["precio"] is not None else None,
         "precio_final": str(s["precio_final"]) if s["precio_final"] is not None else None}
        for s in slots
    ]})


# ── Reseñas ──
class ResenaPublicaSerializer(CodigoSerializer):
    calificacion = serializers.IntegerField(min_value=1, max_value=5)
    comentario = serializers.CharField(max_length=600, required=False, allow_blank=True, default="")


def _autor(nombre: str) -> str:
    partes = nombre.split()
    if not partes:
        return "Cliente"
    return partes[0] if len(partes) == 1 else f"{partes[0]} {partes[1][0]}."


@api_view(["GET", "POST"])
@permission_classes([AllowAny])
@throttle_classes([ConsultaThrottle])
def resenas_publicas(request):
    from django.db.models import Avg, Count

    from resenas.models import Resena

    if request.method == "GET":
        publicadas = Resena.objects.filter(estado=Resena.Estado.PUBLICADA)
        agg = publicadas.aggregate(promedio=Avg("calificacion"), total=Count("id"))
        return Response({
            "promedio": round(agg["promedio"], 1) if agg["promedio"] else None,
            "total": agg["total"],
            "resenas": [
                {"autor": r.autor, "calificacion": r.calificacion, "comentario": r.comentario,
                 "respuesta": r.respuesta, "fecha": timezone.localtime(r.creado).date().isoformat(),
                 "cancha": r.cancha.nombre if r.cancha else None}
                for r in publicadas.select_related("cancha")[:50]
            ],
        })

    ser = ResenaPublicaSerializer(data=request.data)
    ser.is_valid(raise_exception=True)
    d = ser.validated_data
    reserva = _reserva_del_cliente(d)
    if reserva.estado not in (Reserva.Estado.CONFIRMADA, Reserva.Estado.COMPLETADA) or reserva.fin > timezone.now():
        return Response({"detail": "Podrás dejar tu reseña cuando hayas jugado tu reserva."}, status=409)
    if Resena.objects.filter(reserva=reserva).exists():
        return Response({"detail": "Ya dejaste una reseña para esta reserva. ¡Gracias!"}, status=409)
    Resena.objects.create(
        reserva=reserva, cancha=reserva.cancha, autor=_autor(reserva.cliente.nombre),
        calificacion=d["calificacion"], comentario=d["comentario"].strip(),
    )
    return Response({"detail": "¡Gracias! Tu reseña se publicará cuando sea revisada."}, status=201)
