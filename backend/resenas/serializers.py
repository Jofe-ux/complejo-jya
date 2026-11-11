from rest_framework import serializers

from .models import Resena


class ResenaAdminSerializer(serializers.ModelSerializer):
    reserva_codigo = serializers.CharField(source="reserva.codigo", read_only=True)
    cancha_nombre = serializers.CharField(source="cancha.nombre", read_only=True, default="")
    estado_display = serializers.CharField(source="get_estado_display", read_only=True)

    class Meta:
        model = Resena
        fields = [
            "id", "reserva_codigo", "cancha_nombre", "autor", "calificacion", "comentario",
            "estado", "estado_display", "respuesta", "creado",
        ]
        read_only_fields = ["autor", "calificacion", "comentario", "creado"]
