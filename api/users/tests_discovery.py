from datetime import timedelta
from unittest.mock import patch

from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APITestCase

from admin_dashboard.models import ProfileImpression
from interactions.models import Like
from interactions.models import Pass, DailySwipe

from .models import DiscoveryDeck, User


class DiscoveryDeckTests(APITestCase):
    def setUp(self):
        self.viewer = User.objects.create_user(
            email="viewer@example.org", username="viewer", password="test-password", gender="male"
        )
        self.candidates = [
            User.objects.create_user(
                email=f"candidate-{index}@example.org",
                username=f"candidate-{index}",
                password=None,
                gender="female",
            )
            for index in range(45)
        ]
        self.client.force_authenticate(self.viewer)

    @patch("users.views.trigger_activity_injection")
    @patch("users.views.compute_ranking_score", return_value=50)
    def test_three_distinct_decisions_unlock_five_and_reload_keeps_them(self, _score, _inject):
        first = self.client.get(reverse("profile-list"))
        first_ids = [profile["id"] for profile in first.data["results"]["profiles"]]
        self.assertEqual(first.data["deck_size"], 20)
        self.assertEqual(first.data["actions_needed"], 3)
        self.assertEqual(self.client.post(reverse("profile-list")).data["deck_size"], 20)

        for profile_id in first_ids[:3]:
            Pass.objects.create(from_user=self.viewer, to_user_id=profile_id)
        unlocked = self.client.post(reverse("profile-list"))
        self.assertEqual(unlocked.data["deck_size"], 25)
        self.assertEqual(unlocked.data["actions_needed"], 3)
        self.assertEqual(self.client.post(reverse("profile-list")).data["deck_size"], 25)
        refreshed = self.client.get(reverse("profile-list"))
        self.assertEqual(refreshed.data["deck_size"], 25)
        self.assertEqual(DiscoveryDeck.objects.filter(viewer=self.viewer).count(), 1)

    def test_ten_likes_per_day_also_limits_coups_de_coeur(self):
        DailySwipe.objects.create(
            user=self.viewer, swipe_type="like", date=timezone.now().date(), count=10
        )
        response = self.client.post(reverse("like-create"), {
            "to_user_id": self.candidates[0].id, "type": "coup_de_coeur",
        }, format="json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(Like.objects.filter(from_user=self.viewer).exists())

    @patch("users.views.trigger_activity_injection")
    @patch("users.views.compute_ranking_score", return_value=50)
    def test_existing_ten_profile_deck_expands_to_twenty(self, _score, _inject):
        first_ten = [candidate.id for candidate in self.candidates[:10]]
        deck = DiscoveryDeck.objects.create(
            viewer=self.viewer,
            profile_ids=first_ten,
            expires_at=timezone.now() + timedelta(hours=12),
        )

        response = self.client.get(reverse("profile-list"))
        ids = [profile["id"] for profile in response.data["results"]["profiles"]]
        deck.refresh_from_db()
        self.assertEqual(len(ids), 20)
        self.assertTrue(set(first_ten).issubset(ids))
        self.assertEqual(len(deck.profile_ids), 20)
        self.assertEqual(response.data["daily_limit"], 40)

    @patch("users.views.trigger_activity_injection")
    @patch("users.views.compute_ranking_score", return_value=50)
    def test_one_deck_is_shared_across_reload_and_pagination(self, _score, _inject):
        first = self.client.get(reverse("profile-list"))
        self.assertEqual(first.status_code, 200)
        first_ids = [profile["id"] for profile in first.data["results"]["profiles"]]
        self.assertEqual(len(first_ids), 20)
        self.assertEqual(first.data["daily_limit"], 40)
        self.assertIsNone(first.data["next"])

        again = self.client.get(reverse("profile-list"), {"page": 2, "page_size": 100})
        again_ids = [profile["id"] for profile in again.data["results"]["profiles"]]
        self.assertEqual(set(first_ids), set(again_ids))
        self.assertNotEqual(first_ids, again_ids)
        self.assertEqual(DiscoveryDeck.objects.filter(viewer=self.viewer).count(), 1)

        self.assertEqual(self.client.get(reverse("profile-detail", args=[first_ids[0]])).status_code, 200)
        hidden_id = next(candidate.id for candidate in self.candidates if candidate.id not in first_ids)
        self.assertEqual(self.client.get(reverse("profile-detail", args=[hidden_id])).status_code, 404)

        impression = self.client.post(reverse("profile-impression"), {
            "deck_id": first.data["deck_id"],
            "viewed_user_id": first_ids[0],
            "feed_position": 0,
            "ranking_score": 50,
        }, format="json")
        self.assertEqual(impression.status_code, 200)
        self.client.post(reverse("profile-impression"), {
            "deck_id": first.data["deck_id"],
            "viewed_user_id": first_ids[0],
        }, format="json")
        self.assertEqual(ProfileImpression.objects.filter(viewer=self.viewer).count(), 1)
        rejected = self.client.post(reverse("profile-impression"), {
            "deck_id": first.data["deck_id"],
            "viewed_user_id": hidden_id,
        }, format="json")
        self.assertEqual(rejected.status_code, 403)
        self.assertEqual(self.client.get(reverse("user-photos-list", args=[hidden_id])).data, [])

        Like.objects.create(from_user=self.viewer, to_user_id=hidden_id)
        self.assertEqual(self.client.get(reverse("profile-detail", args=[hidden_id])).status_code, 200)
        Like.objects.create(from_user=self.viewer, to_user_id=first_ids[0])
        after_like = self.client.get(reverse("profile-list"))
        after_like_ids = {profile["id"] for profile in after_like.data["results"]["profiles"]}
        self.assertEqual(len(after_like_ids), 19)
        self.assertNotIn(hidden_id, after_like_ids)
        self.assertEqual(after_like.data["deck_size"], 20)

        DiscoveryDeck.objects.filter(viewer=self.viewer).update(expires_at=timezone.now() - timedelta(seconds=1))
        new_day = self.client.get(reverse("profile-list"))
        new_ids = {profile["id"] for profile in new_day.data["results"]["profiles"]}
        self.assertEqual(len(new_ids), 20)
        other_hidden_id = next(candidate.id for candidate in self.candidates if candidate.id not in first_ids and candidate.id != hidden_id)
        self.assertIn(other_hidden_id, new_ids)
        self.assertEqual(DiscoveryDeck.objects.filter(viewer=self.viewer).count(), 2)
