from django.db import migrations, models

from contenido.defaults import PAGINAS, contenido_por_defecto


def crear_paginas(apps, schema_editor):
    Pagina = apps.get_model("contenido", "Pagina")
    Config = apps.get_model("core", "ConfiguracionComplejo")
    config = Config.objects.filter(pk=1).first()
    for datos in PAGINAS:
        if Pagina.objects.filter(clave=datos["clave"]).exists():
            continue
        slug = datos["slug"]
        if Pagina.objects.filter(slug=slug).exists():  # ya había una página con esa dirección: se le añade la clave
            Pagina.objects.filter(slug=slug).update(clave=datos["clave"])
            continue
        Pagina.objects.create(
            clave=datos["clave"], titulo=datos["titulo"], slug=slug, orden=datos["orden"],
            contenido=contenido_por_defecto(datos["clave"], config), visible=True, en_menu=False,
        )


class Migration(migrations.Migration):
    dependencies = [
        ("contenido", "0002_alter_fotogaleria_imagen"),
        ("core", "0005_aviso"),
    ]

    operations = [
        migrations.AddField(
            model_name="pagina", name="clave",
            field=models.CharField(blank=True, db_index=True, default="", max_length=30),
        ),
        migrations.RunPython(crear_paginas, migrations.RunPython.noop),
    ]
