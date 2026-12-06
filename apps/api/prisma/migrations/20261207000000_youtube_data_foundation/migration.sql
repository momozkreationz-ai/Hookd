CREATE TYPE "YouTubeSyncStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED');
CREATE TABLE "youtube_oauth_states" (
  "id" UUID NOT NULL, "state_hash" VARCHAR(64) NOT NULL, "user_id" UUID NOT NULL, "workspace_id" UUID NOT NULL,
  "expires_at" TIMESTAMPTZ(6) NOT NULL, "consumed_at" TIMESTAMPTZ(6), "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "youtube_oauth_states_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "youtube_oauth_states_state_hash_key" ON "youtube_oauth_states"("state_hash");
CREATE INDEX "youtube_oauth_states_user_id_expires_at_idx" ON "youtube_oauth_states"("user_id","expires_at");
CREATE INDEX "youtube_oauth_states_workspace_id_created_at_idx" ON "youtube_oauth_states"("workspace_id","created_at");
ALTER TABLE "youtube_oauth_states" ADD CONSTRAINT "youtube_oauth_states_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "youtube_oauth_states" ADD CONSTRAINT "youtube_oauth_states_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "youtube_credentials" (
  "id" UUID NOT NULL, "workspace_id" UUID NOT NULL, "connected_by_user_id" UUID NOT NULL, "google_account_email" VARCHAR(320),
  "access_token_encrypted" TEXT NOT NULL, "refresh_token_encrypted" TEXT NOT NULL, "access_token_expires_at" TIMESTAMPTZ(6),
  "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], "revoked_at" TIMESTAMPTZ(6), "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(6) NOT NULL, CONSTRAINT "youtube_credentials_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "youtube_credentials_workspace_id_key" ON "youtube_credentials"("workspace_id");
CREATE INDEX "youtube_credentials_connected_by_user_id_idx" ON "youtube_credentials"("connected_by_user_id");
ALTER TABLE "youtube_credentials" ADD CONSTRAINT "youtube_credentials_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "youtube_credentials" ADD CONSTRAINT "youtube_credentials_connected_by_user_id_fkey" FOREIGN KEY ("connected_by_user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "youtube_channels" (
  "id" UUID NOT NULL, "workspace_id" UUID NOT NULL, "credential_id" UUID NOT NULL, "platform_id" VARCHAR(64) NOT NULL, "title" VARCHAR(255) NOT NULL,
  "description" TEXT, "custom_url" VARCHAR(255), "thumbnail_url" TEXT, "country" VARCHAR(8), "published_at" TIMESTAMPTZ(6),
  "view_count" BIGINT NOT NULL DEFAULT 0, "subscriber_count" BIGINT, "video_count" BIGINT NOT NULL DEFAULT 0, "hidden_subscriber_count" BOOLEAN NOT NULL DEFAULT false,
  "last_synced_at" TIMESTAMPTZ(6), "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "youtube_channels_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "youtube_channels_workspace_id_platform_id_key" ON "youtube_channels"("workspace_id","platform_id");
CREATE INDEX "youtube_channels_workspace_id_last_synced_at_idx" ON "youtube_channels"("workspace_id","last_synced_at");
ALTER TABLE "youtube_channels" ADD CONSTRAINT "youtube_channels_credential_id_fkey" FOREIGN KEY ("credential_id") REFERENCES "youtube_credentials"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "youtube_channels" ADD CONSTRAINT "youtube_channels_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "youtube_channel_snapshots" (
  "id" UUID NOT NULL, "channel_id" UUID NOT NULL, "captured_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "view_count" BIGINT NOT NULL, "subscriber_count" BIGINT, "video_count" BIGINT NOT NULL, "hidden_subscriber_count" BOOLEAN NOT NULL,
  CONSTRAINT "youtube_channel_snapshots_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "youtube_channel_snapshots_channel_id_captured_at_idx" ON "youtube_channel_snapshots"("channel_id","captured_at");
ALTER TABLE "youtube_channel_snapshots" ADD CONSTRAINT "youtube_channel_snapshots_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "youtube_channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "youtube_videos" (
  "id" UUID NOT NULL, "channel_id" UUID NOT NULL, "platform_id" VARCHAR(32) NOT NULL, "title" TEXT NOT NULL, "description" TEXT,
  "published_at" TIMESTAMPTZ(6), "duration_seconds" INTEGER, "thumbnail_url" TEXT, "category_id" VARCHAR(16), "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "privacy_status" VARCHAR(24), "last_synced_at" TIMESTAMPTZ(6), "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMPTZ(6) NOT NULL,
  CONSTRAINT "youtube_videos_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "youtube_videos_platform_id_key" ON "youtube_videos"("platform_id");
CREATE INDEX "youtube_videos_channel_id_published_at_idx" ON "youtube_videos"("channel_id","published_at");
ALTER TABLE "youtube_videos" ADD CONSTRAINT "youtube_videos_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "youtube_channels"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "youtube_video_snapshots" (
  "id" UUID NOT NULL, "video_id" UUID NOT NULL, "captured_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "view_count" BIGINT NOT NULL, "like_count" BIGINT, "comment_count" BIGINT,
  CONSTRAINT "youtube_video_snapshots_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "youtube_video_snapshots_video_id_captured_at_idx" ON "youtube_video_snapshots"("video_id","captured_at");
ALTER TABLE "youtube_video_snapshots" ADD CONSTRAINT "youtube_video_snapshots_video_id_fkey" FOREIGN KEY ("video_id") REFERENCES "youtube_videos"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE TABLE "youtube_sync_runs" (
  "id" UUID NOT NULL, "workspace_id" UUID NOT NULL, "channel_id" UUID, "status" "YouTubeSyncStatus" NOT NULL DEFAULT 'PENDING',
  "quota_units" INTEGER NOT NULL DEFAULT 0, "videos_fetched" INTEGER NOT NULL DEFAULT 0, "error_code" VARCHAR(80),
  "started_at" TIMESTAMPTZ(6), "completed_at" TIMESTAMPTZ(6), "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "youtube_sync_runs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "youtube_sync_runs_workspace_id_created_at_idx" ON "youtube_sync_runs"("workspace_id","created_at");
CREATE INDEX "youtube_sync_runs_channel_id_created_at_idx" ON "youtube_sync_runs"("channel_id","created_at");
ALTER TABLE "youtube_sync_runs" ADD CONSTRAINT "youtube_sync_runs_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "youtube_sync_runs" ADD CONSTRAINT "youtube_sync_runs_channel_id_fkey" FOREIGN KEY ("channel_id") REFERENCES "youtube_channels"("id") ON DELETE SET NULL ON UPDATE CASCADE;