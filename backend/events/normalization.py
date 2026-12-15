import unicodedata

from django.core.exceptions import ValidationError


def normalize(value):
    return " ".join(unicodedata.normalize("NFKC", value or "").casefold().split())


def validate_team_tag(value):
    if any(char in "<>" or unicodedata.category(char) in {"Ps", "Pe"} for char in value or ""):
        raise ValidationError("Тег команды должен быть без скобок.", code="brackets")
