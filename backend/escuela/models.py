import calendar
from datetime import date, timedelta

from django.db import models

from clientes.models import normalizar_telefono


def edad_en(nacimiento: date, hoy: date | None = None) -> int:
    hoy = hoy or date.today()
    return hoy.year - nacimiento.year - ((hoy.month, hoy.day) < (nacimiento.month, nacimiento.day))


def sumar_meses(d: date, meses: int) -> date:
    m = d.month - 1 + meses
    anio, mes = d.year + m // 12, m % 12 + 1
    return date(anio, mes, min(d.day, calendar.monthrange(anio, mes)[1]))


class Modalidad(models.TextChoices):
    DIARIO = "diario", "Diario"
    MENSUAL = "mensual", "Mensual"
    ANUAL = "anual", "Anual"


class ConfiguracionEscuela(models.Model):
    """Datos de la escuela que se muestran en el sitio. Una sola fila (pk=1)."""

    activa = models.BooleanField("Mostrar la escuela en el sitio web", default=False)
    nombre = models.CharField(max_length=120, default="Escuela de Fútbol JyA")
    descripcion = models.TextField(blank=True, max_length=2000)
    horarios = models.TextField("Días y horarios de entrenamiento", blank=True, max_length=1000)
    requisitos = models.TextField("Qué debe traer el niño / requisitos", blank=True, max_length=1000)

    class Meta:
        verbose_name = "Configuración de la escuela"
        verbose_name_plural = "Configuración de la escuela"

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def obtener(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj


class Categoria(models.Model):
    """Grupo de alumnos por edad (Sub-8, Sub-10…). Las edades las define el administrador."""

    nombre = models.CharField(max_length=60, unique=True)
    edad_min = models.PositiveSmallIntegerField("Edad mínima")
    edad_max = models.PositiveSmallIntegerField("Edad máxima")
    horario = models.CharField("Horario", max_length=120, blank=True, help_text="Ej.: Martes y jueves 16:00–17:30")
    entrenador = models.CharField(max_length=120, blank=True)
    descripcion = models.CharField(max_length=255, blank=True)
    activa = models.BooleanField(default=True)
    orden = models.PositiveIntegerField(default=0)

    class Meta:
        ordering = ["orden", "edad_min", "nombre"]

    def __str__(self):
        return f"{self.nombre} ({self.edad_min}-{self.edad_max} años)"


class Tarifa(models.Model):
    """Lo que cuesta la escuela. Sin categoría = vale para todas."""

    modalidad = models.CharField(max_length=10, choices=Modalidad.choices)
    categoria = models.ForeignKey(Categoria, null=True, blank=True, on_delete=models.CASCADE, related_name="tarifas")
    monto = models.DecimalField(max_digits=10, decimal_places=2)
    detalle = models.CharField(max_length=160, blank=True)
    visible = models.BooleanField("Mostrar en el sitio", default=True)

    class Meta:
        ordering = ["modalidad", "categoria__orden", "monto"]
        constraints = [models.UniqueConstraint(fields=["modalidad", "categoria"], name="tarifa_unica_por_categoria")]

    def __str__(self):
        return f"{self.get_modalidad_display()} {self.monto}" + (f" · {self.categoria}" if self.categoria else "")


class Alumno(models.Model):
    nombres = models.CharField(max_length=120)
    apellidos = models.CharField(max_length=120, blank=True)
    fecha_nacimiento = models.DateField()
    categoria = models.ForeignKey(Categoria, null=True, blank=True, on_delete=models.SET_NULL, related_name="alumnos")
    tutor_nombre = models.CharField("Padre / tutor", max_length=120)
    tutor_telefono = models.CharField("Celular del padre / tutor", max_length=20)
    tutor_parentesco = models.CharField(max_length=40, blank=True, help_text="Padre, madre, tío…")
    notas = models.TextField("Notas (salud, alergias…)", blank=True, max_length=1000)
    activo = models.BooleanField(default=True)
    fecha_ingreso = models.DateField(default=date.today)
    creado = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["apellidos", "nombres"]
        verbose_name_plural = "alumnos"

    def __str__(self):
        return f"{self.nombres} {self.apellidos}".strip()

    @property
    def nombre_completo(self) -> str:
        return str(self)

    @property
    def edad(self) -> int:
        return edad_en(self.fecha_nacimiento)

    def save(self, *args, **kwargs):
        self.tutor_telefono = normalizar_telefono(self.tutor_telefono)
        super().save(*args, **kwargs)


class PagoEscuela(models.Model):
    class Metodo(models.TextChoices):
        EFECTIVO = "efectivo", "Efectivo"
        QR = "qr", "QR"
        TRANSFERENCIA = "transferencia", "Transferencia"

    alumno = models.ForeignKey(Alumno, on_delete=models.CASCADE, related_name="pagos")
    modalidad = models.CharField(max_length=10, choices=Modalidad.choices)
    monto = models.DecimalField(max_digits=10, decimal_places=2)
    fecha_pago = models.DateField(default=date.today)
    # Periodo que cubre el pago: así se sabe hasta cuándo está al día.
    desde = models.DateField()
    hasta = models.DateField()
    metodo = models.CharField(max_length=14, choices=Metodo.choices, default=Metodo.EFECTIVO)
    nota = models.CharField(max_length=200, blank=True)
    registrado_por = models.CharField(max_length=150, blank=True)
    creado = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-fecha_pago", "-id"]

    def __str__(self):
        return f"{self.alumno} · {self.get_modalidad_display()} {self.monto}"

    @staticmethod
    def periodo(modalidad: str, desde: date) -> date:
        """Último día que cubre un pago que empieza en `desde`."""
        if modalidad == Modalidad.MENSUAL:
            return sumar_meses(desde, 1) - timedelta(days=1)
        if modalidad == Modalidad.ANUAL:
            return sumar_meses(desde, 12) - timedelta(days=1)
        return desde
