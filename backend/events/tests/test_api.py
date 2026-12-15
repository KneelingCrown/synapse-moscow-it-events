import hmac
import json
from datetime import time, timedelta
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlencode

from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from events.catalog import MOSCOW, event_match, instant
from events.importing import approve_origin
from events.models import (
    Event, EventChange, EventOrigin, Favorite, Notification, Profile, Reminder, Source, Tag,
    TeamMember, TeamPlan, Vote,
)
from events.teams import team_match
from events.event_workflow import after_edit, snapshot

API = "/api/v1/"


class AppTest(TestCase):
    def setUp(self):
        self.users = [get_user_model().objects.create_user(name) for name in ("owner", "a", "b", "outsider")]
        self.clients = []
        for user in self.users:
            Profile.objects.create(user=user, display_name=user.username)
            client = APIClient()
            client.force_login(user)
            self.clients.append(client)
        self.owner, self.first, self.second, self.outsider = self.clients
        self.event = Event.objects.create(
            title="Ёлка и AI", organizer="SYNAPSE", type="meetup", format="offline",
            starts_at=timezone.now() + timedelta(days=3), price=0,
            status="published", registration="open", metro="Аэропорт",
        )
        self.event.tags.add(Tag.objects.create(name="AI"))

    def post(self, client, url, data=None):
        return client.post(API + url, data if data is not None else {}, format="json")

    def get(self, client, url):
        return client.get(API + url)

    def put(self, client, url, data=None):
        return client.put(API + url, data if data is not None else {}, format="json")

    def patch(self, client, url, data):
        return client.patch(API + url, data, format="json")

    def delete(self, client, url, data=None):
        return client.delete(API + url, data, format="json")

    def create_team(self, name="SYNAPSE"):
        response = self.post(self.owner, "teams/", {"name": name})
        self.assertEqual(response.status_code, 201, response.data)
        return response.data["id"]

    def invite(self, team_id, client):
        response = self.post(self.owner, f"teams/{team_id}/invites/")
        self.assertEqual(response.status_code, 201, response.data)
        token = response.data["token"]
        accepted = self.post(client, "invites/accept/", {"token": token})
        self.assertEqual(accepted.status_code, 200, accepted.data)
        return token

    def test_read_only_friend_activity_and_multiple_shared_teams(self):
        from events.models import Attendance
        target = self.users[1]
        path = f"people/{target.pk}/"
        for name in ("Team A", "Team B"):
            self.invite(self.create_team(name), self.first)
        self.assertEqual(self.patch(self.owner, path, {"display_name": "Other"}).status_code, 405)
        link = self.post(self.owner, "friend-requests/", {"user_id": target.pk}).data
        self.assertEqual(self.get(self.owner, path).data["friendship"]["status"], "pending")
        self.patch(self.first, f"friend-requests/{link['id']}/", {"status": "accepted"})
        self.assertFalse(self.get(self.first, "me/").data["share_activity"])
        self.assertIsNone(self.get(self.owner, path).data["activity"])
        self.event.starts_at = timezone.now() - timedelta(days=3)
        self.event.save()
        Attendance.objects.create(user=target, event=self.event)
        self.patch(self.first, "me/", {
            "share_activity": True, "skills": ["qa"],
            "preferences": {"interests": ["IT"], "hard_budget": 1234},
        })
        profile = self.get(self.owner, path).data
        self.assertEqual(profile["activity"]["recent"][0]["id"], self.event.pk)
        self.assertEqual(profile["activity"]["skills"], ["qa"])
        self.assertNotIn("hard_budget", str(profile))
        self.assertNotIn("telegram_id", profile)
        self.assertEqual(self.get(self.outsider, path).status_code, 404)
        self.event.status = "draft"
        self.event.save()
        self.assertEqual(self.get(self.owner, path).data["activity"]["count"], 0)
        self.patch(self.first, "me/", {"share_activity": False})
        self.assertIsNone(self.get(self.owner, path).data["activity"])
        self.patch(self.first, "me/", {"share_activity": True})
        other = self.create_team("Third")
        self.post(self.owner, f"teams/{other}/invite-friend/", {"user_id": target.pk})
        self.delete(self.owner, f"friends/{link['id']}/")
        self.assertIsNone(self.get(self.owner, path).data["activity"])
        self.assertEqual(self.get(self.first, "team-invitations/").data["count"], 0)

    def test_people_and_direct_invitations(self):
        team = self.create_team()
        other = self.create_team("Другая")
        self.invite(team, self.first)
        target = {"user_id": self.users[1].pk}
        profile = f"people/{self.users[1].pk}/"
        send = f"teams/{other}/invite-friend/"
        self.assertEqual(self.get(self.outsider, profile).status_code, 404)
        self.assertEqual(self.post(self.outsider, "friend-requests/", target).status_code, 404)
        self.assertEqual(self.post(self.owner, send, target).status_code, 403)
        self.assertEqual(self.get(self.owner, profile).data["common_teams"][0]["id"], team)
        link = self.post(self.owner, "friend-requests/", target).data
        self.patch(self.first, f"friend-requests/{link['id']}/", {"status": "accepted"})
        self.assertEqual(self.get(self.owner, profile).data["invite_choices"][0]["id"], other)
        self.assertEqual(self.post(self.owner, send, target).status_code, 201)
        self.post(self.owner, send, target)
        inbox = self.get(self.first, "team-invitations/").data
        self.assertEqual(inbox["count"], 1)
        reply = f"team-invitations/{inbox['results'][0]['id']}/"
        self.assertEqual(self.post(self.outsider, reply).status_code, 404)
        self.assertEqual(self.delete(self.first, reply).status_code, 204)
        self.assertEqual(self.post(self.first, reply).status_code, 404)
        new = self.post(self.owner, send, target).data
        self.assertEqual(self.post(self.first, f"team-invitations/{new['id']}/").status_code, 204)
        self.assertTrue(TeamMember.objects.filter(team_id=other, user=self.users[1]).exists())
        self.assertEqual(self.post(self.owner, send, target).status_code, 409)

    def test_catalog_search_filters_and_private_favorites(self):
        Event.objects.create(title="ЁЛКА", organizer="S", starts_at=self.event.starts_at,
                             format="online", status="published")
        Event.objects.create(title="Ёлка черновик", organizer="S", starts_at=self.event.starts_at, price=0)
        Event.objects.create(title="Старое событие", organizer="S", starts_at=timezone.now()-timedelta(days=1),
                             price=0, status="published")
        query = urlencode([("q", "  ЁЛКА  "), ("tag", "ai"), ("tag", "ml"), ("price_max", 0),
                           ("format", "offline"), ("format", "hybrid"), ("sort", "price")])
        response = self.get(APIClient(), f"events/?{query}")
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual([x["id"] for x in response.data["results"]], [self.event.pk])
        route = f"favorites/{self.event.pk}/"
        for _ in range(2):
            self.assertEqual(self.put(self.owner, route).status_code, 200)
        self.assertEqual(Favorite.objects.count(), 1)
        self.assertTrue(self.get(self.owner, f"events/{self.event.pk}/").data["is_favorite"])
        self.assertFalse(self.get(self.first, f"events/{self.event.pk}/").data["is_favorite"])
        self.assertEqual(self.get(APIClient(), "favorites/").status_code, 401)

    def test_after_classes_and_registration_deadline(self):
        day = timezone.now().astimezone(MOSCOW).date() + timedelta(days=2)
        for minutes in (14, 15):
            Event.objects.create(title=f"Встреча {minutes}", organizer="S", format="offline",
                                 starts_at=instant(day, time(17, minutes)), metro="Аэропорт",
                                 status="published")
        results = self.get(APIClient(), f"events/?date_from={day}&class_end=16%3A30&travel_minutes=45&metro=Аэропорт")
        self.assertEqual([event["title"] for event in results.data["results"]], ["Встреча 15"])
        self.event.registration_deadline = timezone.now() - timedelta(seconds=1)
        self.event.save()
        self.assertEqual(self.get(self.owner, f"events/{self.event.pk}/").data["registration"], "closed")

    def test_import_files_repeat_and_editor_resolution(self):
        sources = [Source.objects.create(slug=code, name=code) for code in ("a", "b")]
        start = (timezone.now() + timedelta(days=7)).isoformat()
        alt = (timezone.now() + timedelta(days=9)).isoformat()
        with TemporaryDirectory() as target:
            first = Path(target) / "one.json"
            row = {"external_key": "id-1", "source_url": "https://example.test/1",
                   "title": "Инженерный митап", "starts_at": start, "organizer": "МАИ",
                   "format": "offline", "city": "Москва", "venue": "Площадка"}
            first.write_text(json.dumps([row, {**row, "external_key": "id-2", "starts_at": alt},
                                         {**row, "external_key": "bad", "starts_at": "never"}]), encoding="utf-8")
            second = Path(target) / "two.csv"
            second.write_text("external_id;url;title;start;organizer;format;city;venue\n"
                              f"id-b;https://example.org/1;  ИНЖЕНЕРНЫЙ МИТАП ;{start};МАИ;offline;Москва;Площадка\n", encoding="utf-8")
            for _ in range(2):
                out, errors = StringIO(), StringIO()
                call_command("import_events", str(first), source="a", stdout=out, stderr=errors)
                self.assertIn("invalid=1", out.getvalue())
                self.assertIn("starts_at", errors.getvalue())
                call_command("import_events", str(second), source="b", stdout=StringIO())
            original = EventOrigin.objects.get(source=sources[0], external_key="id-1")
            other = EventOrigin.objects.get(source=sources[1])
            self.assertEqual(other.candidate_id, original.event_id)
            self.assertIsNone(other.event_id)
            approve_origin(original.pk)
            approve_origin(other.pk)
            data = self.get(APIClient(), f"events/{original.event_id}/").data
            self.assertEqual(len(data["sources"]), 2)
            self.assertEqual(Event.objects.filter(title="Инженерный митап").count(), 2)
            row["venue"] = "Другой зал"
            first.write_text(json.dumps([row]), encoding="utf-8")
            call_command("import_events", str(first), source="a", stdout=StringIO())
            self.assertEqual(Event.objects.get(pk=original.event_id).venue, "Площадка")
            approve_origin(original.pk)
            approve_origin(original.pk)
            self.assertEqual(EventChange.objects.filter(event_id=original.event_id).count(), 1)

    def test_invite_preview_replay_revoke_and_membership(self):
        team = self.create_team()
        invitation = self.post(self.owner, f"teams/{team}/invites/").data
        token = invitation["token"]
        preview = self.post(self.first, "invites/preview/", {"token": token})
        self.assertEqual(preview.status_code, 200)
        self.assertNotIn("members", preview.data)
        self.assertEqual(TeamMember.objects.filter(team_id=team).count(), 1)
        self.assertEqual(self.post(self.first, "invites/accept/", {"token": token}).status_code, 200)
        self.assertEqual(self.post(self.second, "invites/accept/", {"token": token}).status_code, 409)
        other = self.post(self.owner, f"teams/{team}/invites/").data
        self.assertEqual(self.delete(self.owner, f"invites/{other['id']}/").status_code, 204)
        self.assertEqual(self.post(self.second, "invites/preview/", {"token": other["token"]}).status_code, 409)
        self.assertEqual(self.get(self.outsider, f"teams/{team}/").status_code, 404)
        self.assertEqual(self.delete(self.first, f"teams/{team}/members/{self.users[1].pk}/").status_code, 204)
        self.assertEqual(self.get(self.first, f"teams/{team}/").status_code, 404)

    def test_unanimity_is_fixed_and_idempotent(self):
        team = self.create_team()
        self.invite(team, self.first)
        self.invite(team, self.second)
        response = self.post(self.owner, f"teams/{team}/proposals/", {"event_id": self.event.pk})
        self.assertEqual(response.status_code, 201, response.data)
        proposal = response.data["id"]
        self.assertEqual(self.get(self.outsider, f"proposals/{proposal}/").status_code, 404)
        self.invite(team, self.outsider)
        route = f"proposals/{proposal}/vote/"
        self.assertEqual(self.put(self.outsider, route, {"choice": "yes"}).status_code, 404)
        for client, choice in zip(self.clients, ("yes", "yes", "maybe")):
            response = self.put(client, route, {"choice": choice})
            self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual((response.data["yes_count"], response.data["total"]), (2, 3))
        for _ in range(2):
            response = self.put(self.second, route, {"choice": "yes"})
            self.assertEqual(response.data["status"], "accepted")
        self.assertEqual(Vote.objects.count(), 3)
        self.assertEqual(TeamPlan.objects.count(), 1)
        self.assertEqual(Notification.objects.filter(proposal_id=proposal).count(), 3)
        self.assertEqual(self.put(self.second, route, {"choice": "no"}).data["code"], "vote_closed")

    def test_voter_leaving_closes_open_proposal(self):
        team = self.create_team()
        self.invite(team, self.first)
        proposal = self.post(self.owner, f"teams/{team}/proposals/", {"event_id": self.event.pk}).data["id"]
        self.delete(self.first, f"teams/{team}/members/{self.users[1].pk}/")
        self.assertEqual(self.get(self.owner, f"proposals/{proposal}/").data["status"], "cancelled")
        self.assertEqual(self.get(self.first, f"proposals/{proposal}/").status_code, 404)

    @override_settings(SYNAPSE_DEMO=True)
    def test_reminders_ics_worker_and_cancellation(self):
        profile = self.users[0].synapse_profile
        profile.notify = True
        profile.save()
        moment = (timezone.now() + timedelta(minutes=5)).isoformat()
        data = {"event_id": self.event.pk, "scheduled_at": moment}
        first = self.post(self.owner, "reminders/", data)
        self.assertEqual(first.status_code, 201, first.data)
        self.assertEqual(self.post(self.owner, "reminders/", data).data["id"], first.data["id"])
        self.assertEqual(self.patch(self.first, f"reminders/{first.data['id']}/", {}).status_code, 404)
        Reminder.objects.filter(pk=first.data["id"]).update(scheduled_at=timezone.now()-timedelta(seconds=30))
        for _ in range(2):
            call_command("send_notifications", stdout=StringIO())
        self.assertEqual(Notification.objects.count(), 1)
        self.assertEqual(Reminder.objects.get().state, "demo")
        second = self.post(self.owner, "reminders/", {**data, "preset": "1h"})
        self.assertEqual(second.status_code, 201, second.data)
        ics = self.get(APIClient(), f"events/{self.event.pk}/calendar.ics?duration_minutes=75").content.decode()
        self.assertIn("SUMMARY:Ёлка и AI", ics)
        self.assertIn("DTSTAMP:", ics)
        self.assertIn("\r\nDTEND:", ics)
        self.assertIn("calendar.google.com", self.get(APIClient(), f"events/{self.event.pk}/calendar/google/").data["url"])
        old = snapshot(self.event)
        self.event.status = "cancelled"
        self.event.save()
        after_edit(self.event, old)
        self.assertEqual(Reminder.objects.get(pk=second.data["id"]).state, "cancelled")

    def test_match_weights_and_team_size(self):
        event = self.event
        event.levels = ["junior"]
        event.goals = ["learn"]
        event.required_skills = ["backend", "ui/ux", "ml"]
        event.team_min, event.team_max = 2, 4
        event.save()
        preferences = {"interests": ["AI"], "level": "junior", "goals": ["learn"],
                       "time_from": "00:00", "budget": 0, "formats": ["hybrid"]}
        self.assertEqual(event_match(event, preferences)["score"], 90)
        event.format = ""
        self.assertEqual(event_match(event, preferences)["score"], 100)
        self.assertIsNone(event_match(event, {})["score"])
        self.assertEqual(team_match(event, 3, {"backend", "ui/ux"})["score"], 67)
        team = self.create_team()
        self.invite(team, self.first)
        self.assertEqual(self.patch(self.owner, "me/", {"share_skills": True, "skills": ["backend"]}).status_code, 200)
        self.assertEqual(self.patch(self.first, "me/", {"share_skills": True, "skills": ["ui/ux"]}).status_code, 200)
        response = self.get(self.owner, f"teams/{team}/matches/")
        self.assertEqual(response.data["results"][0]["match"]["score"], 67)

    def test_roles_collections_and_radar_scope(self):
        first = self.post(self.owner, "collections/", {"name": "На неделе"}).data["id"]
        second = self.post(self.owner, "collections/", {"name": "Все"}).data["id"]
        for collection in (first, second):
            self.assertEqual(self.put(self.owner, f"collections/{collection}/events/{self.event.pk}/").status_code, 200)
        self.delete(self.owner, f"collections/{first}/")
        self.assertEqual(self.get(self.owner, "favorites/").data["count"], 1)
        self.assertEqual(self.get(self.first, "collections/").data["count"], 0)

        for name in ("Бесплатно", "Ищу AI"):
            self.assertEqual(self.post(self.owner, "saved-searches/", {
                "name": name, "filters": {"price_max": 0, "tag": ["AI"]},
            }).status_code, 201)
        after_edit(self.event, {})
        after_edit(self.event, {})
        self.assertEqual(Notification.objects.filter(key__endswith=":published").count(), 1)

        team = self.create_team()
        self.invite(team, self.first)
        tag = self.post(self.owner, f"teams/{team}/tags/", {"name": "Админ", "color": "#aabbcc"}).data["id"]
        self.put(self.owner, f"teams/{team}/members/{self.users[1].pk}/tags/", {"tag_ids": [tag]})
        self.assertEqual(self.post(self.first, f"teams/{team}/invites/").status_code, 403)

    def test_friendship_is_mutual_and_plans_stay_private(self):
        token = self.post(self.owner, "friend-links/").data["token"]
        self.assertEqual(self.post(self.owner, "friend-requests/", {"token": token}).status_code, 400)
        request = self.post(self.first, "friend-requests/", {"token": token}).data
        response = self.patch(self.owner, f"friend-requests/{request['id']}/", {"status": "accepted"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(self.get(self.first, "friends/").data["count"], 1)
        self.put(self.owner, f"plans/{self.event.pk}/")
        self.assertEqual(self.get(self.first, "plans/").data["count"], 0)

    @override_settings(TELEGRAM_BOT_TOKEN="test-only", SYNAPSE_DEMO=False)
    def test_telegram_signed_login_csrf_tamper_and_expiry(self):
        client = APIClient(enforce_csrf_checks=True)
        end = "auth/telegram/"
        token = self.get(client, "auth/csrf/").data["csrf_token"]

        def sign(offset):
            fields = {
                "auth_date": str(int(timezone.now().timestamp()) + offset),
                "user": json.dumps({"id": 6060, "first_name": "Валерий"}),
                "start_param": "event_1",
            }
            key = hmac.digest(b"WebAppData", b"test-only", "sha256")
            serialized = "\n".join(f"{key}={value}" for key, value in sorted(fields.items()))
            fields["hash"] = hmac.new(key, serialized.encode(), "sha256").hexdigest()
            return urlencode(fields)

        self.assertEqual(self.post(client, end, {"initData": sign(0)}).status_code, 403)
        forged = client.post(API + end, {"initData": sign(0) + "&hash=bad"},
                             format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(forged.status_code, 401, forged.data)
        stale = client.post(API + end, {"initData": sign(-301)}, format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(stale.status_code, 401)
        good = client.post(API + end, {"initData": sign(0)}, format="json", HTTP_X_CSRFTOKEN=token)
        self.assertEqual(good.status_code, 200, good.data)
        self.assertEqual(good.data["start_param"], "event_1")
        self.assertEqual(self.get(client, "me/").status_code, 200)
        self.assertEqual(self.post(client, "auth/demo/", {"user": "gor"}).status_code, 403)
        forbidden = client.post(API + "auth/demo/", {"user": "gor"}, format="json",
                                HTTP_X_CSRFTOKEN=good.data["csrf_token"])
        self.assertEqual(forbidden.status_code, 404)

    def test_team_tag_is_optional_validated_and_editable(self):
        old_id = self.create_team()
        self.assertIsNone(self.get(self.owner, f"teams/{old_id}/").data["tag"])
        invalid_tags = ("SYNAP6", "[SYN]", "(SYN)", "〈IT〉", "<AI>")
        for tag in invalid_tags:
            response = self.post(self.owner, "teams/", {"name": "Команда", "tag": tag})
            self.assertEqual(response.status_code, 400)
            self.assertIn("tag", response.data["fields"])
        result = self.post(self.owner, "teams/", {"name": "🚀 SYNAPSE", "tag": " SYN "})
        self.assertEqual(result.status_code, 201, result.data)
        self.assertEqual(result.data["name"], "🚀 SYNAPSE")
        self.assertEqual(result.data["tag"], "SYN")
        self.assertIsNone(result.data["emoji"])
        path = f"teams/{result.data['id']}/"
        self.assertEqual(self.patch(self.owner, path, {"tag": "МКВ12"}).data["tag"], "МКВ12")
        self.assertEqual(self.patch(self.owner, path, {"description": "Участники"}).data["tag"], "МКВ12")
        teams = self.get(self.owner, "teams/").data["results"]
        self.assertEqual([team["tag"] for team in teams], [None, "МКВ12"])
        invitation = self.post(self.owner, f"{path}invites/").data
        self.assertEqual(
            self.post(self.first, "invites/preview/", {"token": invitation["token"]}).data["tag"],
            "МКВ12",
        )
        self.assertIsNone(self.patch(self.owner, path, {"tag": ""}).data["tag"])
        self.assertIsNone(self.patch(self.owner, path, {"tag": None}).data["tag"])

    def test_catalog_popularity_counts_personal_plans_before_pagination(self):
        other_tag = Tag.objects.create(name="Python")
        for i in range(21):
            entry = Event.objects.create(
                title=f"Ранняя встреча {i}", organizer="S", price=0,
                status="published", starts_at=self.event.starts_at - timedelta(hours=1),
            )
            entry.tags.add(other_tag)
        paid = Event.objects.create(
            title="Платная", organizer="S", price=500, status="published", starts_at=self.event.starts_at,
        )
        paid.tags.add(other_tag)
        self.event.tags.add(other_tag)
        for client in (self.owner, self.first):
            for _ in range(2):
                response = self.put(client, f"plans/{self.event.pk}/")
                self.assertEqual(response.status_code, 200, response.data)
        for client in self.clients:
            self.put(client, f"plans/{paid.pk}/")
        self.put(self.second, f"favorites/{self.event.pk}/")
        query = "events/?tag=AI&tag=Python&sort=popularity&price_max=0"
        first_page = self.get(APIClient(), query).data
        second_page = self.get(APIClient(), query + "&page=2").data
        self.assertEqual(first_page["count"], 22)
        self.assertEqual(first_page["results"][0]["id"], self.event.pk)
        self.assertEqual(first_page["results"][0]["plans_count"], 2)
        self.assertTrue(all(entry["plans_count"] == 0 for entry in first_page["results"][1:]))
        self.assertEqual(len(second_page["results"]), 2)
        self.assertIn("sort=popularity", first_page["next"])
        self.assertIn("price_max=0", first_page["next"])
        self.assertEqual(self.delete(self.first, f"plans/{self.event.pk}/").status_code, 204)
        self.assertEqual(self.get(APIClient(), f"events/{self.event.pk}/").data["plans_count"], 1)

    def test_catalog_scale_sorts_unknown_last_and_flags_large(self):
        event_list = []
        tag = self.event.tags.get()
        for value in (None, 499, 500, 3000, 500):
            item = Event.objects.create(
                title="Шкала", organizer="S", price=0,
                status="published", starts_at=self.event.starts_at, expected_attendance=value,
            )
            item.tags.add(tag)
            event_list.append(item)
        response = self.get(APIClient(), "events/?tag=AI&sort=scale&price_max=0&q=Шкала")
        self.assertEqual(response.status_code, 200, response.data)
        results = response.data["results"]
        self.assertEqual([entry["id"] for entry in results],
                         [event_list[i].id for i in (3, 2, 4, 1, 0)])
        self.assertEqual([entry["expected_attendance"] for entry in results],
                         [3000, 500, 500, 499, None])
        self.assertEqual([entry["is_large"] for entry in results], [True, True, True, False, False])
        detail = self.get(APIClient(), f"events/{event_list[3].id}/").data
        self.assertEqual(detail["expected_attendance"], 3000)
        self.assertTrue(detail["is_large"])
