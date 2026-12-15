import hashlib
import secrets
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .api_errors import Problem
from .catalog import moscow_iso, paginated, plans_count_for, serialize_event, upcoming_events
from .models import (
    Event, MemberTag, Notification, Profile, Proposal, ProposalMember, Team, TeamInvite, TeamInvitation,
    TeamMember, TeamPlan, TeamTag, Vote,
)
from .normalization import normalize

Roles = TeamMember.Role
Status = Proposal.Status


def user_card(user):
    profile = getattr(user, "synapse_profile", None)
    return {
        "id": user.pk,
        "display_name": profile.display_name if profile else user.get_full_name() or user.username,
        "photo_url": (profile.photo_url or None) if profile else None,
    }


def team_member(user, team_id):
    return get_object_or_404(TeamMember.objects.select_related("team"), team_id=team_id, user=user)


def permitted(member, *roles):
    if member.role not in roles:
        raise Problem(403, "team_role_required", "У вашей роли нет прав на это действие.")


def start_link(parameter):
    if settings.TELEGRAM_BOT_USERNAME:
        return f"https://t.me/{settings.TELEGRAM_BOT_USERNAME}?startapp={parameter}"
    return None


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def team_card(team):
    return {
        "id": team.pk, "name": team.name, "tag": team.tag, "description": team.description,
        "emoji": team.emoji or None, "avatar_url": team.avatar_url or None,
        "member_count": team.members.count(),
    }


def serialize_tag(tag):
    return {"id": tag.pk, "name": tag.name, "emoji": tag.emoji or None, "color": tag.color}


def serialize_team(team, role, detailed=False):
    data = {**team_card(team), "my_role": role}
    if detailed:
        data["members"] = [
            {**user_card(member.user), "role": member.role,
             "tags": [serialize_tag(tag) for tag in member.tags.all()]}
            for member in team.members.select_related("user__synapse_profile").prefetch_related("tags").order_by("id")
        ]
        data["tags"] = [serialize_tag(tag) for tag in team.tags.order_by("id")]
    return data


class ConfirmInput(serializers.Serializer):
    confirm = serializers.BooleanField()


class TeamInput(serializers.ModelSerializer):
    class Meta:
        model = Team
        fields = ["name", "tag", "description", "emoji", "avatar_url"]

    def validate_tag(self, value):
        return value or None


def validated(serializer, data, **kwargs):
    validator = serializer(data=data, **kwargs)
    validator.is_valid(raise_exception=True)
    return validator.validated_data


@api_view(["GET", "POST"])
@transaction.atomic
def teams(request):
    if request.method == "GET":
        query = TeamMember.objects.filter(user=request.user).select_related("team").order_by("pk")
        return paginated(request, query, lambda member: serialize_team(member.team, member.role))
    team = Team.objects.create(**validated(TeamInput, request.data))
    TeamMember.objects.create(team=team, user=request.user, role=Roles.OWNER)
    return Response(serialize_team(team, Roles.OWNER, True), status=201)


@api_view(["GET", "PATCH", "DELETE"])
@transaction.atomic
def team_detail(request, team_id):
    member = team_member(request.user, team_id)
    if request.method == "PATCH":
        permitted(member, Roles.OWNER, Roles.ADMIN)
        for key, value in validated(TeamInput, request.data, partial=True).items():
            setattr(member.team, key, value)
        member.team.save()
    if request.method == "DELETE":
        permitted(member, Roles.OWNER)
        if not validated(ConfirmInput, request.data)["confirm"]:
            raise Problem(400, "confirmation_required", "Подтвердите удаление команды.")
        member.team.delete()
        return Response(status=204)
    return Response(serialize_team(member.team, member.role, True))


class UserInput(serializers.Serializer):
    user_id = serializers.IntegerField(min_value=1, max_value=2**63 - 1)


@api_view(["POST"])
@transaction.atomic
def transfer(request, team_id):
    member = team_member(request.user, team_id)
    permitted(member, Roles.OWNER)
    target_id = validated(UserInput, request.data)["user_id"]
    target = get_object_or_404(TeamMember, team_id=team_id, user_id=target_id)
    if target.pk != member.pk:
        member.role = Roles.MEMBER
        member.save(update_fields=["role"])
        target.role = Roles.OWNER
        target.save(update_fields=["role"])
        TeamInvitation.objects.filter(team_id=team_id, sender=member.user).delete()
    return Response(serialize_team(member.team, member.role, True))


