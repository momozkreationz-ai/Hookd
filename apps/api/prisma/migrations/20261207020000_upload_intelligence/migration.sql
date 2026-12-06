CREATE TYPE "UploadAnalysisStatus" AS ENUM ('DRAFT', 'READY', 'QUEUED', 'ANALYZING', 'COMPLETED', 'FAILED', 'CANCELLED');
CREATE TYPE "UploadFindingConfidence" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

CREATE TABLE "upload_analyses" (
  "id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "status" "UploadAnalysisStatus" NOT NULL DEFAULT 'DRAFT',
  "title" VARCHAR(200) NOT NULL,
  "description" TEXT,
  "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "file_name" VARCHAR(255) NOT NULL,
  "mime_type" VARCHAR(100) NOT NULL,
  "file_size_bytes" BIGINT NOT NULL,
  "duration_seconds" INTEGER,
  "consent_at" TIMESTAMPTZ(6) NOT NULL,
  "asset_storage_key" VARCHAR(512),
  "asset_expires_at" TIMESTAMPTZ(6),
  "uploaded_at" TIMESTAMPTZ(6),
  "submitted_at" TIMESTAMPTZ(6),
  "completed_at" TIMESTAMPTZ(6),
  "failure_code" VARCHAR(80),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "upload_analyses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "upload_analyses_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "upload_analyses_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "upload_analyses_workspace_id_created_at_idx" ON "upload_analyses"("workspace_id", "created_at");
CREATE INDEX "upload_analyses_created_by_user_id_created_at_idx" ON "upload_analyses"("created_by_user_id", "created_at");
CREATE INDEX "upload_analyses_workspace_id_status_created_at_idx" ON "upload_analyses"("workspace_id", "status", "created_at");

CREATE TABLE "upload_analysis_findings" (
  "id" UUID NOT NULL,
  "analysis_id" UUID NOT NULL,
  "category" VARCHAR(60) NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "explanation" TEXT NOT NULL,
  "recommendation" TEXT NOT NULL,
  "evidence" JSONB NOT NULL DEFAULT '{}',
  "confidence" "UploadFindingConfidence" NOT NULL DEFAULT 'LOW',
  "priority" INTEGER NOT NULL DEFAULT 3,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "upload_analysis_findings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "upload_analysis_findings_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "upload_analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "upload_analysis_findings_analysis_id_priority_idx" ON "upload_analysis_findings"("analysis_id", "priority");
