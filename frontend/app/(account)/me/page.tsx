import type { Metadata } from "next";
import { googleLoginEnabled } from "@/app/lib/server/google-login";
import { ProfileView } from "../_components/profile-view";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  return <ProfileView googleAvailable={await googleLoginEnabled()} />;
}
