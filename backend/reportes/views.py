from datetime import date, timedelta

from django.http import HttpResponse
from django.utils import timezone
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import servicios


def _periodo(request):
    p = request.query_params
    hoy = timezone.localdate()
    try:
        hasta = date.fromisoformat(p["hasta"]) if p.get("hasta") else hoy
        desde = date.fromisoformat(p["desde"]) if p.get("desde") else hasta - timedelta(days=29)
    except ValueError:
        raise servicios.RangoInvalido("Usa fechas con el formato AAAA-MM-DD.")
    return desde, hasta


@api_view(["GET"])
def reporte(request):
    try:
        desde, hasta = _periodo(request)
        return Response(servicios.publico(servicios.calcular(desde, hasta)))
    except servicios.RangoInvalido as exc:
        return Response({"detail": str(exc)}, status=400)


@api_view(["GET"])
def reporte_excel(request):
    try:
        desde, hasta = _periodo(request)
        contenido = servicios.exportar_xlsx(servicios.calcular(desde, hasta))
    except servicios.RangoInvalido as exc:
        return Response({"detail": str(exc)}, status=400)
    resp = HttpResponse(contenido, content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
    resp["Content-Disposition"] = f'attachment; filename="reporte_{desde}_{hasta}.xlsx"'
    return resp
