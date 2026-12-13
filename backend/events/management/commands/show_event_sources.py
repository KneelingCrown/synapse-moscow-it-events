from django.core.management.base import BaseCommand, CommandError

from events.models import Event


class Command(BaseCommand):
    help = "Показывает подтверждённые ссылки для одного события."

    def add_arguments(self, parser):
        parser.add_argument("event_id", type=int)

    def handle(self, *args, **options):
        try:
            event = Event.objects.get(pk=options["event_id"])
        except Event.DoesNotExist as exc:
            raise CommandError("Такое событие не найдено.") from exc
        for origin in event.origins.filter(verified_at__isnull=False).select_related("source").order_by("pk"):
            self.stdout.write(f"{origin.source.name}\t{origin.source_url}")
