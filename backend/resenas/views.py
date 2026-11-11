from rest_framework import mixins, viewsets

from .models import Resena
from .serializers import ResenaAdminSerializer


class ResenaViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin,
    mixins.DestroyModelMixin, viewsets.GenericViewSet,
):
    """Moderación: el administrador publica, rechaza, responde o elimina."""

    serializer_class = ResenaAdminSerializer
    pagination_class = None
    http_method_names = ["get", "patch", "delete", "head", "options"]

    def get_queryset(self):
        qs = Resena.objects.select_related("reserva", "cancha")
        estado = self.request.query_params.get("estado")
        return qs.filter(estado=estado) if estado else qs
