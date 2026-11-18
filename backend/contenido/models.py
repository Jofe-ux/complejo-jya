from django.db import models

from core.archivos import ruta_galeria, validar_peso_imagen


class Pagina(models.Model):
    """Página informativa editable desde el panel (normas, torneos, preguntas frecuentes…).

    El contenido es texto con formato simple (títulos, listas, negritas, enlaces). Nunca se
    guarda HTML: el sitio lo dibuja con su propio interpretador, así no hay riesgo de inyección.
    """

    # Las páginas «de sistema» (términos, cancelaciones, normas…) vienen ya creadas: se editan, no se borran.
    clave = models.CharField(max_length=30, blank=True, default="", db_index=True)
    titulo = models.CharField(max_length=120)
    slug = models.SlugField(max_length=80, unique=True, help_text="Parte de la dirección: /p/<slug>")
    contenido = models.TextField(blank=True, max_length=20000)
    visible = models.BooleanField(default=True)
    en_menu = models.BooleanField("Mostrar en el menú del sitio", default=False)
    orden = models.PositiveIntegerField(default=0)
    actualizado = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["orden", "titulo"]

    def __str__(self):
        return self.titulo


class FotoGaleria(models.Model):
    imagen = models.ImageField(upload_to=ruta_galeria, validators=[validar_peso_imagen])
    pie = models.CharField("Descripción", max_length=160, blank=True)
    orden = models.PositiveIntegerField(default=0)
    visible = models.BooleanField(default=True)
    creado = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["orden", "-creado"]
        verbose_name_plural = "fotos de la galería"

    def __str__(self):
        return self.pie or f"Foto {self.pk}"
