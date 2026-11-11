from django.contrib import admin

from .models import Promocion, UsoPromocion


@admin.register(Promocion)
class PromocionAdmin(admin.ModelAdmin):
    list_display = ("nombre", "tipo", "valor", "codigo", "activa")
    list_filter = ("activa", "tipo")


@admin.register(UsoPromocion)
class UsoPromocionAdmin(admin.ModelAdmin):
    list_display = ("nombre", "reserva", "monto", "fecha")
