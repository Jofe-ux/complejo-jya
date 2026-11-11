import time

from django.core.management.base import BaseCommand

from reservas.servicios import expirar_vencidas


class Command(BaseCommand):
    help = "Libera las reservas pendientes de pago cuyo tiempo de retención venció."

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
            if not opts["cada"]:
                break
            time.sleep(opts["cada"])
