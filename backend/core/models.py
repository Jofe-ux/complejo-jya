from django.conf import settings
from django.db import models

from .archivos import ruta_avatar, ruta_logo, validar_peso_imagen


class ConfiguracionComplejo(models.Model):
    """Perfil y políticas del complejo. Siempre existe una sola fila (pk=1)."""

    class ModoAdelanto(models.TextChoices):
        NINGUNO = "ninguno", "Sin adelanto"
        PORCENTAJE = "porcentaje", "Porcentaje del total"
        MONTO = "monto", "Monto fijo"

    # Perfil
    nombre = models.CharField(max_length=120, default="Complejo Deportivo JyA")
    logo = models.ImageField(upload_to=ruta_logo, validators=[validar_peso_imagen], blank=True)
    descripcion = models.TextField(blank=True)
    telefono = models.CharField(max_length=30, blank=True)
    whatsapp = models.CharField(
        "WhatsApp del responsable", max_length=30, blank=True,
        help_text="Con código de país, solo dígitos. Ej: 59171234567",
    )
    email = models.EmailField(blank=True)
    direccion = models.CharField(max_length=255, blank=True, help_text="Es lo que se muestra en el sitio, por ejemplo «Av. Banzer #123».")
    ubicacion_url = models.URLField(
        "Enlace de la ubicación exacta", max_length=500, blank=True,
        help_text="Enlace de Google Maps (u otro mapa). Se abre al tocar «Ver en el mapa». Si está vacío, se busca por la dirección.",
    )
    moneda = models.CharField(max_length=5, default="Bs")

    # Adelanto
    adelanto_modo = models.CharField(
        max_length=12, choices=ModoAdelanto.choices, default=ModoAdelanto.PORCENTAJE
    )
    adelanto_valor = models.DecimalField(
        max_digits=10, decimal_places=2, default=50,
        help_text="Porcentaje (0-100) o monto en Bs según el modo.",
    )

    # Retención de horario sin pago (minutos)
    retencion_qr_min = models.PositiveIntegerField(
        "Retención QR/transferencia (min)", default=15
    )
    retencion_efectivo_min = models.PositiveIntegerField(
        "Retención efectivo (min)", default=30
    )

    # Cancelación y reprogramación
    cancelacion_horas_min = models.PositiveIntegerField(
        "Anticipación mínima para cancelar/reprogramar (horas)", default=24
    )
    reprogramaciones_max = models.PositiveIntegerField(
        "Máximo de reprogramaciones por reserva", default=1
    )

    # Aviso destacado que se muestra arriba en todo el sitio (feriados, mantenimiento, promociones…).
    class TipoAviso(models.TextChoices):
        INFO = "info", "Informativo"
        ALERTA = "alerta", "Importante"
        EXITO = "exito", "Buena noticia"

    aviso_activo = models.BooleanField("Mostrar aviso en el sitio", default=False)
    aviso_tipo = models.CharField(max_length=10, choices=TipoAviso.choices, default=TipoAviso.INFO)
    aviso_texto = models.CharField(max_length=300, blank=True)

    class Meta:
        verbose_name = "Configuración del complejo"
        verbose_name_plural = "Configuración del complejo"

    def __str__(self):
        return self.nombre

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def obtener(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


class PerfilUsuario(models.Model):
    """Datos extra del administrador (la foto de perfil). Se crea la primera vez que se necesita."""

    user = models.OneToOneField(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="perfil")
    foto = models.ImageField(upload_to=ruta_avatar, validators=[validar_peso_imagen], blank=True)

    def __str__(self):
        return f"Perfil de {self.user}"
