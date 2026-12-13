import hmac
import json
from urllib.parse import parse_qsl

from django.conf import settings
from django.contrib.auth import get_user_model, login
from django.db import transaction
from django.middleware.csrf import get_token
from django.utils import timezone
from rest_framework import serializers
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from .api_errors import Problem
from .models import Profile
from .session import SessionAuthentication

DEMO_USERS = {"valeriy": "Валерий", "gor": "Гор", "vanya": "Ваня", "guest": "Гость"}


def validate_telegram(raw, token, now):
    if not token:
        raise Problem(503, "bot_not_configured", "Токен бота ещё не настроен на сервере.")
    try:
        pairs = parse_qsl(raw, strict_parsing=True, keep_blank_values=True, max_num_fields=40)
        values = dict(pairs)
        if len(values) != len(pairs):
            raise ValueError
        received = values.pop("hash")
        check = "\n".join(f"{key}={value}" for key, value in sorted(values.items()))
        secret = hmac.digest(b"WebAppData", token.encode(), "sha256")
        calculated = hmac.new(secret, check.encode(), "sha256").hexdigest()
        if not hmac.compare_digest(calculated, received):
            raise ValueError
        if not -30 <= now - int(values["auth_date"]) <= 300:
            raise ValueError
        user = json.loads(values["user"])
        if type(user["id"]) is not int or not 0 < user["id"] < 2**63:
            raise ValueError
        if not isinstance(user.get("first_name"), str):
            raise ValueError
        return user, values.get("start_param")
    except (ValueError, KeyError, TypeError, UnicodeError):
        raise Problem(401, "invalid_init_data", "Откройте приложение заново из Telegram.") from None


@transaction.atomic
def telegram_profile(data):
    user, _ = get_user_model().objects.get_or_create(username=f"telegram_{data['id']}")
    if not user.is_active:
        raise Problem(403, "inactive_user", "Пользователь отключён.")
    name = " ".join(
        text.strip() for text in (data.get("first_name"), data.get("last_name"))
        if isinstance(text, str) and text.strip()
    )[:128] or "Telegram"
    profile, _ = Profile.objects.get_or_create(
        user=user, defaults={"telegram_id": data["id"], "display_name": name},
    )
    fields = []
    username = data.get("username")
    photo = data.get("photo_url")
    values = {
        "telegram_username": username[:64] if isinstance(username, str) else "",
        "photo_url": photo[:500] if isinstance(photo, str) and photo.startswith("https://") else "",
    }
    if data.get("allows_write_to_pm") is True:
        values["bot_can_message"] = True
    for field, value in values.items():
        if getattr(profile, field) != value:
            setattr(profile, field, value)
            fields.append(field)
    if fields:
        profile.save(update_fields=fields)
    return profile


@api_view(["GET"])
@permission_classes([AllowAny])
def csrf_token(request):
    return Response({"csrf_token": get_token(request._request)})


class TelegramInput(serializers.Serializer):
    initData = serializers.CharField(max_length=8192, trim_whitespace=False)


@api_view(["POST"])
@permission_classes([AllowAny])
def telegram_login(request):
    SessionAuthentication().enforce_csrf(request)
    incoming = TelegramInput(data=request.data)
    incoming.is_valid(raise_exception=True)
    data, start_param = validate_telegram(
        incoming.validated_data["initData"], settings.TELEGRAM_BOT_TOKEN, timezone.now().timestamp(),
    )
    profile = telegram_profile(data)
    login(request._request, profile.user)
    return Response({
        "id": profile.user_id, "display_name": profile.display_name, "start_param": start_param,
        "csrf_token": get_token(request._request),
    })


class DemoInput(serializers.Serializer):
    user = serializers.ChoiceField(choices=list(DEMO_USERS))


@api_view(["POST"])
@permission_classes([AllowAny])
def demo_login(request):
    # The Vite proxy must preserve the connections as loopback during local development.
    if not (settings.SYNAPSE_DEMO and settings.DEBUG and
            request.META.get("REMOTE_ADDR") in {"127.0.0.1", "::1"}):
        raise Problem(404, "not_found", "Локальный деморежим недоступен.")
    SessionAuthentication().enforce_csrf(request)
    incoming = DemoInput(data=request.data)
    incoming.is_valid(raise_exception=True)
    key = incoming.validated_data["user"]
    user, _ = get_user_model().objects.get_or_create(username=f"demo_{key}")
    Profile.objects.get_or_create(user=user, defaults={"display_name": DEMO_USERS[key]})
    login(request._request, user)
    return Response({
        "id": user.pk, "display_name": DEMO_USERS[key], "demo": True,
        "csrf_token": get_token(request._request),
    })
