from django.db import models
from django.contrib.auth.models import AbstractBaseUser, PermissionsMixin, BaseUserManager
from django.core.files.base import File
from django.utils import timezone
from pathlib import Path

from django.conf import settings



# Create your models here.
class UserManager(BaseUserManager):

    def create_user(self, email, username, password=None, **extra_fields):
        if not email:
            raise ValueError("Users must have an email address")

        email = self.normalize_email(email)

        user = self.model(
            email=email,
            username=username,
            **extra_fields
        )

        user.set_password(password)
        user.save(using=self._db)
        return user

    def create_superuser(self, email, username, password=None, **extra_fields):
        extra_fields.setdefault("is_staff", True)
        extra_fields.setdefault("is_superuser", True)
        extra_fields.setdefault("is_active", True)

        if extra_fields.get("is_staff") is not True:
            raise ValueError("Superuser must have is_staff=True")

        if extra_fields.get("is_superuser") is not True:
            raise ValueError("Superuser must have is_superuser=True")

        return self.create_user(email, username, password, **extra_fields)





class User(AbstractBaseUser, PermissionsMixin):
    email = models.EmailField(unique=True)
    username = models.CharField(max_length=30)

    first_name = models.CharField(max_length=30, blank=True)
    last_name = models.CharField(max_length=30, blank=True)

    bio = models.TextField(blank=True)
    birth_date = models.DateField(null=True, blank=True)

    GENDER_CHOICES = [
        ("male", "Male"),
        ("female", "Female"),
        ("other", "Other"),
    ]
    gender = models.CharField(max_length=10, choices=GENDER_CHOICES, blank=True)

    location = models.CharField(max_length=100, blank=True)
    country = models.CharField(max_length=100, blank=True)
    city = models.CharField(max_length=100, blank=True)

    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)

    profile_photo = models.ImageField(upload_to="profiles/main/", blank=True, null=True)

    is_verified = models.BooleanField(default=False)

    # 🔥 Scores
    profile_score = models.PositiveIntegerField(default=0)
    score = models.PositiveIntegerField(default=0)

    ACCOUNT_TYPE_CHOICES = [
        ("free", "Free"),
        ("premium", "Premium"),
        ("god_mode", "God Mode"),
    ]
    account_type = models.CharField(max_length=20, choices=ACCOUNT_TYPE_CHOICES, default="free")

    height = models.PositiveIntegerField(null=True, blank=True)
    passions = models.TextField(blank=True)
    profile_prompts = models.JSONField(default=list, blank=True)
    career = models.CharField(max_length=100, blank=True)
    education = models.CharField(max_length=100, blank=True)
    hobbies = models.TextField(blank=True)
    favorite_music = models.TextField(blank=True)
    signup_source = models.CharField(max_length=64, blank=True)
    utm_source = models.CharField(max_length=255, blank=True)
    utm_medium = models.CharField(max_length=255, blank=True)
    utm_campaign = models.CharField(max_length=255, blank=True)
    utm_content = models.CharField(max_length=255, blank=True)
    utm_term = models.CharField(max_length=255, blank=True)
    landing_page = models.CharField(max_length=255, blank=True)

    # Moderation
    photo_review_required = models.BooleanField(default=False)
    photo_review_trigger_count = models.PositiveIntegerField(default=0)
    photo_review_required_at = models.DateTimeField(null=True, blank=True)
    photo_review_reason = models.CharField(max_length=255, blank=True)
    bio_review_required = models.BooleanField(default=False)
    bio_review_trigger_count = models.PositiveIntegerField(default=0)
    bio_review_required_at = models.DateTimeField(null=True, blank=True)
    bio_review_reason = models.CharField(max_length=255, blank=True)

    # Activity
    last_activity = models.DateTimeField(null=True, blank=True)
    is_online = models.BooleanField(default=False)

    is_active = models.BooleanField(default=True)
    is_staff = models.BooleanField(default=False)
    date_joined = models.DateTimeField(default=timezone.now)

    objects = UserManager()

    USERNAME_FIELD = "email"
    REQUIRED_FIELDS = ["username"]

    def __str__(self):
        return self.email

    # =========================
    # 🔥 SAFE SAVE OVERRIDE
    # =========================
    def save(self, *args, **kwargs):
        is_new = self.pk is None

        if not is_new:
            old = User.objects.filter(pk=self.pk).first()

            tracked_fields = [
                "profile_photo", "bio", "gender", "birth_date",
                "city", "country", "passions", "hobbies",
                "career", "education", "favorite_music"
            ]

            changed = any(
                getattr(old, f) != getattr(self, f)
                for f in tracked_fields
            ) if old else False
        else:
            changed = False

        super().save(*args, **kwargs)

        # 🔥 Update scores ONLY if relevant fields changed
        if not is_new and changed:
            User.objects.filter(pk=self.pk).update(
                profile_score=self.calculate_profile_score(),
                score=self.calculate_global_score()
            )

    # -------------------------
    # 🔥 PROFILE SCORE
    # -------------------------
    def calculate_profile_score(self):
        score = 0

        if self.profile_photo:
            score += 25
        if self.bio:
            score += 15
        if self.gender:
            score += 5
        if self.birth_date:
            score += 5
        if self.city and self.country:
            score += 10
        if self.passions:
            score += 10
        if self.hobbies:
            score += 10
        if self.career:
            score += 5
        if self.education:
            score += 5
        if self.favorite_music:
            score += 5

        return min(score, 100)

    # -------------------------
    # 🔥 GLOBAL SCORE - FIXED
    # -------------------------
    def calculate_global_score(self):
        score = 0

        # Profile quality (40%)
        score += int(self.profile_score * 0.4)

        # Engagement (30%) - FIXED: use correct field names from UserStats
        engagement_score = 0
        if hasattr(self, "stats"):
            # Use total_matches instead of matches_count
            matches_count = getattr(self.stats, 'total_matches', 0)
            engagement_score = min(matches_count * 5, 30)
        score += engagement_score

        # Trust (30%) - FIXED: use correct field names
        trust_score = 30
        if hasattr(self, "stats"):
            reports_received = getattr(self.stats, 'total_reports_received', 0)
            blocks_received = getattr(self.stats, 'total_blocks_received', 0)
            penalty = (reports_received * 10) + (blocks_received * 5)
            trust_score = max(30 - penalty, 0)

        score += trust_score

        return min(score, 100)

    # -------------------------
    # 🔥 SAFE UPDATE SCORES
    # -------------------------
    def update_scores(self):
        profile = self.calculate_profile_score()
        global_score = self.calculate_global_score()

        User.objects.filter(pk=self.pk).update(
            profile_score=profile,
            score=global_score
        )

    # -------------------------
    # 🔥 ACTIVITY METHODS - FIXED
    # -------------------------
    def update_last_activity(self):
        self.last_activity = timezone.now()
        self.save(update_fields=['last_activity'])
        # Don't call calculate_global_score here - let the stats update handle it

    def set_online(self):
        if not self.is_online:
            self.is_online = True
            self.last_activity = timezone.now()
            self.save(update_fields=['is_online', 'last_activity'])

    def set_offline(self):
        if self.is_online:
            self.is_online = False
            self.save(update_fields=['is_online'])

    def trigger_photo_review_requirement(self, reason=""):
        cleaned_reason = (reason or "").strip()[:255]
        self.photo_review_required = True
        self.photo_review_trigger_count = int(self.photo_review_trigger_count or 0) + 1
        self.photo_review_required_at = timezone.now()
        self.photo_review_reason = cleaned_reason
        self.save(update_fields=[
            'photo_review_required',
            'photo_review_trigger_count',
            'photo_review_required_at',
            'photo_review_reason',
        ])

    def clear_photo_review_requirement(self):
        if not (self.photo_review_required or self.photo_review_required_at or self.photo_review_reason):
            return False
        self.photo_review_required = False
        self.photo_review_required_at = None
        self.photo_review_reason = ""
        self.save(update_fields=[
            'photo_review_required',
            'photo_review_required_at',
            'photo_review_reason',
        ])
        return True

    def trigger_bio_review_requirement(self, reason=""):
        cleaned_reason = (reason or "").strip()[:255]
        self.bio_review_required = True
        self.bio_review_trigger_count = int(self.bio_review_trigger_count or 0) + 1
        self.bio_review_required_at = timezone.now()
        self.bio_review_reason = cleaned_reason
        self.save(update_fields=[
            'bio_review_required',
            'bio_review_trigger_count',
            'bio_review_required_at',
            'bio_review_reason',
        ])

    def clear_bio_review_requirement(self):
        if not (self.bio_review_required or self.bio_review_required_at or self.bio_review_reason):
            return False
        self.bio_review_required = False
        self.bio_review_required_at = None
        self.bio_review_reason = ""
        self.save(update_fields=[
            'bio_review_required',
            'bio_review_required_at',
            'bio_review_reason',
        ])
        return True


