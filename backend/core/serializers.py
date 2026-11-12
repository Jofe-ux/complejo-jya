import copy

from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .models import ConfiguracionComplejo


class QuitarImagenMixin:
    """Permite borrar imágenes enviando `quitar_<campo>=true` en un PATCH.

    Cada serializer declara `campos_imagen` y los campos booleanos de escritura `quitar_<campo>`.
    """

    campos_imagen: tuple = ()

    def create(self, validated_data):
        for campo in self.campos_imagen:
            validated_data.pop(f"quitar_{campo}", None)  # al crear no hay nada que quitar
        return super().create(validated_data)

    def update(self, instance, validated_data):
        for campo in self.campos_imagen:
            quitar = validated_data.pop(f"quitar_{campo}", False)
            if quitar and campo not in validated_data:
                getattr(instance, campo).delete(save=False)
                setattr(instance, campo, "")
        return super().update(instance, validated_data)


class ValidaModeloMixin:
    """Ejecuta Model.clean() del modelo dentro de la validación del serializer."""

    def validate(self, attrs):
        attrs = super().validate(attrs)
        modelo = self.Meta.model
        # Las relaciones muchos-a-muchos no se pueden asignar a una instancia sin guardar.
        m2m = {f.name for f in modelo._meta.many_to_many}
        datos = {k: v for k, v in attrs.items() if k not in m2m and not k.startswith("quitar_")}
        if self.instance is not None:
            obj = copy.copy(self.instance)
            for k, v in datos.items():
                setattr(obj, k, v)
        else:
            obj = modelo(**datos)
        try:
            obj.clean()
        except DjangoValidationError as exc:
            raise serializers.ValidationError(exc.messages)
        return attrs


class ConfiguracionSerializer(QuitarImagenMixin, serializers.ModelSerializer):
    campos_imagen = ("logo",)
    quitar_logo = serializers.BooleanField(write_only=True, required=False, default=False)

    class Meta:
        model = ConfiguracionComplejo
        exclude = ["id"]

    def validate_ubicacion_url(self, v):
        v = (v or "").strip()
        if v and not v.lower().startswith(("http://", "https://")):
            raise serializers.ValidationError("El enlace debe empezar con http:// o https://")
        return v

    def validate(self, attrs):
        modo = attrs.get("adelanto_modo", getattr(self.instance, "adelanto_modo", None))
        valor = attrs.get("adelanto_valor", getattr(self.instance, "adelanto_valor", 0))
        if modo == "porcentaje" and not 0 <= valor <= 100:
            raise serializers.ValidationError({"adelanto_valor": "El porcentaje debe estar entre 0 y 100."})
        if valor < 0:
            raise serializers.ValidationError({"adelanto_valor": "No puede ser negativo."})
        return attrs
