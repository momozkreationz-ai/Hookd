ALTER TABLE "upload_analyses"
  ADD COLUMN "derived_assets_expires_at" TIMESTAMPTZ(6);

CREATE INDEX "upload_analyses_asset_retention_idx"
  ON "upload_analyses" ("status", "asset_expires_at")
  WHERE "asset_storage_key" IS NOT NULL;

CREATE INDEX "upload_analyses_derived_retention_idx"
  ON "upload_analyses" ("derived_assets_expires_at")
  WHERE "visual_frames" IS NOT NULL;
