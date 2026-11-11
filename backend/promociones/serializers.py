from django.utils import timezone
from rest_framework import serializers

from canchas.models import Cancha
from core.serializers import ValidaModeloMixin
from reservas.models import Reserva

from .models import Promocion, UsoPromocion
from .servicios import resumen_texto


class PromocionSerializer(ValidaModeloMixin, serializers.ModelSerializer):
    imagen = serializers.ImageField(read_only=True)
    usos = serializers.SerializerMethodField()
    usos_vigentes = serializers.SerializerMethodField()
    estado = serializers.SerializerMethodField()
    resumen = serializers.SerializerMethodField()
    dias_semana = serializers.ListField(
        child=serializers.IntegerField(min_value=0, max_value=6), required=False, default=list
    )
    canchas = serializers.PrimaryKeyRelatedField(many=True, required=False, queryset=Cancha.objects.all())

    class Meta:
        model = Promocion
        fields = [
            "id", "nombre", "descripcion", "activa", "tipo", "valor", "canchas", "dias_semana",
            "hora_desde", "hora_hasta", "fecha_inicio", "fecha_fin", "codigo", "duracion_minima_min",
            "min_reservas_previas", "usos_max", "usos_max_por_cliente", "acumulable", "mostrar_en_sitio",
            "imagen", "usos", "usos_vigentes", "estado", "resumen",
        ]

    def validate_codigo(self, valor):
        valor = (valor or "").strip().upper().replace(" ", "")
        if valor:
            otras = Promocion.objects.filter(codigo=valor)
            if self.instance:
                otras = otras.exclude(pk=self.instance.pk)
            if otras.exists():
                raise serializers.ValidationError("Ya existe una promoción con ese código.")
        return valor

    def get_usos(self, obj):
        n = getattr(obj, "n_usos", None)
        return obj.usos.count() if n is None else n

    def get_usos_vigentes(self, obj):
        n = getattr(obj, "n_usos_vigentes", None)
        if n is None:
            n = obj.usos.filter(reserva__in=Reserva.objects.activas(timezone.now())).count()
        return n

    def get_estado(self, obj):
        hoy = timezone.localdate()
        if not obj.activa:
            return "inactiva"
        if obj.fecha_fin and obj.fecha_fin < hoy:
            return "vencida"
        if obj.fecha_inicio and obj.fecha_inicio > hoy:
            return "programada"
        if obj.usos_max is not None and self.get_usos_vigentes(obj) >= obj.usos_max:
            return "agotada"
        return "vigente"

    def get_resumen(self, obj):
        return resumen_texto(obj)


class UsoPromocionSerializer(serializers.ModelSerializer):
    class Meta:
        model = UsoPromocion
        fields = ["id", "nombre", "codigo", "monto"]
