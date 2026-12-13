from django.core.management.base import BaseCommand

from events.catalog import filter_events, moscow_iso, upcoming_events
from events.models import Event


class Command(BaseCommand):
    help = "Печатает опубликованные предстоящие события из базы."

    def add_arguments(self, parser):
        parser.add_argument("--format", choices=Event.Format.values)
        parser.add_argument("--price-max", type=int)

    def handle(self, *args, **options):
        filters = {}
        if options["format"]:
            filters["format"] = [options["format"]]
        if options["price_max"] is not None:
            filters["price_max"] = options["price_max"]
        for event in filter_events(upcoming_events(), filters):
            self.stdout.write(f"{event.pk}\t{moscow_iso(event.starts_at)}\t{event.title}")
