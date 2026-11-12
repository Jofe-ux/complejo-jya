import os

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand


class Command(BaseCommand):
    help = (
        "Crea el administrador inicial a partir de variables de entorno, si todavía no existe. "
        "Pensado para hostings sin terminal (Render): se ejecuta solo en cada arranque."
    )

    def handle(self, *args, **opts):
        usuario = (os.environ.get("ADMIN_USERNAME") or "").strip()
        clave = os.environ.get("ADMIN_PASSWORD") or ""
        correo = (os.environ.get("ADMIN_EMAIL") or "").strip()
        reiniciar = (os.environ.get("ADMIN_REINICIAR") or "").strip().lower() in ("1", "true", "si", "sí", "yes")

        if not usuario or not clave:
            self.stdout.write("crear_admin: sin ADMIN_USERNAME/ADMIN_PASSWORD; no se crea ningún administrador.")
            return

        User = get_user_model()
        existente = User.objects.filter(username=usuario).first()

        if existente is None:
            User.objects.create_superuser(username=usuario, email=correo, password=clave)
            self.stdout.write(self.style.SUCCESS(f"crear_admin: administrador «{usuario}» creado."))
            if len(clave) < 10:
                self.stdout.write(self.style.WARNING(
                    "crear_admin: la contraseña es corta. Entra y cámbiala cuanto antes desde «Mi perfil»."
                ))
            return

        # Si ya existe NO se toca su contraseña: así lo que cambies desde «Mi perfil» sobrevive a cada arranque.
        if reiniciar:
            existente.set_password(clave)
            existente.is_staff = existente.is_superuser = existente.is_active = True
            existente.save()
            self.stdout.write(self.style.WARNING(
                f"crear_admin: contraseña de «{usuario}» reiniciada. Quita ADMIN_REINICIAR para que no se repita."
            ))
        else:
            self.stdout.write(f"crear_admin: «{usuario}» ya existe; no se modifica.")
