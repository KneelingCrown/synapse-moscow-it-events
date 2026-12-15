from datetime import timedelta
from io import StringIO
from unittest.mock import patch

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from events.ict2go import INDEX, calendar
from events.models import Event, EventOrigin


class CalendarTests(TestCase):
    def setUp(self):
        day = (timezone.localdate() + timedelta(days=2)).strftime("%d.%m.%Y")
        self.index = f"""
        <div class="index-events-item">
          <div class="date-place">{day} | <a href="/regions/moscow/">Москва</a></div>
          <a class="event-title" href="/events/123/">Программирование</a>
          <div class="event-themes"><a href="/themes/python/">Python</a></div>
        </div>"""
        self.page = f"""
        <h1>Программирование</h1><span class="start">{day} 17:00</span>
        <span class="location">Москва, офис +онлайн</span>
        <div class="event-info"><div class="organizers"><a>Клуб</a></div></div>
        <a class="register-info" href="https://example.org/signup">Запись</a>"""

    def test_calendar_scope(self):
        self.assertEqual(calendar(self.index.replace("Python", "Спорт")), {})
        self.assertEqual(calendar(self.index.replace("/moscow/", "/other/")), {})
        self.assertEqual(calendar(self.index.replace("/events/123/", "//example.org/")), {})

    def test_repeat_and_review(self):
        def fetch(url):
            return self.index if url == INDEX else self.page

        with patch("events.ict2go.fetch", side_effect=fetch), patch("events.ict2go.sleep"):
            for _ in range(2):
                call_command("sync_events", stdout=StringIO())
            event = Event.objects.get()
            self.assertEqual(event.status, "published")
            self.assertEqual(event.format, "hybrid")
            self.assertEqual(event.registration_url, "https://example.org/signup")
            self.page = self.page.replace("17:00", "18:00")
            call_command("sync_events", stdout=StringIO())
            self.assertEqual(Event.objects.get().starts_at, event.starts_at)
            self.assertTrue(EventOrigin.objects.get().pending)
