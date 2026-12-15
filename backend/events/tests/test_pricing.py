from datetime import date
from unittest.mock import patch

from django.test import TestCase
from django.utils import timezone
from datetime import timedelta

from events.models import Event, Source, EventOrigin
from events.pricing import extract, refresh_prices


class PriceTests(TestCase):
    def parse(self, page):
        return extract(page, date(2026, 12, 15), date(2027, 2, 1))

    def test_expenses_are_not_admission(self):
        for page in ("Парковка 100 ₽/ч", "Приз 30000 ₽", "Запись бесплатная", "Участие бесплатно для студентов"):
            self.assertIsNone(self.parse(page))
        self.assertEqual(self.parse("Участие бесплатное.")[0], 0)
        self.assertEqual(self.parse("Стоимость билета: 2&nbsp;500 ₽")[0], 2500)

    def test_multiple_prices(self):
        fees = self.parse("Бесплатно для представителей заказчиков. Платно 25000 ₽ для представителей ИТ и консалтинговых компаний")
        self.assertIsNone(fees[0])
        self.assertIn("25 000", fees[2])
        offers = self.parse("Офлайн билет для физлиц 14 900 ₽ Купить Онлайн билет для физлиц 12 900 ₽")
        self.assertEqual(offers[0], 12900)
        self.assertIn("14 900", offers[2])

    def test_refresh_and_filter(self):
        event = Event.objects.create(title="Пример", organizer="Клуб", status="published",
                                     registration_url="https://example.org/", starts_at=timezone.now()+timedelta(days=2))
        source = Source.objects.create(slug="test", name="test")
        EventOrigin.objects.create(event=event, source=source, external_key="one")
        with patch("events.pricing.download", return_value="Стоимость участия: 300 ₽"):
            self.assertEqual(refresh_prices(print), 1)
            self.assertEqual(refresh_prices(print), 0)
        with patch("events.pricing.download", return_value="Бесплатно для представителей заказчиков. Платно 25000 ₽ для представителей ИТ и консалтинговых компаний"):
            self.assertEqual(refresh_prices(print), 1)
        self.assertEqual(self.client.get("/api/v1/events/?price_max=0").json()["count"], 0)
        self.assertIn("25 000", self.client.get(f"/api/v1/events/{event.pk}/").json()["price_details"])
