import logging
from django.conf import settings
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework import generics, permissions, status
from .models import Pass, Like, DailySwipe, DailyCoeur
from .serializers import LikeSerializer, PassSerializer, PassCheckSerializer, BulkPassSerializer, SwipeLimitSerializer, DailySwipeSerializer
from django.shortcuts import get_object_or_404
from django.utils import timezone
from datetime import timedelta


from django.db import models, transaction
from django.contrib.auth import get_user_model
from users.models import User
from users.visibility import inject_like_reciprocal_visibility


def _is_god_mode(user):
    """God Mode bypasses client-facing limits, including daily Coups de Coeur."""
    account_type = (getattr(user, 'account_type', '') or '').strip().lower().replace(' ', '_').replace('-', '_')
    return account_type in ('god', 'god_mode', 'godmode')


def _get_like_limit_context(user):
    """Ten likes per UTC day, including Coups de Coeur; staff God Mode bypasses it."""
    if _is_god_mode(user):
        return {
            "daily_limit": None,
            "is_unlimited": True,
            "is_new_user_boost": False,
        }
    return {
        "daily_limit": 10,
        "is_unlimited": False,
        "is_new_user_boost": False,
    }


def _get_pass_expiry_timestamp():
    expiry_hours = getattr(settings, "PASS_EXPIRY_HOURS", 48)
    return timezone.now() + timedelta(hours=float(expiry_hours))


def _is_pass_still_active(pass_obj, now=None):
    if not pass_obj:
        return False
    current_time = now or timezone.now()
    minimum_active_until = pass_obj.created_at + timedelta(hours=float(getattr(settings, "PASS_EXPIRY_HOURS", 48)))
    expires_at = pass_obj.expires_at or minimum_active_until
    return max(expires_at, minimum_active_until) > current_time


def _record_or_refresh_pass(from_user, to_user_id):
    now = timezone.now()
    pass_obj = Pass.objects.filter(from_user=from_user, to_user_id=to_user_id).first()
    active_before = _is_pass_still_active(pass_obj, now=now)

    if pass_obj:
        pass_obj.expires_at = _get_pass_expiry_timestamp()
        pass_obj.save(update_fields=["expires_at"])
        return pass_obj, False, active_before

    pass_obj = Pass.objects.create(
        from_user=from_user,
        to_user_id=to_user_id,
        expires_at=_get_pass_expiry_timestamp(),
    )
    return pass_obj, True, False


def _limitation_response(user):
    try:
        from admin_dashboard.services.moderation import get_active_limitation
        if get_active_limitation(user):
            return Response(
                {"error": "Your account is currently restricted and cannot perform discovery actions.", "code": "account_limited"},
                status=status.HTTP_403_FORBIDDEN,
            )
    except Exception:
        pass
    return None


class LikeCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @transaction.atomic
    def post(self, request):
        limited = _limitation_response(request.user)
        if limited:
            return limited
        user = request.user
        User.objects.select_for_update().get(pk=user.pk)

        likes_today = DailySwipe.get_today_count(user, 'like')

        limit_ctx = _get_like_limit_context(user)
        daily_limit = limit_ctx["daily_limit"]
        if daily_limit is not None and likes_today >= daily_limit:
            return Response(
                {"error": "Vous avez utilisé vos 10 J'aime du jour. Revenez demain pour en découvrir d'autres."},
                status=status.HTTP_403_FORBIDDEN
            )

        serializer = LikeSerializer(data=request.data, context={'request': request})
        if serializer.is_valid():
            like_type = serializer.validated_data.get('type', 'like')

            if like_type == 'coup_de_coeur' and not _is_god_mode(user) and not DailyCoeur.can_use(user):
                return Response(
                    {"error": "Limite de Coup de Coeur atteinte pour aujourd'hui. Réinitialisation à minuit (heure d'Haïti)."},
                    status=status.HTTP_403_FORBIDDEN
                )

            like = serializer.save()

            try:
                inject_like_reciprocal_visibility(like.from_user, like.to_user)
            except Exception:
                logging.exception("like reciprocal visibility injection failed")

            DailySwipe.increment_swipe(user, 'like')

            if like_type == 'coup_de_coeur':
                DailyCoeur.increment(user)
                try:
                    from notifications.models import Notification
                    from notifications.utils import send_web_push
                    Notification.objects.create(
                        recipient=like.to_user,
                        type=Notification.Type.COUP_DE_COEUR,
                        title='Coup de Coeur \U0001f49c',
                        message=f"{like.from_user.first_name} a eu un coup de coeur pour toi \U0001f49c",
                        priority=Notification.Priority.HIGH,
                    )
                    send_web_push(
                        like.to_user,
                        f"{like.from_user.first_name} a eu un coup de coeur pour toi ✨",
                        "Découvre son profil sur NouMatch 💜",
                        f"/profile/{like.from_user.id}",
                    )
                except Exception:
                    logging.exception("coup de coeur notification failed")

            response_serializer = LikeSerializer(like, context={'request': request})
            return Response(response_serializer.data, status=201)
        return Response(serializer.errors, status=400)