class RoleInput(serializers.Serializer):
    role = serializers.ChoiceField(choices=[Roles.ADMIN, Roles.MEMBER])


@api_view(["PATCH", "DELETE"])
@transaction.atomic
def member_detail(request, team_id, user_id):
    actor = team_member(request.user, team_id)
    target = get_object_or_404(TeamMember, team_id=team_id, user_id=user_id)
    if target.role == Roles.OWNER:
        raise Problem(409, "transfer_required", "Сначала передайте владение командой.")
    if request.method == "PATCH":
        permitted(actor, Roles.OWNER)
        target.role = validated(RoleInput, request.data)["role"]
        target.save(update_fields=["role"])
        if target.role == Roles.MEMBER:
            TeamInvitation.objects.filter(team_id=team_id, sender=target.user).delete()
        return Response({"user_id": target.user_id, "role": target.role})
    if actor.pk != target.pk and not (actor.role == Roles.OWNER or (
            actor.role == Roles.ADMIN and target.role == Roles.MEMBER)):
        raise Problem(403, "team_role_required", "У вашей роли нет прав на удаление участника.")
    Proposal.objects.filter(team_id=team_id, status=Status.OPEN, electors__user_id=user_id).update(
        status=Status.CANCELLED
    )
    TeamInvitation.objects.filter(team_id=team_id, sender=target.user).delete()
    target.delete()
    return Response(status=204)


@api_view(["POST"])
@transaction.atomic
def create_invite(request, team_id):
    actor = team_member(request.user, team_id)
    permitted(actor, Roles.OWNER, Roles.ADMIN)
    token = secrets.token_urlsafe(24)
    invitation = TeamInvite.objects.create(
        team=actor.team, token_hash=token_hash(token),
        expires_at=timezone.now() + timedelta(days=1),
    )
    return Response({
        "id": invitation.pk, "token": token, "start_param": f"team_{token}",
        "url": start_link(f"team_{token}"), "expires_at": moscow_iso(invitation.expires_at),
    }, status=201)


@api_view(["DELETE"])
@transaction.atomic
def revoke_invite(request, invite_id):
    invitation = get_object_or_404(TeamInvite.objects.filter(team__members__user=request.user), pk=invite_id)
    permitted(team_member(request.user, invitation.team_id), Roles.OWNER, Roles.ADMIN)
    invitation.revoked = True
    invitation.save(update_fields=["revoked"])
    return Response(status=204)


class TokenInput(serializers.Serializer):
    token = serializers.RegexField(r"^[A-Za-z0-9_-]+\Z", min_length=16, max_length=128)


def live_invite(data):
    token = validated(TokenInput, data)["token"]
    invitation = TeamInvite.objects.select_related("team").filter(token_hash=token_hash(token)).first()
    if not invitation:
        raise Problem(404, "invite_invalid", "Запросите новую ссылку.")
    if invitation.revoked or invitation.used_at or invitation.expires_at <= timezone.now():
        raise Problem(409, "invite_unavailable", "Запросите новую ссылку.")
    return invitation


@api_view(["POST"])
def preview_invite(request):
    invitation = live_invite(request.data)
    return Response({
        "name": invitation.team.name, "tag": invitation.team.tag,
        "emoji": invitation.team.emoji or None,
        "avatar_url": invitation.team.avatar_url or None,
        "member_count": invitation.team.members.count(),
        "expires_at": moscow_iso(invitation.expires_at),
    })


@api_view(["POST"])
@transaction.atomic
def accept_invite(request):
    invitation = live_invite(request.data)
    member, created = TeamMember.objects.get_or_create(team=invitation.team, user=request.user)
    if created:
        TeamInvitation.objects.filter(team=invitation.team, recipient=request.user).delete()
        invitation.used_at = timezone.now()
        invitation.save(update_fields=["used_at"])
    return Response(serialize_team(invitation.team, member.role, True))


class TagInput(serializers.ModelSerializer):
    color = serializers.RegexField(r"^#[0-9a-fA-F]{6}\Z")

    class Meta:
        model = TeamTag
        fields = ["name", "emoji", "color"]


def apply_tag(team, data, tag=None):
    value = validated(TagInput, data, partial=tag is not None)
    try:
        if tag is None:
            return TeamTag.objects.create(team=team, **value)
        for field, content in value.items():
            setattr(tag, field, content)
        tag.save()
        return tag
    except IntegrityError:
        raise Problem(409, "tag_exists", "Метка с таким названием уже есть.") from None


