import csv
import json
from pathlib import Path
from urllib.parse import urlsplit

from django.db import transaction
from django.utils import timezone
from rest_framework import serializers

from .event_workflow import after_edit, snapshot
from .models import Event, EventOrigin, Tag
from .normalization import normalize
from .personal import SKILLS, plain_json


class WebURL(serializers.URLField):
    def to_internal_value(self, value):
        url = super().to_internal_value(value)
        if url:
            parts = urlsplit(url)
            if parts.scheme not in {"http", "https"} or parts.username is not None:
                raise serializers.ValidationError("Укажите ссылку HTTP(S) без логина и пароля.")
        return url


def words(size=48):
    return serializers.ListField(
        child=serializers.CharField(max_length=size), default=list, max_length=30,
    )


class Entry(serializers.Serializer):
    external_key = serializers.CharField(max_length=250)
    source_url = WebURL(max_length=1000)
    title = serializers.CharField(max_length=300)
    organizer = serializers.CharField(max_length=160)
    starts_at = serializers.DateTimeField()
    ends_at = serializers.DateTimeField(default=None, allow_null=True)
    registration_deadline = serializers.DateTimeField(default=None, allow_null=True)
    type = serializers.ChoiceField(choices=Event.Type.values, default=Event.Type.OTHER)
    format = serializers.ChoiceField(choices=Event.Format.values, allow_blank=True, default="")
    registration = serializers.ChoiceField(choices=Event.Registration.values, default=Event.Registration.UNKNOWN)
    registration_url = WebURL(max_length=1000, default="", allow_blank=True)
    online_url = WebURL(max_length=1000, default="", allow_blank=True)
    cover_url = WebURL(max_length=1000, default="", allow_blank=True)
    description = serializers.CharField(max_length=20000, default="", allow_blank=True)
    venue = serializers.CharField(max_length=250, default="", allow_blank=True)
    city = serializers.CharField(max_length=100, default="", allow_blank=True)
    moscow_related = serializers.BooleanField(default=False)
    district = serializers.CharField(max_length=100, default="", allow_blank=True)
    metro = serializers.CharField(max_length=100, default="", allow_blank=True)
    price = serializers.IntegerField(min_value=0, max_value=10**9, default=None, allow_null=True)
    expected_attendance = serializers.IntegerField(
        min_value=1, max_value=2**31 - 1, required=False, allow_null=True,
    )
    team_min = serializers.IntegerField(min_value=1, max_value=1000, default=None, allow_null=True)
    team_max = serializers.IntegerField(min_value=1, max_value=1000, default=None, allow_null=True)
    requirements = serializers.CharField(max_length=5000, default="", allow_blank=True)
    captain_instructions = serializers.CharField(max_length=5000, default="", allow_blank=True)
    tags = words()
    levels = words()
    goals = words()
    required_skills = serializers.ListField(child=serializers.ChoiceField(choices=SKILLS), default=list)
    cancelled = serializers.BooleanField(default=False)

    def validate(self, data):
        if data["ends_at"] and data["ends_at"] <= data["starts_at"]:
            raise serializers.ValidationError({"ends_at": "Окончание должно быть после начала."})
        if data["team_min"] and data["team_max"] and data["team_min"] > data["team_max"]:
            raise serializers.ValidationError({"team_max": "Максимум меньше минимума."})
        if data["format"] in {"offline", "hybrid"}:
            if normalize(data["city"]) not in {"москва", "moscow"} or not data["venue"]:
                raise serializers.ValidationError({"venue": "Укажите площадку в Москве и город."})
        elif not data["moscow_related"]:
            raise serializers.ValidationError({"moscow_related": "Подтвердите связь с Москвой."})
        return data


KEYS = {
    "external_id": "external_key", "id": "external_key", "url": "source_url",
    "start": "starts_at", "end": "ends_at", "category": "type", "cost": "price",
}
LIST_KEYS = {"tags", "levels", "goals", "required_skills"}


