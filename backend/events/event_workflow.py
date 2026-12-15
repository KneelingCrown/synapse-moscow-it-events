from django.db import transaction
from django.utils import timezone

from .catalog import filter_events, moscow_iso, parsed_filters, upcoming_events
from .models import Event, EventChange, Favorite, Notification, PersonalPlan, Proposal, Reminder, SavedSearch
from .reminders import preset_time


def snapshot(event):
    return {
        "starts_at": moscow_iso(event.starts_at), "ends_at": moscow_iso(event.ends_at),
        "venue": event.venue or None, "status": event.status,
        "registration_deadline": moscow_iso(event.registration_deadline),
    }


def radar_notifications(event, now):
    query = upcoming_events(now=now).filter(pk=event.pk)
    already = set()
    for search in SavedSearch.objects.filter(active=True, active_since__lte=now).order_by("pk"):
        if search.user_id not in already and filter_events(query, parsed_filters(search.filters), now).exists():
            Notification.objects.get_or_create(
                user_id=search.user_id, key=f"event:{event.pk}:published",
                defaults={"event": event, "message": f"Радар нашёл «{event.title}»."},
            )
            already.add(search.user_id)


def sync_reminders(event, changed):
    upcoming = Reminder.objects.filter(event=event, state=Reminder.State.PENDING)
    if event.status == Event.Status.CANCELLED:
        upcoming.update(state=Reminder.State.CANCELLED)
        Proposal.objects.filter(event=event, status=Proposal.Status.OPEN).update(status=Proposal.Status.CANCELLED)
        Notification.objects.filter(event=event, state=Reminder.State.PENDING, reminder__isnull=False).update(
            state=Reminder.State.CANCELLED,
        )
        return
    now = timezone.now()
    if {"starts_at", "registration_deadline"} & changed:
        deadline = min(event.starts_at, event.registration_deadline or event.starts_at)
        Proposal.objects.filter(event=event, status=Proposal.Status.OPEN).update(
            deadline=deadline, status=Proposal.Status.EXPIRED if deadline <= now else Proposal.Status.OPEN,
        )
    for reminder in upcoming.order_by("pk"):
        relevant_field = "registration_deadline" if reminder.kind == "deadline" else "starts_at"
        if relevant_field not in changed:
            continue
        target = event.registration_deadline if reminder.kind == "deadline" else event.starts_at
        if not target or target <= now:
            reminder.state = Reminder.State.CANCELLED
        elif reminder.preset == "custom":
            reminder.needs_review = True
            if reminder.scheduled_at >= target:
                reminder.state = Reminder.State.CANCELLED
        else:
            revised = preset_time(target, reminder.preset)
            existing = Reminder.objects.filter(
                user=reminder.user, event=event, kind=reminder.kind, scheduled_at=revised,
            ).exclude(pk=reminder.pk)
            if revised <= now or revised >= target or existing.exists():
                reminder.state = Reminder.State.CANCELLED
            else:
                reminder.scheduled_at = revised
        reminder.save(update_fields=["state", "needs_review", "scheduled_at"])


@transaction.atomic
def after_edit(event, old):
    now = timezone.now()
    status = event.status
    if status == Event.Status.PUBLISHED and event.first_published_at is None:
        Event.objects.filter(pk=event.pk).update(first_published_at=now)
        event.first_published_at = now
        radar_notifications(event, now)

    new = snapshot(event)
    changed = {key for key, value in new.items() if old.get(key) != value}
    if old and old.get("status") != Event.Status.DRAFT and changed:
        revision = EventChange.objects.create(
            event=event, old={key: old[key] for key in sorted(changed)},
            new={key: new[key] for key in sorted(changed)},
        )
        sync_reminders(event, changed)
        recipients = set(Favorite.objects.filter(event=event).values_list("user_id", flat=True))
        recipients.update(PersonalPlan.objects.filter(event=event).values_list("user_id", flat=True))
        recipients.update(Reminder.objects.filter(event=event).values_list("user_id", flat=True))
        recipients.update(Proposal.objects.filter(
            event=event, status=Proposal.Status.ACCEPTED,
            team__members__user__isnull=False,
        ).values_list("team__members__user_id", flat=True))
        Notification.objects.bulk_create([
            Notification(user_id=user_id, event=event, key=f"event:{event.pk}:change:{revision.pk}",
                         message=f"Обновилось мероприятие «{event.title}».")
            for user_id in recipients
        ], ignore_conflicts=True)
