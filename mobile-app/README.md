# Campus CMS Mobile Companion (Android & iOS)

This folder packages the Campus CMS PWA (`complaint-management-frontend/dist`) into native Android and iOS builds via Capacitor.

## Build Native Android APK / iOS App

```bash
cd mobile-app
npm install
npx cap add android
npx cap add ios
npm run sync
```

- Open **Android Studio**: `npm run android`
- Open **Xcode (macOS)**: `npm run ios`
- Set `VITE_API_URL` in `complaint-management-frontend/.env` before `npm run sync` so mobile builds point to your hosted HTTPS Campus CMS API server.
