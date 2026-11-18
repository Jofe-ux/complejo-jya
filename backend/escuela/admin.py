from django.contrib import admin

from .models import Alumno, Categoria, ConfiguracionEscuela, PagoEscuela, Tarifa

for m in (Alumno, Categoria, ConfiguracionEscuela, PagoEscuela, Tarifa):
    admin.site.register(m)
