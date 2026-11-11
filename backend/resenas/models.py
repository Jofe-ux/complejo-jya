from django.db import models
from django.db.models import Q


class Resena(models.Model):
    """Opinión de un cliente sobre una reserva suya. Se publica solo tras la moderación."""

    class Estado(models.TextChoices):
        PENDIENTE = "pendiente", "Pendiente de revisión"
        PUBLICADA = "publicada", "Publicada"
        RECHAZADA = "rechazada", "Rechazada"

    reserva = models.OneToOneField("reservas.Reserva", on_delete=models.CASCADE, related_name="resena")
    cancha = models.ForeignKey("canchas.Cancha", null=True, on_delete=models.SET_NULL, related_name="resenas")
    autor = models.CharField(max_length=60, help_text="Nombre a mostrar (primer nombre e inicial).")
    calificacion = models.PositiveSmallIntegerField()
    comentario = models.TextField(max_length=600, blank=True)
    estado = models.CharField(max_length=10, choices=Estado.choices, default=Estado.PENDIENTE)
    respuesta = models.TextField(max_length=600, blank=True, help_text="Respuesta del complejo (se muestra con la reseña).")
    creado = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-creado"]
        constraints = [
            models.CheckConstraint(condition=Q(calificacion__gte=1, calificacion__lte=5), name="resena_calificacion_1_5"),
        ]

    def __str__(self):
        return f"{self.autor} · {self.calificacion}★"
