import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ProviderSession } from './entities/provider-session.entity.js';
import { LinkPreviewService } from './link-preview/link-preview.service.js';
import { BlueskyClientFactory } from './providers/bluesky/bluesky-client.js';
import { ProviderSessionsService } from './sessions/provider-sessions.service.js';
import { IntegrationsController } from './integrations.controller.js';
import { IntegrationsRegistry } from './integrations.registry.js';
import { BlueskyProvider } from './providers/bluesky/bluesky.provider.js';
import { DiscordProvider } from './providers/discord/discord.provider.js';
import { MastodonProvider } from './providers/mastodon/mastodon.provider.js';
import { TelegramProvider } from './providers/telegram/telegram.provider.js';
import { TikTokApi } from './providers/tiktok/tiktok-api.js';
import { TikTokCollab } from './providers/tiktok/tiktok-collab.js';
import { TikTokMusic } from './providers/tiktok/tiktok-music.js';
import { TikTokProvider } from './providers/tiktok/tiktok.provider.js';
import { LinkedInApi } from './providers/linkedin/linkedin-api.js';
import { LinkedInPagesApi } from './providers/linkedin/linkedin-pages-api.js';
import { LinkedInPageProvider } from './providers/linkedin/linkedin-page.provider.js';
import { LinkedInProvider } from './providers/linkedin/linkedin.provider.js';
import { InstagramApi } from './providers/instagram/instagram-api.js';
import { InstagramProvider } from './providers/instagram/instagram.provider.js';
import { XApi } from './providers/x/x-api.js';
import { XMediaUploader } from './providers/x/x-media.js';
import { XProvider } from './providers/x/x.provider.js';
import { YouTubeApi } from './providers/youtube/youtube-api.js';
import { YouTubeUploader } from './providers/youtube/youtube-upload.js';
import { YouTubeProvider } from './providers/youtube/youtube.provider.js';

@Module({
  imports: [TypeOrmModule.forFeature([ProviderSession])],
  controllers: [IntegrationsController],
  providers: [
    ProviderSessionsService,
    LinkPreviewService,
    BlueskyClientFactory,
    BlueskyProvider,
    MastodonProvider,
    TelegramProvider,
    DiscordProvider,
    TikTokApi,
    TikTokCollab,
    TikTokMusic,
    TikTokProvider,
    XApi,
    XMediaUploader,
    XProvider,
    LinkedInApi,
    LinkedInProvider,
    LinkedInPagesApi,
    LinkedInPageProvider,
    InstagramApi,
    InstagramProvider,
    YouTubeApi,
    YouTubeUploader,
    YouTubeProvider,
    IntegrationsRegistry,
  ],
  exports: [
    IntegrationsRegistry,
    TikTokApi,
    TikTokCollab,
    TikTokMusic,
    TikTokProvider,
    YouTubeApi,
  ],
})
export class IntegrationsModule {}
