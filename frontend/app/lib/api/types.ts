/**
 * Response and request shapes of the Aby Socials API (mirrors the DTOs in
 * api/src/modules/*\/dto). Keep in sync when a DTO changes.
 */

export type Platform = "bluesky" | "mastodon" | "telegram" | "discord" | "tiktok" | "x" | "linkedin" | "linkedin_page" | "instagram" | "youtube";
export type WorkspaceRole = "owner" | "admin" | "editor" | "viewer";
export type AccountPersona = "individual" | "influencer" | "company";
export type AccountStatus = "active" | "needs_reconnect";
export type TargetStatus = "draft" | "scheduled" | "publishing" | "processing" | "published" | "failed";
export type PostStatus =
  | "draft"
  | "scheduled"
  | "publishing"
  | "published"
  | "partially_published"
  | "failed";

export type PlatformRole = "user" | "admin" | "super_admin";

export interface User {
  id: string;
  email: string;
  name: string;
  lastSignInAt: string | null;
  createdAt: string;
  /** What they can do across Aby Socials; super_admin comes from the server’s SUPER_ADMIN_EMAIL. */
  platformRole: PlatformRole;
}

export interface Workspace {
  id: string;
  name: string;
  role: WorkspaceRole;
  /** IANA zone the audience lives in; the calendar and suggested times use it. null: not set. */
  audienceTimeZone: string | null;
  /** ISO 3166-1 alpha-2 country of most of the audience; trends use it. null: not set. */
  audienceCountry: string | null;
  createdAt: string;
}

export interface SignInMethods {
  password: boolean;
  google: boolean;
}

export interface Me {
  user: User;
  /** How they can log in. Google-only accounts have no password until they set one. */
  signInMethods: SignInMethods;
  workspaces: Workspace[];
}

export interface Member {
  userId: string;
  email: string;
  name: string;
  role: WorkspaceRole;
  joinedAt: string;
}

export interface PlatformInfo {
  platform: Platform;
  displayName: string;
  maxTextLength: number;
  /** weighted: X’s count (links 23, CJK and emoji 2). */
  lengthUnit: "graphemes" | "characters" | "weighted";
  supportsMetrics: boolean;
  /** Followers or subscribers are tracked over time. */
  tracksAudience: boolean;
  connect: "credentials" | "oauth";
  /** False while an OAuth platform's app credentials aren't configured. */
  available: boolean;
  /** null: text only; attached media isn't sent. */
  media: MediaCapabilities | null;
  posting: PostingPolicy;
}

/** A stretch of the week in the audience's local time: days 0 (Sunday) to 6, "HH:MM", end exclusive. */
export interface PostingWindow {
  days: number[];
  start: string;
  end: string;
  weight: number;
}

/** Mirrors the API's `PostingPolicy`: research-backed posting windows and safe limits per platform. */
export interface PostingPolicy {
  maxPerDay: number;
  minSpacingMinutes: number;
  windows: PostingWindow[];
  avoid: PostingWindow[];
  source: string;
  limits: string[];
}

/** Width ÷ height. `preferred`: the shape the platform shows best (we frame to it); `min`/`max`: hard limits. */
export interface AspectSpec {
  min?: number;
  max?: number;
  preferred?: number;
}

export interface ImageSpec {
  types: string[];
  maxBytes: number;
  maxLongSide: number;
  maxShortSide: number;
  maxPixels?: number;
  /** Most width + height (Telegram). */
  maxSideSum?: number;
  aspect?: AspectSpec;
}

export interface VideoSpec {
  types: string[];
  maxBytes: number;
  minDurationSec?: number;
  maxDurationSec?: number;
  /** Video codecs that may go out unchanged (mediabunny names: avc, hevc). */
  codecs: string[];
  minShortSide?: number;
  maxLongSide: number;
  maxShortSide: number;
  maxPixels?: number;
  minFps?: number;
  maxFps?: number;
  aspect?: AspectSpec;
}

/** Mirrors the API's `MediaCapabilities`: the browser prepares a copy of each file that fits these. */
export interface MediaCapabilities {
  required: boolean;
  video: boolean;
  maxImages: number;
  imageSpec: ImageSpec | null;
  videoSpec: VideoSpec | null;
}

