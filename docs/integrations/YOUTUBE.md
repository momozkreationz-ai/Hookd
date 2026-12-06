# YouTube integration

Hookd connects a workspace-owned YouTube channel using Google's documented OAuth 2.0 flow and the official YouTube Data API v3 / YouTube Analytics API.

## OAuth configuration

Set the following API environment variables:
- `GOOGLE_CLIENT_ID`
- `GOOGLE_CLIENT_SECRET`
- `GOOGLE_REDIRECT_URI` (must exactly match the redirect URI in Google Cloud Console)
- `YOUTUBE_TOKEN_ENCRYPTION_KEY` (32-byte hexadecimal key; generate with `openssl rand -hex 32`)

Enable YouTube Data API v3 and YouTube Analytics API in the Google Cloud project. Configure the OAuth consent screen and request the read-only YouTube and Analytics scopes. Production OAuth apps may require Google's verification and testing-user configuration.

## API flow

1. An authenticated workspace member with OWNER, ADMIN or EDITOR role requests `GET /api/v1/youtube/workspaces/:workspaceId/connect`.
2. Hookd returns an authorization URL. The OAuth state is random, hashed in the database, short-lived, workspace-bound, and consumed once.
3. Google redirects to `GET /api/v1/youtube/oauth/callback`; Hookd exchanges the code and stores encrypted credentials.
4. The authenticated workspace can inspect `GET /api/v1/youtube/workspaces/:workspaceId/status`, request `POST /api/v1/youtube/workspaces/:workspaceId/sync`, list imported videos, or disconnect.
5. Syncs append channel and video metric snapshots and record estimated Data API quota units.

## Security and data handling

- Access and refresh tokens are encrypted using AES-256-GCM before persistence. Keep the encryption key stable and backed up securely; losing it requires reconnecting YouTube accounts.
- OAuth state is one-time and expires after ten minutes.
- Tokens and authorization codes are never returned by Hookd API responses.
- Access is workspace-membership scoped; no workspace ID is trusted without checking membership.
- Disconnect revokes the local credential for future API calls. The user can also revoke Hookd in their Google Account security settings.
- Only read-only YouTube scopes are requested. Hookd does not publish, modify, or delete YouTube content.
- Sync currently imports the channel and up to 200 recent uploads per run to bound request volume; later background ingestion can page through older content under explicit quota controls.

## Google Cloud callback

For local development, configure `http://localhost:3000/api/v1/youtube/oauth/callback` as an authorized redirect URI. For production, use the deployed API HTTPS callback exactly as configured in `GOOGLE_REDIRECT_URI`.