class UserStats(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='stats'
    )
    
    # Swipe activity
    total_likes_given = models.PositiveIntegerField(default=0)
    total_likes_received = models.PositiveIntegerField(default=0)
    total_passes_given = models.PositiveIntegerField(default=0)
    total_passes_received = models.PositiveIntegerField(default=0)
    
    # Match activity
    total_matches = models.PositiveIntegerField(default=0)
    active_matches = models.PositiveIntegerField(default=0)
    
    # Message activity
    total_messages_sent = models.PositiveIntegerField(default=0)
    total_messages_received = models.PositiveIntegerField(default=0)
    
    # Safety
    total_blocks_given = models.PositiveIntegerField(default=0)
    total_blocks_received = models.PositiveIntegerField(default=0)
    total_reports_filed = models.PositiveIntegerField(default=0)
    total_reports_received = models.PositiveIntegerField(default=0)
    
    # Engagement
    last_active = models.DateTimeField(null=True, blank=True)
    account_age_days = models.PositiveIntegerField(default=0)
    streak_days = models.PositiveIntegerField(default=0)
    
    # Timestamp for last stats update
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        verbose_name = "User Statistics"
        verbose_name_plural = "User Statistics"
    
    def __str__(self):
        return f"Stats for {self.user.email}"
    
    def update_all_stats(self):
        """Recompute all stats from existing data"""
        from interactions.models import Like, Pass, DailySwipe
        from matches.models import Match
        from block.models import Block
        from report.models import Report
        from chat.models import Message, Conversation
        
        user = self.user
        
        # Likes
        self.total_likes_given = Like.objects.filter(from_user=user).count()
        self.total_likes_received = Like.objects.filter(to_user=user).count()
        
        # Passes
        self.total_passes_given = Pass.objects.filter(from_user=user).count()
        self.total_passes_received = Pass.objects.filter(to_user=user).count()
        
        # Matches
        matches = Match.objects.filter(models.Q(user1=user) | models.Q(user2=user))
        self.total_matches = matches.count()
        
        # Active matches (has messages in last 7 days)
        seven_days_ago = timezone.now() - timezone.timedelta(days=7)
        active_match_ids = []
        for match in matches:
            conv = getattr(match, 'conversation', None)
            if conv and conv.last_message_at and conv.last_message_at >= seven_days_ago:
                active_match_ids.append(match.id)
        self.active_matches = len(active_match_ids)
        
        # Messages
        convs = Conversation.objects.filter(match__in=matches)
        self.total_messages_sent = Message.objects.filter(conversation__in=convs, sender=user).count()
        self.total_messages_received = Message.objects.filter(conversation__in=convs).exclude(sender=user).count()
        
        # Blocks
        self.total_blocks_given = Block.objects.filter(blocker=user).count()
        self.total_blocks_received = Block.objects.filter(blocked=user).count()
        
        # Reports
        self.total_reports_filed = Report.objects.filter(reporter=user).count()
        self.total_reports_received = Report.objects.filter(reported_user=user).count()
        
        # Last active
        self.last_active = user.last_activity or user.date_joined
        
        # Account age in days
        delta = timezone.now() - user.date_joined
        self.account_age_days = delta.days
        
        # Streak days (simplified)
        swipe_dates = DailySwipe.objects.filter(user=user).values_list('date', flat=True).distinct()
        self.streak_days = swipe_dates.count()
        
        self.save()