class ReceivedLikesView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            logging.info(f"🔵 Fetching received likes for user {request.user.id}")
            likes = Like.objects.filter(to_user=request.user).select_related('from_user')
            logging.info(f"📊 Found {likes.count()} received likes")
            
            serializer = LikeSerializer(likes, many=True, context={'request': request})
            return Response(serializer.data)
        except Exception as e:
            logging.exception("Error fetching received likes")
            return Response({"error": "Unable to fetch received likes"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)





class SentLikesView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        try:
            logging.info(f"🔵 Fetching sent likes for user {request.user.id}")
            likes = Like.objects.filter(from_user=request.user).select_related('to_user')
            logging.info(f"📊 Found {likes.count()} sent likes")
            
            serializer = LikeSerializer(likes, many=True, context={'request': request})
            return Response(serializer.data)
        except Exception as e:
            logging.exception("Error fetching sent likes")
            return Response({"error": "Unable to fetch sent likes"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class UnlikeView(APIView):
    """
    Delete a like (unlike a user)
    """
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, user_id):
        """
        Delete a like where the authenticated user is the from_user
        and the target user is the user_id
        """
        try:
            logging.info(f"🔵 Unlike request: user {request.user.id} unliking user {user_id}")
            
            # Find the like where current user is the from_user and target is the user_id
            like = get_object_or_404(
                Like, 
                from_user=request.user, 
                to_user_id=user_id
            )
            
            # Store the like data before deleting for response
            like_data = LikeSerializer(like, context={'request': request}).data
            
            # Delete the like
            like.delete()
            logging.info(f"✅ Unlike successful: user {request.user.id} unliked user {user_id}")
            
            return Response(
                {"message": "Like removed successfully", "like": like_data},
                status=status.HTTP_200_OK
            )
            
        except Exception as e:
            logging.exception("Unlike failed")
            return Response(
                {"error": "Unable to remove like"}, 
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )


class UnlikeByLikeIdView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, like_id):

        try:
            logging.info(f"🔵 Unlike request: user {request.user.id} deleting like {like_id}")
            
            # Find the like by ID and ensure it belongs to the current user
            like = get_object_or_404(
                Like, 
                id=like_id,
                from_user=request.user
            )
            
            # Store the like data before deleting
            like_data = LikeSerializer(like, context={'request': request}).data
            
            # Delete the like
            like.delete()
            logging.info(f"✅ Unlike successful: like {like_id} deleted")
            
            return Response(
                {"message": "Like removed successfully", "like": like_data},
                status=status.HTTP_200_OK
            )
            
        except Exception as e:
            logging.exception("Unlike-by-id failed")
            return Response(
                {"error": "Unable to remove like"}, 
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )








class CreatePassView(generics.CreateAPIView):
    """Create a new pass (when user swipes left)"""
    serializer_class = PassSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['request'] = self.request
        return context

    def create(self, request, *args, **kwargs):
        limited = _limitation_response(request.user)
        if limited:
            return limited
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        to_user_id = serializer.validated_data["to_user_id"]
        pass_obj, created, active_before = _record_or_refresh_pass(request.user, to_user_id)

        if created or not active_before:
            DailySwipe.increment_swipe(request.user, 'pass')

        response_serializer = self.get_serializer(pass_obj)
        return Response(
            response_serializer.data,
            status=status.HTTP_201_CREATED if created or not active_before else status.HTTP_200_OK,
        )


class BulkCreatePassView(APIView):
    """Create multiple passes at once"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        limited = _limitation_response(request.user)
        if limited:
            return limited
        serializer = BulkPassSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        
        user_ids = serializer.validated_data['user_ids']
        created_passes = []
        errors = []

        for user_id in user_ids:
            try:
                # Check if user exists
                to_user = User.objects.get(id=user_id)
                
                # Check if already passed
                existing_pass = Pass.objects.filter(from_user=request.user, to_user=to_user).first()
                if _is_pass_still_active(existing_pass):
                    errors.append({f"user_{user_id}": "Already passed on this user"})
                    continue
                
                # Check if already liked
                if Like.objects.filter(from_user=request.user, to_user=to_user).exists():
                    errors.append({f"user_{user_id}": "Cannot pass on liked user"})
                    continue

                # Create pass
                pass_obj, _, _ = _record_or_refresh_pass(request.user, to_user.id)
                DailySwipe.increment_swipe(request.user, 'pass')
                created_passes.append(pass_obj)
                
            except User.DoesNotExist:
                errors.append({f"user_{user_id}": "User not found"})

        response_data = {
            "created_count": len(created_passes),
            "created": PassSerializer(created_passes, many=True).data if created_passes else [],
            "errors": errors
        }

        if errors and not created_passes:
            return Response(response_data, status=status.HTTP_400_BAD_REQUEST)
        elif errors:
            return Response(response_data, status=status.HTTP_207_MULTI_STATUS)
        
        return Response(response_data, status=status.HTTP_201_CREATED)


class CheckPassView(APIView):
    """Check if current user has passed on a specific user"""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, user_id):
        try:
            to_user = User.objects.get(id=user_id)
            pass_obj = Pass.objects.filter(
                from_user=request.user,
                to_user=to_user
            ).first()
            
            is_active_pass = _is_pass_still_active(pass_obj)
            data = {
                'has_passed': is_active_pass,
                'passed_at': pass_obj.created_at if is_active_pass else None
            }
            serializer = PassCheckSerializer(data)
            return Response(serializer.data)
            
        except User.DoesNotExist:
            return Response(
                {"error": "User not found"},
                status=status.HTTP_404_NOT_FOUND
            )


class RemovePassView(APIView):
    """Remove a pass (if user changes their mind)"""
    permission_classes = [permissions.IsAuthenticated]

    def delete(self, request, user_id):
        try:
            pass_obj = Pass.objects.get(
                from_user=request.user,
                to_user_id=user_id
            )
            pass_obj.delete()
            return Response(
                {"message": "Pass removed successfully"},
                status=status.HTTP_204_NO_CONTENT
            )
        except Pass.DoesNotExist:
            return Response(
                {"error": "Pass not found"},
                status=status.HTTP_404_NOT_FOUND
            )


class UserPassesSentView(generics.ListAPIView):
    """Get all passes sent by current user"""
    serializer_class = PassSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Pass.objects.filter(from_user=self.request.user)


class UserPassesReceivedView(generics.ListAPIView):
    """Get all passes received by current user"""
    serializer_class = PassSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return Pass.objects.filter(to_user=self.request.user)


class PassStatsView(APIView):
    """Get pass statistics for current user"""
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        total_passes_sent = Pass.objects.filter(from_user=request.user).count()
        total_passes_received = Pass.objects.filter(to_user=request.user).count()
        
        # Get recent passes (last 7 days)
        from django.utils import timezone
        from datetime import timedelta
        
        week_ago = timezone.now() - timedelta(days=7)
        recent_passes_sent = Pass.objects.filter(
            from_user=request.user,
            created_at__gte=week_ago
        ).count()

        return Response({
            'total_passes_sent': total_passes_sent,
            'total_passes_received': total_passes_received,
            'recent_passes_sent': recent_passes_sent,
        })







class GetSwipeLimitsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        account_type = user.account_type.lower() if user.account_type else 'free'   # normalize case
        
        likes_today = DailySwipe.get_today_count(user, 'like')

        logging.debug("swipe-limits user_id=%s account_type=%s likes_today=%s", user.id, account_type, likes_today)

        limit_ctx = _get_like_limit_context(user)
        daily_limit = limit_ctx["daily_limit"]
        if limit_ctx["is_unlimited"]:
            likes_remaining = None
            can_like = True
        else:
            likes_remaining = max(0, daily_limit - likes_today)
            can_like = likes_remaining > 0

        return Response({
            'can_like': can_like,
            'likes_remaining': likes_remaining,
            'likes_today': likes_today,
            'daily_limit': daily_limit,
            'account_type': account_type,
            'is_new_user_boost': limit_ctx["is_new_user_boost"],
        })







        
class IncrementLikeView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @transaction.atomic
    def post(self, request):
        user = request.user
        User.objects.select_for_update().get(pk=user.pk)
        to_user_id = request.data.get('to_user_id')

        if not to_user_id:
            return Response({"error": "to_user_id required"}, status=400)
        if user.id == to_user_id:
            return Response({"error": "Cannot like yourself"}, status=400)

        if Like.objects.filter(from_user=user, to_user_id=to_user_id).exists():
            return Response({"success": True, "message": "Like already exists"}, status=200)

        likes_today = DailySwipe.get_today_count(user, 'like')

        limit_ctx = _get_like_limit_context(user)
        daily_limit = limit_ctx["daily_limit"]
        if daily_limit is not None and likes_today >= daily_limit:
            return Response(
                {"error": "Vous avez utilisé vos 10 J'aime du jour. Revenez demain pour en découvrir d'autres."},
                status=status.HTTP_403_FORBIDDEN   # changed from 429 to 403
            )

        try:
            like, created = Like.objects.get_or_create(
                from_user=user,
                to_user_id=to_user_id
            )

            if created:
                # Increment DailySwipe for analytics only
                DailySwipe.increment_swipe(user, 'like')
                try:
                    inject_like_reciprocal_visibility(user, like.to_user)
                except Exception:
                    logging.exception("increment-like reciprocal visibility injection failed")

                # Check for mutual like and create match
                reverse_like = Like.objects.filter(
                    from_user_id=to_user_id,
                    to_user=user
                ).first()
                if reverse_like:
                    from matches.models import Match
                    Match.objects.get_or_create(
                        user1_id=min(user.id, to_user_id),
                        user2_id=max(user.id, to_user_id)
                    )

                return Response({"success": True, "message": "Like recorded"}, status=201)
            else:
                return Response({"success": True, "message": "Like already exists"}, status=200)

        except Exception:
            logging.exception("IncrementLikeView failed")
            return Response({"error": "Unable to register like"}, status=400)






class IncrementPassView(APIView):
    """Handle pass action with swipe counting (for analytics)"""
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        user = request.user
        to_user_id = request.data.get('to_user_id')

        if not to_user_id:
            return Response({"error": "to_user_id required"}, status=400)
        if user.id == to_user_id:
            return Response({"error": "Cannot pass on yourself"}, status=400)

        try:
            pass_obj, created, active_before = _record_or_refresh_pass(user, to_user_id)
            if created or not active_before:
                DailySwipe.increment_swipe(user, 'pass')
                return Response({"success": True, "message": "Pass recorded"}, status=201)
            else:
                return Response({"success": True, "message": "Already passed"}, status=200)
        except Exception:
            logging.exception("IncrementPassView failed")
            return Response({"error": "Unable to register pass"}, status=400)


class CoeurLimitsView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        is_god = _is_god_mode(user)
        remaining = DailyCoeur.remaining(user)
        return Response({
            'can_use': True if is_god else remaining > 0,
            'remaining': remaining,
            'daily_limit': DailyCoeur.get_daily_limit(user),
            'is_unlimited': is_god,
        })


class PassedProfilesView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        now = timezone.now()
        passes = (
            Pass.objects.filter(from_user=user, expires_at__gt=now)
            .select_related('to_user')
            .order_by('expires_at')[:50]
        )

        result = []
        for p in passes:
            hours_remaining = max(0, (p.expires_at - now).total_seconds() / 3600)
            profile_photo = None
            if p.to_user.profile_photo:
                try:
                    profile_photo = request.build_absolute_uri(p.to_user.profile_photo.url)
                except Exception:
                    pass
            result.append({
                'id': p.to_user.id,
                'first_name': p.to_user.first_name,
                'profile_photo': profile_photo,
                'expires_at': p.expires_at.isoformat(),
                'hours_remaining': round(hours_remaining),
            })
        return Response(result)
