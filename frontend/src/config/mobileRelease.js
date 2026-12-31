// Single source of truth for the Android APK offered on the website.
// Bump APP_VERSION together with mobile/app.json; the release workflow uploads
// the new file to R2 as apk/noumatch-<APP_VERSION>.apk.
export const APP_VERSION = "1.0.2";
export const APP_RELEASE_DATE = "31 décembre 2026";
export const APP_MIN_ANDROID = "Android 7.0 et plus";
export const ANDROID_RELEASE_SIZE_HINT = "APK direct · environ 50 Mo";
export const APK_FILE_NAME = `noumatch-${APP_VERSION}.apk`;
export const APK_URL = `https://pub-f295fc58652941d39fac452267c8a59c.r2.dev/apk/${APK_FILE_NAME}`;
export const APP_RELEASE_NOTES =
  "Cette mise à jour ajoute le suivi de compte côté mobile, les écrans de profil à corriger et des corrections de stabilité.";
