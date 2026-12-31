import { publicPageMetadata } from "@/app/lib/seo";
import { Suspense } from "react";
import { FormSkeleton } from "@/app/components/skeletons";
import { googleLoginEnabled } from "@/app/lib/server/google-login";
import { AuthForm } from "../auth-form";

export const metadata = publicPageMetadata({
  title: "Sign up",
  description: "Sign up free for Aby Socials. Plan with AI, then publish and track posts across Instagram, LinkedIn, X, TikTok, Bluesky, Mastodon, Telegram and Discord.",
  path: "/signup",
});

export default async function Page() {
  const google = await googleLoginEnabled();
  return (
    <Suspense fallback={<FormSkeleton fields={4} />}>
      <AuthForm mode="signup" google={google} />
    </Suspense>
  );
}
