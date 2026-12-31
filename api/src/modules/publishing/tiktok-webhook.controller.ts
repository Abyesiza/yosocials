import {
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  type RawBodyRequest,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { Public } from '@nestjs/authentication';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request } from 'express';
import { Platform } from '../../common/enums/platform.enum.js';
import { AccountsService } from '../accounts/accounts.service.js';
import { TikTokApi } from '../integrations/providers/tiktok/tiktok-api.js';
import type { TikTokWebhook } from '../integrations/providers/tiktok/tiktok.types.js';
import { PublishingService } from './publishing.service.js';

interface PublishEventContent {
  publish_id?: string;
  post_id?: string | number;
}

/**
 * TikTok's webhook callback (set it on the app as
 * https://<api host>/api/webhooks/tiktok). Post status events settle
 * processing targets straight away; polling remains the fallback.
 */
@ApiExcludeController()
@Public()
@Controller('webhooks/tiktok')
export class TikTokWebhookController {
  private readonly logger = new Logger(TikTokWebhookController.name);

  constructor(
    private readonly tiktok: TikTokApi,
    private readonly publishing: PublishingService,
    private readonly accounts: AccountsService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async receive(
    @Req() req: RawBodyRequest<Request>,
    @Headers('tiktok-signature') signature?: string,
  ): Promise<{ ok: true }> {
    if (!this.tiktok.verifyWebhook(req.rawBody, signature)) {
      throw new UnauthorizedException('Invalid signature');
    }
    const event = req.body as TikTokWebhook;
    if (!this.tiktok.isOwnClientKey(event.client_key)) {
      throw new UnauthorizedException('Unknown client');
    }
    // Answer 200 even when handling fails, so TikTok doesn't retry forever; polling catches up.
    await this.handle(event).catch((error: unknown) =>
      this.logger.warn(
        `TikTok ${event.event} not handled: ${error instanceof Error ? error.message : String(error)}`,
      ),
    );
    return { ok: true };
  }

  private async handle(event: TikTokWebhook): Promise<void> {
    if (event.event === 'authorization.removed') {
      await this.accounts.markRevoked(Platform.TikTok, event.user_openid);
      return;
    }
    if (!event.event.startsWith('post.publish.')) return;
    const content = parse(event.content);
    if (event.event === 'post.publish.no_longer_publicaly_available') {
      if (content.post_id !== undefined) {
        await this.publishing.noteNoLongerPublic(
          Platform.TikTok,
          String(content.post_id),
        );
      }
      return;
    }
    if (content.publish_id) {
      await this.publishing.syncPublish(Platform.TikTok, content.publish_id);
    }
  }
}

function parse(content: string): PublishEventContent {
  try {
    // Post ids are 64-bit; keep them exact.
    return JSON.parse(
      content.replace(/"post_id"\s*:\s*(\d{16,})/g, '"post_id":"$1"'),
    ) as PublishEventContent;
  } catch {
    return {};
  }
}