class UserEngagementScore(models.Model):
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='engagement_scorecard',
    )
    onboarding_points = models.IntegerField(default=0)
    activity_points = models.IntegerField(default=0)
    quality_points = models.IntegerField(default=0)
    penalty_points = models.IntegerField(default=0)
    total_points = models.IntegerField(default=0)

    profile_completion_percent = models.PositiveSmallIntegerField(default=0)
    engagement_score = models.PositiveSmallIntegerField(default=0)
    quality_score = models.PositiveSmallIntegerField(default=0)
    trust_score = models.PositiveSmallIntegerField(default=0)
    overall_score = models.PositiveSmallIntegerField(default=0)

    # By default we cap at 99 so no user reaches 100 without explicit admin decision.
    allow_perfect_score = models.BooleanField(default=False)
    score_cap = models.PositiveSmallIntegerField(default=99)

    breakdown = models.JSONField(default=dict, blank=True)
    last_calculated_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "User Engagement Score"
        verbose_name_plural = "User Engagement Scores"

    def __str__(self):
        return f"{self.user.email} score={self.overall_score} points={self.total_points}"


class FeedVisibilityBoost(models.Model):
    SOURCE_CHOICES = [
        ("new_user_injection", "New User Injection"),
        ("new_user_reciprocal", "New User Reciprocal"),
        ("underexposed_recovery", "Underexposed Recovery"),
        ("mutual_like_stack", "Mutual Like Stack"),
        ("admin_boost", "Admin Boost"),
        ("admin_reduce", "Admin Reduce"),
        ("admin_force_inject", "Admin Force Inject"),
    ]

    viewer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="feed_boosts_for_viewer",
    )
    target = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="feed_boosts_for_target",
    )
    source = models.CharField(max_length=32, choices=SOURCE_CHOICES, default="admin_boost")
    boost_score = models.IntegerField(default=0)
    remaining_views = models.PositiveIntegerField(default=5)
    expires_at = models.DateTimeField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        unique_together = ("viewer", "target", "source")
        indexes = [
            models.Index(fields=["viewer", "expires_at"]),
            models.Index(fields=["target", "expires_at"]),
        ]

    def __str__(self):
        return f"boost viewer={self.viewer_id} -> target={self.target_id} score={self.boost_score} source={self.source}"


