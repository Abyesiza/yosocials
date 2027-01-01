"use client";

import { LuExternalLink } from "react-icons/lu";
import { buttonClasses, Card, PlatformIcon, platformLabel } from "@/app/components/ui";
import type { Platform } from "@/app/lib/api/types";
import { useWorkspace } from "./workspace-context";

interface OAuthSpec {
  intro: string;
  permissions: string[];
  notes: string[];
  /** Whose sign-in page opens, when it isn't the platform's own (Instagram uses Facebook Login). */
  signInWith?: string;
}

const SPECS: Partial<Record<Platform, OAuthSpec>> = {
  tiktok: {
    intro: "Sign in with TikTok and approve access. Aby Socials never sees your TikTok password.",
    permissions: [
      "Read your profile name, username and picture, so you can tell which account is connected.",
      "Post videos and photos you approve, directly or as drafts in your TikTok inbox.",
      "Read views, likes, comments and shares of videos posted through Aby Socials.",
    ],
    notes: [
      "You choose who can see each post, and whether people can comment, Duet or Stitch, every time you post.",
      "You can remove access at any time in TikTok: Settings and privacy → Security and permissions → Apps and services permissions.",
    ],
  },
  x: {
    intro: "Sign in with X and approve access. Aby Socials never sees your X password.",
    permissions: [
      "Read your name, username and profile picture, so you can tell which account is connected.",
      "Post text, photos and videos you write or approve in Aby Socials. Nothing is posted without you.",
      "Read likes, reposts, replies, quotes, views and link clicks of posts made through Aby Socials, for up to 30 days.",
    ],
    notes: [
      "Aby Socials doesn’t like, repost, follow, reply or send messages for you, and doesn’t read your timeline or messages.",
      "You can remove access at any time in X: Settings and privacy → Security and account access → Apps and sessions → Connected apps.",
    ],
  },
  linkedin: {
    intro: "Sign in with LinkedIn and approve access. Aby Socials never sees your LinkedIn password.",
    permissions: [
      "Read your name and profile picture, so you can tell which account is connected.",
      "Post text, photos and videos you write or approve in Aby Socials to your LinkedIn profile. Nothing is posted without you.",
      "Read impressions, reactions, comments and reposts of posts made through Aby Socials, when LinkedIn allows it.",
    ],
    notes: [
      "Aby Socials doesn’t read your feed, connections or messages, and doesn’t react, comment or connect for you.",
      "LinkedIn asks you to reconnect every 60 days. We’ll show “Needs reconnecting” when it’s time.",
      "You can remove access at any time in LinkedIn: Settings → Data privacy → Permitted services.",
    ],
  },
  linkedin_page: {
    intro:
      "Sign in with LinkedIn to connect the company Pages you manage. Aby Socials never sees your LinkedIn password.",
    permissions: [
      "See which LinkedIn Pages you’re a super admin of, and read each Page’s name, so you can tell them apart.",
      "Post text, photos and videos you write or approve in Aby Socials as the Page. Nothing is posted without you.",
      "Read impressions, reactions, comments and reposts of the Page’s posts made through Aby Socials, and the Page’s follower count.",
    ],
    notes: [
      "We connect every Page you’re a super admin of. Disconnect any you don’t want to post to.",
      "Aby Socials doesn’t read your feed, messages or who follows the Page, and doesn’t comment or react for you. Only people in this workspace see the Page’s numbers.",
      "LinkedIn asks you to reconnect every 60 days. We’ll show “Needs reconnecting” when it’s time.",
      "You can remove access at any time in LinkedIn: Settings → Data privacy → Permitted services.",
    ],
  },
  instagram: {
    intro:
      "Sign in with Facebook and choose the Facebook Page linked to your Instagram professional account. Aby Socials never sees your Facebook or Instagram password.",
    permissions: [
      "Read your Instagram username, name and profile picture, so you can tell which account is connected.",
      "Publish photos, carousels and Reels you write or approve in Aby Socials to that Instagram account. Nothing is posted without you.",
      "Read views, reach, likes, comments, shares and saves of posts made through Aby Socials.",
    ],
    notes: [
      "Instagram must be a Business or Creator account linked to a Facebook Page. Personal accounts can’t be connected.",
      "Aby Socials doesn’t read your messages, comment, like, follow or post stories for you.",
      "You can remove access at any time in Facebook: Settings and privacy → Settings → Business integrations.",
    ],
    signInWith: "Facebook",
  },
  youtube: {
    intro: "Sign in with Google and choose your YouTube channel. Aby Socials never sees your Google password.",
    permissions: [
      "Read your channel’s name, picture and subscriber count, so you can tell which channel is connected and track its growth.",
      "Upload videos you write or approve in Aby Socials to that channel, with the title, audience and visibility you choose. Nothing is posted without you.",
      "Read the processing status, views, likes and comments of videos posted through Aby Socials.",
    ],
    notes: [
      "Aby Socials doesn’t delete or edit your videos, comment, like, subscribe or read your watch history.",
      "Videos over 15 minutes need a verified channel: youtube.com/verify.",
      "By connecting, you agree to the YouTube Terms of Service. You can remove access at any time in your Google Account: Security → Your connections to third-party apps & services.",
    ],
  },
};

/** Connects a platform through its own sign-in page (OAuth) instead of pasted credentials. */
export function OAuthConnect({ platform, available }: { platform: Platform; available: boolean }) {
  const { workspaceId } = useWorkspace();
  const spec = SPECS[platform];
  const label = platformLabel(platform);
  return (
    <Card className="space-y-5 p-6">
      <div className="flex items-center gap-2">
        <PlatformIcon platform={platform} size={20} />
        <h3 className="font-semibold text-foreground">Connect {label}</h3>
      </div>
      {spec && (
        <div className="space-y-3 rounded-lg border border-border bg-muted/40 p-4 text-sm">
          <p className="font-medium text-foreground">{spec.intro}</p>
          <p className="font-semibold text-foreground">Aby Socials will be able to:</p>
          <ul className="list-disc space-y-1.5 pl-5 text-muted-foreground">
            {spec.permissions.map((p) => <li key={p}>{p}</li>)}
          </ul>
          <ul className="space-y-1 text-xs text-muted-foreground">
            {spec.notes.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </div>
      )}
      {available ? (
        // A full navigation: the server route redirects to the platform.
        <a href={`/integrations/${platform}/start?workspace=${workspaceId}`} className={buttonClasses("primary", "md")}>
          Continue with {spec?.signInWith ?? label} <LuExternalLink className="h-4 w-4" aria-hidden />
        </a>
      ) : (
        <p className="text-sm text-muted-foreground">{label} isn’t available here yet. Ask whoever runs Aby Socials to set up the {label} connection.</p>
      )}
    </Card>
  );
}
