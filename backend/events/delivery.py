from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from .models import Event, Notification, Profile, Proposal, Reminder

State = Reminder.State


@transaction.atomic
def queue_due():
    now = timezone.now()
    Proposal.objects.filter(status=Proposal.Status.OPEN, deadline__lte=now).update(
        status=Proposal.Status.EXPIRED,
    )
    stale = Notification.objects.filter(
        state=State.PROCESSING, updated_at__lt=now - timedelta(minutes=5),
    )
    Reminder.objects.filter(pk__in=stale.exclude(reminder=None).values("reminder_id"),
                            state=State.PROCESSING).update(state=State.UNKNOWN)
    stale.update(state=State.UNKNOWN)
    for reminder in Reminder.objects.select_related("event").filter(
            state=State.PENDING, needs_review=False, scheduled_at__lte=now).order_by("scheduled_at", "pk")[:100]:
        event = reminder.event
        cutoff = event.registration_deadline if reminder.kind == "deadline" else event.starts_at
        if event.status != Event.Status.PUBLISHED or not cutoff or now >= cutoff:
            reminder.state = State.CANCELLED
            reminder.save(update_fields=["state"])
            continue
        label = "Скоро закрывается регистрация" if reminder.kind == "deadline" else "Скоро начнётся"
        item, _ = Notification.objects.get_or_create(
            user=reminder.user, key=f"reminder:{reminder.pk}",
            defaults={"event": event, "reminder": reminder,
                      "message": f"{label} «{event.title}»."},
        )
        if item.state == State.CANCELLED:
            item.state = State.PENDING
            item.save(update_fields=["state", "updated_at"])


@transaction.atomic
def claim_next(demo=False):
    item = Notification.objects.select_related("reminder", "event").filter(
        state=State.PENDING,
    ).order_by("pk").first()
    if not item:
        return None
    if item.reminder_id and (
            item.reminder.state != State.PENDING or item.reminder.needs_review or
            item.event.status != Event.Status.PUBLISHED or item.reminder.scheduled_at > timezone.now()):
        # Remove a stale queue entry after a manual edit so it can be re-enqueued.
        if item.reminder.state == State.PENDING:
            item.delete()
            return False
        mark_finished(item, State.CANCELLED)
        return False

    profile = Profile.objects.filter(user=item.user).first()
    if demo:
        mark_finished(item, State.DEMO if profile and profile.notify else State.SKIPPED)
        return False
    if (not profile or not profile.notify or not profile.bot_can_message or
            not profile.telegram_id):
        mark_finished(item, State.SKIPPED)
        return False

    mark_finished(item, State.PROCESSING)
    return item, profile.telegram_id


@transaction.atomic
def mark_finished(item, state):
    item.state = state
    item.save(update_fields=["state", "updated_at"])
    if item.reminder_id:
        Reminder.objects.filter(pk=item.reminder_id).update(state=state)
