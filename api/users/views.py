import logging
import threading
from datetime import timedelta
from pathlib import Path
from django.conf import settings
from django.core.cache import cache
from django.core.files.base import ContentFile
from django.contrib.auth.tokens import default_token_generator
from django.utils.encoding import force_bytes, force_str
from django.utils.http import urlsafe_base64_decode, urlsafe_base64_encode
from rest_framework import generics, status
from rest_framework.response import Response
from rest_framework.permissions import IsAuthenticated, AllowAny
from rest_framework import generics, permissions, status, viewsets
from rest_framework.decorators import api_view, permission_classes, action, throttle_classes
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from django.contrib.auth import authenticate
from rest_framework.permissions import IsAdminUser
from rest_framework.decorators import api_view, permission_classes
from rest_framework.permissions import IsAuthenticated
from rest_framework.views import APIView
from django.utils import timezone
from django.db import DatabaseError, IntegrityError, OperationalError, ProgrammingError, transaction
from django.db.models.deletion import ProtectedError
from django.db.models import Q

from .models import User, UserPhoto, OTP, FeedVisibilityBoost, PendingRegistration, DiscoveryDeck
from admin_dashboard.models import ProfileImpression
from .discovery import DISCOVERY_DAILY_LIMIT, DISCOVERY_INITIAL_LIMIT, DISCOVERY_UNLOCK_SIZE, can_view_discovery_profile, discovery_progress, get_discovery_deck
from interactions.models import Like, Pass
from matches.models import Match
from block.models import Block
from .serializers import (
    RegisterSerializer, LoginSerializer, 
    ChangePasswordSerializer, UserSerializer, MeSerializer, 
    UserProfileSerializer, UserPhotoSerializer, ForgotPasswordSerializer,
    ResetPasswordConfirmSerializer, validate_uploaded_image, detect_location_from_ip
)
from .utils import generate_otp, send_otp_email
from .email_api import send_otp_via_api, send_password_reset_email
from .auth_cookies import (
    set_auth_cookies,
    clear_auth_cookies,
    get_refresh_token_from_request,
)
from .throttles import (
    AuthLoginThrottle,
    AuthRegisterThrottle,
    OTPVerifyThrottle,
    OTPResendThrottle,
    PasswordResetThrottle,
    EmailCheckThrottle,
    HeartbeatThrottle,
    PhotoUploadThrottle,
)

from admin_dashboard.services.ranking import compute_ranking_score
from users.visibility import trigger_activity_injection, inject_new_user_visibility
from datetime import timedelta
from django.db.models import F
from django.shortcuts import get_object_or_404


def _send_otp_async(recipient, otp_code, log_label):
    def send_email_background():
        try:
            send_otp_via_api(recipient, otp_code)
        except Exception as e:
            logging.info("%s email failed: %s", log_label, e)

    thread = threading.Thread(target=send_email_background)
    thread.daemon = True
    thread.start()


def _get_pending_registration_or_none(pending_id):
    if not pending_id:
        return None
    return PendingRegistration.objects.filter(id=pending_id).first()








class UserListView(generics.ListAPIView):
    queryset = User.objects.all()
    serializer_class = UserSerializer
    permission_classes = [IsAdminUser]









class DetectLocationView(APIView):
    permission_classes = [AllowAny]

    def get_client_ip(self, request):
        x_forwarded_for = request.META.get("HTTP_X_FORWARDED_FOR")
        if x_forwarded_for:
            return x_forwarded_for.split(",")[0].strip()
        return request.META.get("REMOTE_ADDR")

    def get(self, request):
        location = detect_location_from_ip(self.get_client_ip(request))
        return Response({
            "country_name": location.get("country", ""),
            "city": location.get("city", ""),
            "latitude": location.get("latitude"),
            "longitude": location.get("longitude"),
            "country_code": location.get("country_code", ""),
        })


def _normalize_registration_gender(value):
    normalized = (value or '').strip().lower()
    if normalized in {'male', 'man', 'homme', 'm'}:
        return 'male'
    if normalized in {'female', 'woman', 'femme', 'f'}:
        return 'female'
    return normalized


