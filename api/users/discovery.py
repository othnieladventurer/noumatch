import secrets
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from block.models import Block
from interactions.models import Like, Pass
from matches.models import Match

from .models import DiscoveryDeck, User


DISCOVERY_INITIAL_LIMIT = 20
DISCOVERY_DAILY_LIMIT = 40
DISCOVERY_UNLOCK_SIZE = 5
DISCOVERY_ACTIONS_PER_UNLOCK = 3
DECK_DURATION = timedelta(hours=24)
RECENT_DECK_WINDOW = timedelta(days=7)


def discovery_progress(viewer, deck):
    offered = deck.profile_ids
    liked = Like.objects.filter(
        from_user=viewer, to_user_id__in=offered, created_at__gte=deck.created_at
    ).values_list("to_user_id", flat=True)
    passed = Pass.objects.filter(
        from_user=viewer, to_user_id__in=offered, created_at__gte=deck.created_at
    ).values_list("to_user_id", flat=True)
    decisions = len(set(liked) | set(passed))
    unlocked_batches = max(0, (len(offered) - DISCOVERY_INITIAL_LIMIT) // DISCOVERY_UNLOCK_SIZE)
    required = (unlocked_batches + 1) * DISCOVERY_ACTIONS_PER_UNLOCK
    return decisions, max(0, required - decisions)


def get_discovery_deck(viewer, ranked_profiles, unlock=False):
    """Keep a 24-hour cohort; unlock five more after three distinct decisions."""
    now = timezone.now()
    with transaction.atomic():
        User.objects.select_for_update().get(pk=viewer.pk)
        deck = (
            DiscoveryDeck.objects.filter(viewer=viewer, expires_at__gt=now)
            .order_by("-created_at")
            .first()
        )
        newly_assigned = []
        if deck is None:
            previously_assigned = set()
            for ids in DiscoveryDeck.objects.filter(viewer=viewer).values_list("profile_ids", flat=True):
                previously_assigned.update(ids)

            eligible_ids = [profile["id"] for profile in ranked_profiles]
            fresh = [profile_id for profile_id in eligible_ids if profile_id not in previously_assigned]
            selected = fresh[:DISCOVERY_INITIAL_LIMIT]
            if len(selected) < DISCOVERY_INITIAL_LIMIT:
                selected.extend(
                    profile_id for profile_id in eligible_ids
                    if profile_id in previously_assigned and profile_id not in selected
                )
                selected = selected[:DISCOVERY_INITIAL_LIMIT]

            deck = DiscoveryDeck.objects.create(
                viewer=viewer,
                profile_ids=selected,
                expires_at=now + DECK_DURATION,
            )
            newly_assigned = selected

        elif len(deck.profile_ids) < DISCOVERY_INITIAL_LIMIT or (unlock and len(deck.profile_ids) < DISCOVERY_DAILY_LIMIT):
            target_size = DISCOVERY_INITIAL_LIMIT
            if unlock and len(deck.profile_ids) >= DISCOVERY_INITIAL_LIMIT:
                _, actions_needed = discovery_progress(viewer, deck)
                if actions_needed == 0:
                    target_size = min(DISCOVERY_DAILY_LIMIT, len(deck.profile_ids) + DISCOVERY_UNLOCK_SIZE)
            previously_assigned = set()
            for ids in DiscoveryDeck.objects.filter(viewer=viewer).exclude(pk=deck.pk).values_list("profile_ids", flat=True):
                previously_assigned.update(ids)
            eligible_additions = [
                profile["id"] for profile in ranked_profiles
                if profile["id"] not in deck.profile_ids
            ]
            fresh = [profile_id for profile_id in eligible_additions if profile_id not in previously_assigned]
            previously_seen = [profile_id for profile_id in eligible_additions if profile_id in previously_assigned]
            additions = (fresh + previously_seen)[:max(0, target_size - len(deck.profile_ids))]
            if additions:
                deck.profile_ids = [*deck.profile_ids, *additions]
                deck.save(update_fields=["profile_ids"])
                newly_assigned = additions

        available = {profile["id"] for profile in ranked_profiles}
        order = [profile_id for profile_id in deck.profile_ids if profile_id in available]
        secrets.SystemRandom().shuffle(order)
        if len(order) > 1 and order == deck.last_order:
            order = order[1:] + order[:1]
        deck.last_order = order
        deck.save(update_fields=["last_order"])
        return deck, order, newly_assigned


def can_view_discovery_profile(viewer, target_id):
    if viewer.id == target_id or viewer.is_staff:
        return True
    try:
        from admin_dashboard.services.moderation import is_shadow_banned
        target = User.objects.filter(id=target_id).only("id").first()
        if target and is_shadow_banned(target):
            return False
    except Exception:
        pass
    if Block.objects.filter(
        Q(blocker=viewer, blocked_id=target_id) |
        Q(blocker_id=target_id, blocked=viewer)
    ).exists():
        return False
    if Like.objects.filter(
        Q(from_user=viewer, to_user_id=target_id) |
        Q(from_user_id=target_id, to_user=viewer)
    ).exists():
        return True
    if Match.objects.filter(
        Q(user1=viewer, user2_id=target_id) |
        Q(user1_id=target_id, user2=viewer)
    ).exists():
        return True
    recent_decks = DiscoveryDeck.objects.filter(
        viewer=viewer, created_at__gte=timezone.now() - RECENT_DECK_WINDOW
    ).values_list("profile_ids", flat=True)
    return any(target_id in ids for ids in recent_decks)
