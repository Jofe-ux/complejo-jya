from django.db.models import Count, Max, Q
from rest_framework import mixins, viewsets

from .models import Cliente, normalizar_telefono
from .serializers import ClienteSerializer


class ClienteViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
    mixins.UpdateModelMixin, viewsets.GenericViewSet,
):
    serializer_class = ClienteSerializer

    def get_queryset(self):
        E = "reservas__estado"
        qs = Cliente.objects.annotate(
            reservas_count=Count(
                "reservas", filter=~Q(**{E + "__in": ["cancelada", "expirada"]}), distinct=True
            ),
            ultima_reserva=Max("reservas__inicio"),
        ).order_by("nombre")
        q = self.request.query_params.get("q", "").strip()
        if q:
            tel = normalizar_telefono(q)
            filtro = Q(nombre__icontains=q) | Q(documento__icontains=q) | Q(email__icontains=q)
            if tel:
                filtro |= Q(telefono__contains=tel)
            qs = qs.filter(filtro)
        return qs
