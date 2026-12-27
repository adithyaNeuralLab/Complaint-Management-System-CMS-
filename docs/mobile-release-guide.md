# Mobile App Build, Signing & App Store Release Guide (v4.14.0)

This guide covers building signed Android **AAB** and iOS **IPA** releases from `mobile-app/` using Capacitor 6, Fastlane, and GitHub Actions (`.github/workflows/mobile-release.yml`).

---

## 1. Prerequisites & Native Plugin Setup

1. Install Node.js 22, JDK 21 (Android), Ruby 3.3 + Bundler/Fastlane, and Xcode 16+ (macOS for iOS).
2. Configure `complaint-management-frontend/.env`:
   ```bash
   VITE_API_URL=https://cms.campus.edu
   ```
3. Initialize native platforms and sync the production web bundle:
   ```bash
   cd mobile-app
   npm install
   npx cap add android
   npx cap add ios
   npm run sync
   ```

---

## 2. Native Push Notifications (FCM & APNs)

- **Android (FCM)**: Download `google-services.json` from Firebase Console for package `edu.campus.cms` and place it at `mobile-app/android/app/google-services.json`. Set `FCM_SERVER_KEY` (or Firebase Admin service account) in backend env.
- **iOS (APNs)**: Enable **Push Notifications** and **Background Modes → Remote notifications** in Xcode Capabilities, create an APNs Auth Key (`.p8`), and set `APNS_KEY_ID`, `APNS_TEAM_ID`, and `APPLE_TEAM_ID` in backend env.
- **Department Topics**: Devices register tokens via `POST /api/mobile/push/register` and subscribe/unsubscribe department topics via `PUT /api/mobile/push/topics`.

---

## 3. Deep Links, Universal Links & Quick Actions

- **Android App Links**: Backend serves `GET /.well-known/assetlinks.json` using `ANDROID_SHA256_CERT_FINGERPRINT`. Add an `<intent-filter android:autoVerify="true">` for `https://cms.campus.edu` and custom scheme `campus-cms://` in `AndroidManifest.xml`.
- **iOS Universal Links**: Backend serves `GET /.well-known/apple-app-site-association` using `APPLE_TEAM_ID`. Add `applinks:cms.campus.edu` under Associated Domains in Xcode.
- **PWA Shortcuts & Share Target**: Declared in `complaint-management-frontend/public/manifest.webmanifest` (`/?action=sos`, `/?action=new-complaint`, `/?action=share`).

---

## 4. Fastlane & GitHub Actions Signed Builds (AAB / IPA)

### Required GitHub Repository Secrets
| Platform | Secrets |
| :--- | :--- |
| **Android** | `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`, `GOOGLE_PLAY_JSON_KEY_PATH` |
| **iOS** | `APPLE_TEAM_ID`, `APP_STORE_CONNECT_TEAM_ID`, `MATCH_PASSWORD`, `MATCH_GIT_BASIC_AUTHORIZATION` |

### Local Fastlane Commands
```bash
cd mobile-app
fastlane android build_aab     # Produces signed app-release.aab
fastlane android beta          # Uploads AAB to Google Play Internal Testing
fastlane ios build_ipa         # Produces signed Campus-CMS.ipa
fastlane ios beta              # Uploads IPA to Apple TestFlight
```

### Trigger CI Release Workflow
- Push a `mobile-v4.14.0` tag or run **Actions → Mobile Signed Release (Android AAB & iOS IPA) → Run workflow** with your target `track` and `api_url`.

---

## 5. App Store & Google Play Listing Checklist

- [ ] **App Identity**: Name (`Campus CMS`), Bundle/Package ID (`edu.campus.cms`), Version `4.14.0` (`versionCode` incremented for every Play upload).
- [ ] **Privacy Policy & Data Safety**: Public HTTPS Privacy Policy URL covering India DPDP Act 2023 / GDPR export & erasure rights; declare Location (optional, explicit consent for SOS/geofence), Camera/Photos (complaint evidence), and Device IDs (push notifications).
- [ ] **Permission Rationales (`Info.plist` & `AndroidManifest.xml`)**:
  - `NSCameraUsageDescription`: Capture evidence photos & scan campus facility QR codes.
  - `NSLocationWhenInUseUsageDescription`: Validate campus geofence and share live SOS location with Campus Security only with explicit user consent.
  - `NSFaceIDUsageDescription`: Unlock Campus CMS with Face ID / Biometrics after auto-lock.
- [ ] **Screenshots & Graphic Assets**: 6.7" & 5.5" iOS screenshots, Android phone + 7"/10" tablet screenshots, 1024×1024 App Store icon (no alpha), 512×512 Play Store icon, 1024×500 Feature Graphic.
- [ ] **App Review Demo Account**: Provide reviewer credentials (`student@campus.edu` / `Password@123` on staging) and note that live SOS sends test beacons on staging without contacting public emergency services.
- [ ] **Content Rating & Accessibility**: Complete IARC/Apple age rating questionnaire (`4+` / `Everyone`), verify WCAG 2.1 AA contrast & VoiceOver/TalkBack labels.
