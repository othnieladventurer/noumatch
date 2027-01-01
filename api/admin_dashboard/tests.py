from types import SimpleNamespace
from unittest.mock import Mock, patch

from django.test import SimpleTestCase

from admin_dashboard.services.email_notifications import _send_notification_email_with_template


class NotificationEmailDeliveryTests(SimpleTestCase):
    @patch("admin_dashboard.services.email_notifications._send_via_resend")
    @patch("admin_dashboard.services.email_notifications._create_log")
    def test_template_reply_to_reaches_provider(self, create_log, send_via_resend):
        template = SimpleNamespace(
            is_enabled=True,
            from_name="NouMatch",
            reply_to="support@noumatch.com",
            render_subject=lambda context: "New like",
            render_html=lambda context: "<p>New like</p>",
            render_text=lambda context: "New like",
        )
        log = SimpleNamespace(save=Mock())
        create_log.return_value = log
        send_via_resend.return_value = {"message_id": "test-id", "response": {}}

        result = _send_notification_email_with_template(
            template,
            "new_like",
            recipient_email="recipient@example.com",
        )

        self.assertIs(result, log)
        self.assertEqual(result.status, "sent")
        self.assertEqual(send_via_resend.call_args.args[-1], "support@noumatch.com")
