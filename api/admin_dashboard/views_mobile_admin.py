"""Mobile-product admin APIs: overview, members, safety queue, moderation, audit."""
from datetime import datetime, time, timedelta
from math import ceil

from django.db import DatabaseError, transaction
from django.db.models import Count, OuterRef, Q, Subquery
from django.shortcuts import get_object_or_404
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from admin_dashboard.models import (
    AdminAuditLog,
    CaseActivityLog,
    CaseAssignment,
    ModerationAction,
    MobileEvent,
    ProfileImpression,
    ReportCase,
)
from admin_dashboard.permissions import AdminCapability, get_admin_role, has_capability
from admin_dashboard.services.metrics import (
    HAITI_TZ,
    build_member_timeline,
    build_overview,
    build_safety_queue,
    safe_rate,
)
from admin_dashboard.services.moderation import (
    ModerationError,
    SANCTION_TYPES,
    get_active_limitation,
    get_active_restriction,
    get_active_sanction,
    get_active_shadow_ban,
    issue_moderation_action,
    sanction_payload,
    serialize_moderation_action,
)
from block.models import Block
from chat.models import Conversation, Message, MessageFlag
from interactions.models import Like, Pass
from matches.models import Match
from report.models import Report
from users.models import DiscoveryDeck, User


def _actor_name(actor):
    if not actor:
        return "System"
    return f"{actor.first_name} {actor.last_name}".strip() or actor.email


def _audit(actor, action, target_type, target_id, previous_state, new_state, reason="", moderation_action=None, metadata=None):
    return AdminAuditLog.objects.create(
        actor=actor,
        action=action,
        target_type=target_type,
        target_id=str(target_id),
        previous_state=previous_state or {},
        new_state=new_state or {},
        reason=reason or "",
        moderation_action=moderation_action,
        metadata=metadata or {},
    )


def _append_case_activity(case, event_type, title, *, actor=None, detail="", metadata=None):
    CaseActivityLog.objects.create(
        case=case,
        actor=actor,
        event_type=event_type,
        title=title[:180],
        detail=(detail or "").strip(),
        metadata=metadata or {},
    )


def _sync_report_status(case):
    report = case.report
    if report.status == "dismissed":
        return
    target = None
    if case.status in {"open", "in_progress"}:
        target = "investigating"
    elif case.status in {"resolved", "closed"}:
        target = "resolved"
    if target and report.status != target:
        report.status = target
        report.save(update_fields=["status", "updated_at"])


def _parse_dt(value):
    if not value:
        return None
    if isinstance(value, str):
        parsed = parse_datetime(value)
        if parsed and timezone.is_naive(parsed):
            parsed = timezone.make_aware(parsed, HAITI_TZ)
        return parsed
    return value


def _mini_user(user, request=None, include_photo=False):
    if not user:
        return None
    payload = {
        "id": user.id,
        "name": f"{user.first_name} {user.last_name}".strip() or user.email,
        "email": user.email,
    }
    if include_photo:
        payload["profile_photo_url"] = (
            request.build_absolute_uri(user.profile_photo.url) if (request and user.profile_photo) else None
        )
    return payload


def _active_sanctions_by_user(user_ids, now=None):
    """Map user_id -> highest-priority active sanction action."""
    now = now or timezone.now()
    priority = ("permanent_ban", "temporary_suspension", "shadow_ban", "restriction")
    result = {}
    actions = ModerationAction.objects.filter(
        user_id__in=user_ids,
        action_type__in=SANCTION_TYPES,
        is_reversed=False,
    ).filter(Q(expires_at__isnull=True) | Q(expires_at__gt=now)).order_by("-created_at")
    for action in actions:
        current = result.get(action.user_id)
        if current is None or priority.index(action.action_type) < priority.index(current.action_type):
            result[action.user_id] = action
    return result


def _sanction_dict(action):
    if not action:
        return None
    return {
        "id": action.id,
        "action_type": action.action_type,
        "action_type_label": action.get_action_type_display(),
        "reason": action.reason,
        "expires_at": action.expires_at,
        "case_id": action.case_id,
        "evidence_ref": action.evidence_ref,
    }


class AdminOverviewView(APIView):
    permission_classes = [AdminCapability]
    capability = "overview.read"

    def get(self, request):
        try:
            payload = build_overview(request)
            payload["viewer"] = {
                "id": request.user.id,
                "email": request.user.email,
                "role": get_admin_role(request.user),
            }
            return Response(payload)
        except DatabaseError as exc:
            return Response(
                {
                    "error": "Database is temporarily unavailable.",
                    "degraded": True,
                    "detail": str(exc)[:200],
                },
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )


class AdminMembersListView(APIView):
    permission_classes = [AdminCapability]
    capability = "members.read"

    def get(self, request):
        try:
            page = max(1, int(request.GET.get("page", 1) or 1))
        except (TypeError, ValueError):
            page = 1
        try:
            page_size = int(request.GET.get("page_size", 25) or 25)
        except (TypeError, ValueError):
            page_size = 25
        page_size = min(max(page_size, 1), 100)

        search = (request.GET.get("q") or "").strip()
        state = (request.GET.get("state") or "all").strip().lower()
        platform = (request.GET.get("platform") or "").strip().lower()
        version = (request.GET.get("version") or "").strip()
        last_seen = (request.GET.get("last_seen") or "").strip().lower()
        environment = (request.GET.get("environment") or "release").strip().lower()
        sort = (request.GET.get("sort") or "newest").strip().lower()
        now = timezone.now()

        qs = User.objects.filter(is_staff=False, is_superuser=False)
        if search:
            qs = qs.filter(
                Q(email__icontains=search)
                | Q(first_name__icontains=search)
                | Q(last_name__icontains=search)
                | Q(username__icontains=search)
            )
        if state == "active":
            qs = qs.filter(is_active=True)
        elif state == "restricted":
            qs = qs.filter(
                Q(is_active=False)
                | Q(
                    moderation_actions__action_type__in=SANCTION_TYPES,
                    moderation_actions__is_reversed=False,
                )
            ).distinct()
        elif state in {"limited", "shadow_banned", "suspended", "banned", "sanctioned"}:
            type_map = {
                "limited": "restriction",
                "shadow_banned": "shadow_ban",
                "suspended": "temporary_suspension",
                "banned": "permanent_ban",
            }
            sanction_types = [type_map[state]] if state in type_map else SANCTION_TYPES
            qs = qs.filter(
                moderation_actions__action_type__in=sanction_types,
                moderation_actions__is_reversed=False,
            ).filter(
                Q(moderation_actions__expires_at__isnull=True) | Q(moderation_actions__expires_at__gt=now)
            ).distinct()
        elif state == "warned":
            qs = qs.filter(
                moderation_actions__action_type="warning",
                moderation_actions__is_reversed=False,
            ).distinct()
        elif state == "reported":
            qs = qs.filter(reports_received__isnull=False).distinct()
        elif state == "verified":
            qs = qs.filter(is_verified=True)

        if platform or version:
            event_filter = Q(user_id__in=qs.values("id"))
            if environment in {"release", "expo_go", "development"}:
                event_filter &= Q(environment=environment)
            if platform:
                event_filter &= Q(platform=platform)
            if version:
                event_filter &= Q(app_version=version)
            matching_ids = MobileEvent.objects.filter(event_filter).values_list("user_id", flat=True).distinct()
            qs = qs.filter(id__in=matching_ids)

        if last_seen in {"24h", "7d", "30d"}:
            delta = {"24h": timedelta(hours=24), "7d": timedelta(days=7), "30d": timedelta(days=30)}[last_seen]
            cutoff = now - delta
            mobile_ids = MobileEvent.objects.filter(server_received_at__gte=cutoff).values_list("user_id", flat=True).distinct()
            qs = qs.filter(Q(last_activity__gte=cutoff) | Q(id__in=mobile_ids)).distinct()

        if sort == "oldest":
            qs = qs.order_by("date_joined")
        elif sort == "last_seen":
            qs = qs.order_by("-last_activity", "-date_joined")
        elif sort == "reports":
            qs = qs.annotate(report_count=Count("reports_received")).order_by("-report_count", "-date_joined")
        else:
            qs = qs.order_by("-date_joined")

        total = qs.count()
        start = (page - 1) * page_size
        users = list(qs[start:start + page_size])
        user_ids = [user.id for user in users]

        last_events = {}
        for event in MobileEvent.objects.filter(user_id__in=user_ids, event_type__in=("app_open", "session_start", "screen_view")).order_by("-server_received_at"):
            last_events.setdefault(event.user_id, event)

        reports_count = {
            row["reported_user_id"]: row["count"]
            for row in Report.objects.filter(reported_user_id__in=user_ids).values("reported_user_id").annotate(count=Count("id"))
        }
        open_case_count = {
            row["report__reported_user_id"]: row["count"]
            for row in ReportCase.objects.filter(
                report__reported_user_id__in=user_ids, status__in=["open", "in_progress"]
            ).values("report__reported_user_id").annotate(count=Count("id"))
        }
        match_count = {uid: 0 for uid in user_ids}
        for row in Match.objects.filter(Q(user1_id__in=user_ids) | Q(user2_id__in=user_ids)).values("user1_id", "user2_id"):
            if row["user1_id"] in match_count:
                match_count[row["user1_id"]] += 1
            if row["user2_id"] in match_count:
                match_count[row["user2_id"]] += 1
        decisions = {uid: 0 for uid in user_ids}
        for model in (Like, Pass):
            for row in model.objects.filter(from_user_id__in=user_ids).values("from_user_id").annotate(count=Count("id")):
                decisions[row["from_user_id"]] += row["count"]

        sanctions = _active_sanctions_by_user(user_ids, now=now)

        data = []
        for user in users:
            last_event = last_events.get(user.id)
            last_mobile = last_event.server_received_at if last_event else None
            if last_mobile and (not user.last_activity or last_mobile >= user.last_activity):
                last_seen_at, last_seen_source = last_mobile, "mobile_event"
            elif user.last_activity:
                last_seen_at, last_seen_source = user.last_activity, "users.last_activity (estimated)"
            else:
                last_seen_at, last_seen_source = None, "unavailable"
            sanction = sanctions.get(user.id)
            hard_restricted = bool(sanction and sanction.action_type in ModerationAction.RESTRICTION_TYPES)
            if not user.is_active or hard_restricted:
                risk_status = "restricted"
            elif sanction or reports_count.get(user.id, 0) >= 2:
                risk_status = "watch"
            else:
                risk_status = "safe"
            data.append({
                "id": user.id,
                "email": user.email,
                "first_name": user.first_name,
                "last_name": user.last_name,
                "username": user.username,
                "full_name": f"{user.first_name} {user.last_name}".strip() or user.email,
                "gender": user.gender or "",
                "city": user.city,
                "country": user.country,
                "bio": user.bio,
                "birth_date": user.birth_date,
                "account_type": user.account_type,
                "date_joined": user.date_joined,
                "is_active": user.is_active,
                "is_verified": user.is_verified,
                "profile_score": user.profile_score,
                "profile_completion_percent": user.profile_score,
                "risk_status": risk_status,
                "active_sanction": _sanction_dict(sanction),
                "restriction": {
                    "action_type": sanction.action_type,
                    "expires_at": sanction.expires_at,
                } if (sanction and sanction.action_type in ModerationAction.RESTRICTION_TYPES) else None,
                "reports_received_count": reports_count.get(user.id, 0),
                "open_cases_count": open_case_count.get(user.id, 0),
                "matches_count": match_count.get(user.id, 0),
                "discovery_decisions_count": decisions.get(user.id, 0),
                "last_seen_at": last_seen_at,
                "last_seen_source": last_seen_source,
                "platform": last_event.platform if last_event else None,
                "app_version": last_event.app_version if last_event else None,
                "environment": last_event.environment if last_event else None,
                "profile_photo_url": request.build_absolute_uri(user.profile_photo.url) if user.profile_photo else None,
            })

        platforms = list(MobileEvent.objects.exclude(platform="").values_list("platform", flat=True).distinct())
        versions = list(MobileEvent.objects.exclude(app_version="").values_list("app_version", flat=True).distinct())

        return Response({
            "data": data,
            "total": total,
            "page": page,
            "page_size": page_size,
            "pages": ceil(total / page_size) if total else 1,
            "filters": {
                "q": search,
                "state": state,
                "platform": platform,
                "version": version,
                "last_seen": last_seen,
                "environment": environment,
                "sort": sort,
            },
            "facets": {"platforms": sorted(platforms), "versions": sorted(versions)},
            "capabilities": {
                "members_write": has_capability(request.user, "members.write"),
                "moderation_write": has_capability(request.user, "moderation.write"),
            },
            "meta": {
                "timezone": "America/Port-au-Prince",
                "source": "users + mobile_events + reports + moderation_actions",
                "note": "Last seen prefers measured mobile events; otherwise users.last_activity is an estimate.",
            },
        })

    def post(self, request):
        """Create an app user from the admin dashboard."""
        if not has_capability(request.user, "members.write"):
            return Response({"error": "Your role cannot create users."}, status=403)
        data = request.data
        email = str(data.get("email") or "").strip().lower()
        password = str(data.get("password") or "")
        if not email or not password:
            return Response({"error": "Email and password are required."}, status=400)
        if User.objects.filter(email=email).exists():
            return Response({"error": "A user with this email already exists."}, status=400)
        role = str(data.get("role") or "app_user").strip().lower()
        if role in {"staff", "superadmin", "super_admin"} and not request.user.is_superuser:
            return Response({"error": "Only a superuser can create staff accounts."}, status=403)
        username = str(data.get("username") or "").strip() or email.split("@")[0]
        if User.objects.filter(username=username).exists():
            username = f"{username}-{User.objects.count() + 1}"
        user = User.objects.create_user(
            email=email,
            username=username,
            password=password,
            first_name=str(data.get("first_name") or "").strip(),
            last_name=str(data.get("last_name") or "").strip(),
            is_active=True,
        )
        updates = []
        gender = str(data.get("gender") or "").strip()
        if gender in ("male", "female", "other"):
            user.gender = gender
            updates.append("gender")
        account_type = str(data.get("account_type") or "free").strip()
        if account_type in ("free", "premium", "god_mode"):
            user.account_type = account_type
            updates.append("account_type")
        if data.get("is_verified"):
            user.is_verified = True
            updates.append("is_verified")
        if role in {"staff", "superadmin", "super_admin"}:
            user.is_staff = True
            user.is_superuser = role != "staff"
            updates.extend(["is_staff", "is_superuser"])
        if updates:
            user.save(update_fields=updates)
        _audit(
            request.user,
            "members.user_created",
            "user",
            user.id,
            {},
            {"email": user.email, "role": role},
            reason=(data.get("reason") or "").strip(),
        )
        return Response({"success": True, "id": user.id}, status=201)


