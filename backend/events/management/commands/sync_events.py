from collections import Counter
from time import sleep

from django.core.management.base import BaseCommand, CommandError
from django.db import DatabaseError
from django.utils import timezone

from events.ict2go import INDEX, collect, publish
from events.models import Source
from events.pricing import refresh_prices


class Command(BaseCommand):
    help = "Загрузить новые ИТ-события Москвы с ICT2GO. Изменения старых карточек проверяет редактор."

    def add_arguments(self, parser):
        parser.add_argument("--prices-only", action="store_true", help="Обновить цены текущей афиши.")
        parser.add_argument("--watch", action="store_true", help="Повторять каждые шесть часов.")

    def handle(self, *args, **options):
        while True:
            try:
                if not options["prices_only"]:
                    self.sync()
                count = refresh_prices(self.stderr.write)
                self.stdout.write(f"Обновлено тарифов: {count}")
            except (OSError, ValueError, DatabaseError) as error:
                if not options["watch"]:
                    raise CommandError(str(error)) from error
                self.stderr.write(f"Сбор прерван: {error}. Повтор через 15 минут.")
                sleep(900)
                continue
            if not options["watch"]:
                return
            sleep(6 * 3600)

    def sync(self):
        entries = collect(self.stderr.write)
        if not entries:
            raise ValueError("Не удалось получить ни одной карточки")
        source, _ = Source.objects.get_or_create(
            slug="ict2go-moscow", defaults={"name": "ICT2GO · Москва", "url": INDEX},
        )
        stats = Counter(publish(source, entry) for entry in entries)
        self.stdout.write(f"{timezone.localtime():%d.%m %H:%M} ICT2GO: {dict(stats)}")
