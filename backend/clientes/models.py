import re

from django.db import models


def normalizar_telefono(valor: str) -> str:
    """Deja solo dígitos; un celular de 8 dígitos se asume de Bolivia (+591)."""
    digitos = re.sub(r"\D", "", valor or "")
    if len(digitos) == 8:
        digitos = "591" + digitos
    return digitos


class Cliente(models.Model):
    nombre = models.CharField(max_length=120)
    telefono = models.CharField(max_length=20, unique=True)
    email = models.EmailField(blank=True)
    documento = models.CharField("CI / documento", max_length=30, blank=True)
    notas = models.TextField(blank=True)
    activo = models.BooleanField(
        default=True, help_text="Archivado = oculto de las listas, pero conserva su historial. Vuelve solo si reserva de nuevo.",
    )
    creado = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["nombre"]

    def __str__(self):
        return f"{self.nombre} ({self.telefono})"

    def save(self, *args, **kwargs):
        self.telefono = normalizar_telefono(self.telefono)
        super().save(*args, **kwargs)

    @classmethod
    def obtener_o_crear(cls, nombre, telefono, email="", documento=""):
        """Identifica al cliente por su celular y refresca sus datos de contacto."""
        tel = normalizar_telefono(telefono)
        cliente, creado = cls.objects.get_or_create(
            telefono=tel,
            defaults={"nombre": nombre, "email": email or "", "documento": documento or ""},
        )
        if not creado:
            cambios = []
            if not cliente.activo:  # un cliente archivado que vuelve a reservar se reactiva solo
                cliente.activo = True
                cambios.append("activo")
            if nombre and cliente.nombre != nombre:
                cliente.nombre = nombre
                cambios.append("nombre")
            if email and cliente.email != email:
                cliente.email = email
                cambios.append("email")
            if documento and cliente.documento != documento:
                cliente.documento = documento
                cambios.append("documento")
            if cambios:
                cliente.save(update_fields=cambios)
        return cliente
