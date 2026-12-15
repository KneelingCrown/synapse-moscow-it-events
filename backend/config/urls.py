from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path


def health(request):
    return JsonResponse({"service": "synapse", "status": "ok", "api": "/api/v1/events/"})


urlpatterns = [
    path("", health),
    path("health/", health),
    path("admin/", admin.site.urls),
    path("api/v1/", include("events.urls")),
]