export type MediaContentType = "video/mp4" | "video/quicktime" | "video/webm" | "image/jpeg" | "image/webp";

/** The file a platform gets for this item: its own copy, or the original. Mirrors the API's `mediaFor`. */
export const mediaFor = (media: MediaItem, platform: Platform): MediaFile => media.variants.find((v) => v.platform === platform) ?? media;

/** One stored file: an original, or a copy prepared for one platform. */
export interface MediaFile {
  path: string;
  contentType: MediaContentType;
  size: number;
  width: number | null;
  height: number | null;
  url: string;
}

export interface MediaVariant extends MediaFile {
  platform: Platform;
}

/**
 * An attached photo or video. Platforms that can't take the original get
 * their own copy in `variants`. In a feed item the top-level file is already
 * the one that account's platform gets.
 */
export interface MediaItem extends MediaFile {
  kind: "image" | "video";
  durationSec: number | null;
  variants: MediaVariant[];
}

export type TikTokPrivacyLevel = "PUBLIC_TO_EVERYONE" | "MUTUAL_FOLLOW_FRIENDS" | "FOLLOWER_OF_CREATOR" | "SELF_ONLY";

export interface TikTokOptions {
  mode: "direct" | "inbox";
  privacyLevel?: TikTokPrivacyLevel;
  allowComment?: boolean;
  allowDuet?: boolean;
  allowStitch?: boolean;
  brandOrganic?: boolean;
  brandedContent?: boolean;
  isAigc?: boolean;
  photoTitle?: string;
  autoAddMusic?: boolean;
  /** Direct video posts: the cover frame, in ms from the start. */
  coverTimestampMs?: number;
  /** Photo posts: which photo (from 0) is the cover. */
  photoCoverIndex?: number;
  /** Direct video posts: a Commercial Music Library sound. */
  music?: TikTokMusicChoice;
  /** Direct public video posts: up to 5 usernames, without the @. */
  collabInvitees?: string[];
}

export type YouTubePrivacy = "public" | "unlisted" | "private";

/** How a video goes out on YouTube (the API's YouTubeOptionsDto). `madeForKids` has no default: YouTube asks every creator. */
export interface YouTubeOptions {
  title?: string;
  privacy: YouTubePrivacy;
  madeForKids?: boolean;
  categoryId?: string;
  tags?: string[];
  notifySubscribers?: boolean;
  alteredContent?: boolean;
  paidPromotion?: boolean;
}

/** GET /accounts/:id/creator-info for a YouTube channel. */
export interface YouTubeCreatorInfo {
  channelTitle: string;
  /** allowed: videos over 15 minutes; eligible: after verifying the channel. */
  longUploads: "allowed" | "eligible" | "disallowed";
  maxDurationSec: number;
}

export interface TikTokMusicChoice {
  clipId: string;
  clip: "trending" | "full";
  title: string;
  artist: string;
  durationSec?: number;
}

export interface TikTokCollabEligibility {
  /** The account allowed collabs when it connected. */
  granted: boolean;
  /** TikTok lets it start collabs (allowlisted or 50,000+ followers). */
  eligible: boolean;
  limitReached: boolean;
}

export interface TikTokClip {
  id: string;
  previewUrl: string;
  durationSec: number;
}

export interface TikTokTrack {
  id: string;
  title: string;
  artist: string;
  durationSec: number;
  thumbnailUrl: string | null;
  genres: string[];
  rank: number;
  /** Places climbed over its history (negative: fell); null when new. */
  rankChange: number | null;
  history: (number | null)[];
  trendingClip: TikTokClip | null;
  fullClip: TikTokClip | null;
}

export type TikTokDateRange = "1DAY" | "7DAY" | "30DAY" | "90DAY";

export interface TikTokTrackList {
  available: boolean;
  reason?: string;
  genre: string;
  countryCode: string;
  dateRange: TikTokDateRange;
  tracks: TikTokTrack[];
  genres: { value: string; label: string }[];
  fetchedAt: string;
}

