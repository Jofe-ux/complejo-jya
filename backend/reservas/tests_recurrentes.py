from datetime import date, time, timedelta

from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from canchas.models import Bloqueo, HorarioCancha

from . import recurrentes, servicios
from .models import ReservaRecurrente
from .tests import AHORA, LUNES, Base, dt

DOMINGO = LUNES + timedelta(days=6)


class ReglasTests(Base):
    def regla(self, **kw):
        datos = dict(
            cancha=self.cancha, nombre="Escuela de fútbol", dias_semana=[0, 2], hora_inicio=time(17),
            duracion_min=120, fecha_inicio=LUNES,
        )
        datos.update(kw)
        return ReservaRecurrente.objects.create(**datos)

    def libres(self, fecha, dur=60):
        return {s["inicio"].hour * 60 + s["inicio"].minute for s in servicios.disponibilidad(self.cancha, fecha, dur, ahora=AHORA) if s["disponible"]}

    def test_ocupa_las_horas_todas_las_semanas_y_solo_esos_dias(self):
        self.regla()
        for lunes in (LUNES, LUNES + timedelta(days=7), LUNES + timedelta(days=28)):
            libres = self.libres(lunes)
            self.assertNotIn(17 * 60, libres)
            self.assertNotIn(18 * 60, libres)
            self.assertNotIn(18 * 60 + 30, libres)
            self.assertIn(19 * 60, libres)
            self.assertIn(16 * 60, libres)
        miercoles = LUNES + timedelta(days=2)
        self.assertNotIn(17 * 60, self.libres(miercoles))
        self.assertIn(17 * 60, self.libres(LUNES + timedelta(days=1)))  # martes libre

    def test_no_se_puede_reservar_en_un_horario_fijo(self):
        self.regla()
        with self.assertRaises(servicios.HorarioNoDisponible):
            self.manual(17, 30)
        with self.assertRaises(servicios.HorarioNoDisponible):
            self.publica(18, fecha=LUNES + timedelta(days=14))
        self.assertTrue(self.manual(19))  # justo al terminar sí

    def test_empieza_y_termina_en_sus_fechas(self):
        self.regla(fecha_inicio=LUNES + timedelta(days=7), fecha_fin=LUNES + timedelta(days=13))
        self.assertIn(17 * 60, self.libres(LUNES))                         # antes de empezar
        self.assertNotIn(17 * 60, self.libres(LUNES + timedelta(days=7)))  # dentro
        self.assertIn(17 * 60, self.libres(LUNES + timedelta(days=14)))    # después de terminar

    def test_regla_inactiva_no_ocupa(self):
        self.regla(activa=False)
        self.assertIn(17 * 60, self.libres(LUNES))

    def test_omitir_una_fecha_la_libera_y_restaurar_la_vuelve_a_ocupar(self):
        r = self.regla()
        recurrentes.omitir_fecha(r, LUNES)
        self.assertIn(17 * 60, self.libres(LUNES))
        self.assertNotIn(17 * 60, self.libres(LUNES + timedelta(days=7)))  # las demás siguen
        recurrentes.restaurar_fecha(r, LUNES, ahora=AHORA)
        self.assertNotIn(17 * 60, self.libres(LUNES))

    def test_no_se_restaura_si_mientras_tanto_se_reservo_esa_hora(self):
        r = self.regla()
        recurrentes.omitir_fecha(r, LUNES)
        self.manual(17)
        with self.assertRaises(servicios.HorarioNoDisponible):
            recurrentes.restaurar_fecha(r, LUNES, ahora=AHORA)

    def test_omitir_una_fecha_que_no_es_sesion_falla(self):
        r = self.regla()
        with self.assertRaises(servicios.ReservaError):
            recurrentes.omitir_fecha(r, LUNES + timedelta(days=1))  # martes

    def test_choque_con_reserva_existente_se_informa(self):
        self.manual(18)
        r = ReservaRecurrente(
            cancha=self.cancha, nombre="Adultos", dias_semana=[0], hora_inicio=time(17), duracion_min=120, fecha_inicio=LUNES,
        )
        with self.assertRaises(servicios.HorarioNoDisponible) as cm:
            recurrentes.validar_regla(r, ahora=AHORA, es_nueva=True)
        self.assertIn("Juan", str(cm.exception))
        self.assertIn("16/11", str(cm.exception))

    def test_choque_con_bloqueo_y_con_otra_regla(self):
        Bloqueo.objects.create(cancha=self.cancha, inicio=dt(LUNES, 17), fin=dt(LUNES, 18), motivo="Mantenimiento")
        r = ReservaRecurrente(cancha=self.cancha, nombre="A", dias_semana=[0], hora_inicio=time(17), duracion_min=60, fecha_inicio=LUNES)
        with self.assertRaises(servicios.HorarioNoDisponible):
            recurrentes.validar_regla(r, ahora=AHORA, es_nueva=True)
        self.regla(nombre="Escuela", dias_semana=[1], hora_inicio=time(10), duracion_min=60)
        otra = ReservaRecurrente(cancha=self.cancha, nombre="Otra", dias_semana=[1], hora_inicio=time(10, 30), duracion_min=60, fecha_inicio=LUNES)
        with self.assertRaises(servicios.HorarioNoDisponible) as cm:
            recurrentes.validar_regla(otra, ahora=AHORA, es_nueva=True)
        self.assertIn("Escuela", str(cm.exception))

    def test_una_regla_no_choca_consigo_misma_al_editarla(self):
        r = self.regla()
        recurrentes.validar_regla(r, ahora=AHORA)  # no lanza

    def test_valida_horario_dias_y_duracion(self):
        HorarioCancha.objects.filter(cancha=self.cancha, dia_semana=6).delete()  # domingo cerrado
        def nueva(**kw):
            d = dict(cancha=self.cancha, nombre="X", dias_semana=[0], hora_inicio=time(17), duracion_min=60, fecha_inicio=LUNES)
            d.update(kw)
            return ReservaRecurrente(**d)
        with self.assertRaises(servicios.FueraDeHorario):
            recurrentes.validar_regla(nueva(dias_semana=[6]), ahora=AHORA)
        with self.assertRaises(servicios.FueraDeHorario):
            recurrentes.validar_regla(nueva(hora_inicio=time(6), duracion_min=60), ahora=AHORA)
        with self.assertRaises(servicios.ReservaError):
            recurrentes.validar_regla(nueva(dias_semana=[]), ahora=AHORA)
        with self.assertRaises(servicios.InicioInvalido):
            recurrentes.validar_regla(nueva(hora_inicio=time(17, 15)), ahora=AHORA)
        with self.assertRaises(servicios.DuracionInvalida):
            recurrentes.validar_regla(nueva(duracion_min=45), ahora=AHORA)
        with self.assertRaises(servicios.ReservaError):
            recurrentes.validar_regla(nueva(fecha_fin=LUNES - timedelta(days=1)), ahora=AHORA)
        with self.assertRaises(servicios.InicioPasado):
            recurrentes.validar_regla(nueva(fecha_inicio=date(2026, 11, 1)), ahora=AHORA, es_nueva=True)

    def test_duracion_puede_superar_el_maximo_de_la_cancha(self):
        # La escuela puede usar 3 horas aunque la web solo deje reservar hasta el máximo de la cancha.
        self.cancha.duracion_maxima = 120
        self.cancha.save()
        r = ReservaRecurrente(cancha=self.cancha, nombre="Escuela", dias_semana=[0], hora_inicio=time(14), duracion_min=180, fecha_inicio=LUNES)
        recurrentes.validar_regla(r, ahora=AHORA, es_nueva=True)


