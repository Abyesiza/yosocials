/** Shapes from developers.google.com/youtube/v3 and Google's OAuth 2.0 endpoints, checked 2026-12-31. */

export interface GoogleTokenResponse {
  access_token: string;
  expires_in: number;
  refresh_token?: string;
  scope?: string;
  token_type?: string;
}

export interface YouTubeErrorBody {
  error?:
    | string
    | {
        code?: number;
        message?: string;
        errors?: { reason?: string; message?: string }[];
      };
  error_description?: string;
}

export interface YouTubeThumbnail {
  url?: string;
}

export interface YouTubeChannel {
  id: string;
  snippet?: {
    title?: string;
    customUrl?: string;
    thumbnails?: Record<string, YouTubeThumbnail>;
  };
  statistics?: {
    viewCount?: string;
    subscriberCount?: string;
    hiddenSubscriberCount?: boolean;
    videoCount?: string;
  };
  status?: {
    privacyStatus?: string;
    /** allowed: videos over 15 minutes; eligible: after phone verification; disallowed. */
    longUploadsStatus?:
      'allowed' | 'eligible' | 'disallowed' | 'longUploadsUnspecified';
    madeForKids?: boolean;
  };
}

export type YouTubeUploadStatus =
  'uploaded' | 'processed' | 'failed' | 'rejected' | 'deleted';

export interface YouTubeVideo {
  id: string;
  snippet?: { title?: string; publishedAt?: string };
  status?: {
    uploadStatus?: YouTubeUploadStatus;
    failureReason?: string;
    rejectionReason?: string;
    privacyStatus?: 'public' | 'unlisted' | 'private';
  };
  processingDetails?: {
    processingStatus?: 'processing' | 'succeeded' | 'failed' | 'terminated';
    processingFailureReason?: string;
  };
  statistics?: {
    viewCount?: string;
    likeCount?: string;
    commentCount?: string;
    favoriteCount?: string;
  };
}

export interface YouTubeList<T> {
  items?: T[];
  nextPageToken?: string;
}