export type TikTokCollabStatus = "pending" | "accepted" | "declined" | "exited" | "deleted";

export interface TikTokCollabInvitee {
  username: string;
  status: TikTokCollabStatus;
}

export interface TikTokCollabInvitation {
  itemId: string;
  from: string | null;
  videoUrl: string | null;
  status: TikTokCollabStatus;
}

export interface TikTokCollabPost {
  itemId: string;
  joined: boolean;
  collaborators: string[];
  videoUrl: string | null;
}

export interface TikTokCreatorInfo {
  nickname: string;
  username: string | null;
  avatarUrl: string | null;
  privacyLevelOptions: TikTokPrivacyLevel[];
  commentDisabled: boolean;
  duetDisabled: boolean;
  stitchDisabled: boolean;
  maxVideoPostDurationSec: number | null;
  canDirectPost: boolean;
  canUploadToInbox: boolean;
  /** False only for an unaudited app: direct posts must then be "Only me" from a private account. */
  directPostAudited: boolean;
  collab: TikTokCollabEligibility;
}

export interface Account {
  id: string;
  platform: Platform;
  handle: string;
  displayName: string;
  profileUrl: string | null;
  avatarUrl: string | null;
  persona: AccountPersona;
  voice: string | null;
  status: AccountStatus;
  lastError: string | null;
  createdAt: string;
}

export interface Metrics {
  likes: number | null;
  reposts: number | null;
  replies: number | null;
  quotes: number | null;
  views: number | null;
  updatedAt: string | null;
}

export interface PostTarget {
  id: string;
  account: Pick<Account, "id" | "platform" | "handle" | "displayName" | "avatarUrl">;
  text: string;
  customText: boolean;
  status: TargetStatus;
  options: Record<string, unknown> | null;
  scheduledAt: string | null;
  /** Why Aby Socials picked this time; null once a person sets the time. */
  scheduleReason: string | null;
  publishedAt: string | null;
  externalUrl: string | null;
  /** The post's id on the platform, once published. */
  platformPostId: string | null;
  lastError: string | null;
  metrics: Metrics;
}

export interface Post {
  id: string;
  title: string | null;
  body: string;
  media: MediaItem[];
  source: "manual" | "agent";
  status: PostStatus;
  targets: PostTarget[];
  createdAt: string;
  updatedAt: string;
}

export interface FeedItem extends PostTarget {
  postId: string;
  postTitle: string | null;
  media: MediaItem[];
}

export interface Paginated<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface PublishOutcome {
  targetId: string;
  status: TargetStatus;
  error?: string;
}

export interface EngagementTotals {
  posts: number;
  likes: number;
  reposts: number;
  replies: number;
  quotes: number;
  views: number;
  engagement: number;
}

export interface Overview {
  days: number;
  totals: EngagementTotals;
  accounts: (EngagementTotals & {
    accountId: string;
    platform: Platform;
    handle: string;
    displayName: string;
  })[];
  topPosts: {
    targetId: string;
    postId: string;
    platform: Platform;
    handle: string;
    text: string;
    externalUrl: string | null;
    publishedAt: string;
    engagement: number;
  }[];
}

export interface MetricPoint {
  capturedAt: string;
  likes: number | null;
  reposts: number | null;
  replies: number | null;
  quotes: number | null;
  views: number | null;
}

export type TrendSource = "google_trends" | "youtube" | "mastodon" | "bluesky";

export interface TrendNews {
  title: string;
  url: string;
  source: string;
}

export interface TrendItem {
  source: TrendSource;
  /** country: Google Trends and YouTube’s popular videos for the country. global: platform-wide (Mastodon, Bluesky). */
  scope: "country" | "global";
  term: string;
  /** Google: approximate searches ("2,000+"). YouTube: views. Mastodon: posts in the latest day. Bluesky: null. */
  traffic: string | null;
  url: string | null;
  news: TrendNews[];
  observedAt: string;
}

export interface TrendSnapshot {
  country: string;
  updatedAt: string;
  items: TrendItem[];
  notes: string[];
}

/** Google Search grounding. Google's terms: show it unmodified, to this person only, never stored. */
export interface GroundingInfo {
  searchEntryPointHtml: string | null;
  sources: { title: string; uri: string }[];
  queries: string[];
}

