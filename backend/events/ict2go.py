"""Read the public Moscow calendar, then validate each event through the regular importer."""
import re
import subprocess
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from time import sleep
from urllib.parse import urljoin

from bs4 import BeautifulSoup
from django.db import transaction
from django.utils import timezone
from rest_framework.exceptions import ValidationError

from .catalog import MOSCOW
from .importing import approve_origin, import_one, parse_entry
from .models import Event, EventOrigin
from .normalization import normalize

INDEX = "https://ict2go.ru/events/?region=4"
TECH = re.compile(
    r"\b(?:ит|ии|ai|ml|devops|devsecops|it|python|java|bi|ux|ui|субд|программное обеспечение|цод|erp|crm|1с|сэд|"
    r"финтех|кибербезопасность|программирование|робототехника|телеком|интернет вещей|"
    r"машинное обучение|большие данные|информационная безопасность|искусственный интеллект|"
    r"разработка|нейросети|облачные технологии|сетевые технологии|цифровизация|open source)\b", re.I,
)
KINDS = {"митап": "meetup", "конференция": "conference", "форум": "forum",
         "хакатон": "hackathon", "вебинар": "webinar", "воркшоп": "workshop"}


def fetch(url):
    if url != INDEX and not re.fullmatch(r"https://ict2go\.ru/events/\d+/", url):
        raise ValueError("Недопустимый адрес календаря")
    result = subprocess.run(
        ["curl", "-q", "--compressed", "--fail", "--silent", "--show-error",
         "--max-time", "12", "--max-filesize", "3000000", url],
        capture_output=True, timeout=16,
    )
    if result.returncode:
        raise OSError(result.stderr.decode(errors="replace").strip())
    return result.stdout.decode("utf-8")


def text(node):
    return " ".join(node.stripped_strings).strip() if node else ""


def calendar(html):
    rows = BeautifulSoup(html, "html.parser").select(".index-events-item")
    if not rows:
        raise ValueError("В календаре не найдены карточки")
    result = {}
    for row in rows:
        title = row.select_one("a.event-title")
        date = text(row.select_one(".date-place"))[:10]
        if not title or not re.fullmatch(r"/events/\d+/", title.get("href", "")):
            continue
        try:
            day = datetime.strptime(date, "%d.%m.%Y").date()
        except ValueError:
            continue
        if day < timezone.localdate() or not row.select_one('a[href="/regions/moscow/"]'):
            continue
        kind = text(row.select_one(".event-type")).lower()
        tags = [text(a) for a in row.select('.event-themes a[href^="/themes/"]')]
        if "награжден" in kind or "награжден" in text(title).lower():
            continue
        if not TECH.search(" ".join(tags)) or re.search(r"закрыт(ый|ая) (вечер|встреча)", text(title), re.I):
            continue
        result[urljoin(INDEX, title["href"])] = (KINDS.get(kind, "other"), tags)
    return result


def detail(url, html, kind, tags):
    doc = BeautifulSoup(html, "html.parser")
    location = text(doc.select_one("span.location"))
    if location.partition(",")[0].strip() != "Москва" or not doc.select_one(".event-info .organizers"):
        raise ValueError("Не подтверждён город или отсутствует блок организатора")
    venue = location.removeprefix("Москва").strip(" ,")
    hybrid = "+онлайн" in venue.lower()
    venue = re.sub(r"\+онлайн", "", venue, flags=re.I).strip(" ,")
    start = datetime.strptime(text(doc.select_one("span.start")), "%d.%m.%Y %H:%M").replace(tzinfo=MOSCOW)
    end = text(doc.select_one("span.end"))
    description = text(doc.select_one("span.description"))
    if re.search(r"закрыт(?:ый|ая|ое|ую) (?:ит-)?(?:вечер|встреч|мероприят|конференц)", description, re.I):
        return None
    secondary = {"Образование", "Коммерческая недвижимость", "Event-маркетинг", "PR (ПР)", "Логистика"}
    if secondary.intersection(tags) and not TECH.search(text(doc.select_one("h1"))):
        return None
    if not TECH.search(text(doc.select_one("h1")) + " " + description) and (
        "ИТ в АПК" in tags or tags == ["Разработка ПО"]
    ):
        return None
    if re.search(r"онлайн[- ](?:митап|вебинар|конференци)", description, re.I) and not venue:
        raise ValueError("Требуется проверка формата")
    if start <= timezone.now():
        return None
    data = {
        "external_key": url.split("/")[-2], "source_url": url,
        "title": text(doc.select_one("h1")), "organizer": text(doc.select_one(".organizers a")),
        "starts_at": start.isoformat(), "type": kind, "city": "Москва",
        "format": "hybrid" if hybrid else "offline", "venue": venue or "Москва · адрес уточняется",
        "tags": [tag for tag in tags if 0 < len(tag) <= 48][:30],
        "description": description[:600],
    }
    if end:
        data["ends_at"] = datetime.strptime(end, "%d.%m.%Y %H:%M").replace(tzinfo=MOSCOW).isoformat()
    for selector in ("a.register-info", "a.www-info"):
        anchor = doc.select_one(selector)
        if anchor and anchor.get("href", "").startswith(("https://", "http://")):
            data["registration_url"] = anchor["href"]
            break
    image = doc.select_one('.event-info img[src^="/uploads/media/events_lid_image/"]')
    if image:
        data["cover_url"] = urljoin(INDEX, image["src"])
    return parse_entry(data)


def download(url):
    for attempt in range(2):
        try:
            return fetch(url)
        except (OSError, subprocess.TimeoutExpired) as error:
            if attempt:
                raise OSError(str(error)) from error
            sleep(2)


def collect(log):
    items = calendar(download(INDEX))
    if not items:
        raise ValueError("Нет подходящих событий в московском календаре")

    def read(url):
        sleep(0.7)
        try:
            return detail(url, download(url), *items[url])
        except (OSError, ValueError, ValidationError) as error:
            log(f"{url} — {error}")
            return None

    with ThreadPoolExecutor(max_workers=2) as pool:
        return [entry for entry in pool.map(read, items) if entry]


def title_key(title):
    return re.sub(r"[\W_]+", "", normalize(title))


@transaction.atomic
def publish(source, data):
    origin = EventOrigin.objects.filter(source=source, external_key=data["external_key"]).first()
    if not origin:
        if EventOrigin.objects.filter(source_url=data["source_url"]).exists():
            return "duplicate"
        day = data["starts_at"].astimezone(MOSCOW).date()
        titles = Event.objects.filter(starts_at__date=day).values_list("title", flat=True)
        if title_key(data["title"]) in {title_key(title) for title in titles}:
            return "duplicate"
    result = import_one(source, data)
    if result == "created":
        approve_origin(EventOrigin.objects.get(source=source, external_key=data["external_key"]).pk)
    # Changes to published cards stay pending for editorial review.
    return result
