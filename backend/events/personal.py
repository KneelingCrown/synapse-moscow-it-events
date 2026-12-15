import json
import secrets
from collections import Counter
from datetime import timedelta

from django.core.serializers.json import DjangoJSONEncoder
from django.db import IntegrityError, transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .api_errors import Problem
from .catalog import moscow_iso, paginated, parsed_filters, serialize_event, visible_events
from .models import Attendance, Collection, Favorite, FriendLink, Friendship, PersonalPlan, Preference, Profile, SavedSearch
from .models import TeamInvitation, TeamMember
from .teams import Roles, permitted, team_member, UserInput, TokenInput, start_link, token_hash, user_card, validated

SKILLS = ("backend", "frontend", "ui/ux", "ml", "data", "qa", "devops", "security", "mobile", "product")


class PreferenceInput(serializers.Serializer):
    interests = serializers.ListField(child=serializers.CharField(max_length=48), max_length=20, required=False)
    goals = serializers.ListField(child=serializers.CharField(max_length=48), max_length=20, required=False)
    level = serializers.CharField(max_length=40, required=False, allow_blank=True)
    time_from = serializers.TimeField(required=False, allow_null=True)
    time_to = serializers.TimeField(required=False, allow_null=True)
    budget = serializers.IntegerField(min_value=0, max_value=10**9, required=False, allow_null=True)
    hard_budget = serializers.IntegerField(min_value=0, max_value=10**9, required=False, allow_null=True)
    formats = serializers.ListField(
        child=serializers.ChoiceField(choices=["offline", "online", "hybrid"]), max_length=3, required=False,
    )

    def validate(self, data):
        if data.get("time_from") and data.get("time_to") and data["time_from"] > data["time_to"]:
            raise serializers.ValidationError({"time_to": "Конец интервала раньше начала."})
        return data


class ProfileInput(serializers.Serializer):
    display_name = serializers.CharField(max_length=128, required=False)
    notify = serializers.BooleanField(required=False)
    share_activity = serializers.BooleanField(required=False)
    share_skills = serializers.BooleanField(required=False)
    skills = serializers.ListField(child=serializers.ChoiceField(choices=SKILLS), max_length=20, required=False)
    preferences = PreferenceInput(required=False, allow_null=True)


def plain_json(value):
    return json.loads(json.dumps(value, cls=DjangoJSONEncoder, ensure_ascii=False))


@api_view(["GET", "PATCH"])
@transaction.atomic
def me(request):
    profile, _ = Profile.objects.get_or_create(
        user=request.user, defaults={"display_name": request.user.get_full_name() or request.user.username},
    )
    preference, _ = Preference.objects.get_or_create(user=request.user)
    if request.method == "PATCH":
        values = validated(ProfileInput, request.data)
        if "preferences" in values:
            data = values.pop("preferences")
            updated = {**preference.values, **plain_json(data)} if data is not None else {}
            updated = {key: value for key, value in updated.items() if value is not None}
            validated(PreferenceInput, updated)
            preference.values = updated
            preference.save(update_fields=["values"])
        for key, value in values.items():
            setattr(profile, key, sorted(set(value)) if key == "skills" else value)
        if values:
            profile.save(update_fields=list(values))
    return Response({
        **user_card(request.user), "display_name": profile.display_name, "notify": profile.notify,
        "bot_can_message": profile.bot_can_message, "share_skills": profile.share_skills,
        "share_activity": profile.share_activity, "skills": profile.skills, "preferences": preference.values,
    })


@api_view(["GET"])
def saved_events(request, kind):
    model = Favorite if kind == "favorites" else PersonalPlan
    query = visible_events(request.user).filter(pk__in=model.objects.filter(
        user=request.user,
    ).values("event_id"))
    if kind == "favorites":
        return paginated(request, query, serialize_event)
    entries = list(query)
    return paginated(request, entries, lambda event: {
        **serialize_event(event), "end_unknown": event.ends_at is None,
        "conflicts_with": [
            other.pk for other in entries if event.pk != other.pk and event.ends_at and other.ends_at and
            event.starts_at < other.ends_at and other.starts_at < event.ends_at
        ],
    })


