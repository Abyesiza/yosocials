/** Shapes of the Graph API responses the Instagram provider reads. */

export interface MetaTokenResponse {
  access_token: string;
  token_type?: string;
  /** Seconds. Absent for tokens that don't expire. */
  expires_in?: number;
}

/** `GET /debug_token`: what Meta knows about a token. */
export interface MetaDebugToken {
  data: {
    /** USER for user tokens; system-user tokens from Unified Login aren't USER. */
    type?: string;
    is_valid?: boolean;
    /** Seconds since the epoch; 0 for tokens that don't expire. */
    expires_at?: number;
    scopes?: string[];
    /** Each permission's granted assets; Instagram permissions list Instagram user ids. */
    granular_scopes?: { scope: string; target_ids?: string[] }[];
  };
}

/** A Facebook Page from `/me/accounts`, with its linked Instagram account. */
export interface MetaPage {
  id: string;
  name: string;
  /** Page token; doesn't expire when made from a long-lived user token. */
  access_token: string;
  instagram_business_account?: { id: string };
}

export interface MetaPaged<T> {
  data: T[];
  paging?: { next?: string };
}

export interface InstagramUser {
  id: string;
  username: string;
  name?: string;
  profile_picture_url?: string;
}

/** `status_code` of a media container. */
export type InstagramContainerStatus =
  'EXPIRED' | 'ERROR' | 'FINISHED' | 'IN_PROGRESS' | 'PUBLISHED';

export interface InstagramContainer {
  id: string;
  status_code: InstagramContainerStatus;
  /** Reason text when the status is ERROR, e.g. "Error: ... 2207026". */
  status?: string;
}

export interface InstagramMedia {
  id: string;
  permalink?: string;
  like_count?: number;
  comments_count?: number;
}

export interface InstagramInsights {
  data: {
    name: string;
    values?: { value: number }[];
    total_value?: { value: number };
  }[];
}

/** Graph API error body. */
export interface MetaErrorBody {
  error?: {
    message?: string;
    type?: string;
    code?: number;
    error_subcode?: number;
    error_user_title?: string;
    error_user_msg?: string;
    fbtrace_id?: string;
  };
}
