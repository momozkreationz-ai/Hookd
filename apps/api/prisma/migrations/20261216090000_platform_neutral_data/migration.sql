CREATE TYPE "CreatorPlatform" AS ENUM ('YOUTUBE', 'TIKTOK', 'INSTAGRAM');

CREATE TABLE "platform_oauth_states" (
  "id" UUID NOT NULL,
  "state_hash" VARCHAR(64) NOT NULL,
  "platform" "CreatorPlatform" NOT NULL,
  "user_id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "redirect_uri" TEXT,
  "code_verifier_encrypted" TEXT,
  "expires_at" TIMESTAMPTZ(6) NOT NULL,
  "consumed_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "platform_oauth_states_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "platform_oauth_states_state_hash_key" ON "platform_oauth_states"("state_hash");
CREATE INDEX "platform_oauth_states_user_id_expires_at_idx" ON "platform_oauth_states"("user_id","expires_at");
CREATE INDEX "platform_oauth_states_workspace_id_platform_created_at_idx" ON "platform_oauth_states"("workspace_id","platform","created_at");
ALTER TABLE "platform_oauth_states" ADD CONSTRAINT "platform_oauth_states_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "platform_oauth_states" ADD CONSTRAINT "platform_oauth_states_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "platform_accounts" (
  "id" UUID NOT NULL,
  "workspace_id" UUID NOT NULL,
  "connected_by_user_id" UUID NOT NULL,
  "platform" "CreatorPlatform" NOT NULL,
  "external_account_id" VARCHAR(160) NOT NULL,
  "display_name" VARCHAR(255),
  "username" VARCHAR(255),
  "profile_image_url" TEXT,
  "access_token_encrypted" TEXT NOT NULL,
  "refresh_token_encrypted" TEXT,
  "access_token_expires_at" TIMESTAMPTZ(6),
  "refresh_token_expires_at" TIMESTAMPTZ(6),
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "revoked_at" TIMESTAMPTZ(6),
  "last_synced_at" TIMESTAMPTZ(6),
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "platform_accounts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "platform_accounts_workspace_platform_external_account_key" ON "platform_accounts"("workspace_id","platform","external_account_id");
CREATE INDEX "platform_accounts_workspace_platform_revoked_at_idx" ON "platform_accounts"("workspace_id","platform","revoked_at");
CREATE INDEX "platform_accounts_connected_by_user_id_created_at_idx" ON "platform_accounts"("connected_by_user_id","created_at");
ALTER TABLE "platform_accounts" ADD CONSTRAINT "platform_accounts_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "platform_accounts" ADD CONSTRAINT "platform_accounts_connected_by_user_id_fkey" FOREIGN KEY ("connected_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "platform_media_items" (
  "id" UUID NOT NULL,
  "account_id" UUID NOT NULL,
  "external_media_id" VARCHAR(180) NOT NULL,
  "title" TEXT,
  "caption" TEXT,
  "media_type" VARCHAR(80),
  "permalink" TEXT,
  "thumbnail_url" TEXT,
  "published_at" TIMESTAMPTZ(6),
  "source_updated_at" TIMESTAMPTZ(6),
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "platform_media_items_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "platform_media_items_account_external_media_key" ON "platform_media_items"("account_id","external_media_id");
CREATE INDEX "platform_media_items_account_id_published_at_idx" ON "platform_media_items"("account_id","published_at");
ALTER TABLE "platform_media_items" ADD CONSTRAINT "platform_media_items_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "platform_accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "platform_metric_snapshots" (
  "id" UUID NOT NULL,
  "media_item_id" UUID NOT NULL,
  "captured_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "source" "CreatorPlatform" NOT NULL,
  "source_version" VARCHAR(80),
  "metrics" JSONB NOT NULL,
  "available_metrics" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "missing_metrics" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "confidence" VARCHAR(24),
  CONSTRAINT "platform_metric_snapshots_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "platform_metric_snapshots_media_item_id_captured_at_idx" ON "platform_metric_snapshots"("media_item_id","captured_at");
ALTER TABLE "platform_metric_snapshots" ADD CONSTRAINT "platform_metric_snapshots_media_item_id_fkey" FOREIGN KEY ("media_item_id") REFERENCES "platform_media_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;