class ApiRecurrentesTests(Base):
    def setUp(self):
        super().setUp()
        self.api = APIClient()
        self.api.force_authenticate(get_user_model().objects.create_user("admin", password="x", is_staff=True))
        self.lunes = date(2099, 1, 5)
        while self.lunes.weekday() != 0:
            self.lunes += timedelta(days=1)
        self.datos = {
            "cancha": self.cancha.id, "nombre": "Escuela de niños", "dias_semana": [0, 2], "hora_inicio": "15:00",
            "duracion_min": 120, "fecha_inicio": self.lunes.isoformat(),
        }

    def test_crear_sin_monto_ni_fecha_fin(self):
        r = self.api.post("/api/recurrentes/", self.datos, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        j = r.json()
        self.assertIsNone(j["monto"])
        self.assertIsNone(j["fecha_fin"])
        self.assertEqual((j["cancha_nombre"], j["dias_semana"]), ("F7", [0, 2]))

    def test_crear_con_monto(self):
        r = self.api.post("/api/recurrentes/", {**self.datos, "monto": "250.00", "responsable": "Don Pedro"}, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["monto"], "250.00")
        self.assertEqual(self.api.post("/api/recurrentes/", {**self.datos, "nombre": "Z", "monto": "-1"}, format="json").status_code, 400)

    def test_bloquea_la_disponibilidad_publica_y_aparece_en_el_calendario(self):
        self.api.post("/api/recurrentes/", self.datos, format="json")
        pub = APIClient().get(f"/api/public/canchas/{self.cancha.id}/disponibilidad/", {"fecha": self.lunes.isoformat(), "duracion": 60}).json()
        libre = {h["inicio"][11:16]: h["disponible"] for h in pub["horarios"]}
        self.assertFalse(libre["15:00"] or libre["16:00"])
        self.assertTrue(libre["17:00"])
        cal = self.api.get("/api/calendario/", {"fecha": self.lunes.isoformat()}).json()
        fila = next(c for c in cal["canchas"] if c["cancha"]["id"] == self.cancha.id)
        self.assertEqual(len(fila["recurrentes"]), 1)
        self.assertEqual(fila["recurrentes"][0]["nombre"], "Escuela de niños")
        dia_libre = self.api.get("/api/calendario/", {"fecha": (self.lunes + timedelta(days=1)).isoformat()}).json()
        self.assertEqual(next(c for c in dia_libre["canchas"] if c["cancha"]["id"] == self.cancha.id)["recurrentes"], [])

    def test_choque_devuelve_409_con_el_motivo(self):
        self.api.post("/api/reservas/manual/", {
            "cancha": self.cancha.id, "inicio": f"{self.lunes.isoformat()}T16:00:00-04:00", "duracion": 60,
            "nombre": "María", "telefono": "76543210", "origen": "whatsapp",
        }, format="json")
        r = self.api.post("/api/recurrentes/", self.datos, format="json")
        self.assertEqual(r.status_code, 409)
        self.assertIn("María", r.json()["detail"])
        self.assertEqual(ReservaRecurrente.objects.count(), 0)  # no queda guardada

    def test_editar_terminar_y_borrar(self):
        id_ = self.api.post("/api/recurrentes/", self.datos, format="json").json()["id"]
        r = self.api.patch(f"/api/recurrentes/{id_}/", {"monto": "100", "hora_inicio": "16:00"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["hora_inicio"], "16:00:00")
        fin = (self.lunes + timedelta(days=7)).isoformat()
        self.assertEqual(self.api.patch(f"/api/recurrentes/{id_}/", {"fecha_fin": fin}, format="json").status_code, 200)
        self.assertEqual(self.api.delete(f"/api/recurrentes/{id_}/").status_code, 204)

    def test_omitir_y_restaurar_por_api(self):
        id_ = self.api.post("/api/recurrentes/", self.datos, format="json").json()["id"]
        r = self.api.post(f"/api/recurrentes/{id_}/omitir/", {"fecha": self.lunes.isoformat()}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["fechas_omitidas"], [self.lunes.isoformat()])
        self.assertEqual(self.api.post(f"/api/recurrentes/{id_}/omitir/", {"fecha": (self.lunes + timedelta(days=1)).isoformat()}, format="json").status_code, 400)
        self.assertEqual(self.api.post(f"/api/recurrentes/{id_}/omitir/", {"fecha": "mal"}, format="json").status_code, 400)
        r = self.api.post(f"/api/recurrentes/{id_}/restaurar/", {"fecha": self.lunes.isoformat()}, format="json")
        self.assertEqual(r.json()["fechas_omitidas"], [])

    def test_solo_administradores(self):
        self.assertEqual(APIClient().get("/api/recurrentes/").status_code, 401)
        no_staff = APIClient()
        no_staff.force_authenticate(get_user_model().objects.create_user("x", password="x"))
        self.assertEqual(no_staff.post("/api/recurrentes/", self.datos, format="json").status_code, 403)
