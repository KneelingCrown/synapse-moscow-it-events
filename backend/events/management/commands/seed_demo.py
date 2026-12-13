from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from events.authentication import DEMO_USERS
from events.catalog import MOSCOW
from events.importing import approve_origin, import_one, parse_entry
from events.models import Event, EventOrigin, Profile, Source

SAMPLES = [
    ("AI Lab", "meetup", "offline", "AI", 0),
    ("Python после пар", "meetup", "offline", "Backend", 0),
    ("Открытый ML-воркшоп", "workshop", "online", "ML", 0),
    ("Frontend Day", "conference", "hybrid", "Frontend", 2000),
    ("Хакатон городских сервисов", "hackathon", "offline", "Backend", 0),
    ("Практика по UX", "workshop", "offline", "UI/UX", None),
    ("Клуб тестировщиков", "meetup", "hybrid", "QA", 0),
    ("Данные и аналитика", "conference", "offline", "Data", 1200),
    ("Введение в AppSec", "webinar", "online", "Security", 0),
    ("DevOps вечером", "meetup", "offline", "DevOps", 0),
    ("Mobile Meetup", "meetup", "hybrid", "Mobile", None),
    ("ИТ-форум студентов", "forum", "offline", "Product", 0),
    ("AI Lab: набор в команды", "hackathon", "offline", "AI", 0),
    ("Облачная инфраструктура", "webinar", "online", "DevOps", 0),
    ("AI Lab", "meetup", "offline", "AI", 0),
    ("Data Lab", "meetup", "offline", "Data", 0),
]


class Command(BaseCommand):
    help = "Создаёт учебные мероприятия и четыре локальные роли."

    def handle(self, *args, **options):
        if not settings.SYNAPSE_DEMO:
            raise CommandError("Включите SYNAPSE_DEMO=1. Команда предназначена только для локального режима.")
        for key, name in DEMO_USERS.items():
            user, _ = get_user_model().objects.get_or_create(username=f"demo_{key}")
            Profile.objects.get_or_create(user=user, defaults={"display_name": name})
        sources = [Source.objects.get_or_create(
            slug=f"demo-{key}", defaults={"name": label, "demo": True},
        )[0] for key, label in (("primary", "Учебный источник А"), ("secondary", "Учебный источник Б"))]
        base = timezone.now().astimezone(MOSCOW).replace(hour=18, minute=0, second=0, microsecond=0)
        first = None
        for index, (title, kind, event_format, tag, price) in enumerate(SAMPLES, 1):
            start = base + timedelta(days=index)
            row = {
                "external_key": f"demo-{index}", "source_url": f"https://example.com/synapse/demo-{index}",
                "title": title, "description": "Синтетическая запись для демонстрации курсового проекта.",
                "organizer": "SYNAPSE Demo", "type": kind, "format": event_format,
                "starts_at": start.isoformat(), "ends_at": (start + timedelta(hours=2)).isoformat(),
                "city": "Москва", "venue": "" if event_format == "online" else "Москва, учебная площадка",
                "metro": "" if event_format == "online" else "Аэропорт", "moscow_related": True,
                "price": price, "tags": [tag], "registration": "closed" if index == 16 else "open",
                "registration_url": f"https://example.com/synapse/registration-{index}",
                "levels": ["junior", "middle"], "goals": ["learn"],
                "team_min": 2 if kind == "hackathon" else None,
                "team_max": 4 if kind == "hackathon" else None,
                "required_skills": ["backend", "ui/ux", "ml"] if kind == "hackathon" else [],
            }
            if index == 1:
                first = dict(row)
            self.seed(sources[0], row)
        first.update(external_key="demo-a-copy", source_url="https://example.org/synapse/ai-lab")
        self.seed(sources[1], first)
        self.stdout.write(f"Учебных карточек: {Event.objects.filter(origins__source=sources[0]).count()}")

    def seed(self, source, row):
        if EventOrigin.objects.filter(source=source, external_key=row["external_key"]).exists():
            return
        import_one(source, parse_entry(row))
        origin = EventOrigin.objects.get(source=source, external_key=row["external_key"])
        approve_origin(origin.pk)
