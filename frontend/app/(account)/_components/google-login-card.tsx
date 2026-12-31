"use client";

import { useEffect, useState } from "react";
import { useSWRConfig } from "swr";
import { Button, Card, CardHeader, ErrorNote, GoogleButton, GoogleMark } from "@/app/components/ui";
import { api } from "@/app/lib/api/client";
import type { SignInMethods } from "@/app/lib/api/types";
import { takeNotice, type Notice } from "@/app/lib/notice";

/** Adds or removes Google as a way to log in. */
export function GoogleLoginCard({ methods }: { methods: SignInMethods }) {
  const { mutate } = useSWRConfig();
  const [notice, setNotice] = useState<Notice | null>(null);
  const [removing, setRemoving] = useState(false);

  // The result of coming back from Google, set by /auth/google/callback.
  useEffect(() => {
    const n = takeNotice();
    if (n) queueMicrotask(() => setNotice(n));
  }, []);

  async function remove() {
    setRemoving(true);
    setNotice(null);
    try {
      await api("/me/google", { method: "DELETE" });
      await mutate("/me");
      setNotice({ tone: "success", message: "Google removed. Log in with your email and password from now on." });
    } catch (error) {
      setNotice({ tone: "error", message: error instanceof Error ? error.message : String(error) });
    } finally {
      setRemoving(false);
    }
  }

  return (
    <Card className="h-fit">
      <CardHeader title="Log in with Google" />
      <div className="space-y-4 p-5">
        {methods.google ? (
          <>
            <p className="flex items-start gap-3 text-sm text-foreground">
              <GoogleMark className="mt-0.5" />
              <span>
                On. You can log in with your Google account.
                {!methods.password && <span className="mt-1 block text-muted-foreground">Set a password before you remove Google, so you can still log in.</span>}
              </span>
            </p>
            {methods.password && (
              <Button variant="outline" loading={removing} onClick={remove}>
                Remove Google
              </Button>
            )}
          </>
        ) : (
          <>
            <p className="text-sm text-muted-foreground">Add Google to log in without typing a password. We only get your name and email address from Google.</p>
            <GoogleButton href="/auth/google?link=1" />
          </>
        )}
        {notice?.tone === "error" && <ErrorNote error={new Error(notice.message)} />}
        {notice?.tone === "success" && (
          <p role="status" className="text-sm text-success">
            {notice.message}
          </p>
        )}
      </div>
    </Card>
  );
}