class AdminMemberDetailView(APIView):
    permission_classes = [AdminCapability]
    capability = "members.read"

    def get(self, request, user_id):
        user = get_object_or_404(User, id=user_id)
        now = timezone.now()
        include_sensitive = request.GET.get("include_sensitive") in {"1", "true", "True"}
        can_sensitive = has_capability(request.user, "members.read_sensitive")
        sensitive_unlocked = include_sensitive and can_sensitive

        last_event = MobileEvent.objects.filter(
            user=user, event_type__in=("app_open", "session_start")
        ).order_by("-server_received_at").first()
        restriction = get_active_restriction(user)
        sanction = get_active_sanction(user)
        limitation = get_active_limitation(user)
        shadow_ban = get_active_shadow_ban(user)

        matches_qs = Match.objects.filter(Q(user1=user) | Q(user2=user))
        conversations_qs = Conversation.objects.filter(Q(match__user1=user) | Q(match__user2=user)).select_related("match")
        conversation_ids = list(conversations_qs.values_list("id", flat=True))
        user_messages = Message.objects.filter(conversation_id__in=conversation_ids, sender_type="user")
        if sensitive_unlocked:
            recent_messages = [
                {
                    "id": msg.id,
                    "conversation_id": msg.conversation_id,
                    "sender_id": msg.sender_id,
                    "content": msg.content[:500],
                    "message_type": msg.message_type,
                    "created_at": msg.created_at,
                }
                for msg in user_messages.select_related("sender").order_by("-created_at")[:20]
            ]
        else:
            recent_messages = []

        counts = {
            "mobile_sessions": MobileEvent.objects.filter(user=user, event_type__in=("app_open", "session_start")).values("session_id").distinct().count(),
            "discovery_decisions": Like.objects.filter(from_user=user).count() + Pass.objects.filter(from_user=user).count(),
            "profiles_viewed": ProfileImpression.objects.filter(viewer=user).count(),
            "profile_views_received": ProfileImpression.objects.filter(viewed=user).count(),
            "likes_sent": Like.objects.filter(from_user=user).count(),
            "likes_received": Like.objects.filter(to_user=user).count(),
            "passes_sent": Pass.objects.filter(from_user=user).count(),
            "matches": matches_qs.count(),
            "conversations": conversations_qs.count(),
            "conversations_with_first_message": conversations_qs.filter(first_message_at__isnull=False).count(),
            "messages_sent": Message.objects.filter(sender=user, sender_type="user").count(),
            "reports_received": Report.objects.filter(reported_user=user).count(),
            "reports_filed": Report.objects.filter(reporter=user).count(),
            "blocks_received": Block.objects.filter(blocked=user).count(),
            "restrictions": ModerationAction.objects.filter(user=user, action_type__in=SANCTION_TYPES).count(),
            "open_cases": ReportCase.objects.filter(report__reported_user=user, status__in=["open", "in_progress"]).count(),
        }

        viewed_profiles = [
            {
                "id": row.id,
                "user": _mini_user(row.viewed, request, include_photo=True),
                "created_at": row.timestamp,
                "feed_position": row.feed_position,
                "swipe_action": row.swipe_action,
                "was_swiped": row.was_swiped,
            }
            for row in ProfileImpression.objects.filter(viewer=user).select_related("viewed").order_by("-timestamp")[:25]
        ]
        profile_viewers = [
            {
                "id": row.id,
                "user": _mini_user(row.viewer, request, include_photo=True),
                "created_at": row.timestamp,
                "swipe_action": row.swipe_action,
            }
            for row in ProfileImpression.objects.filter(viewed=user).select_related("viewer").order_by("-timestamp")[:25]
        ]
        likes_sent = [
            {
                "id": row.id,
                "user": _mini_user(row.to_user, request),
                "type": row.type,
                "created_at": row.created_at,
            }
            for row in Like.objects.filter(from_user=user).select_related("to_user").order_by("-created_at")[:25]
        ]
        likes_received = [
            {
                "id": row.id,
                "user": _mini_user(row.from_user, request),
                "type": row.type,
                "created_at": row.created_at,
            }
            for row in Like.objects.filter(to_user=user).select_related("from_user").order_by("-created_at")[:25]
        ]
        conversation_rows = []
        for conv in conversations_qs.select_related("match__user1", "match__user2").order_by("-updated_at")[:25]:
            other = conv.match.user2 if conv.match.user1_id == user.id else conv.match.user1
            conv_messages = Message.objects.filter(conversation=conv)
            last_msg = conv_messages.order_by("-created_at").first()
            conversation_rows.append({
                "id": conv.id,
                "other_user": _mini_user(other, request),
                "message_count": conv_messages.count(),
                "last_message_at": conv.last_message_at,
                "last_message": last_msg.content[:200] if last_msg else "",
            })

        timeline = build_member_timeline(user, include_sensitive=sensitive_unlocked)
        actions = ModerationAction.objects.filter(user=user).select_related("actor", "case").order_by("-created_at")[:50]
        active_decks = DiscoveryDeck.objects.filter(viewer=user).order_by("-created_at")[:1]
        photos = [
            request.build_absolute_uri(photo.image.url)
            for photo in user.photos.all().order_by("-uploaded_at")[:12]
            if photo.image
        ]
        age = None
        if user.birth_date:
            today = timezone.now().date()
            age = today.year - user.birth_date.year - ((today.month, today.day) < (user.birth_date.month, user.birth_date.day))
        app_preview = {
            "full_name": f"{user.first_name} {user.last_name}".strip() or user.email,
            "age": age,
            "gender": user.gender or "",
            "city": user.city,
            "country": user.country,
            "bio": user.bio,
            "passions": user.passions,
            "hobbies": user.hobbies,
            "career": user.career,
            "education": user.education,
            "favorite_music": user.favorite_music,
            "height": user.height,
            "profile_prompts": user.profile_prompts,
            "account_type": user.account_type,
            "is_verified": user.is_verified,
            "profile_photo_url": request.build_absolute_uri(user.profile_photo.url) if user.profile_photo else None,
            "photos": photos,
        }

        return Response({
            "member": {
                "id": user.id,
                "email": user.email,
                "first_name": user.first_name,
                "last_name": user.last_name,
                "full_name": f"{user.first_name} {user.last_name}".strip() or user.email,
                "gender": user.gender or "",
                "city": user.city,
                "country": user.country,
                "bio": user.bio,
                "profile_photo_url": request.build_absolute_uri(user.profile_photo.url) if user.profile_photo else None,
                "is_active": user.is_active,
                "is_verified": user.is_verified,
                "is_staff": user.is_staff,
                "is_superuser": user.is_superuser,
                "date_joined": user.date_joined,
                "profile_score": user.profile_score,
                "profile_completion_percent": user.profile_score,
                "account_type": user.account_type,
                "last_seen_at": last_event.server_received_at if last_event else user.last_activity,
                "last_seen_source": "mobile_event" if last_event else ("users.last_activity (estimated)" if user.last_activity else "unavailable"),
                "platform": last_event.platform if last_event else None,
                "app_version": last_event.app_version if last_event else None,
                "environment": last_event.environment if last_event else None,
                "photo_review_required": user.photo_review_required,
                "bio_review_required": user.bio_review_required,
                "username": user.username,
                "birth_date": user.birth_date,
            },
            "restriction": {
                "id": restriction.id,
                "action_type": restriction.action_type,
                "action_type_label": restriction.get_action_type_display(),
                "reason": restriction.reason,
                "expires_at": restriction.expires_at,
                "case_id": restriction.case_id,
                "evidence_ref": restriction.evidence_ref,
            } if restriction else None,
            "sanction": sanction_payload(user),
            "shadow_ban": {
                "id": shadow_ban.id,
                "reason": shadow_ban.reason,
                "expires_at": shadow_ban.expires_at,
            } if shadow_ban else None,
            "limitation": {
                "id": limitation.id,
                "reason": limitation.reason,
                "expires_at": limitation.expires_at,
            } if limitation else None,
            "app_preview": app_preview,
            "viewed_profiles": viewed_profiles,
            "profile_viewers": profile_viewers,
            "likes_sent": likes_sent,
            "likes_received": likes_received,
            "conversation_list": conversation_rows,
            "counts": counts,
            "timeline": timeline,
            "moderation_actions": [serialize_moderation_action(action) for action in actions],
            "discovery_deck": {
                "id": active_decks[0].id,
                "assigned": len(active_decks[0].profile_ids or []),
                "expires_at": active_decks[0].expires_at,
            } if active_decks else None,
            "conversations": {
                "count": counts["conversations"],
                "with_first_message": counts["conversations_with_first_message"],
                "with_reply": conversations_qs.annotate(
                    sender_count=Count("messages__sender_id", filter=Q(messages__sender_type="user"), distinct=True)
                ).filter(sender_count__gte=2).count(),
                "messages": recent_messages,
                "sensitive_unlocked": sensitive_unlocked,
                "can_read_sensitive": can_sensitive,
                "notice": (
                    "Message content is hidden by default."
                    if not sensitive_unlocked
                    else "Message content is visible to your moderator role for this request."
                ),
            },
            "role": get_admin_role(request.user),
            "capabilities": {
                "moderation_write": has_capability(request.user, "moderation.write"),
                "safety_write": has_capability(request.user, "safety.write"),
                "members_write": has_capability(request.user, "members.write"),
            },
            "generated_at": now,
        })

    def patch(self, request, user_id):
        """Update an app user account/profile from the admin dashboard."""
        if not has_capability(request.user, "members.write"):
            return Response({"error": "Your role cannot edit users."}, status=403)
        user = get_object_or_404(User, id=user_id)
        if (user.is_staff or user.is_superuser) and not request.user.is_superuser:
            return Response({"error": "Only a superuser can edit staff accounts."}, status=403)
        data = request.data
        previous = {
            "email": user.email,
            "username": user.username,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "bio": user.bio,
            "gender": user.gender,
            "city": user.city,
            "country": user.country,
            "birth_date": user.birth_date.isoformat() if user.birth_date else None,
            "account_type": user.account_type,
            "is_verified": user.is_verified,
            "is_active": user.is_active,
            "is_staff": user.is_staff,
            "is_superuser": user.is_superuser,
        }
        direct_fields = (
            "first_name", "last_name", "bio", "city", "country", "passions", "hobbies",
            "career", "education", "favorite_music",
        )
        for field in direct_fields:
            if field in data and data.get(field) is not None:
                setattr(user, field, str(data.get(field) or "").strip())
        if "username" in data and str(data.get("username") or "").strip():
            username = str(data.get("username")).strip()
            if User.objects.exclude(id=user.id).filter(username=username).exists():
                return Response({"error": "That username is already in use."}, status=400)
            user.username = username
        if "email" in data and str(data.get("email") or "").strip():
            email = str(data.get("email")).strip().lower()
            if User.objects.exclude(id=user.id).filter(email=email).exists():
                return Response({"error": "That email is already in use."}, status=400)
            user.email = email
        if "password" in data and str(data.get("password") or ""):
            password = str(data.get("password"))
            if len(password) < 8:
                return Response({"error": "Password must have at least 8 characters."}, status=400)
            user.set_password(password)
        if "gender" in data and str(data.get("gender") or "") in ("", "male", "female", "other"):
            user.gender = str(data.get("gender") or "")
        if "account_type" in data and str(data.get("account_type") or "") in ("free", "premium", "god_mode"):
            user.account_type = str(data.get("account_type"))
        if "is_verified" in data:
            user.is_verified = bool(data.get("is_verified"))
        if "is_active" in data:
            if user.id == request.user.id and not bool(data.get("is_active")):
                return Response({"error": "You cannot deactivate your own account."}, status=400)
            user.is_active = bool(data.get("is_active"))
        if "role" in data:
            role = str(data.get("role") or "app_user").strip().lower()
            if role != "app_user" and not request.user.is_superuser:
                return Response({"error": "Only a superuser can change account roles."}, status=403)
            if role == "superadmin" or role == "super_admin":
                user.is_staff = True
                user.is_superuser = True
            elif role == "staff":
                user.is_staff = True
                user.is_superuser = False
            else:
                user.is_staff = False
                user.is_superuser = False
        if "birth_date" in data:
            from datetime import date as _date
            raw_birth = data.get("birth_date")
            try:
                user.birth_date = _date.fromisoformat(str(raw_birth)) if raw_birth else None
            except (ValueError, TypeError):
                return Response({"error": "Birth date must be YYYY-MM-DD."}, status=400)
        user.save()
        new = {
            "email": user.email,
            "username": user.username,
            "first_name": user.first_name,
            "last_name": user.last_name,
            "bio": user.bio,
            "gender": user.gender,
            "city": user.city,
            "country": user.country,
            "birth_date": user.birth_date.isoformat() if user.birth_date else None,
            "account_type": user.account_type,
            "is_verified": user.is_verified,
            "is_active": user.is_active,
            "is_staff": user.is_staff,
            "is_superuser": user.is_superuser,
        }
        _audit(
            request.user,
            "members.user_updated",
            "user",
            user.id,
            previous,
            new,
            reason=(data.get("reason") or "").strip(),
        )
        return Response({"success": True, "id": user.id})

    def delete(self, request, user_id):
        """Delete an app user and their account graph from the admin dashboard."""
        if not has_capability(request.user, "members.write"):
            return Response({"error": "Your role cannot delete users."}, status=403)
        user = get_object_or_404(User, id=user_id)
        if user.id == request.user.id:
            return Response({"error": "You cannot delete your own account."}, status=400)
        if (user.is_staff or user.is_superuser) and not request.user.is_superuser:
            return Response({"error": "Only a superuser can delete staff accounts."}, status=403)
        email = user.email
        from admin_dashboard.views import _delete_user_account_graph
        try:
            deleted_count, deleted_by_model = _delete_user_account_graph(user)
        except Exception as exc:  # pragma: no cover - defensive API boundary
            return Response({"error": f"User deletion failed: {exc}"}, status=409)
        _audit(
            request.user,
            "members.user_deleted",
            "user",
            user_id,
            {"email": email, "deleted_count": deleted_count, "deleted_by_model": deleted_by_model},
            {"deleted": True},
            reason=(request.data.get("reason") or "").strip(),
        )
        return Response({"success": True, "deleted_email": email, "deleted_count": deleted_count})


