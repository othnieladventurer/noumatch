"""Mobile-product metrics for the admin overview.

Every metric carries its period, timezone, source and status so the UI never
shows invented precision. Haiti time defines operational day boundaries.
"""
from datetime import datetime, time, timedelta
from statistics import median
from zoneinfo import ZoneInfo

from django.db.models import Count, Q
from django.db.models.functions import TruncDate
from django.utils import timezone

from admin_dashboard.models import (
    AdminAuditLog,
    CaseActivityLog,
    ModerationAction,
    MobileEvent,
    ProfileImpression,
    ReportCase,
)
from block.models import Block
from chat.models import Conversation, Message, MessageFlag
from interactions.models import Like, Pass
from matches.models import Match
from report.models import Report
from users.models import DiscoveryDeck, User

HAITI_TZ_NAME = "America/Port-au-Prince"
HAITI_TZ = ZoneInfo(HAITI_TZ_NAME)
MOBILE_ACTIVE_TYPES = ("app_open", "session_start")
SEVERITY_ORDER = {"critical": 0, "high": 1, "medium": 2, "low": 3}
PRIORITY_TO_SEVERITY = {"critical": "critical", "high": "high", "medium": "medium", "low": "low"}


def parse_date_param(value, fallback=None):
    if not value:
        return fallback
    try:
        return datetime.strptime(value, "%Y-%m-%d").date()
    except (TypeError, ValueError):
        return fallback


def haiti_today():
    return timezone.now().astimezone(HAITI_TZ).date()


def resolve_period(request, default_days=0):
    today = haiti_today()
    date_to = parse_date_param(request.GET.get("date_to"), today)
    default_from = today - timedelta(days=default_days) if default_days else today
    date_from = parse_date_param(request.GET.get("date_from"), default_from)
    if date_from > date_to:
        date_from, date_to = date_to, date_from
    start = datetime.combine(date_from, time.min, tzinfo=HAITI_TZ)
    end = datetime.combine(date_to + timedelta(days=1), time.min, tzinfo=HAITI_TZ)
    return {
        "date_from": date_from,
        "date_to": date_to,
        "start": start,
        "end": end,
        "timezone": HAITI_TZ_NAME,
        "timezone_label": "Haiti time (America/Port-au-Prince)",
        "period_label": f"{date_from.isoformat()} to {date_to.isoformat()}",
    }


def event_environment_filter(request):
    env = (request.GET.get("environment") or "release").strip().lower()
    if env in {"all", "release", "expo_go", "development"}:
        return env
    return "release"


def _metric(value, *, source, period, status="measured", definition="", numerator=None, denominator=None, gap=None, unit="count"):
    if isinstance(period, dict):
        period_label = period["period_label"]
        timezone_label = period["timezone_label"]
    else:
        period_label = period
        timezone_label = "Haiti time (America/Port-au-Prince)"
    return {
        "value": value,
        "unit": unit,
        "period": period_label,
        "timezone": timezone_label,
        "source": source,
        "status": status,
        "definition": definition,
        "numerator": numerator,
        "denominator": denominator,
        "gap": gap,
    }


def _mobile_events(request, start, end, env):
    qs = MobileEvent.objects.filter(server_received_at__gte=start, server_received_at__lt=end)
    if env != "all":
        qs = qs.filter(environment=env)
    return qs


def _exclude_staff_ids():
    return set(User.objects.filter(Q(is_staff=True) | Q(is_superuser=True)).values_list("id", flat=True))


def mobile_events_started_at():
    first = MobileEvent.objects.order_by("server_received_at").values_list("server_received_at", flat=True).first()
    return first


def _active_users_series(events_qs):
    by_day = {}
    rows = (
        events_qs.filter(event_type__in=MOBILE_ACTIVE_TYPES, user__isnull=False)
        .values_list("server_received_at", "user_id")
    )
    for received_at, user_id in rows:
        if not user_id:
            continue
        day = received_at.astimezone(HAITI_TZ).date()
        by_day.setdefault(day, set()).add(user_id)
    return {day: len(users) for day, users in by_day.items()}


def safe_rate(numerator, denominator):
    if not denominator:
        return None
    return round((numerator / denominator) * 100, 1)


