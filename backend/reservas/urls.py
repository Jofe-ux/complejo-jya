from django.urls import path

from . import views, views_publico

urlpatterns = [
    path("canchas/", views.canchas_publicas, name="publico-canchas"),
    path("canchas/<int:pk>/disponibilidad/", views.disponibilidad_publica, name="publico-disponibilidad"),
    path("canchas/<int:pk>/cotizar/", views.cotizar_publico, name="publico-cotizar"),
    path("canchas/<int:pk>/whatsapp/", views_publico.whatsapp_sin_adelanto, name="publico-whatsapp"),
    path("complejo/", views_publico.complejo_publico, name="publico-complejo"),
    path("resenas/", views_publico.resenas_publicas, name="publico-resenas"),
    path("reservas/horarios/", views_publico.horarios_reprogramar, name="publico-horarios-reprogramar"),
    path("promociones/", views_publico.promociones_publicas, name="publico-promociones"),
    path("metodos-pago/", views_publico.metodos_pago_publicos, name="publico-metodos-pago"),
    path("reservas/", views_publico.crear_reserva_web, name="publico-reservar"),
    path("reservas/consultar/", views_publico.consultar_reserva, name="publico-consultar"),
    path("reservas/reportar-pago/", views_publico.reportar_pago, name="publico-reportar-pago"),
    path("reservas/cancelar/", views_publico.cancelar_reserva, name="publico-cancelar"),
    path("reservas/reprogramar/", views_publico.reprogramar_reserva, name="publico-reprogramar"),
]
