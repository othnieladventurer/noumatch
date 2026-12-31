from datetime import timedelta

from django.contrib.auth.models import Group
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from admin_dashboard.models import AdminAuditLog, ModerationAction, MobileEvent, ReportCase
from chat.models import Conversation, Message, MessageFlag
from interactions.models import Like
from matches.models import Match
from report.models import Report
from users.models import DiscoveryDeck, User


def make_user(email, **extra):
    user = User.objects.create_user(email=email, username=email.split("@")[0], password="test-pass-1234")
    for key, value in extra.items():
        setattr(user, key, value)
    if extra:
        user.save()
    return user


def make_staff(email, role=None, superuser=False):
    user = make_user(email, is_staff=True, is_superuser=superuser, is_verified=True)
    if role:
        group, _ = Group.objects.get_or_create(name=role)
        user.groups.add(group)
    return user


class MobileEventIngestTests(TestCase):
    def setUp(self):
        self.user = make_user("member@example.com", is_verified=True)
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def test_idempotent_event_is_stored_once(self):
        payload = {
            "events": [{
                "event_type": "app_open",
                "idempotency_key": "open-1",
                "session_id": "sess-1",
                "platform": "android",
                "app_version": "1.0.1",
                "environment": "release",
                "properties": {"app_state": "foreground"},
            }]
        }
        first = self.client.post("/api/users/mobile-events/", payload, format="json")
        self.assertEqual(first.status_code, 201)
        second = self.client.post("/api/users/mobile-events/", payload, format="json")
        self.assertEqual(second.status_code, 200)
        self.assertEqual(second.data["duplicates"], 1)
        self.assertEqual(MobileEvent.objects.filter(user=self.user).count(), 1)

    def test_forbidden_properties_and_unknown_types_are_rejected(self):
        res = self.client.post("/api/users/mobile-events/", {
            "events": [
                {"event_type": "app_open", "idempotency_key": "bad-1", "properties": {"content": "secret"}},
                {"event_type": "not_allowed", "idempotency_key": "bad-2"},
            ]
        }, format="json")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["accepted"], 0)
        self.assertEqual(len(res.data["rejected"]), 2)
        self.assertEqual(MobileEvent.objects.count(), 0)


