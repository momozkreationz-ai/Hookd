# Legacy private video storage — not part of the product

> **Status: retired from the YouTube-first release.** Hookd does not accept creator video uploads, download public competitor videos, store video files, or persist extracted audio/video frames. Do not create an object-storage bucket or configure object-storage credentials for Hookd.

This document is retained only as historical engineering context for the former upload-analysis experiment. The upload API is disabled by an API guard, the worker entry point explicitly disables upload processing, and the web/extension upload workflows have been removed from the active experience.

## Historical implementation

The former experiment used S3-compatible storage, short-lived signed upload URLs, multipart transfers, a video-processing worker, temporary local processing files, and retention cleanup. These components are not required by the YouTube-first product and must not be enabled as part of normal development or deployment.

## Current data model policy

The database may continue to contain historical upload-analysis tables and migrations during the transition. They are retained to avoid destructive schema changes and accidental loss of existing records. No new upload analyses should be created. A later cleanup migration may remove unused tables only after a reviewed backup, dependency audit, and explicit data-retention decision.

## Supported media references

Hookd may store provider-supplied thumbnail URLs, public video IDs, titles, descriptions, publication timestamps, and permitted metrics as metadata. It must not copy the image/video bytes or treat a URL reference as permission to download the underlying media.
