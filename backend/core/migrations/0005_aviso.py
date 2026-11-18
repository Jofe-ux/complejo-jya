from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("core", "0004_ubicacion_url")]

    operations = [
        migrations.AddField(model_name="configuracioncomplejo", name="aviso_activo",
                            field=models.BooleanField(default=False, verbose_name="Mostrar aviso en el sitio")),
        migrations.AddField(model_name="configuracioncomplejo", name="aviso_tipo",
                            field=models.CharField(choices=[("info", "Informativo"), ("alerta", "Importante"), ("exito", "Buena noticia")], default="info", max_length=10)),
        migrations.AddField(model_name="configuracioncomplejo", name="aviso_texto",
                            field=models.CharField(blank=True, max_length=300)),
    ]