def build_overview(request):
    period = resolve_period(request)
    start, end = period["start"], period["end"]
    env = event_environment_filter(request)
    env_label = "all environments" if env == "all" else env
    staff_ids = _exclude_staff_ids()
    events_qs = _mobile_events(request, start, end, env).exclude(user_id__in=staff_ids)
    started_at = mobile_events_started_at()
    telemetry_gap = (
        None
        if started_at is not None
        else "No mobile telemetry has been received yet. Mobile active users are unavailable until the instrumentation release."
    )
    before_instrumentation = started_at is not None and end <= started_at

    # --- Headline metrics -------------------------------------------------
    active_user_ids = set(
        events_qs.filter(event_type__in=MOBILE_ACTIVE_TYPES, user__isnull=False)
        .exclude(user_id__in=staff_ids)
        .values_list("user_id", flat=True)
        .distinct()
    )
    active_users = _metric(
        None if telemetry_gap or before_instrumentation else len(active_user_ids),
        source=f"mobile_events ({env_label})",
        period=period,
        status="unavailable" if (telemetry_gap or before_instrumentation) else "measured",
        definition="Distinct authenticated users with a mobile app_open or foreground session in the period.",
        gap=telemetry_gap or ("Period is before mobile telemetry started." if before_instrumentation else None),
    )
    if started_at is not None:
        active_users["instrumentation_started_at"] = started_at

    # Newly verified members: no verified timestamp exists yet, so this is estimated from join date.
    newly_verified = (
        User.objects.filter(is_verified=True, is_staff=False, is_superuser=False, date_joined__gte=start, date_joined__lt=end)
        .count()
    )
    newly_verified_metric = _metric(
        newly_verified,
        source="users.is_verified + date_joined",
        period=period,
        status="estimated",
        definition="Members marked verified whose account was created in the period.",
        gap="No verification timestamp is stored; this uses the signup date as a proxy.",
    )

    # Engaged discoverers: distinct non-staff users with like or pass server rows in period.
    decision_user_ids = set()
    for model in (Like, Pass):
        decision_user_ids.update(
            model.objects.filter(created_at__gte=start, created_at__lt=end)
            .exclude(from_user_id__in=staff_ids)
            .values_list("from_user_id", flat=True)
            .distinct()
        )
    engaged_metric = _metric(
        len(decision_user_ids),
        source="interactions_like_pass",
        period=period,
        status="measured",
        definition="Distinct non-staff users with at least one like or pass in the period.",
    )

    matches_in_period = Match.objects.filter(created_at__gte=start, created_at__lt=end).exclude(
        Q(user1_id__in=staff_ids) | Q(user2_id__in=staff_ids)
    )
    matches_total = matches_in_period.count()
    matches_with_conversation = Conversation.objects.filter(
        match__in=matches_in_period,
        first_message_at__isnull=False,
    ).count()
    matches_conv_metric = _metric(
        matches_with_conversation,
        source="matches + chat_conversation.first_message_at",
        period=period,
        status="measured",
        definition="Matches created in the period that reached at least one user message.",
        numerator=matches_with_conversation,
        denominator=matches_total,
    )
    matches_conv_metric["rate"] = safe_rate(matches_with_conversation, matches_total)

    open_critical_cases = ReportCase.objects.filter(
        priority="critical",
        status__in=["open", "in_progress"],
    ).count()
    open_overdue_cases = ReportCase.objects.filter(
        status__in=["open", "in_progress"],
        due_at__lt=timezone.now(),
    ).count()
    critical_metric = _metric(
        open_critical_cases,
        source="report_cases",
        period="current state (not limited to selected period)",
        status="measured",
        definition="Critical-priority report cases that are open or in progress now.",
    )
    critical_metric["open_overdue_cases"] = open_overdue_cases

    # --- Activation funnel (same signup cohort) ---------------------------
    cohort_users = User.objects.filter(
        is_staff=False,
        is_superuser=False,
        date_joined__gte=start,
        date_joined__lt=end,
    )
    cohort_ids = set(cohort_users.values_list("id", flat=True))
    if cohort_ids:
        verified_ids = set(cohort_users.filter(is_verified=True).values_list("id", flat=True))
        profile_ready_ids = set(cohort_users.filter(profile_score__gte=60).values_list("id", flat=True))
        discovery_view_ids = set(
            ProfileImpression.objects.filter(viewer_id__in=cohort_ids, timestamp__gte=start)
            .values_list("viewer_id", flat=True)
            .distinct()
        )
        discovery_view_ids |= set(
            events_qs.filter(event_type="discovery_view", user_id__in=cohort_ids)
            .values_list("user_id", flat=True)
            .distinct()
        )
        first_decision_ids = set()
        for model in (Like, Pass):
            first_decision_ids |= set(
                model.objects.filter(from_user_id__in=cohort_ids).values_list("from_user_id", flat=True)
            )
        first_match_ids = set()
        for row in Match.objects.filter(Q(user1_id__in=cohort_ids) | Q(user2_id__in=cohort_ids)).values("user1_id", "user2_id"):
            if row["user1_id"] in cohort_ids:
                first_match_ids.add(row["user1_id"])
            if row["user2_id"] in cohort_ids:
                first_match_ids.add(row["user2_id"])
        first_message_ids = set(
            Message.objects.filter(sender_id__in=cohort_ids, sender_type="user", conversation__isnull=False)
            .values_list("sender_id", flat=True)
            .distinct()
        )
        # First reply: cohort user has sent a user message in a conversation where another user also sent one.
        conversations_with_multi_senders = set()
        for row in (
            Message.objects.filter(conversation__isnull=False, sender_type="user", sender_id__isnull=False)
            .values("conversation_id")
            .annotate(sender_count=Count("sender_id", distinct=True))
            .filter(sender_count__gte=2)
        ):
            conversations_with_multi_senders.add(row["conversation_id"])
        first_reply_ids = set(
            Message.objects.filter(
                sender_id__in=cohort_ids,
                sender_type="user",
                conversation_id__in=conversations_with_multi_senders,
            ).values_list("sender_id", flat=True).distinct()
        )
    else:
        verified_ids = profile_ready_ids = discovery_view_ids = set()
        first_decision_ids = first_match_ids = first_message_ids = first_reply_ids = set()

    funnel_steps = [
        ("registration_started", "Registration started", len(cohort_ids), "measured", "users.date_joined in cohort"),
        ("otp_verified", "OTP verified", len(verified_ids), "estimated", "users.is_verified (verification timestamp not stored)"),
        ("profile_ready", "Profile ready", len(profile_ready_ids), "estimated", "users.profile_score >= 60"),
        ("first_discovery_view", "First discovery view", len(discovery_view_ids), "measured", "profile_impressions or discovery_view event"),
        ("first_decision", "First decision", len(first_decision_ids), "measured", "likes + passes server rows"),
        ("first_match", "First match", len(first_match_ids), "measured", "matches server rows"),
        ("first_message", "First message", len(first_message_ids), "measured", "user messages with a conversation"),
        ("first_reply", "First reply", len(first_reply_ids), "measured", "conversation with 2+ distinct user senders"),
    ]
    funnel = []
    previous_count = None
    cohort_size = len(cohort_ids)
    for key, label, count, status_value, source in funnel_steps:
        funnel.append({
            "key": key,
            "label": label,
            "count": count,
            "conversion_from_previous": safe_rate(count, previous_count) if previous_count is not None else None,
            "conversion_from_start": safe_rate(count, cohort_size),
            "status": status_value,
            "source": source,
            "denominator": previous_count if previous_count is not None else cohort_size,
        })
        previous_count = count
    funnel_meta = {
        "cohort": "Users created in the selected period (same signup cohort).",
        "period": period["period_label"],
        "timezone": period["timezone_label"],
        "status_note": "OTP verified and profile ready are estimated because timestamps are not stored. Discovery view before the instrumentation date uses profile impressions.",
    }

    # --- Activity trend (14/30 days) --------------------------------------
    try:
        days = int(request.GET.get("days") or 14)
    except (TypeError, ValueError):
        days = 14
    days = 30 if days >= 30 else 14
    today = haiti_today()
    trend_start_day = today - timedelta(days=days - 1)
    trend_start = datetime.combine(trend_start_day, time.min, tzinfo=HAITI_TZ)
    trend_end = datetime.combine(today + timedelta(days=1), time.min, tzinfo=HAITI_TZ)
    trend_events = _mobile_events(request, trend_start, trend_end, env).exclude(user_id__in=staff_ids)
    series_map = _active_users_series(trend_events)
    first_event_day = started_at.astimezone(HAITI_TZ).date() if started_at else None
    trend = []
    for offset in range(days):
        day = trend_start_day + timedelta(days=offset)
        if first_event_day is None or day < first_event_day:
            value = None
        else:
            value = series_map.get(day, 0)
        trend.append({
            "date": day.isoformat(),
            "active_users": value,
            "available": value is not None,
        })
    previous_trend_start = trend_start - timedelta(days=days)
    previous_map = _active_users_series(_mobile_events(request, previous_trend_start, trend_start, env).exclude(user_id__in=staff_ids)) if first_event_day and (previous_trend_start.astimezone(HAITI_TZ).date() >= first_event_day) else {}
    previous_total = sum(previous_map.values()) if previous_map else None
    current_total = sum(item["active_users"] or 0 for item in trend)
    trend_meta = {
        "days": days,
        "period": f"{trend_start_day.isoformat()} to {today.isoformat()}",
        "timezone": period["timezone_label"],
        "source": f"mobile_events ({env_label})",
        "current_total": current_total,
        "previous_total": previous_total,
        "unavailable_before": first_event_day.isoformat() if first_event_day else None,
        "comparison": None if previous_total is None else safe_rate(current_total - previous_total, previous_total),
    }

    # --- Discovery batch panel --------------------------------------------
    active_decks = DiscoveryDeck.objects.filter(expires_at__gt=timezone.now()).exclude(viewer_id__in=staff_ids)
    deck_rows = list(active_decks.values_list("profile_ids", flat=True))
    deck_sizes = [len(ids or []) for ids in deck_rows]
    discovery = {
        "active_decks": len(deck_sizes),
        "initial_20_assigned": sum(1 for size in deck_sizes if size >= 20),
        "reached_40": sum(1 for size in deck_sizes if size >= 40),
        "unlocked_batches": sum(max(0, size - 20) // 5 for size in deck_sizes),
        "empty_decks": sum(1 for size in deck_sizes if size == 0),
        "avg_assigned": round(sum(deck_sizes) / len(deck_sizes), 1) if deck_sizes else None,
        "period": "current state",
        "timezone": period["timezone_label"],
        "source": "users_discoverydeck + likes/passes + profile_impressions",
        "status": "measured",
        "gap": "Unlock and decision events are not yet emitted by the mobile app; deck sizes and decisions come from server rows.",
    }

    # --- Prioritized safety queue -----------------------------------------
    safety_items, safety_summary = build_safety_queue(request)
    alerts = []
    if open_critical_cases:
        alerts.append({
            "level": "critical",
            "title": f"{open_critical_cases} open critical safety case(s)",
            "detail": "Review the safety queue now.",
            "link": "/admin/safety-queue?severity=critical",
        })
    if open_overdue_cases:
        alerts.append({
            "level": "warning",
            "title": f"{open_overdue_cases} overdue safety case(s)",
            "detail": "Cases passed their due time.",
            "link": "/admin/safety-queue?overdue=1",
        })
    error_count = events_qs.filter(event_type__in=("app_error", "api_error")).count()
    if error_count:
        alerts.append({
            "level": "warning",
            "title": f"{error_count} mobile error event(s) in this period",
            "detail": "App health telemetry reports failures.",
            "link": "/admin/app-health",
        })
    if telemetry_gap:
        alerts.append({
            "level": "info",
            "title": "Mobile telemetry has not started",
            "detail": "Active-user and trend metrics stay unavailable until the app sends events.",
            "link": "/admin/app-health",
        })

    return {
        "generated_at": timezone.now(),
        "period": {
            "date_from": period["date_from"].isoformat(),
            "date_to": period["date_to"].isoformat(),
            "label": period["period_label"],
            "timezone": period["timezone"],
            "timezone_label": period["timezone_label"],
        },
        "environment": env,
        "environment_label": env_label,
        "scope": "mobile activity; public web traffic is excluded",
        "telemetry_started_at": started_at,
        "headline": {
            "mobile_active_users": active_users,
            "newly_verified_members": newly_verified_metric,
            "engaged_discoverers": engaged_metric,
            "matches_to_conversation": matches_conv_metric,
            "open_critical_safety_cases": critical_metric,
        },
        "funnel": funnel,
        "funnel_meta": funnel_meta,
        "trend": trend,
        "trend_meta": trend_meta,
        "discovery": discovery,
        "safety_summary": safety_summary,
        "safety_queue": safety_items[:8],
        "alerts": alerts,
    }


def build_safety_queue(request, limit=200):
    """Consolidated safety queue from reports, flagged messages, profile reviews, and cases."""
    now = timezone.now()
    qs = Report.objects.select_related("reporter", "reported_user").prefetch_related(
        "cases__assignments__staff_user"
    ).filter(status__in=["pending", "investigating"]).order_by("-created_at")

    report_severity = {
        "underage": "critical",
        "harassment": "high",
        "scam": "high",
        "privacy_violation": "high",
        "inappropriate_content": "medium",
        "offensive_language": "medium",
        "fake_profile": "medium",
        "spam": "low",
        "other": "medium",
    }
    items = []
    for report in qs[:limit]:
        cases = sorted(list(report.cases.all()), key=lambda item: item.created_at, reverse=True)
        active_case = next((case for case in cases if case.status in {"open", "in_progress"}), None)
        assignment = None
        if active_case:
            assignment = next((a for a in active_case.assignments.all() if a.active), None)
        severity = report_severity.get(report.reason, "medium")
        if active_case and active_case.priority in {"critical", "high"}:
            severity = PRIORITY_TO_SEVERITY.get(active_case.priority, severity)
        due_at = active_case.due_at if active_case else None
        items.append({
            "key": f"report-{report.id}",
            "type": "report",
            "id": report.id,
            "severity": severity,
            "created_at": report.created_at,
            "age_hours": round((now - report.created_at).total_seconds() / 3600, 1),
            "overdue": bool(due_at and due_at < now and active_case and active_case.status in {"open", "in_progress"}),
            "title": f"{report.get_reason_display()} report #{report.id}",
            "subject_user_id": report.reported_user_id,
            "subject_name": f"{report.reported_user.first_name} {report.reported_user.last_name}".strip() or report.reported_user.email,
            "subject_email": report.reported_user.email,
            "reporter_email": report.reporter.email if report.reporter else None,
            "status": report.status,
            "case_id": active_case.id if active_case else None,
            "case_status": active_case.status if active_case else None,
            "priority": active_case.priority if active_case else None,
            "due_at": due_at,
            "owner": (
                {
                    "id": assignment.staff_user_id,
                    "name": f"{assignment.staff_user.email}",
                }
                if assignment else None
            ),
            "next_action": "Assign owner" if not active_case else ("Overdue review" if due_at and due_at < now else "Review and decide"),
            "description": report.description,
            "link": f"/admin/reports?report={report.id}",
            "repeat_offender": Report.objects.filter(reported_user_id=report.reported_user_id, created_at__gte=now - timedelta(days=30)).count() >= 2,
        })

    flagged_qs = MessageFlag.objects.select_related("message__sender", "message__conversation").order_by("-created_at")[:limit]
    flag_severity = {"threat": "critical", "abuse": "high", "harassment": "high", "spam": "medium"}
    for flag in flagged_qs:
        sender = flag.message.sender if flag.message else None
        items.append({
            "key": f"flag-{flag.id}",
            "type": "flagged_message",
            "id": flag.id,
            "severity": flag_severity.get(flag.reason, "medium"),
            "created_at": flag.created_at,
            "age_hours": round((now - flag.created_at).total_seconds() / 3600, 1),
            "overdue": False,
            "title": f"Flagged message #{flag.message_id} ({flag.reason})",
            "subject_user_id": sender.id if sender else None,
            "subject_name": (f"{sender.first_name} {sender.last_name}".strip() or sender.email) if sender else "Unknown sender",
            "subject_email": sender.email if sender else None,
            "reporter_email": None,
            "status": "open",
            "case_id": None,
            "case_status": None,
            "priority": flag_severity.get(flag.reason, "medium"),
            "due_at": None,
            "owner": None,
            "next_action": "Review flagged content",
            "description": "",
            "sensitive_content": flag.message.content if flag.message else "",
            "link": "/admin/flagged-messages",
        })

    review_users = User.objects.filter(
        Q(photo_review_required=True) | Q(bio_review_required=True),
        is_staff=False,
        is_superuser=False,
    ).order_by("-date_joined")[:limit]
    for user in review_users:
        reasons = []
        if user.photo_review_required:
            reasons.append("photo")
        if user.bio_review_required:
            reasons.append("bio")
        reference_time = user.photo_review_required_at or user.bio_review_required_at or user.date_joined
        items.append({
            "key": f"review-{user.id}",
            "type": "profile_review",
            "id": user.id,
            "severity": "medium",
            "created_at": reference_time,
            "age_hours": round((now - reference_time).total_seconds() / 3600, 1),
            "overdue": False,
            "title": f"Profile {' + '.join(reasons)} review needed",
            "subject_user_id": user.id,
            "subject_name": f"{user.first_name} {user.last_name}".strip() or user.email,
            "subject_email": user.email,
            "reporter_email": None,
            "status": "open",
            "case_id": None,
            "case_status": None,
            "priority": "medium",
            "due_at": None,
            "owner": None,
            "next_action": "Review profile content",
            "description": user.photo_review_reason if user.photo_review_required else user.bio_review_reason,
            "link": f"/admin/members/{user.id}",
        })

    # Sort by severity then age.
    items.sort(key=lambda item: (SEVERITY_ORDER.get(item["severity"], 9), -item["age_hours"]))

    # Apply filters.
    type_filter = (request.GET.get("type") or "all").strip().lower()
    severity_filter = (request.GET.get("severity") or "all").strip().lower()
    status_filter = (request.GET.get("status") or "open").strip().lower()
    overdue_filter = request.GET.get("overdue") in {"1", "true", "True"}
    sort_by = (request.GET.get("sort") or "severity").strip().lower()
    search = (request.GET.get("q") or "").strip().lower()

    filtered = []
    for item in items:
        if type_filter != "all" and item["type"] != type_filter:
            continue
        if severity_filter != "all" and item["severity"] != severity_filter:
            continue
        if status_filter == "open" and item["status"] not in {"pending", "investigating", "open"}:
            continue
        if overdue_filter and not item["overdue"]:
            continue
        if search and search not in (item["title"] + " " + (item["subject_email"] or "") + " " + (item["subject_name"] or "")).lower():
            continue
        filtered.append(item)

    if sort_by == "age":
        filtered.sort(key=lambda item: item["created_at"])
    else:
        filtered.sort(key=lambda item: (SEVERITY_ORDER.get(item["severity"], 9), -item["age_hours"]))

    open_reports = Report.objects.filter(status="pending").count()
    investigating_reports = Report.objects.filter(status="investigating").count()
    open_cases = ReportCase.objects.filter(status__in=["open", "in_progress"]).count()
    overdue_cases = ReportCase.objects.filter(status__in=["open", "in_progress"], due_at__lt=now).count()
    flagged_count = MessageFlag.objects.count()
    review_count = User.objects.filter(Q(photo_review_required=True) | Q(bio_review_required=True), is_staff=False, is_superuser=False).count()
    summary = {
        "pending_reports": open_reports,
        "investigating_reports": investigating_reports,
        "open_cases": open_cases,
        "overdue_cases": overdue_cases,
        "flagged_messages": flagged_count,
        "profile_reviews": review_count,
        "total_open_items": len(items),
        "period": "current state",
        "timezone": HAITI_TZ_NAME,
        "source": "reports + report_cases + flagged_messages + users moderation flags",
    }

    staff = list(
        User.objects.filter(is_staff=True, is_active=True)
        .order_by("email")
        .values("id", "email", "first_name", "last_name")
    )
    staff_payload = [
        {
            "id": row["id"],
            "email": row["email"],
            "name": f"{row['first_name']} {row['last_name']}".strip() or row["email"],
        }
        for row in staff
    ]

    # Sensitive flag content is visible only to moderators/superusers.
    from admin_dashboard.permissions import has_capability

    if not has_capability(request.user, "members.read_sensitive"):
        for item in filtered:
            item.pop("sensitive_content", None)
            item["sensitive_redacted"] = item["type"] == "flagged_message"

    return filtered, {"summary": summary, "items": filtered[:limit], "total": len(filtered), "staff": staff_payload}


def build_member_timeline(user, include_sensitive=False, limit=80):
    """Counts-first member timeline. Message bodies are only included when allowed."""
    now = timezone.now()
    events = []

    events.append({
        "type": "signup",
        "at": user.date_joined,
        "title": "Account created",
        "detail": "Verified" if user.is_verified else "Verification pending",
        "meta": {"is_verified": user.is_verified},
    })
    for action in ModerationAction.objects.filter(user=user).select_related("actor", "case").order_by("-created_at")[:20]:
        events.append({
            "type": "restriction",
            "at": action.created_at,
            "title": f"{action.get_action_type_display()} by {action.actor.email if action.actor else 'System'}",
            "detail": action.reason,
            "meta": {
                "action_id": action.id,
                "action_type": action.action_type,
                "expires_at": action.expires_at,
                "case_id": action.case_id,
                "evidence_ref": action.evidence_ref,
                "is_reversed": action.is_reversed,
                "revoked_sessions": action.revoked_sessions,
            },
        })
    for like in Like.objects.filter(from_user=user).select_related("to_user").order_by("-created_at")[:10]:
        events.append({
            "type": "discovery_decision",
            "at": like.created_at,
            "title": f"Liked {like.to_user.email}",
            "detail": like.type,
            "meta": {"decision": "like", "target_user_id": like.to_user_id},
        })
    for passed in Pass.objects.filter(from_user=user).select_related("to_user").order_by("-created_at")[:10]:
        events.append({
            "type": "discovery_decision",
            "at": passed.created_at,
            "title": f"Passed {passed.to_user.email}",
            "detail": "pass",
            "meta": {"decision": "pass", "target_user_id": passed.to_user_id},
        })
    for match in Match.objects.filter(Q(user1=user) | Q(user2=user)).select_related("user1", "user2").order_by("-created_at")[:10]:
        other = match.user2 if match.user1_id == user.id else match.user1
        events.append({
            "type": "match",
            "at": match.created_at,
            "title": f"Matched with {other.email}",
            "detail": "Match created",
            "meta": {"match_id": match.id, "other_user_id": other.id},
        })
    for report in Report.objects.filter(Q(reported_user=user) | Q(reporter=user)).select_related("reporter", "reported_user").order_by("-created_at")[:10]:
        direction = "received" if report.reported_user_id == user.id else "filed"
        events.append({
            "type": "report",
            "at": report.created_at,
            "title": f"Report {direction}: {report.get_reason_display()}",
            "detail": report.status,
            "meta": {"report_id": report.id, "direction": direction, "status": report.status},
        })
    for conversation in Conversation.objects.filter(Q(match__user1=user) | Q(match__user2=user)).select_related("match").order_by("-updated_at")[:10]:
        msg_count = conversation.messages.filter(sender_type="user").count()
        events.append({
            "type": "conversation",
            "at": conversation.first_message_at or conversation.created_at,
            "title": f"Conversation with {msg_count} user message(s)",
            "detail": "First message sent" if conversation.first_message_at else "No messages yet",
            "meta": {
                "conversation_id": conversation.id,
                "first_message_at": conversation.first_message_at,
                "message_count": msg_count,
                "has_reply": conversation.messages.filter(sender_type="user").values("sender_id").distinct().count() >= 2,
            },
        })
    for session in MobileEvent.objects.filter(user=user, event_type__in=MOBILE_ACTIVE_TYPES).order_by("-server_received_at")[:5]:
        events.append({
            "type": "app_session",
            "at": session.server_received_at,
            "title": f"Mobile app open ({session.platform}, {session.app_version or 'unknown version'})",
            "detail": session.environment,
            "meta": {"session_id": session.session_id, "environment": session.environment},
        })
    for audit in AdminAuditLog.objects.filter(target_type="user", target_id=str(user.id)).select_related("actor").order_by("-created_at")[:20]:
        events.append({
            "type": "audit",
            "at": audit.created_at,
            "title": f"Admin action: {audit.action}",
            "detail": audit.reason,
            "meta": {"actor": audit.actor.email if audit.actor else "System", "action": audit.action},
        })

    events.sort(key=lambda item: item["at"], reverse=True)
    return events[:limit]