@api_view(["PUT", "DELETE"])
def saved_event(request, event_id, kind):
    model = {"favorites": Favorite, "plans": PersonalPlan, "attendance": Attendance}[kind]
    if request.method == "DELETE":
        model.objects.filter(user=request.user, event_id=event_id).delete()
        return Response(status=204)
    event = get_object_or_404(visible_events(request.user), pk=event_id)
    if kind == "attendance" and ((event.ends_at or event.starts_at) > timezone.now()
                                or event.status == event.Status.CANCELLED):
        raise Problem(409, "event_not_finished", "Отметка доступна после окончания события.")
    model.objects.get_or_create(user=request.user, event=event)
    return Response({"event_id": event_id, "enabled": True,
                     **({"is_favorite": True} if kind == "favorites" else {})})


def attended_events(viewer, user):
    return visible_events(viewer).filter(pk__in=Attendance.objects.filter(
        user=user,
    ).values("event_id")).order_by("-starts_at", "-pk")


@api_view(["GET"])
def activity(request):
    query = attended_events(request.user, request.user)
    types, tags = Counter(), Counter()
    for event in query:
        types[event.type] += 1
        tags.update(tag.name for tag in event.tags.all())
    page = paginated(request, query, serialize_event)
    page.data.update({"by_type": types, "by_tag": tags})
    return page


class CollectionInput(serializers.Serializer):
    name = serializers.CharField(max_length=70)


def serialize_collection(collection):
    event_ids = list(collection.events.exclude(status="draft").order_by("pk").values_list("pk", flat=True))
    return {"id": collection.pk, "name": collection.name, "event_ids": event_ids}


@api_view(["GET", "POST"])
def collections(request):
    if request.method == "GET":
        return paginated(request, Collection.objects.filter(user=request.user).order_by("pk"), serialize_collection)
    name = validated(CollectionInput, request.data)["name"]
    collection, created = Collection.objects.get_or_create(user=request.user, name=name)
    return Response(serialize_collection(collection), status=201 if created else 200)


@api_view(["PATCH", "DELETE"])
def collection_detail(request, collection_id):
    collection = get_object_or_404(Collection, user=request.user, pk=collection_id)
    if request.method == "DELETE":
        collection.delete()
        return Response(status=204)
    collection.name = validated(CollectionInput, request.data)["name"]
    try:
        collection.save(update_fields=["name"])
    except IntegrityError:
        raise Problem(409, "collection_exists", "Коллекция с таким названием уже есть.") from None
    return Response(serialize_collection(collection))


@api_view(["PUT", "DELETE"])
@transaction.atomic
def collection_event(request, collection_id, event_id):
    collection = get_object_or_404(Collection, user=request.user, pk=collection_id)
    if request.method == "DELETE":
        collection.events.remove(event_id)
        return Response(status=204)
    event = get_object_or_404(visible_events(request.user), pk=event_id)
    Favorite.objects.get_or_create(user=request.user, event=event)
    collection.events.add(event)
    return Response(serialize_collection(collection))


@api_view(["POST"])
def friend_link(request):
    token = secrets.token_urlsafe(24)
    link, _ = FriendLink.objects.update_or_create(user=request.user, defaults={
        "token_hash": token_hash(token), "expires_at": timezone.now() + timedelta(days=7),
    })
    parameter = f"friend_{token}"
    return Response({
        "token": token, "start_param": parameter, "url": start_link(parameter),
        "expires_at": moscow_iso(link.expires_at),
    }, status=201)


def friend_link_user(raw):
    token = validated(TokenInput, raw)["token"]
    link = get_object_or_404(FriendLink.objects.select_related("user__synapse_profile"),
                            token_hash=token_hash(token), expires_at__gt=timezone.now())
    return link.user


@api_view(["POST"])
def friend_preview(request):
    return Response(user_card(friend_link_user(request.data)))


def friendship_query(user):
    return Friendship.objects.filter(Q(user_low=user) | Q(user_high=user)).select_related(
        "user_low__synapse_profile", "user_high__synapse_profile",
    )


