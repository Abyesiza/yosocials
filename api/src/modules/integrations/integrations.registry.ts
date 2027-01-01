import { BadRequestException, Injectable } from '@nestjs/common';
import { Platform } from '../../common/enums/platform.enum.js';
import type { PlatformProvider } from './interfaces/platform-provider.interface.js';
import { BlueskyProvider } from './providers/bluesky/bluesky.provider.js';
import { DiscordProvider } from './providers/discord/discord.provider.js';
import { MastodonProvider } from './providers/mastodon/mastodon.provider.js';
import { TelegramProvider } from './providers/telegram/telegram.provider.js';
import { TikTokProvider } from './providers/tiktok/tiktok.provider.js';
import { LinkedInProvider } from './providers/linkedin/linkedin.provider.js';
import { LinkedInPageProvider } from './providers/linkedin/linkedin-page.provider.js';
import { InstagramProvider } from './providers/instagram/instagram.provider.js';
import { XProvider } from './providers/x/x.provider.js';
import { YouTubeProvider } from './providers/youtube/youtube.provider.js';

/** Looks up the provider for a platform. The single place providers are listed. */
@Injectable()
export class IntegrationsRegistry {
  private readonly providers: ReadonlyMap<Platform, PlatformProvider>;

  constructor(
    bluesky: BlueskyProvider,
    mastodon: MastodonProvider,
    telegram: TelegramProvider,
    discord: DiscordProvider,
    tiktok: TikTokProvider,
    x: XProvider,
    linkedin: LinkedInProvider,
    linkedinPage: LinkedInPageProvider,
    instagram: InstagramProvider,
    youtube: YouTubeProvider,
  ) {
    const list: PlatformProvider[] = [
      bluesky,
      mastodon,
      telegram,
      discord,
      tiktok,
      x,
      linkedin,
      linkedinPage,
      instagram,
      youtube,
    ];
    this.providers = new Map(list.map((p) => [p.platform, p]));

    const missing = Object.values(Platform).filter(
      (p) => !this.providers.has(p),
    );
    if (missing.length > 0) {
      throw new Error(`No provider registered for: ${missing.join(', ')}`);
    }
  }

  get(platform: Platform): PlatformProvider {
    const provider = this.providers.get(platform);
    if (!provider) {
      throw new BadRequestException(
        `Aby Socials doesn’t support ${platform} yet.`,
      );
    }
    return provider;
  }

  list(): PlatformProvider[] {
    return [...this.providers.values()];
  }
}
