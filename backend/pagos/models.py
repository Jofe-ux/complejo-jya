from django.conf import settings
from django.db import models
from django.db.models import Q
from django.utils import timezone

from core.archivos import ruta_comprobante, ruta_qr, validar_peso_imagen


class MetodoPagoConfig(models.Model):
    """Cómo puede pagar el adelanto el cliente. Hay una fila por tipo (QR, transferencia, efectivo)."""

    class Tipo(models.TextChoices):
        QR = "qr", "QR"
        TRANSFERENCIA = "transferencia", "Transferencia bancaria"
        EFECTIVO = "efectivo", "Efectivo"

    tipo = models.CharField(max_length=14, choices=Tipo.choices, unique=True)
    activo = models.BooleanField(default=True)
    titulo = models.CharField(max_length=80, blank=True)
    instrucciones = models.TextField(blank=True)
    imagen_qr = models.ImageField("Imagen del QR", upload_to=ruta_qr, validators=[validar_peso_imagen], blank=True)
    banco = models.CharField(max_length=80, blank=True)
    titular = models.CharField(max_length=120, blank=True)
    numero_cuenta = models.CharField(max_length=60, blank=True)

    class Meta:
        ordering = ["id"]
        verbose_name = "método de pago"
        verbose_name_plural = "métodos de pago"

    def __str__(self):
        return self.get_tipo_display()

    DEFAULTS = {
        "qr": ("Pago por QR", "Escanea el código QR con la app de tu banco, paga el monto del adelanto "
                              "y envíanos el comprobante por WhatsApp."),
        "transferencia": ("Transferencia bancaria", "Transfiere el monto del adelanto a la cuenta indicada "
                                                    "y envíanos el comprobante por WhatsApp."),
        "efectivo": ("Efectivo en el local", "Acércate al complejo a pagar el adelanto dentro del tiempo "
                                             "indicado para asegurar tu reserva."),
    }

    @classmethod
    def asegurar(cls):
        """Garantiza que existan los tres métodos con textos por defecto."""
        for tipo, (titulo, instr) in cls.DEFAULTS.items():
            cls.objects.get_or_create(tipo=tipo, defaults={"titulo": titulo, "instrucciones": instr})
        return cls.objects.all()


class Pago(models.Model):
    class Tipo(models.TextChoices):
        ADELANTO = "adelanto", "Adelanto"
        SALDO = "saldo", "Saldo"
        REEMBOLSO = "reembolso", "Reembolso"

    reserva = models.ForeignKey("reservas.Reserva", on_delete=models.PROTECT, related_name="pagos")
    tipo = models.CharField(max_length=10, choices=Tipo.choices)
    monto = models.DecimalField(max_digits=10, decimal_places=2)
    metodo = models.CharField(max_length=14, choices=MetodoPagoConfig.Tipo.choices)
    fecha = models.DateTimeField(default=timezone.now)
    comprobante = models.ImageField(upload_to=ruta_comprobante, validators=[validar_peso_imagen], blank=True)
    notas = models.CharField(max_length=200, blank=True)
    registrado_por = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )
    creado = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-fecha", "-id"]
        indexes = [models.Index(fields=["fecha"], name="pago_fecha_idx")]
        constraints = [models.CheckConstraint(condition=Q(monto__gt=0), name="pago_monto_positivo")]

    def __str__(self):
        return f"{self.get_tipo_display()} {self.monto} · {self.reserva.codigo}"
