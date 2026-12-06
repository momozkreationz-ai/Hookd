DROP INDEX "youtube_videos_platform_id_key";
CREATE UNIQUE INDEX "youtube_videos_channel_id_platform_id_key" ON "youtube_videos"("channel_id", "platform_id");
