import time

from django.core.management.base import BaseCommand

from reservas.servicios import completar_vencidas, expirar_vencidas


class Command(BaseCommand):
    help = "Libera las reservas pendientes de pago vencidas y completa las confirmadas cuyo horario ya terminó."

    def add_arguments(self, parser):
        parser.add_argument(
            "--cada", type=int, default=0,
            help="Repetir cada N segundos (0 = una sola vez).",
        )

    def handle(self, *args, **opts):
        while True:
            n = expirar_vencidas()
            if n:
                self.stdout.write(f"{n} reserva(s) expirada(s).")
            c = completar_vencidas()
            if c:
                self.stdout.write(f"{c} reserva(s) completada(s) automáticamente.")
            if not opts["cada"]:
                break
            time.sleep(opts["cada"])