class AdminSafetyQueueView(APIView):
    permission_classes = [AdminCapability]
    capability = "safety.read"

    def get(self, request):
        try:
            items, extra = build_safety_queue(request)
            return Response({
                **extra,
                "generated_at": timezone.now(),
                "viewer": {
                    "role": get_admin_role(request.user),
                    "can_write": has_capability(request.user, "safety.write"),
                    "can_moderate": has_capability(request.user, "moderation.write"),
                },
            })
        except DatabaseError:
            return Response(
                {"error": "Database is temporarily unavailable.", "degraded": True, "items": [], "summary": {}, "staff": []},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )


class AdminSafetyQueueActionView(APIView):
    permission_classes = [AdminCapability]
    capability = "safety.write"

    def post(self, request):
        action = (request.data.get("action") or "").strip().lower()
        try:
            if action == "assign_case":
                return self._assign_case(request)
            if action == "update_case":
                return self._update_case(request)
            if action == "update_report":
                return self._update_report(request)
            if action == "create_case":
                return self._create_case(request)
            if action == "moderation":
                if not has_capability(request.user, "moderation.write"):
                    return Response({"error": "Your role cannot apply account restrictions."}, status=403)
                return self._moderation(request)
            if action == "flagged_action":
                return self._flagged_action(request)
            if action == "profile_review":
                return self._profile_review(request)
            return Response({"error": "Unknown action."}, status=400)
        except ModerationError as exc:
            return Response({"error": str(exc)}, status=400)
        except Exception as exc:  # pragma: no cover - defensive API boundary
            return Response({"error": f"Action failed: {exc}"}, status=400)

    def _assign_case(self, request):
        report_id = request.data.get("report_id")
        case_id = request.data.get("case_id")
        staff_user_id = request.data.get("staff_user_id")
        if not staff_user_id:
            return Response({"error": "staff_user_id is required."}, status=400)
        staff_user = get_object_or_404(User, id=staff_user_id, is_staff=True, is_active=True)
        case = ReportCase.objects.filter(id=case_id).first() if case_id else None
        report = None
        if not case:
            if not report_id:
                return Response({"error": "report_id or case_id is required."}, status=400)
            report = get_object_or_404(Report, id=report_id)
            case = ReportCase.objects.filter(report=report, status__in=["open", "in_progress"]).first()
            if not case:
                case = ReportCase.objects.create(
                    report=report,
                    title=f"Safety review for report #{report.id} ({report.get_reason_display()})",
                    description=report.description,
                    status="open",
                    priority="critical" if report.reason == "underage" else "high",
                    department="safety",
                    created_by=request.user,
                )
                _append_case_activity(case, "case_opened", f"Case opened for report #{report.id}", actor=request.user, detail=case.description)
        previous_owner = CaseAssignment.objects.filter(case=case, active=True).select_related("staff_user").first()
        with transaction.atomic():
            CaseAssignment.objects.filter(case=case, active=True).update(active=False)
            assignment = CaseAssignment.objects.create(
                case=case,
                staff_user=staff_user,
                assigned_by=request.user,
                notes=(request.data.get("notes") or "").strip(),
                active=True,
            )
            event_type = "owner_reassigned" if previous_owner and previous_owner.staff_user_id != staff_user.id else "owner_assigned"
            _append_case_activity(
                case,
                event_type,
                f"{'Reassigned' if event_type == 'owner_reassigned' else 'Assigned'} to {_actor_name(staff_user)}",
                actor=request.user,
                detail=assignment.notes,
                metadata={"assignment_id": assignment.id, "staff_user_id": staff_user.id},
            )
            if case.report.status == "pending":
                case.report.status = "investigating"
                case.report.save(update_fields=["status", "updated_at"])
        _audit(
            request.user,
            "safety.case_assigned",
            "report_case",
            case.id,
            {"owner": previous_owner.staff_user.email if previous_owner else None},
            {"owner": staff_user.email, "assignment_id": assignment.id},
            reason=(request.data.get("notes") or "").strip(),
        )
        return Response({"success": True, "case_id": case.id, "assignment_id": assignment.id})

    def _update_case(self, request):
        case_id = request.data.get("case_id")
        case = get_object_or_404(ReportCase.objects.select_related("report"), id=case_id)
        previous = {
            "status": case.status,
            "priority": case.priority,
            "due_at": case.due_at.isoformat() if case.due_at else None,
            "final_note": case.final_note,
            "action_taken": case.action_taken,
        }
        changes = []
        for field in ("status", "priority", "final_note", "action_taken"):
            if field in request.data and request.data.get(field) is not None:
                next_value = str(request.data.get(field) or "").strip()
                if getattr(case, field) != next_value:
                    setattr(case, field, next_value)
                    changes.append(field)
        if "due_at" in request.data:
            next_due = _parse_dt(request.data.get("due_at"))
            if case.due_at != next_due:
                case.due_at = next_due
                changes.append("due_at")
        if case.status in {"resolved", "closed"} and case.closed_at is None:
            case.closed_at = timezone.now()
        elif case.status not in {"resolved", "closed"}:
            case.closed_at = None
        with transaction.atomic():
            case.save()
            _sync_report_status(case)
            if "status" in changes:
                _append_case_activity(case, "status_changed", f"Status changed to {case.get_status_display()}", actor=request.user, detail=f"From {previous['status']}")
            if any(field in changes for field in ("priority", "due_at")):
                _append_case_activity(case, "notes_updated", "Case details updated", actor=request.user, detail=", ".join(field for field in changes if field in {"priority", "due_at"}))
        new = {"status": case.status, "priority": case.priority, "due_at": case.due_at.isoformat() if case.due_at else None}
        _audit(request.user, "safety.case_updated", "report_case", case.id, previous, new, reason=(request.data.get("reason") or "").strip())
        return Response({"success": True, "case_id": case.id, "status": case.status})

    def _update_report(self, request):
        report_id = request.data.get("report_id")
        report = get_object_or_404(Report, id=report_id)
        next_status = str(request.data.get("status") or report.status).strip()
        if next_status not in dict(Report.REPORT_STATUS):
            return Response({"error": "Invalid report status."}, status=400)
        previous = {"status": report.status, "admin_notes": report.admin_notes, "action_taken": report.action_taken}
        report.status = next_status
        if "admin_notes" in request.data:
            report.admin_notes = str(request.data.get("admin_notes") or "").strip()
        if "action_taken" in request.data:
            report.action_taken = str(request.data.get("action_taken") or "").strip()
        report.save(update_fields=["status", "admin_notes", "action_taken", "updated_at"])
        _audit(
            request.user,
            "safety.report_updated",
            "report",
            report.id,
            previous,
            {"status": report.status, "admin_notes": report.admin_notes, "action_taken": report.action_taken},
            reason=(request.data.get("reason") or "").strip(),
        )
        return Response({"success": True, "report_id": report.id, "status": report.status})

    def _create_case(self, request):
        report_id = request.data.get("report_id")
        report = get_object_or_404(Report, id=report_id)
        if ReportCase.objects.filter(report=report, status__in=["open", "in_progress"]).exists():
            return Response({"error": "Report already has an active case."}, status=400)
        title = (request.data.get("title") or f"Case for report #{report.id}").strip()
        case = ReportCase.objects.create(
            report=report,
            title=title[:200],
            description=(request.data.get("description") or report.description or "").strip(),
            status="open",
            priority=(request.data.get("priority") or "high").strip(),
            department=(request.data.get("department") or "safety").strip(),
            created_by=request.user,
            due_at=_parse_dt(request.data.get("due_at")),
        )
        _append_case_activity(case, "case_opened", f"Case opened for report #{report.id}", actor=request.user, detail=case.description)
        _audit(request.user, "safety.case_created", "report_case", case.id, {}, {"report_id": report.id, "priority": case.priority, "status": case.status}, reason=title)
        return Response({"success": True, "case_id": case.id}, status=201)

    def _moderation(self, request):
        target = get_object_or_404(User, id=request.data.get("user_id"))
        case = None
        if request.data.get("case_id"):
            case = ReportCase.objects.filter(id=request.data.get("case_id")).first()
        action = issue_moderation_action(
            actor=request.user,
            target=target,
            action_type=str(request.data.get("action_type") or "").strip(),
            reason=request.data.get("reason") or "",
            duration_hours=request.data.get("duration_hours"),
            case=case,
            evidence_ref=request.data.get("evidence_ref") or "",
            confirmation=bool(request.data.get("confirmation")),
        )
        return Response({"success": True, "action": serialize_moderation_action(action)}, status=201)

    def _flagged_action(self, request):
        flag = get_object_or_404(MessageFlag.objects.select_related("message"), id=request.data.get("flag_id"))
        decision = (request.data.get("decision") or "").strip().lower()
        if decision == "delete_message":
            message_id = flag.message_id
            flag.message.delete()
            flag.delete()
            _audit(request.user, "safety.flagged_message_deleted", "message", message_id, {"content": "redacted"}, {"deleted": True}, reason=(request.data.get("reason") or "").strip())
            return Response({"success": True})
        if decision == "dismiss":
            previous = {"reason": flag.reason, "message_id": flag.message_id}
            flag.delete()
            _audit(request.user, "safety.flagged_message_dismissed", "message_flag", flag.id, previous, {"dismissed": True}, reason=(request.data.get("reason") or "").strip())
            return Response({"success": True})
        return Response({"error": "Unknown flagged message decision."}, status=400)

    def _profile_review(self, request):
        target = get_object_or_404(User, id=request.data.get("user_id"))
        decision = (request.data.get("decision") or "").strip().lower()
        previous = {"photo_review_required": target.photo_review_required, "bio_review_required": target.bio_review_required}
        if decision == "clear_photo":
            target.clear_photo_review_requirement()
        elif decision == "clear_bio":
            target.clear_bio_review_requirement()
        elif decision == "request_photo":
            target.trigger_photo_review_requirement((request.data.get("reason") or "Please upload a new profile photo.")[:255])
        elif decision == "request_bio":
            target.trigger_bio_review_requirement((request.data.get("reason") or "Please update your bio.")[:255])
        else:
            return Response({"error": "Unknown profile review decision."}, status=400)
        _audit(
            request.user,
            f"safety.profile_review_{decision}",
            "user",
            target.id,
            previous,
            {"photo_review_required": target.photo_review_required, "bio_review_required": target.bio_review_required},
            reason=(request.data.get("reason") or "").strip(),
        )
        return Response({"success": True})


