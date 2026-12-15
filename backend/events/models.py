from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from .normalization import normalize, validate_team_tag

User = settings.AUTH_USER_MODEL


class Profile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="synapse_profile")
    telegram_id = models.PositiveBigIntegerField(unique=True, null=True, blank=True)
    display_name = models.CharField(max_length=128)
    telegram_username = models.CharField(max_length=64, blank=True)
    photo_url = models.URLField(max_length=500, blank=True)
    notify = models.BooleanField(default=False)
    bot_can_message = models.BooleanField(default=False)
    share_skills = models.BooleanField(default=False)
    skills = models.JSONField(default=list, blank=True)


class Preference(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name="synapse_preference")
    values = models.JSONField(default=dict, blank=True)


class Tag(models.Model):
    name = models.CharField(max_length=48)
    key = models.CharField(max_length=112, unique=True, editable=False)

    def save(self, *args, **kwargs):
        self.key = normalize(self.name)
        return super().save(*args, **kwargs)

    def __str__(self):
        return self.name


class Event(models.Model):
    LARGE_ATTENDANCE = 500

    class Status(models.TextChoices):
        DRAFT = "draft", "Черновик"
        PUBLISHED = "published", "Опубликовано"
        CANCELLED = "cancelled", "Отменено"

    class Type(models.TextChoices):
        CONFERENCE = "conference", "Конференция"
        MEETUP = "meetup", "Митап"
        HACKATHON = "hackathon", "Хакатон"
        WEBINAR = "webinar", "Вебинар"
        WORKSHOP = "workshop", "Воркшоп"
        FORUM = "forum", "Форум"
        OTHER = "other", "Другое"

    class Format(models.TextChoices):
        OFFLINE = "offline", "Очно"
        ONLINE = "online", "Онлайн"
        HYBRID = "hybrid", "Очно и онлайн"

    class Registration(models.TextChoices):
        OPEN = "open", "Открыта"
        CLOSED = "closed", "Закрыта"
        UNKNOWN = "unknown", "Неизвестно"

    title = models.CharField(max_length=300)
    title_key = models.CharField(max_length=650, editable=False, db_index=True)
    description = models.TextField(blank=True)
    organizer = models.CharField(max_length=160)
    organizer_key = models.CharField(max_length=350, editable=False)
    type = models.CharField(max_length=24, choices=Type.choices, default=Type.OTHER)
    format = models.CharField(max_length=12, choices=Format.choices, blank=True)
    starts_at = models.DateTimeField(db_index=True)
    ends_at = models.DateTimeField(null=True, blank=True)
    venue = models.CharField(max_length=250, blank=True)
    district = models.CharField(max_length=100, blank=True)
    metro = models.CharField(max_length=100, blank=True)
    price_info = models.JSONField(default=dict, blank=True, editable=False)
    price = models.PositiveIntegerField(null=True, blank=True)
    expected_attendance = models.PositiveIntegerField(
        null=True, blank=True, validators=[MinValueValidator(1)],
    )
    registration_url = models.URLField(max_length=1000, blank=True)
    online_url = models.URLField(max_length=1000, blank=True)
    cover_url = models.URLField(max_length=1000, blank=True)
    registration_deadline = models.DateTimeField(null=True, blank=True)
    registration = models.CharField(
        max_length=12, choices=Registration.choices, default=Registration.UNKNOWN
    )
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.DRAFT)
    requirements = models.TextField(blank=True)
    team_min = models.PositiveSmallIntegerField(null=True, blank=True)
    team_max = models.PositiveSmallIntegerField(null=True, blank=True)
    levels = models.JSONField(default=list, blank=True)
    goals = models.JSONField(default=list, blank=True)
    required_skills = models.JSONField(default=list, blank=True)
    captain_instructions = models.TextField(blank=True)
    verified_at = models.DateTimeField(null=True, blank=True)
    first_published_at = models.DateTimeField(null=True, blank=True)
    tags = models.ManyToManyField(Tag, blank=True)

    class Meta:
        ordering = ["starts_at", "id"]
        indexes = [models.Index(fields=["title_key", "starts_at", "organizer_key"])]
        constraints = [
            models.CheckConstraint(
                condition=Q(ends_at__isnull=True) | Q(ends_at__gt=F("starts_at")),
                name="event_end_after_start",
            ),
            models.CheckConstraint(
                condition=Q(team_min__isnull=True) | Q(team_max__isnull=True) |
                Q(team_min__lte=F("team_max")), name="event_team_range",
            ),
            models.CheckConstraint(
                condition=Q(expected_attendance__isnull=True) | Q(expected_attendance__gt=0),
                name="event_expected_attendance_positive",
            ),
        ]

    def save(self, *args, **kwargs):
        self.title_key = normalize(self.title)
        self.organizer_key = normalize(self.organizer)
        if kwargs.get("update_fields") is not None:
            kwargs["update_fields"] = {*kwargs["update_fields"], "title_key", "organizer_key"}
        return super().save(*args, **kwargs)

    @property
    def is_large(self):
        return self.expected_attendance is not None and self.expected_attendance >= self.LARGE_ATTENDANCE

    def registration_at(self, now=None):
        now = now or timezone.now()
        if (self.status == self.Status.CANCELLED or
                (self.registration_deadline and self.registration_deadline <= now) or
                (self.ends_at or self.starts_at) <= now):
            return self.Registration.CLOSED
        return self.registration

    def __str__(self):
        return self.title


