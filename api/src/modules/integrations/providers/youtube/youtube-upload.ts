import { Injectable } from '@nestjs/common';
import {
  PlatformApiError,
  requestWithHeaders,
} from '../../../../common/http/http-client.js';
import type { PublishMedia } from '../../interfaces/platform-provider.interface.js';
import { YOUTUBE_UPLOAD, YouTubeApi } from './youtube-api.js';
import type { YouTubeVideo } from './youtube.types.js';

const UPLOAD_TIMEOUT_MS = 15 * 60_000;

/** Metadata sent with the upload (snippet and status parts). */
export interface YouTubeUploadMetadata {
  snippet: {
    title: string;
    description: string;
    tags?: string[];
    categoryId: string;
  };
  status: {
    privacyStatus: 'public' | 'unlisted' | 'private';
    selfDeclaredMadeForKids: boolean;
    containsSyntheticMedia: boolean;
  };
  paidProductPlacementDetails: { hasPaidProductPlacement: boolean };
}

/**
 * Resumable upload (developers.google.com/youtube/v3/guides/using_resumable_upload_protocol):
 * start a session with the metadata, then stream the file from our storage
 * straight to YouTube, so large videos never sit in memory.
 */
@Injectable()
export class YouTubeUploader {
  constructor(private readonly api: YouTubeApi) {}

  async upload(
    channelId: string,
    media: PublishMedia,
    metadata: YouTubeUploadMetadata,
    notifySubscribers: boolean,
  ): Promise<YouTubeVideo> {
    const session = await this.start(
      channelId,
      media,
      metadata,
      notifySubscribers,
    );
    const file = await this.source(media);

    let res: Response;
    try {
      res = await fetch(session, {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${await this.api.accessToken(channelId)}`,
          'content-type': media.contentType,
          'content-length': String(media.size),
        },
        body: file,
        // Node needs this to stream a request body.
        duplex: 'half',
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      } as RequestInit);
    } catch (error) {
      // The video is created when the last byte lands, so a lost reply may still mean it's up.
      throw new PlatformApiError(
        'We lost contact with YouTube while uploading this. It may have been posted, so check the channel before you try again.',
        0,
        false,
        { reason: error instanceof Error ? error.message : String(error) },
      );
    }

    const text = await res.text();
    const body: unknown = text ? safeJson(text) : undefined;
    if (!res.ok) {
      throw this.api.rewrite(
        new PlatformApiError(
          'YouTube didn’t accept the upload.',
          res.status,
          res.status >= 500,
          body,
        ),
      );
    }
    const video = body as YouTubeVideo | undefined;
    if (!video?.id) {
      throw new PlatformApiError(
        'YouTube didn’t confirm the upload. Check the channel before you try again.',
        502,
        false,
        body,
      );
    }
    return video;
  }

  private async start(
    channelId: string,
    media: PublishMedia,
    metadata: YouTubeUploadMetadata,
    notifySubscribers: boolean,
  ): Promise<string> {
    const token = await this.api.accessToken(channelId);
    try {
      const { headers } = await requestWithHeaders(`${YOUTUBE_UPLOAD}/videos`, {
        query: {
          uploadType: 'resumable',
          part: 'snippet,status,paidProductPlacementDetails',
          notifySubscribers: String(notifySubscribers),
        },
        headers: {
          authorization: `Bearer ${token}`,
          'x-upload-content-length': String(media.size),
          'x-upload-content-type': media.contentType,
        },
        json: metadata,
        timeoutMs: 30_000,
      });
      const location = headers.get('location');
      if (!location) throw new Error('no upload location');
      return location;
    } catch (error) {
      if (error instanceof PlatformApiError) throw this.api.rewrite(error);
      throw new PlatformApiError(
        'YouTube didn’t start the upload. Try again in a moment.',
        502,
        true,
      );
    }
  }

  private async source(
    media: PublishMedia,
  ): Promise<ReadableStream<Uint8Array>> {
    const retryLater =
      'We couldn’t read the video to send to YouTube. Try again in a moment.';
    let res: Response;
    try {
      res = await fetch(media.url, {
        signal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS),
      });
    } catch (error) {
      throw new PlatformApiError(retryLater, 0, true, {
        reason: error instanceof Error ? error.message : String(error),
      });
    }
    if (!res.ok || !res.body) {
      throw new PlatformApiError(
        res.status >= 500
          ? retryLater
          : 'We couldn’t find the video to send to YouTube. Attach it to the post again.',
        res.status >= 500 ? 502 : 422,
        res.status >= 500,
        { status: res.status },
      );
    }
    return res.body;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
