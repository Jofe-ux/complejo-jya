from django.db.models import ProtectedError
from rest_framework import viewsets
from rest_framework.response import Response

from .models import Bloqueo, Cancha, HorarioCancha, Tarifa
from .serializers import (
    BloqueoSerializer, CanchaSerializer, HorarioSerializer, TarifaSerializer,
)


class CanchaViewSet(viewsets.ModelViewSet):
    queryset = Cancha.objects.prefetch_related("horarios", "tarifas")
    serializer_class = CanchaSerializer
    pagination_class = None

    def destroy(self, request, *args, **kwargs):
        try:
            return super().destroy(request, *args, **kwargs)
        except ProtectedError:
            return Response(
                {"detail": "La cancha tiene reservas; desactívala en lugar de eliminarla."}, status=409
            )


class _PorCancha(viewsets.ModelViewSet):
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        cancha = self.request.query_params.get("cancha")
        return qs.filter(cancha_id=cancha) if cancha else qs


class HorarioViewSet(_PorCancha):
    queryset = HorarioCancha.objects.all()
    serializer_class = HorarioSerializer


class TarifaViewSet(_PorCancha):
    queryset = Tarifa.objects.all()
    serializer_class = TarifaSerializer


class BloqueoViewSet(viewsets.ModelViewSet):
    queryset = Bloqueo.objects.select_related("cancha")
    serializer_class = BloqueoSerializer
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        desde = self.request.query_params.get("desde")
        if desde:
            qs = qs.filter(fin__date__gte=desde)
        return qs.order_by("inicio")
