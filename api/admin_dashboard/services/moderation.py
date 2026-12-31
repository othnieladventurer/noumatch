"""Single moderation action service.

All account restrictions (warning, temporary suspension, permanent ban, and
reinstatement) go through this module so every change has an actor, reason,
evidence/case reference, timestamp, audit row, and reversal link.
"""
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from admin_dashboard.models import AdminAuditLog, CaseActivityLog, ModerationAction

RESTRICTION_TYPES = ModerationAction.RESTRICTION_TYPES
LIMITATION_TYPES = ModerationAction.LIMITATION_TYPES
SHADOW_BAN_TYPES = ModerationAction.SHADOW_BAN_TYPES
SANCTION_TYPES = ModerationAction.SANCTION_TYPES
VALID_ACTION_TYPES = {choice[0] for choice in ModerationAction.ACTION_TYPES}


class ModerationError(ValueError):
    """Raised when a moderation request violates policy or validation."""


def _append_case_activity(case, actor, detail, metadata):
    if not case:
        return
    CaseActivityLog.objects.create(
        case=case,
        actor=actor,
        event_type="action_recorded",
        title="Account restriction recorded",
        detail=(detail or "").strip(),
        metadata=metadata or {},
    )


def _record_audit(actor, action, target, previous_state, new_state, reason, moderation_action, metadata=None):
    return AdminAuditLog.objects.create(
        actor=actor,
        action=action,
        target_type="user",
        target_id=str(target.id),
        previous_state=previous_state or {},
        new_state=new_state or {},
        reason=reason or "",
        moderation_action=moderation_action,
        metadata=metadata or {},
    )


def _active_sanctions_qs(user):
    return ModerationAction.objects.filter(
        user=user,
        action_type__in=SANCTION_TYPES,
        is_reversed=False,
    )


def _active_restrictions_qs(user):
    return ModerationAction.objects.filter(
        user=user,
        action_type__in=RESTRICTION_TYPES,
        is_reversed=False,
    )


def _expire_stale_restrictions(user):
    """Auto-lift temporary sanctions whose time has elapsed."""
    now = timezone.now()
    stale = _active_sanctions_qs(user).filter(expires_at__lte=now)
    for action in stale:
        action.is_reversed = True
        action.reversed_at = now
        action.save(update_fields=["is_reversed", "reversed_at"])
        _record_audit(
            None,
            "moderation.auto_expired",
            user,
            {"is_active": user.is_active},
            {"is_active": user.is_active},
            "Moderation action expired",
            action,
        )
    if stale and not _active_restrictions_qs(user).filter(models_q_active(now)).exists():
        if not user.is_active:
            user.is_active = True
            user.save(update_fields=["is_active"])


def models_q_active(now):
    from django.db.models import Q

    return Q(action_type="permanent_ban") | Q(expires_at__gt=now)


def _not_expired_q():
    from django.db.models import Q

    return Q(expires_at__isnull=True) | Q(expires_at__gt=timezone.now())


def get_active_restriction(user):
    """Hard restriction that blocks login and app access."""
    if not user or not getattr(user, "pk", None):
        return None
    _expire_stale_restrictions(user)
    now = timezone.now()
    return (
        _active_restrictions_qs(user)
        .filter(models_q_active(now))
        .order_by("-created_at")
        .first()
    )


def get_active_limitation(user):
    """Limited account: login works, actions are restricted."""
    if not user or not getattr(user, "pk", None):
        return None
    _expire_stale_restrictions(user)
    return (
        _active_sanctions_qs(user)
        .filter(action_type__in=LIMITATION_TYPES)
        .filter(_not_expired_q())
        .order_by("-created_at")
        .first()
    )


def get_active_shadow_ban(user):
    """Shadow ban: hidden from other members without blocking login."""
    if not user or not getattr(user, "pk", None):
        return None
    _expire_stale_restrictions(user)
    return (
        _active_sanctions_qs(user)
        .filter(action_type__in=SHADOW_BAN_TYPES)
        .filter(_not_expired_q())
        .order_by("-created_at")
        .first()
    )


def get_active_sanction(user):
    """Highest-priority active sanction: hard restriction, shadow ban, limitation."""
    if not user or not getattr(user, "pk", None):
        return None
    _expire_stale_restrictions(user)
    active = _active_sanctions_qs(user).filter(_not_expired_q()).order_by("-created_at")
    for action_type in ("permanent_ban", "temporary_suspension", "shadow_ban", "restriction"):
        action = active.filter(action_type=action_type).first()
        if action:
            return action
    return None


