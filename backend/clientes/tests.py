from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from reservas.tests import Base

from .models import Cliente


class IdentificacionTests(Base):
    """Cómo se reconoce a un cliente cuando reserva."""

    def test_el_celular_identifica_al_cliente_aunque_se_escriba_distinto(self):
        a = Cliente.obtener_o_crear("Pedro", "71234568")
        b = Cliente.obtener_o_crear("Pedro", "+591 7123-4568")
        self.assertEqual(a.pk, b.pk)
        self.assertEqual(a.telefono, "59171234568")

    def test_mismo_celular_con_otro_nombre_no_crea_otro_cliente_y_actualiza_el_nombre(self):
        a = Cliente.obtener_o_crear("Pedro", "71234568")
        b = Cliente.obtener_o_crear("Pedro Pérez", "71234568")
        self.assertEqual(a.pk, b.pk)
        self.assertEqual(Cliente.objects.filter(telefono="59171234568").count(), 1)
        b.refresh_from_db()
        self.assertEqual(b.nombre, "Pedro Pérez")

    def test_un_cliente_archivado_se_reactiva_solo_al_reservar(self):
        c = Cliente.obtener_o_crear("Ana", "72223334")
        Cliente.objects.filter(pk=c.pk).update(activo=False)
        Cliente.obtener_o_crear("Ana", "72223334")
        c.refresh_from_db()
        self.assertTrue(c.activo)


class ArchivarYEliminarTests(Base):
    def setUp(self):
        super().setUp()
        self.api = APIClient()
        self.api.force_authenticate(get_user_model().objects.create_user("admin", password="x", is_staff=True))
        self.con_historial = self.cliente                      # «Juan», creado en Base
        self.manual(10)                                        # le damos una reserva
        self.sin_historial = Cliente.obtener_o_crear("Error de captura", "70000001")

    def nombres(self, **params):
        return {c["nombre"] for c in self.api.get("/api/clientes/", params).json()["results"]}

    def test_archivar_lo_oculta_de_la_lista_y_conserva_el_historial(self):
        self.assertIn("Juan", self.nombres())
        r = self.api.patch(f"/api/clientes/{self.con_historial.id}/", {"activo": False}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertNotIn("Juan", self.nombres())
        self.assertIn("Juan", self.nombres(estado="archivados"))
        self.assertIn("Juan", self.nombres(estado="todos"))
        self.assertEqual(self.con_historial.reservas.count(), 1)   # su reserva sigue ahí

    def test_reactivar(self):
        self.api.patch(f"/api/clientes/{self.con_historial.id}/", {"activo": False}, format="json")
        self.api.patch(f"/api/clientes/{self.con_historial.id}/", {"activo": True}, format="json")
        self.assertIn("Juan", self.nombres())

    def test_con_reservas_no_se_puede_eliminar_pero_sin_reservas_si(self):
        r = self.api.delete(f"/api/clientes/{self.con_historial.id}/")
        self.assertEqual(r.status_code, 409)
        self.assertIn("archivarlo", r.json()["detail"])
        self.assertTrue(Cliente.objects.filter(pk=self.con_historial.pk).exists())
        r = self.api.delete(f"/api/clientes/{self.sin_historial.id}/")
        self.assertEqual(r.status_code, 204)
        self.assertFalse(Cliente.objects.filter(pk=self.sin_historial.pk).exists())

    def test_el_total_de_reservas_cuenta_tambien_las_canceladas(self):
        # reservas_count (lo que se ve en la tabla) ignora canceladas; reservas_total (para eliminar) no.
        from reservas.models import Reserva
        Reserva.objects.update(estado=Reserva.Estado.CANCELADA)
        fila = next(c for c in self.api.get("/api/clientes/").json()["results"] if c["nombre"] == "Juan")
        self.assertEqual((fila["reservas_count"], fila["reservas_total"]), (0, 1))
        self.assertEqual(self.api.delete(f"/api/clientes/{self.con_historial.id}/").status_code, 409)

    def test_solo_administradores(self):
        self.assertEqual(APIClient().delete(f"/api/clientes/{self.sin_historial.id}/").status_code, 401)
