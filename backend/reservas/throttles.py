from rest_framework.throttling import AnonRateThrottle


class CuponThrottle(AnonRateThrottle):
    """Limita los intentos con código de cupón (evita adivinarlos). Sin código no limita."""

    scope = "cupon"

    def allow_request(self, request, view):
        datos = request.data if hasattr(request.data, "get") else {}
        codigo = request.query_params.get("codigo") or datos.get("codigo") or datos.get("cupon")
        if not codigo:
            return True
        return super().allow_request(request, view)