def is_shadow_banned(user):
    return get_active_shadow_ban(user) is not None


def shadow_banned_user_ids():
    return list(
        ModerationAction.objects.filter(
            action_type__in=SHADOW_BAN_TYPES,
            is_reversed=False,
            user__isnull=False,
        )
        .filter(_not_expired_q())
        .values_list("user_id", flat=True)
        .distinct()
    )


def sanction_payload(user):
    action = get_active_sanction(user)
    if not action:
        return None
    return {
        "id": action.id,
        "action_type": action.action_type,
        "action_type_label": action.get_action_type_display(),
        "reason": action.reason,
        "expires_at": action.expires_at.isoformat() if action.expires_at else None,
        "created_at": action.created_at.isoformat() if action.created_at else None,
        "case_id": action.case_id,
        "evidence_ref": action.evidence_ref,
    }


def restriction_payload(user):
    action = get_active_restriction(user)
    if not action:
        return None
    return {
        "id": action.id,
        "action_type": action.action_type,
        "action_type_label": action.get_action_type_display(),
        "reason": action.reason,
        "expires_at": action.expires_at.isoformat() if action.expires_at else None,
        "created_at": action.created_at.isoformat() if action.created_at else None,
        "case_id": action.case_id,
        "evidence_ref": action.evidence_ref,
    }


def _revoke_sessions(user):
    try:
        from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken
    except Exception:
        return 0
    try:
        outstanding = list(OutstandingToken.objects.filter(user=user))
        count = len(outstanding)
        if count:
            for token in outstanding:
                try:
                    BlacklistedToken.objects.get_or_create(token=token)
                except Exception:
                    pass
        return count
    except Exception:
        return 0


def _validate(actor, target, action_type, reason, duration_hours, case, evidence_ref, confirmation):
    if action_type not in VALID_ACTION_TYPES:
        raise ModerationError("Unknown moderation action type.")
    if not actor or not getattr(actor, "is_authenticated", False):
        raise ModerationError("An authenticated actor is required.")
    if not target:
        raise ModerationError("A target user is required.")
    if target.id == actor.id:
        raise ModerationError("You cannot moderate your own account.")
    if target.is_staff or target.is_superuser:
        raise ModerationError("Staff accounts are protected and cannot be restricted here.")
    if not (reason or "").strip():
        raise ModerationError("A reason is required.")
    if not confirmation:
        raise ModerationError("Confirmation is required before applying a moderation action.")
    if action_type == "temporary_suspension":
        if duration_hours is None or str(duration_hours).strip() == "":
            raise ModerationError("Duration in hours is required for a temporary suspension.")
        try:
            duration_hours = int(duration_hours)
        except (TypeError, ValueError):
            raise ModerationError("Duration must be a whole number of hours.")
        if duration_hours <= 0:
            raise ModerationError("Duration must be greater than zero hours.")
    elif action_type in {"restriction", "shadow_ban"} and duration_hours not in (None, ""):
        try:
            duration_hours = int(duration_hours)
        except (TypeError, ValueError):
            raise ModerationError("Duration must be a whole number of hours.")
        if duration_hours <= 0:
            raise ModerationError("Duration must be greater than zero hours.")
    else:
        duration_hours = None
    if action_type in RESTRICTION_TYPES:
        if not case and not (evidence_ref or "").strip():
            raise ModerationError("A case or evidence reference is required for a ban or suspension.")
    return duration_hours


