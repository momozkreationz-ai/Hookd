# Hookd Mobile

Flutter companion for the Hookd creator intelligence platform.

## Setup

Install Flutter 3.35.4 or newer and use JDK 17 for Android builds. Generate the native runners once, then run:

```sh
cd apps/mobile
flutter create --platforms=android,ios --project-name hookd_mobile .
flutter pub get
flutter run --dart-define=HOOKD_API_BASE_URL=https://your-hookd-api.example/api/v1
```

For an Android emulator against a local API, the default API URL is `http://10.0.2.2:3000/api`. Physical devices must use a reachable HTTPS API URL.

## Included in this foundation

- Email/password sign-in, MFA challenge verification, and required MFA enrollment.
- Secure access-token storage and an HTTP-only refresh-cookie jar.
- Workspace selection from the authenticated session.
- Workspace-scoped platform connection status, connected accounts, and normalized media.
- Growth summaries, YouTube audience insights, and permission-gated estimated earnings with 7/30/90-day windows and UGX/USD/EUR/GBP reporting currency.
- Explicit unavailable metric states; missing values are never shown as zero.
- Logout and session refresh.

The app uses the existing Hookd API and workspace authorization model. It does not embed provider secrets or bypass MFA/roles. Provider OAuth connection management remains server-owned; external app approval and credentials are still required for live TikTok/Instagram accounts.