@api_view(["POST"])
def tags(request, team_id):
    member = team_member(request.user, team_id)
    permitted(member, Roles.OWNER, Roles.ADMIN)
    return Response(serialize_tag(apply_tag(member.team, request.data)), status=201)


@api_view(["PATCH", "DELETE"])
def tag_detail(request, team_id, tag_id):
    member = team_member(request.user, team_id)
    permitted(member, Roles.OWNER, Roles.ADMIN)
    tag = get_object_or_404(TeamTag, team_id=team_id, pk=tag_id)
    if request.method == "DELETE":
        tag.delete()
        return Response(status=204)
    return Response(serialize_tag(apply_tag(member.team, request.data, tag)))


class MemberTagsInput(serializers.Serializer):
    tag_ids = serializers.ListField(child=serializers.IntegerField(min_value=1), max_length=50)


@api_view(["PUT"])
@transaction.atomic
def assign_tags(request, team_id, user_id):
    member = team_member(request.user, team_id)
    permitted(member, Roles.OWNER, Roles.ADMIN)
    target = get_object_or_404(TeamMember, team_id=team_id, user_id=user_id)
    ids = set(validated(MemberTagsInput, request.data)["tag_ids"])
    tags = list(TeamTag.objects.filter(team_id=team_id, pk__in=ids))
    if len(tags) != len(ids):
        raise Problem(404, "tag_not_found", "Метка не найдена в этой команде.")
    target.tags.set(tags)
    return Response({"tags": [serialize_tag(tag) for tag in tags]})


@api_view(["DELETE"])
def remove_own_tag(request, team_id, tag_id):
    member = team_member(request.user, team_id)
    MemberTag.objects.filter(member=member, tag_id=tag_id, tag__team_id=team_id).delete()
    return Response(status=204)


def expire_proposals(query):
    query.filter(status=Status.OPEN, deadline__lte=timezone.now()).update(status=Status.EXPIRED)


def proposal_query():
    return Proposal.objects.select_related("plan", "event").prefetch_related(
        "electors__user__synapse_profile", "electors__vote",
    )


def serialize_proposal(proposal, user, detailed=True):
    electors = list(proposal.electors.all())
    votes = [(elector, getattr(elector, "vote", None)) for elector in electors]
    data = {
        "id": proposal.pk, "status": proposal.status, "team_id": proposal.team_id,
        "event_id": proposal.event_id, "event_title": proposal.event.title,
        "deadline": moscow_iso(proposal.deadline), "author_id": proposal.author_id,
        "yes_count": sum(vote is not None and vote.choice == Vote.Choice.YES for _, vote in votes),
        "total": len(votes), "plan_id": proposal.plan.pk if hasattr(proposal, "plan") else None,
    }
    if detailed:
        accepted = proposal.status == Status.ACCEPTED
        data.update({
            "comment": proposal.comment,
            "can_vote": proposal.status == Status.OPEN and any(elector.user_id == user.pk for elector in electors),
            "votes": [{**user_card(elector.user), "choice": vote.choice if vote else None}
                      for elector, vote in votes],
            "actions": ({
                "registration_url": proposal.event.registration_url or None,
                "registration": proposal.event.registration_at(),
                "calendar_url": f"/api/v1/events/{proposal.event_id}/calendar.ics",
                "reminders_url": "/api/v1/reminders/",
                "captain_instructions": proposal.event.captain_instructions or None,
            } if accepted else None),
        })
    return data


class ProposalInput(serializers.Serializer):
    event_id = serializers.IntegerField(min_value=1, max_value=2**63 - 1)
    comment = serializers.CharField(max_length=300, allow_blank=True, default="")


@api_view(["GET", "POST"])
@transaction.atomic
def proposals(request, team_id):
    member = team_member(request.user, team_id)
    query = proposal_query().filter(team_id=team_id).order_by("-created_at", "-pk")
    expire_proposals(query)
    if request.method == "GET":
        return paginated(request, query, lambda item: serialize_proposal(item, request.user))
    data = validated(ProposalInput, request.data)
    event = get_object_or_404(Event, pk=data["event_id"], status=Event.Status.PUBLISHED)
    known_dates = [event.starts_at]
    if event.registration_deadline:
        known_dates.append(event.registration_deadline)
    deadline = min(known_dates)
    if deadline <= timezone.now() or event.registration_at() == Event.Registration.CLOSED:
        raise Problem(409, "registration_closed", "Срок предложения уже прошёл.")
    proposal, created = Proposal.objects.get_or_create(
        team=member.team, event=event, status=Status.OPEN,
        defaults={"author": request.user, "comment": data["comment"], "deadline": deadline},
    )
    if created:
        ProposalMember.objects.bulk_create([
            ProposalMember(proposal=proposal, user_id=person_id)
            for person_id in member.team.members.values_list("user_id", flat=True)
        ])
    return Response(serialize_proposal(query.get(pk=proposal.pk), request.user), status=201 if created else 200)


