# Instagram: Meta developer setup

Researched 2026-11-28 from developers.facebook.com/documentation/instagram-platform (Graph API v27.0). Meta changes these pages often; check them again before App Review.

## Which API

Use **Instagram API with Unified Login** (Facebook Login for Business under the hood). Meta: “Newly created apps can't set up the Instagram API with Instagram Login” and “New Instagram API features ship only on Unified Login”. The Basic Display API is gone (2024-12-04).

- Only **professional** Instagram accounts (Business or Creator) can connect. Personal accounts can't, and login can't convert them.
- No Facebook Page needed, but the person picks a **business portfolio** during login (every professional account has one).
- Login opens in the browser, so people need their Instagram or Facebook password.
- Host `graph.facebook.com`; permissions `instagram_*`; the token is a **Business Integration System User (BISU) token**, which by default never expires and belongs to the client's business portfolio.

## Developer portal steps

1. Register as a Meta developer, then go to https://developers.facebook.com/apps/creation/.
2. App name **Aby Socials** (no “Instagram”, “IG” or “FB” in it), contact email.
3. Use case: **Manage messaging & content on Instagram** (use cases can't be removed later).
4. Business: choose or create the **METIS ANALYTICA CO. LTD** business portfolio. Without one, the “API setup with Unified login” tab doesn't appear.
5. **Settings → Basic**: Privacy Policy URL `https://abysocials.com/privacy`, Terms of Service URL `https://abysocials.com/terms`, User Data Deletion callback URL (we must build it; see below), App Icon 1024×1024 with no Meta or Instagram logos, Category, App Purpose “Clients”, App Domains `abysocials.com`.
6. **Settings → Basic → Verification**: start Business Verification (done in Business Manager by a portfolio admin).
7. **Use cases → Manage messaging & content on Instagram → Customize → API setup with Unified login**:
   - Step 1, **Create new configuration → Edit permissions**: keep `instagram_basic` and `instagram_content_publish`, add `instagram_manage_insights`, remove `ads_management`, `ads_read`, `instagram_manage_comments` and, if Meta allows, `instagram_manage_messages`. Check the token expiry in the preview. Redirect URL: `https://abysocials.com/integrations/instagram/callback`. Save, then copy the **Login URL** and the **configuration ID**.
   - Step 2, **Add account**: invite a test professional account as an Instagram Tester (accept on instagram.com: Settings → Website permissions → Apps and websites → Tester invites), then **Generate token** (shown once).
   - Step 3, **Webhooks → Instagram**: callback URL and verify token. Listed as a prerequisite even though publishing doesn't need webhooks.
8. **App Roles → Roles**: add developers and testers.
9. Make at least one successful API call with each permission (within 30 days before submitting; logging can take 2 days).
10. **App Review → Requests**: request Advanced Access for `instagram_basic`, `instagram_content_publish`, `instagram_manage_insights` (plus `instagram_manage_messages` only if Meta forces it). One submission for all.
11. Complete the **Data Use Checkup**.
12. After approval, switch the app to **Live**.

## What App Review needs

- A working web app Meta can test, with test login details for Aby Socials (not a personal Meta account).
- Per permission: a unique description and a screencast (English, 1080p, window ≤1440 px wide, captions, larger cursor) showing the person granting the permission and then using it.
- Suggested screencast: log in → Accounts → Connect Instagram → Meta dialog (choose Instagram, the portfolio and the account; show permissions) → back in Aby Socials showing @username → compose a JPEG post, schedule, show it live on Instagram (then a carousel and a Reel) → Analytics showing views, reach, likes, saves, shares → disconnect.
- Decision usually within a week.

Draft descriptions:
- **instagram_basic**: “Aby Socials is a social media scheduling tool for businesses and creators. After a user connects their Instagram professional account, we read the account ID, username and profile picture to show which account is connected. We don't sell or share this data.”
- **instagram_content_publish**: “Users write posts in the Aby Socials composer (a photo, a carousel, a Reel or a Story), choose a date and time, and approve them. At that time our server creates the media container and publishes it to the user's own Instagram professional account. We publish only content the user wrote and approved, and we show the result and the post link in the app.”
- **instagram_manage_insights**: “On the Aby Socials Analytics page we show users how the posts they published perform (views, reach, likes, comments, saves, shares), so they can compare content and choose better posting times. The data is shown only to members of the user's own workspace.”

Business Verification: Meta's list of accepted documents didn't load. Typically proof of legal name (URSB certificate of incorporation), proof of address or phone (utility bill, bank statement or URA TIN certificate in the company name), and a website and email on the same domain. The legal name in the portfolio must match the documents exactly.

## How it maps onto Aby Socials

| | Instagram | Aby Socials today |
| --- | --- | --- |
| Sign-in | `facebook.com/dialog/oauth?client_id&config_id&redirect_uri&response_type=code` (config_id replaces scope) | Same signed-state OAuth flow as the others |
| Code exchange | `GET graph.facebook.com/v27.0/oauth/access_token` with app secret | Server-side, tokens encrypted in `provider_sessions` |
| Accounts | `GET /me/assigned_instagram_accounts?fields=id,username`: one token can cover several accounts | One connected account per Instagram account |
| Publish | Create container `POST /{ig-id}/media` (image_url / REELS video_url / STORIES / CAROUSEL children ≤20), poll `status_code` until FINISHED, then `POST /{ig-id}/media_publish` | Asynchronous publish, like TikTok (`processing` → `checkPublish`) |
| Media | Meta fetches from a public URL (no domain verification); or resumable upload to rupload.facebook.com | Our `MEDIA_PUBLIC_BASE_URL` |
| Photos | JPEG only, ≤8 MB, aspect 4:5 to 1.91:1, width 320–1440 | A per-platform copy (spec in capabilities) |
| Reels | MP4/MOV, H.264/HEVC + AAC, 23–60 fps, ≤1920 px wide, 3 s–15 min, ≤300 MB, 9:16 recommended | Preferred 9:16 framing, like TikTok |
| Stories | Video 3–60 s, ≤100 MB; no link or poll stickers; gone after 24 h | Optional post setting |
| Caption | 2,200 characters, 30 hashtags, 20 @mentions | Length limit and a hashtag check |
| Publishing limit | 50 posts per 24 h per account (docs also say 100; read `content_publishing_limit` at runtime) | Posting policy plus a runtime check |
| Analytics | `GET /{media-id}/insights?metric=views,reach,likes,comments,saved,shares,total_interactions` (lifetime; up to 48 h delay; `impressions` and `plays` are retired) | views, likes, replies, reposts (shares) |
| AI label | `is_ai_generated=true` | A composer toggle |
| Revoked access | Client removes the app in Business Settings → Integrations → Connected apps; no deauthorize webhook for Unified Login | API error → “Needs reconnecting” |
| Data deletion | Meta POSTs a `signed_request` (HMAC-SHA256 with the app secret); answer `{url, confirmation_code}` | **New endpoint to build** |

## Open questions to settle in the dashboard

1. Can `instagram_manage_messages` be removed from the configuration? If not, App Review must cover it (we'd say we don't use it).
2. Do `pages_read_engagement` / `pages_show_list` apply under Unified Login?
3. 50 or 100 posts a day: read `quota_total`.
4. Is `state` passed back by the Unified Login dialog? (We rely on it.)
5. Token expiry options beyond “never” and 60 days.
6. Which webhook fields a publish-only app must subscribe to.
