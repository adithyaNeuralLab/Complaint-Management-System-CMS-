# Campus CMS Mobile Companion (Android & iOS — v4.14.0)

Packages the Offline-First Campus CMS PWA (`complaint-management-frontend/dist`) into native Android and iOS apps via **Capacitor 6** with:
- **Native Push Notifications** (FCM Android + APNs iOS) & department topic subscriptions (`/api/mobile/push/register`)
- **Biometric Unlock & Keychain/Keystore Secure Storage** + inactivity auto-lock
- **Native Camera/Gallery Capture with On-Device Compression**, **GPS Campus Geofence Validation**, and **Facility QR Scanner**
- **Offline-First Dexie IndexedDB Queue** with Background Sync, exponential backoff retries & Last-Write-Wins / Manual Merge conflict resolution
- **Deep Links / Universal Links** (`campus-cms://ticket/C001`, `https://cms.campus.edu/ticket/C001`), **Share-Sheet "Report to CMS"**, and **Quick Actions** (SOS, New Complaint)
- **One-Tap SOS Widget + Shake-to-SOS + Explicit-Consent Live GPS Sharing**

## Quick Build Commands

```bash
cd mobile-app
npm install
npx cap add android
npx cap add ios
npm run sync

# Open native IDEs
npm run android
npm run ios

# Signed release bundles via Fastlane
npm run android:aab
npm run ios:ipa
```

For full Firebase/APNs setup, Fastlane lanes, GitHub Actions signed builds (`.github/workflows/mobile-release.yml`), and the App Store / Google Play listing checklist, see [docs/mobile-release-guide.md](../docs/mobile-release-guide.md).
