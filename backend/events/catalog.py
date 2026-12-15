from datetime import datetime, time, timedelta
from zoneinfo import ZoneInfo

from django.db.models import Case, Count, Exists, F, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.pagination import PageNumberPagination
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from django.shortcuts import get_object_or_404

from .models import Event, Favorite, PersonalPlan, Preference
from .normalization import normalize

MOSCOW = ZoneInfo("Europe/Moscow")
MULTI_FIELDS = {"type", "tag", "format", "metro", "district", "level", "registration"}
SORTS = {
    "starts_at": F("starts_at").asc(),
    "price": F("price").asc(nulls_last=True),
    "deadline": F("registration_deadline").asc(nulls_last=True),
    "registration_deadline": F("registration_deadline").asc(nulls_last=True),
    "popularity": F("plans_count").desc(),
    "scale": F("expected_attendance").desc(nulls_last=True),
}


def instant(day, at=time.min):
    return datetime.combine(day, at, tzinfo=MOSCOW)


def weekend(now):
    today = now.astimezone(MOSCOW).date()
    saturday = today - timedelta(days=1) if today.weekday() == 6 else (
        today + timedelta(days=(5 - today.weekday()) % 7)
    )
    return saturday, saturday + timedelta(days=1)


class EventFilters(serializers.Serializer):
    q = serializers.CharField(required=False, allow_blank=True, max_length=160)
    type = serializers.ListField(child=serializers.ChoiceField(choices=Event.Type.values), required=False, max_length=20)
    tag = serializers.ListField(child=serializers.CharField(max_length=48), required=False, max_length=20)
    format = serializers.ListField(child=serializers.ChoiceField(choices=Event.Format.values), required=False, max_length=20)
    metro = serializers.ListField(child=serializers.CharField(max_length=100), required=False, max_length=20)
    district = serializers.ListField(child=serializers.CharField(max_length=100), required=False, max_length=20)
    level = serializers.ListField(child=serializers.CharField(max_length=40), required=False, max_length=20)
    registration = serializers.ListField(child=serializers.ChoiceField(choices=Event.Registration.values), required=False, max_length=3)
    date_from = serializers.DateField(required=False)
    date_to = serializers.DateField(required=False)
    time_from = serializers.TimeField(required=False)
    price_max = serializers.IntegerField(min_value=0, max_value=10**9, required=False)
    team_size = serializers.IntegerField(min_value=1, max_value=1000, required=False)
    sort = serializers.ChoiceField(choices=list(SORTS), default="starts_at")
    quick = serializers.ChoiceField(choices=["today", "tomorrow", "weekend"], required=False)
    class_end = serializers.TimeField(required=False)
    travel_minutes = serializers.IntegerField(min_value=0, max_value=720, required=False)

    def validate(self, data):
        if "date_from" in data and "date_to" in data and data["date_from"] > data["date_to"]:
            raise serializers.ValidationError({"date_to": "Дата окончания раньше начала."})
        if any(data.get(field) and data[field].year > 9998 for field in ("date_from", "date_to")):
            raise serializers.ValidationError({"date_to": "Укажите допустимую дату."})
        if "class_end" in data and "date_from" not in data:
            raise serializers.ValidationError({"date_from": "Укажите день занятий."})
        return data


def parsed_filters(values):
    data = values
    if hasattr(values, "getlist"):
        data = {
            field: values.getlist(field) if field in MULTI_FIELDS else values[field]
            for field in EventFilters().fields if field in values
        }
    serializer = EventFilters(data=data)
    serializer.is_valid(raise_exception=True)
    return serializer.validated_data


def plans_count_for(event_ref="pk"):
    # Count independently of catalog tag joins so matching several tags can't inflate the total.
    totals = PersonalPlan.objects.filter(event_id=OuterRef(event_ref)).order_by().values("event_id")
    totals = totals.annotate(total=Count("user_id")).values("total")
    return Coalesce(Subquery(totals), Value(0))


def visible_events(user=None):
    query = Event.objects.exclude(status=Event.Status.DRAFT).annotate(
        plans_count=plans_count_for(),
    ).prefetch_related("tags", "origins__source")
    if user is not None and user.is_authenticated:
        return query.annotate(saved=Exists(Favorite.objects.filter(user=user, event=OuterRef("pk"))))
    return query.annotate(saved=Value(False))


