from django.db.models import Count, Max, Q
from rest_framework import mixins, viewsets
from rest_framework.response import Response

from .models import Cliente, normalizar_telefono
from .serializers import ClienteSerializer


class ClienteViewSet(
    mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.CreateModelMixin,
    mixins.UpdateModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet,
):
    serializer_class = ClienteSerializer

    def get_queryset(self):
        E = "reservas__estado"
        qs = Cliente.objects.annotate(
            reservas_count=Count(
                "reservas", filter=~Q(**{E + "__in": ["cancelada", "expirada"]}), distinct=True
            ),
            reservas_total=Count("reservas", distinct=True),
            ultima_reserva=Max("reservas__inicio"),
        ).order_by("nombre")
        # Por defecto solo los activos; ?estado=archivados o ?estado=todos para ver los demás.
        estado = self.request.query_params.get("estado", "activos")
        if self.action == "list":
            if estado == "archivados":
                qs = qs.filter(activo=False)
            elif estado != "todos":
                qs = qs.filter(activo=True)
        q = self.request.query_params.get("q", "").strip()
        if q:
            tel = normalizar_telefono(q)
            filtro = Q(nombre__icontains=q) | Q(documento__icontains=q) | Q(email__icontains=q)
            if tel:
                filtro |= Q(telefono__contains=tel)
            qs = qs.filter(filtro)
        return qs

    def destroy(self, request, *args, **kwargs):
        """Elimina de verdad solo a quien nunca reservó (error de captura, prueba…). Con historial, se archiva."""
        cliente = self.get_object()
        if cliente.reservas_total:
            return Response(
                {"detail": f"«{cliente.nombre}» tiene {cliente.reservas_total} "
                           f"{'reserva' if cliente.reservas_total == 1 else 'reservas'} en su historial, así que no se puede eliminar. "
                           "Puedes archivarlo: deja de aparecer en las listas, pero conserva su historial."},
                status=409,
            )
        cliente.delete()
        return Response(status=204)
