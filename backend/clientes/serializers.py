from rest_framework import serializers

from .models import Cliente


class ClienteSerializer(serializers.ModelSerializer):
    reservas_count = serializers.IntegerField(read_only=True)
    reservas_total = serializers.IntegerField(read_only=True)  # incluye canceladas: decide si se puede eliminar
    ultima_reserva = serializers.DateTimeField(read_only=True)

    class Meta:
        model = Cliente
        fields = [
            "id", "nombre", "telefono", "email", "documento", "notas", "activo", "creado",
            "reservas_count", "reservas_total", "ultima_reserva",
        ]
        read_only_fields = ["creado"]
        extra_kwargs = {"telefono": {"validators": []}}

    def validate_telefono(self, valor):
        from .models import normalizar_telefono

        tel = normalizar_telefono(valor)
        if len(tel) < 8:
            raise serializers.ValidationError("Ingresa un número de celular válido.")
        existe = Cliente.objects.filter(telefono=tel)
        if self.instance:
            existe = existe.exclude(pk=self.instance.pk)
        if existe.exists():
            raise serializers.ValidationError("Ya existe un cliente con ese celular.")
        return tel
