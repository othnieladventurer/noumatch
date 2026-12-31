"""Allowlisted mobile telemetry ingest and daily rollups."""
from datetime import timedelta, timezone as dt_timezone

from django.db import IntegrityError, transaction
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from admin_dashboard.models import MobileDailyRollup, MobileEvent

EVENT_TYPE_VALUES = {choice[0] for choice in MobileEvent.EVENT_TYPES}
PLATFORM_VALUES = {choice[0] for choice in MobileEvent.PLATFORM_CHOICES}
ENVIRONMENT_VALUES = {choice[0] for choice in MobileEvent.ENVIRONMENT_CHOICES}

# Only aggregate-safe properties are accepted. Anything resembling message
# content, credentials, OTPs, or precise location is rejected.
ALLOWED_PROPERTY_KEYS = {
    "screen",
    "step",
    "surface",
    "decision",
    "deck_size",
    "batch",
    "position",
    "error_code",
    "error_type",
    "endpoint",
    "method",
    "status_code",
    "duration_ms",
    "push_type",
    "outcome",
    "reason_code",
    "app_state",
    "is_first_open",
    "target_type",
    "retry_count",
    "network_state",
    "build_channel",
}
FORBIDDEN_PROPERTY_KEYS = {
    "content",
    "text",
    "message",
    "body",
    "password",
    "otp",
    "code",
    "token",
    "email",
    "phone",
    "latitude",
    "longitude",
    "location",
    "coords",
    "bio",
    "name",
    "address",
    "ip",
    "secret",
    "authorization",
    "cookie",
}
MAX_BATCH_SIZE = 100
MAX_PROPERTY_VALUE_LENGTH = 120


def sanitize_properties(raw):
    cleaned = {}
    if not isinstance(raw, dict):
        return cleaned
    for key, value in raw.items():
        key_str = str(key)
        normalized = key_str.strip().lower()
        if normalized in FORBIDDEN_PROPERTY_KEYS:
            raise ValueError(f"Property '{key_str}' is not allowed in mobile telemetry.")
        if key_str not in ALLOWED_PROPERTY_KEYS:
            continue
        if value is None:
            continue
        if isinstance(value, bool):
            cleaned[key_str] = value
        elif isinstance(value, (int, float)):
            cleaned[key_str] = value
        else:
            text = str(value).strip()
            if len(text) > MAX_PROPERTY_VALUE_LENGTH:
                text = text[:MAX_PROPERTY_VALUE_LENGTH]
            cleaned[key_str] = text
    return cleaned


def _parse_client_time(value):
    if not value:
        return None
    if isinstance(value, str):
        parsed = parse_datetime(value)
        if parsed and timezone.is_naive(parsed):
            parsed = timezone.make_aware(parsed, dt_timezone.utc)
        return parsed
    return None


def ingest_mobile_events(user, events):
    if not isinstance(events, list):
        raise ValueError("events must be a list.")
    if len(events) > MAX_BATCH_SIZE:
        raise ValueError(f"A batch can contain at most {MAX_BATCH_SIZE} events.")
    now = timezone.now()
    accepted = 0
    duplicates = 0
    rejected = []
    created_rows = []

    for index, raw in enumerate(events):
        if not isinstance(raw, dict):
            rejected.append({"index": index, "error": "Event must be an object."})
            continue
        event_type = str(raw.get("event_type") or "").strip()
        if event_type not in EVENT_TYPE_VALUES:
            rejected.append({"index": index, "error": "Event type is not allowlisted."})
            continue
        key = str(raw.get("idempotency_key") or "").strip()
        if not key or len(key) > 120:
            rejected.append({"index": index, "error": "A stable idempotency_key is required."})
            continue
        try:
            properties = sanitize_properties(raw.get("properties"))
        except ValueError as exc:
            rejected.append({"index": index, "error": str(exc)})
            continue

        platform = str(raw.get("platform") or "unknown").strip().lower()
        if platform not in PLATFORM_VALUES:
            platform = "unknown"
        environment = str(raw.get("environment") or "release").strip().lower()
        if environment not in ENVIRONMENT_VALUES:
            environment = "development"

        payload = {
            "event_type": event_type,
            "idempotency_key": key,
            "user": user,
            "session_id": str(raw.get("session_id") or "")[:80],
            "platform": platform,
            "os_version": str(raw.get("os_version") or "")[:40],
            "app_version": str(raw.get("app_version") or "")[:40],
            "app_build": str(raw.get("app_build") or "")[:40],
            "environment": environment,
            "client_occurred_at": _parse_client_time(raw.get("client_occurred_at")),
            "server_received_at": now,
            "properties": properties,
        }
        try:
            with transaction.atomic():
                event, created = MobileEvent.objects.get_or_create(
                    idempotency_key=key,
                    defaults=payload,
                )
        except IntegrityError:
            duplicates += 1
            continue
        if created:
            accepted += 1
            created_rows.append(event)
        else:
            duplicates += 1

    return {
        "accepted": accepted,
        "duplicates": duplicates,
        "rejected": rejected,
        "events": [{"id": row.id, "event_type": row.event_type} for row in created_rows],
    }


def build_daily_rollups(days=1):
    """Aggregate events into Haiti-day rollups. Returns rows written."""
    from admin_dashboard.services.metrics import HAITI_TZ

    since = timezone.now() - timedelta(days=max(1, int(days)))
    events = MobileEvent.objects.filter(server_received_at__gte=since)
    buckets = {}
    users_by_bucket = {}
    for event in events.only("id", "event_type", "environment", "app_version", "platform", "server_received_at", "user_id").iterator():
        local_day = event.server_received_at.astimezone(HAITI_TZ).date()
        key = (local_day, event.environment, event.event_type, event.app_version or "", event.platform or "")
        buckets[key] = buckets.get(key, 0) + 1
        users_by_bucket.setdefault(key, set())
        if event.user_id:
            users_by_bucket[key].add(event.user_id)

    written = 0
    for (day, environment, event_type, app_version, platform), count in buckets.items():
        MobileDailyRollup.objects.update_or_create(
            day=day,
            environment=environment,
            event_type=event_type,
            app_version=app_version,
            platform=platform,
            defaults={"count": count, "distinct_users": len(users_by_bucket.get((day, environment, event_type, app_version, platform), set()))},
        )
        written += 1
    return written


def prune_events(retention_days):
    retention_days = int(retention_days)
    if retention_days <= 0:
        return 0
    cutoff = timezone.now() - timedelta(days=retention_days)
    deleted, _ = MobileEvent.objects.filter(server_received_at__lt=cutoff).delete()
    return deleted