class Source(models.Model):
    slug = models.SlugField(unique=True)
    name = models.CharField(max_length=120)
    url = models.URLField(blank=True)
    demo = models.BooleanField(default=False)

    def __str__(self):
        return self.name


class EventOrigin(models.Model):
    event = models.ForeignKey(
        Event, on_delete=models.CASCADE, related_name="origins", null=True, blank=True
    )
    candidate = models.ForeignKey(
        Event, on_delete=models.SET_NULL, related_name="origin_candidates", null=True, blank=True
    )
    source = models.ForeignKey(Source, on_delete=models.PROTECT)
    external_key = models.CharField(max_length=250)
    source_url = models.URLField(max_length=1000)
    reported_url = models.URLField(max_length=1000, blank=True)
    verified_at = models.DateTimeField(null=True, blank=True)
    confirmed = models.JSONField(default=dict, blank=True)
    pending = models.JSONField(default=dict, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["source", "external_key"], name="origin_source_key")]

    def __str__(self):
        return f"{self.source}: {self.external_key}"


class Favorite(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    event = models.ForeignKey(Event, on_delete=models.CASCADE)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "event"], name="favorite_user_event")]


class PersonalPlan(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    event = models.ForeignKey(Event, on_delete=models.CASCADE)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "event"], name="personal_plan_user_event")]


class Attendance(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    event = models.ForeignKey(Event, on_delete=models.CASCADE)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "event"], name="attendance_user_event")]


class Collection(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    name = models.CharField(max_length=70)
    events = models.ManyToManyField(Event, blank=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "name"], name="collection_user_name")]


class Friendship(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Ожидает"
        ACCEPTED = "accepted", "Принята"
        DECLINED = "declined", "Отклонена"

    user_low = models.ForeignKey(User, on_delete=models.CASCADE, related_name="+")
    user_high = models.ForeignKey(User, on_delete=models.CASCADE, related_name="+")
    requested_by = models.ForeignKey(User, on_delete=models.CASCADE, related_name="+")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user_low", "user_high"], name="friendship_pair"),
            models.CheckConstraint(condition=Q(user_low__lt=F("user_high")), name="friendship_sorted_pair"),
        ]


class FriendLink(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    token_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()


class Team(models.Model):
    name = models.CharField(max_length=80)
    tag = models.CharField(max_length=5, null=True, blank=True, validators=[validate_team_tag])
    description = models.CharField(max_length=500, blank=True)
    emoji = models.CharField(max_length=16, blank=True)
    avatar_url = models.URLField(max_length=1000, blank=True)


class TeamMember(models.Model):
    class Role(models.TextChoices):
        OWNER = "owner", "Владелец"
        ADMIN = "admin", "Администратор"
        MEMBER = "member", "Участник"

    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name="members")
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    role = models.CharField(max_length=12, choices=Role.choices, default=Role.MEMBER)
    tags = models.ManyToManyField("TeamTag", through="MemberTag", blank=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["team", "user"], name="team_member_pair"),
            models.UniqueConstraint(fields=["team"], condition=Q(role="owner"), name="team_single_owner"),
        ]


class TeamTag(models.Model):
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name="tags")
    name = models.CharField(max_length=24)
    emoji = models.CharField(max_length=16, blank=True)
    color = models.CharField(max_length=7)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["team", "name"], name="team_tag_name")]


