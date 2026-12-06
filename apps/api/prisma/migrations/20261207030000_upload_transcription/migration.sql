CREATE TYPE "UploadTranscriptionStatus" AS ENUM ('NOT_STARTED', 'SUCCEEDED', 'SKIPPED', 'FAILED');

ALTER TABLE "upload_analyses"
  ADD COLUMN "transcript_text" TEXT,
  ADD COLUMN "transcription_status" "UploadTranscriptionStatus" NOT NULL DEFAULT 'NOT_STARTED';
