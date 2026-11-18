from django.db.models import Max
from django.shortcuts import get_object_or_404
from rest_framework import viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from core.models import ConfiguracionComplejo

from .defaults import CLAVES, contenido_por_defecto
from .models import FotoGaleria, Pagina
from .serializers import FotoSerializer, PaginaSerializer


class PaginaViewSet(viewsets.ModelViewSet):
    queryset = Pagina.objects.all()
    serializer_class = PaginaSerializer
    pagination_class = None

    def destroy(self, request, *args, **kwargs):
        if self.get_object().clave:
            return Response({"detail": "Esta página es parte del sitio: puedes editarla u ocultarla, pero no eliminarla."}, status=400)
        return super().destroy(request, *args, **kwargs)

    @action(detail=True, methods=["post"])
    def restaurar(self, request, pk=None):
        """Vuelve a poner el texto original de una página de sistema."""
        pagina = self.get_object()
        if pagina.clave not in CLAVES:
            return Response({"detail": "Esta página no tiene un texto original."}, status=400)
        pagina.contenido = contenido_por_defecto(pagina.clave, ConfiguracionComplejo.obtener())
        pagina.save(update_fields=["contenido", "actualizado"])
        return Response(self.get_serializer(pagina).data)


class FotoViewSet(viewsets.ModelViewSet):
    queryset = FotoGaleria.objects.all()
    serializer_class = FotoSerializer
    pagination_class = None
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def perform_create(self, serializer):
        # La foto nueva va al final de la galería.
        ultimo = FotoGaleria.objects.aggregate(m=Max("orden"))["m"]
        serializer.save(orden=0 if ultimo is None else ultimo + 1)

    def perform_destroy(self, instance):
        instance.imagen.delete(save=False)
        instance.delete()

    @action(detail=False, methods=["post"])
    def ordenar(self, request):
        """Recibe la lista de ids en el orden deseado."""
        ids = request.data.get("ids")
        if not isinstance(ids, list) or not all(isinstance(i, int) for i in ids):
            return Response({"detail": "Envía «ids» como una lista de números."}, status=400)
        fotos = {f.id: f for f in FotoGaleria.objects.filter(pk__in=ids)}
        for pos, fid in enumerate(ids):
            if fid in fotos and fotos[fid].orden != pos:
                fotos[fid].orden = pos
                fotos[fid].save(update_fields=["orden"])
        return Response(FotoSerializer(FotoGaleria.objects.all(), many=True, context={"request": request}).data)


# ── Público ──
@api_view(["GET"])
@permission_classes([AllowAny])
def paginas_publicas(request):
    return Response([
        {"titulo": p.titulo, "slug": p.slug, "en_menu": p.en_menu, "clave": p.clave}
        for p in Pagina.objects.filter(visible=True)
    ])


@api_view(["GET"])
@permission_classes([AllowAny])
def pagina_publica(request, slug):
    p = get_object_or_404(Pagina, slug=slug, visible=True)
    return Response({"titulo": p.titulo, "slug": p.slug, "contenido": p.contenido, "actualizado": p.actualizado})


@api_view(["GET"])
@permission_classes([AllowAny])
def galeria_publica(request):
    return Response([
        {"id": f.id, "imagen": request.build_absolute_uri(f.imagen.url), "pie": f.pie}
        for f in FotoGaleria.objects.filter(visible=True)
    ])
