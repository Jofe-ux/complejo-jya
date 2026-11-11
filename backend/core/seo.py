"""robots.txt y sitemap.xml para los buscadores (Google, Bing…)."""
from xml.sax.saxutils import escape

from django.conf import settings
from django.http import HttpResponse
from django.utils import timezone
from django.views.decorators.cache import cache_control
from django.views.decorators.http import require_GET

from contenido.models import FotoGaleria, Pagina


@require_GET
@cache_control(max_age=3600)
def robots(request):
    lineas = [
        "User-agent: *",
        "Disallow: /admin",
        "Disallow: /api/",
        "Disallow: /mi-reserva",
        "Allow: /",
        f"Sitemap: {settings.SITE_URL}/sitemap.xml",
        "",
    ]
    return HttpResponse("\n".join(lineas), content_type="text/plain; charset=utf-8")


@require_GET
@cache_control(max_age=3600)
def sitemap(request):
    """Páginas públicas del sitio: las fijas y las páginas editables visibles."""
    base = settings.SITE_URL
    hoy = timezone.localdate().isoformat()
    urls = [("/", hoy, "1.0"), ("/canchas", hoy, "0.9"), ("/reservar", hoy, "0.9"), ("/promociones", hoy, "0.7"), ("/resenas", hoy, "0.5")]
    if FotoGaleria.objects.filter(visible=True).exists():
        urls.append(("/galeria", hoy, "0.5"))
    for p in Pagina.objects.filter(visible=True):
        urls.append((f"/p/{p.slug}", timezone.localtime(p.actualizado).date().isoformat(), "0.6"))
    filas = "".join(
        f"<url><loc>{escape(base + ruta)}</loc><lastmod>{mod}</lastmod><priority>{prio}</priority></url>"
        for ruta, mod, prio in urls
    )
    xml = f'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">{filas}</urlset>'
    return HttpResponse(xml, content_type="application/xml; charset=utf-8")
