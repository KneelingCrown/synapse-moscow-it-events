import asyncio
from datetime import time, timedelta, timezone as utc
from uuid import uuid4

from aiogram import Bot
from aiogram.exceptions import TelegramAPIError
from aiogram.types import InlineQueryResultArticle, InputTextMessageContent
from aiogram.utils.token import TokenValidationError
from django.conf import settings
from urllib.parse import urlencode

from django.db import transaction
from django.http import HttpResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .api_errors import Problem
from .catalog import MOSCOW, instant, moscow_iso, paginated, visible_events
from .models import Event, Favorite, Notification, Profile, Reminder
from .teams import start_link, validated

DURATIONS = {"week": timedelta(days=7), "day": timedelta(days=1),
             "3h": timedelta(hours=3), "1h": timedelta(hours=1)}
PRESETS = [*DURATIONS, "morning", "custom"]


class ReminderInput(serializers.Serializer):
    event_id = serializers.IntegerField(min_value=1, max_value=2**63 - 1)
    kind = serializers.ChoiceField(choices=["event", "deadline"], default="event")
    preset = serializers.ChoiceField(choices=PRESETS, default="custom")
    scheduled_at = serializers.DateTimeField(required=False)


def preset_time(target, preset):
    if preset == "morning":
        return instant(target.astimezone(MOSCOW).date(), time(9))
    return target - DURATIONS[preset]


def scheduled_for(event, values):
    if event.status != Event.Status.PUBLISHED:
        raise Problem(409, "event_unavailable", "Событие недоступно для напоминаний.")
    target = event.starts_at
    if values["kind"] == "deadline":
        target = event.registration_deadline
        if not target or target <= timezone.now():
            raise Problem(409, "deadline_closed", "Срок регистрации неизвестен или уже прошёл.")
    if values["preset"] == "custom":
        when = values.get("scheduled_at")
        if when is None:
            raise serializers.ValidationError({"scheduled_at": "Укажите время напоминания."})
    else:
        when = preset_time(target, values["preset"])
    if when <= timezone.now() or when >= target:
        raise serializers.ValidationError({"scheduled_at": "Выберите будущее время до начала или дедлайна."})
    return when


def serialize_reminder(reminder):
    return {"id": reminder.pk, "event_id": reminder.event_id, "kind": reminder.kind,
            "preset": reminder.preset, "scheduled_at": moscow_iso(reminder.scheduled_at),
            "state": reminder.state, "needs_review": reminder.needs_review}


@api_view(["GET", "POST"])
@transaction.atomic
def reminders(request):
    if request.method == "GET":
        query = Reminder.objects.filter(user=request.user).order_by("scheduled_at", "pk")
        return paginated(request, query, serialize_reminder)
    values = validated(ReminderInput, request.data)
    event = get_object_or_404(visible_events(request.user), pk=values["event_id"])
    if values["kind"] == "deadline" and not Favorite.objects.filter(user=request.user, event=event).exists():
        raise Problem(409, "favorite_required", "Сначала сохраните мероприятие.")
    when = scheduled_for(event, values)
    reminder, created = Reminder.objects.get_or_create(
        user=request.user, event=event, kind=values["kind"], scheduled_at=when,
        defaults={"preset": values["preset"]},
    )
    if reminder.state == Reminder.State.CANCELLED:
        reminder.state = Reminder.State.PENDING
        reminder.preset = values["preset"]
        reminder.needs_review = False
        reminder.save(update_fields=["state", "preset", "needs_review"])
    return Response(serialize_reminder(reminder), status=201 if created else 200)


@api_view(["PATCH", "DELETE"])
@transaction.atomic
def reminder_detail(request, reminder_id):
    reminder = get_object_or_404(Reminder.objects.select_related("event"), user=request.user, pk=reminder_id)
    if request.method == "DELETE":
        if reminder.state == Reminder.State.PENDING:
            reminder.state = Reminder.State.CANCELLED
            reminder.save(update_fields=["state"])
        elif reminder.state != Reminder.State.CANCELLED:
            raise Problem(409, "reminder_closed", "Напоминание уже обработано.")
        return Response(status=204)
    if reminder.state != Reminder.State.PENDING:
        raise Problem(409, "reminder_closed", "Напоминание уже обработано.")
    changes = validated(ReminderInput, request.data, partial=True)
    if (changes.get("event_id", reminder.event_id) != reminder.event_id or
            changes.get("kind", reminder.kind) != reminder.kind):
        raise serializers.ValidationError({"event_id": "Событие и тип напоминания изменяются при создании."})
    preset = changes.get("preset", "custom" if "scheduled_at" in changes else reminder.preset)
    when = scheduled_for(reminder.event, {
        "kind": reminder.kind, "preset": preset,
        "scheduled_at": changes.get("scheduled_at", reminder.scheduled_at),
    })
    if Reminder.objects.filter(user=request.user, event=reminder.event, kind=reminder.kind,
                               scheduled_at=when).exclude(pk=reminder.pk).exists():
        raise Problem(409, "reminder_exists", "Напоминание на это время уже есть.")
    reminder.scheduled_at = when
    reminder.preset = preset
    reminder.needs_review = False
    reminder.save(update_fields=["scheduled_at", "preset", "needs_review"])
    return Response(serialize_reminder(reminder))


