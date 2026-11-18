import json
from unittest import mock

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient

from escuela.models import Alumno, Categoria, PagoEscuela, Tarifa

from . import proveedores

CLAVES = {"GEMINI_API_KEY": "g-test", "GROQ_API_KEY": "q-test"}


def respuesta(texto=None, llamadas=None):
    msg = {"role": "assistant", "content": texto}
    if llamadas:
        msg["tool_calls"] = [{"id": f"c{i}", "type": "function", "function": {"name": n, "arguments": json.dumps(a)}}
                             for i, (n, a) in enumerate(llamadas)]
    return msg


class Base(TestCase):
    def setUp(self):
        self.c = APIClient()
        self.user = get_user_model().objects.create_user("admin", password="x", is_staff=True)
        self.c.force_authenticate(self.user)
        p = mock.patch.dict("os.environ", CLAVES)
        p.start()
        self.addCleanup(p.stop)

    def chat(self, *respuestas, texto="hola"):
        with mock.patch.object(proveedores, "_llamar", side_effect=[(r if isinstance(r, Exception) else r) for r in respuestas]) as m:
            r = self.c.post("/api/asistente/chat/", {"mensajes": [{"role": "user", "content": texto}]}, format="json")
        return r, m


class ChatTests(Base):
    def test_requiere_administrador(self):
        r = APIClient().post("/api/asistente/chat/", {"mensajes": [{"role": "user", "content": "hola"}]}, format="json")
        self.assertIn(r.status_code, (401, 403))

    def test_respuesta_simple(self):
        r, m = self.chat(respuesta("Hola, ¿en qué te ayudo?"))
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["respuesta"], "Hola, ¿en qué te ayudo?")
        self.assertEqual(r.json()["proveedor"], "Gemini")
        # el sistema y las herramientas viajan en la petición
        mensajes = m.call_args.args[1]
        self.assertEqual(mensajes[0]["role"], "system")

    def test_usa_herramienta_de_lectura_con_datos_reales(self):
        sub = Categoria.objects.create(nombre="Sub-10", edad_min=8, edad_max=10)
        Alumno.objects.create(nombres="Luis", fecha_nacimiento="2016-01-01", categoria=sub, tutor_nombre="Ana", tutor_telefono="71234567")
        r, m = self.chat(respuesta(llamadas=[("listar_alumnos", {"categoria": "Sub-10"})]), respuesta("Hay 1 alumno."))
        self.assertEqual(r.json()["respuesta"], "Hay 1 alumno.")
        enviado = m.call_args_list[1].args[1]
        herramienta = next(x for x in enviado if x["role"] == "tool")
        self.assertIn("Luis", herramienta["content"])

    def test_error_de_herramienta_vuelve_al_modelo_sin_romper(self):
        r, m = self.chat(respuesta(llamadas=[("listar_alumnos", {"categoria": "Inexistente"})]), respuesta("No existe esa categoría."))
        self.assertEqual(r.status_code, 200)
        tool = next(x for x in m.call_args_list[1].args[1] if x["role"] == "tool")
        self.assertIn("error", tool["content"])

    def test_herramienta_desconocida_no_ejecuta_nada(self):
        r, m = self.chat(respuesta(llamadas=[("borrar_todo", {})]), respuesta("No puedo."))
        self.assertEqual(r.status_code, 200)

    def test_la_escritura_solo_se_propone(self):
        sub = Categoria.objects.create(nombre="Sub-10", edad_min=8, edad_max=10)
        a = Alumno.objects.create(nombres="Luis", fecha_nacimiento="2016-01-01", categoria=sub, tutor_nombre="Ana", tutor_telefono="71234567")
        Tarifa.objects.create(modalidad="mensual", monto=100)
        r, _ = self.chat(respuesta(llamadas=[("registrar_pago_escuela", {"alumno_id": a.pk, "modalidad": "mensual"})]), respuesta("Listo, propuse el pago."))
        j = r.json()
        self.assertEqual(len(j["propuestas"]), 1)
        self.assertIn("Luis", j["propuestas"][0]["descripcion"])
        self.assertEqual(PagoEscuela.objects.count(), 0)  # todavía nada guardado

    def test_confirmar_aplica_la_accion(self):
        sub = Categoria.objects.create(nombre="Sub-10", edad_min=8, edad_max=10)
        a = Alumno.objects.create(nombres="Luis", fecha_nacimiento="2016-01-01", categoria=sub, tutor_nombre="Ana", tutor_telefono="71234567")
        Tarifa.objects.create(modalidad="mensual", monto=100)
        r, _ = self.chat(respuesta(llamadas=[("registrar_pago_escuela", {"alumno_id": a.pk, "modalidad": "mensual"})]), respuesta("ok"))
        token = r.json()["propuestas"][0]["token"]
        r2 = self.c.post("/api/asistente/confirmar/", {"token": token}, format="json")
        self.assertEqual(r2.status_code, 200, r2.content)
        self.assertEqual(PagoEscuela.objects.get().registrado_por, "admin")

    def test_confirmar_rechaza_tokens_falsos_o_de_otro_usuario(self):
        self.assertEqual(self.c.post("/api/asistente/confirmar/", {"token": "falso"}, format="json").status_code, 400)
        otro = APIClient()
        otro.force_authenticate(get_user_model().objects.create_user("otro", password="x", is_staff=True))
        sub = Categoria.objects.create(nombre="S", edad_min=1, edad_max=2)
        r, _ = self.chat(respuesta(llamadas=[("cambiar_categoria_alumno", {"alumno_id": 1, "categoria_id": sub.pk})]), respuesta("ok"))
        self.assertEqual(otro.post("/api/asistente/confirmar/", {"token": r.json()["propuestas"][0]["token"]}, format="json").status_code, 403)

    def test_confirmar_muestra_errores_de_validacion(self):
        r, _ = self.chat(respuesta(llamadas=[("crear_alumno", {"nombres": "X", "fecha_nacimiento": "2999-01-01", "tutor_nombre": "Y", "tutor_telefono": "71234567"})]), respuesta("ok"))
        r2 = self.c.post("/api/asistente/confirmar/", {"token": r.json()["propuestas"][0]["token"]}, format="json")
        self.assertEqual(r2.status_code, 400)
        self.assertIn("fecha_nacimiento", r2.json()["detail"])

    def test_si_gemini_falla_usa_groq(self):
        usados = []

        def falso(clave, mensajes, herramientas):
            usados.append(clave)
            if clave == "gemini":
                raise proveedores.ErrorProveedor("cuota")
            return respuesta("Respondí con Groq")

        with mock.patch.object(proveedores, "_llamar", side_effect=falso):
            r = self.c.post("/api/asistente/chat/", {"mensajes": [{"role": "user", "content": "hola"}]}, format="json")
        self.assertEqual(usados, ["gemini", "groq"])
        self.assertEqual(r.json()["proveedor"], "Groq")

    def test_si_todos_fallan_da_un_mensaje_claro(self):
        with mock.patch.object(proveedores, "_llamar", side_effect=proveedores.ErrorProveedor("x")):
            r = self.c.post("/api/asistente/chat/", {"mensajes": [{"role": "user", "content": "hola"}]}, format="json")
        self.assertEqual(r.status_code, 503)

    def test_sin_claves(self):
        with mock.patch.dict("os.environ", {"GEMINI_API_KEY": "", "GROQ_API_KEY": ""}):
            r = self.c.post("/api/asistente/chat/", {"mensajes": [{"role": "user", "content": "hola"}]}, format="json")
            self.assertEqual(r.status_code, 503)
            self.assertIn("clave", r.json()["detail"])
            self.assertFalse(self.c.get("/api/asistente/estado/").json()["disponible"])

    def test_valida_la_entrada(self):
        for cuerpo in ({}, {"mensajes": []}, {"mensajes": [{"role": "system", "content": "x"}]},
                       {"mensajes": [{"role": "user", "content": "x" * 5000}]}, {"mensajes": [{"role": "assistant", "content": "x"}]}):
            r = self.c.post("/api/asistente/chat/", cuerpo, format="json")
            self.assertEqual(r.status_code, 400, cuerpo)

    def test_se_puede_elegir_el_proveedor(self):
        usados = []

        def falso(clave, mensajes, herramientas):
            usados.append(clave)
            return respuesta("ok")

        with mock.patch.object(proveedores, "_llamar", side_effect=falso):
            r = self.c.post("/api/asistente/chat/", {"proveedor": "groq", "mensajes": [{"role": "user", "content": "hola"}]}, format="json")
        self.assertEqual((usados, r.json()["proveedor"]), (["groq"], "Groq"))

    def test_proveedor_elegido_sin_clave_no_cae_en_el_otro(self):
        with mock.patch.dict("os.environ", {"GROQ_API_KEY": ""}), mock.patch.object(proveedores, "_llamar") as m:
            r = self.c.post("/api/asistente/chat/", {"proveedor": "groq", "mensajes": [{"role": "user", "content": "hola"}]}, format="json")
        self.assertEqual(r.status_code, 503)
        self.assertFalse(m.called)

    def test_el_error_explica_que_fallo(self):
        with mock.patch.object(proveedores, "_llamar", side_effect=proveedores.ErrorProveedor("Gemini respondió con error 429: cuota")):
            r = self.c.post("/api/asistente/chat/", {"mensajes": [{"role": "user", "content": "hola"}]}, format="json")
        self.assertIn("429", r.json()["detail"])

    def test_esquemas_de_herramientas_compatibles_con_gemini(self):
        from . import herramientas as h

        for d in h.DEFINICIONES:
            par = d["function"].get("parameters")
            if par is not None:
                self.assertTrue(par["properties"], d["function"]["name"])
                self.assertNotEqual(par.get("required"), [], d["function"]["name"])

    def test_estado_lista_los_proveedores_con_clave(self):
        with mock.patch.dict("os.environ", {"GEMINI_API_KEY": "x", "GROQ_API_KEY": ""}):
            self.assertEqual(self.c.get("/api/asistente/estado/").json()["proveedores"], [{"id": "gemini", "nombre": "Gemini"}])

    def test_prioriza_el_proveedor_configurado(self):
        with mock.patch.dict("os.environ", {"ASISTENTE_PROVEEDOR_PRINCIPAL": "groq"}):
            self.assertEqual(proveedores.disponibles(), ["groq", "gemini"])

    def test_la_clave_nunca_aparece_en_respuestas(self):
        r, _ = self.chat(respuesta("hola"))
        self.assertNotIn("g-test", r.content.decode())
        self.assertNotIn("q-test", r.content.decode())

    def test_actualizar_aviso(self):
        r, _ = self.chat(respuesta(llamadas=[("actualizar_aviso_sitio", {"texto": "Feriado: abrimos a las 10", "activo": True, "tipo": "alerta"})]), respuesta("ok"))
        self.c.post("/api/asistente/confirmar/", {"token": r.json()["propuestas"][0]["token"]}, format="json")
        publico = APIClient().get("/api/public/complejo/").json()
        self.assertEqual(publico["aviso"], {"tipo": "alerta", "texto": "Feriado: abrimos a las 10"})


