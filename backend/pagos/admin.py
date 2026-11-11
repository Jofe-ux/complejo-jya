from django.contrib import admin

from .models import MetodoPagoConfig, Pago


@admin.register(MetodoPagoConfig)
class MetodoPagoAdmin(admin.ModelAdmin):
    list_display = ("tipo", "titulo", "activo")


@admin.register(Pago)
class PagoAdmin(admin.ModelAdmin):
    list_display = ("reserva", "tipo", "monto", "metodo", "fecha")
    list_filter = ("tipo", "metodo")
