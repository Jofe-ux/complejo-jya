from datetime import date, datetime, timedelta
from decimal import Decimal

from django.db import IntegrityError
from django.db.models import Case, Count, F, Q, Sum, When
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import mixins, viewsets
from rest_framework.decorators import action, api_view
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response

from canchas.models import Bloqueo, Cancha
from clientes.models import Cliente, normalizar_telefono

from pagos import servicios as pagos_servicios
from resenas.models import Resena
from pagos.models import Pago
from pagos.serializers import PagoSerializer

from . import cambios, recurrentes, servicios
from .models import Reserva
from .serializers import (
    AprobarSerializer, CambioEstadoSerializer, CancelarSerializer, DevolverSerializer, PagoNuevoSerializer,
    RechazarSerializer, ReprogramarSerializer, ReservaManualSerializer, ReservaSerializer,
)

E = Reserva.Estado

TRANSICIONES = {
    # Confirmar se hace con "aprobar" y cancelar con "cancelar": ambas llevan la contabilidad del adelanto.
    E.CONFIRMADA: {E.COMPLETADA, E.NO_ASISTIO},
    # Corregir: las confirmadas pasan solas a «Completada» al terminar su hora; si alguien no vino, se puede ajustar.
    E.COMPLETADA: {E.NO_ASISTIO},
    E.NO_ASISTIO: {E.COMPLETADA},
}


def _iso(dt):
    return timezone.localtime(dt).isoformat()


def _dia_local(valor: str, nombre="fecha") -> date:
    try:
        return date.fromisoformat(valor)
    except (TypeError, ValueError):
        raise servicios.ReservaError(f"Usa {nombre}=AAAA-MM-DD.")


def _rango_dia(d: date):
    ini = timezone.make_aware(datetime.combine(d, datetime.min.time()))
    return ini, ini + timedelta(days=1)


class ReservaViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = ReservaSerializer
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        servicios.completar_vencidas_si_toca()
        qs = Reserva.objects.select_related("cancha", "cliente").prefetch_related("pagos", "eventos__usuario", "usos_promocion")
        p = self.request.query_params
        try:
            if p.get("desde"):
                qs = qs.filter(inicio__gte=_rango_dia(_dia_local(p["desde"], "desde"))[0])
            if p.get("hasta"):
                qs = qs.filter(inicio__lt=_rango_dia(_dia_local(p["hasta"], "hasta"))[1])
        except servicios.ReservaError:
            return qs.none()
        if p.get("cancha"):
            qs = qs.filter(cancha_id=p["cancha"])
        if p.get("cliente"):
            qs = qs.filter(cliente_id=p["cliente"])
        if p.get("estado"):
            qs = qs.filter(estado__in=p["estado"].split(","))
        if p.get("reembolso"):
            qs = qs.filter(reembolso=p["reembolso"])
        q = p.get("q", "").strip()
        if q:
            tel = normalizar_telefono(q)
            filtro = Q(codigo__icontains=q) | Q(cliente__nombre__icontains=q)
            if tel:
                filtro |= Q(cliente__telefono__contains=tel)
            qs = qs.filter(filtro)
        orden = "inicio" if p.get("orden") == "asc" else "-inicio"
        return qs.order_by(orden)

    @action(detail=False, methods=["post"])
    def manual(self, request):
        """Crea una reserva cargada por el administrador (WhatsApp o presencial)."""
        ser = ReservaManualSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        cancha = get_object_or_404(Cancha, pk=d["cancha"])
        if d.get("cliente_id"):
            cliente = get_object_or_404(Cliente, pk=d["cliente_id"])
        else:
            cliente = Cliente.obtener_o_crear(d["nombre"], d["telefono"], d.get("email", ""))
        try:
            reserva = servicios.crear_reserva_manual(
                cancha, d["inicio"], d["duracion"], cliente,
                origen=d["origen"], creado_por=request.user, notas=d["notas"],
                codigo=d["codigo_cupon"], automaticas=d["automaticas"],
            )
        except servicios.HorarioNoDisponible as exc:
            return Response({"detail": str(exc)}, status=409)
        except servicios.ReservaError as exc:
            return Response({"detail": str(exc)}, status=400)
        return Response(ReservaSerializer(reserva, context={"request": request}).data, status=201)

    @action(detail=True, methods=["post"])
    def estado(self, request, pk=None):
        reserva = self.get_object()
        ser = CambioEstadoSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        nuevo = ser.validated_data["estado"]
        if nuevo not in TRANSICIONES.get(reserva.estado, set()):
            return Response(
                {"detail": f"No se puede pasar de «{reserva.get_estado_display()}» a «{E(nuevo).label}»."},
                status=400,
            )
        reserva.estado = nuevo
        if "notas" in ser.validated_data:
            reserva.notas = ser.validated_data["notas"]
        try:
            reserva.save()
        except IntegrityError:
            return Response({"detail": "Ese horario ya fue tomado por otra reserva."}, status=409)
        servicios.registrar_evento(reserva, nuevo, f"Marcada como «{E(nuevo).label}».", request.user)
        return Response(ReservaSerializer(reserva, context={"request": request}).data)

    def _responder(self, request, reserva, status=200):
        reserva = self.get_queryset().get(pk=reserva.pk)
        return Response(ReservaSerializer(reserva, context={"request": request}).data, status=status)

    @action(detail=True, methods=["post"])
    def aprobar(self, request, pk=None):
        """Verifica el adelanto: registra el pago y confirma la reserva."""
        reserva = self.get_object()
        ser = AprobarSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        try:
            reserva = pagos_servicios.aprobar_reserva(
                reserva, monto=d.get("monto"), metodo=d.get("metodo"), comprobante=d.get("comprobante"),
                notas=d.get("notas", ""), usuario=request.user,
            )
        except servicios.ReservaError as exc:
            return Response({"detail": str(exc)}, status=400)
        return self._responder(request, reserva)

    @action(detail=True, methods=["post"])
    def rechazar(self, request, pk=None):
        """El comprobante no sirvió: vuelve a pendiente con tiempo nuevo para reintentar."""
        reserva = self.get_object()
        ser = RechazarSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            reserva = pagos_servicios.rechazar_pago(reserva, ser.validated_data.get("motivo", ""))
        except servicios.ReservaError as exc:
            return Response({"detail": str(exc)}, status=400)
        return self._responder(request, reserva)

    @action(detail=True, methods=["post"])
    def cancelar(self, request, pk=None):
        """Cancela y decide qué hacer con el adelanto: devolver ahora, dejarlo pendiente o retenerlo."""
        reserva = self.get_object()
        ser = CancelarSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        try:
            reserva = cambios.cancelar_por_admin(
                reserva, d["devolucion"], d.get("monto"), d.get("metodo"), d.get("motivo", ""), request.user,
            )
        except servicios.ReservaError as exc:
            return Response({"detail": str(exc)}, status=400)
        return self._responder(request, reserva)

    @action(detail=True, methods=["post"])
    def devolver(self, request, pk=None):
        """Registra la devolución (total o parcial) de un adelanto pendiente."""
        reserva = self.get_object()
        ser = DevolverSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        try:
            reserva = cambios.devolver_adelanto(
                reserva, d.get("monto"), d["metodo"], d.get("comprobante"), d.get("notas", ""), request.user,
            )
        except servicios.ReservaError as exc:
            return Response({"detail": str(exc)}, status=400)
        return self._responder(request, reserva)

    @action(detail=True, methods=["post"])
    def reprogramar(self, request, pk=None):
        """Mueve la reserva a otro horario (el administrador no está sujeto al plazo ni al límite)."""
        reserva = self.get_object()
        ser = ReprogramarSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        try:
            reserva = cambios.reprogramar(reserva, ser.validated_data["inicio"], por_cliente=False, usuario=request.user)
        except servicios.HorarioNoDisponible as exc:
            return Response({"detail": str(exc)}, status=409)
        except servicios.ReservaError as exc:
            return Response({"detail": str(exc)}, status=400)
        return self._responder(request, reserva)

    @action(detail=True, methods=["get"])
    def horarios(self, request, pk=None):
        """Horarios libres para reprogramar esta reserva (su propio horario cuenta como libre)."""
        reserva = self.get_object()
        try:
            fecha = _dia_local(request.query_params.get("fecha", ""))
            duracion = int((reserva.fin - reserva.inicio).total_seconds() // 60)
            slots = servicios.disponibilidad(reserva.cancha, fecha, duracion, excluir_reserva=reserva.pk)
        except servicios.ReservaError as exc:
            return Response({"detail": str(exc)}, status=400)
        return Response({"horarios": [
            {"inicio": _iso(s["inicio"]), "fin": _iso(s["fin"]), "disponible": s["disponible"],
             "precio": str(s["precio"]) if s["precio"] is not None else None,
             "precio_final": str(s["precio_final"]) if s["precio_final"] is not None else None}
            for s in slots
        ]})

    @action(detail=True, methods=["post"], url_path="pagos")
    def registrar_pago(self, request, pk=None):
        """Registra un cobro adicional (por ejemplo, el saldo al jugar)."""
        reserva = self.get_object()
        ser = PagoNuevoSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        try:
            pagos_servicios.registrar_pago(
                reserva, d["tipo"], d["monto"], d["metodo"], comprobante=d.get("comprobante"),
                notas=d.get("notas", ""), usuario=request.user,
            )
        except servicios.ReservaError as exc:
            return Response({"detail": str(exc)}, status=400)
        return self._responder(request, reserva, status=201)


@api_view(["GET"])
def caja(request):
    """Cobros y reembolsos de un rango de fechas, con totales por método."""
    p = request.query_params
    try:
        desde = _dia_local(p.get("desde") or timezone.localdate().isoformat(), "desde")
        hasta = _dia_local(p.get("hasta") or desde.isoformat(), "hasta")
    except servicios.ReservaError as exc:
        return Response({"detail": str(exc)}, status=400)
    pagos = (
        Pago.objects.filter(fecha__gte=_rango_dia(desde)[0], fecha__lt=_rango_dia(hasta)[1])
        .select_related("reserva__cliente").order_by("fecha")
    )
    por_metodo = {}
    ingresos = reembolsos = Decimal(0)
    for pago in pagos:
        fila = por_metodo.setdefault(pago.metodo, Decimal(0))
        if pago.tipo == Pago.Tipo.REEMBOLSO:
            reembolsos += pago.monto
            por_metodo[pago.metodo] = fila - pago.monto
        else:
            ingresos += pago.monto
            por_metodo[pago.metodo] = fila + pago.monto
    return Response({
        "desde": desde.isoformat(), "hasta": hasta.isoformat(),
        "ingresos": str(ingresos), "reembolsos": str(reembolsos), "neto": str(ingresos - reembolsos),
        "por_metodo": {k: str(v) for k, v in por_metodo.items()},
        "pagos": PagoSerializer(pagos, many=True, context={"request": request}).data,
    })


@api_view(["GET"])
def calendario(request):
    """Reservas y bloqueos de un día, agrupados por cancha."""
    try:
        fecha = _dia_local(request.query_params.get("fecha", ""))
    except servicios.ReservaError as exc:
        return Response({"detail": str(exc)}, status=400)
    servicios.completar_vencidas_si_toca()
    ahora = timezone.now()
    salida = []
    for cancha in Cancha.objects.filter(activa=True):
        w = servicios.ventana(cancha, fecha)
        item = {"cancha": {"id": cancha.id, "nombre": cancha.nombre, "tipo": cancha.tipo,
                           "duracion_minima": cancha.duracion_minima, "incremento": cancha.incremento,
                           "duracion_maxima": cancha.duracion_maxima},
                "ventana": None, "reservas": [], "bloqueos": [], "recurrentes": []}
        if w:
            item["ventana"] = {"inicio": _iso(w[0]), "fin": _iso(w[1])}
            reservas = (
                Reserva.objects.activas(ahora)
                .filter(cancha=cancha, inicio__lt=w[1], fin__gt=w[0])
                .select_related("cliente", "cancha").prefetch_related("pagos")
            )
            item["reservas"] = ReservaSerializer(reservas, many=True, context={"request": request}).data
            bloqueos = Bloqueo.objects.filter(inicio__lt=w[1], fin__gt=w[0]).filter(
                Q(cancha=cancha) | Q(cancha__isnull=True)
            )
            item["bloqueos"] = [
                {"id": b.id, "inicio": _iso(b.inicio), "fin": _iso(b.fin), "motivo": b.motivo}
                for b in bloqueos
            ]
            for regla in recurrentes.reglas_de_cancha(cancha, w[0], w[1]):
                for d, ini, fin in recurrentes.ocurrencias(regla, w[0], w[1]):
                    item["recurrentes"].append({
                        "regla": regla.id, "nombre": regla.nombre, "responsable": regla.responsable,
                        "telefono": regla.telefono, "fecha": d.isoformat(), "inicio": _iso(ini), "fin": _iso(fin),
                        "monto": str(regla.monto) if regla.monto is not None else None, "notas": regla.notas,
                    })
        salida.append(item)
    return Response({"fecha": fecha.isoformat(), "canchas": salida})


@api_view(["GET"])
def resumen(request):
    """Cifras del dashboard."""
    servicios.completar_vencidas_si_toca()
    ahora = timezone.now()
    hoy = timezone.localdate()
    ini, fin = _rango_dia(hoy)
    activas_hoy = Reserva.objects.activas(ahora).filter(inicio__gte=ini, inicio__lt=fin)
    cobrado = Pago.objects.filter(fecha__gte=ini, fecha__lt=fin).aggregate(
        t=Sum(Case(When(tipo=Pago.Tipo.REEMBOLSO, then=-F("monto")), default=F("monto")))
    )["t"]
    proximas = (
        Reserva.objects.filter(estado__in=[E.CONFIRMADA, E.PAGO_REPORTADO], fin__gte=ahora)
        .select_related("cancha", "cliente").prefetch_related("pagos").order_by("inicio")[:6]
    )
    # Todos los contadores de reservas en una sola consulta.
    cuentas = Reserva.objects.aggregate(
        por_verificar=Count("id", filter=Q(estado=E.PAGO_REPORTADO)),
        pendientes_pago=Count("id", filter=Q(estado=E.PENDIENTE_PAGO, expira_en__gt=ahora)),
        devoluciones=Count("id", filter=Q(estado=E.CANCELADA, reembolso=Reserva.Reembolso.PENDIENTE)),
    )
    return Response({
        "fecha": hoy.isoformat(),
        "reservas_hoy": activas_hoy.count(),
        "por_verificar": cuentas["por_verificar"],
        "pendientes_pago": cuentas["pendientes_pago"],
        "resenas_pendientes": Resena.objects.filter(estado=Resena.Estado.PENDIENTE).count(),
        "devoluciones_pendientes": cuentas["devoluciones"],
        "ingresos_hoy": str(cobrado or Decimal(0)),
        "proximas": ReservaSerializer(proximas, many=True, context={"request": request}).data,
    })
