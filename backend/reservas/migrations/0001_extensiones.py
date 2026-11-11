from django.contrib.postgres.operations import BtreeGistExtension
from django.db import migrations


class Migration(migrations.Migration):
    """Habilita btree_gist, necesaria para la restricción anti-solape de reservas."""

    initial = True
    dependencies = []
    operations = [BtreeGistExtension()]
