from datetime import date

from django.db import transaction
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from canchas.models import Cancha

from . import recurrentes, servicios
from .models import ReservaRecurrente


class ReservaRecurrenteSerializer(serializers.ModelSerializer):
    cancha_nombre = serializers.CharField(source="cancha.nombre", read_only=True)
    proxima = serializers.SerializerMethodField()

    class Meta:
        model = ReservaRecurrente
        fields = [
            "id", "cancha", "cancha_nombre", "nombre", "responsable", "telefono", "dias_semana", "hora_inicio",
            "duracion_min", "fecha_inicio", "fecha_fin", "monto", "activa", "fechas_omitidas", "notas", "creado", "proxima",
        ]
        read_only_fields = ["fechas_omitidas", "creado"]
        extra_kwargs = {
            "fecha_fin": {"required": False, "allow_null": True},
            "monto": {"required": False, "allow_null": True},
        }

    def get_proxima(self, obj):
        d = recurrentes.proxima_sesion(obj)
        return d.isoformat() if d else None

    def validate_nombre(self, v):
        v = v.strip()
        if len(v) < 2:
            raise serializers.ValidationError("Escribe un nombre (por ejemplo «Escuela de fútbol»).")
        return v

    def validate_monto(self, v):
        if v is not None and v < 0:
            raise serializers.ValidationError("El monto no puede ser negativo.")
        return v

    def validate_dias_semana(self, v):
        if not v or any(d not in range(7) for d in v):
            raise serializers.ValidationError("Elige al menos un día de la semana.")
        return sorted(set(v))


def _error(exc: servicios.ReservaError):
    estado = 409 if isinstance(exc, servicios.HorarioNoDisponible) else 400
    return Response({"detail": str(exc)}, status=estado)


class ReservaRecurrenteViewSet(viewsets.ModelViewSet):
    """Horarios fijos semanales. Al guardar se revisa que no choquen con reservas, bloqueos u otras reglas."""

    serializer_class = ReservaRecurrenteSerializer
    pagination_class = None  # lista corta: se muestra completa

    def get_queryset(self):
        qs = ReservaRecurrente.objects.select_related("cancha")
        p = self.request.query_params
        if p.get("cancha"):
            qs = qs.filter(cancha_id=p["cancha"])
        if p.get("activa") in ("0", "1"):
            qs = qs.filter(activa=p["activa"] == "1")
        return qs

    def _guardar(self, serializer, creando: bool):
        try:
            with transaction.atomic():
                cancha = serializer.validated_data.get("cancha") or serializer.instance.cancha
                Cancha.objects.select_for_update().get(pk=cancha.pk)  # mismo candado que las reservas
                extra = {"creado_por": self.request.user} if creando else {}
                regla = serializer.save(**extra)
                recurrentes.validar_regla(regla, es_nueva=creando)
        except servicios.ReservaError as exc:
            return _error(exc)
        return regla

    def create(self, request, *args, **kwargs):
        ser = self.get_serializer(data=request.data)
        ser.is_valid(raise_exception=True)
        res = self._guardar(ser, creando=True)
        if isinstance(res, Response):
            return res
        return Response(self.get_serializer(res).data, status=201)

    def update(self, request, *args, **kwargs):
        ser = self.get_serializer(self.get_object(), data=request.data, partial=kwargs.pop("partial", False))
        ser.is_valid(raise_exception=True)
        res = self._guardar(ser, creando=False)
        if isinstance(res, Response):
            return res
        return Response(self.get_serializer(res).data)

    def _fecha(self, request):
        try:
            return date.fromisoformat(str(request.data.get("fecha", "")))
        except ValueError:
            return None

    @action(detail=True, methods=["post"])
    def omitir(self, request, pk=None):
        """Salta una sesión (feriado, torneo…). El resto de la serie sigue igual."""
        regla = self.get_object()
        fecha = self._fecha(request)
        if fecha is None:
            return Response({"detail": "Indica la fecha como AAAA-MM-DD."}, status=400)
        try:
            recurrentes.omitir_fecha(regla, fecha)
        except servicios.ReservaError as exc:
            return _error(exc)
        return Response(self.get_serializer(regla).data)

    @action(detail=True, methods=["post"])
    def restaurar(self, request, pk=None):
        regla = self.get_object()
        fecha = self._fecha(request)
        if fecha is None:
            return Response({"detail": "Indica la fecha como AAAA-MM-DD."}, status=400)
        try:
            with transaction.atomic():
                Cancha.objects.select_for_update().get(pk=regla.cancha_id)
                recurrentes.restaurar_fecha(regla, fecha)
        except servicios.ReservaError as exc:
            return _error(exc)
        return Response(self.get_serializer(regla).data)
