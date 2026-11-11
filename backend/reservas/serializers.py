from rest_framework import serializers

from core.archivos import validar_peso_imagen
from pagos.models import Pago
from pagos.serializers import PagoSimpleSerializer
from promociones.serializers import UsoPromocionSerializer

from .models import EventoReserva, Reserva


class EventoSerializer(serializers.ModelSerializer):
    usuario = serializers.SerializerMethodField()

    class Meta:
        model = EventoReserva
        fields = ["id", "fecha", "accion", "detalle", "usuario"]

    def get_usuario(self, obj):
        return (obj.usuario.get_full_name() or obj.usuario.username) if obj.usuario else None


class ReservaSerializer(serializers.ModelSerializer):
    pagos = PagoSimpleSerializer(many=True, read_only=True)
    eventos = EventoSerializer(many=True, read_only=True)
    promociones = UsoPromocionSerializer(source="usos_promocion", many=True, read_only=True)
    reembolso_display = serializers.CharField(source="get_reembolso_display", read_only=True)
    pagado = serializers.SerializerMethodField()
    saldo = serializers.SerializerMethodField()
    cancha_nombre = serializers.CharField(source="cancha.nombre", read_only=True)
    cliente_nombre = serializers.CharField(source="cliente.nombre", read_only=True)
    cliente_telefono = serializers.CharField(source="cliente.telefono", read_only=True)
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)
    origen_display = serializers.CharField(source="get_origen_display", read_only=True)

    class Meta:
        model = Reserva
        fields = [
            "id", "codigo", "cancha", "cancha_nombre", "cliente", "cliente_nombre", "cliente_telefono",
            "inicio", "fin", "precio_original", "descuento", "precio_total", "adelanto_requerido",
            "estado", "estado_display", "origen", "origen_display", "metodo_pago", "expira_en",
            "reprogramaciones", "notas", "creado", "pagos", "pagado", "saldo",
            "reembolso", "reembolso_display", "eventos", "promociones",
        ]

    def _pagado(self, obj):
        total = 0
        for p in obj.pagos.all():
            total += -p.monto if p.tipo == Pago.Tipo.REEMBOLSO else p.monto
        return total

    def get_pagado(self, obj):
        return str(self._pagado(obj))

    def get_saldo(self, obj):
        return str(obj.precio_total - self._pagado(obj))


class ReservaManualSerializer(serializers.Serializer):
    cancha = serializers.IntegerField()
    inicio = serializers.DateTimeField()
    duracion = serializers.IntegerField(min_value=30)
    cliente_id = serializers.IntegerField(required=False, allow_null=True)
    nombre = serializers.CharField(max_length=120, required=False, allow_blank=True)
    telefono = serializers.CharField(max_length=20, required=False, allow_blank=True)
    email = serializers.EmailField(required=False, allow_blank=True)
    origen = serializers.ChoiceField(
        choices=[Reserva.Origen.WHATSAPP, Reserva.Origen.PRESENCIAL], default=Reserva.Origen.WHATSAPP
    )
    notas = serializers.CharField(required=False, allow_blank=True, default="")
    codigo_cupon = serializers.CharField(required=False, allow_blank=True, max_length=30, default="")
    automaticas = serializers.BooleanField(required=False, default=True)

    def validate(self, attrs):
        if not attrs.get("cliente_id"):
            if not attrs.get("nombre") or not attrs.get("telefono"):
                raise serializers.ValidationError("Indica el nombre y el celular del cliente.")
        return attrs


class CambioEstadoSerializer(serializers.Serializer):
    estado = serializers.ChoiceField(choices=Reserva.Estado.choices)
    notas = serializers.CharField(required=False, allow_blank=True)


class AprobarSerializer(serializers.Serializer):
    monto = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, min_value=0)
    metodo = serializers.ChoiceField(choices=Reserva.MetodoPago.choices, required=False)
    comprobante = serializers.ImageField(required=False, validators=[validar_peso_imagen])
    notas = serializers.CharField(required=False, allow_blank=True, max_length=200)


class RechazarSerializer(serializers.Serializer):
    motivo = serializers.CharField(required=False, allow_blank=True, max_length=200)


class CancelarSerializer(serializers.Serializer):
    devolucion = serializers.ChoiceField(choices=["ahora", "pendiente", "retener"], default="pendiente")
    monto = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, min_value=0)
    metodo = serializers.ChoiceField(choices=Reserva.MetodoPago.choices, required=False)
    motivo = serializers.CharField(required=False, allow_blank=True, max_length=200)


class DevolverSerializer(serializers.Serializer):
    monto = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, min_value=0)
    metodo = serializers.ChoiceField(choices=Reserva.MetodoPago.choices, default="efectivo")
    comprobante = serializers.ImageField(required=False, validators=[validar_peso_imagen])
    notas = serializers.CharField(required=False, allow_blank=True, max_length=200)


class ReprogramarSerializer(serializers.Serializer):
    inicio = serializers.DateTimeField()


class PagoNuevoSerializer(serializers.Serializer):
    tipo = serializers.ChoiceField(choices=[("adelanto", "Adelanto"), ("saldo", "Saldo")], default="saldo")
    monto = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=0)
    metodo = serializers.ChoiceField(choices=Reserva.MetodoPago.choices)
    comprobante = serializers.ImageField(required=False, validators=[validar_peso_imagen])
    notas = serializers.CharField(required=False, allow_blank=True, max_length=200)


# ── Vista pública (el cliente solo ve lo suyo) ──
def reserva_publica(reserva, config, whatsapp_comprobante=None, extra=None):
    from django.utils import timezone

    iso = lambda d: timezone.localtime(d).isoformat() if d else None  # noqa: E731
    return {
        "codigo": reserva.codigo,
        "cancha": reserva.cancha.nombre,
        "inicio": iso(reserva.inicio),
        "fin": iso(reserva.fin),
        "estado": reserva.estado,
        "estado_display": reserva.get_estado_display(),
        "metodo_pago": reserva.metodo_pago,
        "precio_total": str(reserva.precio_total),
        "adelanto_requerido": str(reserva.adelanto_requerido),
        "expira_en": iso(reserva.expira_en),
        "moneda": config.moneda,
        "whatsapp_comprobante_url": whatsapp_comprobante,
        "cancha_id": reserva.cancha_id,
        "precio_original": str(reserva.precio_original),
        "descuento": str(reserva.descuento),
        "promociones": [
            {"nombre": u.nombre, "monto": str(u.monto)} for u in reserva.usos_promocion.all()
        ],
        "duracion": int((reserva.fin - reserva.inicio).total_seconds() // 60),
        "reembolso": reserva.reembolso,
        **(extra or {}),
    }
