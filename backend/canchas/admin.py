from django.contrib import admin

from .models import Bloqueo, Cancha, HorarioCancha, Tarifa


class HorarioInline(admin.TabularInline):
    model = HorarioCancha
    extra = 0


class TarifaInline(admin.TabularInline):
    model = Tarifa
    extra = 0


@admin.register(Cancha)
class CanchaAdmin(admin.ModelAdmin):
    list_display = ("nombre", "tipo", "activa", "duracion_minima", "incremento", "duracion_maxima")
    inlines = [HorarioInline, TarifaInline]


@admin.register(Bloqueo)
class BloqueoAdmin(admin.ModelAdmin):
    list_display = ("cancha", "inicio", "fin", "motivo")
