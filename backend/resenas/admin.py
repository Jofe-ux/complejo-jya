from django.contrib import admin

from .models import Resena


@admin.register(Resena)
class ResenaAdmin(admin.ModelAdmin):
    list_display = ("autor", "calificacion", "estado", "creado")
    list_filter = ("estado", "calificacion")
