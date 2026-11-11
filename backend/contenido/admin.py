from django.contrib import admin

from .models import FotoGaleria, Pagina


@admin.register(Pagina)
class PaginaAdmin(admin.ModelAdmin):
    list_display = ("titulo", "slug", "visible", "en_menu", "orden")
    prepopulated_fields = {"slug": ("titulo",)}


@admin.register(FotoGaleria)
class FotoAdmin(admin.ModelAdmin):
    list_display = ("__str__", "orden", "visible")
