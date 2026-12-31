import { Injectable } from '@nestjs/common';
import { PlatformApiError } from '../../../../common/http/http-client.js';
import { TikTokApi } from './tiktok-api.js';
import type {
  TikTokCollabEligibility,
  TikTokCollabInvitation,
  TikTokCollabInvitationStatus,
  TikTokCollabPost,
} from './tiktok.types.js';

export const COLLAB_SCOPE = 'video.collab';
const RETRIES = 3;

export interface CollabEligibility {
  /** The account granted video.collab. */
  granted: boolean;
  /** TikTok lets this creator start collabs (allowlisted or 50,000+ followers). */
  eligible: boolean;
  limitReached: boolean;
}

export interface CollabInvitee {
  username: string;
  status: TikTokCollabInvitationStatus;
}

export interface CollabInvitation {
  itemId: string;
  from: string | null;
  videoUrl: string | null;
  status: TikTokCollabInvitationStatus;
}

export interface CollabPost {
  itemId: string;
  joined: boolean;
  collaborators: string[];
  videoUrl: string | null;
}

/**
 * Collab posts: the creator invites up to five others when the video is
 * published, and invited creators (connected here too) accept, decline or
 * leave. Everything needs the video.collab scope.
 */
@Injectable()
export class TikTokCollab {
  constructor(private readonly api: TikTokApi) {}

  async granted(openId: string): Promise<boolean> {
    return (await this.api.grantedScopes(openId)).has(COLLAB_SCOPE);
  }

  async eligibility(openId: string): Promise<CollabEligibility> {
    if (!(await this.granted(openId))) {
      return { granted: false, eligible: false, limitReached: false };
    }
    const data = await this.api.call<TikTokCollabEligibility>(
      openId,
      '/v2/post/publish/collab/initiation_eligibility/',
    );
    return {
      granted: true,
      eligible: Boolean(data.collab_access),
      limitReached: Boolean(data.collab_limit_reached),
    };
  }

  async usernameExists(openId: string, username: string): Promise<boolean> {
    await this.requireScope(openId);
    const data = await this.api.call<{ valid_username: boolean }>(
      openId,
      '/v2/post/publish/check_username/',
      { query: { creator_username: username.replace(/^@/, '') } },
    );
    return Boolean(data.valid_username);
  }

  /** Who was invited to a published collab video, and how each answered. */
  async invitees(openId: string, itemId: string): Promise<CollabInvitee[]> {
    await this.requireScope(openId);
    const data = await this.api.call<{
      has_collab?: boolean;
      invitees?: {
        invitee_username: string;
        collab_invitation_status: TikTokCollabInvitationStatus;
      }[];
    }>(openId, '/v2/collab/invitation/status/get/', {
      json: { item_id: itemId },
      bigIntsAsStrings: true,
    });
    if (!data.has_collab) return [];
    return (data.invitees ?? []).map((i) => ({
      username: i.invitee_username,
      status: i.collab_invitation_status,
    }));
  }

  /** Invitations this creator has received. */
  async invitations(openId: string): Promise<CollabInvitation[]> {
    await this.requireScope(openId);
    const data = await this.api.call<{
      invitations?: TikTokCollabInvitation[];
    }>(openId, '/v2/post/publish/collab/invitation/', {
      bigIntsAsStrings: true,
    });
    return (data.invitations ?? []).map((i) => ({
      itemId: String(i.item_id),
      from: i.initiator_username ?? null,
      videoUrl: i.collab_video_link ?? null,
      status: i.collab_invitation_status ?? 'pending',
    }));
  }

  async respond(
    openId: string,
    itemId: string,
    accept: boolean,
  ): Promise<TikTokCollabInvitationStatus> {
    await this.requireScope(openId);
    const data = await this.withRetry(() =>
      this.api.call<{ invitation_status: TikTokCollabInvitationStatus }>(
        openId,
        '/v2/post/publish/collab/invitation/respond/',
        {
          json: { item_id: itemId, invitation_decision: accept ? 0 : 1 },
          bigIntsAsStrings: true,
        },
      ),
    );
    return data?.invitation_status ?? (accept ? 'accepted' : 'declined');
  }

  /** Public collab posts this creator started or joined. */
  async posts(openId: string): Promise<CollabPost[]> {
    await this.requireScope(openId);
    const data = await this.api.call<{ posts?: TikTokCollabPost[] }>(
      openId,
      '/v2/post/publish/collab/post_list/',
      { bigIntsAsStrings: true },
    );
    return (data.posts ?? []).map((p) => ({
      itemId: String(p.item_id),
      joined: Boolean(p.is_accepted_invitee),
      collaborators: p.active_collaborators ?? [],
      videoUrl: p.video_link ?? null,
    }));
  }

  async leave(openId: string, itemId: string): Promise<void> {
    await this.requireScope(openId);
    await this.withRetry(() =>
      this.api.call<{ left_collab: boolean }>(
        openId,
        '/v2/post/publish/collab/post_list/leave/',
        { json: { item_id: itemId }, bigIntsAsStrings: true },
      ),
    );
  }

  private async requireScope(openId: string): Promise<void> {
    if (!(await this.granted(openId))) {
      throw new PlatformApiError(
        'This TikTok account hasn’t allowed collabs. Reconnect it and allow every permission.',
        403,
        false,
        { code: 'scope_not_authorized' },
      );
    }
  }

  /**
   * TikTok asks for one-at-a-time retries with backoff after a timeout. A
   * retry answered with state_conflict means the earlier attempt landed.
   */
  private async withRetry<T>(call: () => Promise<T>): Promise<T | null> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await call();
      } catch (error) {
        if (!(error instanceof PlatformApiError)) throw error;
        const code = (error.body as { code?: string } | undefined)?.code;
        if (attempt > 0 && code === 'state_conflict') return null;
        const transient = error.status === 0 || error.status >= 500;
        if (!transient || attempt >= RETRIES - 1) throw error;
        await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      }
    }
  }
}
