CREATE TABLE "creator_research_records" (
  "id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "research_type" VARCHAR(40) NOT NULL,
  "query" VARCHAR(200) NOT NULL,
  "result" JSONB NOT NULL,
  "collected_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "creator_research_records_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "creator_research_records_workspace_id_research_type_collected_at_idx" ON "creator_research_records"("workspace_id", "research_type", "collected_at");
CREATE INDEX "creator_research_records_workspace_id_expires_at_idx" ON "creator_research_records"("workspace_id", "expires_at");
ALTER TABLE "creator_research_records" ADD CONSTRAINT "creator_research_records_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "creator_research_records" ADD CONSTRAINT "creator_research_records_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