class OverviewAndPermissionsTests(TestCase):
    def setUp(self):
        self.app_user = make_user("member2@example.com", is_verified=True, profile_score=80)
        self.other_user = make_user("other@example.com", is_verified=True)
        self.superuser = make_staff("boss@example.com", superuser=True)
        self.moderator = make_staff("mod@example.com", role="moderator")
        self.analyst = make_staff("analyst@example.com", role="analyst")
        self.support = make_staff("support@example.com", role="support")
        now = timezone.now()
        MobileEvent.objects.create(
            event_type="app_open", idempotency_key="rel-1", user=self.app_user,
            session_id="s1", platform="android", app_version="1.0.1",
            environment="release", server_received_at=now,
        )
        MobileEvent.objects.create(
            event_type="app_open", idempotency_key="rel-2", user=self.app_user,
            session_id="s1", platform="android", app_version="1.0.1",
            environment="release", server_received_at=now,
        )
        MobileEvent.objects.create(
            event_type="app_open", idempotency_key="dev-1", user=self.app_user,
            session_id="s2", platform="ios", app_version="1.0.1",
            environment="development", server_received_at=now,
        )
        Like.objects.create(from_user=self.app_user, to_user=self.other_user)
        match = Match.objects.create(user1=self.app_user, user2=self.other_user)
        convo, _ = Conversation.objects.get_or_create(match=match)
        Message.objects.create(conversation=convo, sender=self.app_user, sender_type="user", content="hello")
        report = Report.objects.create(reporter=self.app_user, reported_user=self.other_user, reason="underage", status="pending")
        ReportCase.objects.create(report=report, title="Urgent", priority="critical", status="open")

    def test_overview_counts_release_mobile_users_once_and_excludes_dev(self):
        client = APIClient()
        client.force_authenticate(self.analyst)
        res = client.get("/api/noumatch-admin/overview/")
        self.assertEqual(res.status_code, 200)
        headline = res.data["headline"]
        self.assertEqual(headline["mobile_active_users"]["value"], 1)
        self.assertEqual(headline["mobile_active_users"]["status"], "measured")
        self.assertEqual(headline["mobile_active_users"]["timezone"], "Haiti time (America/Port-au-Prince)")
        self.assertEqual(headline["engaged_discoverers"]["value"], 1)
        self.assertEqual(headline["matches_to_conversation"]["value"], 1)
        self.assertEqual(headline["open_critical_safety_cases"]["value"], 1)
        self.assertEqual(headline["newly_verified_members"]["status"], "estimated")

        all_env = client.get("/api/noumatch-admin/overview/?environment=all")
        self.assertEqual(all_env.data["headline"]["mobile_active_users"]["value"], 1)

    def test_role_permissions_are_enforced_in_api(self):
        payload = {
            "user_id": self.app_user.id,
            "action_type": "temporary_suspension",
            "reason": "Harassment confirmed",
            "duration_hours": 24,
            "evidence_ref": "report:1",
            "confirmation": True,
        }
        analyst_client = APIClient()
        analyst_client.force_authenticate(self.analyst)
        self.assertEqual(analyst_client.post("/api/noumatch-admin/moderation-actions/", payload, format="json").status_code, 403)
        self.assertEqual(analyst_client.get("/api/noumatch-admin/safety-queue/").status_code, 200)

        support_client = APIClient()
        support_client.force_authenticate(self.support)
        self.assertEqual(support_client.post("/api/noumatch-admin/moderation-actions/", payload, format="json").status_code, 403)

        mod_client = APIClient()
        mod_client.force_authenticate(self.moderator)
        res = mod_client.post("/api/noumatch-admin/moderation-actions/", payload, format="json")
        self.assertEqual(res.status_code, 201)
        self.app_user.refresh_from_db()
        self.assertFalse(self.app_user.is_active)
        self.assertTrue(ModerationAction.objects.filter(user=self.app_user, action_type="temporary_suspension").exists())
        self.assertTrue(AdminAuditLog.objects.filter(action="moderation.temporary_suspension", target_id=str(self.app_user.id)).exists())

    def test_moderation_requires_reason_duration_evidence_and_protects_staff(self):
        client = APIClient()
        client.force_authenticate(self.moderator)
        res = client.post("/api/noumatch-admin/moderation-actions/", {
            "user_id": self.app_user.id, "action_type": "temporary_suspension", "confirmation": True,
        }, format="json")
        self.assertEqual(res.status_code, 400)
        res = client.post("/api/noumatch-admin/moderation-actions/", {
            "user_id": self.superuser.id, "action_type": "warning", "reason": "test", "confirmation": True,
        }, format="json")
        self.assertEqual(res.status_code, 400)

    def test_reinstatement_reverses_restriction_and_records_audit(self):
        client = APIClient()
        client.force_authenticate(self.moderator)
        client.post("/api/noumatch-admin/moderation-actions/", {
            "user_id": self.app_user.id, "action_type": "permanent_ban", "reason": "Fraud",
            "evidence_ref": "report:2", "confirmation": True,
        }, format="json")
        res = client.post("/api/noumatch-admin/moderation-actions/", {
            "user_id": self.app_user.id, "action_type": "reinstatement", "reason": "Appeal accepted",
            "evidence_ref": "appeal:1", "confirmation": True,
        }, format="json")
        self.assertEqual(res.status_code, 201)
        self.app_user.refresh_from_db()
        self.assertTrue(self.app_user.is_active)
        self.assertFalse(ModerationAction.objects.filter(user=self.app_user, action_type="permanent_ban", is_reversed=False).exists())
        reinstatement = ModerationAction.objects.get(user=self.app_user, action_type="reinstatement")
        self.assertIsNotNone(reinstatement.reversal_of_id)
        reversal_audit = AdminAuditLog.objects.filter(action="moderation.reinstatement").first()
        self.assertIsNotNone(reversal_audit)
        self.assertEqual(reversal_audit.metadata["reversal_of"], reinstatement.reversal_of_id)


