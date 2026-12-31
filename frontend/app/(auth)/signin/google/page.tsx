import type { Metadata } from "next";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { FormSkeleton } from "@/app/components/skeletons";
import { GOOGLE_CONFIRM_COOKIE, readGoogleConfirm } from "@/app/lib/server/google-login";
import { GoogleConfirmForm } from "./google-confirm-form";

export const metadata: Metadata = { title: "Add Google to your account", robots: { index: false } };

export default function Page() {
  return (
    <Suspense fallback={<FormSkeleton fields={1} />}>
      <Confirm />
    </Suspense>
  );
}

async function Confirm() {
  const saved = readGoogleConfirm((await cookies()).get(GOOGLE_CONFIRM_COOKIE)?.value);
  if (!saved) redirect("/signin");
  return <GoogleConfirmForm email={saved.email} />;
}
