from django.contrib import admin

from .models import ConfiguracionComplejo


@admin.register(ConfiguracionComplejo)
class ConfiguracionAdmin(admin.ModelAdmin):
    def has_add_permission(self, request):
        return not ConfiguracionComplejo.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False
