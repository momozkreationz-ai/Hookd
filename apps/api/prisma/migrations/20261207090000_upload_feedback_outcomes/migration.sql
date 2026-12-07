ALTER TABLE "upload_analyses"
  ADD COLUMN "published_video_id" VARCHAR(32),
  ADD COLUMN "published_video_url" VARCHAR(500),
  ADD COLUMN "published_at" TIMESTAMPTZ(6),
  ADD COLUMN "outcome_snapshots" JSONB,
  ADD COLUMN "outcome_captured_at" TIMESTAMPTZ(6);

CREATE TABLE "upload_analysis_finding_feedback" (
  "id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "analysis_id" UUID NOT NULL,
  "finding_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "action" VARCHAR(20) NOT NULL,
  "feedback_text" VARCHAR(2000),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "upload_analysis_finding_feedback_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "upload_analysis_finding_feedback_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "upload_analysis_finding_feedback_analysis_id_fkey" FOREIGN KEY ("analysis_id") REFERENCES "upload_analyses"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "upload_analysis_finding_feedback_finding_id_fkey" FOREIGN KEY ("finding_id") REFERENCES "upload_analysis_findings"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "upload_analysis_finding_feedback_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "upload_analysis_finding_feedback_action_check" CHECK ("action" IN ('ACCEPTED', 'REJECTED', 'EDITED'))
);
CREATE UNIQUE INDEX "upload_analysis_finding_feedback_finding_id_user_id_key" ON "upload_analysis_finding_feedback"("finding_id", "user_id");
CREATE INDEX "upload_analysis_finding_feedback_workspace_id_created_at_idx" ON "upload_analysis_finding_feedback"("workspace_id", "created_at");
CREATE INDEX "upload_analysis_finding_feedback_analysis_id_created_at_idx" ON "upload_analysis_finding_feedback"("analysis_id", "created_at");
CREATE INDEX "upload_analyses_workspace_id_published_video_id_idx" ON "upload_analyses"("workspace_id", "published_video_id");
