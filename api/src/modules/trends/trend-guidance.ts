import { Platform } from '../../common/enums/platform.enum.js';

/** Per-platform advice for prompts that use trends, covering what each platform does and doesn't let us know. */
export const TREND_GUIDANCE: Partial<Record<Platform, string>> = {
  [Platform.TikTok]:
    'Business accounts may only use sounds from TikTok’s Commercial Music Library. For videos posted directly, Aby Socials lets the person pick a trending Commercial Music Library track in the composer, so suggest a sound mood or genre that fits (not a specific copyrighted song), plus formats, hooks and hashtags.',
  [Platform.X]:
    'X’s own trending topics aren’t included, so lean on the other signals. Keep hashtags to 1 or 2, and only where people already use them.',
  [Platform.Mastodon]:
    'Mastodon has no algorithmic feed, so people find posts through hashtags: add 2 to 4 relevant ones in CamelCase (#SmallBusiness) so screen readers read them well. Its trending tags come from mastodon.social and aren’t specific to any country.',
  [Platform.Bluesky]:
    'Bluesky’s trending topics are platform-wide and mostly news, so use one only when it clearly fits the brief. Hashtags matter less on Bluesky; 1 or 2 at most.',
  [Platform.LinkedIn]:
    'Tie a trend in only when it matters to the audience’s work or industry, with a useful point of view rather than a hot take. Use 3 hashtags at most.',
  [Platform.LinkedInPage]:
    'Tie a trend in only when it matters to the company’s customers, industry or hiring, in the brand’s voice rather than a personal take. Use 3 hashtags at most.',
  [Platform.Instagram]:
    'Instagram’s trending audio and Explore topics aren’t available to apps, so suggest formats, hooks and hashtags, and tell the person to add trending audio to a Reel in the Instagram app. Use 3 to 5 specific hashtags rather than 30 broad ones.',
  [Platform.YouTube]:
    'YouTube’s most popular videos in the audience’s country are included when available: borrow their topics and formats, not their titles. Write a searchable title under 70 characters with the key words first, a description whose first line says why to watch, and 3 #hashtags. Vertical videos up to 3 minutes become Shorts.',
};
