from rest_framework import serializers

from core.serializers import QuitarImagenMixin, ValidaModeloMixin

from .models import Bloqueo, Cancha, HorarioCancha, Tarifa


class HorarioSerializer(ValidaModeloMixin, serializers.ModelSerializer):
    class Meta:
        model = HorarioCancha
        fields = ["id", "cancha", "dia_semana", "apertura", "cierre"]


class TarifaSerializer(ValidaModeloMixin, serializers.ModelSerializer):
    class Meta:
        model = Tarifa
        fields = ["id", "cancha", "dia_semana", "hora_inicio", "hora_fin", "precio_hora"]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        obj = self.instance
        cancha = attrs.get("cancha", obj.cancha if obj else None)
        dia = attrs.get("dia_semana", obj.dia_semana if obj else None)
        ini = attrs.get("hora_inicio", obj.hora_inicio if obj else None)
        fin = attrs.get("hora_fin", obj.hora_fin if obj else None)
        nueva = Tarifa(hora_inicio=ini, hora_fin=fin)
        otras = Tarifa.objects.filter(cancha=cancha, dia_semana=dia)
        if obj:
            otras = otras.exclude(pk=obj.pk)
        for t in otras:
            if nueva.inicio_min < t.fin_min and t.inicio_min < nueva.fin_min:
                raise serializers.ValidationError(
                    f"Se solapa con otra tarifa del mismo día ({t.hora_inicio:%H:%M}-{t.hora_fin:%H:%M})."
                )
        return attrs


class BloqueoSerializer(ValidaModeloMixin, serializers.ModelSerializer):
    cancha_nombre = serializers.CharField(source="cancha.nombre", read_only=True, default="Todo el complejo")

    class Meta:
        model = Bloqueo
        fields = ["id", "cancha", "cancha_nombre", "inicio", "fin", "motivo"]


class CanchaSerializer(QuitarImagenMixin, ValidaModeloMixin, serializers.ModelSerializer):
    campos_imagen = ("foto",)
    quitar_foto = serializers.BooleanField(write_only=True, required=False, default=False)
    horarios = HorarioSerializer(many=True, read_only=True)
    tarifas = TarifaSerializer(many=True, read_only=True)

    class Meta:
        model = Cancha
        fields = [
            "id", "nombre", "tipo", "descripcion", "foto", "quitar_foto", "activa", "orden",
            "duracion_minima", "incremento", "duracion_maxima",
            "adelanto_modo", "adelanto_valor", "horarios", "tarifas",
        ]
