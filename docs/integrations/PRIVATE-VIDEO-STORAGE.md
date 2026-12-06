# Private video storage

Hookd uses an S3-compatible private bucket for creator-authorized upload-analysis assets. Cloudflare R2 is the recommended initial provider, but any compatible service can be configured.

## API environment
Set these variables on the API service:
- `OBJECT_STORAGE_ENDPOINT`: provider S3 endpoint (for R2, the account's S3 API endpoint)
- `OBJECT_STORAGE_REGION`: `auto` for R2
- `OBJECT_STORAGE_BUCKET`: private bucket name
- `OBJECT_STORAGE_ACCESS_KEY_ID`
- `OBJECT_STORAGE_SECRET_ACCESS_KEY`
- `UPLOAD_URL_TTL_SECONDS`: optional; clamped to 60–900 seconds, default 600

Never expose storage credentials to the browser extension or web client.

## Browser upload flow
1. Create an analysis draft through the authenticated API, with explicit consent.
2. Request a signed PUT URL from `POST /api/v1/upload-intelligence/workspaces/:workspaceId/analyses/:analysisId/upload-url`.
3. PUT the selected file bytes directly to the returned URL using the returned `Content-Type` header.
4. Call `POST /api/v1/upload-intelligence/workspaces/:workspaceId/analyses/:analysisId/complete-upload`.
5. The API verifies object existence, content type and exact content length using server-side object metadata.

Signed URLs are short-lived and scoped to one generated object key. The object key is never client-selected. Storage remains private; do not enable public bucket access.

## Required bucket CORS
Configure the bucket to allow browser PUT requests from the deployed Hookd web app and approved extension origins, with the `Content-Type` request header. Expose no storage credentials. Do not use a wildcard origin in production.

## Retention and processing status
The current implementation verifies the uploaded object and records its storage key. The object remains private. Automated expiry/deletion, malware/media validation, asynchronous worker processing and generated recommendations are not yet implemented. Do not treat an upload as analyzed merely because it is verified.
