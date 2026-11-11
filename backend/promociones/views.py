from django.db.models import Count, Q
from django.utils import timezone
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from core.archivos import validar_peso_imagen
from reservas.models import Reserva

from .models import Promocion
from .serializers import PromocionSerializer


class PromocionViewSet(viewsets.ModelViewSet):
    serializer_class = PromocionSerializer
    pagination_class = None
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        vigentes = Reserva.objects.activas(timezone.now())
        return (
            Promocion.objects.prefetch_related("canchas")
            .annotate(
                n_usos=Count("usos", distinct=True),
                n_usos_vigentes=Count("usos", filter=Q(usos__reserva__in=vigentes), distinct=True),
            )
            .order_by("-activa", "nombre")
        )

    def destroy(self, request, *args, **kwargs):
        promo = self.get_object()
        if promo.usos.exists():
            return Response(
                {"detail": "Esta promoción ya se usó en reservas: desactívala en lugar de eliminarla."},
                status=409,
            )
        return super().destroy(request, *args, **kwargs)

    @action(detail=True, methods=["post", "delete"])
    def banner(self, request, pk=None):
        """Sube (POST, campo «imagen») o quita (DELETE) el banner de la promoción."""
        promo = self.get_object()
        if request.method == "DELETE":
            promo.imagen.delete(save=True)
        else:
            archivo = request.FILES.get("imagen")
            if not archivo:
                return Response({"detail": "Adjunta una imagen en el campo «imagen»."}, status=400)
            if not (archivo.content_type or "").startswith("image/"):
                return Response({"detail": "El archivo debe ser una imagen."}, status=400)
            try:
                validar_peso_imagen(archivo)
            except DjangoValidationError as exc:
                return Response({"detail": exc.messages[0]}, status=400)
            promo.imagen = archivo
            promo.save(update_fields=["imagen"])
        return Response(self.get_serializer(self.get_queryset().get(pk=promo.pk)).data)