class DiscoveryDeck(models.Model):
    viewer = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="discovery_decks",
    )
    profile_ids = models.JSONField(default=list)
    last_order = models.JSONField(default=list)
    created_at = models.DateTimeField(auto_now_add=True)
    expires_at = models.DateTimeField(db_index=True)

    class Meta:
        indexes = [models.Index(fields=["viewer", "expires_at"])]


        


            











class UserPhoto(models.Model):
    user = models.ForeignKey(
        User,
        on_delete=models.CASCADE,
        related_name="photos"
    )
    image = models.ImageField(upload_to="profiles/gallery/")
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["uploaded_at"]

    def save(self, *args, **kwargs):
        # Enforce max 10 photos per user
        if not self.pk and self.user.photos.count() >= 10:
            raise ValueError("Maximum of 10 photos allowed.")
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.user.email} photo"






class OTP(models.Model):
    VALIDITY_SECONDS = 600

    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='otp')
    code = models.CharField(max_length=4)  # Changed to 4 digits
    created_at = models.DateTimeField(auto_now_add=True)
    is_used = models.BooleanField(default=False)
    attempts = models.IntegerField(default=0)
    max_attempts = models.IntegerField(default=5)  # 5 attempts maximum

    def is_valid(self):
        """Check if OTP is still valid."""
        if self.is_used:
            return False
        if (timezone.now() - self.created_at).total_seconds() > self.VALIDITY_SECONDS:
            return False
        return True

    def seconds_remaining(self):
        if self.is_used:
            return 0
        elapsed = (timezone.now() - self.created_at).total_seconds()
        return max(0, int(self.VALIDITY_SECONDS - elapsed))

    def can_attempt(self):
        """Check if user can still attempt verification"""
        return self.attempts < self.max_attempts

    def increment_attempts(self):
        """Increment attempt counter"""
        self.attempts += 1
        self.save(update_fields=['attempts'])

    def __str__(self):
        return f"{self.user.email} - {self.code}"


class PendingRegistration(models.Model):
    VALIDITY_SECONDS = 600

    email = models.EmailField(unique=True)
    first_name = models.CharField(max_length=30)
    last_name = models.CharField(max_length=30, blank=True)
    birth_date = models.DateField()
    gender = models.CharField(max_length=10, choices=User.GENDER_CHOICES, blank=True)
    profile_photo = models.ImageField(upload_to="profiles/pending/", blank=True, null=True)
    password_hash = models.CharField(max_length=128)
    country = models.CharField(max_length=100, blank=True)
    city = models.CharField(max_length=100, blank=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    signup_source = models.CharField(max_length=64, blank=True)
    utm_source = models.CharField(max_length=255, blank=True)
    utm_medium = models.CharField(max_length=255, blank=True)
    utm_campaign = models.CharField(max_length=255, blank=True)
    utm_content = models.CharField(max_length=255, blank=True)
    utm_term = models.CharField(max_length=255, blank=True)
    landing_page = models.CharField(max_length=255, blank=True)
    code = models.CharField(max_length=4)
    is_used = models.BooleanField(default=False)
    attempts = models.IntegerField(default=0)
    max_attempts = models.IntegerField(default=5)
    otp_sent_at = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def is_valid(self):
        if self.is_used:
            return False
        return self.seconds_remaining() > 0

    def seconds_remaining(self):
        if self.is_used:
            return 0
        issued_at = self.otp_sent_at or self.updated_at or self.created_at
        elapsed = (timezone.now() - issued_at).total_seconds()
        return max(0, int(self.VALIDITY_SECONDS - elapsed))

    def can_attempt(self):
        return self.attempts < self.max_attempts

    def increment_attempts(self):
        self.attempts += 1
        self.save(update_fields=["attempts"])

    def reset_otp(self, code):
        self.code = code
        self.is_used = False
        self.attempts = 0
        self.otp_sent_at = timezone.now()
        self.save(update_fields=["code", "is_used", "attempts", "otp_sent_at", "updated_at"])

    def consume_profile_photo(self):
        if not self.profile_photo:
            return None

        source_name = self.profile_photo.name
        try:
            with self.profile_photo.open("rb") as src:
                filename = Path(source_name).name or f"{self.email.split('@')[0]}-profile"
                return File(src, name=filename)
        except FileNotFoundError:
            return None

    def __str__(self):
        return f"Pending registration for {self.email}"








