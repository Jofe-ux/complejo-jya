from datetime import date

from django.db.models import Count, Max, Q, Sum
from rest_framework import viewsets
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Alumno, Categoria, ConfiguracionEscuela, PagoEscuela, Tarifa
from .serializers import (
    AlumnoSerializer, CategoriaSerializer, ConfiguracionEscuelaSerializer, PagoSerializer, TarifaSerializer,
)


class CategoriaViewSet(viewsets.ModelViewSet):
    serializer_class = CategoriaSerializer
    pagination_class = None

    def get_queryset(self):
        return Categoria.objects.annotate(n_alumnos=Count("alumnos", filter=Q(alumnos__activo=True))).order_by("orden", "edad_min", "nombre")


def alumnos_filtrados(params, qs=None):
    """Filtros compartidos por el panel y por el asistente: categoria=<id|sin>, q=, activo=, pago=."""
    qs = qs if qs is not None else Alumno.objects.all()
    qs = qs.select_related("categoria").annotate(pagado_hasta=Max("pagos__hasta"))
    cat = params.get("categoria")
    if cat == "sin":
        qs = qs.filter(categoria__isnull=True)
    elif cat:
        qs = qs.filter(categoria_id=cat)
    q = (params.get("q") or "").strip()
    if q:
        qs = qs.filter(
            Q(nombres__icontains=q) | Q(apellidos__icontains=q) | Q(tutor_nombre__icontains=q) | Q(tutor_telefono__icontains=q)
        )
    activo = params.get("activo", "1")
    if activo in ("1", "0"):
        qs = qs.filter(activo=activo == "1")
    pago = params.get("pago")
    hoy = date.today()
    if pago == "al_dia":
        qs = qs.filter(pagado_hasta__gte=hoy)
    elif pago == "vencido":
        qs = qs.filter(pagado_hasta__lt=hoy)
    elif pago == "sin_pagos":
        qs = qs.filter(pagado_hasta__isnull=True)
    return qs


class AlumnoViewSet(viewsets.ModelViewSet):
    serializer_class = AlumnoSerializer
    pagination_class = None

    def get_queryset(self):
        if self.action == "list":
            return alumnos_filtrados(self.request.query_params)
        return Alumno.objects.select_related("categoria").annotate(pagado_hasta=Max("pagos__hasta"))


class TarifaViewSet(viewsets.ModelViewSet):
    queryset = Tarifa.objects.select_related("categoria")
    serializer_class = TarifaSerializer
    pagination_class = None


class PagoViewSet(viewsets.ModelViewSet):
    serializer_class = PagoSerializer
    pagination_class = None
    http_method_names = ["get", "post", "delete", "head", "options"]

    def get_queryset(self):
        qs = PagoEscuela.objects.select_related("alumno", "alumno__categoria")
        p = self.request.query_params
        if p.get("alumno"):
            qs = qs.filter(alumno_id=p["alumno"])
        if p.get("mes"):  # AAAA-MM
            try:
                anio, mes = (int(x) for x in p["mes"].split("-"))
                qs = qs.filter(fecha_pago__year=anio, fecha_pago__month=mes)
            except ValueError:
                pass
        if p.get("modalidad"):
            qs = qs.filter(modalidad=p["modalidad"])
        return qs

    def perform_create(self, serializer):
        u = self.request.user
        serializer.save(registrado_por=u.get_full_name() or u.get_username())


class ConfiguracionEscuelaView(APIView):
    def get(self, request):
        return Response(ConfiguracionEscuelaSerializer(ConfiguracionEscuela.obtener()).data)

    def patch(self, request):
        ser = ConfiguracionEscuelaSerializer(ConfiguracionEscuela.obtener(), data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


def resumen_escuela() -> dict:
    hoy = date.today()
    alumnos = alumnos_filtrados({"activo": "1"})
    por_categoria = list(
        Categoria.objects.annotate(n=Count("alumnos", filter=Q(alumnos__activo=True))).order_by("orden", "edad_min", "nombre").values("id", "nombre", "n")
    )
    ingresos = PagoEscuela.objects.filter(fecha_pago__year=hoy.year, fecha_pago__month=hoy.month)
    return {
        "alumnos_activos": alumnos.count(),
        "al_dia": alumnos.filter(pagado_hasta__gte=hoy).count(),
        "vencidos": alumnos.filter(pagado_hasta__lt=hoy).count(),
        "sin_pagos": alumnos.filter(pagado_hasta__isnull=True).count(),
        "sin_categoria": alumnos.filter(categoria__isnull=True).count(),
        "por_categoria": por_categoria,
        "ingresos_mes": str(ingresos.aggregate(t=Sum("monto"))["t"] or 0),
        "ingresos_mes_por_modalidad": {
            r["modalidad"]: str(r["t"]) for r in ingresos.values("modalidad").annotate(t=Sum("monto"))
        },
    }


@api_view(["GET"])
def resumen(request):
    return Response(resumen_escuela())


@api_view(["GET"])
@permission_classes([AllowAny])
def escuela_publica(request):
    from core.models import ConfiguracionComplejo

    c = ConfiguracionEscuela.obtener()
    if not c.activa:
        return Response({"activa": False})
    return Response({
        "activa": True, "nombre": c.nombre, "descripcion": c.descripcion, "horarios": c.horarios, "requisitos": c.requisitos,
        "moneda": ConfiguracionComplejo.obtener().moneda,
        "categorias": [
            {"nombre": x.nombre, "edad_min": x.edad_min, "edad_max": x.edad_max, "horario": x.horario,
             "entrenador": x.entrenador, "descripcion": x.descripcion}
            for x in Categoria.objects.filter(activa=True)
        ],
        "tarifas": [
            {"modalidad": t.modalidad, "modalidad_display": t.get_modalidad_display(), "monto": str(t.monto),
             "detalle": t.detalle, "categoria": t.categoria.nombre if t.categoria else None}
            for t in Tarifa.objects.filter(visible=True).select_related("categoria")
        ],
    })
