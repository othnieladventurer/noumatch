from django.conf import settings
from django.core.management.base import BaseCommand

from admin_dashboard.services.mobile_events import build_daily_rollups, prune_events


class Command(BaseCommand):
    help = "Build Haiti-day mobile event rollups and enforce the mobile event retention policy."

    def add_arguments(self, parser):
        parser.add_argument("--days", type=int, default=2, help="How many recent days to roll up.")
        parser.add_argument(
            "--retention-days",
            type=int,
            default=getattr(settings, "MOBILE_EVENT_RETENTION_DAYS", 90),
            help="Delete raw events older than this many days. Use 0 to keep raw events.",
        )

    def handle(self, *args, **options):
        written = build_daily_rollups(options["days"])
        deleted = prune_events(options["retention_days"])
        self.stdout.write(self.style.SUCCESS(f"Rollups written: {written}. Raw events pruned: {deleted}."))
