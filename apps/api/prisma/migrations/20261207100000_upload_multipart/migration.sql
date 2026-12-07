ALTER TABLE "upload_analyses"
  ADD COLUMN "multipart_upload_id" VARCHAR(512),
  ADD COLUMN "multipart_part_size_bytes" INTEGER;

CREATE INDEX "upload_analyses_status_outcome_captured_at_idx"
  ON "upload_analyses"("status", "outcome_captured_at");