def serialize_friendship(link, user):
    other = link.user_high if link.user_low_id == user.pk else link.user_low
    return {"id": link.pk, "status": link.status, "requested_by": link.requested_by_id,
            "user": user_card(other)}


@api_view(["GET", "POST"])
@transaction.atomic
def friend_requests(request):
    if request.method == "GET":
        return paginated(request, friendship_query(request.user).filter(
            status=Friendship.Status.PENDING,
        ).order_by("pk"), lambda link: serialize_friendship(link, request.user))
    if "user_id" in request.data:
        target = validated(UserInput, request.data)["user_id"]
        other = get_object_or_404(
            Profile.objects.distinct(), user_id=target, user__teammember__team_id__in=team_ids(request.user),
        ).user
    else:
        other = friend_link_user(request.data)
    if other.pk == request.user.pk:
        raise Problem(400, "self_friendship", "Нельзя отправить запрос самому себе.")
    first, last = sorted([request.user.pk, other.pk])
    link, created = Friendship.objects.get_or_create(
        user_low_id=first, user_high_id=last, defaults={"requested_by": request.user},
    )
    if link.status == Friendship.Status.DECLINED:
        link.status = Friendship.Status.PENDING
        link.requested_by = request.user
        link.save(update_fields=["status", "requested_by"])
    return Response(serialize_friendship(link, request.user), status=201 if created else 200)


class FriendshipInput(serializers.Serializer):
    status = serializers.ChoiceField(choices=[Friendship.Status.ACCEPTED, Friendship.Status.DECLINED])


@api_view(["PATCH"])
@transaction.atomic
def friend_request(request, friendship_id):
    link = get_object_or_404(friendship_query(request.user), pk=friendship_id)
    if link.requested_by_id == request.user.pk:
        raise Problem(403, "recipient_required", "Решение принимает получатель запроса.")
    state = validated(FriendshipInput, request.data)["status"]
    if link.status != Friendship.Status.PENDING and link.status != state:
        raise Problem(409, "friend_request_closed", "Запрос уже обработан.")
    link.status = state
    link.save(update_fields=["status"])
    return Response(serialize_friendship(link, request.user))


@api_view(["GET"])
def friends(request):
    query = friendship_query(request.user).filter(status=Friendship.Status.ACCEPTED).order_by("pk")
    return paginated(request, query, lambda link: serialize_friendship(link, request.user))


@api_view(["DELETE"])
@transaction.atomic
def friend_detail(request, friendship_id):
    link = get_object_or_404(friendship_query(request.user), pk=friendship_id, status=Friendship.Status.ACCEPTED)
    TeamInvitation.objects.filter(
        Q(sender_id=link.user_low_id, recipient_id=link.user_high_id) |
        Q(sender_id=link.user_high_id, recipient_id=link.user_low_id)
    ).delete()
    link.delete()
    return Response(status=204)


class SavedSearchInput(serializers.Serializer):
    name = serializers.CharField(max_length=70)
    filters = serializers.DictField()
    active = serializers.BooleanField(default=True)

    def validate_filters(self, value):
        return plain_json(parsed_filters(value))


def serialize_search(search):
    return {"id": search.pk, "name": search.name, "filters": search.filters,
            "active": search.active, "active_since": moscow_iso(search.active_since)}


@api_view(["GET", "POST"])
def saved_searches(request):
    if request.method == "GET":
        return paginated(request, SavedSearch.objects.filter(user=request.user).order_by("pk"), serialize_search)
    search = SavedSearch.objects.create(user=request.user, **validated(SavedSearchInput, request.data))
    return Response(serialize_search(search), status=201)


@api_view(["PATCH", "DELETE"])
@transaction.atomic
def saved_search(request, search_id):
    search = get_object_or_404(SavedSearch, user=request.user, pk=search_id)
    if request.method == "DELETE":
        search.delete()
        return Response(status=204)
    changes = validated(SavedSearchInput, request.data, partial=True)
    if (changes.get("active") and not search.active) or (
            "filters" in changes and changes["filters"] != search.filters):
        search.active_since = timezone.now()
    for key, value in changes.items():
        setattr(search, key, value)
    search.save()
    return Response(serialize_search(search))