class AdminModerationActionView(APIView):
    permission_classes = [AdminCapability]
    capability = "moderation.write"

    def get(self, request):
        qs = ModerationAction.objects.select_related("actor", "user", "case").order_by("-created_at")
        user_id = request.GET.get("user_id")
        if user_id:
            qs = qs.filter(user_id=user_id)
        data = []
        for action in qs[:100]:
            payload = serialize_moderation_action(action)
            payload["user_email"] = action.user.email
            data.append(payload)
        return Response({"data": data})

    def post(self, request):
        target_id = request.data.get("user_id")
        if not target_id:
            return Response({"error": "user_id is required."}, status=400)
        target = get_object_or_404(User, id=target_id)
        case = None
        if request.data.get("case_id"):
            case = ReportCase.objects.filter(id=request.data.get("case_id")).first()
            if not case:
                return Response({"error": "Case not found."}, status=400)
        try:
            action = issue_moderation_action(
                actor=request.user,
                target=target,
                action_type=str(request.data.get("action_type") or "").strip(),
                reason=request.data.get("reason") or "",
                duration_hours=request.data.get("duration_hours"),
                case=case,
                evidence_ref=request.data.get("evidence_ref") or "",
                confirmation=bool(request.data.get("confirmation")),
                metadata={"source": "admin_api"},
            )
        except ModerationError as exc:
            return Response({"error": str(exc)}, status=400)
        payload = serialize_moderation_action(action)
        payload["user_email"] = target.email
        return Response({"success": True, "action": payload}, status=201)


