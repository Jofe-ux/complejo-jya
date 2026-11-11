from rest_framework import mixins, viewsets
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser

from .models import MetodoPagoConfig
from .serializers import MetodoPagoSerializer


class MetodoPagoViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.UpdateModelMixin, viewsets.GenericViewSet
):
    """Configuración de los métodos de pago. Los tres tipos existen siempre; solo se editan."""

    serializer_class = MetodoPagoSerializer
    pagination_class = None
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        return MetodoPagoConfig.asegurar()