@transaction.atomic
def issue_moderation_action(
    *,
    actor,
    target,
    action_type,
    reason,
    duration_hours=None,
    case=None,
    evidence_ref="",
    confirmation=False,
    metadata=None,
):
    duration_hours = _validate(actor, target, action_type, reason, duration_hours, case, evidence_ref, confirmation)
    now = timezone.now()

    if action_type == "reinstatement":
        return _reinstate_locked(
            actor=actor,
            target=target,
            reason=reason,
            case=case,
            evidence_ref=evidence_ref,
            confirmation=confirmation,
            metadata=metadata,
        )

    previous_state = {
        "is_active": target.is_active,
        "restriction": restriction_payload(target),
    }

    expires_at = None
    if action_type in {"temporary_suspension", "restriction", "shadow_ban"} and duration_hours:
        expires_at = now + timedelta(hours=duration_hours)

    revoked_sessions = 0
    if action_type in RESTRICTION_TYPES:
        target.is_active = False
        target.save(update_fields=["is_active"])
        revoked_sessions = _revoke_sessions(target)

    action = ModerationAction.objects.create(
        user=target,
        actor=actor,
        action_type=action_type,
        reason=reason.strip(),
        duration_hours=duration_hours if action_type in {"temporary_suspension", "restriction", "shadow_ban"} else None,
        expires_at=expires_at,
        case=case,
        evidence_ref=(evidence_ref or "").strip(),
        created_at=now,
        revoked_sessions=revoked_sessions,
        metadata=metadata or {},
    )
    new_state = {
        "is_active": target.is_active,
        "restriction": restriction_payload(target),
        "sanction": sanction_payload(target),
        "moderation_action_id": action.id,
    }
    audit = _record_audit(
        actor,
        f"moderation.{action_type}",
        target,
        previous_state,
        new_state,
        reason,
        action,
        metadata={
            **(metadata or {}),
            "duration_hours": action.duration_hours,
            "expires_at": action.expires_at.isoformat() if action.expires_at else None,
            "case_id": case.id if case else None,
            "evidence_ref": action.evidence_ref,
            "revoked_sessions": revoked_sessions,
        },
    )
    _append_case_activity(
        case,
        actor,
        reason.strip(),
        {"moderation_action_id": action.id, "audit_log_id": audit.id, "action_type": action_type},
    )
    if case:
        note = f"[{now.isoformat()}] {action_type.replace('_', ' ')} for {target.email}: {reason.strip()}"
        case.action_taken = (f"{case.action_taken}\n{note}").strip() if case.action_taken else note
        case.save(update_fields=["action_taken", "updated_at"])
    return action


def _reinstate_locked(*, actor, target, reason, case, evidence_ref, confirmation, metadata=None):
    now = timezone.now()
    _expire_stale_restrictions(target)
    active = list(_active_sanctions_qs(target).filter(_not_expired_q()))
    previous_state = {
        "is_active": target.is_active,
        "restriction": restriction_payload(target),
        "sanction": sanction_payload(target),
    }
    if not active and target.is_active:
        raise ModerationError("This account is not currently restricted.")

    for restriction in active:
        restriction.is_reversed = True
        restriction.reversed_at = now
        restriction.reversed_by = actor
        restriction.save(update_fields=["is_reversed", "reversed_at", "reversed_by"])

    target.is_active = True
    target.save(update_fields=["is_active"])

    primary = active[-1] if active else None
    action = ModerationAction.objects.create(
        user=target,
        actor=actor,
        action_type="reinstatement",
        reason=reason.strip(),
        case=case,
        evidence_ref=(evidence_ref or "").strip(),
        created_at=now,
        reversal_of=primary,
        metadata=metadata or {},
    )
    new_state = {
        "is_active": True,
        "restriction": None,
        "sanction": None,
        "moderation_action_id": action.id,
        "reversed_action_ids": [item.id for item in active],
    }
    audit = _record_audit(
        actor,
        "moderation.reinstatement",
        target,
        previous_state,
        new_state,
        reason,
        action,
        metadata={
            **(metadata or {}),
            "reversal_of": primary.id if primary else None,
            "reversed_action_ids": [item.id for item in active],
            "case_id": case.id if case else None,
            "evidence_ref": action.evidence_ref,
        },
    )
    _append_case_activity(
        case,
        actor,
        reason.strip(),
        {
            "moderation_action_id": action.id,
            "audit_log_id": audit.id,
            "reversal_of": primary.id if primary else None,
        },
    )
    if case:
        note = f"[{now.isoformat()}] reinstatement for {target.email}: {reason.strip()}"
        case.action_taken = (f"{case.action_taken}\n{note}").strip() if case.action_taken else note
        case.save(update_fields=["action_taken", "updated_at"])
    return action


def serialize_moderation_action(action):
    return {
        "id": action.id,
        "user_id": action.user_id,
        "actor_id": action.actor_id,
        "actor_name": (
            f"{action.actor.first_name} {action.actor.last_name}".strip() or action.actor.email
        ) if action.actor else "System",
        "action_type": action.action_type,
        "action_type_label": action.get_action_type_display(),
        "reason": action.reason,
        "duration_hours": action.duration_hours,
        "expires_at": action.expires_at,
        "created_at": action.created_at,
        "is_reversed": action.is_reversed,
        "reversed_at": action.reversed_at,
        "reversal_of": action.reversal_of_id,
        "case_id": action.case_id,
        "evidence_ref": action.evidence_ref,
        "revoked_sessions": action.revoked_sessions,
    }