class AdminAuditLogView(APIView):
    permission_classes = [AdminCapability]
    capability = "audit.read"

    def get(self, request):
        qs = AdminAuditLog.objects.select_related("actor", "moderation_action").order_by("-created_at")
        target_type = request.GET.get("target_type")
        target_id = request.GET.get("target_id")
        action = request.GET.get("action")
        if target_type:
            qs = qs.filter(target_type=target_type)
        if target_id:
            qs = qs.filter(target_id=str(target_id))
        if action:
            qs = qs.filter(action=action)
        data = [
            {
                "id": row.id,
                "actor": row.actor.email if row.actor else "System",
                "action": row.action,
                "target_type": row.target_type,
                "target_id": row.target_id,
                "previous_state": row.previous_state,
                "new_state": row.new_state,
                "reason": row.reason,
                "metadata": row.metadata,
                "moderation_action_id": row.moderation_action_id,
                "created_at": row.created_at,
            }
            for row in qs[:200]
        ]
        return Response({"data": data})


class AdminSettingsView(APIView):
    permission_classes = [AdminCapability]
    capability = ("settings.write", "audit.read", "support.read")

    def get(self, request):
        from django.conf import settings as dj_settings
        from admin_dashboard.permissions import CAPABILITIES, ROLE_GROUP_NAMES, get_admin_role
        from users import discovery as discovery_module

        staff_rows = []
        for staff in User.objects.filter(is_staff=True).order_by("email"):
            staff_rows.append({
                "id": staff.id,
                "email": staff.email,
                "name": _actor_name(staff),
                "role": get_admin_role(staff),
                "is_active": staff.is_active,
                "is_superuser": staff.is_superuser,
            })
        recent_audit = [
            {
                "id": row.id,
                "actor": row.actor.email if row.actor else "System",
                "action": row.action,
                "target_type": row.target_type,
                "target_id": row.target_id,
                "reason": row.reason,
                "created_at": row.created_at,
            }
            for row in AdminAuditLog.objects.select_related("actor").order_by("-created_at")[:25]
        ]
        return Response({
            "config": {
                "discovery_initial_limit": discovery_module.DISCOVERY_INITIAL_LIMIT,
                "discovery_daily_limit": discovery_module.DISCOVERY_DAILY_LIMIT,
                "discovery_unlock_size": discovery_module.DISCOVERY_UNLOCK_SIZE,
                "coup_de_coeur_base_limit": getattr(dj_settings, "COUP_DE_COEUR_BASE_LIMIT", 3),
                "coup_de_coeur_max_limit": getattr(dj_settings, "COUP_DE_COEUR_MAX_LIMIT", 5),
                "mobile_event_retention_days": getattr(dj_settings, "MOBILE_EVENT_RETENTION_DAYS", 90),
                "timezone": "America/Port-au-Prince",
                "note": "Limits are server-owned configuration. Change them in the API environment before rollout.",
            },
            "roles": {
                "groups": list(ROLE_GROUP_NAMES),
                "capabilities": {role: sorted(caps) for role, caps in CAPABILITIES.items()},
            },
            "staff": staff_rows,
            "recent_audit": recent_audit,
            "viewer_role": get_admin_role(request.user),
        })

    def post(self, request):
        if not request.user.is_superuser:
            return Response({"error": "Only a superuser can manage staff roles."}, status=403)
        from django.contrib.auth.models import Group
        from admin_dashboard.permissions import ROLE_GROUP_NAMES, get_admin_role

        user = get_object_or_404(User, id=request.data.get("user_id"), is_staff=True)
        if user.id == request.user.id:
            return Response({"error": "You cannot change your own role here."}, status=400)
        role = str(request.data.get("role") or "").strip().lower()
        if role not in ROLE_GROUP_NAMES:
            return Response({"error": "Role must be analyst, support, or moderator."}, status=400)
        previous_role = get_admin_role(user)
        with transaction.atomic():
            user.groups.remove(*Group.objects.filter(name__in=ROLE_GROUP_NAMES))
            group, _ = Group.objects.get_or_create(name=role)
            user.groups.add(group)
        _audit(
            request.user,
            "settings.staff_role_changed",
            "user",
            user.id,
            {"role": previous_role},
            {"role": get_admin_role(user)},
            reason=(request.data.get("reason") or "").strip(),
        )
        return Response({"success": True, "role": get_admin_role(user)})