def parse_entry(raw):
    if not isinstance(raw, dict):
        raise serializers.ValidationError("Строка должна содержать объект.")
    data = {}
    for key, value in raw.items():
        if not isinstance(key, str):
            continue
        key = KEYS.get(key.strip(), key.strip())
        if value == "" or (value is None and key != "expected_attendance"):
            continue
        if key in LIST_KEYS and isinstance(value, str):
            value = [item.strip() for item in value.split("|") if item.strip()]
        if key == "external_key" and type(value) is int:
            value = str(value)
        data[key] = value
    serializer = Entry(data=data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def rows(path):
    path = Path(path)
    with path.open(encoding="utf-8-sig", newline="") as stream:
        if path.suffix.casefold() == ".json":
            data = json.load(stream)
            records = data.get("events") if isinstance(data, dict) else data
            if not isinstance(records, list):
                raise ValueError("JSON должен содержать массив событий или объект с полем events.")
            yield from enumerate(records, 1)
        elif path.suffix.casefold() == ".csv":
            sample = stream.read(4096)
            stream.seek(0)
            try:
                dialect = csv.Sniffer().sniff(sample, delimiters=",;\t")
            except csv.Error:
                dialect = csv.excel
            yield from enumerate(csv.DictReader(stream, dialect=dialect), 2)
        else:
            raise ValueError("Поддерживаются только файлы .json и .csv.")


def event_fields(data):
    excluded = {"external_key", "source_url", "tags", "city", "moscow_related", "cancelled"}
    return {name: value for name, value in data.items() if name not in excluded}


def set_tags(event, names):
    tags = [Tag.objects.get_or_create(key=normalize(name), defaults={"name": name})[0]
            for name in dict.fromkeys(names)]
    event.tags.set(tags)


def duplicate(data):
    return Event.objects.filter(
        title_key=normalize(data["title"]), organizer_key=normalize(data["organizer"]),
        starts_at=data["starts_at"],
    ).order_by("pk").first()


@transaction.atomic
def import_one(source, data):
    payload = plain_json(data)
    external_key = data["external_key"]
    item = EventOrigin.objects.filter(source=source, external_key=external_key).first()
    if item:
        if payload == item.pending:
            return "unchanged"
        if payload == item.confirmed:
            if item.pending:
                item.pending = {}
                item.reported_url = item.source_url
                item.save(update_fields=["pending", "reported_url"])
            return "unchanged"
        item.pending = payload
        item.reported_url = data["source_url"]
        if item.event_id is None:
            item.candidate = duplicate(data)
        item.save(update_fields=["pending", "reported_url", "candidate"])
        return "updated"
    existing = duplicate(data)
    event = None
    if existing is None:
        event = Event.objects.create(**event_fields(data))
        set_tags(event, data["tags"])
    EventOrigin.objects.create(
        source=source, external_key=external_key, source_url=data["source_url"],
        reported_url=data["source_url"], event=event, candidate=existing, pending=payload,
    )
    return "candidate" if existing else "created"


@transaction.atomic
def approve_origin(origin_id, *, separate=False):
    item = EventOrigin.objects.select_related("event", "candidate").get(pk=origin_id)
    if not item.pending:
        return item.event
    data = parse_entry(item.pending)
    event = item.event
    if event is None and not separate:
        event = item.candidate or duplicate(data)
    linked_duplicate = event is not None and item.event_id is None
    old = snapshot(event) if event else {}
    if event is None:
        event = Event(**event_fields(data))
    if not linked_duplicate:
        if event.price_info:
            if data["price"] is None and data["registration_url"] == event.registration_url:
                data["price"] = event.price
            else:
                event.price_info = {}
        for name, value in event_fields(data).items():
            setattr(event, name, value)
        event.status = Event.Status.CANCELLED if data["cancelled"] else Event.Status.PUBLISHED
        event.verified_at = timezone.now()
        event.save()
        set_tags(event, data["tags"])
    elif event.status == Event.Status.DRAFT and not data["cancelled"]:
        event.status = Event.Status.PUBLISHED
        event.verified_at = timezone.now()
        event.save(update_fields=["status", "verified_at"])
    item.event = event
    item.candidate = None
    item.confirmed = item.pending
    item.pending = {}
    item.source_url = data["source_url"]
    item.verified_at = timezone.now()
    item.save()
    after_edit(event, old)
    return event
