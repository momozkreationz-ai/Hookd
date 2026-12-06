# Hookd Upload Intelligence extension

This is the initial WXT + React browser-extension scaffold.

## Current behavior
- Runs a passive content script only on YouTube Studio URLs.
- The content script does not inspect page content, use undocumented Studio endpoints, or automate publishing.
- The popup lets a creator explicitly select a local video, review its metadata and grant consent.
- The current prototype stores only a local draft record in extension storage. It does not upload or analyze video bytes.

## Local development
```bash
pnpm install
pnpm --filter @hookd/extension dev
```

The API connection, authenticated workspace selection, private object-storage upload and analysis-worker handoff are subsequent implementation steps.
