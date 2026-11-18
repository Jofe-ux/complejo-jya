from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from canchas.views import BloqueoViewSet, CanchaViewSet, HorarioViewSet, TarifaViewSet
from clientes.views import ClienteViewSet
from core.seguridad import LoginView
from core.seo import robots, sitemap
from core.identidad import apple_touch, favicon, icono_192, icono_512, manifest, og_image
from core.perfil import cambiar_password, me
from core.views import ConfiguracionView, RefrescarToken, ping
from pagos.views import MetodoPagoViewSet
from promociones.views import PromocionViewSet
from resenas.views import ResenaViewSet
from contenido.views import FotoViewSet, PaginaViewSet, galeria_publica, pagina_publica, paginas_publicas
from asistente.views import (
    chat as asistente_chat, confirmar as asistente_confirmar, conversacion as asistente_conversacion,
    conversaciones as asistente_conversaciones, descartar as asistente_descartar, estado as asistente_estado,
)
from escuela.views import (
    AlumnoViewSet, CategoriaViewSet, ConfiguracionEscuelaView, PagoViewSet, TarifaViewSet as TarifaEscuelaViewSet, escuela_publica,
    resumen as resumen_escuela,
)
from reportes.views import reporte, reporte_excel
from reservas.views_admin import ReservaViewSet, caja, calendario, resumen
from reservas.views_recurrentes import ReservaRecurrenteViewSet

router = DefaultRouter()
router.register("canchas", CanchaViewSet, basename="cancha")
router.register("recurrentes", ReservaRecurrenteViewSet, basename="recurrente")
router.register("horarios", HorarioViewSet, basename="horario")
router.register("tarifas", TarifaViewSet, basename="tarifa")
router.register("bloqueos", BloqueoViewSet, basename="bloqueo")
router.register("clientes", ClienteViewSet, basename="cliente")
router.register("reservas", ReservaViewSet, basename="reserva")
router.register("metodos-pago", MetodoPagoViewSet, basename="metodo-pago")
router.register("promociones", PromocionViewSet, basename="promocion")
router.register("resenas", ResenaViewSet, basename="resena")
router.register("paginas", PaginaViewSet, basename="pagina")
router.register("galeria", FotoViewSet, basename="foto")
router.register("escuela/categorias", CategoriaViewSet, basename="escuela-categoria")
router.register("escuela/alumnos", AlumnoViewSet, basename="escuela-alumno")
router.register("escuela/tarifas", TarifaEscuelaViewSet, basename="escuela-tarifa")
router.register("escuela/pagos", PagoViewSet, basename="escuela-pago")

urlpatterns = [
    path("favicon.ico", favicon, name="favicon"),
    path("icon-192.png", icono_192, name="icono-192"),
    path("icon-512.png", icono_512, name="icono-512"),
    path("apple-touch-icon.png", apple_touch, name="apple-touch-icon"),
    path("og-image.png", og_image, name="og-image"),
    path("site.webmanifest", manifest, name="manifest"),
    path("robots.txt", robots, name="robots"),
    path("sitemap.xml", sitemap, name="sitemap"),
    path("api/health/", include("core.urls")),
    path("api/ping/", ping, name="ping"),
    path("api/public/", include("reservas.urls")),
    path("api/auth/login/", LoginView.as_view(), name="token_obtain_pair"),
    path("api/auth/refresh/", RefrescarToken.as_view(), name="token_refresh"),
    path("api/auth/me/", me, name="me"),
    path("api/auth/password/", cambiar_password, name="cambiar-password"),
    path("api/configuracion/", ConfiguracionView.as_view(), name="configuracion"),
    path("api/calendario/", calendario, name="calendario"),
    path("api/resumen/", resumen, name="resumen"),
    path("api/caja/", caja, name="caja"),
    path("api/reportes/", reporte, name="reporte"),
    path("api/reportes/excel/", reporte_excel, name="reporte-excel"),
    path("api/public/paginas/", paginas_publicas, name="publico-paginas"),
    path("api/public/paginas/<slug:slug>/", pagina_publica, name="publico-pagina"),
    path("api/asistente/estado/", asistente_estado, name="asistente-estado"),
    path("api/asistente/chat/", asistente_chat, name="asistente-chat"),
    path("api/asistente/confirmar/", asistente_confirmar, name="asistente-confirmar"),
    path("api/asistente/descartar/", asistente_descartar, name="asistente-descartar"),
    path("api/asistente/conversaciones/", asistente_conversaciones, name="asistente-conversaciones"),
    path("api/asistente/conversaciones/<int:pk>/", asistente_conversacion, name="asistente-conversacion"),
    path("api/escuela/configuracion/", ConfiguracionEscuelaView.as_view(), name="escuela-configuracion"),
    path("api/escuela/resumen/", resumen_escuela, name="escuela-resumen"),
    path("api/public/escuela/", escuela_publica, name="publico-escuela"),
    path("api/public/galeria/", galeria_publica, name="publico-galeria"),
    path("api/", include(router.urls)),
]

# Panel de Django: solo respaldo y solo si se activa (por defecto, únicamente en desarrollo).
if settings.ENABLE_DJANGO_ADMIN:
    urlpatterns.append(path("django-admin/", admin.site.urls))

# En desarrollo Django sirve las imágenes subidas; en producción lo hace nginx.
if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
