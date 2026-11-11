from rest_framework import serializers

from core.serializers import QuitarImagenMixin

from .models import MetodoPagoConfig, Pago


class MetodoPagoSerializer(QuitarImagenMixin, serializers.ModelSerializer):
    campos_imagen = ("imagen_qr",)
    quitar_imagen_qr = serializers.BooleanField(write_only=True, required=False, default=False)
    tipo_display = serializers.CharField(source="get_tipo_display", read_only=True)

    class Meta:
        model = MetodoPagoConfig
        fields = [
            "id", "tipo", "tipo_display", "activo", "titulo", "instrucciones",
            "imagen_qr", "quitar_imagen_qr", "banco", "titular", "numero_cuenta",
        ]
        read_only_fields = ["tipo"]


class PagoSimpleSerializer(serializers.ModelSerializer):
    """Versión compacta para incrustar dentro de una reserva."""

    tipo_display = serializers.CharField(source="get_tipo_display", read_only=True)

    class Meta:
        model = Pago
        fields = ["id", "tipo", "tipo_display", "monto", "metodo", "fecha", "comprobante", "notas"]


class PagoSerializer(serializers.ModelSerializer):
    tipo_display = serializers.CharField(source="get_tipo_display", read_only=True)
    reserva_codigo = serializers.CharField(source="reserva.codigo", read_only=True)
    cliente_nombre = serializers.CharField(source="reserva.cliente.nombre", read_only=True)

    class Meta:
        model = Pago
        fields = [
            "id", "reserva", "reserva_codigo", "cliente_nombre", "tipo", "tipo_display", "monto",
            "metodo", "fecha", "comprobante", "notas",
        ]
