// The latest CinemanaTVRN (Android TV) release the app itself can offer as an in-app update - the
// app's own Settings screen calls GET /app/version (see appUpdate.controller.ts) and compares
// versionCode against its own build. Bumped BY HAND alongside android/app/build.gradle's
// versionCode/versionName in the CinemanaTVRN repo (a separate repo from this one) every time a
// new release APK is built - and the built file itself must be copied into ./release-assets,
// replacing LATEST_APK_FILENAME, before this backend is redeployed. Forgetting either half (the
// numbers here, or the file in release-assets) means the check offers a build nobody can actually
// download, or never offers one that's already sitting there.
export const LATEST_VERSION_CODE = 227;
export const LATEST_VERSION_NAME = '1.25.67-silent-skip';
export const LATEST_APK_FILENAME = 'ctv-plus-latest.apk';
// Set (non-empty) to hand the app this URL instead of this backend's own /downloads/<filename> -
// Cloud Run's *.run.app domain turned out unreachable from at least one real user's network (a
// plain browser failed on that exact URL too, not just this app's own downloader, while the same
// URL worked fine elsewhere - a shared-hostname domain block, not anything wrong with the file or
// the download code). The CinemanaTVRN repo's own releases/ folder on GitHub - a differently
// hosted, CDN-backed (Fastly) domain far less likely to be caught by the same block - is what
// this currently points at. Update BOTH this and the copy under CinemanaTVRN/releases/ on every
// release if staying on GitHub hosting; clear it to fall back to this backend's own
// release-assets/ + /downloads/ path instead.
export const LATEST_APK_EXTERNAL_URL =
  'https://raw.githubusercontent.com/zaidmurad12/ctvplus/main/releases/ctv-plus-latest.apk';
export const LATEST_NOTES_AR =
  'المشاهدة العائلية: يتخطى التطبيق تلقائياً المشاهد غير اللائقة التي يحددها سينمانا وسي (من الإعدادات، وزر المقص داخل المشغل لإيقافه للعمل الحالي). وزر جديد لتخطي المقدمة، وعلامة مقص في صفحة العمل الذي يحتوي على فلتر عائلي.';
export const LATEST_NOTES_EN =
  'Family viewing: the app automatically skips the inappropriate scenes marked by Cinemana and CEE (in Settings, with a scissors button in the player to turn it off for the current title). New skip-intro button, and a scissors badge on titles that have a family filter.';
