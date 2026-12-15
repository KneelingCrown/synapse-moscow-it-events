from collections import Counter

from django.core.management.base import BaseCommand, CommandError
from rest_framework.exceptions import ValidationError

from events.importing import import_one, parse_entry, rows
from events.models import Source


class Command(BaseCommand):
    help = "Импортирует JSON или CSV в черновики для редактора."

    def add_arguments(self, parser):
        parser.add_argument("file")
        parser.add_argument("--source", required=True, help="Существующий slug источника из админки.")

    def handle(self, *args, **options):
        try:
            source = Source.objects.get(slug=options["source"])
        except Source.DoesNotExist as exc:
            raise CommandError("Сначала создайте источник в Django Admin.") from exc
        count = Counter()
        try:
            for index, row in rows(options["file"]):
                try:
                    result = import_one(source, parse_entry(row))
                except ValidationError as exc:
                    count["invalid"] += 1
                    self.stderr.write(f"Строка {index}: {exc.detail}")
                else:
                    count[result] += 1
        except (ValueError, OSError) as exc:
            raise CommandError(str(exc)) from exc
        self.stdout.write(" ".join(f"{key}={count[key]}"
                                   for key in ["created", "candidate", "updated", "unchanged", "invalid"]))
