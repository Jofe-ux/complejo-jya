"""Perfil del administrador: datos personales, foto y cambio de contraseña."""
from django.contrib.auth import get_user_model, password_validation
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from .archivos import validar_peso_imagen
from .models import PerfilUsuario

User = get_user_model()


def _foto_url(request, user):
    perfil = getattr(user, "perfil", None)
    if perfil and perfil.foto:
        return request.build_absolute_uri(perfil.foto.url)
    return None


def datos_perfil(request, user):
    return {
        "id": user.id,
        "username": user.username,
        "nombre": user.get_full_name() or user.username,
        "first_name": user.first_name,
        "last_name": user.last_name,
        "email": user.email,
        "foto": _foto_url(request, user),
        "ultimo_acceso": user.last_login,
        "creado": user.date_joined,
    }


class PerfilSerializer(serializers.Serializer):
    username = serializers.CharField(min_length=3, max_length=150, required=False)
    first_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    last_name = serializers.CharField(max_length=150, required=False, allow_blank=True)
    email = serializers.EmailField(required=False, allow_blank=True)
    foto = serializers.ImageField(required=False, validators=[validar_peso_imagen])
    quitar_foto = serializers.BooleanField(required=False, default=False)

    def validate_username(self, v):
        v = v.strip()
        if " " in v:
            raise serializers.ValidationError("El usuario no puede tener espacios.")
        if User.objects.filter(username__iexact=v).exclude(pk=self.context["user"].pk).exists():
            raise serializers.ValidationError("Ese nombre de usuario ya está en uso.")
        return v

    def save(self):
        user = self.context["user"]
        d = self.validated_data
        for campo in ("username", "first_name", "last_name", "email"):
            if campo in d:
                setattr(user, campo, d[campo].strip())
        user.save()
        perfil, _ = PerfilUsuario.objects.get_or_create(user=user)
        if "foto" in d:
            if perfil.foto:
                perfil.foto.delete(save=False)
            perfil.foto = d["foto"]
            perfil.save()
        elif d.get("quitar_foto") and perfil.foto:
            perfil.foto.delete(save=False)
            perfil.foto = ""
            perfil.save()
        return user


@api_view(["GET", "PATCH"])
@parser_classes([JSONParser, MultiPartParser, FormParser])
def me(request):
    """Datos del administrador conectado; PATCH actualiza nombre, usuario, correo y foto."""
    if request.method == "PATCH":
        ser = PerfilSerializer(data=request.data, context={"user": request.user})
        ser.is_valid(raise_exception=True)
        ser.save()
        request.user.refresh_from_db()
        request.user.__dict__.pop("perfil", None)  # descarta la relación en caché
    return Response(datos_perfil(request, request.user))


class CambiarPasswordSerializer(serializers.Serializer):
    actual = serializers.CharField(write_only=True, trim_whitespace=False)
    nueva = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate(self, attrs):
        user = self.context["user"]
        if not user.check_password(attrs["actual"]):
            raise serializers.ValidationError("La contraseña actual no es correcta.")
        if attrs["actual"] == attrs["nueva"]:
            raise serializers.ValidationError("La nueva contraseña debe ser distinta de la actual.")
        try:
            password_validation.validate_password(attrs["nueva"], user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(list(exc.messages))
        return attrs


@api_view(["POST"])
def cambiar_password(request):
    ser = CambiarPasswordSerializer(data=request.data, context={"user": request.user})
    ser.is_valid(raise_exception=True)
    request.user.set_password(ser.validated_data["nueva"])
    request.user.save(update_fields=["password"])
    return Response({"detail": "Contraseña actualizada."})