class AdminInteractionViewsView(APIView):
    """GET /api/noumatch-admin/interactions/views/ - who saw who."""
    permission_classes = [AdminCapability]
    capability = "intel.read"

    def get(self, request):
        try:
            page = max(1, int(request.GET.get("page", 1) or 1))
            limit = min(50, max(1, int(request.GET.get("limit", 20) or 20)))
        except (TypeError, ValueError):
            page, limit = 1, 20
        search = (request.GET.get("search") or "").strip()
        qs = ProfileImpression.objects.select_related("viewer", "viewed").order_by("-timestamp")
        if search:
            qs = qs.filter(
                Q(viewer__email__icontains=search)
                | Q(viewer__first_name__icontains=search)
                | Q(viewer__last_name__icontains=search)
                | Q(viewed__email__icontains=search)
                | Q(viewed__first_name__icontains=search)
                | Q(viewed__last_name__icontains=search)
            )
        total = qs.count()
        offset = (page - 1) * limit
        items = list(qs[offset:offset + limit])
        return Response({
            "count": total,
            "page": page,
            "pages": max(1, ceil(total / limit)) if total else 1,
            "results": [
                {
                    "id": row.id,
                    "viewer": _mini_user(row.viewer, request),
                    "viewed": _mini_user(row.viewed, request),
                    "created_at": row.timestamp,
                    "feed_position": row.feed_position,
                    "swipe_action": row.swipe_action,
                    "was_swiped": row.was_swiped,
                }
                for row in items
            ],
        })