class RestrictionEnforcementTests(TestCase):
    def setUp(self):
        self.member = make_user("blocked@example.com", is_verified=True)
        self.moderator = make_staff("mod3@example.com", role="moderator")

    def test_restriction_blocks_login_and_discovery_until_reinstated(self):
        client = APIClient()
        client.force_authenticate(self.moderator)
        res = client.post("/api/noumatch-admin/moderation-actions/", {
            "user_id": self.member.id,
            "action_type": "temporary_suspension",
            "reason": "Spam wave",
            "duration_hours": 2,
            "evidence_ref": "report:9",
            "confirmation": True,
        }, format="json")
        self.assertEqual(res.status_code, 201)

        anon = APIClient()
        login_res = anon.post("/api/users/login/", {"email": self.member.email, "password": "test-pass-1234"}, format="json")
        self.assertEqual(login_res.status_code, 403)
        self.assertEqual(login_res.data["code"], "account_restricted")

        member_client = APIClient()
        member_client.force_authenticate(self.member)
        discovery_res = member_client.get("/api/users/profiles/")
        self.assertEqual(discovery_res.status_code, 403)

        client.post("/api/noumatch-admin/moderation-actions/", {
            "user_id": self.member.id,
            "action_type": "reinstatement",
            "reason": "Appeal accepted",
            "evidence_ref": "appeal:9",
            "confirmation": True,
        }, format="json")
        login_after = anon.post("/api/users/login/", {"email": self.member.email, "password": "test-pass-1234"}, format="json")
        self.assertEqual(login_after.status_code, 200)


class MemberAndSafetyQueueTests(TestCase):
    def setUp(self):
        self.app_user = make_user("reported@example.com", is_verified=True)
        self.reporter = make_user("reporter@example.com", is_verified=True)
        self.moderator = make_staff("mod2@example.com", role="moderator")
        self.report = Report.objects.create(reporter=self.reporter, reported_user=self.app_user, reason="harassment", description="bad behavior", status="pending")
        self.match = Match.objects.create(user1=self.reporter, user2=self.app_user)
        self.convo, _ = Conversation.objects.get_or_create(match=self.match)
        self.message = Message.objects.create(conversation=self.convo, sender=self.app_user, sender_type="user", content="private body")
        MessageFlag.objects.create(message=self.message, reason="abuse", score=90)

    def test_safety_queue_lists_items_and_assignment_is_audited(self):
        client = APIClient()
        client.force_authenticate(self.moderator)
        res = client.get("/api/noumatch-admin/safety-queue/")
        self.assertEqual(res.status_code, 200)
        types = {item["type"] for item in res.data["items"]}
        self.assertIn("report", types)
        self.assertIn("flagged_message", types)
        self.assertIn("sensitive_content", next(item for item in res.data["items"] if item["type"] == "flagged_message"))

        assign = client.post("/api/noumatch-admin/safety-queue/action/", {
            "action": "assign_case", "report_id": self.report.id, "staff_user_id": self.moderator.id,
        }, format="json")
        self.assertEqual(assign.status_code, 200)
        case = ReportCase.objects.get(id=assign.data["case_id"])
        self.assertEqual(case.report_id, self.report.id)
        self.assertTrue(AdminAuditLog.objects.filter(action="safety.case_assigned").exists())

    def test_member_detail_hides_message_bodies_by_default(self):
        client = APIClient()
        client.force_authenticate(self.moderator)
        res = client.get(f"/api/noumatch-admin/members/{self.app_user.id}/")
        self.assertEqual(res.status_code, 200)
        self.assertFalse(res.data["conversations"]["sensitive_unlocked"])
        self.assertEqual(res.data["conversations"]["messages"], [])
        self.assertEqual(res.data["counts"]["reports_received"], 1)
        self.assertTrue(any(item["type"] == "report" for item in res.data["timeline"]))

        unlocked = client.get(f"/api/noumatch-admin/members/{self.app_user.id}/?include_sensitive=1")
        self.assertTrue(unlocked.data["conversations"]["sensitive_unlocked"])
        self.assertEqual(len(unlocked.data["conversations"]["messages"]), 1)

        analyst = make_staff("analyst2@example.com", role="analyst")
        analyst_client = APIClient()
        analyst_client.force_authenticate(analyst)
        analyst_res = analyst_client.get(f"/api/noumatch-admin/members/{self.app_user.id}/?include_sensitive=1")
        self.assertFalse(analyst_res.data["conversations"]["sensitive_unlocked"])
        self.assertEqual(analyst_res.data["conversations"]["messages"], [])