def upcoming_events(user=None, now=None):
    now = now or timezone.now()
    return visible_events(user).filter(status=Event.Status.PUBLISHED).annotate(
        catalog_end=Coalesce("ends_at", "starts_at"),
        registration_now=Case(
            When(Q(registration_deadline__lte=now) | Q(catalog_end__lte=now),
                 then=Value("closed")),
            default=F("registration"),
        ),
    ).filter(catalog_end__gt=now)


def filter_events(query, filters, now=None):
    now = now or timezone.now()
    for field in ("type", "format", "registration"):
        if choices := filters.get(field):
            query = query.filter(**{("registration_now" if field == "registration" else field) + "__in": choices})
    if terms := filters.get("tag"):
        query = query.filter(tags__key__in=[normalize(term) for term in terms])
    if search := normalize(filters.get("q")):
        query = query.filter(Q(title_key__contains=search) | Q(tags__key__contains=search))
    first, last = filters.get("date_from"), filters.get("date_to")
    if quick := filters.get("quick"):
        today = now.astimezone(MOSCOW).date()
        if quick == "weekend":
            lower, upper = weekend(now)
        else:
            lower = upper = today + timedelta(days=int(quick == "tomorrow"))
        first, last = max(first or lower, lower), min(last or upper, upper)
    if first:
        query = query.filter(starts_at__gte=instant(first))
    if last:
        query = query.filter(starts_at__lt=instant(last + timedelta(days=1)))
    if "time_from" in filters:
        query = query.filter(starts_at__time__gte=filters["time_from"])
    if "class_end" in filters:
        day = filters["date_from"]
        minimum = instant(day, filters["class_end"]) + timedelta(minutes=filters.get("travel_minutes", 0))
        query = query.filter(starts_at__gte=minimum, starts_at__lt=instant(day + timedelta(days=1)),
                             format__in=["offline", "hybrid"])
    if "price_max" in filters:
        query = query.filter(price__lte=filters["price_max"])
    if "team_size" in filters:
        size = filters["team_size"]
        query = query.filter(Q(team_min__isnull=True) | Q(team_min__lte=size),
                             Q(team_max__isnull=True) | Q(team_max__gte=size))
    wanted = {field: {normalize(item) for item in filters[field]}
              for field in ("metro", "district", "level") if filters.get(field)}
    if wanted:
        matches = []
        for pk, metro, district, levels in query.prefetch_related(None).values_list("pk", "metro", "district", "levels").iterator():
            values = {"metro": {normalize(metro)}, "district": {normalize(district)},
                      "level": {normalize(level) for level in levels}}
            if all(values[key] & choices or (key == "level" and "any" in values[key])
                   for key, choices in wanted.items()):
                matches.append(pk)
        query = query.filter(pk__in=matches)
    sorting = filters.get("sort", "starts_at")
    if sorting == "starts_at":
        return query.distinct().order_by("starts_at", "pk")
    return query.distinct().order_by(SORTS[sorting], "starts_at", "pk")


def moscow_iso(value):
    return value.astimezone(MOSCOW).isoformat() if value is not None else None


def serialize_event(event, detailed=False, *, plans_count=None):
    if plans_count is None:
        plans_count = event.plans_count
    data = {
        "id": event.pk, "title": event.title, "starts_at": moscow_iso(event.starts_at),
        "ends_at": moscow_iso(event.ends_at), "price": event.price,
        "price_label": event.price_info.get("label") or None,
        "type": event.type, "format": event.format or None, "metro": event.metro or None,
        "district": event.district or None, "venue": event.venue or None,
        "organizer": event.organizer, "registration": event.registration_at(),
        "registration_deadline": moscow_iso(event.registration_deadline), "status": event.status,
        "tags": [tag.name for tag in event.tags.all()], "is_favorite": getattr(event, "saved", False),
        "cover_url": event.cover_url or None,
        "plans_count": plans_count, "expected_attendance": event.expected_attendance,
        "is_large": event.is_large,
    }
    if detailed:
        data.update({
            "price_details": event.price_info.get("details") or None,
            "description": event.description, "registration_url": event.registration_url or None,
            "online_url": event.online_url or None, "requirements": event.requirements,
            "team_min": event.team_min, "team_max": event.team_max, "levels": event.levels,
            "goals": event.goals, "required_skills": event.required_skills,
            "captain_instructions": event.captain_instructions or None,
            "verified_at": moscow_iso(event.verified_at),
            "sources": [
                {"name": origin.source.name, "url": origin.source_url,
                 "verified_at": moscow_iso(origin.verified_at), "demo": origin.source.demo}
                for origin in event.origins.all() if origin.verified_at
            ],
        })
    return data