@api_view(["GET"])
def proposal_detail(request, proposal_id):
    query = proposal_query().filter(pk=proposal_id, team__members__user=request.user)
    expire_proposals(query)
    return Response(serialize_proposal(get_object_or_404(query), request.user))


class VoteInput(serializers.Serializer):
    choice = serializers.ChoiceField(choices=Vote.Choice.values)


@api_view(["PUT"])
@transaction.atomic
def vote(request, proposal_id):
    choice = validated(VoteInput, request.data)["choice"]
    query = proposal_query().filter(pk=proposal_id, team__members__user=request.user)
    proposal = get_object_or_404(query)
    elector = get_object_or_404(ProposalMember, proposal=proposal, user=request.user)
    existing = Vote.objects.filter(member=elector).first()
    if proposal.status == Status.OPEN and proposal.deadline <= timezone.now():
        proposal.status = Status.EXPIRED
        proposal.save(update_fields=["status"])
    if proposal.status != Status.OPEN:
        if existing and existing.choice == choice:
            return Response(serialize_proposal(query.get(), request.user, False))
        return Response({"code": "vote_closed", "message": "Голосование завершено", "fields": {}}, status=409)
    Vote.objects.update_or_create(member=elector, defaults={"choice": choice})
    if not proposal.electors.exclude(vote__choice=Vote.Choice.YES).exists():
        proposal.status = Status.ACCEPTED
        proposal.save(update_fields=["status"])
        TeamPlan.objects.get_or_create(proposal=proposal)
        Notification.objects.bulk_create([
            Notification(
                user_id=user_id, key=f"proposal:{proposal.pk}:accepted", event=proposal.event,
                proposal=proposal, message=f"Команда согласовала «{proposal.event.title}».",
            ) for user_id in proposal.electors.values_list("user_id", flat=True)
        ], ignore_conflicts=True)
    return Response(serialize_proposal(query.get(), request.user, False))


@api_view(["GET"])
def plans(request, team_id):
    team_member(request.user, team_id)
    query = proposal_query().filter(team_id=team_id).exclude(
        status__in=[Status.CANCELLED, Status.EXPIRED],
    ).annotate(event_plans_count=plans_count_for("event_id")).order_by("event__starts_at", "pk")
    expire_proposals(query)
    return paginated(request, query, lambda item: {
        **serialize_proposal(item, request.user),
        "event": serialize_event(item.event, plans_count=item.event_plans_count),
    })


def team_match(event, size, skills):
    required = {normalize(skill): skill for skill in event.required_skills}
    covered = {key for key in required if key in skills}
    size_fits = (not event.team_min or event.team_min <= size) and (not event.team_max or size <= event.team_max)
    return {
        "size_fits": size_fits, "size_known": event.team_min is not None or event.team_max is not None,
        "covered": [label for key, label in required.items() if key in covered],
        "missing": [label for key, label in required.items() if key not in covered],
        "score": (200 * len(covered) + len(required)) // (2 * len(required)) if skills and required else None,
        "total_skills": len(required), "covered_count": len(covered),
    }


@api_view(["GET"])
def matches(request, team_id):
    member = team_member(request.user, team_id)
    skills = {
        normalize(skill) for profile in Profile.objects.filter(
            user__teammember__team_id=team_id, share_skills=True,
        ) for skill in profile.skills
    }
    size = member.team.members.count()
    items = [
        {"event": serialize_event(event), "match": team_match(event, size, skills)}
        for event in upcoming_events(request.user) if event.registration_at() != Event.Registration.CLOSED
    ]
    items = [item for item in items if item["match"]["size_fits"]]
    items.sort(key=lambda item: -(item["match"]["score"] if item["match"]["score"] is not None else -1))
    return paginated(request, items, lambda item: item)