export interface PlanResult {
  model: string;
  /** The audience time zone the times were picked in. */
  timeZone: string;
  posts: Post[];
  skipped: string[];
  trends: TrendSnapshot | null;
  grounding: GroundingInfo | null;
}

/** What's left after deleting one account's version of a post. */
export interface RemoveTargetResult {
  /** True when that was the last version, so the post went too. */
  postDeleted: boolean;
  post: Post | null;
}

/** AI keeps the calendar planned weeks ahead, as drafts. */
export interface Autopilot {
  configured: boolean;
  enabled: boolean;
  brief: string;
  accountIds: string[];
  postsPerWeekPerAccount: number;
  weeksAhead: number;
  useTrends: boolean;
  running: boolean;
  lastRunAt: string | null;
  lastRunPosts: number | null;
  lastError: string | null;
  /** Runs happen in the background; otherwise "Run now" waits for the run. */
  background: boolean;
}

export interface AgentCapabilities {
  model: string;
  /** True when planning can search the web first. */
  searchWeb: boolean;
}

export interface ScheduleSuggestion {
  accountId: string;
  platform: Platform;
  /** UTC ISO time. */
  at: string;
  reason: string;
}

export interface ScheduleSuggestions {
  timeZone: string;
  suggestions: ScheduleSuggestion[];
}

export interface VariantsResult {
  model: string;
  variants: { accountId: string; platform: Platform; text: string; fits: boolean }[];
}

export interface AudienceCounts {
  followers: number | null;
  following: number | null;
  posts: number | null;
  likes: number | null;
}

export interface AudienceAccount {
  accountId: string;
  platform: Platform;
  handle: string;
  displayName: string;
  avatarUrl: string | null;
  /** False when the platform shares no audience numbers (Discord, LinkedIn). */
  supported: boolean;
  latest: (AudienceCounts & { capturedAt: string }) | null;
  /** Change since the first reading in the period; null with fewer than 2 readings. */
  change: AudienceCounts | null;
  series: { date: string; followers: number | null }[];
}

export interface AudienceReport {
  days: number;
  totals: { followers: number; followersChange: number };
  accounts: AudienceAccount[];
}

export interface DayPoint {
  date: string;
  value: number;
}

export interface TrendPoint {
  date: string;
  posts: number;
  engagement: number;
  views: number;
}

export interface AdminOverview {
  days: number;
  users: { total: number; new: number; active: number; admins: number; signups: DayPoint[] };
  workspaces: { total: number; new: number; withAccounts: number };
  accounts: { total: number; needsReconnect: number; byPlatform: { platform: Platform; active: number; needsReconnect: number }[] };
  posts: { scheduled: number; drafts: number; published: number; failed: number; publishedPerDay: DayPoint[] };
  visits: {
    views: number;
    visitors: number;
    perDay: { date: string; views: number; visitors: number }[];
    topPages: { path: string; views: number }[];
    referrers: { host: string; views: number }[];
    countries: { country: string; views: number }[];
    devices: { device: string; views: number }[];
  };
  tickets: { open: number; pending: number; total: number };
  subscriptions: { available: false };
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  platformRole: PlatformRole;
  workspaces: number;
  createdAt: string;
  lastSignInAt: string | null;
}

export interface AdminWorkspace {
  id: string;
  name: string;
  createdAt: string;
  owner: string | null;
  members: number;
  accounts: number;
  scheduled: number;
  published: number;
}

export interface Page<T> {
  total: number;
  items: T[];
}

export type TicketCategory = "account" | "publishing" | "billing" | "bug" | "feature" | "other";
export type TicketStatus = "open" | "pending" | "resolved" | "closed";

export interface TicketSummary {
  id: string;
  subject: string;
  category: TicketCategory;
  status: TicketStatus;
  createdAt: string;
  lastMessageAt: string;
  messages: number;
  user?: { id: string; email: string; name: string };
}

export interface TicketDetail extends TicketSummary {
  thread: { id: string; body: string; fromStaff: boolean; author: string | null; createdAt: string }[];
}