class Page(PageNumberPagination):
    page_size = 20


def paginated(request, query, mapper):
    page = Page()
    return page.get_paginated_response([mapper(item) for item in page.paginate_queryset(query, request)])


@api_view(["GET"])
@permission_classes([AllowAny])
def events(request):
    return paginated(request, filter_events(upcoming_events(request.user), parsed_filters(request.query_params)), serialize_event)


@api_view(["GET"])
@permission_classes([AllowAny])
def event_detail(request, event_id):
    return Response(serialize_event(get_object_or_404(visible_events(request.user), pk=event_id), detailed=True))


def preferences_for(user):
    if user.is_authenticated:
        return Preference.objects.filter(user=user).values_list("values", flat=True).first() or {}
    return {}


def overlap(first, second):
    return bool({normalize(item) for item in first} & {normalize(item) for item in second})


def event_match(event, preferences):
    local_time = event.starts_at.astimezone(MOSCOW).time()
    time_from = preferences.get("time_from")
    time_to = preferences.get("time_to")
    criteria = [
        ("interests", 30, preferences.get("interests"), list(event.tags.all()),
         lambda: overlap(preferences["interests"], [tag.name for tag in event.tags.all()])),
        ("level", 20, preferences.get("level"), event.levels,
         lambda: normalize(preferences["level"]) in {normalize(level) for level in event.levels} or "any" in event.levels),
        ("goals", 20, preferences.get("goals"), event.goals, lambda: overlap(preferences["goals"], event.goals)),
        ("time", 10, time_from or time_to, local_time,
         lambda: (not time_from or local_time >= time.fromisoformat(time_from)) and
                 (not time_to or local_time <= time.fromisoformat(time_to))),
        ("budget", 10, preferences.get("budget"), event.price, lambda: event.price <= preferences["budget"]),
        ("format", 10, preferences.get("formats"), event.format, lambda: event.format in preferences["formats"]),
    ]
    matched, missing, unknown = [], [], []
    total = known = points = 0
    for name, weight, want, have, compute in criteria:
        if want in (None, "", []):
            continue
        total += weight
        if have in (None, "", []):
            unknown.append(name)
        else:
            known += weight
            if compute():
                matched.append(name)
                points += weight
            else:
                missing.append(name)
    return {
        "score": (100 * points * 2 + known) // (2 * known) if known and known * 2 >= total else None,
        "matched": matched, "missing": missing, "unknown": unknown,
        "checked_count": len(matched) + len(missing), "criteria_count": len(matched) + len(missing) + len(unknown),
        "insufficient_data": bool(total and known * 2 < total),
    }


@api_view(["GET"])
@permission_classes([AllowAny])
def match(request, event_id):
    event = get_object_or_404(visible_events(request.user), pk=event_id)
    return Response(event_match(event, preferences_for(request.user)))


@api_view(["GET"])
@permission_classes([AllowAny])
def feed(request):
    now = timezone.now()
    query = filter_events(upcoming_events(request.user, now), parsed_filters(request.query_params), now)
    preferences = preferences_for(request.user)
    items = list(query)
    available = [event for event in items if event.registration_at(now) != Event.Registration.CLOSED]
    if "hard_budget" in preferences:
        available = [event for event in available if event.price is not None and
                     event.price <= preferences["hard_budget"]]
    if preferences:
        scored = [(event, event_match(event, preferences)["score"]) for event in available]
        available = [event for event, _ in sorted(
            scored, key=lambda pair: (-(pair[1] if pair[1] is not None else -1), pair[0].starts_at, pair[0].pk)
        )]
    low, high = weekend(now)
    sections = {
        "for_you": available,
        "weekend": [event for event in items if low <= event.starts_at.astimezone(MOSCOW).date() <= high],
        "registration_ending": sorted(
            (event for event in available if event.registration_deadline and
             now < event.registration_deadline <= now + timedelta(days=7)),
            key=lambda event: event.registration_deadline,
        ),
    }
    return Response({
        "sections": [{"key": name, "results": [serialize_event(event) for event in events[:20]]}
                     for name, events in sections.items() if events]
    })