class MemberTag(models.Model):
    member = models.ForeignKey(TeamMember, on_delete=models.CASCADE)
    tag = models.ForeignKey(TeamTag, on_delete=models.CASCADE)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["member", "tag"], name="member_tag_pair")]


class TeamInvitation(models.Model):
    team = models.ForeignKey(Team, on_delete=models.CASCADE)
    sender = models.ForeignKey(User, on_delete=models.CASCADE, related_name="+")
    recipient = models.ForeignKey(User, on_delete=models.CASCADE)
    expires_at = models.DateTimeField()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["team", "recipient"], name="one_team_invitation"),
        ]


class TeamInvite(models.Model):
    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name="invites")
    token_hash = models.CharField(max_length=64, unique=True)
    expires_at = models.DateTimeField()
    revoked = models.BooleanField(default=False)
    used_at = models.DateTimeField(null=True, blank=True)


class Proposal(models.Model):
    class Status(models.TextChoices):
        OPEN = "open", "Открыто"
        ACCEPTED = "accepted", "Согласовано"
        EXPIRED = "expired", "Не согласовано"
        CANCELLED = "cancelled", "Отменено"

    team = models.ForeignKey(Team, on_delete=models.CASCADE, related_name="proposals")
    event = models.ForeignKey(Event, on_delete=models.PROTECT)
    author = models.ForeignKey(User, on_delete=models.PROTECT)
    comment = models.CharField(max_length=300, blank=True)
    deadline = models.DateTimeField()
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.OPEN)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["team", "event"], condition=Q(status="open"), name="one_open_proposal"
            )
        ]


class ProposalMember(models.Model):
    proposal = models.ForeignKey(Proposal, on_delete=models.CASCADE, related_name="electors")
    user = models.ForeignKey(User, on_delete=models.PROTECT)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["proposal", "user"], name="proposal_elector_pair")]


class Vote(models.Model):
    class Choice(models.TextChoices):
        YES = "yes", "Иду"
        MAYBE = "maybe", "Думаю"
        NO = "no", "Не смогу"

    member = models.OneToOneField(ProposalMember, on_delete=models.CASCADE, related_name="vote")
    choice = models.CharField(max_length=6, choices=Choice.choices)


class TeamPlan(models.Model):
    proposal = models.OneToOneField(Proposal, on_delete=models.CASCADE, related_name="plan")
    created_at = models.DateTimeField(auto_now_add=True)


class Reminder(models.Model):
    class State(models.TextChoices):
        PENDING = "pending", "Ожидает"
        PROCESSING = "processing", "Обрабатывается"
        SENT = "sent", "Отправлено"
        CANCELLED = "cancelled", "Отменено"
        FAILED = "failed", "Ошибка"
        UNKNOWN = "unknown", "Результат неизвестен"
        DEMO = "demo", "Демо"
        SKIPPED = "skipped", "Без разрешения"

    user = models.ForeignKey(User, on_delete=models.CASCADE)
    event = models.ForeignKey(Event, on_delete=models.CASCADE)
    kind = models.CharField(max_length=16, default="event")
    preset = models.CharField(max_length=16, default="custom")
    scheduled_at = models.DateTimeField(db_index=True)
    state = models.CharField(max_length=12, choices=State.choices, default=State.PENDING)
    needs_review = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["user", "event", "kind", "scheduled_at"], name="reminder_moment")
        ]


class Notification(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    key = models.CharField(max_length=160)
    event = models.ForeignKey(Event, on_delete=models.CASCADE, null=True)
    proposal = models.ForeignKey(Proposal, on_delete=models.CASCADE, null=True)
    reminder = models.ForeignKey(Reminder, on_delete=models.SET_NULL, null=True)
    message = models.CharField(max_length=500)
    state = models.CharField(max_length=12, choices=Reminder.State.choices, default=Reminder.State.PENDING)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        constraints = [models.UniqueConstraint(fields=["user", "key"], name="notification_recipient_key")]


class EventChange(models.Model):
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name="changes")
    old = models.JSONField()
    new = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)


class SavedSearch(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE)
    name = models.CharField(max_length=70)
    filters = models.JSONField(default=dict)
    active = models.BooleanField(default=True)
    active_since = models.DateTimeField(default=timezone.now)
