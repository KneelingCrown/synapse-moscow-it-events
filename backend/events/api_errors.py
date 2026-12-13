from django.http import JsonResponse
from rest_framework.exceptions import APIException
from rest_framework.views import exception_handler


class Problem(APIException):
    def __init__(self, status, code, message):
        self.status_code = status
        super().__init__(message, code=code)


def handle_exception(exc, context):
    response = exception_handler(exc, context)
    if response is None:
        return None
    content = response.data
    detail = content.get("detail") if isinstance(content, dict) else None
    response.data = {
        "code": getattr(detail, "code", "validation_error"),
        "message": str(detail) if detail is not None else "Проверьте поля запроса",
        "fields": {} if detail is not None else content,
    }
    return response


def csrf_failure(request, reason=""):
    return JsonResponse({
        "code": "csrf_failed", "message": "Обновите CSRF-токен", "fields": {},
    }, status=403)
