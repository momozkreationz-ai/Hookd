CREATE TABLE "saved_workspace_items" (
  "id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "item_type" VARCHAR(32) NOT NULL,
  "title" VARCHAR(240) NOT NULL,
  "url" VARCHAR(1000),
  "notes" TEXT,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "saved_workspace_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "saved_workspace_items_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "saved_workspace_items_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "saved_workspace_items_workspace_id_created_at_idx" ON "saved_workspace_items"("workspace_id","created_at");
CREATE TABLE "workspace_reports" (
  "id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "created_by_user_id" UUID NOT NULL,
  "title" VARCHAR(180) NOT NULL,
  "report" JSONB NOT NULL,
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_reports_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_reports_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "workspace_reports_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "workspace_reports_workspace_id_created_at_idx" ON "workspace_reports"("workspace_id","created_at");
CREATE TABLE "workspace_assistant_messages" (
  "id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "prompt" VARCHAR(2000) NOT NULL,
  "answer" TEXT NOT NULL,
  "model" VARCHAR(100),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "workspace_assistant_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "workspace_assistant_messages_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "workspace_assistant_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "workspace_assistant_messages_workspace_id_created_at_idx" ON "workspace_assistant_messages"("workspace_id","created_at");
CREATE INDEX "workspace_assistant_messages_user_id_created_at_idx" ON "workspace_assistant_messages"("user_id","created_at");
