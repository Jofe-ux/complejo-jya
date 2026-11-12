import secrets

from django.conf import settings
from django.contrib.postgres.constraints import ExclusionConstraint
from django.contrib.postgres.fields import ArrayField
from django.contrib.postgres.fields import DateTimeRangeField, RangeBoundary, RangeOperators
from django.db import models
from django.db.models import Func, Q


class TsTzRange(Func):
    function = "TSTZRANGE"
    output_field = DateTimeRangeField()


class ReservaQuerySet(models.QuerySet):
    def activas(self, ahora):
        """Reservas que ocupan horario en este instante (las retenciones vencidas no cuentan)."""
        E = Reserva.Estado
        return self.filter(
            Q(estado__in=[E.PAGO_REPORTADO, E.CONFIRMADA, E.COMPLETADA, E.NO_ASISTIO])
            | Q(estado=E.PENDIENTE_PAGO, expira_en__gt=ahora)
        )


class Reserva(models.Model):
    class Estado(models.TextChoices):
        PENDIENTE_PAGO = "pendiente_pago", "Pendiente de pago"
        PAGO_REPORTADO = "pago_reportado", "Pago reportado (por verificar)"
        CONFIRMADA = "confirmada", "Confirmada"
        CANCELADA = "cancelada", "Cancelada"
        COMPLETADA = "completada", "Completada"
        NO_ASISTIO = "no_asistio", "No asistió"
        EXPIRADA = "expirada", "Expirada"

    class Origen(models.TextChoices):
        WEB = "web", "Sitio web"
        WHATSAPP = "whatsapp", "WhatsApp"
        PRESENCIAL = "presencial", "Presencial"

    class MetodoPago(models.TextChoices):
        QR = "qr", "QR"
        TRANSFERENCIA = "transferencia", "Transferencia"
        EFECTIVO = "efectivo", "Efectivo"

    # Estados que ocupan horario a nivel de base de datos.
    ESTADOS_OCUPAN = [
        Estado.PENDIENTE_PAGO, Estado.PAGO_REPORTADO, Estado.CONFIRMADA,
        Estado.COMPLETADA, Estado.NO_ASISTIO,
    ]

    codigo = models.CharField(max_length=12, unique=True, editable=False)
    cancha = models.ForeignKey("canchas.Cancha", on_delete=models.PROTECT, related_name="reservas")
    cliente = models.ForeignKey("clientes.Cliente", on_delete=models.PROTECT, related_name="reservas")
    inicio = models.DateTimeField()
    fin = models.DateTimeField()

    # Precios (se guardan para que los reportes no cambien si cambian las tarifas)
    precio_original = models.DecimalField(max_digits=10, decimal_places=2)
    descuento = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    precio_total = models.DecimalField(max_digits=10, decimal_places=2)
    adelanto_requerido = models.DecimalField(max_digits=10, decimal_places=2, default=0)

    estado = models.CharField(max_length=15, choices=Estado.choices, default=Estado.PENDIENTE_PAGO)
    origen = models.CharField(max_length=12, choices=Origen.choices, default=Origen.WEB)
    metodo_pago = models.CharField(max_length=14, choices=MetodoPago.choices, blank=True, default="")
    expira_en = models.DateTimeField(null=True, blank=True)
    reprogramaciones = models.PositiveSmallIntegerField(default=0)

    class Reembolso(models.TextChoices):
        NINGUNO = "", "—"
        PENDIENTE = "pendiente", "Devolución pendiente"
        COMPLETADO = "completado", "Devuelto"
        RETENIDO = "retenido", "Adelanto retenido"

    # Qué pasa con el dinero pagado cuando la reserva se cancela.
    reembolso = models.CharField(max_length=10, choices=Reembolso.choices, blank=True, default="")

    notas = models.TextField(blank=True)
    creado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    creado = models.DateTimeField(auto_now_add=True)
    actualizado = models.DateTimeField(auto_now=True)

    objects = ReservaQuerySet.as_manager()

    class Meta:
        ordering = ["-inicio"]
        indexes = [
            models.Index(fields=["cancha", "inicio"]),
            models.Index(fields=["estado", "inicio"], name="reserva_estado_inicio_idx"),
            models.Index(fields=["inicio"], name="reserva_inicio_idx"),
        ]
        constraints = [
            models.CheckConstraint(condition=Q(fin__gt=models.F("inicio")), name="reserva_fin_mayor_inicio"),
            ExclusionConstraint(
                name="reserva_sin_solape",
                expressions=[
                    (TsTzRange("inicio", "fin", RangeBoundary()), RangeOperators.OVERLAPS),
                    ("cancha", RangeOperators.EQUAL),
                ],
                condition=Q(estado__in=[
                    "pendiente_pago", "pago_reportado", "confirmada", "completada", "no_asistio",
                ]),
            ),
        ]

    def __str__(self):
        return f"{self.codigo} · {self.cancha} · {self.inicio:%d/%m/%Y %H:%M}"

    @staticmethod
    def _generar_codigo():
        alfabeto = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
        return "JYA-" + "".join(secrets.choice(alfabeto) for _ in range(6))

    def save(self, *args, **kwargs):
        if not self.codigo:
            codigo = self._generar_codigo()
            while Reserva.objects.filter(codigo=codigo).exists():
                codigo = self._generar_codigo()
            self.codigo = codigo
        super().save(*args, **kwargs)


class EventoReserva(models.Model):
    """Historial de cambios de una reserva (quién hizo qué y cuándo)."""

    reserva = models.ForeignKey(Reserva, on_delete=models.CASCADE, related_name="eventos")
    fecha = models.DateTimeField(auto_now_add=True)
    accion = models.CharField(max_length=40)
    detalle = models.CharField(max_length=300, blank=True)
    usuario = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["fecha", "id"]

    def __str__(self):
        return f"{self.reserva.codigo} · {self.accion}"


class ReservaRecurrente(models.Model):
    """Horario fijo que se repite cada semana (escuela de niños, grupo de adultos…).

    Mientras esté activo, esas horas no se pueden reservar ni desde la web ni desde el panel.
    El monto es opcional: la escuela, por ejemplo, puede no tener monto.
    """

    cancha = models.ForeignKey("canchas.Cancha", on_delete=models.CASCADE, related_name="recurrentes")
    nombre = models.CharField(max_length=120)
    responsable = models.CharField(max_length=120, blank=True)
    telefono = models.CharField(max_length=30, blank=True)
    dias_semana = ArrayField(models.PositiveSmallIntegerField(), help_text="0 = lunes … 6 = domingo")
    hora_inicio = models.TimeField()
    duracion_min = models.PositiveIntegerField(help_text="Minutos por sesión")
    fecha_inicio = models.DateField()
    fecha_fin = models.DateField(null=True, blank=True, help_text="Vacío = sin fecha de fin")
    monto = models.DecimalField(
        "Monto por sesión", max_digits=10, decimal_places=2, null=True, blank=True,
        help_text="Opcional. Informativo: no genera cobros automáticos.",
    )
    activa = models.BooleanField(default=True)
    fechas_omitidas = ArrayField(models.DateField(), blank=True, default=list)
    notas = models.TextField(blank=True)
    creado = models.DateTimeField(auto_now_add=True)
    creado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        ordering = ["nombre", "id"]
        verbose_name = "reserva recurrente"
        verbose_name_plural = "reservas recurrentes"

    def __str__(self):
        return f"{self.nombre} · {self.cancha}"