def ics_escape(value):
    return (value.replace("\\", "\\\\").replace("\r\n", "\n").replace("\r", "\n")
            .replace("\n", "\\n").replace(",", "\\,").replace(";", "\\;"))


def ics_fold(line):
    lines = []
    part = ""
    size = 0
    for char in line:
        width = len(char.encode())
        if size + width > 75:
            lines.append(part)
            part, size = " ", 1
        part += char
        size += width
    return "\r\n".join([*lines, part])


def utc_stamp(value):
    return value.astimezone(utc.utc).strftime("%Y%m%dT%H%M%SZ")


class CalendarInput(serializers.Serializer):
    duration_minutes = serializers.IntegerField(min_value=15, max_value=1440, default=60)


def export_times(event, values):
    duration = validated(CalendarInput, values)["duration_minutes"]
    return event.starts_at, event.ends_at or (event.starts_at + timedelta(minutes=duration))


@api_view(["GET"])
@permission_classes([AllowAny])
def calendar_ics(request, event_id):
    event = get_object_or_404(visible_events(request.user), pk=event_id)
    start, end = export_times(event, request.query_params)
    lines = [
        "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SYNAPSE//IT Events//RU",
        "BEGIN:VEVENT", f"UID:event-{event.pk}@synapse.local", f"DTSTAMP:{utc_stamp(timezone.now())}",
        f"DTSTART:{utc_stamp(start)}", f"DTEND:{utc_stamp(end)}",
        f"SUMMARY:{ics_escape(event.title)}", f"LOCATION:{ics_escape(event.venue or event.online_url)}",
        f"DESCRIPTION:{ics_escape(event.description)}",
    ]
    if event.registration_url:
        lines.append(f"URL:{ics_escape(event.registration_url)}")
    if event.status == Event.Status.CANCELLED:
        lines.append("STATUS:CANCELLED")
    lines += ["END:VEVENT", "END:VCALENDAR", ""]
    response = HttpResponse("\r\n".join(map(ics_fold, lines)), content_type="text/calendar; charset=utf-8")
    response["Content-Disposition"] = f'attachment; filename="synapse-event-{event_id}.ics"'
    return response


@api_view(["GET"])
@permission_classes([AllowAny])
def google_calendar(request, event_id):
    event = get_object_or_404(visible_events(request.user), pk=event_id)
    start, end = export_times(event, request.query_params)
    query = urlencode({
        "action": "TEMPLATE", "text": event.title, "dates": f"{utc_stamp(start)}/{utc_stamp(end)}",
        "details": "\n".join(filter(None, [event.description, event.registration_url])),
        "location": event.venue or event.online_url, "ctz": "Europe/Moscow",
    })
    return Response({"url": f"https://calendar.google.com/calendar/render?{query}",
                     "duration_is_estimate": event.ends_at is None})


@api_view(["GET"])
def notifications(request):
    query = Notification.objects.filter(user=request.user).order_by("-pk")
    return paginated(request, query, lambda item: {
        "id": item.pk, "event_id": item.event_id, "proposal_id": item.proposal_id,
        "message": item.message, "state": item.state,
    })


@api_view(["GET"])
@permission_classes([AllowAny])
def changes(request, event_id):
    event = get_object_or_404(visible_events(request.user), pk=event_id)
    return paginated(request, event.changes.order_by("-pk"), lambda change: {
        "id": change.pk, "old": change.old, "new": change.new, "created_at": moscow_iso(change.created_at),
    })


@api_view(["GET"])
@permission_classes([AllowAny])
def share(request, event_id):
    event = get_object_or_404(visible_events(request.user), pk=event_id)
    parameter = f"event_{event.pk}"
    return Response({
        "title": event.title, "starts_at": moscow_iso(event.starts_at), "venue": event.venue or None,
        "start_param": parameter, "url": start_link(parameter) or event.registration_url or None,
    })


async def prepare_share(token, telegram_id, event, url):
    local = event.starts_at.astimezone(MOSCOW)
    text = "\n".join(filter(None, [event.title, local.strftime("%d.%m.%Y %H:%M МСК"), event.venue, url]))
    async with Bot(token) as bot:
        return await bot.save_prepared_inline_message(
            user_id=telegram_id,
            result=InlineQueryResultArticle(
                id=uuid4().hex, title=event.title[:128],
                input_message_content=InputTextMessageContent(message_text=text),
            ),
            allow_user_chats=True, allow_group_chats=True, allow_channel_chats=True,
        )


@api_view(["POST"])
def prepare_event_share(request, event_id):
    event = get_object_or_404(visible_events(request.user), pk=event_id)
    profile = Profile.objects.filter(user=request.user).first()
    url = start_link(f"event_{event.pk}")
    if not (settings.TELEGRAM_BOT_TOKEN and not settings.SYNAPSE_DEMO and url and
            profile and profile.telegram_id):
        raise Problem(503, "share_unavailable", "Скопируйте ссылку или повторите из Telegram.")
    try:
        prepared = asyncio.run(prepare_share(settings.TELEGRAM_BOT_TOKEN, profile.telegram_id, event, url))
    except (TelegramAPIError, TokenValidationError, TimeoutError, OSError):
        raise Problem(503, "share_unavailable", "Telegram недоступен. Скопируйте ссылку.") from None
    return Response({"id": prepared.id, "expires_at": moscow_iso(prepared.expiration_date)})
