import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Platform } from '../../../common/enums/platform.enum.js';
import { PlatformApiError } from '../../../common/http/http-client.js';
import {
  TikTokProvider,
  type TikTokCredentials,
  type TikTokStats,
} from '../../integrations/providers/tiktok/tiktok.provider.js';
import {
  TikTokCollab,
  type CollabInvitation,
  type CollabInvitee,
  type CollabPost,
} from '../../integrations/providers/tiktok/tiktok-collab.js';
import {
  TikTokMusic,
  type TikTokTrackList,
  type TikTokTrackQuery,
} from '../../integrations/providers/tiktok/tiktok-music.js';
import { TIKTOK_USERNAME } from '../../integrations/providers/tiktok/tiktok-options.dto.js';
import { AccountsService } from '../accounts.service.js';

const ITEM_ID = /^\d{1,32}$/;

/** TikTok features beyond posting: Commercial Music Library tracks and collabs. */
@Injectable()
export class TikTokService {
  constructor(
    private readonly accounts: AccountsService,
    private readonly music: TikTokMusic,
    private readonly collab: TikTokCollab,
    private readonly provider: TikTokProvider,
  ) {}

  stats(
    workspaceId: string,
    accountId: string,
  ): Promise<{ stats: TikTokStats | null; collab: boolean }> {
    return this.as(workspaceId, accountId, async (openId) => ({
      stats: await this.provider.stats({ openId }),
      collab: await this.collab.granted(openId),
    }));
  }

  tracks(query: TikTokTrackQuery): Promise<TikTokTrackList> {
    return this.run(() => this.music.popular(query));
  }

  async usernameExists(
    workspaceId: string,
    accountId: string,
    username: string,
  ): Promise<{ username: string; valid: boolean }> {
    const name = username.trim().replace(/^@/, '');
    if (!TIKTOK_USERNAME.test(name)) return { username: name, valid: false };
    return this.as(workspaceId, accountId, async (openId) => ({
      username: name,
      valid: await this.collab.usernameExists(openId, name),
    }));
  }

  invitees(
    workspaceId: string,
    accountId: string,
    itemId: string,
  ): Promise<CollabInvitee[]> {
    return this.as(workspaceId, accountId, (openId) =>
      this.collab.invitees(openId, item(itemId)),
    );
  }

  invitations(
    workspaceId: string,
    accountId: string,
  ): Promise<CollabInvitation[]> {
    return this.as(workspaceId, accountId, (openId) =>
      this.collab.invitations(openId),
    );
  }

  respond(
    workspaceId: string,
    accountId: string,
    itemId: string,
    accept: boolean,
  ): Promise<{ status: string }> {
    return this.as(workspaceId, accountId, async (openId) => ({
      status: await this.collab.respond(openId, item(itemId), accept),
    }));
  }

  collabPosts(workspaceId: string, accountId: string): Promise<CollabPost[]> {
    return this.as(workspaceId, accountId, (openId) =>
      this.collab.posts(openId),
    );
  }

  leave(workspaceId: string, accountId: string, itemId: string) {
    return this.as(workspaceId, accountId, (openId) =>
      this.collab.leave(openId, item(itemId)),
    );
  }

  /** Runs a call as a TikTok account of this workspace. */
  private async as<T>(
    workspaceId: string,
    accountId: string,
    call: (openId: string) => Promise<T>,
  ): Promise<T> {
    const account = await this.accounts.findOne(workspaceId, accountId);
    if (account.platform !== Platform.TikTok) {
      throw new BadRequestException('That isn’t a TikTok account.');
    }
    const { openId } = (await this.accounts.getCredentials(
      accountId,
    )) as TikTokCredentials;
    return this.run(() =>
      call(openId).catch(async (error: unknown) => {
        // A token TikTok rejected means the account needs reconnecting.
        await this.accounts.recordFailure(account, error);
        throw error;
      }),
    );
  }

  /** Platform errors become HTTP errors with TikTok's meaning kept. */
  private async run<T>(call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof PlatformApiError)) throw error;
      // Never 401: the web app reads that as the person's own session ending.
      const status =
        error.status === 429
          ? HttpStatus.TOO_MANY_REQUESTS
          : error.status >= 400 && error.status < 500
            ? HttpStatus.BAD_REQUEST
            : HttpStatus.BAD_GATEWAY;
      throw new HttpException(error.message, status);
    }
  }
}

function item(id: string): string {
  if (!ITEM_ID.test(id)) {
    throw new BadRequestException('That isn’t a TikTok post id.');
  }
  return id;
}
