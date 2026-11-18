from django.conf import settings
from django.db import models


class Conversacion(models.Model):
    """Un chat con el asistente. Cada usuario ve solo los suyos."""

    usuario = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="conversaciones_ia")
    titulo = models.CharField(max_length=80)
    creada = models.DateTimeField(auto_now_add=True)
    actualizada = models.DateTimeField(auto_now=True, db_index=True)

    class Meta:
        ordering = ["-actualizada", "-id"]
        verbose_name_plural = "conversaciones"

    def __str__(self):
        return self.titulo


class MensajeIA(models.Model):
    class Rol(models.TextChoices):
        USUARIO = "user", "Usuario"
        ASISTENTE = "assistant", "Asistente"

    conversacion = models.ForeignKey(Conversacion, on_delete=models.CASCADE, related_name="mensajes")
    rol = models.CharField(max_length=10, choices=Rol.choices)
    contenido = models.TextField()
    # [{token, descripcion, estado: pendiente|aplicada|descartada, resultado}]
    propuestas = models.JSONField(default=list, blank=True)
    creado = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
