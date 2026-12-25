"""Give every seeded woman a second profile photo.

The 25 demo women created by ``seed_women`` only had a main portrait, so the
mobile profile page showed a single image. ``seed_gallery/second_XX.jpg`` holds
a matching second portrait (same woman, different scene) for each of them.

Best-effort: a missing file or a storage error must never block a deployment.
Existing gallery photos are left alone, which makes this safe to re-run.
"""
from pathlib import Path

from django.conf import settings
from django.core.files.base import ContentFile
from django.db import migrations

SEED_EMAIL = "femme%d@seed.noumatch.local"
PHOTO_COUNT = 25


def add_second_photos(apps, schema_editor):
    User = apps.get_model("users", "User")
    UserPhoto = apps.get_model("users", "UserPhoto")
    folder = Path(settings.BASE_DIR) / "seed_gallery"

    for index in range(1, PHOTO_COUNT + 1):
        source = folder / ("second_%02d.jpg" % index)
        if not source.is_file():
            continue

        user = User.objects.filter(email=SEED_EMAIL % index).first()
        if user is None or not user.profile_photo:
            continue
        if UserPhoto.objects.filter(user_id=user.pk).exists():
            continue

        try:
            photo = UserPhoto(user_id=user.pk)
            with source.open("rb") as handle:
                photo.image.save(
                    "seed_gallery_%02d.jpg" % index,
                    ContentFile(handle.read()),
                    save=True,
                )
        except Exception:
            # Demo content: never fail the deploy over one photo.
            continue


class Migration(migrations.Migration):
    dependencies = [
        ("users", "0025_user_profile_prompts"),
    ]

    operations = [
        migrations.RunPython(add_second_photos, migrations.RunPython.noop),
    ]
