from datetime import time

from django.core.management.base import BaseCommand

from canchas.models import Cancha, HorarioCancha, Tarifa
from core.models import ConfiguracionComplejo


class Command(BaseCommand):
    help = "Crea datos de ejemplo (canchas, horarios y tarifas). Los precios son PLACEHOLDERS."

    def handle(self, *args, **opts):
        ConfiguracionComplejo.obtener()
        demo = [
            ("Cancha Fútbol 7", Cancha.Tipo.FUTBOL7, 100, 140),
            ("Cancha Wally", Cancha.Tipo.WALLY, 60, 80),
        ]
        for orden, (nombre, tipo, dia, noche) in enumerate(demo):
            cancha, creada = Cancha.objects.get_or_create(
                nombre=nombre, defaults={"tipo": tipo, "orden": orden}
            )
            if not creada:
                self.stdout.write(f"{nombre}: ya existía, se omite.")
                continue
            for d in range(7):
                HorarioCancha.objects.create(
                    cancha=cancha, dia_semana=d, apertura=time(8), cierre=time(0)
                )
            Tarifa.objects.create(cancha=cancha, hora_inicio=time(8), hora_fin=time(18), precio_hora=dia)
            Tarifa.objects.create(cancha=cancha, hora_inicio=time(18), hora_fin=time(0), precio_hora=noche)
            self.stdout.write(self.style.SUCCESS(f"{nombre}: creada."))
