from django.utils.text import slugify
from rest_framework import serializers

from .models import FotoGaleria, Pagina

MAX_FOTO_MB = 8


class PaginaSerializer(serializers.ModelSerializer):
    slug = serializers.CharField(max_length=80, required=False, allow_blank=True)

    class Meta:
        model = Pagina
        fields = ["id", "clave", "titulo", "slug", "contenido", "visible", "en_menu", "orden", "actualizado"]
        read_only_fields = ["clave", "actualizado"]

    def validate(self, attrs):
        slug = attrs.get("slug", self.instance.slug if self.instance else "")
        titulo = attrs.get("titulo", self.instance.titulo if self.instance else "")
        slug = slugify(slug or titulo)[:80]
        if not slug:
            raise serializers.ValidationError({"slug": "No se pudo generar la dirección. Escribe una con letras o números."})
        otras = Pagina.objects.filter(slug=slug)
        if self.instance:
            otras = otras.exclude(pk=self.instance.pk)
        if otras.exists():
            raise serializers.ValidationError({"slug": "Ya existe una página con esa dirección. Cambia el título o la dirección."})
        attrs["slug"] = slug
        return attrs


class FotoSerializer(serializers.ModelSerializer):
    class Meta:
        model = FotoGaleria
        fields = ["id", "imagen", "pie", "orden", "visible", "creado"]
        read_only_fields = ["creado"]
        # Sin esto, una foto subida por formulario (multipart) quedaría oculta: un booleano ausente se lee como «falso».
        extra_kwargs = {"visible": {"default": True, "required": False}}

    def validate_imagen(self, f):
        if f.size > MAX_FOTO_MB * 1024 * 1024:
            raise serializers.ValidationError(f"La imagen pesa demasiado (máximo {MAX_FOTO_MB} MB).")
        return f