def team_ids(user):
    return TeamMember.objects.filter(user=user).values_list("team_id", flat=True)


def relationship(user, target):
    low, high = sorted([user.pk, target])
    return Friendship.objects.filter(user_low_id=low, user_high_id=high).first()


def active_invitations(user):
    return TeamInvitation.objects.filter(
        recipient=user, expires_at__gt=timezone.now(),
    ).exclude(team_id__in=team_ids(user))


@api_view(["GET"])
def person(request, user_id):
    mine = TeamMember.objects.filter(user=request.user).select_related("team")
    shared = mine.filter(team_id__in=team_ids(user_id))
    link = relationship(request.user, user_id)
    friends = bool(link and link.status == Friendship.Status.ACCEPTED)
    if not friends and not shared.exists():
        raise Problem(404, "profile_hidden", "Профиль доступен друзьям и участникам общей команды.")
    profile = get_object_or_404(Profile.objects.select_related("user"), user_id=user_id)
    choices = []
    if friends:
        pending = set(active_invitations(profile.user).values_list("team_id", flat=True))
        for member in mine.filter(role__in=[Roles.OWNER, Roles.ADMIN]).exclude(team_id__in=team_ids(user_id)):
            choices.append({"id": member.team_id, "name": member.team.name, "sent": member.team_id in pending})
    activity = None
    if friends and profile.share_activity:
        events = attended_events(request.user, profile.user)
        preference = getattr(profile.user, "synapse_preference", None)
        activity = {
            "skills": profile.skills,
            "interests": preference.values.get("interests", []) if preference else [],
            "count": events.count(),
            "recent": [{"id": event.pk, "title": event.title, "starts_at": moscow_iso(event.starts_at)}
                       for event in events[:5]],
        }
    return Response({
        **user_card(profile.user),
        "activity": activity,
        "common_teams": [{"id": m.team_id, "name": m.team.name} for m in shared],
        "friendship": serialize_friendship(link, request.user) if link and link.status != Friendship.Status.DECLINED else None,
        "invite_choices": choices,
    })


@api_view(["POST"])
@transaction.atomic
def invite_friend(request, team_id):
    actor = team_member(request.user, team_id)
    permitted(actor, Roles.OWNER, Roles.ADMIN)
    target = validated(UserInput, request.data)["user_id"]
    link = relationship(request.user, target)
    if not link or link.status != Friendship.Status.ACCEPTED:
        raise Problem(403, "friends_only", "Сначала добавьте пользователя в друзья.")
    if actor.team.members.filter(user_id=target).exists():
        raise Problem(409, "already_member", "Пользователь уже в команде.")
    TeamInvitation.objects.filter(team_id=team_id, recipient_id=target, expires_at__lte=timezone.now()).delete()
    invitation, created = TeamInvitation.objects.get_or_create(
        team_id=team_id, recipient_id=target,
        defaults={"sender": request.user, "expires_at": timezone.now() + timedelta(days=1)},
    )
    return Response({"id": invitation.pk}, status=201 if created else 200)


@api_view(["GET"])
def invitations(request):
    query = active_invitations(request.user).select_related("team", "sender__synapse_profile").order_by("-pk")
    return paginated(request, query, lambda item: {
        "id": item.pk, "team_id": item.team_id, "name": item.team.name,
        "sender": user_card(item.sender), "expires_at": moscow_iso(item.expires_at),
    })


@api_view(["POST", "DELETE"])
@transaction.atomic
def invitation_reply(request, invitation_id):
    invitation = get_object_or_404(active_invitations(request.user), pk=invitation_id)
    if request.method == "POST":
        actor = team_member(invitation.sender, invitation.team_id)
        permitted(actor, Roles.OWNER, Roles.ADMIN)
        TeamMember.objects.get_or_create(team=actor.team, user=request.user)
    invitation.delete()
    return Response(status=204)
