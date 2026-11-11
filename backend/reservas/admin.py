from django.contrib import admin

from .models import Reserva


@admin.register(Reserva)
class ReservaAdmin(admin.ModelAdmin):
    list_display = ("codigo", "cancha", "cliente", "inicio", "fin", "precio_total", "estado", "origen")
    list_filter = ("estado", "origen", "cancha")
    search_fields = ("codigo", "cliente__nombre", "cliente__telefono")
    date_hierarchy = "inicio"
