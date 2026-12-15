from django.contrib import admin, messages
from django.utils import timezone

from .event_workflow import after_edit, snapshot
from .importing import approve_origin
from .models import Event, EventChange, EventOrigin, Notification, Source, Tag, Team


@admin.register(Event)
class EventAdmin(admin.ModelAdmin):
    list_display = ["title", "starts_at", "format", "status", "verified_at"]
    list_filter = ["status", "type", "format"]
    search_fields = ["title", "organizer"]
    filter_horizontal = ["tags"]
    readonly_fields = ["first_published_at"]

    def save_model(self, request, obj, form, change):
        old = snapshot(Event.objects.get(pk=obj.pk)) if change else {}
        if {"price", "registration_url"}.intersection(form.changed_data):
            if obj.price_info and "price" not in form.changed_data:
                obj.price = None
            obj.price_info = {}
        if obj.status != Event.Status.DRAFT:
            obj.verified_at = timezone.now()
        super().save_model(request, obj, form, change)
        request.synapse_event_before = old

    def save_related(self, request, form, formsets, change):
        super().save_related(request, form, formsets, change)
        after_edit(form.instance, request.synapse_event_before)


@admin.register(EventOrigin)
class OriginAdmin(admin.ModelAdmin):
    list_display = ["source", "external_key", "event", "candidate", "verified_at"]
    list_filter = ["source"]
    readonly_fields = ["source", "external_key", "source_url", "reported_url", "event",
                       "candidate", "verified_at", "pending", "confirmed"]
    actions = ["confirm", "confirm_separately"]

    def has_add_permission(self, request):
        return False

    @admin.action(description="Подтвердить, связать с совпадением и опубликовать")
    def confirm(self, request, queryset):
        for origin_id in queryset.values_list("pk", flat=True):
            approve_origin(origin_id)
        self.message_user(request, "Записи проверены.", messages.SUCCESS)

    @admin.action(description="Подтвердить совпадение как самостоятельное событие")
    def confirm_separately(self, request, queryset):
        for origin_id in queryset.values_list("pk", flat=True):
            approve_origin(origin_id, separate=True)
        self.message_user(request, "Записи проверены.", messages.SUCCESS)


@admin.register(Team)
class TeamAdmin(admin.ModelAdmin):
    list_display = ["name", "emoji"]
    readonly_fields = ["name", "tag", "emoji", "description", "avatar_url"]

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Notification, EventChange)
class AuditAdmin(admin.ModelAdmin):
    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


admin.site.register([Source, Tag])