class AdminConversationListView(APIView):
    """GET /api/noumatch-admin/conversations/ - who messages who, with full counts."""
    permission_classes = [AdminCapability]
    capability = ("intel.read", "support.read")

    def get(self, request):
        try:
            page = max(1, int(request.GET.get("page", 1) or 1))
            limit = min(100, max(1, int(request.GET.get("limit", 20) or 20)))
        except (TypeError, ValueError):
            page, limit = 1, 20
        search = (request.GET.get("search") or "").strip()
        qs = (
            Conversation.objects
            .select_related("match__user1", "match__user2")
            .annotate(
                message_count=Count("messages"),
                user_message_count=Count("messages", filter=Q(messages__sender_type="user")),
            )
            .order_by("-updated_at")
        )
        if search:
            qs = qs.filter(
                Q(match__user1__email__icontains=search)
                | Q(match__user1__first_name__icontains=search)
                | Q(match__user1__last_name__icontains=search)
                | Q(match__user2__email__icontains=search)
                | Q(match__user2__first_name__icontains=search)
                | Q(match__user2__last_name__icontains=search)
            )
        latest_qs = Message.objects.filter(conversation_id=OuterRef("pk")).order_by("-created_at", "-id")
        qs = qs.annotate(last_msg_id=Subquery(latest_qs.values("id")[:1]))
        total = qs.count()
        offset = (page - 1) * limit
        convs = list(qs[offset:offset + limit])
        last_ids = [conv.last_msg_id for conv in convs if conv.last_msg_id]
        latest = {
            msg.conversation_id: msg
            for msg in Message.objects.filter(id__in=last_ids).select_related("sender")
        }
        results = []
        for conv in convs:
            last_msg = latest.get(conv.id)
            results.append({
                "id": conv.id,
                "participants": [
                    _mini_user(conv.match.user1, request, include_photo=True),
                    _mini_user(conv.match.user2, request, include_photo=True),
                ],
                "message_count": conv.message_count,
                "user_message_count": conv.user_message_count,
                "has_messages": conv.message_count > 0,
                "last_message": {
                    "id": last_msg.id,
                    "content": last_msg.content,
                    "sender_id": last_msg.sender_id,
                    "sender_name": _mini_user(last_msg.sender)['name'] if last_msg.sender else "System",
                    "created_at": last_msg.created_at,
                } if last_msg else None,
                "created_at": conv.created_at,
                "updated_at": conv.updated_at,
                "first_message_at": conv.first_message_at,
                "last_message_at": conv.last_message_at,
            })
        return Response({
            "count": total,
            "page": page,
            "pages": max(1, ceil(total / limit)) if total else 1,
            "results": results,
        })


class AdminConversationDetailView(APIView):
    """GET /api/noumatch-admin/conversations/<id>/ - paginated message thread for staff.

    Query params:
      limit      max messages per request (1-200, default 50). The newest ones are returned.
      before_id  return messages older than this message id (used to load earlier pages).
      search     only messages whose text contains this value.
    """
    permission_classes = [AdminCapability]
    capability = ("intel.read", "support.read")

    def get(self, request, pk):
        conv = get_object_or_404(
            Conversation.objects.select_related("match__user1", "match__user2"), pk=pk
        )
        try:
            limit = min(200, max(1, int(request.GET.get("limit", 50) or 50)))
        except (TypeError, ValueError):
            limit = 50
        search = (request.GET.get("search") or "").strip()
        before_id = request.GET.get("before_id")

        all_messages = conv.messages.select_related("sender").order_by("created_at", "id")
        total = all_messages.count()
        messages_qs = all_messages
        if search:
            messages_qs = messages_qs.filter(content__icontains=search)
        matched_total = messages_qs.count() if search else total

        if before_id:
            try:
                before_pk = int(before_id)
            except (TypeError, ValueError):
                before_pk = None
            if before_pk:
                cursor = all_messages.filter(id=before_pk).first()
                if cursor:
                    messages_qs = messages_qs.filter(
                        Q(created_at__lt=cursor.created_at)
                        | Q(created_at=cursor.created_at, id__lt=cursor.id)
                    )

        window_count = messages_qs.count()
        start = max(0, window_count - limit)
        page_messages = list(messages_qs[start:window_count])

        return Response({
            "id": conv.id,
            "participants": [
                _mini_user(conv.match.user1, request, include_photo=True),
                _mini_user(conv.match.user2, request, include_photo=True),
            ],
            "created_at": conv.created_at,
            "updated_at": conv.updated_at,
            "first_message_at": conv.first_message_at,
            "last_message_at": conv.last_message_at,
            "message_count": total,
            "matched_count": matched_total if search else None,
            "search": search or None,
            "limit": limit,
            "has_more": window_count > limit,
            "messages": [
                {
                    "id": msg.id,
                    "sender": _mini_user(msg.sender, request),
                    "sender_type": msg.sender_type,
                    "content": msg.content,
                    "message_type": msg.message_type,
                    "attachment_url": request.build_absolute_uri(msg.attachment.url) if msg.attachment else None,
                    "read": msg.read,
                    "created_at": msg.created_at,
                }
                for msg in page_messages
            ],
            "capabilities": {
                "moderate": has_capability(request.user, "moderation.write"),
            },
        })


class AdminConversationMessageDeleteView(APIView):
    """DELETE /api/noumatch-admin/conversations/<id>/messages/<message_id>/ - moderate a message."""
    permission_classes = [AdminCapability]
    capability = "moderation.write"

    def delete(self, request, pk, message_id):
        conv = get_object_or_404(Conversation, pk=pk)
        message = get_object_or_404(Message, id=message_id, conversation=conv)
        previous = {
            "conversation_id": conv.id,
            "message_id": message.id,
            "sender_id": message.sender_id,
            "sender_email": message.sender.email if message.sender else None,
            "message_type": message.message_type,
            "length": len(message.content or ""),
        }
        message.delete()
        _audit(
            request.user,
            "messages.message_deleted",
            "message",
            message_id,
            previous,
            {"deleted": True},
            reason=(request.data.get("reason") or "").strip(),
        )
        return Response({"success": True})