class ModeloAutomaticoTests(TestCase):
    def setUp(self):
        proveedores._modelo_detectado.clear()
        self.addCleanup(proveedores._modelo_detectado.clear)

    def test_gemini_elige_el_flash_estable_mas_nuevo(self):
        ids = ["models/gemini-2.5-flash", "models/gemini-3.8-flash", "models/gemini-3.8-flash-lite",
               "models/gemini-4.0-pro-preview", "models/gemini-3.8-flash-image", "models/text-embedding-004"]
        self.assertEqual(proveedores.elegir_modelo("gemini", ids), "gemini-3.8-flash")

    def test_groq_ignora_modelos_de_audio_y_prefiere_los_potentes(self):
        self.assertEqual(proveedores.elegir_modelo("groq", ["whisper-large-v3", "llama-3.1-8b-instant", "openai/gpt-oss-120b"]), "openai/gpt-oss-120b")
        self.assertEqual(proveedores.elegir_modelo("groq", ["whisper-large-v3", "llama-3.1-8b-instant", "meta-llama/llama-guard-4"]), "llama-3.1-8b-instant")

    def test_si_el_modelo_fue_retirado_busca_otro_y_reintenta(self):
        import io
        import urllib.error

        usados = []

        def enviar(clave, modelo, mensajes, herramientas):
            usados.append(modelo)
            if modelo == "viejo":
                raise urllib.error.HTTPError("u", 404, "no", {}, io.BytesIO(b'{"error":{"message":"no existe"}}'))
            return {"choices": [{"message": {"role": "assistant", "content": "hola"}}]}

        proveedores._modelo_detectado["groq"] = ("viejo", 9e12)
        with mock.patch.dict("os.environ", {"GROQ_API_KEY": "k", "GROQ_MODEL": ""}), \
                mock.patch.object(proveedores, "_enviar", side_effect=enviar), \
                mock.patch.object(proveedores, "_listar_modelos", return_value=["openai/gpt-oss-120b"]):
            msg = proveedores._llamar("groq", [{"role": "user", "content": "x"}], None)
        self.assertEqual(usados, ["viejo", "openai/gpt-oss-120b"])
        self.assertEqual(msg["content"], "hola")

    def test_un_modelo_forzado_por_variable_no_se_cambia(self):
        with mock.patch.dict("os.environ", {"GEMINI_MODEL": "mi-modelo"}):
            self.assertEqual(proveedores.modelo_para("gemini"), "mi-modelo")

    def test_si_no_se_puede_listar_usa_el_respaldo(self):
        with mock.patch.dict("os.environ", {"GROQ_API_KEY": "k", "GROQ_MODEL": ""}), mock.patch.object(proveedores, "_listar_modelos", side_effect=OSError):
            self.assertEqual(proveedores.modelo_para("groq"), proveedores.PROVEEDORES["groq"]["modelo_respaldo"])


