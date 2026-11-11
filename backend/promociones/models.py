from django.contrib.postgres.fields import ArrayField
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models import Q
from django.db.models.functions import Upper

from core.archivos import ruta_promocion, validar_peso_imagen


class Promocion(models.Model):
    """Descuento automático o por cupón. Se configura por completo desde el panel."""

    class Tipo(models.TextChoices):
        PORCENTAJE = "porcentaje", "Porcentaje del total"
        MONTO = "monto", "Monto fijo (Bs)"
        HORA_GRATIS = "hora_gratis", "Primera hora gratis"

    nombre = models.CharField(max_length=100)
    descripcion = models.TextField(blank=True)
    activa = models.BooleanField(default=True)

    tipo = models.CharField(max_length=12, choices=Tipo.choices, default=Tipo.PORCENTAJE)
    valor = models.DecimalField(
        max_digits=10, decimal_places=2, default=0,
        help_text="Porcentaje (1-100) o monto en Bs. No se usa en «Primera hora gratis».",
    )

    # Dónde y cuándo aplica (vacío = sin restricción)
    canchas = models.ManyToManyField("canchas.Cancha", blank=True, related_name="promociones")
    dias_semana = ArrayField(models.PositiveSmallIntegerField(), blank=True, default=list)
    hora_desde = models.TimeField(null=True, blank=True)
    hora_hasta = models.TimeField(null=True, blank=True)
    fecha_inicio = models.DateField(null=True, blank=True)
    fecha_fin = models.DateField(null=True, blank=True)

    # Activación: sin código se aplica sola; con código, el cliente lo escribe (cupón).
    codigo = models.CharField(max_length=30, blank=True, default="")

    # Condiciones y límites
    duracion_minima_min = models.PositiveIntegerField("Duración mínima de la reserva (min)", default=0)
    min_reservas_previas = models.PositiveIntegerField("Reservas completadas previas del cliente", default=0)
    usos_max = models.PositiveIntegerField("Usos totales máximos", null=True, blank=True)
    usos_max_por_cliente = models.PositiveIntegerField(null=True, blank=True)
    acumulable = models.BooleanField(
        default=False, help_text="Si no es acumulable, solo se aplica la de mayor descuento.",
    )

    # Sitio público
    mostrar_en_sitio = models.BooleanField(default=False)
    imagen = models.ImageField("Banner", upload_to=ruta_promocion, validators=[validar_peso_imagen], blank=True)

    creado = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-activa", "nombre"]
        verbose_name_plural = "promociones"
        constraints = [
            models.UniqueConstraint(
                Upper("codigo"), condition=~Q(codigo=""), name="promocion_codigo_unico"
            ),
        ]

    def __str__(self):
        return self.nombre

    @property
    def es_cupon(self) -> bool:
        return bool(self.codigo)

    @staticmethod
    def _min(t, fin=False):
        m = t.hour * 60 + t.minute
        return 1440 if fin and m == 0 else m

    @property
    def ventana_min(self):
        if self.hora_desde is None or self.hora_hasta is None:
            return None
        return self._min(self.hora_desde), self._min(self.hora_hasta, fin=True)

    def save(self, *args, **kwargs):
        self.codigo = (self.codigo or "").strip().upper().replace(" ", "")
        super().save(*args, **kwargs)

    def clean(self):
        if self.tipo == self.Tipo.PORCENTAJE and not (0 < self.valor <= 100):
            raise ValidationError("El porcentaje debe estar entre 1 y 100.")
        if self.tipo == self.Tipo.MONTO and self.valor <= 0:
            raise ValidationError("El monto del descuento debe ser mayor que cero.")
        if (self.hora_desde is None) != (self.hora_hasta is None):
            raise ValidationError("Indica la hora de inicio y la de fin, o ninguna de las dos.")
        if self.ventana_min and self.ventana_min[1] <= self.ventana_min[0]:
            raise ValidationError("La hora final debe ser posterior a la inicial (00:00 = medianoche).")
        if self.fecha_inicio and self.fecha_fin and self.fecha_fin < self.fecha_inicio:
            raise ValidationError("La fecha final no puede ser anterior a la inicial.")
        if any(d not in range(7) for d in self.dias_semana or []):
            raise ValidationError("Los días de la semana deben ir de 0 (lunes) a 6 (domingo).")
        if self.usos_max is not None and self.usos_max < 1:
            raise ValidationError("El límite de usos debe ser al menos 1.")


class UsoPromocion(models.Model):
    """Registro de una promoción aplicada a una reserva (con el nombre y monto de ese momento)."""

    promocion = models.ForeignKey(Promocion, on_delete=models.PROTECT, related_name="usos")
    reserva = models.ForeignKey("reservas.Reserva", on_delete=models.CASCADE, related_name="usos_promocion")
    nombre = models.CharField(max_length=100)
    codigo = models.CharField(max_length=30, blank=True)
    monto = models.DecimalField(max_digits=10, decimal_places=2)
    fecha = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["promocion", "reserva"], name="uso_unico_por_reserva"),
        ]

    def __str__(self):
        return f"{self.nombre} · {self.reserva.codigo} · {self.monto}"
