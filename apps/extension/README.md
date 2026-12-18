# Hookd Creator Intelligence extension

The Chrome extension is a lightweight companion to Hookd's YouTube-first creator intelligence platform. It uses the same authenticated, workspace-scoped intelligence API as the web dashboard.

## Build

Set `HOOKD_API_ORIGIN` to the API origin and build:

```bash
HOOKD_API_ORIGIN=https://your-api.example.com pnpm --filter @hookd/extension build
```

The default API origin is `http://localhost:3000`. The configured origin is embedded in the extension and added as a narrowly scoped host permission.

For a production Chrome installation, add the exact `chrome-extension://<extension-id>` origin to the API's `CORS_ORIGINS` environment variable. Keep the web-app origin in that comma-separated list. Rebuild/reload the extension after changing its API origin.

## Current workflow

1. Sign in with an existing Hookd account. Multi-Factor Authentication (MFA) challenges and first-time setup use the same API flow as the dashboard.
2. Choose a workspace where the account has access.
3. Build an idea-to-niche creator strategy from interests, skills, intended audience and goals. A connected YouTube channel is optional.
4. Explore cached public YouTube topic opportunities, optionally filtered by a topic or niche. This works without a connected channel and does not start research jobs or make additional YouTube requests.
5. Review evidence coverage, sampled public creators and public video examples. Priority scores are research heuristics, not demand estimates or growth forecasts.

The access token is stored in `chrome.storage.session`, not persistent local storage, and is cleared when the browser session ends or the user signs out. The extension does not store passwords or copy refresh cookies into extension storage.

## Privacy and platform boundaries

- The extension does not upload, download, inspect or store video files.
- It does not scrape YouTube Studio pages, inspect Studio DOM content, call undocumented endpoints, or automate publishing.
- The YouTube Studio content script is deliberately passive; the popup uses Hookd's authenticated API.
- Public opportunity exploration reads existing, unexpired workspace-cached research only. It does not call YouTube or create usage-metered research jobs.
- Private channel analytics remain unavailable until the workspace owner connects and authorizes a YouTube channel.
- TikTok and Instagram are not enabled for this YouTube-first release.
- Configure the API's CORS allowlist with the exact extension origin; never use a wildcard in production.
