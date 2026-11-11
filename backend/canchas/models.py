from django.core.exceptions import ValidationError
from django.db import models

from core.archivos import ruta_cancha, validar_peso_imagen

DIAS_SEMANA = [
    (0, "Lunes"), (1, "Martes"), (2, "Miércoles"), (3, "Jueves"),
    (4, "Viernes"), (5, "Sábado"), (6, "Domingo"),
]


class Cancha(models.Model):
    class Tipo(models.TextChoices):
        FUTBOL7 = "futbol7", "Fútbol 7 (sintética)"
        WALLY = "wally", "Wally"
        OTRO = "otro", "Otro"

    nombre = models.CharField(max_length=80)
    tipo = models.CharField(max_length=10, choices=Tipo.choices, default=Tipo.OTRO)
    descripcion = models.TextField(blank=True)
    foto = models.ImageField(upload_to=ruta_cancha, validators=[validar_peso_imagen], blank=True)
    activa = models.BooleanField(default=True)
    orden = models.PositiveIntegerField(default=0)

    # Reglas de duración (minutos)
    duracion_minima = models.PositiveIntegerField(default=60)
    incremento = models.PositiveIntegerField(default=30)
    duracion_maxima = models.PositiveIntegerField(default=180)

    # Adelanto propio de la cancha (si es nulo, se usa el del complejo)
    adelanto_modo = models.CharField(
        max_length=12, blank=True, default="",
        choices=[("", "Usar el del complejo"), ("ninguno", "Sin adelanto"),
                 ("porcentaje", "Porcentaje"), ("monto", "Monto fijo")],
    )
    adelanto_valor = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True
    )

    class Meta:
        ordering = ["orden", "nombre"]
        verbose_name_plural = "canchas"

    def __str__(self):
        return self.nombre

    def clean(self):
        if self.incremento not in (30, 60):
            raise ValidationError("El incremento debe ser de 30 o 60 minutos.")
        if self.duracion_minima % self.incremento:
            raise ValidationError("La duración mínima debe ser múltiplo del incremento.")
        if self.duracion_maxima < self.duracion_minima:
            raise ValidationError("La duración máxima no puede ser menor que la mínima.")


class HorarioCancha(models.Model):
    """Horario de atención de una cancha por día.

    Si `cierre` es menor o igual que `apertura` se entiende que cierra al día
    siguiente (por ejemplo 08:00 – 00:00 cierra a medianoche).
    """

    cancha = models.ForeignKey(Cancha, on_delete=models.CASCADE, related_name="horarios")
    dia_semana = models.PositiveSmallIntegerField(choices=DIAS_SEMANA)
    apertura = models.TimeField()
    cierre = models.TimeField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["cancha", "dia_semana"], name="horario_unico_por_dia")
        ]
        ordering = ["cancha", "dia_semana"]

    def __str__(self):
        return f"{self.cancha} · {self.get_dia_semana_display()} {self.apertura:%H:%M}-{self.cierre:%H:%M}"


class Tarifa(models.Model):
    """Precio por hora en una franja. `dia_semana` vacío = todos los días.

    `hora_fin` 00:00 significa fin del día (24:00). Una tarifa de día concreto
    tiene prioridad sobre una general.
    """

    cancha = models.ForeignKey(Cancha, on_delete=models.CASCADE, related_name="tarifas")
    dia_semana = models.PositiveSmallIntegerField(choices=DIAS_SEMANA, null=True, blank=True)
    hora_inicio = models.TimeField()
    hora_fin = models.TimeField()
    precio_hora = models.DecimalField(max_digits=10, decimal_places=2)

    class Meta:
        ordering = ["cancha", "dia_semana", "hora_inicio"]

    def __str__(self):
        dia = self.get_dia_semana_display() if self.dia_semana is not None else "Todos"
        return f"{self.cancha} · {dia} {self.hora_inicio:%H:%M}-{self.hora_fin:%H:%M} · {self.precio_hora}"

    @property
    def inicio_min(self):
        return self.hora_inicio.hour * 60 + self.hora_inicio.minute

    @property
    def fin_min(self):
        m = self.hora_fin.hour * 60 + self.hora_fin.minute
        return 1440 if m == 0 else m

    def clean(self):
        if self.fin_min <= self.inicio_min:
            raise ValidationError("La hora de fin debe ser posterior a la de inicio (00:00 = fin del día).")
        if self.precio_hora is not None and self.precio_hora < 0:
            raise ValidationError("El precio no puede ser negativo.")


class Bloqueo(models.Model):
    """Periodo en que no se puede reservar (mantenimiento, torneo, feriado)."""

    cancha = models.ForeignKey(
        Cancha, on_delete=models.CASCADE, null=True, blank=True, related_name="bloqueos",
        help_text="Vacío = bloquea todo el complejo.",
    )
    inicio = models.DateTimeField()
    fin = models.DateTimeField()
    motivo = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["-inicio"]

    def __str__(self):
        return f"Bloqueo {self.cancha or 'todo el complejo'} {self.inicio:%d/%m %H:%M}-{self.fin:%H:%M}"

    def clean(self):
        if self.fin and self.inicio and self.fin <= self.inicio:
            raise ValidationError("El fin debe ser posterior al inicio.")