class HistorialTests(Base):
    def otro(self):
        c = APIClient()
        c.force_authenticate(get_user_model().objects.create_user("contador", password="x", is_staff=True))
        return c

    def test_el_chat_se_guarda_y_se_puede_continuar(self):
        r, _ = self.chat(respuesta("Hola"), texto="¿Cómo va el día de hoy en las canchas?")
        cid = r.json()["conversacion"]["id"]
        self.assertTrue(r.json()["conversacion"]["titulo"].startswith("¿Cómo va el día"))
        with mock.patch.object(proveedores, "_llamar", side_effect=[respuesta("Segunda")]):
            self.c.post("/api/asistente/chat/", {"conversacion": cid, "mensajes": [
                {"role": "user", "content": "uno"}, {"role": "assistant", "content": "Hola"}, {"role": "user", "content": "dos"}]}, format="json")
        d = self.c.get(f"/api/asistente/conversaciones/{cid}/").json()
        self.assertEqual([(m["role"], m["content"]) for m in d["mensajes"]],
                         [("user", "¿Cómo va el día de hoy en las canchas?"), ("assistant", "Hola"), ("user", "dos"), ("assistant", "Segunda")])
        self.assertEqual(len(self.c.get("/api/asistente/conversaciones/").json()), 1)

    def test_si_la_ia_falla_no_se_guarda_nada(self):
        with mock.patch.object(proveedores, "_llamar", side_effect=proveedores.ErrorProveedor("x")):
            self.c.post("/api/asistente/chat/", {"mensajes": [{"role": "user", "content": "hola"}]}, format="json")
        self.assertEqual(self.c.get("/api/asistente/conversaciones/").json(), [])

    def test_cada_usuario_ve_solo_sus_chats(self):
        r, _ = self.chat(respuesta("Hola"))
        cid = r.json()["conversacion"]["id"]
        o = self.otro()
        self.assertEqual(o.get("/api/asistente/conversaciones/").json(), [])
        self.assertEqual(o.get(f"/api/asistente/conversaciones/{cid}/").status_code, 404)
        self.assertEqual(o.delete(f"/api/asistente/conversaciones/{cid}/").status_code, 404)
        self.assertEqual(o.patch(f"/api/asistente/conversaciones/{cid}/", {"titulo": "x"}, format="json").status_code, 404)
        with mock.patch.object(proveedores, "_llamar") as m:
            res = o.post("/api/asistente/chat/", {"conversacion": cid, "mensajes": [{"role": "user", "content": "x"}]}, format="json")
        self.assertEqual(res.status_code, 404)
        self.assertFalse(m.called)

    def test_renombrar_y_eliminar(self):
        cid = self.chat(respuesta("Hola"))[0].json()["conversacion"]["id"]
        r = self.c.patch(f"/api/asistente/conversaciones/{cid}/", {"titulo": "Rutina Sub-10"}, format="json")
        self.assertEqual(r.json()["titulo"], "Rutina Sub-10")
        self.assertEqual(self.c.patch(f"/api/asistente/conversaciones/{cid}/", {"titulo": "  "}, format="json").status_code, 400)
        self.assertEqual(self.c.delete(f"/api/asistente/conversaciones/{cid}/").status_code, 204)
        self.assertEqual(self.c.get(f"/api/asistente/conversaciones/{cid}/").status_code, 404)

    def test_borrar_todos_solo_borra_los_propios(self):
        self.chat(respuesta("Hola"))
        o = self.otro()
        with mock.patch.object(proveedores, "_llamar", side_effect=[respuesta("Hola")]):
            o.post("/api/asistente/chat/", {"mensajes": [{"role": "user", "content": "x"}]}, format="json")
        self.assertEqual(self.c.delete("/api/asistente/conversaciones/").status_code, 204)
        self.assertEqual(self.c.get("/api/asistente/conversaciones/").json(), [])
        self.assertEqual(len(o.get("/api/asistente/conversaciones/").json()), 1)

    def test_buscar_en_titulos_y_mensajes(self):
        self.chat(respuesta("Aquí va la rutina de calentamiento"), texto="Dame algo para el entrenador")
        self.chat(respuesta("Hay 3 reservas"), texto="Reservas de hoy")
        self.assertEqual(len(self.c.get("/api/asistente/conversaciones/?q=calentamiento").json()), 1)
        self.assertEqual(len(self.c.get("/api/asistente/conversaciones/?q=reservas").json()), 1)
        self.assertEqual(len(self.c.get("/api/asistente/conversaciones/?q=zzz").json()), 0)

    def test_los_chats_viejos_se_borran_solos(self):
        from datetime import timedelta
        from django.utils import timezone
        from .models import Conversacion

        cid = self.chat(respuesta("Hola"))[0].json()["conversacion"]["id"]
        Conversacion.objects.filter(pk=cid).update(actualizada=timezone.now() - timedelta(days=100))
        self.assertEqual(self.c.get("/api/asistente/conversaciones/").json(), [])
        self.assertFalse(Conversacion.objects.filter(pk=cid).exists())

    def test_la_retencion_se_puede_desactivar(self):
        from datetime import timedelta
        from django.utils import timezone
        from .models import Conversacion

        cid = self.chat(respuesta("Hola"))[0].json()["conversacion"]["id"]
        Conversacion.objects.filter(pk=cid).update(actualizada=timezone.now() - timedelta(days=500))
        with mock.patch.dict("os.environ", {"ASISTENTE_RETENCION_DIAS": "0"}):
            self.assertEqual(len(self.c.get("/api/asistente/conversaciones/").json()), 1)

    def test_el_estado_de_las_propuestas_queda_guardado(self):
        from escuela.models import Categoria, Alumno, Tarifa

        sub = Categoria.objects.create(nombre="Sub-10", edad_min=8, edad_max=10)
        a = Alumno.objects.create(nombres="Luis", fecha_nacimiento="2016-01-01", categoria=sub, tutor_nombre="Ana", tutor_telefono="71234567")
        Tarifa.objects.create(modalidad="mensual", monto=100)
        r, _ = self.chat(respuesta(llamadas=[("registrar_pago_escuela", {"alumno_id": a.pk, "modalidad": "mensual"})]), respuesta("ok"))
        j = r.json()
        self.c.post("/api/asistente/confirmar/", {"token": j["propuestas"][0]["token"], "mensaje": j["mensaje"], "indice": 0}, format="json")
        d = self.c.get(f"/api/asistente/conversaciones/{j['conversacion']['id']}/").json()
        p = d["mensajes"][-1]["propuestas"][0]
        self.assertEqual(p["estado"], "aplicada")
        self.assertIn("Pago registrado", p["resultado"])

    def test_descartar_propuesta(self):
        from escuela.models import Categoria

        sub = Categoria.objects.create(nombre="S", edad_min=1, edad_max=2)
        r, _ = self.chat(respuesta(llamadas=[("cambiar_categoria_alumno", {"alumno_id": 1, "categoria_id": sub.pk})]), respuesta("ok"))
        j = r.json()
        self.assertEqual(self.c.post("/api/asistente/descartar/", {"mensaje": j["mensaje"], "indice": 0}, format="json").status_code, 200)
        d = self.c.get(f"/api/asistente/conversaciones/{j['conversacion']['id']}/").json()
        self.assertEqual(d["mensajes"][-1]["propuestas"][0]["estado"], "descartada")
        # otro usuario no puede tocarla
        self.assertEqual(self.otro().post("/api/asistente/descartar/", {"mensaje": j["mensaje"], "indice": 0}, format="json").status_code, 404)
