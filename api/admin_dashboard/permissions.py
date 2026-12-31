"""Role helpers for the admin API.

Roles are stored as Django groups: analyst, support, moderator. Superusers can
do everything. Staff users without a role group keep legacy moderator access.
"""
from rest_framework.permissions import BasePermission, IsAdminUser

ROLE_ANALYST = "analyst"
ROLE_SUPPORT = "support"
ROLE_MODERATOR = "moderator"
ROLE_SUPERUSER = "superuser"

ROLE_GROUP_NAMES = (ROLE_ANALYST, ROLE_SUPPORT, ROLE_MODERATOR)

CAPABILITIES = {
    ROLE_ANALYST: {
        "overview.read",
        "members.read",
        "safety.read",
        "audit.read",
        "intel.read",
    },
    ROLE_SUPPORT: {
        "overview.read",
        "members.read",
        "safety.read",
        "safety.write",
        "support.read",
        "support.write",
        "intel.read",
    },
    ROLE_MODERATOR: {
        "overview.read",
        "members.read",
        "members.write",
        "members.read_sensitive",
        "safety.read",
        "safety.write",
        "moderation.write",
        "audit.read",
        "support.read",
        "support.write",
        "intel.read",
        "communications.read",
        "communications.write",
    },
    ROLE_SUPERUSER: {"*"},
}


def get_admin_role(user):
    if not user or not user.is_authenticated:
        return None
    if user.is_superuser:
        return ROLE_SUPERUSER
    group_names = set(user.groups.values_list("name", flat=True))
    for role in (ROLE_MODERATOR, ROLE_SUPPORT, ROLE_ANALYST):
        if role in group_names:
            return role
    if user.is_staff:
        # Legacy staff accounts keep operational access until assigned a role.
        return ROLE_MODERATOR
    return None


def has_capability(user, capability):
    role = get_admin_role(user)
    if not role:
        return False
    caps = CAPABILITIES.get(role, set())
    return "*" in caps or capability in caps


class AdminCapability(BasePermission):
    """DRF permission that requires staff access and a named capability."""

    capability = None

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated and user.is_staff):
            return False
        capability = getattr(view, "capability", self.capability)
        if isinstance(capability, (list, tuple, set)):
            return any(has_capability(user, item) for item in capability)
        return has_capability(user, capability)


def require_capability(user, capability):
    return bool(user and user.is_authenticated and user.is_staff and has_capability(user, capability))