class RegisterView(generics.CreateAPIView):
    serializer_class = RegisterSerializer
    permission_classes = [AllowAny]
    throttle_classes = [AuthRegisterThrottle]

    def create(self, request, *args, **kwargs):
        email = request.data.get('email', '').strip().lower()
        gender = _normalize_registration_gender(request.data.get('gender'))
        registration_data = request.data.copy()
        if gender in {'male', 'female'}:
            registration_data['gender'] = gender
        if email:
            registration_data['email'] = email

        if User.objects.filter(email=email).exists():
            return Response(
                {"error": "Votre email est dÃƒÂ©jÃƒÂ  enregistrÃƒÂ©. Retournez sur connexion."},
                status=status.HTTP_400_BAD_REQUEST
            )

        serializer = self.get_serializer(data=registration_data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        pending_data = serializer.build_pending_registration_data(serializer.validated_data)

        from waitlist.models import WaitlistStats

        with transaction.atomic():
            stats, _ = WaitlistStats.objects.select_for_update().get_or_create(id=1)
            if gender == 'male' and not stats.can_register_gender('male'):
                return Response(
                    {"error": stats.get_registration_message('male')},
                    status=status.HTTP_403_FORBIDDEN
                )
            pending_registration, created = PendingRegistration.objects.select_for_update().get_or_create(
                email=email,
                defaults=pending_data,
            )
            if not created:
                for field, value in pending_data.items():
                    setattr(pending_registration, field, value)
                pending_registration.save()

        otp_code = generate_otp()
        pending_registration.reset_otp(otp_code)

        _send_otp_async(pending_registration, otp_code, "Background")

        logging.info("Pending registration created pending_registration_id=%s", pending_registration.id)

        return Response({
            "message": "Registration pending. Please verify your email with the 4-digit code sent.",
            "user_id": pending_registration.id,
            "pending_registration_id": pending_registration.id,
            "expires_in": pending_registration.seconds_remaining(),
        }, status=status.HTTP_201_CREATED)


class CheckCanRegisterView(APIView):
    permission_classes = [AllowAny]
    
    def get(self, request):
        return _build_registration_check_response(
            request.query_params.get("email", ""),
            request.query_params.get("gender", ""),
        )




        



class VerifyOTPView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [OTPVerifyThrottle]

    def post(self, request):
        user_id = request.data.get('user_id')
        pending_registration_id = request.data.get('pending_registration_id') or user_id
        code = request.data.get('code')

        # Validate input
        if not user_id or not code:
            return Response(
                {'error': 'user_id and code are required'}, 
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Validate code format (must be 4 digits)
        if not str(code).isdigit() or len(str(code)) != 4:
            return Response(
                {'error': 'Code must be exactly 4 digits'}, 
                status=status.HTTP_400_BAD_REQUEST
            )

        pending_registration = _get_pending_registration_or_none(pending_registration_id)
        if pending_registration:
            serializer = RegisterSerializer(context={'request': request})
            from waitlist.models import WaitlistStats

            with transaction.atomic():
                locked_pending = PendingRegistration.objects.select_for_update().get(id=pending_registration.id)
                if locked_pending.is_used:
                    return Response(
                        {'error': 'This code has already been used. Please request a new code.'},
                        status=status.HTTP_400_BAD_REQUEST
                    )

                if not locked_pending.can_attempt():
                    return Response(
                        {'error': f'Maximum attempts exceeded ({locked_pending.max_attempts}/5). Please request a new code.'},
                        status=status.HTTP_400_BAD_REQUEST
                    )

                if not locked_pending.is_valid():
                    return Response(
                        {'error': 'Code has expired. Please request a new code.'},
                        status=status.HTTP_400_BAD_REQUEST
                    )

                if locked_pending.code != code:
                    locked_pending.increment_attempts()
                    remaining = locked_pending.max_attempts - locked_pending.attempts
                    return Response(
                        {'error': f'Invalid code. {remaining} attempt(s) remaining.'},
                        status=status.HTTP_400_BAD_REQUEST
                    )

                if User.objects.filter(email=locked_pending.email).exists():
                    return Response(
                        {'error': 'Cet email est deja utilise. Veuillez vous connecter.'},
                        status=status.HTTP_400_BAD_REQUEST
                    )

                stats, _ = WaitlistStats.objects.select_for_update().get_or_create(id=1)
                pending_gender = _normalize_registration_gender(locked_pending.gender)
                if pending_gender == 'male' and not stats.can_register_gender('male'):
                    return Response(
                        {'error': stats.get_registration_message('male')},
                        status=status.HTTP_403_FORBIDDEN
                    )

                locked_pending.is_used = True
                locked_pending.save(update_fields=['is_used', 'updated_at'])
                user = serializer.create_verified_user_from_pending(locked_pending)

            try:
                inject_new_user_visibility(user, limit=20)
            except Exception:
                logging.exception("new-user visibility injection failed for user_id=%s", user.id)

            locked_pending.delete()

            refresh = RefreshToken.for_user(user)
            response = Response({
                'access': str(refresh.access_token),
                'refresh': str(refresh),
                'user': {
                    'id': user.id,
                    'email': user.email,
                    'first_name': user.first_name,
                    'last_name': user.last_name,
                }
            }, status=status.HTTP_200_OK)
            set_auth_cookies(response, str(refresh.access_token), str(refresh), admin=False)
            return response

        try:
            user = User.objects.get(id=user_id)
            otp = OTP.objects.get(user=user)
        except User.DoesNotExist:
            return Response(
                {'error': 'Invalid user'}, 
                status=status.HTTP_404_NOT_FOUND
            )
        except OTP.DoesNotExist:
            return Response(
                {'error': 'No OTP found. Please request a new code.'}, 
                status=status.HTTP_404_NOT_FOUND
            )

        # Check if user can attempt (max 5 attempts)
        if not otp.can_attempt():
            remaining_attempts = otp.max_attempts - otp.attempts
            return Response(
                {'error': f'Maximum attempts exceeded ({otp.max_attempts}/5). Please request a new code.'}, 
                status=status.HTTP_400_BAD_REQUEST
            )

        # Check if OTP is valid (not expired and not used)
        if not otp.is_valid():
            if otp.is_used:
                return Response(
                    {'error': 'This code has already been used. Please request a new code.'}, 
                    status=status.HTTP_400_BAD_REQUEST
                )
            else:
                return Response(
                    {'error': 'Code has expired. Please request a new code.'},
                    status=status.HTTP_400_BAD_REQUEST
                )

        # Increment attempts
        otp.increment_attempts()
        
        # Verify code
        if otp.code != code:
            remaining = otp.max_attempts - otp.attempts
            return Response(
                {'error': f'Invalid code. {remaining} attempt(s) remaining.'}, 
                status=status.HTTP_400_BAD_REQUEST
            )

        # Mark OTP as used and verify user
        otp.is_used = True
        otp.save()
        user.is_verified = True
        user.save()

        # Generate tokens
        refresh = RefreshToken.for_user(user)

        response = Response({
            'access': str(refresh.access_token),
            'refresh': str(refresh),
            'user': {
                'id': user.id,
                'email': user.email,
                'first_name': user.first_name,
                'last_name': user.last_name,
            }
        }, status=status.HTTP_200_OK)
        set_auth_cookies(response, str(refresh.access_token), str(refresh), admin=False)
        return response


class ResendOTPView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [OTPResendThrottle]

    def post(self, request):
        user_id = request.data.get('user_id')
        pending_registration_id = request.data.get('pending_registration_id') or user_id
        
        if not user_id:
            return Response(
                {'error': 'user_id is required'}, 
                status=status.HTTP_400_BAD_REQUEST
            )
        
        pending_registration = _get_pending_registration_or_none(pending_registration_id)
        if pending_registration:
            otp_code = generate_otp()
            pending_registration.reset_otp(otp_code)
            _send_otp_async(pending_registration, otp_code, "Resend")

            logging.info("OTP resent for pending_registration_id=%s", pending_registration.id)
            return Response(
                {
                    'message': 'New 4-digit verification code sent to your email. Valid for 10 minutes.',
                    'expires_in': pending_registration.seconds_remaining(),
                },
                status=status.HTTP_200_OK
            )

        try:
            user = User.objects.get(id=user_id)
        except User.DoesNotExist:
            return Response(
                {'error': 'Invalid user'}, 
                status=status.HTTP_404_NOT_FOUND
            )
        
        # Check if user is already verified
        if user.is_verified:
            return Response(
                {'error': 'User is already verified'}, 
                status=status.HTTP_400_BAD_REQUEST
            )
        
        # Generate new 4-digit OTP
        otp_code = generate_otp()
        
        # Delete old OTP and create new one (invalidates any previous OTP)
        OTP.objects.filter(user=user).delete()
        OTP.objects.create(
            user=user,
            code=otp_code,
            is_used=False,
            attempts=0
        )
        
        _send_otp_async(user, otp_code, "Resend")
        
        logging.info("OTP resent for user_id=%s", user.id)

        return Response(
            {'message': 'New 4-digit verification code sent to your email. Valid for 10 minutes.', 'expires_in': 600},
            status=status.HTTP_200_OK
        )


class CheckOTPStatusView(APIView):
    """Check if user has a valid OTP (for frontend timer sync)"""
    permission_classes = [AllowAny]
    
    def post(self, request):
        user_id = request.data.get('user_id')
        pending_registration_id = request.data.get('pending_registration_id') or user_id
        
        if not user_id:
            return Response(
                {'error': 'user_id is required'}, 
                status=status.HTTP_400_BAD_REQUEST
            )
        
        pending_registration = _get_pending_registration_or_none(pending_registration_id)
        if pending_registration:
            if pending_registration.is_valid():
                return Response({
                    'has_valid_otp': True,
                    'remaining_seconds': pending_registration.seconds_remaining(),
                    'attempts_used': pending_registration.attempts,
                    'attempts_remaining': pending_registration.max_attempts - pending_registration.attempts
                }, status=status.HTTP_200_OK)
            return Response({
                'has_valid_otp': False,
                'message': 'OTP expired or used'
            }, status=status.HTTP_200_OK)

        try:
            user = User.objects.get(id=user_id)
            otp = OTP.objects.get(user=user)
        except (User.DoesNotExist, OTP.DoesNotExist):
            return Response({
                'has_valid_otp': False,
                'message': 'No OTP found'
            }, status=status.HTTP_200_OK)
        
        if otp.is_valid():
            return Response({
                'has_valid_otp': True,
                'remaining_seconds': otp.seconds_remaining(),
                'attempts_used': otp.attempts,
                'attempts_remaining': otp.max_attempts - otp.attempts
            }, status=status.HTTP_200_OK)
        else:
            return Response({
                'has_valid_otp': False,
                'message': 'OTP expired or used'
            }, status=status.HTTP_200_OK)


class LoginView(generics.GenericAPIView):
    serializer_class = LoginSerializer
    permission_classes = [AllowAny] 
    throttle_classes = [AuthLoginThrottle]

    def post(self, request):
        # Enforce account restrictions before credential validation when the
        # password matches, so suspended accounts get a clear 403 response.
        email_attempt = str(request.data.get("email") or "").strip().lower()
        password_attempt = str(request.data.get("password") or "")
        if email_attempt and password_attempt:
            candidate = User.objects.filter(email=email_attempt).first()
            if candidate and candidate.check_password(password_attempt):
                try:
                    from admin_dashboard.services.moderation import get_active_restriction, restriction_payload
                    candidate_restriction = get_active_restriction(candidate)
                except Exception:
                    candidate_restriction = None
                if candidate_restriction:
                    return Response(
                        {
                            "error": "Account restricted. Contact support for a review.",
                            "code": "account_restricted",
                            "restriction": restriction_payload(candidate),
                        },
                        status=status.HTTP_403_FORBIDDEN,
                    )

        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = serializer.validated_data["user"]

        # Enforce account restrictions at authentication time.
        try:
            from admin_dashboard.services.moderation import get_active_restriction, restriction_payload
            restriction = get_active_restriction(user)
        except Exception:
            restriction = None
            restriction_payload = None
        if restriction:
            payload = {"error": "Account restricted. Contact support for a review.", "code": "account_restricted"}
            if restriction_payload:
                payload["restriction"] = restriction_payload(user)
            return Response(payload, status=status.HTTP_403_FORBIDDEN)
        
        # Check if user is verified
        if not user.is_verified:
            return Response(
                {"detail": "Please verify your email before logging in."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        user.last_login = timezone.now()
        user.save(update_fields=['last_login'])
        user.update_last_activity()

        refresh = RefreshToken.for_user(user)

        response = Response({
            "access": str(refresh.access_token),
            "refresh": str(refresh),
        })
        set_auth_cookies(response, str(refresh.access_token), str(refresh), admin=False)
        return response
 

class MeView(APIView):
    permission_classes = [IsAuthenticated]

    def get(self, request):
        serializer = MeSerializer(request.user)
        return Response(serializer.data)


class LogoutView(generics.GenericAPIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        response = Response(status=status.HTTP_205_RESET_CONTENT)
        clear_auth_cookies(response, admin=False)
        clear_auth_cookies(response, admin=True)
        try:
            refresh_token = get_refresh_token_from_request(request, admin=False)
            if not refresh_token:
                return response
            token = RefreshToken(refresh_token)
            token.blacklist()
            return response
        except Exception:
            return response


class TokenRefreshCookieView(APIView):
    permission_classes = [AllowAny]

    def post(self, request):
        refresh_token = get_refresh_token_from_request(request, admin=False)
        if not refresh_token:
            response = Response({"detail": "Refresh token not provided."}, status=status.HTTP_401_UNAUTHORIZED)
            clear_auth_cookies(response, admin=False)
            return response

        serializer = TokenRefreshSerializer(data={"refresh": refresh_token})
        try:
            serializer.is_valid(raise_exception=True)
        except Exception:
            response = Response({"detail": "Invalid refresh token."}, status=status.HTTP_401_UNAUTHORIZED)
            clear_auth_cookies(response, admin=False)
            return response

        new_access = serializer.validated_data.get("access")
        rotated_refresh = serializer.validated_data.get("refresh")
        try:
            from rest_framework_simplejwt.tokens import RefreshToken as _RefreshToken
            from admin_dashboard.services.moderation import get_active_restriction, restriction_payload
            token_user_id = _RefreshToken(refresh_token).get("user_id")
            token_user = User.objects.filter(id=token_user_id).first()
            active_restriction = get_active_restriction(token_user) if token_user else None
            if token_user and (not token_user.is_active or active_restriction):
                payload = {
                    "detail": "Account restricted. Contact support for a review.",
                    "error": "Account restricted. Contact support for a review.",
                    "code": "account_restricted",
                }
                if active_restriction:
                    payload["restriction"] = restriction_payload(token_user)
                response = Response(payload, status=status.HTTP_403_FORBIDDEN)
                clear_auth_cookies(response, admin=False)
                return response
        except Exception:
            pass
        response = Response(
            {
                "access": new_access,
                "refresh": rotated_refresh or refresh_token,
            },
            status=status.HTTP_200_OK,
        )
        set_auth_cookies(response, new_access, rotated_refresh or refresh_token, admin=False)
        return response


class ChangePasswordView(generics.UpdateAPIView):
    serializer_class = ChangePasswordSerializer
    permission_classes = [IsAuthenticated]

    def update(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        user = request.user

        if not user.check_password(serializer.validated_data["old_password"]):
            return Response({"old_password": "Wrong password"}, status=400)

        user.set_password(serializer.validated_data["new_password"])
        user.save()

        return Response({"detail": "Password updated successfully"})


class ForgotPasswordView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetThrottle]

    def post(self, request):
        serializer = ForgotPasswordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data["email"].strip().lower()

        user = User.objects.filter(email=email, is_active=True).first()
        if user:
            uid = urlsafe_base64_encode(force_bytes(user.pk))
            token = default_token_generator.make_token(user)
            reset_token = f"{uid}.{token}"

            frontend_base = getattr(settings, "FRONTEND_URL", "http://localhost:5173").rstrip("/")
            reset_url = f"{frontend_base}/reset-password/{reset_token}"

            thread = threading.Thread(
                target=send_password_reset_email,
                args=(user, reset_url),
                daemon=True,
            )
            thread.start()

        return Response(
            {
                "detail": (
                    "If this email exists, a password reset link has been sent."
                )
            },
            status=status.HTTP_200_OK,
        )


class ResetPasswordConfirmView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = [PasswordResetThrottle]

    def post(self, request):
        serializer = ResetPasswordConfirmSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        raw_token = serializer.validated_data["token"]
        new_password = serializer.validated_data["new_password"]

        if "." not in raw_token:
            return Response(
                {"detail": "Invalid reset token."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        uidb64, token = raw_token.split(".", 1)
        try:
            user_id = force_str(urlsafe_base64_decode(uidb64))
            user = User.objects.get(pk=user_id, is_active=True)
        except Exception:
            return Response(
                {"detail": "Invalid reset token."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not default_token_generator.check_token(user, token):
            return Response(
                {"detail": "This reset link is invalid or has expired."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user.set_password(new_password)
        user.save(update_fields=["password"])

        return Response(
            {"detail": "Password reset successful."},
            status=status.HTTP_200_OK,
        )


class UserProfileListView(generics.ListAPIView):
    serializer_class = UserProfileSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user = self.request.user
        now = timezone.now()
        
        
        queryset = User.objects.none()
        
        try:
            if user.gender == 'male':
                queryset = User.objects.filter(is_active=True, gender='female')
            elif user.gender == 'female':
                queryset = User.objects.filter(is_active=True, gender='male')
            else:
                queryset = User.objects.filter(is_active=True)
            
            queryset = queryset.filter(is_superuser=False)
            
            liked_ids = Like.objects.filter(from_user=user).values_list('to_user_id', flat=True)
            matches_as_user1 = Match.objects.filter(user1=user).values_list('user2_id', flat=True)
            matches_as_user2 = Match.objects.filter(user2=user).values_list('user1_id', flat=True)
            matched_ids = list(matches_as_user1) + list(matches_as_user2)
            blocked_ids = Block.objects.filter(blocker=user).values_list('blocked_id', flat=True)
            blocked_by_ids = Block.objects.filter(blocked=user).values_list('blocker_id', flat=True)
            pass_cutoff = now - timedelta(hours=float(getattr(settings, 'PASS_EXPIRY_HOURS', 48)))
            active_pass_ids = Pass.objects.filter(from_user=user).filter(
                Q(expires_at__gt=now) | Q(created_at__gte=pass_cutoff)
            ).values_list('to_user_id', flat=True)
            
            base_exclusions = set(liked_ids) | set(matched_ids) | set(blocked_ids) | set(blocked_by_ids) | set(active_pass_ids)
            base_exclusions.add(user.id)
            
            queryset = queryset.exclude(id__in=base_exclusions).select_related('engagement_scorecard')
            try:
                from admin_dashboard.services.moderation import shadow_banned_user_ids
                queryset = queryset.exclude(id__in=shadow_banned_user_ids())
            except Exception:
                pass
            
        except Exception:
            logging.exception("Error building profile queryset")
            queryset = User.objects.none()
        
        return queryset

    def post(self, request, *args, **kwargs):
        return self.list(request, *args, unlock=True, **kwargs)

    def list(self, request, *args, unlock=False, **kwargs):
        # Enforce restrictions at discovery endpoints as well as authentication.
        try:
            from admin_dashboard.services.moderation import get_active_restriction
            restriction = get_active_restriction(request.user)
        except Exception:
            restriction = None
        if restriction:
            return Response(
                {"detail": "Account restricted. Contact support for a review.", "code": "account_restricted"},
                status=status.HTTP_403_FORBIDDEN,
            )
        try:
            from admin_dashboard.services.moderation import get_active_limitation
            limitation = get_active_limitation(request.user)
        except Exception:
            limitation = None
        if limitation:
            return Response(
                {"detail": "Your account is currently restricted and cannot use discovery.", "error": "Your account is currently restricted.", "code": "account_limited"},
                status=status.HTTP_403_FORBIDDEN,
            )
        # Visibility recovery runs on a short cooldown so underexposed users don't stay invisible.
        cache_key = f"nm_visibility_injection_feed:{request.user.id}"
        if cache.add(cache_key, "1", timeout=300):
            try:
                trigger_activity_injection(request.user)
            except Exception:
                logging.exception("feed activity injection failed for user_id=%s", request.user.id)

        queryset = self.get_queryset()
        debug = request.GET.get('debug') == 'true'
        now = timezone.now()
        active_deck = DiscoveryDeck.objects.filter(
            viewer=request.user, expires_at__gt=now + timedelta(minutes=1)
        ).order_by('-created_at').first()
        if active_deck and len(active_deck.profile_ids) >= DISCOVERY_DAILY_LIMIT:
            queryset = queryset.filter(id__in=active_deck.profile_ids)

        boosts = FeedVisibilityBoost.objects.filter(
            viewer=request.user,
            expires_at__gt=now,
            remaining_views__gt=0,
        ).values('target_id', 'boost_score')
        boost_map = {}
        for item in boosts:
            target_id = item['target_id']
            boost_score = item['boost_score']
            if target_id in boost_map:
                if boost_score >= 0:
                    boost_map[target_id] = max(boost_map[target_id], boost_score)
                else:
                    boost_map[target_id] = min(boost_map[target_id], boost_score)
            else:
                boost_map[target_id] = boost_score
        
        # Build list with ranking scores
        profile_list = []
        for profile in queryset:
            score = compute_ranking_score(request.user, profile)
            score += boost_map.get(profile.id, 0)
            reasons = []
            if debug:
                reasons = self._get_ranking_reasons(request.user, profile)
                if profile.id in boost_map:
                    reasons.append(f"Manual/system boost ({boost_map.get(profile.id)})")
            
            # Get serializer data
            serializer = self.get_serializer(profile)
            profile_data = serializer.data
            profile_data['ranking_score'] = score
            if debug:
                profile_data['ranking_reasons'] = reasons
            profile_list.append(profile_data)
        
        # Ranking selects the daily cohort; each request reshuffles only that cohort.
        profile_list.sort(key=lambda x: x['ranking_score'], reverse=True)
        deck, order, newly_assigned = get_discovery_deck(request.user, profile_list, unlock=unlock)
        actions_taken, actions_needed = discovery_progress(request.user, deck)
        if newly_assigned:
            FeedVisibilityBoost.objects.filter(
                viewer=request.user,
                target_id__in=newly_assigned,
                expires_at__gt=now,
                remaining_views__gt=0,
            ).update(remaining_views=F('remaining_views') - 1)
            FeedVisibilityBoost.objects.filter(
                viewer=request.user,
                remaining_views__lte=0,
            ).delete()
        by_id = {profile['id']: profile for profile in profile_list}
        profiles = [by_id[profile_id] for profile_id in order]
        return Response({
            'count': len(profiles),
            'next': None,
            'previous': None,
            'results': {
                'profiles': profiles,
                'user_account_type': request.user.account_type,
                'can_see_who_liked': request.user.account_type != 'free',
            },
            'daily_limit': DISCOVERY_DAILY_LIMIT,
            'deck_size': len(deck.profile_ids),
            'reset_at': deck.expires_at.isoformat(),
            'deck_id': deck.id,
            'initial_limit': DISCOVERY_INITIAL_LIMIT,
            'unlock_size': DISCOVERY_UNLOCK_SIZE,
            'actions_taken': actions_taken,
            'actions_needed': actions_needed,
        })
    
    def _get_ranking_reasons(self, viewer, profile):
        reasons = []
        if profile.profile_photo:
            reasons.append("Has profile photo (+5)")
        if profile.bio:
            reasons.append("Has bio (+5)")
        if profile.city:
            reasons.append("Location filled (+3)")
        if profile.passions:
            reasons.append("Has passions (+3)")
        if profile.hobbies:
            reasons.append("Has hobbies (+2)")
        if profile.last_activity and profile.last_activity > timezone.now() - timedelta(hours=24):
            reasons.append("Active in last 24h (+15)")
        elif profile.last_activity and profile.last_activity > timezone.now() - timedelta(days=7):
            reasons.append("Active in last 7 days (+8)")
        if profile.date_joined > timezone.now() - timedelta(days=3):
            reasons.append("New user boost (+10)")
        return reasons


class DiscoveryImpressionView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        try:
            target_id = int(request.data.get('viewed_user_id'))
            deck_id = int(request.data.get('deck_id'))
            position = max(0, int(request.data.get('feed_position', 0)))
        except (TypeError, ValueError):
            return Response({'error': 'Invalid impression'}, status=status.HTTP_400_BAD_REQUEST)

        deck = DiscoveryDeck.objects.filter(
            pk=deck_id, viewer=request.user, expires_at__gt=timezone.now()
        ).first()
        if not deck or target_id not in deck.profile_ids:
            return Response({'error': 'Profile is not in this discovery deck'}, status=status.HTTP_403_FORBIDDEN)

        session_id = f'discovery-{deck.id}'
        if not ProfileImpression.objects.filter(
            viewer=request.user, viewed_id=target_id, session_id=session_id
        ).exists():
            try:
                ranking_score = float(request.data.get('ranking_score', 0))
            except (TypeError, ValueError):
                ranking_score = 0
            ProfileImpression.objects.create(
                viewer=request.user,
                viewed_id=target_id,
                feed_position=min(position, 999),
                ranking_score=ranking_score,
                session_id=session_id,
                device_type='mobile',
            )
        return Response({'status': 'recorded'})
   













class UserDetailView(generics.RetrieveAPIView):
    serializer_class = UserProfileSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return User.objects.filter(
            is_active=True,
            is_staff=False,
            is_superuser=False,
        )

    def get_object(self):
        profile = super().get_object()
        if not can_view_discovery_profile(self.request.user, profile.id):
            from django.http import Http404
            raise Http404
        return profile


class ProfileUpdateView(generics.RetrieveUpdateAPIView):
    serializer_class = UserProfileSerializer
    permission_classes = [permissions.IsAuthenticated]
    
    def get_object(self):
        return self.request.user
    
    def put(self, request, *args, **kwargs):
                return self.partial_update(request, *args, **kwargs)
    
    def patch(self, request, *args, **kwargs):
        return self.partial_update(request, *args, **kwargs)
    
    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', True)
        instance = self.get_object()
        previous_bio = instance.bio or ""
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        
        try:
            serializer.is_valid(raise_exception=True)
        except Exception as e:
            logging.info("Profile update validation error for user_id=%s", request.user.id)
            raise e
            
        self.perform_update(serializer)
        if 'profile_photo' in request.data and request.data.get('profile_photo'):
            instance.clear_photo_review_requirement()
        if 'bio' in request.data:
            refreshed_bio = (instance.bio or '').strip()
            previous_bio_clean = previous_bio.strip()
            if refreshed_bio and refreshed_bio != previous_bio_clean:
                instance.clear_bio_review_requirement()
        
        return Response(serializer.data, status=status.HTTP_200_OK)


class DeleteAccountView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request):
        user = request.user
        user_email = user.email

        try:
            from admin_dashboard.views import _delete_user_account_graph

            deleted_count, deleted_by_model = _delete_user_account_graph(user)
        except ProtectedError as exc:
            logging.warning("Self-service user delete blocked for user_id=%s: %s", user.id, exc)
            return Response({
                'error': 'Your account is linked to protected records and could not be deleted safely.',
                'code': 'protected_records',
            }, status=status.HTTP_409_CONFLICT)
        except (OperationalError, ProgrammingError) as exc:
            logging.exception("Self-service user delete schema/database readiness failure for user_id=%s: %s", user.id, exc)
            return Response({
                'error': 'Account deletion could not run because the database schema is not ready. Run the latest migrations and retry.',
                'code': 'database_schema_not_ready',
            }, status=status.HTTP_503_SERVICE_UNAVAILABLE)
        except (IntegrityError, DatabaseError) as exc:
            logging.exception("Self-service user delete database failure for user_id=%s: %s", user.id, exc)
            return Response({
                'error': 'Account deletion failed because related database records could not be removed safely. Nothing was deleted.',
                'code': 'database_delete_failed',
            }, status=status.HTTP_409_CONFLICT)
        except Exception as exc:
            logging.exception("Self-service user delete unexpected failure for user_id=%s: %s", user.id, exc)
            return Response({
                'error': 'Account deletion failed unexpectedly. The server logged the details for review.',
                'code': 'delete_failed',
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        response = Response({
            'success': True,
            'deleted_email': user_email,
            'deleted_count': deleted_count,
            'deleted_by_model': deleted_by_model,
        }, status=status.HTTP_200_OK)
        clear_auth_cookies(response, admin=False)
        clear_auth_cookies(response, admin=True)
        return response


@api_view(['POST'])
@permission_classes([IsAuthenticated])
@throttle_classes([HeartbeatThrottle])
def heartbeat(request):
    user = request.user
    user.update_last_activity()
    cache_key = f"nm_visibility_injection_hb:{user.id}"
    if cache.add(cache_key, "1", timeout=300):
        try:
            trigger_activity_injection(user)
        except Exception:
            logging.exception("heartbeat activity injection failed for user_id=%s", user.id)
    return Response({
        "status": "ok",
        "user_id": user.id,
        "timestamp": timezone.now(),
        "unread_notifications": user.notifications.filter(is_read=False).count()
    }, status=status.HTTP_200_OK)


def _build_registration_check_response(raw_email):
    email = (raw_email or "").strip().lower()
    if not email:
        return Response({'exists': False, 'can_register': False, 'error': 'No email'}, status=400)
    try:
        from waitlist.models import WaitlistEntry, ContactedArchive

        exists = User.objects.filter(email=email).exists()
        waitlist_entry = None
        archived_entry = None
        can_register = False
        message = ""

        if exists:
            message = "Cet email est déjà utilisé. Veuillez vous connecter."
        else:
            waitlist_entry = WaitlistEntry.objects.filter(email=email, contacted=True).only("id").first()
            if waitlist_entry:
                can_register = True
                message = "Vous pouvez créer votre compte"
            else:
                archived_entry = ContactedArchive.objects.filter(email=email).only("id").first()
                if archived_entry:
                    can_register = True
                    message = "Vous pouvez créer votre compte"
                else:
                    message = "Vous devez rejoindre la liste d'attente et être contacté par notre équipe avant de pouvoir vous inscrire."

        payload = {
            'exists': exists,
            'can_register': can_register,
            'message': message,
        }
        if waitlist_entry:
            payload['from_waitlist'] = True
        if archived_entry:
            payload['from_archive'] = True

        return Response(payload)
    except Exception:
        logging.exception("check_email failed for email=%s", email)
        return Response(
            {
                "exists": False,
                "can_register": False,
                "message": "Verification indisponible. Veuillez reessayer.",
            },
            status=status.HTTP_200_OK,
        )


def _build_registration_check_response(raw_email, raw_gender=''):
    email = (raw_email or "").strip().lower()
    gender = _normalize_registration_gender(raw_gender)
    if not email:
        return Response({'exists': False, 'can_register': False, 'error': 'No email'}, status=400)
    try:
        from waitlist.models import WaitlistStats

        exists = User.objects.filter(email=email).exists()
        can_register = not exists
        message = "Vous pouvez créer votre compte" if can_register else ""
        stats = WaitlistStats.get_current_stats()

        if exists:
            message = "Cet email est déjà utilisé. Veuillez vous connecter."
        elif gender == 'male' and not stats.can_register_gender('male'):
            can_register = False
            message = stats.get_registration_message('male')

        payload = {
            'exists': exists,
            'can_register': can_register,
            'message': message,
            'email_available': not exists,
        }
        if gender:
            payload['gender'] = gender
        return Response(payload)
    except Exception:
        logging.exception("check_email failed for email=%s", email)
        return Response(
            {
                "exists": False,
                "can_register": False,
                "message": "Verification indisponible. Veuillez reessayer.",
            },
            status=status.HTTP_200_OK,
        )


@api_view(['GET'])
@permission_classes([AllowAny])
def check_email(request):
    return _build_registration_check_response(
        request.query_params.get('email', ''),
        request.query_params.get('gender', ''),
    )


class UserPhotoViewSet(viewsets.ModelViewSet):
    serializer_class = UserPhotoSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]
    throttle_classes = [PhotoUploadThrottle]

    def get_queryset(self):
        user_id = self.kwargs.get('user_id')
        if user_id:
            return UserPhoto.objects.filter(user_id=user_id)
        else:
            return UserPhoto.objects.filter(user=self.request.user)

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['request'] = self.request
        return context

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)

    @action(detail=False, methods=['post'], url_path='upload-multiple')
    def upload_multiple(self, request):
        files = request.FILES.getlist('images')
        
        if not files:
            return Response(
                {"error": "No images provided"},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        current_photo_count = request.user.photos.count()
        if current_photo_count + len(files) > 10:
            return Response(
                {"error": f"Cannot upload {len(files)} photos. You can only add {10 - current_photo_count} more photo(s)."},
                status=status.HTTP_400_BAD_REQUEST
            )
        
        created_photos = []
        errors = []
        
        for file in files:
            try:
                validate_uploaded_image(file)
                photo = UserPhoto.objects.create(
                    user=request.user,
                    image=file
                )
                serializer = self.get_serializer(photo)
                created_photos.append(serializer.data)
            except Exception as e:
                errors.append({file.name: str(e)})
        
        response_data = {
            "uploaded": created_photos,
            "count": len(created_photos)
        }

        if created_photos:
            request.user.clear_photo_review_requirement()
        
        if errors:
            response_data["errors"] = errors
            return Response(response_data, status=status.HTTP_207_MULTI_STATUS)
        
        return Response(response_data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['delete'], url_path='delete')
    def delete_photo(self, request, pk=None):
        photo = self.get_object()
        
        if photo.user != request.user:
            return Response(
                {"error": "You don't have permission to delete this photo"},
                status=status.HTTP_403_FORBIDDEN
            )
        
        photo.delete()
        return Response(
            {"message": "Photo deleted successfully"},
            status=status.HTTP_204_NO_CONTENT
        )

    @action(detail=False, methods=['delete'], url_path='delete-all')
    def delete_all_photos(self, request):
        count = request.user.photos.count()
        request.user.photos.all().delete()
        return Response(
            {"message": f"Successfully deleted {count} photo(s)"},
            status=status.HTTP_204_NO_CONTENT
        )


class UserPhotoListView(generics.ListAPIView):
    serializer_class = UserPhotoSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        user_id = self.kwargs.get('user_id')
        if not can_view_discovery_profile(self.request.user, user_id):
            return UserPhoto.objects.none()
        return UserPhoto.objects.filter(
            user_id=user_id,
            user__is_active=True,
            user__is_staff=False,
            user__is_superuser=False,
        )

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['request'] = self.request
        return context


class UserPhotoUploadView(generics.CreateAPIView):
    serializer_class = UserPhotoSerializer
    permission_classes = [permissions.IsAuthenticated]
    parser_classes = [MultiPartParser, FormParser]
    throttle_classes = [PhotoUploadThrottle]

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['request'] = self.request
        return context

    def perform_create(self, serializer):
        serializer.save(user=self.request.user)
        self.request.user.clear_photo_review_requirement()


class UserPhotoDeleteView(generics.DestroyAPIView):
    serializer_class = UserPhotoSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return UserPhoto.objects.filter(user=self.request.user)


class UserPhotoSetMainView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, pk):
        photo = get_object_or_404(UserPhoto, pk=pk, user=request.user)
        if not photo.image:
            return Response(
                {"error": "Photo file is unavailable."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            with photo.image.open("rb") as source:
                image_content = ContentFile(source.read())
        except Exception:
            logging.exception("Unable to read gallery photo %s for user %s", pk, request.user.id)
            return Response(
                {"error": "Unable to set this photo as main right now."},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        filename = Path(photo.image.name).name or f"user-{request.user.id}-main-photo"
        request.user.profile_photo.save(filename, image_content, save=True)
        serializer = UserProfileSerializer(request.user, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)






class UserStatsView(APIView):
    permission_classes = [IsAdminUser]
    
    def get(self, request, user_id):
        try:
            user = User.objects.get(id=user_id)
            stats = user.stats  # OneToOne relation
            return Response({
                'likes_given': stats.total_likes_given,
                'likes_received': stats.total_likes_received,
                'matches': stats.total_matches,
                'active_matches': stats.active_matches,
                'messages_sent': stats.total_messages_sent,
                'messages_received': stats.total_messages_received,
                'blocks_given': stats.total_blocks_given,
                'blocks_received': stats.total_blocks_received,
                'reports_filed': stats.total_reports_filed,
                'reports_received': stats.total_reports_received,
                'last_active': stats.last_active,
                'account_age_days': stats.account_age_days,
                'streak_days': stats.streak_days,
            })
        except User.DoesNotExist:
            return Response({'error': 'User not found'}, status=404)







        


