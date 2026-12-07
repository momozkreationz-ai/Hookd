CREATE TYPE "UploadAiAnalysisStatus" AS ENUM ('NOT_REQUESTED', 'SKIPPED', 'SUCCEEDED', 'FAILED', 'BUDGET_EXCEEDED');

ALTER TABLE "upload_analyses"
  ADD COLUMN "ai_consent_at" TIMESTAMPTZ(6),
  ADD COLUMN "ai_analysis_status" "UploadAiAnalysisStatus" NOT NULL DEFAULT 'NOT_REQUESTED',
  ADD COLUMN "ai_provider" VARCHAR(40),
  ADD COLUMN "ai_model" VARCHAR(120),
  ADD COLUMN "ai_prompt_version" VARCHAR(40),
  ADD COLUMN "ai_input_tokens" INTEGER,
  ADD COLUMN "ai_output_tokens" INTEGER,
  ADD COLUMN "ai_estimated_cost_usd" DECIMAL(12,8),
  ADD COLUMN "ai_analyzed_at" TIMESTAMPTZ(6);
