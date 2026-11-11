from rest_framework.throttling import SimpleRateThrottle
from rest_framework_simplejwt.views import TokenObtainPairView


class LoginPorUsuario(SimpleRateThrottle):
    """Intentos por IP *y* usuario: frena adivinar una contraseña sin dejar que un extraño bloquee al dueño real
    desde otra IP (la clave incluye la IP)."""

    scope = "login"

    def get_cache_key(self, request, view):
        usuario = str(request.data.get("username", "") if hasattr(request.data, "get") else "").strip().lower()[:150]
        return self.cache_format % {"scope": self.scope, "ident": f"{self.get_ident(request)}:{usuario}"}


class LoginPorIP(SimpleRateThrottle):
    """Tope general por IP, sin importar el usuario (frena probar muchos usuarios distintos)."""

    scope = "login_ip"

    def get_cache_key(self, request, view):
        return self.cache_format % {"scope": self.scope, "ident": self.get_ident(request)}


class LoginView(TokenObtainPairView):
    throttle_classes = [LoginPorUsuario, LoginPorIP]
