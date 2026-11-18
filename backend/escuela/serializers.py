from datetime import date, timedelta

from rest_framework import serializers

from .models import Alumno, Categoria, ConfiguracionEscuela, Modalidad, PagoEscuela, Tarifa, edad_en


def categoria_sugerida(nacimiento: date) -> int | None:
    """La categoría activa cuyo rango de edad incluye al niño (la de menor rango si hay varias)."""
    edad = edad_en(nacimiento)
    c = Categoria.objects.filter(activa=True, edad_min__lte=edad, edad_max__gte=edad).order_by("edad_max", "orden").first()
    return c.pk if c else None


class CategoriaSerializer(serializers.ModelSerializer):
    alumnos = serializers.IntegerField(source="n_alumnos", read_only=True, default=0)

    class Meta:
        model = Categoria
        fields = ["id", "nombre", "edad_min", "edad_max", "horario", "entrenador", "descripcion", "activa", "orden", "alumnos"]

    def validate(self, attrs):
        a = attrs.get("edad_min", getattr(self.instance, "edad_min", 0))
        b = attrs.get("edad_max", getattr(self.instance, "edad_max", 0))
        if b < a:
            raise serializers.ValidationError({"edad_max": "La edad máxima no puede ser menor que la mínima."})
        if b > 25:
            raise serializers.ValidationError({"edad_max": "Revisa la edad máxima."})
        return attrs


class AlumnoSerializer(serializers.ModelSerializer):
    nombre_completo = serializers.CharField(read_only=True)
    edad = serializers.IntegerField(read_only=True)
    categoria_nombre = serializers.CharField(source="categoria.nombre", read_only=True, default=None)
    categoria_sugerida = serializers.SerializerMethodField()
    pagado_hasta = serializers.SerializerMethodField()
    estado_pago = serializers.SerializerMethodField()

    class Meta:
        model = Alumno
        fields = [
            "id", "nombres", "apellidos", "nombre_completo", "fecha_nacimiento", "edad", "categoria", "categoria_nombre",
            "categoria_sugerida", "tutor_nombre", "tutor_telefono", "tutor_parentesco", "notas", "activo",
            "fecha_ingreso", "pagado_hasta", "estado_pago",
        ]

    def get_categoria_sugerida(self, obj):
        return categoria_sugerida(obj.fecha_nacimiento)

    def _hasta(self, obj):
        if hasattr(obj, "pagado_hasta"):
            return obj.pagado_hasta
        return max((p.hasta for p in obj.pagos.all()), default=None)

    def get_pagado_hasta(self, obj):
        return self._hasta(obj)

    def get_estado_pago(self, obj):
        hasta = self._hasta(obj)
        if hasta is None:
            return "sin_pagos"
        return "al_dia" if hasta >= date.today() else "vencido"

    def validate_fecha_nacimiento(self, v):
        if v > date.today():
            raise serializers.ValidationError("La fecha de nacimiento no puede ser futura.")
        if edad_en(v) > 25:
            raise serializers.ValidationError("Revisa la fecha: el alumno tendría más de 25 años.")
        return v

    def validate_tutor_telefono(self, v):
        digitos = "".join(ch for ch in v if ch.isdigit())
        if len(digitos) < 7:
            raise serializers.ValidationError("Escribe un celular válido.")
        return v


class TarifaSerializer(serializers.ModelSerializer):
    categoria_nombre = serializers.CharField(source="categoria.nombre", read_only=True, default=None)

    class Meta:
        model = Tarifa
        fields = ["id", "modalidad", "categoria", "categoria_nombre", "monto", "detalle", "visible"]

    def validate_monto(self, v):
        if v <= 0:
            raise serializers.ValidationError("El monto debe ser mayor que cero.")
        return v

    def validate(self, attrs):
        mod = attrs.get("modalidad", getattr(self.instance, "modalidad", None))
        cat = attrs.get("categoria", getattr(self.instance, "categoria", None))
        otras = Tarifa.objects.filter(modalidad=mod, categoria=cat)
        if self.instance:
            otras = otras.exclude(pk=self.instance.pk)
        if otras.exists():
            raise serializers.ValidationError("Ya existe una tarifa así para esa categoría. Edítala en vez de crear otra.")
        return attrs


class PagoSerializer(serializers.ModelSerializer):
    alumno_nombre = serializers.CharField(source="alumno.nombre_completo", read_only=True)
    categoria_nombre = serializers.CharField(source="alumno.categoria.nombre", read_only=True, default=None)
    monto = serializers.DecimalField(max_digits=10, decimal_places=2, required=False)
    desde = serializers.DateField(required=False)
    hasta = serializers.DateField(read_only=True)

    class Meta:
        model = PagoEscuela
        fields = [
            "id", "alumno", "alumno_nombre", "categoria_nombre", "modalidad", "monto", "fecha_pago", "desde", "hasta",
            "metodo", "nota", "registrado_por", "creado",
        ]
        read_only_fields = ["registrado_por", "creado"]

    def validate(self, attrs):
        if self.instance:  # un pago no se reescribe: se elimina y se vuelve a registrar
            raise serializers.ValidationError("Un pago registrado no se edita: elimínalo y regístralo de nuevo.")
        alumno, modalidad = attrs["alumno"], attrs["modalidad"]
        fecha_pago = attrs.get("fecha_pago") or date.today()
        if "monto" not in attrs:
            t = (Tarifa.objects.filter(modalidad=modalidad, categoria=alumno.categoria).first()
                 or Tarifa.objects.filter(modalidad=modalidad, categoria=None).first())
            if not t:
                raise serializers.ValidationError({"monto": "Escribe el monto: no hay una tarifa definida para esta modalidad."})
            attrs["monto"] = t.monto
        if attrs["monto"] <= 0:
            raise serializers.ValidationError({"monto": "El monto debe ser mayor que cero."})
        if "desde" not in attrs:
            if modalidad == Modalidad.DIARIO:
                attrs["desde"] = fecha_pago
            else:  # continúa donde terminó el último periodo pagado, o empieza hoy si ya venció
                ultimo = alumno.pagos.exclude(modalidad=Modalidad.DIARIO).order_by("-hasta").first()
                attrs["desde"] = ultimo.hasta + timedelta(days=1) if ultimo and ultimo.hasta >= date.today() else fecha_pago
        attrs["hasta"] = PagoEscuela.periodo(modalidad, attrs["desde"])
        return attrs


class ConfiguracionEscuelaSerializer(serializers.ModelSerializer):
    class Meta:
        model = ConfiguracionEscuela
        exclude = ["id"]
