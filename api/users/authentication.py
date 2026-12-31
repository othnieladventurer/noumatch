from django.conf import settings
from django.utils.translation import gettext_lazy as _
from rest_framework.exceptions import AuthenticationFailed
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.settings import api_settings


def _restriction_payload(user):
    """Return the 403 body for a restricted account, or None when not restricted."""
    try:
        from admin_dashboard.services.moderation import get_active_restriction, restriction_payload
    except Exception:
        return None
    try:
        restriction = get_active_restriction(user)
    except Exception:
        return None
    if not restriction:
        return None
    return {
        "detail": "Account restricted. Contact support for a review.",
        "error": "Account restricted. Contact support for a review.",
        "code": "account_restricted",
        "restriction": restriction_payload(user),
    }


def _assert_not_restricted(user):
    """Block restricted accounts on app routes even when an access token is still valid."""
    payload = _restriction_payload(user)
    if payload:
        raise AuthenticationFailed(payload, code="account_restricted")


class CookieJWTAuthentication(JWTAuthentication):
    def get_user(self, validated_token):
        """Resolve the token user; restricted accounts get the reason and end date.

        SimpleJWT raises "User is inactive" before any moderation check, which
        hides the reason and end date from the app. Check the restriction first.
        """
        try:
            user_id = validated_token[api_settings.USER_ID_CLAIM]
        except KeyError:
            raise InvalidToken(_("Token contained no recognizable user identification"))
        try:
            user = self.user_model.objects.get(**{api_settings.USER_ID_FIELD: user_id})
        except self.user_model.DoesNotExist:
            raise AuthenticationFailed(_("User not found"), code="user_not_found")
        payload = _restriction_payload(user)
        if payload:
            raise AuthenticationFailed(payload, code="account_restricted")
        if not getattr(user, "is_active", True):
            raise AuthenticationFailed(_("User is inactive"), code="user_inactive")
        return user

    def authenticate(self, request):
        is_admin_route = request.path.startswith("/api/noumatch-admin/")
        normalized_path = request.path.rstrip("/") + "/"
        is_user_impression_route = normalized_path in {
            "/api/noumatch-admin/analytics/impression/",
            "/api/noumatch-admin/analytics/impression/update/",
        }

        header = self.get_header(request)
        if header is not None:
            raw_token = self.get_raw_token(header)
            if raw_token is None:
                return None
            try:
                validated_token = self.get_validated_token(raw_token)
                user = self.get_user(validated_token)
                # Prevent non-staff bearer tokens from taking over admin routes.
                if is_admin_route and not is_user_impression_route and not getattr(user, "is_staff", False):
                    raise InvalidToken("Non-staff token cannot access admin route")
                if not is_admin_route and not getattr(user, "is_staff", False):
                    _assert_not_restricted(user)
                return user, validated_token
            except AuthenticationFailed:
                raise
            except (InvalidToken, TokenError):
                # Fallback to cookie-based auth when a stale/invalid Authorization
                # header is present (for compatibility during token-storage migration).
                pass

        if is_admin_route and not is_user_impression_route:
            cookie_names = [
                getattr(settings, "AUTH_ADMIN_ACCESS_COOKIE_NAME", "nm_admin_access"),
            ]
        else:
            cookie_names = [
                getattr(settings, "AUTH_ACCESS_COOKIE_NAME", "nm_access"),
                getattr(settings, "AUTH_ADMIN_ACCESS_COOKIE_NAME", "nm_admin_access"),
            ]
        raw_token = None
        for name in cookie_names:
            raw_token = request.COOKIES.get(name)
            if raw_token:
                break

        if not raw_token:
            return None

        validated_token = self.get_validated_token(raw_token)
        user = self.get_user(validated_token)
        if not is_admin_route and not getattr(user, "is_staff", False):
            _assert_not_restricted(user)
        return user, validated_token
