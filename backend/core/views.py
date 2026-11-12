from django.contrib.auth import get_user_model
from django.db import connection
from rest_framework.decorators import api_view, permission_classes
from rest_framework_simplejwt.exceptions import InvalidToken
from rest_framework_simplejwt.views import TokenRefreshView
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import ConfiguracionComplejo
from .serializers import ConfiguracionSerializer


class RefrescarToken(TokenRefreshView):
    """Igual que el refresh estándar, pero un usuario eliminado da 401 y no 500."""

    def post(self, request, *args, **kwargs):
        try:
            return super().post(request, *args, **kwargs)
        except get_user_model().DoesNotExist:
            raise InvalidToken("El usuario de esta sesión ya no existe.")


class ConfiguracionView(APIView):
    """Perfil y políticas del complejo (un único registro)."""

    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get(self, request):
        return Response(ConfiguracionSerializer(ConfiguracionComplejo.obtener(), context={"request": request}).data)

    def patch(self, request):
        ser = ConfiguracionSerializer(
            ConfiguracionComplejo.obtener(), data=request.data, partial=True, context={"request": request}
        )
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


@api_view(["GET"])
@permission_classes([AllowAny])
def ping(request):
    """Responde sin tocar la base de datos.

    Es la dirección para el hosting y para los monitores externos: así mantienen despierto el servidor sin despertar
    también a la base de datos (que en el plan gratuito de Neon tiene horas de uso limitadas).
    """
    return Response({"status": "ok"})


@api_view(["GET"])
@permission_classes([AllowAny])
def health(request):
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
    return Response({"status": "ok", "database": "ok"})
