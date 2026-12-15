from django.conf import settings
from django.core.management import call_command
from django.core.management.base import BaseCommand

from events.importing import approve_origin
from events.models import EventOrigin, Source


class Command(BaseCommand):
    help = "Загружает сверенные карточки Москвы для проверки дизайна."

    def add_arguments(self, parser):
        parser.add_argument("--publish", action="store_true", help="Опубликовать вошедшие в подборку карточки.")

    def handle(self, *args, **options):
        source, _ = Source.objects.get_or_create(
            slug="moscow-preview-2026-12-14",
            defaults={"name": "SYNAPSE · ручная сверка 14.12.2026"},
        )
        source.name = "SYNAPSE · ручная сверка 14–15.12.2026"
        source.save(update_fields=["name"])
        file = settings.REPO_DIR / "contracts/examples/moscow-preview-events.json"
        call_command("import_events", str(file), source=source.slug, stdout=self.stdout, stderr=self.stderr)
        if options["publish"]:
            pending = EventOrigin.objects.filter(source=source).exclude(pending={}).values_list("pk", flat=True)
            count = 0
            for origin_id in list(pending):
                approve_origin(origin_id)
                count += 1
            self.stdout.write(f"Подтверждено карточек: {count}")
